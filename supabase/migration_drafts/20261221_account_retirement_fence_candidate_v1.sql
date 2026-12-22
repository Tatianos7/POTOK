-- CANDIDATE ONLY. Never apply automatically. Staging schema reviewed 2026-12-21.
-- Existing account lifecycle owner_v1(), ACTIVE -> CLOSING, advisory lock,
-- registration and commit-owner guards remain canonical. No auth.users FK on
-- retirement fence: it is the durable write barrier during/after provider delete.
-- Do not wire a real endpoint until all application and provider write paths,
-- retention, independent ledger, and actual Auth/Storage proof are approved.
create table potok_closure.retirement_authorizations_v1 (
 account_id uuid primary key,
 closure_key uuid not null unique,
 expected_created_at timestamptz not null,
 expected_permit_ids uuid[] not null,
 owner_confirmation_digest text not null check(owner_confirmation_digest ~ '^[0-9a-f]{64}$'),
 support_review_digest text not null check(support_review_digest ~ '^[0-9a-f]{64}$'),
 authorization_digest text not null check(authorization_digest ~ '^[0-9a-f]{64}$'),
 plan_digest text not null check(plan_digest ~ '^[0-9a-f]{64}$'),
 backup_ledger_digest text not null check(backup_ledger_digest ~ '^[0-9a-f]{64}$'),
 registration_policy_digest text not null check(registration_policy_digest ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null
);
-- Authorization above is temporary, explicitly bound to live Auth in freeze,
-- and deleted WITH registration. This durable independently restore-bound marker
-- deliberately contains no FK, email, names, photos, token, or registration content.
create table potok_closure.retirement_fences_v1 (
 account_id uuid primary key, closure_key uuid not null unique,
 plan_digest text not null check(plan_digest ~ '^[0-9a-f]{64}$'),
 backup_ledger_digest text not null check(backup_ledger_digest ~ '^[0-9a-f]{64}$'),
 authorization_digest text not null check(authorization_digest ~ '^[0-9a-f]{64}$'),
 state text not null check(state in ('FROZEN','REGISTRATION_REMOVING','REGISTRATION_REMOVED','VERIFIED')),
 revision bigint not null check(revision>=1),
 closure_receipt_digest text check(closure_receipt_digest ~ '^[0-9a-f]{64}$'),
 check((state='VERIFIED')=(closure_receipt_digest is not null))
);
-- All these are protected backend evidence, not request payloads. Absence of
-- policy or proof blocks; no default approvals. Receipt is compact and retained
-- only pending independently verified closure. Deployment policy must define retention.
create table potok_closure.retirement_evidence_v1 (
 account_id uuid primary key references potok_closure.retirement_fences_v1(account_id) on delete restrict,
 closure_key uuid not null unique,
 plan_digest text not null check(plan_digest ~ '^[0-9a-f]{64}$'),
 backup_ledger_digest text not null check(backup_ledger_digest ~ '^[0-9a-f]{64}$'),
 independent_anchor_digest text not null check(independent_anchor_digest ~ '^[0-9a-f]{64}$'),
 writer_fence_digest text not null check(writer_fence_digest ~ '^[0-9a-f]{64}$'),
 auth_fence_digest text not null check(auth_fence_digest ~ '^[0-9a-f]{64}$'),
 storage_absence_digest text not null check(storage_absence_digest ~ '^[0-9a-f]{64}$'),
 owner_rows_zero_digest text not null check(owner_rows_zero_digest ~ '^[0-9a-f]{64}$'),
 retention_policy_digest text not null check(retention_policy_digest ~ '^[0-9a-f]{64}$'),
 catalog_receipt_digest text not null check(catalog_receipt_digest ~ '^[0-9a-f]{64}$'),
 expires_at timestamptz not null
);
create table potok_closure.retirement_completion_evidence_v1 (
 account_id uuid primary key references potok_closure.retirement_fences_v1(account_id) on delete restrict,
 closure_key uuid not null unique,
 plan_digest text not null check(plan_digest ~ '^[0-9a-f]{64}$'),
 backup_ledger_digest text not null check(backup_ledger_digest ~ '^[0-9a-f]{64}$'),
 authorization_digest text not null check(authorization_digest ~ '^[0-9a-f]{64}$'),
 receipt_digest text not null check(receipt_digest ~ '^[0-9a-f]{64}$'),
 independent_anchor_digest text not null check(independent_anchor_digest ~ '^[0-9a-f]{64}$'),
 final_inventory_digest text not null check(final_inventory_digest ~ '^[0-9a-f]{64}$'),
 provider_absence_digest text not null check(provider_absence_digest ~ '^[0-9a-f]{64}$')
);
-- Per-category decisions are never inferred from the catalog decision.
-- A trusted approval actor must bind exact decisions to a reviewed policy bundle.
create table potok_closure.retirement_policy_approvals_v1(
 account_id uuid not null references potok_closure.retirement_fences_v1(account_id) on delete restrict,
 closure_key uuid not null, category text not null,
 decision text not null,
 policy_digest text not null check(policy_digest ~ '^[0-9a-f]{64}$'),
 bundle_digest text not null check(bundle_digest ~ '^[0-9a-f]{64}$'),
 authorization_digest text not null check(authorization_digest ~ '^[0-9a-f]{64}$'),
 primary key(account_id,category),
 check((category='registration_records' and decision in ('ERASE_APPROVED'))
 or (category='private_nutrition' and decision in ('ERASE_APPROVED'))
 or (category='private_free' and decision in ('ERASE_APPROVED'))
 or (category='published_shared_catalog' and decision in ('ANONYMIZE_APPROVED'))
 or (category='access_attestations' and decision in ('ANONYMIZE_APPROVED'))
 or (category='shared_evidence_history' and decision in ('ANONYMIZE_APPROVED'))
 or (category='support_billing_provider' and decision in ('ERASE_APPROVED','ANONYMIZE_APPROVED','REVIEWED_MINIMAL_RETENTION'))
 or (category='retirement_marker' and decision in ('REVIEWED_MINIMAL_RETENTION')))
);
alter table potok_closure.retirement_policy_approvals_v1 enable row level security;
revoke all on potok_closure.retirement_policy_approvals_v1 from public,anon,authenticated,service_role;

alter table potok_closure.retirement_completion_evidence_v1 enable row level security;
revoke all on potok_closure.retirement_completion_evidence_v1 from public,anon,authenticated,service_role;
alter table potok_closure.retirement_authorizations_v1 enable row level security;
alter table potok_closure.retirement_fences_v1 enable row level security;
alter table potok_closure.retirement_evidence_v1 enable row level security;
revoke all on potok_closure.retirement_authorizations_v1,potok_closure.retirement_fences_v1,potok_closure.retirement_evidence_v1 from public,anon,authenticated,service_role;

create function potok_closure.guard_retirement_insert_v1() returns trigger
language plpgsql security definer set search_path='pg_catalog' as $$
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'READ_COMMITTED_TRANSACTION_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||new.account_id::text,0));
 if exists(select 1 from potok_closure.retirement_fences_v1 where account_id=new.account_id) then
  raise exception 'RETIRED_ACCOUNT_CANNOT_REGISTER' using errcode='42501';
 end if;
 return new;
end $$;
create trigger retirement_insert_guard_v1 before insert on potok_closure.accounts_v1 for each row execute function potok_closure.guard_retirement_insert_v1();
create trigger retirement_insert_guard_v1 before insert on potok_closure.registration_records_v1 for each row execute function potok_closure.guard_retirement_insert_v1();
create trigger retirement_insert_guard_v1 before insert on potok_closure.registration_permits_v1 for each row execute function potok_closure.guard_retirement_insert_v1();

-- Preserve the existing transition guard; DELETE is authorized only in the
-- exact frozen-account transaction. UPDATE and TRUNCATE semantics unchanged.
create or replace function potok_closure.guard_transition_v1() returns trigger
language plpgsql set search_path='pg_catalog' as $$
begin
 if tg_op='DELETE' then
  if old.state='CLOSING' and exists(
   select 1 from potok_closure.retirement_fences_v1 f
   where f.account_id=old.account_id and f.closure_key=old.closure_key and f.state='REGISTRATION_REMOVING'
  ) then return old; end if;
  raise exception 'CLOSURE_STATE_RETIREMENT_NOT_REVIEWED';
 end if;
 if tg_op<>'UPDATE' then raise exception 'CLOSURE_STATE_RETIREMENT_NOT_REVIEWED'; end if;
 if old.state<>'ACTIVE' or new.state<>'CLOSING' or new.account_id is distinct from old.account_id
    or new.revision<>old.revision+1 or new.closure_key is null then
  raise exception 'CLOSURE_TRANSITION_INVALID';
 end if;
 return new;
end $$;
-- Existing statement trigger blocks all mutation, preserve that for update and
-- truncate. Replace only DELETE with row-specific guarded retirement.
drop trigger immutable_registration_permit_v1 on potok_closure.registration_permits_v1;
drop trigger immutable_registration_record_v1 on potok_closure.registration_records_v1;
create trigger immutable_registration_permit_v1 before update or truncate on potok_closure.registration_permits_v1 for each statement execute function potok_closure.reject_registration_mutation_v1();
create trigger immutable_registration_record_v1 before update or truncate on potok_closure.registration_records_v1 for each statement execute function potok_closure.reject_registration_mutation_v1();
create function potok_closure.guard_retirement_delete_v1() returns trigger
language plpgsql set search_path='pg_catalog' as $$
begin
 if not exists(select 1 from potok_closure.retirement_fences_v1 f
  where f.account_id=old.account_id and f.state='REGISTRATION_REMOVING') then
  raise exception 'IMMUTABLE_ACCOUNT_REGISTRATION' using errcode='42501';
 end if;
 return old;
end $$;
create trigger retirement_delete_guard_v1 before delete on potok_closure.registration_records_v1 for each row execute function potok_closure.guard_retirement_delete_v1();
create trigger retirement_delete_guard_v1 before delete on potok_closure.registration_permits_v1 for each row execute function potok_closure.guard_retirement_delete_v1();

-- Freeze is owner-mediated and support-preauthorized. No arbitrary owner ID in
-- its interface. Existing owner_v1 checks auth/session and locks entitlement
-- first. Existing commit_owner constraint trigger continues to enforce owner
-- binding at transaction commit. Actual gateway is not granted by this draft.
create function potok_closure.freeze_for_retirement_v1(p_closure_key uuid) returns jsonb
language plpgsql security definer set search_path='pg_catalog' as $$
declare a uuid; p potok_closure.retirement_authorizations_v1%rowtype;
 f potok_closure.retirement_fences_v1%rowtype; acc potok_closure.accounts_v1%rowtype;
 actual_permits uuid[]; created timestamptz;
begin
 a:=potok_closure.owner_v1();
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||a::text,0));
 select * into strict p from potok_closure.retirement_authorizations_v1 where account_id=a and closure_key=p_closure_key for update;
 if p.expires_at<=clock_timestamp() then raise exception 'RETIREMENT_AUTHORIZATION_EXPIRED'; end if;
 select * into f from potok_closure.retirement_fences_v1 where account_id=a for update;
 if found then
  if f.closure_key<>p_closure_key or f.plan_digest<>p.plan_digest or f.authorization_digest<>p.authorization_digest or f.backup_ledger_digest<>p.backup_ledger_digest or f.state<>'FROZEN' then
   raise exception 'RETIREMENT_BINDING_MISMATCH';
  end if;
  if not exists(select 1 from potok_closure.accounts_v1 where account_id=a and closure_key=p_closure_key and state='CLOSING') then raise exception 'RETIREMENT_FENCE_MISMATCH'; end if;
  return to_jsonb(f);
 end if;
 select created_at into strict created from auth.users where id=a and is_anonymous is false;
 if created is distinct from p.expected_created_at then raise exception 'RETIREMENT_AUTH_BINDING_MISMATCH';end if;
 select * into strict acc from potok_closure.accounts_v1 where account_id=a for update;
 if acc.state<>'ACTIVE' then raise exception 'ACCOUNT_NOT_ACTIVE';end if;
 select coalesce(array_agg(permit_id order by permit_id),'{}'::uuid[]) into actual_permits from potok_closure.registration_permits_v1 where account_id=a;
 if actual_permits is distinct from p.expected_permit_ids or not exists(select 1 from potok_closure.registration_records_v1 where account_id=a and auth_created_at=created and (permit_id is null or permit_id=any(actual_permits))) then
  raise exception 'RETIREMENT_REGISTRATION_BINDING_MISMATCH';
 end if;
 insert into potok_closure.retirement_fences_v1(account_id,closure_key,plan_digest,backup_ledger_digest,authorization_digest,state,revision)
 values(a,p_closure_key,p.plan_digest,p.backup_ledger_digest,p.authorization_digest,'FROZEN',1) returning * into f;
 update potok_closure.accounts_v1 set state='CLOSING',closure_key=p_closure_key,revision=revision+1 where account_id=a;
 return to_jsonb(f);
