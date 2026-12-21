-- Residual security advisory hardening after 20261221 Free security package.
-- Exact reviewed production function bodies only. The optional legacy functions
-- are absent in Staging; skip missing signatures, refuse changed/polymorphic bodies.
-- No data rewrite or deletion; no broad revocation of legitimate client RPCs.
begin;
set local lock_timeout='2s';
set local statement_timeout='30s';

do $pin$
declare
  item record;
  target oid;
  actual record;
begin
  for item in select * from (values
      ('public.ensure_public_exercise_definition_target()', '80768f05874208d3cad6dd144f41b465'),
      ('public.update_food_missing_food_drafts_updated_at()', '1c4318bee4240d4113d86fad7eb15623'),
      ('public.update_food_missing_review_queue_updated_at()', '1c4318bee4240d4113d86fad7eb15623'),
      ('public.update_food_search_review_queue_updated_at()', '1c4318bee4240d4113d86fad7eb15623'),
      ('public.update_recipe_notes_updated_at()', '9b1889f56258bf9d6554213c05019c76'),
      ('public.update_workout_day_notes_updated_at()', '9b1889f56258bf9d6554213c05019c76'),
      ('public.update_workout_entry_notes_updated_at()', '9b1889f56258bf9d6554213c05019c76')
  ) as reviewed(signature, body_md5)
  loop
    target:=pg_catalog.to_regprocedure(item.signature);
    if target is null then continue; end if;
    select p.prosecdef, p.prorettype, pg_catalog.pg_get_userbyid(p.proowner) owner_name,
           pg_catalog.md5(p.prosrc) body_md5 into actual
      from pg_catalog.pg_proc p where p.oid=target;
    if actual.prosecdef or actual.prorettype <> 'pg_catalog.trigger'::regtype
       or actual.owner_name <> 'postgres' or actual.body_md5 <> item.body_md5 then
      raise exception 'Unreviewed residual trigger baseline: %',item.signature;
    end if;
    -- The reviewed updated_at bodies use only pg_catalog.now(); exercise
    -- validation uses an explicitly qualified public.exercises relation.
    execute 'alter function '||item.signature||' set search_path=pg_catalog,pg_temp';
  end loop;
end
$pin$;

-- Provider-installed event trigger is not an application RPC. Its event binding
-- and service_role grant remain intact. Remove unnecessary direct user grants.
do $event$
declare
  target oid:=pg_catalog.to_regprocedure('public.rls_auto_enable()');
  actual record;
begin
  if target is null then return; end if;
  select p.prosecdef,p.prorettype,pg_catalog.pg_get_userbyid(p.proowner) owner_name,
         pg_catalog.md5(p.prosrc) body_md5 into actual
    from pg_catalog.pg_proc p where p.oid=target;
  if not actual.prosecdef or actual.prorettype <> 'pg_catalog.event_trigger'::regtype
     or actual.owner_name <> 'postgres' or actual.body_md5 <> '99be20677b456ea8d3be47bdd44fb369'
     or not exists(select 1 from pg_catalog.pg_event_trigger where evtfoid=target) then
    raise exception 'Unreviewed rls_auto_enable event trigger baseline';
  end if;
  alter function public.rls_auto_enable() set search_path=pg_catalog,pg_temp;
  revoke execute on function public.rls_auto_enable() from public,anon,authenticated;
end
$event$;

-- Existing legacy alias RPC intentionally remains an authenticated endpoint:
-- it validates a verified admin on the server. Its previous denial branch
-- wrote untrusted aliases/comments and user IDs to a privileged audit table.
-- Replace ONLY that branch, preserving all valid-admin behavior, signature,
-- defaults, owner, grants, and search_path. Exact fingerprint guards drift.
do $alias$
declare
  target oid:=pg_catalog.to_regprocedure('public.apply_admin_approved_food_alias(uuid,text,text)');
  actual record;
  next_source text;
  next_definition text;
  old_gate constant text:=$oldgate$  if not public.has_catalog_admin_access_v1() then
    v_result := 'permission_denied';
    v_error := 'Current user is not an admin.';

    if v_admin_id is not null then
      v_alias := coalesce(nullif(trim(coalesce(p_alias, '')), ''), 'unknown');
      v_normalized_alias := public.normalize_food_text(v_alias);

      insert into public.food_alias_apply_audit (
        source_review_id,
        alias,
        normalized_alias,
        applied_by,
        result,
        error,
        validation,
        comment
      )
      values (
        null,
        v_alias,
        v_normalized_alias,
        v_admin_id,
        v_result,
        v_error,
        jsonb_build_object('review_id', p_review_id),
        p_comment
      );
    end if;

    return query select v_result, null::uuid, v_error;
    return;
  end if;$oldgate$;
  new_gate constant text:=$newgate$  if v_admin_id is null or public.has_catalog_admin_access_v1() is distinct from true then
    -- Do not persist caller-supplied aliases, comments or guessed review IDs on denial.
    return query select 'permission_denied'::text, null::uuid, 'Current user is not an admin.'::text;
    return;
  end if;$newgate$;
begin
  if target is null then return; end if;
  select p.prosrc,p.prosecdef,p.prorettype,p.proconfig,pg_catalog.pg_get_userbyid(p.proowner) owner_name,
         pg_catalog.md5(p.prosrc) body_md5 into actual
    from pg_catalog.pg_proc p where p.oid=target;
  if not actual.prosecdef or actual.prorettype <> 'pg_catalog.record'::regtype
     or actual.owner_name <> 'postgres' or actual.proconfig is distinct from array['search_path=""']
     or pg_catalog.has_function_privilege('anon',target,'EXECUTE')
     or not pg_catalog.has_function_privilege('authenticated',target,'EXECUTE')
     or pg_catalog.to_regprocedure('public.has_catalog_admin_access_v1()') is null then
    raise exception 'Unreviewed alias RPC authority baseline';
  end if;
  if actual.body_md5 = '0245721610950b62ca44449d7acbc39c' then return; end if;
  if actual.body_md5 <> '5533d63e61b5425a201afddc08eeb9c8'
     or pg_catalog.strpos(actual.prosrc,old_gate)=0 then
    raise exception 'Unreviewed alias RPC body baseline';
  end if;
  next_source:=pg_catalog.replace(actual.prosrc,old_gate,new_gate);
  if pg_catalog.md5(next_source) <> '0245721610950b62ca44449d7acbc39c' then
    raise exception 'Unexpected alias RPC replacement result';
  end if;
  next_definition:=pg_catalog.replace(pg_catalog.pg_get_functiondef(target),actual.prosrc,next_source);
  execute next_definition;
  if (select pg_catalog.md5(prosrc) from pg_catalog.pg_proc where oid=target)
      <> '0245721610950b62ca44449d7acbc39c' then
    raise exception 'Alias RPC readback mismatch';
  end if;
end
$alias$;

commit;
