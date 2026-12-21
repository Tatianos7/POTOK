-- TEST FIXTURE ONLY. Never apply to Supabase or a real account.
-- A deliberately small explicit manifest plus synthetic Auth/Storage receipt.
-- Demonstrates safety invariants; NOT a complete POTOK schema migration.
begin;
create role fixture_authenticated;create role fixture_operator;create role fixture_worker;
create schema closure_fixture;create schema account_fixture;create schema auth_fixture;
create table auth_fixture.users(id uuid primary key);
create table auth_fixture.sessions(id uuid primary key,user_id uuid not null references auth_fixture.users(id),expires_at timestamptz not null);
-- Independent tombstone persists even after Auth deletion.
create table closure_fixture.accounts(account_id uuid primary key,state text not null check(state in ('ACTIVE','CLOSING','TEST_CLOSED')),revision int not null default 1,closure_key uuid unique);
create table closure_fixture.cases(id uuid primary key,owner_id uuid not null,assignee_id uuid);
create table closure_fixture.confirmations(case_id uuid primary key references closure_fixture.cases(id),account_id uuid not null,closure_key uuid unique not null,plan_sha text not null check(plan_sha ~ '^[a-f0-9]{64}$'));
create table closure_fixture.storage_proofs(closure_key uuid primary key references closure_fixture.accounts(closure_key),revision int not null,plan_sha text not null);
create table account_fixture.profiles(user_id uuid primary key references auth_fixture.users(id) on delete restrict,body text);
create table account_fixture.foods(id uuid primary key,created_by uuid,source text check(source in ('shared','personal')));
create table account_fixture.diary(user_id uuid not null references auth_fixture.users(id) on delete restrict,id uuid primary key,food_id uuid references account_fixture.foods(id) on delete restrict,nutrients_snapshot int);
create table account_fixture.recipes(user_id uuid not null references auth_fixture.users(id) on delete restrict,id uuid primary key,body text);
create table account_fixture.ingredients(recipe_id uuid not null references account_fixture.recipes(id) on delete restrict,user_id uuid not null,id uuid primary key,body text);
create table account_fixture.outbox(user_id uuid not null references auth_fixture.users(id) on delete restrict,id uuid primary key,body text);
grant usage on schema account_fixture to fixture_authenticated,fixture_worker,fixture_operator;
grant usage on schema closure_fixture to fixture_authenticated,fixture_operator;

create function closure_fixture.require_active(p_account uuid) returns void language plpgsql security definer set search_path=pg_catalog as $$
declare s text;
begin
 -- Serialize all fenced writes against the ACTIVE -> CLOSING row update.
 -- This lock stays until transaction end. Unknown owner fails closed.
 select state into s from closure_fixture.accounts where account_id=p_account for update;
 if s is distinct from 'ACTIVE' then raise exception 'ACCOUNT_NOT_ACTIVE' using errcode='42501';end if;
end $$;
create function closure_fixture.live_owner() returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare a uuid:=nullif(current_setting('fixture.claim.sub',true),'')::uuid; sid uuid:=nullif(current_setting('fixture.claim.session',true),'')::uuid;
begin
 if current_setting('role',true)<>'fixture_authenticated' or a is null or sid is null then raise exception 'AUTH_REQUIRED' using errcode='42501';end if;
 -- Same lock order as operator begin: account row, then session check.
 perform closure_fixture.require_active(a);
 if not exists(select 1 from auth_fixture.sessions where id=sid and user_id=a and expires_at>clock_timestamp()) then raise exception 'SESSION_NOT_LIVE' using errcode='42501';end if;
 return a;
end $$;
create function closure_fixture.confirm_owner(p_case uuid,p_key uuid,p_plan text) returns void language plpgsql security definer set search_path=pg_catalog as $$
declare a uuid:=closure_fixture.live_owner();
begin
 if not exists(select 1 from closure_fixture.cases where id=p_case and owner_id=a) then raise exception 'CASE_OWNER_MISMATCH' using errcode='42501';end if;
 insert into closure_fixture.confirmations values(p_case,a,p_key,p_plan);
end $$;
create function closure_fixture.begin_approved(p_case uuid,p_account uuid,p_key uuid) returns void language plpgsql security definer set search_path=pg_catalog as $$
declare state_now text; key_now uuid;
begin
 select state,closure_key into state_now,key_now from closure_fixture.accounts where account_id=p_account for update;
 if not exists(select 1 from closure_fixture.confirmations c join closure_fixture.cases s on s.id=c.case_id
 where c.case_id=p_case and c.account_id=p_account and s.owner_id=c.account_id and c.closure_key=p_key) then raise exception 'CONFIRMATION_REQUIRED' using errcode='42501';end if;
 if state_now='CLOSING' and key_now=p_key then return;end if;
 if state_now is distinct from 'ACTIVE' then raise exception 'CLOSURE_CONFLICT' using errcode='42501';end if;
 update closure_fixture.accounts set state='CLOSING',revision=revision+1,closure_key=p_key where account_id=p_account;
 -- Atomic with the fence transition. Already issued JWT may still exist;
 -- the row-lock gate must reject it regardless of token expiration.
 delete from auth_fixture.sessions where user_id=p_account;