end $$;

-- Fresh direct Auth-reference metadata and row-zero proof: the prior scope
-- must actually be empty before removing the registration fence. This does not
-- substitute for CASCADE/JSON/Storage/provider checks in the protected evidence.
create function potok_closure.assert_other_restrict_empty_v1(p_account uuid) returns void
language plpgsql security definer set search_path='pg_catalog' as $$
begin
 if exists(
 with expected(relation,conname,action,definition) as (values
 ('potok_closure.accounts_v1','accounts_v1_account_id_fkey','r','FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_closure.registration_permits_v1','registration_permits_v1_account_id_fkey','r','FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_closure.registration_records_v1','registration_records_v1_account_id_fkey','r','FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_control.access_attestations','access_attestations_account_fk','r','FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_food_evidence.exact_events_v2','exact_events_v2_actor_id_fkey','r','FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_food_evidence.exact_requests_v2','exact_requests_v2_actor_id_fkey','r','FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_food_evidence.review_events_v1','review_events_v1_actor_id_fkey','r','FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_food_evidence.review_requests_v1','review_requests_v1_actor_id_fkey','r','FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_nonfood.events_v1','events_v1_actor_id_fkey','r','FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_nonfood.receipts_v1','receipts_v1_actor_id_fkey','r','FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_nutrition.adaptive_nutrition_generation_requests_v2','adaptive_nutrition_generation_requests_v2_account_id_fkey','r','FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_nutrition.adaptive_nutrition_goal_targets_v1','adaptive_nutrition_goal_targets_v1_account_id_fkey','r','FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_nutrition.nutrition_authority_heads_v1','nutrition_authority_heads_v1_account_id_fkey','r','FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_nutrition.nutrition_preference_snapshots_v1','nutrition_preference_snapshots_v1_account_id_fkey','r','FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_nutrition.nutrition_safety_snapshots_v1','nutrition_safety_snapshots_v1_account_id_fkey','r','FOREIGN KEY (account_id) REFERENCES auth.users(id) ON DELETE RESTRICT'),
 ('potok_recipe_review.decisions_v1','decisions_v1_reviewer_id_fkey','a','FOREIGN KEY (reviewer_id) REFERENCES auth.users(id)'),
 ('public.adaptive_nutrition_operations','adaptive_nutrition_operations_user_fk','r','FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE RESTRICT')
 ), observed as (
 select ns.nspname::text||'.'||rel.relname::text relation,c.conname::text conname,c.confdeltype::text action,pg_get_constraintdef(c.oid) definition
 from pg_constraint c join pg_class rel on rel.oid=c.conrelid join pg_namespace ns on ns.oid=rel.relnamespace
 where c.contype='f' and c.confrelid='auth.users'::regclass and c.confdeltype in ('a','r')
 )
 (select * from expected except select * from observed)
 union all (select * from observed except select * from expected)
 ) then raise exception 'RETIREMENT_RESTRICT_SCHEMA_DRIFT';end if;
 if exists(select 1 from potok_control.access_attestations where account_id=p_account)
 or exists(select 1 from potok_food_evidence.exact_events_v2 where actor_id=p_account)
 or exists(select 1 from potok_food_evidence.exact_requests_v2 where actor_id=p_account)
 or exists(select 1 from potok_food_evidence.review_events_v1 where actor_id=p_account)
 or exists(select 1 from potok_food_evidence.review_requests_v1 where actor_id=p_account)
 or exists(select 1 from potok_nonfood.events_v1 where actor_id=p_account)
 or exists(select 1 from potok_nonfood.receipts_v1 where actor_id=p_account)
 or exists(select 1 from potok_nutrition.adaptive_nutrition_generation_requests_v2 where account_id=p_account)
 or exists(select 1 from potok_nutrition.adaptive_nutrition_goal_targets_v1 where account_id=p_account)
 or exists(select 1 from potok_nutrition.nutrition_authority_heads_v1 where account_id=p_account)
 or exists(select 1 from potok_nutrition.nutrition_preference_snapshots_v1 where account_id=p_account)
 or exists(select 1 from potok_nutrition.nutrition_safety_snapshots_v1 where account_id=p_account)
 or exists(select 1 from potok_recipe_review.decisions_v1 where reviewer_id=p_account)
 or exists(select 1 from public.adaptive_nutrition_operations where user_id=p_account) then raise exception 'RETIREMENT_OTHER_RESTRICT_ROWS_REMAIN';end if;
