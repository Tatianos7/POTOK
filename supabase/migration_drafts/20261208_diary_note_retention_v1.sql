-- Erase superseded meal-note text, retaining text-free revisions and retry markers.
-- Intentionally does not touch current notes, water or any food diary rows.
begin;
set local lock_timeout = '4s';
set local statement_timeout = '30s';
-- Run the backfill and install the table-level invariant in one transaction.
lock table potok_diary_metadata_v1.revisions in access exclusive mode;

create or replace function public.potok_diary_metadata_write_v1(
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
   if p_field <> 'water' and exists (
     select 1 from potok_diary_metadata_v1.revisions
     where owner_id=v_owner and day=p_day and field=p_field and revision>v_found.revision
   ) then
     raise exception 'metadata changed' using errcode='40001';
   end if;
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

-- Enforce the invariant on the table, including an old writer already in
-- flight when this migration starts. Only the RPC role path can insert.
create function potok_diary_metadata_v1.redact_superseded_note_v1()
returns trigger language plpgsql set search_path = '' as $$
begin
 update potok_diary_metadata_v1.revisions
 set value='null'::jsonb
 where owner_id=new.owner_id and day=new.day and field=new.field
   and revision<new.revision and jsonb_typeof(value)='string';
 return new;
end $$;
revoke all on function potok_diary_metadata_v1.redact_superseded_note_v1() from public, anon, authenticated, service_role;
create trigger redact_superseded_note_v1
after insert on potok_diary_metadata_v1.revisions
for each row when (new.field <> 'water')
execute function potok_diary_metadata_v1.redact_superseded_note_v1();

-- Ignore water, already empty markers and the current value for each note field.
update potok_diary_metadata_v1.revisions as old
set value='null'::jsonb
where old.field <> 'water'
  and jsonb_typeof(old.value)='string'
  and exists (
    select 1 from potok_diary_metadata_v1.revisions as newer
    where newer.owner_id=old.owner_id and newer.day=old.day
      and newer.field=old.field and newer.revision>old.revision
  );
commit;
