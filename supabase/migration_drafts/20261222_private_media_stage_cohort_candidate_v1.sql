-- DRAFT ONLY: exact Staging project ozidryfvhkcbtpnulakq, never Production.
-- Enrollment is sticky; revoking a session never restores legacy routes.
-- Install empty first. Separate review for adding the exact two synthetic users.
-- No service_role key in client, no authenticated writes to enrollment.
create table potok_closure.private_media_stage_cohort_v1(
 account_id uuid primary key references auth.users(id) on delete restrict,
 trial_id uuid not null,
 side text not null check(side in ('A','B')),
 enrolled_at timestamptz not null default clock_timestamp(),
 unique(trial_id,side)
);
alter table potok_closure.private_media_stage_cohort_v1 enable row level security;
revoke all on potok_closure.private_media_stage_cohort_v1 from public,anon,authenticated,service_role;

create function potok_closure.private_media_stage_enrolled_v1(p_owner uuid)
returns boolean language sql stable security definer set search_path='pg_catalog' as $$
 select p_owner is not null and exists(select 1 from potok_closure.private_media_stage_cohort_v1 c where c.account_id=p_owner)
$$;
revoke all on function potok_closure.private_media_stage_enrolled_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function potok_closure.private_media_stage_enrolled_v1(uuid) to service_role;

-- Membership deliberately works on a revoked but otherwise valid old JWT;
-- otherwise OLD tokens would drop into the unchanged legacy RLS branch.
create function potok_closure.private_media_stage_self_enrolled_v1()
returns boolean language sql stable security definer set search_path='pg_catalog' as $$
 select potok_closure.private_media_stage_enrolled_v1(auth.uid())
$$;
revoke all on function potok_closure.private_media_stage_self_enrolled_v1() from public,anon,authenticated,service_role;
grant execute on function potok_closure.private_media_stage_self_enrolled_v1() to authenticated;

create function potok_closure.private_media_stage_live_session_v1()
returns boolean language plpgsql stable security definer set search_path='pg_catalog' as $$
declare a uuid:=auth.uid(); claims jsonb:=auth.jwt(); sid uuid; now_at timestamptz:=statement_timestamp();
begin
 if current_setting('transaction_isolation')<>'read committed' or a is null
 or claims->>'role' is distinct from 'authenticated' or claims->>'sub' is distinct from a::text
 or coalesce(claims->>'session_id','') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
 or coalesce(claims->>'exp','') !~ '^[0-9]{1,12}$' then return false; end if;
 sid:=(claims->>'session_id')::uuid;
 if (claims->>'exp')::numeric<=extract(epoch from now_at) then return false; end if;
 return exists(select 1 from auth.users u join auth.sessions s on s.user_id=u.id and s.id=sid
 join potok_closure.accounts_v1 c on c.account_id=u.id
 where u.id=a and u.is_anonymous is false and u.deleted_at is null
 and (u.banned_until is null or u.banned_until<=now_at)
 and (s.not_after is null or s.not_after>now_at) and c.state='ACTIVE');
end $$;
revoke all on function potok_closure.private_media_stage_live_session_v1() from public,anon,authenticated,service_role;
grant execute on function potok_closure.private_media_stage_live_session_v1() to authenticated;

create function public.private_media_stage_preview_allowed_v1()
returns boolean language sql stable security definer set search_path='pg_catalog' as $$
 select potok_closure.private_media_stage_self_enrolled_v1() and potok_closure.private_media_stage_live_session_v1()
$$;
revoke all on function public.private_media_stage_preview_allowed_v1() from public,anon,authenticated,service_role;
grant execute on function public.private_media_stage_preview_allowed_v1() to authenticated;

-- Blank array elements are old UI placeholders; all other content, including
-- unexpected JSON, must be reconciled before enrollment. Never inspect media bytes.
create function potok_closure.private_media_stage_inline_empty_v1(v jsonb)
returns boolean language sql immutable set search_path='pg_catalog' as $$
 select case when v is null or v='null'::jsonb then true
 when jsonb_typeof(v)='array' then not exists(select 1 from jsonb_array_elements(v) j where j.value is distinct from '""'::jsonb)
 else false end
$$;
revoke all on function potok_closure.private_media_stage_inline_empty_v1(jsonb) from public,anon,authenticated,service_role;
grant execute on function potok_closure.private_media_stage_inline_empty_v1(jsonb) to authenticated;

