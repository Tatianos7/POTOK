-- CANDIDATE ONLY. Bounded truly anonymous service fact minimization.
-- No actor ID, pseudonym, request/revision ID, raw bytes, reason, timestamp,
-- authority digest or per-person row survives in the global fact aggregate.
-- Shared cryptographic events and recipe decisions are NOT rewritten here:
-- canonical revisions / publication still reference them. Nonempty actor or
-- reviewer paths fail closed until those canonical mechanisms are remodeled.
create table potok_closure.anonymous_service_review_totals_v1 (
 category text primary key check(category='access_review'), total bigint not null check(total>=0)
);
alter table potok_closure.anonymous_service_review_totals_v1 enable row level security;
revoke all on potok_closure.anonymous_service_review_totals_v1 from public,anon,authenticated,service_role;
create table potok_closure.retirement_service_jobs_v1 (
 account_id uuid primary key references potok_closure.retirement_fences_v1(account_id) on delete restrict,
 closure_key uuid not null unique,
 plan_digest text not null check(plan_digest ~ '^[0-9a-f]{64}$'),
 authorization_digest text not null check(authorization_digest ~ '^[0-9a-f]{64}$'),
 backup_ledger_digest text not null check(backup_ledger_digest ~ '^[0-9a-f]{64}$'),
 independent_anchor_digest text not null check(independent_anchor_digest ~ '^[0-9a-f]{64}$'),
 writer_fence_digest text not null check(writer_fence_digest ~ '^[0-9a-f]{64}$'),
 approved_policy_digest text not null check(approved_policy_digest ~ '^[0-9a-f]{64}$'),
 reviewed_unlinked_scope_digest text not null check(reviewed_unlinked_scope_digest ~ '^[0-9a-f]{64}$'),
 expected_attestations bigint not null check(expected_attestations>=0),
 state text not null default 'PENDING' check(state in ('PENDING','RUNNING','VERIFIED')),
 result_count bigint,
 check((state='VERIFIED')=(result_count is not null))
);
alter table potok_closure.retirement_service_jobs_v1 enable row level security;
revoke all on potok_closure.retirement_service_jobs_v1 from public,anon,authenticated,service_role;

create function potok_closure.assert_attestation_fk_graph_v1() returns void language plpgsql security definer set search_path='pg_catalog' as $$
begin
 if exists(
 with expected(relation,conname,definition) as(values
 ('potok_control.access_attestations','access_attestations_previous_fk','FOREIGN KEY (account_id, capability, previous_attestation_id) REFERENCES potok_control.access_attestations(account_id, capability, attestation_id) ON DELETE RESTRICT'),
 ('potok_food_evidence.exact_events_v2','exact_events_v2_actor_id_authority_attestation_id_fkey','FOREIGN KEY (actor_id, authority_attestation_id) REFERENCES potok_control.access_attestations(account_id, attestation_id) ON DELETE RESTRICT'),
 ('potok_food_evidence.review_events_v1','review_events_v1_actor_id_authority_attestation_id_fkey','FOREIGN KEY (actor_id, authority_attestation_id) REFERENCES potok_control.access_attestations(account_id, attestation_id) ON DELETE RESTRICT'),
 ('potok_nonfood.events_v1','events_v1_actor_id_authority_id_fkey','FOREIGN KEY (actor_id, authority_id) REFERENCES potok_control.access_attestations(account_id, attestation_id) ON DELETE RESTRICT'),
 ('public.user_profiles','user_profiles_admin_provenance_fk','FOREIGN KEY (user_id, admin_provenance_id) REFERENCES potok_control.access_attestations(account_id, attestation_id) ON DELETE RESTRICT'),
 ('public.user_profiles','user_profiles_premium_provenance_fk','FOREIGN KEY (user_id, premium_provenance_id) REFERENCES potok_control.access_attestations(account_id, attestation_id) ON DELETE RESTRICT')
 ), observed as(
 select ns.nspname::text||'.'||rel.relname::text,c.conname::text,replace(pg_get_constraintdef(c.oid),'REFERENCES public.','REFERENCES ')
 from pg_constraint c join pg_class rel on rel.oid=c.conrelid join pg_namespace ns on ns.oid=rel.relnamespace
 where c.contype='f' and c.confrelid='potok_control.access_attestations'::regclass
 )
 (select * from expected except select * from observed) union all (select * from observed except select * from expected)
 ) then raise exception 'RETIREMENT_SERVICE_FK_DRIFT';end if;
