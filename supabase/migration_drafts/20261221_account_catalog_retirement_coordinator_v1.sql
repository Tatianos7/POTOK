-- CANDIDATE ONLY. Install only after prior retirement/catalog/Free drafts.
-- No app endpoint or service_role grant. Exact temporarily protected manifest
-- and receipts are purged before terminal account marker. Does not claim
-- provider Storage/Auth or independent restore proof.
begin;
create table potok_closure.retirement_catalog_jobs_v1(
 account_id uuid primary key references potok_closure.retirement_fences_v1(account_id) on delete restrict,
 closure_key uuid not null unique,
 plan_digest text not null check(plan_digest ~ '^[0-9a-f]{64}$'),
 authorization_digest text not null check(authorization_digest ~ '^[0-9a-f]{64}$'),
 backup_ledger_digest text not null check(backup_ledger_digest ~ '^[0-9a-f]{64}$'),
 writer_fence_digest text not null check(writer_fence_digest ~ '^[0-9a-f]{64}$'),
 independent_anchor_digest text not null check(independent_anchor_digest ~ '^[0-9a-f]{64}$'),
 policy_digest text not null check(policy_digest ~ '^[0-9a-f]{64}$'),
 manifest jsonb not null check(jsonb_typeof(manifest)='object'),
 manifest_digest text not null check(manifest_digest=encode(sha256(convert_to(manifest::text,'UTF8')),'hex')),
 state text not null default 'PENDING' check(state in ('PENDING','RUNNING','VERIFIED')),
 running_xid text,
 receipt_digest text check(receipt_digest ~ '^[0-9a-f]{64}$'),
 check((state='RUNNING')=(running_xid is not null)),
 check((state='VERIFIED')=(receipt_digest is not null))
);
alter table potok_closure.retirement_catalog_jobs_v1 enable row level security;
revoke all on potok_closure.retirement_catalog_jobs_v1 from public,anon,authenticated,service_role;

create function potok_closure.catalog_retirement_binding_v1(p_owner uuid,p_key uuid,p_digest text)
returns potok_closure.retirement_catalog_jobs_v1 language plpgsql security definer set search_path='pg_catalog' as $$
declare f potok_closure.retirement_fences_v1%rowtype;
 j potok_closure.retirement_catalog_jobs_v1%rowtype;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'CATALOG_ERASURE_ISOLATION_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||p_owner::text,0));
 select * into strict f from potok_closure.retirement_fences_v1 where account_id=p_owner and closure_key=p_key for update;
 select * into strict j from potok_closure.retirement_catalog_jobs_v1 where account_id=p_owner and closure_key=p_key for update;
 if f.state not in ('FROZEN','REGISTRATION_REMOVED') or j.plan_digest is distinct from f.plan_digest
  or j.authorization_digest is distinct from f.authorization_digest or j.backup_ledger_digest is distinct from f.backup_ledger_digest
  or j.manifest_digest is distinct from p_digest then raise exception 'CATALOG_ERASURE_BINDING_MISMATCH';end if;
 if not exists(select 1 from potok_closure.retirement_policy_approvals_v1 a where a.account_id=p_owner and a.closure_key=p_key
     and a.category='published_shared_catalog' and a.decision='ANONYMIZE_APPROVED' and a.policy_digest=j.policy_digest and a.authorization_digest=f.authorization_digest)
  or not exists(select 1 from potok_closure.retirement_free_jobs_v1 q where q.account_id=p_owner and q.closure_key=p_key and q.state='VERIFIED'
     and q.plan_digest=f.plan_digest and q.authorization_digest=f.authorization_digest and q.backup_ledger_digest=f.backup_ledger_digest
     and q.writer_fence_digest=j.writer_fence_digest and q.independent_anchor_digest=j.independent_anchor_digest)
  then raise exception 'CATALOG_ERASURE_POLICY_OR_ROWS_REQUIRED';end if;
 if exists(select 1 from auth.sessions where user_id=p_owner) or exists(select 1 from auth.refresh_tokens where user_id=p_owner::text)
  then raise exception 'CATALOG_ERASURE_AUTH_FENCE_REQUIRED';end if;
 return j;
end $$;