-- Only the reviewed migration operator may invoke this; even service_role
-- cannot enroll arbitrary identities via an exposed RPC.
-- Call after all scoped media policies and readiness functions are installed.
create function potok_closure.private_media_stage_enroll_trial_v1(p_trial uuid,p_a uuid,p_b uuid,p_created_after timestamptz)
returns void language plpgsql security definer set search_path='pg_catalog' as $$
declare owner uuid; side text; n timestamptz:=clock_timestamp(); ids uuid[]:=array[p_a,p_b];
begin
 if p_trial is null or p_a is null or p_b is null or p_a=p_b or p_trial in(p_a,p_b)
 or p_created_after is null or p_created_after<n-interval '4 hours' or p_created_after>n then
  raise exception 'INVALID_STAGE_TRIAL_SCOPE'; end if;
 if exists(select 1 from potok_closure.private_media_stage_cohort_v1) then raise exception 'STAGE_TRIAL_ALREADY_ACTIVE'; end if;
 -- Keep enrollment atomic with respect to the legacy photo/recipe/workout
 -- metadata. Locks are taken only after separate authorization, on Stage,
 -- with short lock timeout; the enrolled accounts must be fresh/quiesced.
 lock table potok_closure.private_media_stage_cohort_v1 in share row exclusive mode;
 lock table public.user_measurements,public.measurement_history,public.measurement_photo_history,public.measurement_photo_assets,public.measurement_photo_album_revisions,public.measurement_photo_retirements,public.recipes,public.user_exercise_media in share row exclusive mode;
 if exists(select 1 from potok_closure.private_media_stage_cohort_v1) then raise exception 'STAGE_TRIAL_ALREADY_ACTIVE'; end if;
 foreach owner in array ids loop
   side:=case when owner=p_a then 'A' else 'B' end;
   if not exists(select 1 from auth.users u join potok_closure.accounts_v1 c on c.account_id=u.id
    where u.id=owner and u.created_at>=p_created_after and u.created_at<=n
    and u.email='potok-media-trial-'||replace(p_trial::text,'-','')||'-'||lower(side)||'@example.com'
    and u.raw_app_meta_data->>'potok_private_media_trial'=p_trial::text
    and u.raw_app_meta_data->>'potok_trial_side'=side
    and u.email_confirmed_at is not null and u.is_anonymous is false and u.deleted_at is null
    and (u.banned_until is null or u.banned_until<=n) and c.state='ACTIVE')
   then raise exception 'STAGE_TRIAL_IDENTITY_UNVERIFIED'; end if;
   if exists(select 1 from auth.sessions ss where ss.user_id=owner) then raise exception 'STAGE_TRIAL_SESSIONS_NOT_QUIESCED'; end if;
   -- No inline legacy data hiding, deletion, or automatic migration.
   if exists(select 1 from public.user_measurements m where m.user_id=owner and
     not(potok_closure.private_media_stage_inline_empty_v1(m.photos) and potok_closure.private_media_stage_inline_empty_v1(m.additional_photos)))
   or exists(select 1 from public.measurement_history m where m.user_id=owner and
     not(potok_closure.private_media_stage_inline_empty_v1(m.photos) and potok_closure.private_media_stage_inline_empty_v1(m.additional_photos)))
   or exists(select 1 from public.measurement_photo_history m where m.user_id=owner and
     not(potok_closure.private_media_stage_inline_empty_v1(m.photos) and potok_closure.private_media_stage_inline_empty_v1(m.additional_photos)))
   then raise exception 'STAGE_TRIAL_UNRECONCILED_INLINE_PHOTOS'; end if;
   -- Scope preflight may accept existing canonical old-format synthetic files.
   -- The module readiness functions verify every linked object and reject
   -- ambiguous or orphaned fixtures. They are deliberately required.
   if potok_closure.private_media_stage_measurement_ready_v1(owner) is not true
   or potok_closure.private_media_stage_recipe_ready_v1(owner) is not true
   or potok_closure.private_media_stage_exercise_ready_v1(owner) is not true
   then raise exception 'STAGE_TRIAL_MEDIA_NOT_READY'; end if;
   insert into potok_closure.private_media_stage_cohort_v1(account_id,trial_id,side) values(owner,p_trial,side);
 end loop;
end $$;
revoke all on function potok_closure.private_media_stage_enroll_trial_v1(uuid,uuid,uuid,timestamptz) from public,anon,authenticated,service_role;