end $$;

create function potok_closure.guard_service_retirement_actor_v1() returns trigger
language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid; b uuid; key text;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'READ_COMMITTED_TRANSACTION_REQUIRED';end if;
 key:=case when tg_table_schema='potok_control' and tg_table_name='access_attestations' then 'account_id'
  when tg_table_schema='potok_recipe_review' and tg_table_name='decisions_v1' then 'reviewer_id'
  else 'actor_id' end;
 a:=(to_jsonb(new)->>key)::uuid;
 if a is null then raise exception 'RETIREMENT_SERVICE_OWNER_UNKNOWN';end if;
 if tg_op='UPDATE' then
  b:=(to_jsonb(old)->>key)::uuid;
  if a is distinct from b then raise exception 'RETIREMENT_SERVICE_OWNER_CHANGED';end if;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||a::text,0));
 if exists(select 1 from potok_closure.retirement_fences_v1 where account_id=a) then raise exception 'RETIREMENT_SERVICE_WRITE_FENCED' using errcode='42501';end if;
 return new;
end $$;
create trigger retirement_service_write_fence_v1 before insert or update on potok_control.access_attestations for each row execute function potok_closure.guard_service_retirement_actor_v1();
create trigger retirement_service_write_fence_v1 before insert or update on potok_food_evidence.exact_events_v2 for each row execute function potok_closure.guard_service_retirement_actor_v1();
create trigger retirement_service_write_fence_v1 before insert or update on potok_food_evidence.exact_requests_v2 for each row execute function potok_closure.guard_service_retirement_actor_v1();
create trigger retirement_service_write_fence_v1 before insert or update on potok_food_evidence.review_events_v1 for each row execute function potok_closure.guard_service_retirement_actor_v1();
create trigger retirement_service_write_fence_v1 before insert or update on potok_food_evidence.review_requests_v1 for each row execute function potok_closure.guard_service_retirement_actor_v1();
create trigger retirement_service_write_fence_v1 before insert or update on potok_nonfood.events_v1 for each row execute function potok_closure.guard_service_retirement_actor_v1();
create trigger retirement_service_write_fence_v1 before insert or update on potok_nonfood.receipts_v1 for each row execute function potok_closure.guard_service_retirement_actor_v1();
create trigger retirement_service_write_fence_v1 before insert or update on potok_recipe_review.decisions_v1 for each row execute function potok_closure.guard_service_retirement_actor_v1();
-- Preserve original UPDATE and TRUNCATE guards; DELETE only in exact protected
-- job transaction. Never bypass triggers, replica role or constraint checks.
drop trigger reject_access_attestation_update_delete_v2 on potok_control.access_attestations;
create trigger reject_access_attestation_update_delete_v2 before update on potok_control.access_attestations for each row execute function potok_control.reject_access_attestation_mutation_v2();
create function potok_closure.guard_attestation_retirement_delete_v1() returns trigger language plpgsql security definer set search_path='pg_catalog' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||old.account_id::text,0));
 if not exists(select 1 from potok_closure.retirement_service_jobs_v1 j join potok_closure.retirement_fences_v1 f on f.account_id=j.account_id and f.closure_key=j.closure_key
 where j.account_id=old.account_id and j.state='RUNNING' and f.state='FROZEN' and f.plan_digest=j.plan_digest and f.authorization_digest=j.authorization_digest and f.backup_ledger_digest=j.backup_ledger_digest)
 then raise exception 'IMMUTABLE_ACCESS_ATTESTATION' using errcode='42501';end if;
 return old;
end $$;
create trigger retirement_attestation_delete_guard_v1 before delete on potok_control.access_attestations for each row execute function potok_closure.guard_attestation_retirement_delete_v1();

