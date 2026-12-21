-- Free exercise muscle-link privacy. No rows, catalogue, or history are changed.
-- Stage has one broad select policy; Production has two. Both environments
-- use owner-checked writes for custom links. Preserve those policies and the
-- existing authenticated parent catalogue; only read scope is narrowed.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';

do $preflight$
declare
  target text;
begin
  if to_regclass('public.exercise_muscles') is null or to_regclass('public.exercises') is null then
    raise exception 'Exercise link privacy: required relation is missing';
  end if;
  if (to_regclass('public.exercise_definitions') is null)
      is distinct from (to_regclass('public.exercise_definition_media') is null) then
    raise exception 'Exercise link privacy: partial definition layer requires review';
  end if;
  -- Never mask an unreviewed alternate read/ALL policy or disable existing RLS.
  for target in select unnest(array['exercise_muscles','exercises','exercise_definitions','exercise_definition_media'])
  loop
    if to_regclass('public.' || target) is null then continue; end if;
    if not exists (
      select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relname=target and c.relkind='r' and c.relrowsecurity
    ) or not has_table_privilege('authenticated','public.'||target,'SELECT') then
      raise exception 'Exercise link privacy: unreviewed relation/permissions %', target;
    end if;
  end loop;
  if exists (
    select 1 from pg_policies p where p.schemaname='public' and p.permissive='PERMISSIVE'
      and p.cmd in ('SELECT','ALL') and (
        (p.tablename='exercise_muscles' and (p.cmd<>'SELECT' or p.policyname not in (
          'Anyone can read exercise muscle links', 'exercise_muscles_select_authenticated',
          'exercise_muscles_select_catalog_or_owner_v1'
        ))) or
        (p.tablename='exercise_definitions' and (p.cmd<>'SELECT' or p.policyname not in (
          'exercise_definitions_select_public_v1', 'exercise_definitions_select_standard_v1'
        ))) or
        (p.tablename='exercise_definition_media' and (p.cmd<>'SELECT' or p.policyname not in (
          'exercise_definition_media_select_public_v1', 'exercise_definition_media_select_standard_v1'
        )))
      )
  ) then raise exception 'Exercise link privacy: unreviewed permissive SELECT/ALL policy'; end if;
  -- Client-facing derived catalogue views must keep applying table policies.
  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname in ('exercise_definition_cards','exercises_full_view')
      and (c.relkind<>'v' or not coalesce('security_invoker=true'=any(c.reloptions),false))
  ) then raise exception 'Exercise link privacy: unreviewed catalogue view security'; end if;
end
$preflight$;

drop policy if exists "Anyone can read exercise muscle links" on public.exercise_muscles;
drop policy if exists exercise_muscles_select_authenticated on public.exercise_muscles;
drop policy if exists exercise_muscles_select_catalog_or_owner_v1 on public.exercise_muscles;
drop policy if exists exercise_muscles_read_boundary_v1 on public.exercise_muscles;
-- No guest UI uses these links; existing catalogue views/categories and Staging
-- already require authentication. Do not change public.exercises/muscles grants.
revoke select on public.exercise_muscles from public, anon;
create policy exercise_muscles_select_catalog_or_owner_v1 on public.exercise_muscles
  for select to authenticated using (
    (select auth.uid()) is not null and exists (
      select 1 from public.exercises e where e.id=exercise_muscles.exercise_id
        and ((e.is_custom is false and e.created_by_user_id is null)
          or (e.is_custom is true and e.created_by_user_id=(select auth.uid())))
    )
  );
-- Restrictive companion is a ceiling even if another permissive read policy
-- gets added later. It does not relax parent RLS, nor affect service_role
-- bypass or any existing insert/delete policy. Archived owned links still read.
create policy exercise_muscles_read_boundary_v1 on public.exercise_muscles
  as restrictive for select to anon, authenticated using (
    (select auth.uid()) is not null and exists (
      select 1 from public.exercises e where e.id=exercise_muscles.exercise_id
        and ((e.is_custom is false and e.created_by_user_id is null)
          or (e.is_custom is true and e.created_by_user_id=(select auth.uid())))
    )
  );

-- Production-only optional definition layer is already write-trigger-protected
-- and only client-readable by authenticated. Limit its reads to verified shared
-- parents too, even if a future operator/import mistakenly adds a private link.
-- Staging currently has neither relation; do not create or populate new tables.
do $definitions$
declare
  target text;
  predicate text;
begin
  for target in select unnest(array['exercise_definitions','exercise_definition_media'])
  loop
    if to_regclass('public.' || target) is null then continue; end if;
    execute format('drop policy if exists %I on public.%I',target||'_select_public_v1',target);
    execute format('drop policy if exists %I on public.%I',target||'_select_standard_v1',target);
    execute format('drop policy if exists %I on public.%I',target||'_read_boundary_v1',target);
    predicate:=format('((select auth.uid()) is not null and exists (
      select 1 from public.exercises e where e.id=%I.exercise_id
        and e.is_custom is false and e.created_by_user_id is null))',target);
    execute format('create policy %I on public.%I for select to authenticated using %s',
      target||'_select_standard_v1',target,predicate);
    execute format('create policy %I on public.%I as restrictive for select to anon, authenticated using %s',
      target||'_read_boundary_v1',target,predicate);
  end loop;
end
$definitions$;

commit;
