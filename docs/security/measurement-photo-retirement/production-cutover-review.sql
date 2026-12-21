-- REVIEW ONLY: execute after exact production authorization and preflight; worker and cron readiness required.
begin;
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


alter table public.measurement_photo_retirements add column confirmed_at timestamptz;
revoke delete,update on public.measurement_photo_retirements from public,anon,authenticated;
alter table public.measurement_photo_retirements drop constraint measurement_photo_retirements_check;
alter table public.measurement_photo_retirements add constraint measurement_photo_retirements_check check (
  object_path ~ ('^user/'||user_id::text||'/measurements/[0-9]{4}-[0-9]{2}-[0-9]{2}/(v2/(thumb_)?(main|extra)_[1-3]_[0-9a-f-]{36}|(thumb_)?(main|extra)_[1-3])[.]jpg$')
);
-- The old direct client methods must not unlink or repoint an asset under a concurrent RPC.
revoke insert,update,delete on public.measurement_photo_assets from public, anon, authenticated;
revoke insert,update,delete on public.measurement_photo_album_revisions from public, anon, authenticated;
revoke insert,update,delete on public.measurement_photo_deletions from public, anon, authenticated;

-- These restrictive policies combine with the existing owner policies. Other buckets are unchanged.
create policy measurement_photo_v2_insert_only on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'measurements-photos' or (name ~ ('^user/'||auth.uid()::text||'/measurements/[0-9]{4}-[0-9]{2}-[0-9]{2}/v2/(thumb_)?(main|extra)_[1-3]_[0-9a-f-]{36}[.]jpg$') and not exists(select 1 from public.measurement_photo_retirements q where q.user_id=auth.uid() and q.object_path=name)));
create policy measurement_photo_immutable_update on storage.objects as restrictive for update to authenticated
  using (bucket_id <> 'measurements-photos') with check (bucket_id <> 'measurements-photos');
create policy measurement_photo_delete_queued_only on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'measurements-photos' or (exists(select 1 from public.measurement_photo_retirements q
    where q.user_id=auth.uid() and q.object_path=name and q.confirmed_at is null) and not exists(select 1 from public.measurement_photo_assets a where a.user_id=auth.uid() and name in(a.storage_path,a.thumb_path))));

-- The owner may queue failed, never-committed immutable objects, not arbitrary legacy paths.
create policy measurement_photo_retirement_insert_v2_only on public.measurement_photo_retirements as restrictive for insert to authenticated
  with check (object_path ~ ('^user/'||auth.uid()::text||'/measurements/[0-9]{4}-[0-9]{2}-[0-9]{2}/v2/(thumb_)?(main|extra)_[1-3]_[0-9a-f-]{36}[.]jpg$')
    and not exists(select 1 from public.measurement_photo_assets a where a.user_id=auth.uid() and object_path in(a.storage_path,a.thumb_path)));