create function potok_closure.minimize_unlinked_service_history_v1(p_account uuid,p_closure_key uuid,p_plan_digest text)
returns jsonb language plpgsql security definer set search_path='pg_catalog' as $$
declare f potok_closure.retirement_fences_v1%rowtype;j potok_closure.retirement_service_jobs_v1%rowtype;n bigint;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'READ_COMMITTED_TRANSACTION_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended('potok-entitlement-v2:'||p_account::text||':admin',0));
 perform 1 from auth.users where id=p_account for share;
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||p_account::text,0));
 select * into strict f from potok_closure.retirement_fences_v1 where account_id=p_account and closure_key=p_closure_key for update;
 select * into strict j from potok_closure.retirement_service_jobs_v1 where account_id=p_account and closure_key=p_closure_key for update;
 if f.state<>'FROZEN' or f.plan_digest is distinct from p_plan_digest or j.plan_digest<>f.plan_digest or j.authorization_digest<>f.authorization_digest or j.backup_ledger_digest<>f.backup_ledger_digest then raise exception 'RETIREMENT_SERVICE_BINDING_MISMATCH';end if;
 if exists(select 1 from auth.sessions where user_id=p_account) or exists(select 1 from auth.refresh_tokens where user_id=p_account::text) then raise exception 'RETIREMENT_SERVICE_ACTIVE_SESSION';end if;
 if not exists(select 1 from potok_closure.retirement_policy_approvals_v1 p where p.account_id=p_account and p.closure_key=p_closure_key and p.category='access_attestations' and p.decision='ANONYMIZE_APPROVED' and p.policy_digest=j.approved_policy_digest and p.authorization_digest=f.authorization_digest)
 then raise exception 'RETIREMENT_SERVICE_POLICY_REQUIRED';end if;
 perform potok_closure.assert_attestation_fk_graph_v1();
 -- Explicit real provider/canonical blockers. No replacement stable actor UUID,
 -- no deleting shared revision/event chains, and no changing publication approvals.
 if exists(select 1 from potok_food_evidence.exact_events_v2 where actor_id=p_account)
 or exists(select 1 from potok_food_evidence.exact_requests_v2 where actor_id=p_account)
 or exists(select 1 from potok_food_evidence.review_events_v1 where actor_id=p_account)
 or exists(select 1 from potok_food_evidence.review_requests_v1 where actor_id=p_account)
 or exists(select 1 from potok_nonfood.events_v1 where actor_id=p_account)
 or exists(select 1 from potok_nonfood.receipts_v1 where actor_id=p_account)
 or exists(select 1 from potok_recipe_review.decisions_v1 where reviewer_id=p_account)
 then raise exception 'RETIREMENT_SHARED_EVIDENCE_REMODEL_REQUIRED';end if;
 if exists(select 1 from public.user_profiles p join potok_control.access_attestations a
 on p.user_id=a.account_id and (p.admin_provenance_id=a.attestation_id or p.premium_provenance_id=a.attestation_id) where a.account_id=p_account)
 then raise exception 'RETIREMENT_SERVICE_PROFILE_REFERENCE_REMAINS';end if;
 select count(*) into n from potok_control.access_attestations where account_id=p_account;
 if j.state='VERIFIED' then
  if n<>0 then raise exception 'RETIREMENT_SERVICE_READBACK_CHANGED';end if;return to_jsonb(j);
 end if;
 if j.state<>'PENDING' or n<>j.expected_attestations then raise exception 'RETIREMENT_SERVICE_PLAN_CHANGED';end if;
 update potok_closure.retirement_service_jobs_v1 set state='RUNNING' where account_id=p_account and closure_key=p_closure_key;
 delete from potok_control.access_attestations where account_id=p_account;
 get diagnostics n=row_count;
 if n<>j.expected_attestations or exists(select 1 from potok_control.access_attestations where account_id=p_account) then raise exception 'RETIREMENT_SERVICE_READBACK_INCOMPLETE';end if;
 -- Protected global cumulative count, no per-account grouping, identifiers,
 -- date, reason, payload, evidence hash, operator role, event/reference.
 if n>0 then insert into potok_closure.anonymous_service_review_totals_v1 values('access_review',n)
 on conflict(category) do update set total=potok_closure.anonymous_service_review_totals_v1.total+excluded.total;end if;
 update potok_closure.retirement_service_jobs_v1 set state='VERIFIED',result_count=n where account_id=p_account and closure_key=p_closure_key returning * into j;
 return to_jsonb(j);
end $$;
revoke all on function potok_closure.assert_attestation_fk_graph_v1(),potok_closure.guard_service_retirement_actor_v1(),potok_closure.guard_attestation_retirement_delete_v1(),potok_closure.minimize_unlinked_service_history_v1(uuid,uuid,text) from public,anon,authenticated,service_role;

