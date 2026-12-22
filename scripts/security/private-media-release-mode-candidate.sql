-- DRAFT ONLY. Local review using already-tested Stage primitives; not a
-- Production migration. Install the production-equivalent account
-- lifecycle, membership, migration receipts and live-session guards first.
-- No state writes, membership changes, data movement or new permissions to
-- underlying tables. Only explicit authenticated live state is disclosed.
create function public.private_media_release_mode_v1()
returns text language sql stable security definer set search_path='pg_catalog' as $$
 select case
   when auth.uid() is null or potok_closure.private_media_stage_live_session_v1() is not true then 'unavailable'
   when potok_closure.private_media_stage_self_enrolled_v1() is true then 'protected'
   when potok_closure.private_media_stage_self_enrolled_v1() is false then 'legacy'
   else 'unavailable'
 end
$$;
revoke all on function public.private_media_release_mode_v1() from public,anon,authenticated,service_role;
grant execute on function public.private_media_release_mode_v1() to authenticated;