-- Keep confirmed paths as private tombstones: delayed workers must never delete a re-uploaded object.
-- Only the checked acknowledgment RPC may update confirmation.
create or replace function public.replace_measurement_photo_assets_v2(
  p_day date, p_expected_revision uuid, p_expected jsonb, p_upserts jsonb, p_remove_missing boolean
) returns boolean language plpgsql security definer set search_path = '' as $$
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

  -- The Storage policies below make previously used names immutable and prohibit direct client metadata writes.
  -- Refuse unknown historical layouts; never unlink an object that cannot be safely retired.
  if exists (
    select 1 from public.measurement_photo_assets a
    cross join lateral (values(a.storage_path),(a.thumb_path)) obj(path)
    where a.user_id=uid and a.day=p_day and obj.path is not null
      and (p_remove_missing or exists(select 1 from jsonb_to_recordset(p_upserts) r(slot text) where r.slot=a.slot))
      and obj.path !~ ('^user/'||uid::text||'/measurements/'||to_char(p_day,'YYYY-MM-DD')||'/(v2/(thumb_)?'||a.slot||'_[0-9a-f-]{36}|(thumb_)?'||a.slot||')[.]jpg$')
  ) then raise exception 'unsupported_legacy_measurement_photo_path'; end if;
  -- New paths must correspond to both existing, caller-owned Storage objects.
  if exists (
    select 1 from jsonb_to_recordset(p_upserts) r(storage_path text,thumb_path text)
    cross join lateral (values(r.storage_path),(r.thumb_path)) obj(path)
    where not exists(select 1 from storage.objects s where s.bucket_id='measurements-photos' and s.name=obj.path and s.owner_id=uid::text)
  ) then raise exception 'measurement_photo_upload_not_confirmed'; end if;

  insert into public.measurement_photo_retirements(user_id,object_path)
  select uid,obj.path from public.measurement_photo_assets a
  cross join lateral (values(a.storage_path),(a.thumb_path)) obj(path)
  where a.user_id=uid and a.day=p_day and obj.path ~
    ('^user/'||uid::text||'/measurements/'||to_char(p_day,'YYYY-MM-DD')||'/(v2/(thumb_)?'||a.slot||'_[0-9a-f-]{36}|(thumb_)?'||a.slot||')[.]jpg$')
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
  if not exists(select 1 from public.measurement_photo_assets where user_id=uid and day=p_day)
     and p_remove_missing then
    insert into public.measurement_photo_deletions(user_id,day,deleted_at) values(uid,p_day,now())
      on conflict(user_id,day) do update set deleted_at=excluded.deleted_at;
    delete from public.measurement_photo_history h where h.user_id=uid
      and (h.day=p_day or (h.day is null and h.date::text=to_char(p_day,'YYYY-MM-DD')));
  elsif exists(select 1 from public.measurement_photo_assets where user_id=uid and day=p_day) then
    delete from public.measurement_photo_deletions where user_id=uid and day=p_day;
  end if;
  return true;
end;
$$;
revoke all on function public.replace_measurement_photo_assets_v2(date,uuid,jsonb,jsonb,boolean) from public, anon;
grant execute on function public.replace_measurement_photo_assets_v2(date,uuid,jsonb,jsonb,boolean) to authenticated;
-- Service role is confined to the private retirement queue, not paths submitted by HTTP callers.
create function public.get_measurement_photo_cleanup_batch_v1(p_limit integer default 24)
returns table(user_id uuid, object_path text) language sql security definer set search_path='' as $$
 select q.user_id,q.object_path from public.measurement_photo_retirements q
 where q.confirmed_at is null and not exists(select 1 from public.measurement_photo_assets a where a.user_id=q.user_id and q.object_path in(a.storage_path,a.thumb_path))
 order by q.retired_at,q.object_path limit greatest(1,least(coalesce(p_limit,24),24));
$$;
revoke all on function public.get_measurement_photo_cleanup_batch_v1(integer) from public,anon,authenticated;
grant execute on function public.get_measurement_photo_cleanup_batch_v1(integer) to service_role;

create function public.ack_measurement_photo_cleanup_v1(p_user_id uuid,p_object_path text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from storage.objects s where s.bucket_id='measurements-photos' and s.name=p_object_path)
    or exists(select 1 from public.measurement_photo_assets a where a.user_id=p_user_id and p_object_path in(a.storage_path,a.thumb_path)) then return false; end if;
  update public.measurement_photo_retirements q set confirmed_at=coalesce(confirmed_at,now()) where q.user_id=p_user_id and q.object_path=p_object_path;
  return found;
end;
$$;
revoke all on function public.ack_measurement_photo_cleanup_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.ack_measurement_photo_cleanup_v1(uuid,text) to service_role;
create function public.ack_own_measurement_photo_cleanup_v1(p_object_path text)
returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null then raise exception 'authentication_required'; end if;
 return public.ack_measurement_photo_cleanup_v1(uid,p_object_path);
end;
$$;
revoke all on function public.ack_own_measurement_photo_cleanup_v1(text) from public,anon;
grant execute on function public.ack_own_measurement_photo_cleanup_v1(text) to authenticated;


-- Capability marker is installed in the same transaction as the safe write restrictions.
-- Returning false (if a later emergency pause is needed) fails closed for the new client.
create function public.measurement_photo_retirement_enabled_v1() returns boolean
language sql stable security invoker set search_path='' as $$
 select true;
$$;
revoke all on function public.measurement_photo_retirement_enabled_v1() from public,anon;
grant execute on function public.measurement_photo_retirement_enabled_v1() to authenticated;
notify pgrst,'reload schema';
commit;