end $$;
revoke all on function potok_closure.assert_other_restrict_empty_v1(uuid) from public,anon,authenticated,service_role;

-- Concrete private nutrition inventory in dependency order. This never mutates
-- immutable evidence or shared candidate manifests, and is not an erasure proof.
-- Every descendant is selected through its exact FK chain to the owner request.
-- Existing generation/receipt/snapshot tables all have immutable guards;
-- removal requires explicit reviewed owner-scoped replacement guards and
-- verified full writer fencing. Never disable a trigger to force cleanup.
create function potok_closure.retirement_nutrition_inventory_v1(p_account uuid,p_closure_key uuid)
returns table(step int,relation text,remaining bigint)
language plpgsql security definer set search_path='pg_catalog' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||p_account::text,0));
 if not exists(select 1 from potok_closure.retirement_fences_v1 f where f.account_id=p_account and f.closure_key=p_closure_key and f.state in ('FROZEN','REGISTRATION_REMOVED','VERIFIED'))
 then raise exception 'RETIREMENT_FENCE_REQUIRED';end if;
 return query
 select 1,'potok_nutrition.generation_preparation_source_revocations_v1'::text,count(*) from potok_nutrition.generation_preparation_source_revocations_v1 r
 join potok_nutrition.generation_preparation_sources_v1 s on s.source_ref=r.source_ref
 join potok_nutrition.generation_validation_inputs_v1 i on i.request_operation_id=s.request_operation_id
 join potok_nutrition.adaptive_nutrition_generation_requests_v2 g on g.request_operation_id=i.request_operation_id where g.account_id=p_account
 union all select 2,'potok_nutrition.generation_preparation_sources_v1',count(*) from potok_nutrition.generation_preparation_sources_v1 s
 join potok_nutrition.generation_validation_inputs_v1 i on i.request_operation_id=s.request_operation_id
 join potok_nutrition.adaptive_nutrition_generation_requests_v2 g on g.request_operation_id=i.request_operation_id where g.account_id=p_account
 union all select 3,'potok_nutrition.generation_validation_receipt_revocations_v1',count(*) from potok_nutrition.generation_validation_receipt_revocations_v1 r
 join potok_nutrition.generation_validation_receipt_bindings_v1 b on b.receipt_ref=r.receipt_ref
 join potok_nutrition.adaptive_nutrition_generation_requests_v2 g on g.request_operation_id=b.request_operation_id where g.account_id=p_account
 union all select 4,'potok_nutrition.generation_validation_receipt_bindings_v1',count(*) from potok_nutrition.generation_validation_receipt_bindings_v1 b
 join potok_nutrition.adaptive_nutrition_generation_requests_v2 g on g.request_operation_id=b.request_operation_id where g.account_id=p_account
 union all select 5,'potok_nutrition.generation_validation_warnings_v1',count(*) from potok_nutrition.generation_validation_warnings_v1 w
 join potok_nutrition.generation_validation_inputs_v1 i on i.request_operation_id=w.request_operation_id
 join potok_nutrition.adaptive_nutrition_generation_requests_v2 g on g.request_operation_id=i.request_operation_id where g.account_id=p_account
 union all select 6,'potok_nutrition.generation_validation_inputs_v1',count(*) from potok_nutrition.generation_validation_inputs_v1 i
 join potok_nutrition.adaptive_nutrition_generation_requests_v2 g on g.request_operation_id=i.request_operation_id where g.account_id=p_account
 union all select 7,'potok_nutrition.validated_plan_replacement_offers_v1',count(*) from potok_nutrition.validated_plan_replacement_offers_v1 where account_id=p_account
 union all select 8,'public.adaptive_nutrition_events',count(*) from public.adaptive_nutrition_events where user_id=p_account
 union all select 9,'public.adaptive_nutrition_graph_revisions',count(*) from public.adaptive_nutrition_graph_revisions where user_id=p_account
 union all select 10,'potok_nutrition.adaptive_nutrition_generation_requests_v2',count(*) from potok_nutrition.adaptive_nutrition_generation_requests_v2 where account_id=p_account
 union all select 11,'public.adaptive_nutrition_operations',count(*) from public.adaptive_nutrition_operations where user_id=p_account
 union all select 12,'potok_nutrition.nutrition_authority_heads_v1',count(*) from potok_nutrition.nutrition_authority_heads_v1 where account_id=p_account
 union all select 13,'potok_nutrition.nutrition_preference_snapshots_v1',count(*) from potok_nutrition.nutrition_preference_snapshots_v1 where account_id=p_account
 union all select 14,'potok_nutrition.nutrition_safety_snapshots_v1',count(*) from potok_nutrition.nutrition_safety_snapshots_v1 where account_id=p_account
 union all select 15,'potok_nutrition.adaptive_nutrition_goal_targets_v1',count(*) from potok_nutrition.adaptive_nutrition_goal_targets_v1 where account_id=p_account
 union all select 16,'public.user_premium_plan_selections',count(*) from public.user_premium_plan_selections where user_id=p_account
 order by 1;
