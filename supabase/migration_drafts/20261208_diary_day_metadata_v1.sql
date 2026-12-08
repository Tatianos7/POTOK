-- Additive: day metadata is independent of food entries, goals and totals.
begin;
set local lock_timeout = '4s';
create schema potok_diary_metadata_v1;
revoke all on schema potok_diary_metadata_v1 from public, anon, authenticated, service_role;

create table potok_diary_metadata_v1.revisions (
 owner_id uuid not null references auth.users(id) on delete cascade,
 day date not null check (day between date '0001-01-01' and date '9999-12-31'),
 field text not null check (field in ('water','breakfast','lunch','dinner','snack')),
 revision integer not null check (revision > 0),
 operation uuid not null,
 value jsonb not null,
 primary key (owner_id, day, field, revision),
 unique (owner_id, day, field, operation),
 check (case when field = 'water'
   then jsonb_typeof(value) = 'number' and value::text ~ '^(0|[1-9][0-9]{0,8})$'
   else value = 'null'::jsonb or (jsonb_typeof(value) = 'string' and length(value #>> '{}') between 1 and 10000)
 end)
);
alter table potok_diary_metadata_v1.revisions enable row level security;
revoke all on potok_diary_metadata_v1.revisions from public, anon, authenticated, service_role;

create function public.potok_diary_metadata_read_v1(p_owner uuid, p_day date) returns jsonb
language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_object_agg(d.field, jsonb_build_object('value',d.value,'revision',d.revision)), '{}'::jsonb)
 from (
   select distinct on (r.field) r.field,r.value,r.revision
   from potok_diary_metadata_v1.revisions r
   where r.owner_id=p_owner and p_owner=(select auth.uid()) and r.day=p_day
   order by r.field,r.revision desc
 ) d
$$;

create function public.potok_diary_metadata_write_v1(
 p_owner uuid, p_day date, p_field text, p_value jsonb, p_expected_revision integer, p_operation uuid
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
 v_owner uuid := auth.uid();
 v_found potok_diary_metadata_v1.revisions;
 v_latest integer;
 v_value jsonb := p_value->'value';
begin
 if v_owner is null or p_owner is distinct from v_owner then raise exception 'authentication required' using errcode='42501'; end if;
 if p_day is null or p_day not between date '0001-01-01' and date '9999-12-31'
    or p_field is null or p_field not in ('water','breakfast','lunch','dinner','snack')
    or p_operation is null or p_expected_revision is null or p_expected_revision not between 0 and 2147483646
    or v_value is null then
   raise exception 'invalid metadata change' using errcode='22023';
 end if;
 -- Serialize only writes for this owner/day/field, including first inserts.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_owner::text || ':' || (p_day-date '2000-01-01')::text || ':' || p_field, 0));
 select * into v_found from potok_diary_metadata_v1.revisions
 where owner_id=v_owner and day=p_day and field=p_field and operation=p_operation;
 if found then
   if v_found.revision<>p_expected_revision+1 or v_found.value<>v_value then
     raise exception 'metadata retry mismatch' using errcode='23505';
   end if;
   return jsonb_build_object('value',v_found.value,'revision',v_found.revision);
 end if;
 select coalesce(max(revision),0) into v_latest from potok_diary_metadata_v1.revisions
 where owner_id=v_owner and day=p_day and field=p_field;
 if v_latest<>p_expected_revision then raise exception 'metadata changed' using errcode='40001'; end if;
 insert into potok_diary_metadata_v1.revisions(owner_id,day,field,revision,operation,value)
 values(v_owner,p_day,p_field,v_latest+1,p_operation,v_value);
 return jsonb_build_object('value',v_value,'revision',v_latest+1);
end $$;

revoke all on function public.potok_diary_metadata_read_v1(uuid,date) from public, anon, authenticated, service_role;
revoke all on function public.potok_diary_metadata_write_v1(uuid,date,text,jsonb,integer,uuid) from public, anon, authenticated, service_role;
grant execute on function public.potok_diary_metadata_read_v1(uuid,date) to authenticated;
grant execute on function public.potok_diary_metadata_write_v1(uuid,date,text,jsonb,integer,uuid) to authenticated;
commit;
