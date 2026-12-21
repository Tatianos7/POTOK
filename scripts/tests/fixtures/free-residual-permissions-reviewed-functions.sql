-- Metadata-only function definitions reviewed on 21 December; no hosted data.
-- Used solely with synthetic, disposable PostgreSQL fixtures.
CREATE OR REPLACE FUNCTION public.apply_admin_approved_food_alias(p_review_id uuid, p_alias text DEFAULT NULL::text, p_comment text DEFAULT NULL::text)
 RETURNS TABLE(result text, alias_id uuid, error text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin_id uuid := auth.uid();
  v_review public.food_search_review_queue%rowtype;
  v_alias text;
  v_normalized_alias text;
  v_existing_alias public.food_aliases%rowtype;
  v_canonical_source text;
  v_has_ambiguous_event boolean := false;
  v_alias_id uuid;
  v_result text;
  v_error text;
  v_validation jsonb := '{}'::jsonb;
begin
  if not public.has_catalog_admin_access_v1() then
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
  end if;

  select *
  into v_review
  from public.food_search_review_queue
  where id = p_review_id
  for update;

  if not found then
    v_alias := coalesce(nullif(trim(coalesce(p_alias, '')), ''), 'unknown');
    v_normalized_alias := public.normalize_food_text(v_alias);
    v_result := 'review_not_found';
    v_error := 'Review row was not found.';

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

    return query select v_result, null::uuid, v_error;
    return;
  end if;

  v_alias := coalesce(nullif(trim(coalesce(p_alias, '')), ''), trim(v_review.query));
  v_normalized_alias := public.normalize_food_text(v_alias);

  v_validation := jsonb_build_object(
    'review_id', v_review.id,
    'review_status', v_review.status,
    'suggested_canonical_food_id', v_review.suggested_canonical_food_id,
    'alias', v_alias,
    'normalized_alias', v_normalized_alias,
    'source_event_ids', v_review.source_event_ids
  );

  if length(v_alias) = 0 or length(v_normalized_alias) = 0 then
    v_result := 'invalid_alias';
    v_error := 'Alias is blank after normalization.';
  elsif v_review.status <> 'approved' then
    v_result := 'not_approved';
    v_error := 'Review row is not approved.';
  elsif v_review.applied_alias_id is not null then
    v_result := 'already_applied';
    v_error := 'Review row already has an applied alias.';
  elsif v_review.suggested_canonical_food_id is null then
    v_result := 'orphan_canonical';
    v_error := 'Approved review row has no suggested canonical food.';
  else
    select source
    into v_canonical_source
    from public.foods
    where id = v_review.suggested_canonical_food_id;

    if not found then
      v_result := 'orphan_canonical';
      v_error := 'Suggested canonical food does not exist.';
    elsif v_canonical_source not in ('core', 'brand') then
      v_result := 'invalid_canonical_source';
      v_error := 'Suggested canonical food is not a shared core/brand food.';
    end if;
  end if;

  if v_result = 'already_applied' then
    insert into public.food_alias_apply_audit (
      source_review_id,
      alias_id,
      alias,
      normalized_alias,
      canonical_food_id,
      applied_by,
      result,
      error,
      validation,
      comment
    )
    values (
      v_review.id,
      v_review.applied_alias_id,
      v_alias,
      v_normalized_alias,
      v_review.suggested_canonical_food_id,
      v_admin_id,
      v_result,
      v_error,
      v_validation,
      p_comment
    );

    return query select v_result, v_review.applied_alias_id, v_error;
    return;
  end if;

  if v_result is null then
    if coalesce(array_length(v_review.source_event_ids, 1), 0) = 0 then
      v_result := 'missing_source_evidence';
      v_error := 'Review row has no source search events for safe alias apply.';
    end if;
  end if;

  if v_result is null then
    select exists (
      select 1
      from public.food_search_events
      where id = any(v_review.source_event_ids)
        and event_type = 'ambiguous'
    )
    into v_has_ambiguous_event;

    if v_has_ambiguous_event or v_review.metadata->>'event_type' = 'ambiguous' then
      v_result := 'ambiguous_alias';
      v_error := 'Ambiguous review rows are blocked from alias apply in this MVP.';
    end if;
  end if;

  if v_result is null then
    select *
    into v_existing_alias
    from public.food_aliases
    where normalized_alias = v_normalized_alias
    limit 1;

    if found and v_existing_alias.canonical_food_id = v_review.suggested_canonical_food_id then
      v_result := 'duplicate_alias';
      v_error := 'Alias already exists for the same canonical food.';
    elsif found then
      v_result := 'existing_alias_conflict';
      v_error := 'Alias already exists for another canonical food.';
    end if;
  end if;

  if v_result is null then
    begin
      insert into public.food_aliases (
        canonical_food_id,
        alias,
        source,
        verified,
        created_by_user_id
      )
      values (
        v_review.suggested_canonical_food_id,
        v_alias,
        'core',
        true,
        v_admin_id
      )
      returning id into v_alias_id;

      v_result := 'applied';
      v_error := null;
    exception
      when unique_violation then
        v_result := 'duplicate_alias';
        v_error := 'Alias became duplicate during apply.';
      when foreign_key_violation then
        v_result := 'orphan_canonical';
        v_error := 'Canonical food reference failed during apply.';
      when others then
        v_result := 'insert_failed';
        v_error := sqlerrm;
    end;
  end if;

  insert into public.food_alias_apply_audit (
    source_review_id,
    alias_id,
    alias,
    normalized_alias,
    canonical_food_id,
    applied_by,
    result,
    error,
    validation,
    comment
  )
  values (
    v_review.id,
    v_alias_id,
    v_alias,
    v_normalized_alias,
    v_review.suggested_canonical_food_id,
    v_admin_id,
    v_result,
    v_error,
    v_validation,
    p_comment
  );

  update public.food_search_review_queue
  set
    applied_alias_id = coalesce(v_alias_id, applied_alias_id),
    alias_applied_by = case when v_result = 'applied' then v_admin_id else alias_applied_by end,
    alias_applied_at = case when v_result = 'applied' then now() else alias_applied_at end,
    alias_apply_result = v_result,
    alias_apply_error = v_error,
    updated_at = now()
  where id = v_review.id;

  return query select v_result, v_alias_id, v_error;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ensure_public_exercise_definition_target()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  if not exists (
    select 1
    from public.exercises e
    where e.id = new.exercise_id
      and coalesce(e.is_custom, false) = false
  ) then
    raise exception 'exercise definitions support only public exercises';
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.rls_auto_enable()
 RETURNS event_trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  cmd record;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        EXECUTE format('alter table if exists %s enable row level security', cmd.object_identity);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$function$;

CREATE OR REPLACE FUNCTION public.update_food_missing_food_drafts_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_food_missing_review_queue_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_food_search_review_queue_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_recipe_notes_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_workout_day_notes_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_workout_entry_notes_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;