end $$;
revoke all on function potok_closure.retirement_nutrition_inventory_v1(uuid,uuid) from public,anon,authenticated,service_role;

-- Existing owner_v1 has a now-revoked session after freeze. Only the protected
-- server worker can call cleanup, from a pre-bound closure and verified evidence.
-- Keep proof/fence in independent row while removing only exact registration
-- records and temporary authorization. Use one transaction, no provider calls.
create function potok_closure.remove_retirement_registration_v1(p_account uuid,p_closure_key uuid,p_plan_digest text)
returns jsonb language plpgsql security definer set search_path='pg_catalog' as $$
declare f potok_closure.retirement_fences_v1%rowtype; p potok_closure.retirement_authorizations_v1%rowtype;
 e potok_closure.retirement_evidence_v1%rowtype; actual_permits uuid[]; n bigint;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'READ_COMMITTED_TRANSACTION_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended('potok-entitlement-v2:'||p_account::text||':admin',0));
 -- Existing account lock order: entitlement, Auth, closure.
 perform 1 from auth.users where id=p_account for share;
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||p_account::text,0));
 select * into strict f from potok_closure.retirement_fences_v1 where account_id=p_account and closure_key=p_closure_key for update;
 if f.plan_digest is distinct from p_plan_digest then raise exception 'RETIREMENT_BINDING_MISMATCH';end if;
 if f.state in ('REGISTRATION_REMOVED','VERIFIED') then
  if exists(select 1 from potok_closure.accounts_v1 where account_id=p_account) or exists(select 1 from potok_closure.registration_records_v1 where account_id=p_account) or exists(select 1 from potok_closure.registration_permits_v1 where account_id=p_account) or exists(select 1 from potok_closure.retirement_authorizations_v1 where account_id=p_account) then raise exception 'RETIREMENT_READBACK_CHANGED';end if;
  return to_jsonb(f);
 end if;
 if f.state<>'FROZEN' then raise exception 'RETIREMENT_STATE_INVALID';end if;
 select * into strict p from potok_closure.retirement_authorizations_v1 where account_id=p_account and closure_key=p_closure_key for update;
 select * into strict e from potok_closure.retirement_evidence_v1 where account_id=p_account and closure_key=p_closure_key for update;
 if p.plan_digest<>f.plan_digest or p.authorization_digest<>f.authorization_digest or p.backup_ledger_digest<>f.backup_ledger_digest
  or e.plan_digest<>f.plan_digest or e.backup_ledger_digest<>f.backup_ledger_digest or e.expires_at<=clock_timestamp() then raise exception 'RETIREMENT_EVIDENCE_BINDING_MISMATCH';end if;
 if (select count(*) from potok_closure.retirement_policy_approvals_v1 a
  where a.account_id=p_account and a.closure_key=p_closure_key and a.bundle_digest=e.retention_policy_digest
   and a.authorization_digest=f.authorization_digest)<>8
 or not exists(select 1 from potok_closure.retirement_policy_approvals_v1 a where a.account_id=p_account and a.closure_key=p_closure_key and a.category='registration_records'
   and a.decision='ERASE_APPROVED' and a.policy_digest=p.registration_policy_digest)
 then raise exception 'RETIREMENT_POLICY_APPROVALS_INCOMPLETE';end if;
 if not exists(select 1 from auth.users where id=p_account and created_at=p.expected_created_at and is_anonymous is false)
  or exists(select 1 from auth.sessions where user_id=p_account) or exists(select 1 from auth.refresh_tokens where user_id=p_account::text) then raise exception 'RETIREMENT_AUTH_FENCE_NOT_VERIFIED';end if;
 perform potok_closure.assert_other_restrict_empty_v1(p_account);
 if exists(select 1 from potok_closure.retirement_nutrition_inventory_v1(p_account,p_closure_key) where remaining<>0) then raise exception 'RETIREMENT_NUTRITION_ROWS_REMAIN';end if;
 if not exists(select 1 from potok_closure.accounts_v1 where account_id=p_account and closure_key=p_closure_key and state='CLOSING')
 or not exists(select 1 from potok_closure.registration_records_v1 where account_id=p_account and auth_created_at=p.expected_created_at and (permit_id is null or permit_id=any(p.expected_permit_ids))) then raise exception 'RETIREMENT_REGISTRATION_BINDING_MISMATCH';end if;
 select coalesce(array_agg(permit_id order by permit_id),'{}'::uuid[]) into actual_permits from potok_closure.registration_permits_v1 where account_id=p_account;
 if actual_permits is distinct from p.expected_permit_ids then raise exception 'RETIREMENT_PERMITS_CHANGED';end if;
 -- When the subsequent private/service cleanup draft is installed, require
 -- its exact verified receipts before removing registration. Standalone
 -- rehearsal remains draft-only (no hosted activation in either case).
 if to_regprocedure('potok_closure.assert_completed_owner_cleanup_jobs_v1(uuid,uuid,text)') is not null then
  perform potok_closure.assert_completed_owner_cleanup_jobs_v1(p_account,p_closure_key,p_plan_digest);
 end if;
 update potok_closure.retirement_fences_v1 set state='REGISTRATION_REMOVING' where account_id=p_account and closure_key=p_closure_key;
 delete from potok_closure.registration_records_v1 where account_id=p_account;
 get diagnostics n=row_count;if n<>1 then raise exception 'RETIREMENT_RECORD_COUNT_CHANGED';end if;
 delete from potok_closure.registration_permits_v1 where account_id=p_account and permit_id=any(actual_permits);
 get diagnostics n=row_count;if n<>cardinality(actual_permits) then raise exception 'RETIREMENT_PERMIT_COUNT_CHANGED';end if;
 delete from potok_closure.accounts_v1 where account_id=p_account and state='CLOSING' and closure_key=p_closure_key;
 get diagnostics n=row_count;if n<>1 then raise exception 'RETIREMENT_ACCOUNT_COUNT_CHANGED';end if;
 delete from potok_closure.retirement_authorizations_v1 where account_id=p_account and closure_key=p_closure_key;
 get diagnostics n=row_count;if n<>1 then raise exception 'RETIREMENT_AUTHORIZATION_COUNT_CHANGED';end if;
 update potok_closure.retirement_fences_v1 set state='REGISTRATION_REMOVED',revision=revision+1 where account_id=p_account and closure_key=p_closure_key returning * into f;
 return to_jsonb(f);
