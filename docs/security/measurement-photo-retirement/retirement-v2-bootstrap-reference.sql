-- Delete physical files through Storage API only. Older mutable paths are never queued.
create table public.measurement_photo_retirements (
  user_id uuid not null references auth.users(id) on delete cascade,
  object_path text not null,
  retired_at timestamptz not null default now(),
  primary key(user_id, object_path),
  check (object_path ~ ('^user/'||user_id::text||'/measurements/[0-9]{4}-[0-9]{2}-[0-9]{2}/v2/(thumb_)?(main|extra)_[1-3]_[0-9a-f-]{36}[.]jpg$'))
);
alter table public.measurement_photo_retirements enable row level security;
revoke all on public.measurement_photo_retirements from public, anon, authenticated;
grant select,insert,delete on public.measurement_photo_retirements to authenticated;
create policy measurement_photo_retirements_own on public.measurement_photo_retirements for all to authenticated
  using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

create table public.measurement_photo_album_revisions (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  revision uuid not null,
  primary key(user_id,day)
);
alter table public.measurement_photo_album_revisions enable row level security;
revoke all on public.measurement_photo_album_revisions from public, anon, authenticated;
grant select,insert,update on public.measurement_photo_album_revisions to authenticated;
create policy measurement_photo_album_revisions_own on public.measurement_photo_album_revisions for all to authenticated
  using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));

create function public.replace_measurement_photo_assets_v2(
  p_day date, p_expected_revision uuid, p_expected jsonb, p_upserts jsonb, p_remove_missing boolean
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid();
  actual jsonb;
  actual_revision uuid;
  changed_at timestamptz := clock_timestamp();
begin
  if uid is null or p_day is null or p_remove_missing is null
     or jsonb_typeof(p_expected) is distinct from 'array' or jsonb_typeof(p_upserts) is distinct from 'array' then
    raise exception 'invalid_measurement_photo_replace';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text||':'||p_day::text,729341));
  select revision into actual_revision from public.measurement_photo_album_revisions where user_id=uid and day=p_day;
  if actual_revision is distinct from p_expected_revision then return false; end if;
  perform 1 from public.measurement_photo_assets where user_id=uid and day=p_day order by slot for update;
  select coalesce(jsonb_agg(jsonb_build_object('slot',slot,'storage_path',storage_path,'thumb_path',thumb_path,'updated_at',updated_at)
      order by slot collate "C"),'[]'::jsonb) into actual
  from public.measurement_photo_assets where user_id=uid and day=p_day;
  if actual is distinct from p_expected then return false; end if;
  if jsonb_array_length(p_upserts)>6 or exists (
    select 1 from jsonb_to_recordset(p_upserts) r(slot text,storage_path text,thumb_path text)
    where slot is null or slot !~ '^(main|extra)_[1-3]$' or storage_path is null or storage_path !~
       ('^user/'||uid::text||'/measurements/'||to_char(p_day,'YYYY-MM-DD')||'/v2/'||slot||'_[0-9a-f-]{36}[.]jpg$')
       or thumb_path is distinct from regexp_replace(storage_path,'/v2/','/v2/thumb_')
       or exists(select 1 from public.measurement_photo_retirements q where q.user_id=uid and q.object_path in(r.storage_path,r.thumb_path))
  ) then raise exception 'invalid_measurement_photo_paths'; end if;

  insert into public.measurement_photo_retirements(user_id,object_path)
  select uid,obj.path from public.measurement_photo_assets a
  cross join lateral (values(a.storage_path),(a.thumb_path)) obj(path)
  where a.user_id=uid and a.day=p_day and obj.path ~
    ('^user/'||uid::text||'/measurements/'||to_char(p_day,'YYYY-MM-DD')||'/v2/(thumb_)?'||a.slot||'_[0-9a-f-]{36}[.]jpg$')
    and (p_remove_missing or exists(select 1 from jsonb_to_recordset(p_upserts) r(slot text) where r.slot=a.slot))
    and not exists(select 1 from jsonb_to_recordset(p_upserts) r(storage_path text,thumb_path text) where obj.path in(r.storage_path,r.thumb_path))
  on conflict do nothing;
  if p_remove_missing then
    delete from public.measurement_photo_assets a where a.user_id=uid and a.day=p_day
      and not exists(select 1 from jsonb_to_recordset(p_upserts) r(slot text) where r.slot=a.slot);
  end if;
  insert into public.measurement_photo_assets(user_id,day,slot,storage_path,thumb_path,updated_at)
  select uid,p_day,slot,storage_path,thumb_path,changed_at
  from jsonb_to_recordset(p_upserts) r(slot text,storage_path text,thumb_path text)
  on conflict(user_id,day,slot) do update set storage_path=excluded.storage_path,thumb_path=excluded.thumb_path,updated_at=excluded.updated_at;
  insert into public.measurement_photo_album_revisions(user_id,day,revision) values(uid,p_day,gen_random_uuid())
  on conflict(user_id,day) do update set revision=excluded.revision;
  return true;
end;
$$;
revoke all on function public.replace_measurement_photo_assets_v2(date,uuid,jsonb,jsonb,boolean) from public, anon;
grant execute on function public.replace_measurement_photo_assets_v2(date,uuid,jsonb,jsonb,boolean) to authenticated;
notify pgrst,'reload schema';
