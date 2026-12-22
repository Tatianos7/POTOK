-- DRAFT ONLY; isolated rehearsal. Install only after exact Stage policy review.
-- Enrolled owners use immutable upload paths; the old cover remains until a
-- durable link/retirement record commits. Non-enrolled behavior is unchanged.
create table potok_closure.recipe_cover_operations_v1(
 operation_id uuid primary key,
 account_id uuid not null references auth.users(id) on delete restrict,
 recipe_id uuid not null,
 expected_path text,
 new_path text,
 object_id uuid,
 object_version text,
 tx_id bigint not null,
 state text not null check(state in ('PENDING','LINKED')),
 unique(new_path)
);
create table potok_closure.recipe_cover_retirements_v1(
 account_id uuid not null references auth.users(id) on delete restrict,
 recipe_id uuid not null,
 path text primary key,
 object_id uuid not null,
 object_version text not null,
 queued_at timestamptz not null default clock_timestamp(),
 confirmed_at timestamptz
);
create table potok_closure.recipe_cover_reservations_v1(
 operation_id uuid primary key,account_id uuid not null references auth.users(id) on delete restrict,recipe_id uuid not null,
 expected_path text,new_path text not null unique,state text not null check(state in ('OPEN','LINKED','ABANDONED')),
 created_at timestamptz not null default clock_timestamp()
);
alter table potok_closure.recipe_cover_reservations_v1 enable row level security;
revoke all on potok_closure.recipe_cover_reservations_v1 from public,anon,authenticated,service_role;
alter table potok_closure.recipe_cover_operations_v1 enable row level security;
alter table potok_closure.recipe_cover_retirements_v1 enable row level security;
revoke all on potok_closure.recipe_cover_operations_v1,potok_closure.recipe_cover_retirements_v1 from public,anon,authenticated,service_role;

create function potok_closure.recipe_versioned_path_v1(p_owner uuid,p_recipe uuid,p_path text)
returns boolean language sql immutable security invoker set search_path='pg_catalog' as $$
 select coalesce(p_path ~ ('^user/'||p_owner::text||'/recipes/'||p_recipe::text||'/cover_[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}[.]jpg$'),false)
