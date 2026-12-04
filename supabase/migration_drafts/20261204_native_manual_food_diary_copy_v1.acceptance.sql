-- Disposable PostgreSQL only. Apply both native diary and copy drafts first.
begin;
insert into auth.users(id) values ('10f8d2b5-360e-4e51-9032-3f5a0b7a855a'), ('20f8d2b5-360e-4e51-9032-3f5a0b7a855a');
-- Foreign owner on the same day/meal, and current owner on the wrong day or
-- meal, must not block a native-only source. Fixture needs only these columns.
insert into public.food_diary_entries (user_id, date, meal_type) values
  ('20f8d2b5-360e-4e51-9032-3f5a0b7a855a', (now() at time zone 'UTC')::date - 1, 'lunch'),
  ('10f8d2b5-360e-4e51-9032-3f5a0b7a855a', (now() at time zone 'UTC')::date - 1, 'snack'),
  ('10f8d2b5-360e-4e51-9032-3f5a0b7a855a', (now() at time zone 'UTC')::date, 'lunch');

set local role anon;
do $$
begin
  perform public.copy_native_manual_food_diary_v1(current_date, 'lunch', current_date, 'snack',
    array[gen_random_uuid()], array['1.000']);
  raise exception 'anonymous copy unexpectedly permitted';
exception when insufficient_privilege then null;
end;
$$;
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '20f8d2b5-360e-4e51-9032-3f5a0b7a855a';
select public.save_native_manual_food_diary_v1(
  '21f8d2b5-360e-4e51-9032-3f5a0b7a855a', 'f1f8d2b5-360e-4e51-9032-3f5a0b7a855a',
  (now() at time zone 'UTC')::date - 1, 'lunch', 'Private label', 'PER_PORTION', 'portion', '0.5',
  '{"calories":"75.500","protein":"2","fat":"2.349","carbs":"9.401","fiber":null}');
set local request.jwt.claim.sub = '10f8d2b5-360e-4e51-9032-3f5a0b7a855a';
do $$
declare
  v_today date := (now() at time zone 'UTC')::date;
  v_ids uuid[] := array['40f8d2b5-360e-4e51-9032-3f5a0b7a855a', '60f8d2b5-360e-4e51-9032-3f5a0b7a855a']::uuid[];
  v_amounts text[] := array['200.000','0.500'];
  v_foreign uuid := 'f1f8d2b5-360e-4e51-9032-3f5a0b7a855a';
  v_label jsonb := '{"calories":"75.500","protein":"2","fat":"2.349","carbs":"9.401","fiber":null}';
  v_source_before jsonb;
  v_first_read jsonb;
  v_existing jsonb;
  v_copy jsonb;
  v_count int;