create function potok_closure.authorize_catalog_erasure_v1(p_owner uuid,p_key uuid,p_digest text)
returns text language plpgsql security definer set search_path='pg_catalog' as $$
declare j potok_closure.retirement_catalog_jobs_v1%rowtype;
begin
 j:=potok_closure.catalog_retirement_binding_v1(p_owner,p_key,p_digest);
 if j.state='VERIFIED' then return 'applied';end if;
 if j.state<>'PENDING' or not exists(select 1 from potok_closure.retirement_fences_v1 where account_id=p_owner and closure_key=p_key and state='FROZEN')
  or potok_private_catalog_intake.account_catalog_erasure_manifest_v1(p_owner) is distinct from j.manifest
  then raise exception 'CATALOG_ERASURE_NOT_AUTHORIZED';end if;
 update potok_closure.retirement_catalog_jobs_v1 set state='RUNNING',running_xid=pg_current_xact_id()::text where account_id=p_owner and closure_key=p_key and state='PENDING';
 if not found then raise exception 'CATALOG_ERASURE_NOT_AUTHORIZED';end if;
 return 'ready';
end $$;

-- Funnel ordinary and privileged catalog writes through the same account lock.
-- During cleanup only the exact frozen row and approved action can be changed,
-- and only inside the protected coordinator's transaction.
create function potok_closure.guard_catalog_retirement_v1()
returns trigger language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid;b uuid;u uuid;rel text;old_row jsonb;new_row jsonb;approval jsonb;
begin
 if tg_table_schema<>'public' or tg_table_name not in ('foods','food_aliases') then raise exception 'CATALOG_ERASURE_UNKNOWN_RELATION';end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'CATALOG_ERASURE_ISOLATION_REQUIRED';end if;
 rel:=case when tg_table_name='foods' then 'foods' else 'aliases' end;
 if tg_op<>'INSERT' then old_row:=to_jsonb(old); a:=(old_row->>'created_by_user_id')::uuid;end if;
 if tg_op<>'DELETE' then new_row:=to_jsonb(new); b:=(new_row->>'created_by_user_id')::uuid;end if;
 -- Include old and new attribution; deterministic order on reassignment.
 for u in select distinct x from unnest(array[a,b]) x where x is not null order by x loop
  perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||u::text,0));
 end loop;
 if b is not null and exists(select 1 from potok_closure.retirement_fences_v1 where account_id=b) then raise exception 'CATALOG_ERASURE_WRITE_FENCED' using errcode='42501';end if;
 if a is not null and exists(select 1 from potok_closure.retirement_fences_v1 where account_id=a) then
  select item into approval from potok_closure.retirement_catalog_jobs_v1 j
   join potok_closure.retirement_fences_v1 f on f.account_id=j.account_id and f.closure_key=j.closure_key
   cross join lateral jsonb_array_elements(j.manifest->rel) item
   where j.account_id=a and j.state='RUNNING' and j.running_xid=pg_current_xact_id()::text and f.state='FROZEN'
    and f.plan_digest=j.plan_digest and f.authorization_digest=j.authorization_digest and f.backup_ledger_digest=j.backup_ledger_digest
    and item->>'id'=old_row->>'id'
    and item->>'before'=encode(sha256(convert_to(old_row::text,'UTF8')),'hex');
  if approval is null then raise exception 'CATALOG_ERASURE_WRITE_FENCED' using errcode='42501';end if;
  if tg_op='DELETE' and approval->>'action'='delete_personal' and old_row->>'source'='user' and old_row->>'verified'='false' then return old;end if;
  if tg_op='UPDATE' and rel='foods' and b is null and approval->>'action'='scrub_shared_author'
   and encode(sha256(convert_to((new_row-'created_by_user_id'-'updated_at')::text,'UTF8')),'hex')=approval->>'preserve'
   then return new;end if;
  raise exception 'CATALOG_ERASURE_WRITE_FENCED' using errcode='42501';
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger retirement_catalog_fence_v1 before insert or update or delete on public.foods for each row execute function potok_closure.guard_catalog_retirement_v1();
create trigger retirement_catalog_fence_v1 before insert or update or delete on public.food_aliases for each row execute function potok_closure.guard_catalog_retirement_v1();

