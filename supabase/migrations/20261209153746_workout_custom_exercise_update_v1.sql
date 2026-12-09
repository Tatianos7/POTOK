-- Save the fields and muscle links in the same transaction. The caller's RLS
-- still applies and both the ownership check and the row lock live in the DB.
create function public.update_workout_custom_exercise_v1(
  p_exercise_id uuid, p_name text, p_category_id uuid, p_description text, p_muscle_ids uuid[]
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_exercise public.exercises%rowtype;
  v_name text := nullif(pg_catalog.btrim(p_name), '');
  v_muscles uuid[];
  v_links jsonb;
  v_category jsonb;
begin
  if v_owner is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  select e.* into v_exercise
    from public.exercises e where e.id = p_exercise_id and e.created_by_user_id = v_owner and e.is_custom
    for update;
  if not found then
    raise exception 'custom exercise unavailable' using errcode = '42501';
  end if;
  if v_name is null or p_category_id is null or p_muscle_ids is null
    or pg_catalog.array_position(p_muscle_ids, null::uuid) is not null then
    raise exception 'invalid exercise fields' using errcode = '22023';
  end if;

  select pg_catalog.to_jsonb(c) into v_category
    from public.exercise_categories c where c.id = p_category_id;
  if not found then raise exception 'invalid exercise category' using errcode = '22023'; end if;

  select coalesce(pg_catalog.array_agg(distinct m order by m), array[]::uuid[]) into v_muscles
    from pg_catalog.unnest(p_muscle_ids) as u(m);
  if (select count(*) from public.muscles m where m.id = any(v_muscles)) <> pg_catalog.cardinality(v_muscles) then
    raise exception 'invalid exercise muscles' using errcode = '22023';
  end if;

  if (v_exercise.name, v_exercise.category_id, v_exercise.description)
      is distinct from (v_name, p_category_id, p_description) then
    update public.exercises e set name = v_name, category_id = p_category_id, description = p_description
      where e.id = p_exercise_id and e.created_by_user_id = v_owner and e.is_custom
      returning e.* into v_exercise;
    if not found then raise exception 'custom exercise update denied' using errcode = '42501'; end if;
  end if;

  delete from public.exercise_muscles l
    where l.exercise_id = p_exercise_id and not (l.muscle_id = any(v_muscles));
  insert into public.exercise_muscles(exercise_id, muscle_id)
    select p_exercise_id, m from pg_catalog.unnest(v_muscles) as u(m)
    on conflict (exercise_id, muscle_id) do nothing;

  select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('muscle', pg_catalog.to_jsonb(m))
    order by m.name, m.id), '[]'::jsonb) into v_links
    from public.exercise_muscles l join public.muscles m on m.id = l.muscle_id
    where l.exercise_id = p_exercise_id;
  if (select coalesce(pg_catalog.array_agg(l.muscle_id order by l.muscle_id), array[]::uuid[])
        from public.exercise_muscles l where l.exercise_id = p_exercise_id) is distinct from v_muscles then
    raise exception 'custom exercise muscles update denied' using errcode = '42501';
  end if;
  return pg_catalog.to_jsonb(v_exercise) || pg_catalog.jsonb_build_object('category', v_category, 'exercise_muscles', v_links);
end;
$$;
revoke all on function public.update_workout_custom_exercise_v1(uuid,text,uuid,text,uuid[]) from public, anon;
grant execute on function public.update_workout_custom_exercise_v1(uuid,text,uuid,text,uuid[]) to authenticated;