end $$;
create function closure_fixture.guard_owned_row() returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare a uuid; target uuid; caller text:=current_setting('role',true);
begin
 target:=case when TG_OP='DELETE' then old.user_id else new.user_id end;
 if caller='fixture_authenticated' then
  a:=closure_fixture.live_owner();
  if target is distinct from a or (TG_OP='UPDATE' and old.user_id is distinct from a) then raise exception 'OWNER_MISMATCH' using errcode='42501';end if;
 elsif caller='fixture_worker' then
  perform closure_fixture.require_active(target);
  if TG_OP='UPDATE' and old.user_id is distinct from target then raise exception 'OWNER_MISMATCH' using errcode='42501';end if;
 elsif caller='fixture_operator' and TG_OP='DELETE' then
  -- No direct fixture_operator table grants: only erase_bounded can delete.
  if not exists(select 1 from closure_fixture.accounts f join closure_fixture.storage_proofs p on p.closure_key=f.closure_key and p.revision=f.revision where f.account_id=target and f.state='CLOSING') then raise exception 'ERASURE_GATE_REQUIRED' using errcode='42501';end if;
 else raise exception 'CALLER_NOT_REVIEWED' using errcode='42501';
 end if;
 if TG_OP='DELETE' then return old;end if;return new;
end $$;
create function account_fixture.definer_write(p_id uuid,p_text text) returns void language plpgsql security definer set search_path=pg_catalog as $$
begin insert into account_fixture.outbox values(closure_fixture.live_owner(),p_id,p_text);end $$;
create function account_fixture.worker_write(p_owner uuid,p_id uuid,p_text text) returns void language plpgsql security definer set search_path=pg_catalog as $$
begin insert into account_fixture.outbox values(p_owner,p_id,p_text);end $$;
create function closure_fixture.record_synthetic_storage_proof(p_key uuid,p_revision int,p_sha text) returns void language plpgsql security definer set search_path=pg_catalog as $$
begin
 -- Synthetic proof injection only. Real workflow must bind trusted API
 -- receipts plus physical absence before issuing a durable proof.
 if not exists(select 1 from closure_fixture.accounts f join closure_fixture.confirmations c on c.closure_key=f.closure_key and c.account_id=f.account_id where f.closure_key=p_key and f.state='CLOSING' and f.revision=p_revision and c.plan_sha=p_sha) then raise exception 'STORAGE_PROOF_MISMATCH' using errcode='42501';end if;
 insert into closure_fixture.storage_proofs values(p_key,p_revision,p_sha) on conflict do nothing;
end $$;
create function closure_fixture.erase_bounded(p_account uuid,p_key uuid) returns void language plpgsql security definer set search_path=pg_catalog as $$
declare f closure_fixture.accounts%rowtype;
begin
 select * into strict f from closure_fixture.accounts where account_id=p_account for update;
 if f.state='TEST_CLOSED' and f.closure_key=p_key then return;end if;
 if f.state<>'CLOSING' or f.closure_key is distinct from p_key or not exists(select 1 from closure_fixture.storage_proofs p where p.closure_key=p_key and p.revision=f.revision) then raise exception 'ERASURE_GATE_REQUIRED' using errcode='42501';end if;
 -- Explicit bounded list. Never follow a foreign-key graph automatically.
 if exists(select 1 from account_fixture.diary d join account_fixture.foods p on p.id=d.food_id where p.source='personal' and p.created_by=p_account and d.user_id<>p_account) or
 exists(select 1 from account_fixture.ingredients i join account_fixture.recipes r on r.id=i.recipe_id where (r.user_id=p_account and i.user_id<>p_account) or (i.user_id=p_account and r.user_id<>p_account))
 then raise exception 'FOREIGN_REFERENCE_REVIEW_REQUIRED' using errcode='42501';end if;
 delete from account_fixture.ingredients where user_id=p_account and recipe_id in (select id from account_fixture.recipes where user_id=p_account);
 delete from account_fixture.recipes where user_id=p_account;
 delete from account_fixture.diary where user_id=p_account;
 delete from account_fixture.foods where created_by=p_account and source='personal';
 delete from account_fixture.profiles where user_id=p_account;
 delete from account_fixture.outbox where user_id=p_account;
 delete from auth_fixture.users where id=p_account;
 -- Only the bounded synthetic fixture is closed. Retention and shared
 -- authorship attribution are deliberately not erased by this prototype.
 update closure_fixture.accounts set state='TEST_CLOSED',revision=revision+1 where account_id=p_account;
end $$;
revoke all on all functions in schema closure_fixture,account_fixture from public;
grant execute on function closure_fixture.confirm_owner(uuid,uuid,text) to fixture_authenticated;
grant execute on function account_fixture.definer_write(uuid,text) to fixture_authenticated;
grant execute on function account_fixture.worker_write(uuid,uuid,text) to fixture_worker;
grant execute on function closure_fixture.begin_approved(uuid,uuid,uuid),closure_fixture.record_synthetic_storage_proof(uuid,int,text),closure_fixture.erase_bounded(uuid,uuid) to fixture_operator;
grant select,insert,update,delete on account_fixture.diary to fixture_authenticated;
alter table account_fixture.diary enable row level security;
create policy diary_own on account_fixture.diary to fixture_authenticated using(user_id=nullif(current_setting('fixture.claim.sub',true),'')::uuid) with check(user_id=nullif(current_setting('fixture.claim.sub',true),'')::uuid);
commit;