-- Temporary protected jobs contain owner-linked counts/digests. Remove them
-- before final terminal marker is issued. This hook is called only from the
-- existing canonical verified completion path; no parallel deletion runtime.
create function potok_closure.assert_completed_owner_cleanup_jobs_v1(p_account uuid,p_closure_key uuid,p_plan_digest text)
returns void language plpgsql security definer set search_path='pg_catalog' as $$
declare f potok_closure.retirement_fences_v1%rowtype;
begin
 select * into strict f from potok_closure.retirement_fences_v1 where account_id=p_account and closure_key=p_closure_key for update;
 if f.state not in ('FROZEN','REGISTRATION_REMOVED') or f.plan_digest is distinct from p_plan_digest then raise exception 'RETIREMENT_CLEANUP_COMPLETION_BINDING';end if;
 if to_regprocedure('potok_closure.assert_completed_catalog_cleanup_job_v1(uuid,uuid,text)') is not null then
  perform potok_closure.assert_completed_catalog_cleanup_job_v1(p_account,p_closure_key,p_plan_digest);
 end if;
 if to_regprocedure('potok_closure.assert_completed_free_cleanup_job_v1(uuid,uuid,text)') is not null then
  perform potok_closure.assert_completed_free_cleanup_job_v1(p_account,p_closure_key,p_plan_digest);
 end if;
 if not exists(select 1 from potok_closure.retirement_nutrition_jobs_v1 j where j.account_id=p_account and j.closure_key=p_closure_key and j.state='VERIFIED' and j.plan_digest=f.plan_digest and j.authorization_digest=f.authorization_digest and j.backup_ledger_digest=f.backup_ledger_digest)
 or not exists(select 1 from potok_closure.retirement_service_jobs_v1 j where j.account_id=p_account and j.closure_key=p_closure_key and j.state='VERIFIED' and j.plan_digest=f.plan_digest and j.authorization_digest=f.authorization_digest and j.backup_ledger_digest=f.backup_ledger_digest)
 then raise exception 'RETIREMENT_CLEANUP_RECEIPTS_REQUIRED';end if;
 if exists(select 1 from jsonb_each_text(potok_closure.nutrition_cleanup_counts_v1(p_account)) where value<>'0')
 or exists(select 1 from potok_control.access_attestations where account_id=p_account) then raise exception 'RETIREMENT_CLEANUP_READBACK_CHANGED';end if;
end $$;
revoke all on function potok_closure.assert_completed_owner_cleanup_jobs_v1(uuid,uuid,text) from public,anon,authenticated,service_role;

create function potok_closure.purge_completed_owner_cleanup_jobs_v1(p_account uuid,p_closure_key uuid,p_plan_digest text)
returns void language plpgsql security definer set search_path='pg_catalog' as $$
declare f potok_closure.retirement_fences_v1%rowtype;n bigint;
begin
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||p_account::text,0));
 select * into strict f from potok_closure.retirement_fences_v1 where account_id=p_account and closure_key=p_closure_key for update;
 if f.state<>'REGISTRATION_REMOVED' or f.plan_digest is distinct from p_plan_digest or exists(select 1 from auth.users where id=p_account) then raise exception 'RETIREMENT_CLEANUP_COMPLETION_BINDING';end if;
 perform potok_closure.assert_completed_owner_cleanup_jobs_v1(p_account,p_closure_key,p_plan_digest);
 if to_regprocedure('potok_closure.purge_completed_catalog_cleanup_job_v1(uuid,uuid,text)') is not null then
  perform potok_closure.purge_completed_catalog_cleanup_job_v1(p_account,p_closure_key,p_plan_digest);
 end if;
 if to_regprocedure('potok_closure.purge_completed_free_cleanup_job_v1(uuid,uuid,text)') is not null then
  perform potok_closure.purge_completed_free_cleanup_job_v1(p_account,p_closure_key,p_plan_digest);
 end if;
 delete from potok_closure.retirement_nutrition_jobs_v1 where account_id=p_account and closure_key=p_closure_key and state='VERIFIED';
 get diagnostics n=row_count;if n<>1 then raise exception 'RETIREMENT_CLEANUP_COUNT_CHANGED';end if;
 delete from potok_closure.retirement_service_jobs_v1 where account_id=p_account and closure_key=p_closure_key and state='VERIFIED';
 get diagnostics n=row_count;if n<>1 then raise exception 'RETIREMENT_CLEANUP_COUNT_CHANGED';end if;
end $$;
revoke all on function potok_closure.purge_completed_owner_cleanup_jobs_v1(uuid,uuid,text) from public,anon,authenticated,service_role;
