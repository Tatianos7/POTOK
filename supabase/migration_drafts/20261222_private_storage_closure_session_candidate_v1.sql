-- CANDIDATE ONLY: private Storage user-session fence for a future approved
-- account-retirement rollout. Never apply automatically. Staging inventory
-- 22 Dec: three private buckets; all 13 nonanonymous Staging accounts now
-- have canonical registration. Repeat the inventory before candidate deployment.
-- No Storage metadata DML, provider-owned table triggers, or service-role
-- modifications. Service-role bypass, already-issued signed URLs, pre-freeze
-- inflight reads/uploads, and actual provider bytes remain separate proofs.
-- Dependency: canonical owner_v1/assert_active_v1 plus retirement_fences_v1.

-- A read-only predicate is necessary: SELECT/list/download or requesting a
-- new signed capability may be in a read-only transaction. Requiring the
-- lock-taking assert_active_v1() from an RLS SELECT predicate would break it.
-- Read authorization must still observe a live session and ACTIVE closure
-- at a READ COMMITTED snapshot. No arguments or returned identity details.
create function potok_closure.private_storage_read_allowed_v1()
returns boolean language plpgsql stable security definer set search_path='pg_catalog' as $$
declare a uuid:=auth.uid(); claims jsonb:=auth.jwt(); sid uuid; now_at timestamptz;
begin
 if current_setting('transaction_isolation')<>'read committed' then return false; end if;
 if a is null or claims->>'role' is distinct from 'authenticated'
    or claims->>'sub' is distinct from a::text then return false; end if;
 if coalesce(claims->>'session_id','') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
    or coalesce(claims->>'exp','') !~ '^[0-9]{1,12}$' then return false; end if;
 sid:=(claims->>'session_id')::uuid; now_at:=statement_timestamp();
 if (claims->>'exp')::numeric<=extract(epoch from now_at) then return false; end if;
 return exists(select 1 from auth.users u
                join auth.sessions s on s.user_id=u.id and s.id=sid
                join potok_closure.accounts_v1 c on c.account_id=u.id
                where u.id=a and u.is_anonymous is false
                  and u.deleted_at is null
                  and (u.banned_until is null or u.banned_until<=now_at)
                  and (s.not_after is null or s.not_after>now_at)
                  and c.state='ACTIVE')
        and not exists(select 1 from potok_closure.retirement_fences_v1 f where f.account_id=a);
end $$;

-- Existing owner_v1/assert_active_v1 takes the same transaction locks and
-- lock-order as canonical freeze. The lock persists through metadata WRITE
-- commit, but is not evidence that provider bytes can never race independently.
create function potok_closure.private_storage_write_allowed_v1()
returns boolean language plpgsql volatile security definer set search_path='pg_catalog' as $$
begin
 if not potok_closure.private_storage_read_allowed_v1() then return false; end if;
 perform potok_closure.assert_active_v1();
 -- Check again after taking the canonical lock; fail closed if retired/banned.
 return potok_closure.private_storage_read_allowed_v1();
exception when insufficient_privilege or invalid_transaction_state then
 return false;
end $$;

revoke all on function potok_closure.private_storage_read_allowed_v1() from public,anon,authenticated,service_role;
revoke all on function potok_closure.private_storage_write_allowed_v1() from public,anon,authenticated,service_role;
-- A bound RLS policy needs function EXECUTE for the authenticated role.
-- No schema USAGE, table privileges, or exposed public RPC are granted.
grant execute on function potok_closure.private_storage_read_allowed_v1() to authenticated;
grant execute on function potok_closure.private_storage_write_allowed_v1() to authenticated;

-- Restrictive policies compose with existing canonical owner/path/immutable
-- and queue-delete checks. They don't create a permissive access path.
create policy closure_private_storage_select_v1 on storage.objects as restrictive
for select to authenticated using (case when bucket_id in ('measurements-photos','recipe-photos','user-exercise-media')
 then (select potok_closure.private_storage_read_allowed_v1()) else true end);
create policy closure_private_storage_insert_v1 on storage.objects as restrictive
for insert to authenticated with check (case when bucket_id in ('measurements-photos','recipe-photos','user-exercise-media')
 then (select potok_closure.private_storage_write_allowed_v1()) else true end);
create policy closure_private_storage_update_v1 on storage.objects as restrictive
for update to authenticated using (case when bucket_id in ('measurements-photos','recipe-photos','user-exercise-media')
 then (select potok_closure.private_storage_write_allowed_v1()) else true end)
with check (case when bucket_id in ('measurements-photos','recipe-photos','user-exercise-media')
 then (select potok_closure.private_storage_write_allowed_v1()) else true end);
create policy closure_private_storage_delete_v1 on storage.objects as restrictive
for delete to authenticated using (case when bucket_id in ('measurements-photos','recipe-photos','user-exercise-media')
 then (select potok_closure.private_storage_write_allowed_v1()) else true end);
create policy closure_private_storage_anon_v1 on storage.objects as restrictive
for all to anon using (bucket_id not in ('measurements-photos','recipe-photos','user-exercise-media'))
with check (bucket_id not in ('measurements-photos','recipe-photos','user-exercise-media'));
