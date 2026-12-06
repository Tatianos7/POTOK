-- Production rollout preparation; does not open access or change diary rows.
-- Requires the reader and web-pilot migrations already installed. Enable only
-- after a compatible Android reader is distributed and verified.
begin;
set local lock_timeout = '4s';

create table potok_native_manual_v1.free_rollout (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
alter table potok_native_manual_v1.free_rollout enable row level security;
revoke all on potok_native_manual_v1.free_rollout from public, anon, authenticated, service_role;
insert into potok_native_manual_v1.free_rollout (singleton, enabled) values (true, false);

-- Reuse the same gate the save, edit, copy and forward-plan endpoints all
-- check. Keep auth, ownership, snapshot and replay contracts unchanged.
create or replace function potok_native_manual_v1.web_pilot_access_v1()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    exists (select 1 from potok_native_manual_v1.free_rollout r where r.singleton and r.enabled)
    or exists (select 1 from potok_native_manual_v1.web_pilot w where w.user_id = auth.uid())
  );
$$;

commit;
