-- Serialize numeric measurement changes per owner. The history and current snapshot
-- are committed together; legacy date, IDs and both photo sources remain intact.
create or replace function public.mutate_measurement_day_v1(
  p_day date,
  p_as_of date,
  p_mode text,
  p_values jsonb default '[]'::jsonb,
  p_expected_id text default null,
  p_expected_values jsonb default null
) returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  saved public.measurement_history%rowtype;
  replacement public.measurement_history%rowtype;
  affected jsonb;
  next_values jsonb;
  new_current jsonb;
  matched integer;
begin
  if owner_id is null then raise insufficient_privilege using message = 'measurement_auth_required'; end if;
  if p_day is null or p_as_of is null or p_mode is null or p_mode not in ('patch','edit','delete')
    or pg_catalog.jsonb_typeof(p_values) is distinct from 'array' then
    raise invalid_parameter_value using message = 'measurement_invalid_request';
  end if;
  if p_mode <> 'delete' and (
    pg_catalog.jsonb_array_length(p_values) not between 1 and 18
    or exists (
      select 1 from pg_catalog.jsonb_array_elements(p_values) as v(item)
      where pg_catalog.jsonb_typeof(item) <> 'object'
        or coalesce(item->>'id', '') !~ '^[[:alnum:]_-]{1,120}$'
        or length(btrim(coalesce(item->>'name', ''))) not between 1 and 120
        or pg_catalog.jsonb_typeof(item->'value') is distinct from 'string'
        or not (case when item->>'value' ~ '^[0-9]{1,11}(\.[0-9]{1,2})?$'
          then (item->>'value')::numeric > 0 else p_mode = 'edit' and item->>'value' = '' end)
    ) or not exists (
      select 1 from pg_catalog.jsonb_array_elements(p_values) as v(item) where item->>'value' <> ''
    ) or (
      select count(distinct item->>'id') from pg_catalog.jsonb_array_elements(p_values) as v(item)
    ) <> pg_catalog.jsonb_array_length(p_values)
  ) then raise invalid_parameter_value using message = 'measurement_invalid_values'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('potok-measurements:' || owner_id::text, 0));
  -- The null-day aliases preserve rows created before canonical dates were introduced.
  select count(*) into matched from public.measurement_history h
    where h.user_id = owner_id and (
      h.day = p_day or (h.day is null and h.date::text in (p_day::text, pg_catalog.to_char(p_day,'DD.MM.YYYY')))
    );
  if matched > 1 then raise serialization_failure using message = 'measurement_history_changed'; end if;
  select h.* into saved from public.measurement_history h
    where h.user_id = owner_id and (
      h.day = p_day or (h.day is null and h.date::text in (p_day::text, pg_catalog.to_char(p_day,'DD.MM.YYYY')))
    )
    for update;

  if p_mode in ('edit', 'delete') and (
    saved.id is null or saved.id::text is distinct from p_expected_id
    or (saved.measurements is distinct from p_expected_values
      and not (p_mode = 'edit' and saved.measurements = p_values))
  ) then raise serialization_failure using message = 'measurement_history_changed'; end if;

  if p_mode = 'delete' then
    affected := saved.measurements;
    delete from public.measurement_history h where h.id = saved.id and h.user_id = owner_id;
    if not found then raise serialization_failure using message = 'measurement_history_changed'; end if;
  else
    affected := case when p_mode = 'edit' then saved.measurements || p_values else p_values end;
    if p_mode = 'patch' and saved.id is not null then
      select coalesce(jsonb_agg(old.item order by old.n), '[]'::jsonb) || p_values into next_values
      from pg_catalog.jsonb_array_elements(saved.measurements) with ordinality as old(item,n)
      where not exists (select 1 from pg_catalog.jsonb_array_elements(p_values) as v(item) where v.item->>'id' = old.item->>'id');
    else
      next_values := p_values;
    end if;
    if saved.id is null then
      -- Handles both the historical text PK and the canonical UUID PK.
      replacement := pg_catalog.jsonb_populate_record(null::public.measurement_history,
        jsonb_build_object('id', pg_catalog.gen_random_uuid(), 'day', p_day, 'date', p_day, 'measurements', next_values));
      insert into public.measurement_history (id, user_id, day, date, measurements)
        values (replacement.id, owner_id, replacement.day, replacement.date, replacement.measurements)
        returning * into saved;
    else
      update public.measurement_history h set measurements = next_values
        where h.id = saved.id and h.user_id = owner_id
        returning * into saved;
      if not found then raise serialization_failure using message = 'measurement_history_changed'; end if;
    end if;
  end if;

  -- Source of truth is the confirmed history; only rebuild fields changed by this action.
  insert into public.user_measurements (user_id) values (owner_id) on conflict (user_id) do nothing;
  select m.measurements into new_current from public.user_measurements m where m.user_id=owner_id for update;
  if not found then raise insufficient_privilege using message = 'measurement_snapshot_unavailable'; end if;
  with touched as (
    select distinct on (item->>'id') item->>'id' as id, item
    from pg_catalog.jsonb_array_elements(affected) with ordinality as x(item,n)
    where nullif(item->>'id','') is not null order by item->>'id', n desc
  ), candidates as (
    select h.id, h.created_at, h.measurements,
      coalesce(h.day::text, case
        when h.date::text ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then h.date::text
        when h.date::text ~ '^[0-9]{2}\.[0-9]{2}\.[0-9]{4}$' then
          substr(h.date::text,7,4)||'-'||substr(h.date::text,4,2)||'-'||substr(h.date::text,1,2)
      end) as day_key
    from public.measurement_history h where h.user_id=owner_id
  ), latest as (
    select distinct on (v.item->>'id') v.item->>'id' as id, v.item
    from candidates c cross join lateral pg_catalog.jsonb_array_elements(c.measurements) as v(item)
    join touched t on t.id = v.item->>'id'
    where c.day_key <= p_as_of::text and case
      when btrim(replace(v.item->>'value', ',', '.')) ~ '^[0-9]{1,11}(\.[0-9]{1,12})?$'
        then btrim(replace(v.item->>'value', ',', '.'))::numeric > 0 else false end
    order by v.item->>'id', c.day_key desc, c.created_at desc, c.id desc
  )
  select
    coalesce((select jsonb_agg(x.item order by x.n)
      from pg_catalog.jsonb_array_elements(new_current) with ordinality as x(item,n)
      where not exists(select 1 from touched t where t.id=x.item->>'id')), '[]'::jsonb) ||
    coalesce((select jsonb_agg(coalesce(l.item, t.item || '{"value":""}'::jsonb) order by t.id)
      from touched t left join latest l using (id)), '[]'::jsonb)
    into new_current;

  update public.user_measurements m set measurements=new_current, updated_at=pg_catalog.clock_timestamp()
    where m.user_id=owner_id;
  if not found then raise insufficient_privilege using message = 'measurement_snapshot_unavailable'; end if;

  return jsonb_build_object(
    'user_id', owner_id, 'id', saved.id, 'day', p_day, 'deleted', p_mode='delete',
    'measurements', saved.measurements, 'current', new_current
  );
end;
$$;
revoke all on function public.mutate_measurement_day_v1(date,date,text,jsonb,text,jsonb) from public, anon;
grant execute on function public.mutate_measurement_day_v1(date,date,text,jsonb,text,jsonb) to authenticated;
notify pgrst, 'reload schema';