end $$;

-- Completion only after the external provider and independent backup ledger
-- receipt have both been validated by the protected worker. No auth DELETE.
create function potok_closure.verify_retirement_completion_v1(p_account uuid,p_closure_key uuid,p_plan_digest text,p_receipt_digest text)
returns jsonb language plpgsql security definer set search_path='pg_catalog' as $$
declare f potok_closure.retirement_fences_v1%rowtype;
begin
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'READ_COMMITTED_TRANSACTION_REQUIRED';end if;
 if p_receipt_digest is null or p_receipt_digest !~ '^[0-9a-f]{64}$' then raise exception 'RETIREMENT_RECEIPT_REQUIRED';end if;
 perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||p_account::text,0));
 select * into strict f from potok_closure.retirement_fences_v1 where account_id=p_account and closure_key=p_closure_key for update;
 if f.plan_digest is distinct from p_plan_digest or f.state not in ('REGISTRATION_REMOVED','VERIFIED') then raise exception 'RETIREMENT_BINDING_MISMATCH';end if;
 if exists(select 1 from auth.users where id=p_account) or exists(select 1 from auth.sessions where user_id=p_account) or exists(select 1 from auth.refresh_tokens where user_id=p_account::text)
 or exists(select 1 from potok_closure.accounts_v1 where account_id=p_account)
 or exists(select 1 from potok_closure.registration_records_v1 where account_id=p_account)
 or exists(select 1 from potok_closure.registration_permits_v1 where account_id=p_account) then raise exception 'RETIREMENT_PROVIDER_READBACK_NOT_EMPTY';end if;
 perform potok_closure.assert_other_restrict_empty_v1(p_account);
 if exists(select 1 from potok_closure.retirement_nutrition_inventory_v1(p_account,p_closure_key) where remaining<>0) then raise exception 'RETIREMENT_NUTRITION_ROWS_REMAIN';end if;
 if f.state='VERIFIED' then
  if f.closure_receipt_digest is distinct from p_receipt_digest then raise exception 'RETIREMENT_RECEIPT_CHANGED';end if;return to_jsonb(f);
 end if;
 if not exists(select 1 from potok_closure.retirement_completion_evidence_v1 e
  where e.account_id=p_account and e.closure_key=p_closure_key and e.plan_digest=f.plan_digest and e.backup_ledger_digest=f.backup_ledger_digest
   and e.authorization_digest=f.authorization_digest and e.receipt_digest=p_receipt_digest) then raise exception 'RETIREMENT_COMPLETION_EVIDENCE_REQUIRED';end if;
 if to_regprocedure('potok_closure.purge_completed_owner_cleanup_jobs_v1(uuid,uuid,text)') is not null then
  perform potok_closure.purge_completed_owner_cleanup_jobs_v1(p_account,p_closure_key,p_plan_digest);
 end if;
 update potok_closure.retirement_fences_v1 set state='VERIFIED',revision=revision+1,closure_receipt_digest=p_receipt_digest where account_id=p_account and closure_key=p_closure_key returning * into f;
 delete from potok_closure.retirement_evidence_v1 where account_id=p_account and closure_key=p_closure_key;
 delete from potok_closure.retirement_completion_evidence_v1 where account_id=p_account and closure_key=p_closure_key;
 delete from potok_closure.retirement_policy_approvals_v1 where account_id=p_account and closure_key=p_closure_key;
 return to_jsonb(f);
end $$;
-- No app role is granted any function. The final gateway must be approved.
revoke all on function potok_closure.guard_retirement_insert_v1(),potok_closure.guard_retirement_delete_v1(),potok_closure.freeze_for_retirement_v1(uuid),potok_closure.remove_retirement_registration_v1(uuid,uuid,text),potok_closure.verify_retirement_completion_v1(uuid,uuid,text,text) from public,anon,authenticated,service_role;