create function potok_closure.record_catalog_erasure_v1(p_owner uuid,p_key uuid,p_digest text)
returns boolean language plpgsql security definer set search_path='pg_catalog' as $$
declare j potok_closure.retirement_catalog_jobs_v1%rowtype;
begin
 j:=potok_closure.catalog_retirement_binding_v1(p_owner,p_key,p_digest);
 if j.state<>'RUNNING' or j.running_xid is distinct from pg_current_xact_id()::text
  or exists(select 1 from public.foods where created_by_user_id=p_owner)
  or exists(select 1 from public.food_aliases where created_by_user_id=p_owner)
 then raise exception 'CATALOG_ERASURE_RECEIPT_REQUIRED';end if;
 update potok_closure.retirement_catalog_jobs_v1 set state='VERIFIED',running_xid=null,
  receipt_digest=encode(sha256(convert_to(jsonb_build_array('catalog_scope_verified_v1',p_owner,p_key,j.plan_digest,j.manifest_digest)::text,'UTF8')),'hex')
 where account_id=p_owner and closure_key=p_key and state='RUNNING';
 return found;
end $$;

create function potok_closure.assert_completed_catalog_cleanup_job_v1(p_owner uuid,p_key uuid,p_plan_digest text)
returns void language plpgsql security definer set search_path='pg_catalog' as $$
declare j potok_closure.retirement_catalog_jobs_v1%rowtype;
begin
 select * into strict j from potok_closure.retirement_catalog_jobs_v1 where account_id=p_owner and closure_key=p_key for update;
 j:=potok_closure.catalog_retirement_binding_v1(p_owner,p_key,j.manifest_digest);
 if j.state<>'VERIFIED' or j.plan_digest is distinct from p_plan_digest
  or not exists(select 1 from potok_closure.retirement_evidence_v1 e where e.account_id=p_owner and e.closure_key=p_key
   and e.plan_digest=j.plan_digest and e.catalog_receipt_digest=j.receipt_digest)
  or exists(select 1 from public.foods where created_by_user_id=p_owner) or exists(select 1 from public.food_aliases where created_by_user_id=p_owner)
 then raise exception 'CATALOG_ERASURE_VERIFIED_RECEIPT_REQUIRED';end if;
 -- A receipt is not enough: verify preserved public content and deleted IDs
 -- against the original exact manifest again immediately before completion.
 if exists(select 1 from jsonb_array_elements(j.manifest->'foods') i where
  (i->>'action'='delete_personal' and exists(select 1 from public.foods f where f.id=(i->>'id')::uuid))
  or (i->>'action'='scrub_shared_author' and not exists(select 1 from public.foods f where f.id=(i->>'id')::uuid and f.created_by_user_id is null
   and encode(sha256(convert_to((to_jsonb(f)-'created_by_user_id'-'updated_at')::text,'UTF8')),'hex')=i->>'preserve')))
  or exists(select 1 from jsonb_array_elements(j.manifest->'aliases') i where exists(select 1 from public.food_aliases x where x.id=(i->>'id')::uuid))
 then raise exception 'CATALOG_ERASURE_FINAL_READBACK_CHANGED';end if;
end $$;
create function potok_closure.purge_completed_catalog_cleanup_job_v1(p_owner uuid,p_key uuid,p_plan_digest text)
returns void language plpgsql security definer set search_path='pg_catalog' as $$
begin
 if exists(select 1 from auth.users where id=p_owner) or not exists(select 1 from potok_closure.retirement_fences_v1 where account_id=p_owner and closure_key=p_key and state='REGISTRATION_REMOVED') then raise exception 'CATALOG_ERASURE_COMPLETION_BINDING';end if;
 perform potok_closure.assert_completed_catalog_cleanup_job_v1(p_owner,p_key,p_plan_digest);
 delete from potok_closure.retirement_catalog_jobs_v1 where account_id=p_owner and closure_key=p_key and state='VERIFIED';
 if not found then raise exception 'CATALOG_ERASURE_RECEIPT_REQUIRED';end if;
end $$;
revoke all on function potok_closure.catalog_retirement_binding_v1(uuid,uuid,text),
 potok_closure.authorize_catalog_erasure_v1(uuid,uuid,text),potok_closure.guard_catalog_retirement_v1(),
 potok_closure.record_catalog_erasure_v1(uuid,uuid,text),potok_closure.assert_completed_catalog_cleanup_job_v1(uuid,uuid,text),
 potok_closure.purge_completed_catalog_cleanup_job_v1(uuid,uuid,text) from public,anon,authenticated,service_role;
commit;