$$;
revoke all on function potok_closure.recipe_versioned_path_v1(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function potok_closure.recipe_versioned_path_v1(uuid,uuid,text) to authenticated;

-- Used only in Storage insert policy. No caller-provided different owner.
create function potok_closure.recipe_cover_path_unused_v1(p_path text)
returns boolean language sql stable security definer set search_path='pg_catalog' as $$
 select auth.uid() is not null and
 potok_closure.private_media_stage_live_session_v1() is true and
 potok_closure.private_media_stage_self_enrolled_v1() is true and
 split_part(p_path,'/',2)=auth.uid()::text and
 not exists(select 1 from potok_closure.recipe_cover_operations_v1 where new_path=p_path)
 and not exists(select 1 from potok_closure.recipe_cover_retirements_v1 where path=p_path)
$$;
revoke all on function potok_closure.recipe_cover_path_unused_v1(text) from public,anon,authenticated,service_role;
grant execute on function potok_closure.recipe_cover_path_unused_v1(text) to authenticated;
-- Preserve the existing fixed path branch byte-for-byte; allow the new
-- exact owner/recipe versioned path exclusively for live enrolled users.
-- The separate restrictive insert policy additionally requires reservation.
alter policy potok_recipe_photo_owner_guard_v1 on storage.objects
 using(bucket_id<>'recipe-photos' or ((select auth.uid()) is not null and
 (name ~ ('^user/'||(select auth.uid())::text||'/recipes/[0-9a-f-]{36}/cover[.]jpg$')
 or ((select potok_closure.private_media_stage_self_enrolled_v1()) is true
 and (select potok_closure.private_media_stage_live_session_v1()) is true
 and exists(select from public.recipes r where r.user_id=(select auth.uid())
 and potok_closure.recipe_versioned_path_v1(r.user_id,r.id,storage.objects.name))))))
 with check(bucket_id<>'recipe-photos' or ((select auth.uid()) is not null and
 (name ~ ('^user/'||(select auth.uid())::text||'/recipes/[0-9a-f-]{36}/cover[.]jpg$')
 or ((select potok_closure.private_media_stage_self_enrolled_v1()) is true
 and (select potok_closure.private_media_stage_live_session_v1()) is true
 and exists(select from public.recipes r where r.user_id=(select auth.uid())
 and potok_closure.recipe_versioned_path_v1(r.user_id,r.id,storage.objects.name))))));
alter policy recipe_stage_insert_fix_v1 on storage.objects with check (
 bucket_id='recipe-photos' and (select potok_closure.private_media_stage_self_enrolled_v1()) is true
 and (select potok_closure.private_media_stage_live_session_v1()) is true
 and storage.allow_only_operation('storage.object.upload')
 and (owner is null or owner=(select auth.uid())) and (owner_id is null or owner_id=(select auth.uid())::text)
 and potok_closure.recipe_cover_path_unused_v1(name)
 and exists(select from public.recipes r where r.user_id=(select auth.uid())
 and potok_closure.recipe_versioned_path_v1(r.user_id,r.id,storage.objects.name)));
alter policy recipe_stage_insert_only_v1 on storage.objects with check (
 bucket_id is distinct from 'recipe-photos' or (select potok_closure.private_media_stage_self_enrolled_v1()) is false
 or ((select potok_closure.private_media_stage_live_session_v1()) is true and storage.allow_only_operation('storage.object.upload')
 and (owner is null or owner=(select auth.uid())) and (owner_id is null or owner_id=(select auth.uid())::text)
 and potok_closure.recipe_cover_path_unused_v1(name)
 and exists(select from public.recipes r where r.user_id=(select auth.uid())
 and potok_closure.recipe_versioned_path_v1(r.user_id,r.id,storage.objects.name))));
-- No enrolled direct overwrite or deletion, even for an old path.
alter policy recipe_stage_update_only_v1 on storage.objects
 using(bucket_id is distinct from 'recipe-photos' or (select potok_closure.private_media_stage_self_enrolled_v1()) is false)
 with check(bucket_id is distinct from 'recipe-photos' or (select potok_closure.private_media_stage_self_enrolled_v1()) is false);
alter policy recipe_stage_delete_only_v1 on storage.objects
 using(bucket_id is distinct from 'recipe-photos' or (select potok_closure.private_media_stage_self_enrolled_v1()) is false);
alter policy recipe_stage_row_live_v1 on public.recipes
 with check((select potok_closure.private_media_stage_self_enrolled_v1()) is false
 or ((select potok_closure.private_media_stage_live_session_v1()) is true and
 (image is null or image='' or image='user/'||user_id::text||'/recipes/'||id::text||'/cover.jpg'
 or potok_closure.recipe_versioned_path_v1(user_id,id,image))));

-- Reject direct pointer changes, including attempts through unrelated
-- security-definer functions; only a transaction-local exact receipt permits
-- the switch. No mutable client-provided session settings are used as proof.
create function potok_closure.recipe_cover_pointer_guard_v1()
returns trigger language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid; target text; previous text; o storage.objects%rowtype;
begin
 a:=case when tg_op='DELETE' then old.user_id else new.user_id end;
 if tg_op='UPDATE' and (old.user_id is distinct from new.user_id or old.id is distinct from new.id)
 and (potok_closure.private_media_stage_enrolled_v1(old.user_id) is true or potok_closure.private_media_stage_enrolled_v1(new.user_id) is true)
 then raise exception 'RECIPE_COVER_IDENTITY_CHANGE'; end if;
 if potok_closure.private_media_stage_enrolled_v1(a) is not true then
  if tg_op='DELETE' then return old; else return new; end if;
 end if;
 if tg_op<>'DELETE' and (tg_op='INSERT' or new.image is distinct from old.image) then
  previous:=case when tg_op='UPDATE' then nullif(old.image,'') else null end;
  target:=nullif(new.image,'');
  if tg_op='INSERT' and target is null then return new; end if;
  if not exists(select from potok_closure.recipe_cover_operations_v1 op
   where op.account_id=a and op.recipe_id=new.id and op.state='PENDING' and op.tx_id=txid_current()
   and op.expected_path is not distinct from previous and op.new_path is not distinct from target)
  then raise exception 'RECIPE_COVER_RECEIPT_REQUIRED'; end if;
 end if;
 if tg_op='DELETE' or (tg_op='UPDATE' and new.image is distinct from old.image) then
  if nullif(old.image,'') is not null then
   if old.image<>'user/'||a::text||'/recipes/'||old.id::text||'/cover.jpg'
   and not potok_closure.recipe_versioned_path_v1(a,old.id,old.image)
   then raise exception 'RECIPE_OLD_COVER_PATH_INVALID'; end if;
   select * into o from storage.objects where bucket_id='recipe-photos' and name=old.image
    and (owner is not null or owner_id is not null) and (owner is null or owner=a) and (owner_id is null or owner_id=a::text)
    and archived_at is null and is_delete_marker is not true and version is not null;
   if not found then raise exception 'RECIPE_OLD_COVER_UNVERIFIED'; end if;
   insert into potok_closure.recipe_cover_retirements_v1(account_id,recipe_id,path,object_id,object_version)
   values(a,old.id,old.image,o.id,o.version);
  end if;
 end if;
 if tg_op='DELETE' then return old; else return new; end if;
end $$;
revoke all on function potok_closure.recipe_cover_pointer_guard_v1() from public,anon,authenticated,service_role;
create trigger recipe_cover_pointer_guard_v1 before insert or update or delete on public.recipes
for each row execute function potok_closure.recipe_cover_pointer_guard_v1();

-- Atomic owner/session-bound CAS and durable idempotency. Provider byte
-- validation and cleanup worker remain separate release requirements.
create function public.recipe_cover_link_v1(p_op uuid,p_recipe uuid,p_expected text,p_new text)
returns text language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid:=auth.uid(); r public.recipes%rowtype; o storage.objects%rowtype; prior potok_closure.recipe_cover_operations_v1%rowtype; reserved potok_closure.recipe_cover_reservations_v1%rowtype;
begin
 if a is null or p_op is null or p_recipe is null or
 potok_closure.private_media_stage_live_session_v1() is not true or
 potok_closure.private_media_stage_enrolled_v1(a) is not true
 then raise exception 'RECIPE_COVER_SESSION_REQUIRED'; end if;
 if p_expected is not distinct from p_new then raise exception 'RECIPE_COVER_NOOP'; end if;
 select * into r from public.recipes where id=p_recipe and user_id=a for update;
 if not found then raise exception 'RECIPE_COVER_NOT_FOUND'; end if;
 select * into prior from potok_closure.recipe_cover_operations_v1 where operation_id=p_op;
 if found then
  if prior.account_id=a and prior.recipe_id=p_recipe and prior.state='LINKED' and
   prior.expected_path is not distinct from p_expected and prior.new_path is not distinct from p_new
   and nullif(r.image,'') is not distinct from p_new then return 'already_linked'; end if;
  raise exception 'RECIPE_COVER_OPERATION_CONFLICT';
 end if;
 if nullif(r.image,'') is distinct from p_expected then raise exception 'RECIPE_COVER_POINTER_CHANGED'; end if;
 if p_new is not null then
  select * into reserved from potok_closure.recipe_cover_reservations_v1 where operation_id=p_op for update;
  if not found or reserved.account_id<>a or reserved.recipe_id<>p_recipe or reserved.new_path<>p_new
  or reserved.expected_path is distinct from p_expected or reserved.state<>'OPEN'
  then raise exception 'RECIPE_COVER_RESERVATION_REQUIRED'; end if;
  if not potok_closure.recipe_versioned_path_v1(a,p_recipe,p_new)
 or exists(select from potok_closure.recipe_cover_retirements_v1 where path=p_new)
 or exists(select from potok_closure.recipe_cover_operations_v1 where new_path=p_new)
 then raise exception 'RECIPE_COVER_NEW_PATH_INVALID'; end if;
  select * into o from storage.objects where bucket_id='recipe-photos' and name=p_new
 and (owner is not null or owner_id is not null) and (owner is null or owner=a) and (owner_id is null or owner_id=a::text)
 and archived_at is null and is_delete_marker is not true and version is not null and updated_at is not null
 and coalesce(metadata->>'size','') ~ '^[0-9]{1,8}$'
 and coalesce(trim(both '"' from metadata->>'eTag'),'') ~ '^[0-9a-fA-F]{32}(-[0-9]+)?$'
 and coalesce(metadata->>'mimetype','') in ('image/jpeg','image/png','image/webp');
  if not found or (o.metadata->>'size')::integer not between 4 and 5242880 then raise exception 'RECIPE_COVER_NEW_OBJECT_INVALID'; end if;
 end if;
 insert into potok_closure.recipe_cover_operations_v1 values(p_op,a,p_recipe,p_expected,p_new,o.id,o.version,txid_current(),'PENDING');
 update public.recipes set image=p_new where id=p_recipe and user_id=a;
 update potok_closure.recipe_cover_operations_v1 set state='LINKED' where operation_id=p_op;
 if p_new is not null then update potok_closure.recipe_cover_reservations_v1 set state='LINKED' where operation_id=p_op; end if;
 return 'linked';
end $$;
revoke all on function public.recipe_cover_link_v1(uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.recipe_cover_link_v1(uuid,uuid,text,text) to authenticated;

-- Reservation precedes any provider upload. A lost upload/result stays
-- recorded; the expiry collector can later retire an unlinked object only.
create function public.recipe_cover_reserve_v1(p_op uuid,p_recipe uuid,p_expected text)
returns text language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid:=auth.uid(); r public.recipes%rowtype; prior potok_closure.recipe_cover_reservations_v1%rowtype; target text;
begin
 if a is null or p_op is null or p_recipe is null or potok_closure.private_media_stage_live_session_v1() is not true
 or potok_closure.private_media_stage_enrolled_v1(a) is not true then raise exception 'RECIPE_COVER_SESSION_REQUIRED'; end if;
 select * into r from public.recipes where id=p_recipe and user_id=a for update;
 if not found or nullif(r.image,'') is distinct from p_expected then raise exception 'RECIPE_COVER_POINTER_CHANGED'; end if;
 target:='user/'||a::text||'/recipes/'||p_recipe::text||'/cover_'||p_op::text||'.jpg';
 select * into prior from potok_closure.recipe_cover_reservations_v1 where operation_id=p_op;
 if found then
  if prior.account_id=a and prior.recipe_id=p_recipe and prior.state='OPEN'
   and prior.expected_path is not distinct from p_expected then return prior.new_path; end if;
  raise exception 'RECIPE_COVER_OPERATION_CONFLICT';
 end if;
 if exists(select from storage.objects where bucket_id='recipe-photos' and name=target)
 or exists(select from potok_closure.recipe_cover_retirements_v1 where path=target)
 or exists(select from potok_closure.recipe_cover_operations_v1 where new_path=target)
 then raise exception 'RECIPE_COVER_TARGET_CONFLICT'; end if;
 insert into potok_closure.recipe_cover_reservations_v1(operation_id,account_id,recipe_id,expected_path,new_path,state)
 values(p_op,a,p_recipe,p_expected,target,'OPEN');
 return target;
end $$;
revoke all on function public.recipe_cover_reserve_v1(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.recipe_cover_reserve_v1(uuid,uuid,text) to authenticated;

-- Internal worker entry. Expired reservations never regain OPEN. A late
-- upload following expiration is found on subsequent runs and queued; never
-- delete a linked/current object or guess ownership.
create function potok_closure.collect_recipe_cover_reservation_v1(p_op uuid)
returns text language plpgsql security definer set search_path='pg_catalog' as $$
declare v potok_closure.recipe_cover_reservations_v1%rowtype; o storage.objects%rowtype;
begin
 select * into v from potok_closure.recipe_cover_reservations_v1 where operation_id=p_op;
 if not found then return 'missing'; end if;
 perform 1 from public.recipes where id=v.recipe_id for update;
 select * into v from potok_closure.recipe_cover_reservations_v1 where operation_id=p_op for update;
 if v.state='LINKED' or exists(select from public.recipes where image=v.new_path) then return 'linked'; end if;
 if v.state='OPEN' and v.created_at>clock_timestamp()-interval '1 hour' then return 'pending'; end if;
 if v.state='OPEN' then update potok_closure.recipe_cover_reservations_v1 set state='ABANDONED' where operation_id=p_op; end if;
 select * into o from storage.objects where bucket_id='recipe-photos' and name=v.new_path;
 if not found then return 'abandoned_no_object'; end if;
 if (o.owner is null and o.owner_id is null) or (o.owner is not null and o.owner<>v.account_id)
 or (o.owner_id is not null and o.owner_id<>v.account_id::text) or o.version is null
 or o.archived_at is not null or o.is_delete_marker is true then return 'blocked_identity'; end if;
 insert into potok_closure.recipe_cover_retirements_v1(account_id,recipe_id,path,object_id,object_version)
 values(v.account_id,v.recipe_id,v.new_path,o.id,o.version) on conflict(path) do nothing;
 if not exists(select from potok_closure.recipe_cover_retirements_v1 r where r.path=v.new_path and r.account_id=v.account_id and r.object_id=o.id and r.object_version=o.version)
 then return 'blocked_identity'; end if;
 return 'queued';
end $$;
revoke all on function potok_closure.collect_recipe_cover_reservation_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function potok_closure.collect_recipe_cover_reservation_v1(uuid) to service_role;

-- Physical retirement is exclusively the trusted provider worker's job.
-- A database row is not a storage deletion receipt. The worker must check
-- authenticated provider object bytes/absence independently and must never
-- delete storage.objects directly. Keep permanent path reservation thereafter.
alter table potok_closure.recipe_cover_retirements_v1 add column attempt_at timestamptz;
create function potok_closure.claim_recipe_cover_retirement_v1(p_path text)
returns jsonb language plpgsql security definer set search_path='pg_catalog' as $$
declare r potok_closure.recipe_cover_retirements_v1%rowtype; o storage.objects%rowtype;
begin
 select * into r from potok_closure.recipe_cover_retirements_v1 where path=p_path for update;
 if not found or potok_closure.private_media_stage_enrolled_v1(r.account_id) is not true then return null; end if;
 if exists(select from public.recipes where image=r.path) then return null; end if;
 if r.path<>'user/'||r.account_id::text||'/recipes/'||r.recipe_id::text||'/cover.jpg'
 and not potok_closure.recipe_versioned_path_v1(r.account_id,r.recipe_id,r.path) then return null; end if;
 select * into o from storage.objects where bucket_id='recipe-photos' and name=r.path;
 if found and (o.id<>r.object_id or o.version is distinct from r.object_version
 or (o.owner is null and o.owner_id is null) or (o.owner is not null and o.owner<>r.account_id)
 or (o.owner_id is not null and o.owner_id<>r.account_id::text)
 or o.archived_at is not null or o.is_delete_marker is true) then return null; end if;
 if r.confirmed_at is not null and found then return null; end if;
 if r.confirmed_at is null then update potok_closure.recipe_cover_retirements_v1 set attempt_at=coalesce(attempt_at,clock_timestamp()) where path=r.path; end if;
 return jsonb_build_object('owner',r.account_id,'recipe',r.recipe_id,'path',r.path,'objectId',r.object_id,'version',r.object_version,'confirmed',r.confirmed_at is not null);
end $$;
revoke all on function potok_closure.claim_recipe_cover_retirement_v1(text) from public,anon,authenticated,service_role;
grant execute on function potok_closure.claim_recipe_cover_retirement_v1(text) to service_role;
create function potok_closure.confirm_recipe_cover_retirement_v1(p_path text,p_object uuid,p_version text)
returns boolean language plpgsql security definer set search_path='pg_catalog' as $$
declare r potok_closure.recipe_cover_retirements_v1%rowtype;
begin
 select * into r from potok_closure.recipe_cover_retirements_v1 where path=p_path for update;
 if not found or r.attempt_at is null or r.object_id<>p_object or r.object_version is distinct from p_version
 or exists(select from public.recipes where image=r.path)
 or exists(select from storage.objects where bucket_id='recipe-photos' and name=r.path)
 then return false; end if;
 update potok_closure.recipe_cover_retirements_v1 set confirmed_at=coalesce(confirmed_at,clock_timestamp()) where path=r.path;
 return true;
end $$;
revoke all on function potok_closure.confirm_recipe_cover_retirement_v1(text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function potok_closure.confirm_recipe_cover_retirement_v1(text,uuid,text) to service_role;