begin
  perform public.save_native_manual_food_diary_v1('30f8d2b5-360e-4e51-9032-3f5a0b7a855a', v_ids[1],
      v_today - 1, 'lunch', 'Volume', 'PER_100_ML', 'ml', '200', v_label);
  perform public.save_native_manual_food_diary_v1('50f8d2b5-360e-4e51-9032-3f5a0b7a855a', v_ids[2],
      v_today - 1, 'lunch', 'Serving', 'PER_PORTION', 'portion', '0.5', v_label, 'Existing brand');
  v_existing := public.save_native_manual_food_diary_v1(
    '70f8d2b5-360e-4e51-9032-3f5a0b7a855a', '80f8d2b5-360e-4e51-9032-3f5a0b7a855a',
    v_today, 'dinner', 'Other entry', 'PER_PORTION', 'portion', '2', v_label);
  v_source_before := public.read_native_manual_food_diary_day_v1(v_today - 1);
  begin
    perform public.copy_native_manual_food_diary_v1(v_today - 1, 'lunch', v_today, 'dinner',
      array[v_ids[1], v_foreign], array['200.000', '0.500']);
    raise exception 'foreign or missing source unexpectedly copied';
  exception when no_data_found then null;
  end;
  if public.read_native_manual_food_diary_day_v1(v_today) is distinct from jsonb_build_array(v_existing) then
    raise exception 'failed batch created a partial copy';
  end if;
  begin
    perform public.copy_native_manual_food_diary_v1(v_today - 1, 'lunch', v_today - 1, 'lunch', v_ids, v_amounts);
    raise exception 'same destination unexpectedly copied';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.copy_native_manual_food_diary_v1(v_today - 1, 'lunch', v_today + 1, 'dinner', v_ids, v_amounts);
    raise exception 'future target unexpectedly copied';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.copy_native_manual_food_diary_v1(v_today - 1, 'lunch', v_today, 'breakfast',
      v_ids, array['200.000', '0.490']);
    raise exception 'stale source amount unexpectedly copied';
  exception when no_data_found then null;
  end;
  if public.read_native_manual_food_diary_day_v1(v_today) is distinct from jsonb_build_array(v_existing) then
    raise exception 'invalid request created a partial copy';
  end if;

  v_count := public.copy_native_manual_food_diary_v1(v_today - 1, 'lunch', v_today, 'dinner', v_ids, v_amounts);
  v_first_read := public.read_native_manual_food_diary_day_v1(v_today);
  if v_count <> 2 or jsonb_array_length(v_first_read) <> 3 or not (v_first_read @> jsonb_build_array(v_existing)) then
    raise exception 'copy count, preserved destination or reopened day incorrect';
  end if;
  for v_copy in select value from jsonb_array_elements(v_first_read) where value ->> 'name' <> 'Other entry' loop
    if not exists (
      select 1 from jsonb_array_elements(v_source_before) src
      where (src - array['day','meal_type','id','created_at']) =
        (v_copy - array['day','meal_type','id','created_at'])
    ) or not (v_copy ->> 'meal_type' = 'dinner' and v_copy ->> 'day' = v_today::text) then
      raise exception 'copy lost native quantity, nutrition, identity or destination: %', v_copy;
    end if;
  end loop;
  if public.read_native_manual_food_diary_day_v1(v_today - 1) is distinct from v_source_before then
    raise exception 'copy mutated the source';
  end if;
  if public.copy_native_manual_food_diary_v1(v_today - 1, 'lunch', v_today, 'dinner',
       array[v_ids[2], v_ids[1]], array['0.500','200.000']) <> 2 or
     public.read_native_manual_food_diary_day_v1(v_today) is distinct from v_first_read then
    raise exception 'retry inserted duplicates';
  end if;
  select value into v_copy from jsonb_array_elements(v_first_read) where value ->> 'name' = 'Volume';
  perform public.mutate_native_manual_food_diary_v1(v_today, (v_copy->>'id')::uuid, '200.000', '199.000');
  v_first_read := public.read_native_manual_food_diary_day_v1(v_today);
  begin
    perform public.copy_native_manual_food_diary_v1(v_today - 1, 'lunch', v_today, 'dinner', v_ids, v_amounts);
    raise exception 'changed destination unexpectedly overwritten';
  exception when unique_violation then null;
  end;
  if public.read_native_manual_food_diary_day_v1(v_today) is distinct from v_first_read then
    raise exception 'copy conflict changed the destination';
  end if;
  perform public.mutate_native_manual_food_diary_v1(v_today, (v_copy->>'id')::uuid, '199.000', null);
  v_first_read := public.read_native_manual_food_diary_day_v1(v_today);
  begin
    perform public.copy_native_manual_food_diary_v1(v_today - 1, 'lunch', v_today, 'dinner', v_ids, v_amounts);
    raise exception 'retry unexpectedly resurrected a deleted copy';
  exception when unique_violation then null;
  end;
  if public.read_native_manual_food_diary_day_v1(v_today) is distinct from v_first_read
    or jsonb_array_length(v_first_read) <> 2 then
    raise exception 'the deleted destination did not stay deleted';
  end if;
  perform public.mutate_native_manual_food_diary_v1(v_today - 1, v_ids[2], '0.500', null);
  begin
    perform public.copy_native_manual_food_diary_v1(v_today - 1, 'lunch', v_today, 'breakfast', v_ids, v_amounts);
    raise exception 'deleted source unexpectedly copied';
  exception when no_data_found then null;
  end;
  if public.read_native_manual_food_diary_day_v1(v_today) is distinct from v_first_read then
    raise exception 'deleted source caused a partial copy';
  end if;
  begin
    perform 1 from potok_native_manual_v1.copy_receipts;
    raise exception 'copy receipt table unexpectedly readable';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;
insert into public.food_diary_entries (user_id, date, meal_type) values
  ('10f8d2b5-360e-4e51-9032-3f5a0b7a855a', (now() at time zone 'UTC')::date - 1, 'lunch');
set local role authenticated;
do $$
declare
  v_today date := (now() at time zone 'UTC')::date;
  v_before jsonb := public.read_native_manual_food_diary_day_v1(v_today);
begin
  begin
    perform public.copy_native_manual_food_diary_v1(v_today - 1, 'lunch', v_today, 'breakfast',
      array['40f8d2b5-360e-4e51-9032-3f5a0b7a855a']::uuid[], array['200.000']);
    raise exception 'mixed source silently copied only native rows';
  exception when sqlstate 'PM001' then null;
  end;
  if public.read_native_manual_food_diary_day_v1(v_today) is distinct from v_before then
    raise exception 'mixed source rejection changed the destination';
  end if;
end;
$$;
reset role;
set constraints all immediate;
do $$
begin
  if (select count(*) from public.food_diary_entries) <> 4 then
    raise exception 'native copy changed the legacy ledger';
  end if;
  if (select count(*) from potok_native_manual_v1.copy_receipts) <> 2 then
    raise exception 'incorrect receipt count after retry and conflict';
  end if;
end;
$$;
rollback;
