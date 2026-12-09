-- Plans live outside workout_entries so old clients, history, and progress cannot count them as facts.
-- Requires the already-deployed workout metric, unit, soft-delete, and exercise snapshot columns.
begin;

create table public.workout_planned_entries (
  like public.workout_entries including defaults including constraints,
  completed_at timestamptz,
  primary key (id),
  foreign key (workout_day_id) references public.workout_days(id) on delete cascade,
  foreign key (exercise_id) references public.exercises(id) on delete restrict,
  unique (workout_day_id, idempotency_key),
  check (idempotency_key is not null)
);

create index workout_planned_entries_day_active_idx
  on public.workout_planned_entries (workout_day_id, created_at)
  where completed_at is null and deleted_at is null;
create index workout_planned_entries_exercise_idx
  on public.workout_planned_entries (exercise_id);

create trigger workout_planned_entry_update_clock
before update on public.workout_planned_entries
for each row execute function public.update_updated_at_column();

alter table public.workout_planned_entries enable row level security;
revoke all on table public.workout_planned_entries from public, anon, authenticated;
grant select, insert, update on table public.workout_planned_entries to authenticated;

create policy workout_planned_entries_owner on public.workout_planned_entries
for all to authenticated
using (exists (
  select 1 from public.workout_days d where d.id = workout_day_id and d.user_id = (select auth.uid())
))
with check (exists (
  select 1 from public.workout_days d where d.id = workout_day_id and d.user_id = (select auth.uid())
));

create function public.complete_workout_plan_v1(
  p_date date,
  p_time_zone text,
  p_entries jsonb
) returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_owner uuid := auth.uid();
  v_today date;
  v_day uuid;
  v_count int;
  v_matching int;
  v_finished int;
  v_conflicts int;
  v_inserted int;
begin
  if v_owner is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  select (now() at time zone z.name)::date into v_today
    from pg_catalog.pg_timezone_names z where z.name = p_time_zone;
  if p_date is null or v_today is null or p_date > v_today then
    raise exception 'workout date is in the future or invalid' using errcode = '22023';
  end if;
  if p_entries is null or jsonb_typeof(p_entries) is distinct from 'array' then
    raise exception 'plan entries are required' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_entries);
  if v_count < 1 or v_count > 1000 or (
    select count(distinct e.id) from jsonb_to_recordset(p_entries) as e(id uuid, version timestamptz)
    where e.id is not null and e.version is not null
  ) <> v_count then
    raise exception 'invalid plan selection' using errcode = '22023';
  end if;

  -- Serialize confirmations on the same day. Also lock the selected rows against edits/removals.
  select d.id into v_day from public.workout_days d
    where d.user_id = v_owner and d.date = p_date for update;
  if v_day is null then
    raise exception 'plan not found' using errcode = 'P0002';
  end if;
  perform p.id
    from public.workout_planned_entries p
    join jsonb_to_recordset(p_entries) as e(id uuid, version timestamptz) on e.id = p.id
    where p.workout_day_id = v_day order by p.id for update of p;

  select count(*), count(*) filter (where p.completed_at is not null),
         count(*) filter (where p.deleted_at is not null or
           (p.completed_at is null and p.updated_at is distinct from e.version))
    into v_matching, v_finished, v_conflicts
    from public.workout_planned_entries p
    join jsonb_to_recordset(p_entries) as e(id uuid, version timestamptz) on e.id = p.id
    where p.workout_day_id = v_day;

  if v_matching <> v_count or v_conflicts > 0 then
    raise exception 'plan changed before confirmation' using errcode = '40001';
  end if;
  -- Already-completed IDs are receipts for a lost reply. They must never restore a later deleted fact.
  if v_finished = v_count then
    return v_count;
  end if;

  insert into public.workout_entries (
    workout_day_id, exercise_id, metric_type, sets, reps, weight, base_unit, display_unit, display_amount,
    idempotency_key, exercise_name_snapshot, exercise_category_id_snapshot, exercise_category_name_snapshot,
    canonical_exercise_id_snapshot, primary_muscles_snapshot, secondary_muscles_snapshot, muscles_snapshot
  )
  select p.workout_day_id, p.exercise_id, p.metric_type, p.sets, p.reps, p.weight, p.base_unit, p.display_unit,
    p.display_amount, 'free-workout-confirm-v1:' || p.id::text, p.exercise_name_snapshot,
    p.exercise_category_id_snapshot, p.exercise_category_name_snapshot, p.canonical_exercise_id_snapshot,
    p.primary_muscles_snapshot, p.secondary_muscles_snapshot, p.muscles_snapshot
  from public.workout_planned_entries p
  join jsonb_to_recordset(p_entries) as e(id uuid, version timestamptz) on e.id = p.id
  where p.workout_day_id = v_day and p.completed_at is null;
  get diagnostics v_inserted = row_count;
  if v_inserted <> v_count - v_finished then
    raise exception 'could not confirm entire selection' using errcode = '40001';
  end if;

  update public.workout_planned_entries p set completed_at = now()
    from jsonb_to_recordset(p_entries) as e(id uuid, version timestamptz)
    where p.workout_day_id = v_day and p.id = e.id and p.completed_at is null;
  return v_count;
end
$$;

revoke all on function public.complete_workout_plan_v1(date, text, jsonb) from public, anon, authenticated;
grant execute on function public.complete_workout_plan_v1(date, text, jsonb) to authenticated;

commit;
