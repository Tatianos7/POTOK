-- Run only against a disposable PostgreSQL instance AFTER the draft SQL.
-- Bootstrap minimal Supabase roles and auth.uid() outside this script when
-- using bare PostgreSQL/PGlite; test principals and data are synthetic.
begin;
insert into auth.users(id) values ('10f8d2b5-360e-4e51-9032-3f5a0b7a855a'), ('20f8d2b5-360e-4e51-9032-3f5a0b7a855a');

set local role anon;
do $$
begin
  perform public.read_native_manual_food_diary_day_v1(date '2026-01-01');
  raise exception 'anonymous RPC unexpectedly allowed';
exception when insufficient_privilege then null;
end;
$$;
reset role;

set local request.jwt.claim.sub = '';
set local role authenticated;
do $$
begin
  perform public.read_native_manual_food_diary_day_v1(date '2026-01-01');
  raise exception 'RPC unexpectedly allowed without an authenticated owner';
exception when insufficient_privilege then null;
end;
$$;
set local request.jwt.claim.sub = '10f8d2b5-360e-4e51-9032-3f5a0b7a855a';
do $$
declare
  v_food_id uuid := '30f8d2b5-360e-4e51-9032-3f5a0b7a855a';
  v_entry_id uuid := '40f8d2b5-360e-4e51-9032-3f5a0b7a855a';
  v_serving_food uuid := '50f8d2b5-360e-4e51-9032-3f5a0b7a855a';
  v_serving_entry uuid := '60f8d2b5-360e-4e51-9032-3f5a0b7a855a';
  v_rollback_food uuid := '70f8d2b5-360e-4e51-9032-3f5a0b7a855a';
  v_label jsonb := '{"calories":"75.500","protein":"2","fat":"2.349","carbs":"9.401","fiber":null}';
  v_today date := (now() at time zone 'UTC')::date;
  v_first jsonb;
  v_half jsonb;
begin
  v_first := public.save_native_manual_food_diary_v1(
    v_food_id, v_entry_id, date '2026-01-01', 'lunch', ' Volume test ', 'PER_100_ML', 'ml', '200,0', v_label);
  if v_first ->> 'amount' is distinct from '200.000'
    or v_first ->> 'name' is distinct from 'Volume test'
    or v_first ->> 'unit' is distinct from 'ml'
    or v_first ->> 'status' is distinct from 'ESTIMATE'
    or v_first -> 'normalized_grams' is distinct from 'null'::jsonb
    or v_first -> 'totals' is distinct from '{"calories":"151.000","protein":"4.000","fat":"4.698","carbs":"18.802","fiber":null}'::jsonb
    or v_first ? 'user_id' then
    raise exception 'incorrect volume result: %', v_first;
  end if;
  if public.save_native_manual_food_diary_v1(v_food_id, v_entry_id, date '2026-01-01', 'lunch',
       'Volume test', 'PER_100_ML', 'ml', '200.000',
       '{"calories":"75.5","protein":"2.00","fat":"2.349","carbs":"9.401","fiber":null}') is distinct from v_first then
    raise exception 'exact retry did not return original receipt';
  end if;
  begin
    perform public.save_native_manual_food_diary_v1(v_rollback_food, v_entry_id, date '2026-01-01', 'lunch',
      'Volume test', 'PER_100_ML', 'ml', '201.0', v_label);
    raise exception 'changed payload unexpectedly replayed';
  exception when unique_violation then
    if sqlerrm <> 'native_manual_request_conflict' then raise; end if;
  end;
  begin
    perform public.save_native_manual_food_diary_v1(v_food_id, v_serving_entry, date '2026-01-01', 'lunch',
      'Different label name', 'PER_100_ML', 'ml', '200', v_label);
    raise exception 'existing immutable label unexpectedly changed';
  exception when unique_violation then
    if sqlerrm <> 'native_manual_label_conflict' then raise; end if;
  end;
  begin
    perform public.save_native_manual_food_diary_v1(v_food_id, v_serving_entry, date '2026-01-01', 'lunch',
      'Volume test', 'PER_100_ML', 'portion', '1', v_label);
    raise exception 'wrong unit unexpectedly saved';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_native_manual_food_diary_v1(v_food_id, v_serving_entry, date '2026-01-01', 'lunch',
      E' \t\n ', 'PER_100_ML', 'ml', '1', v_label);
    raise exception 'blank label name unexpectedly accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_native_manual_food_diary_v1(v_food_id, v_serving_entry, date '2026-01-01', 'lunch',
      'Volume test', 'PER_100_ML', 'ml', '0', v_label);
    raise exception 'zero amount unexpectedly saved';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_native_manual_food_diary_v1(v_food_id, v_serving_entry, date '2026-01-01', 'lunch',
      'Volume test', 'PER_100_ML', 'ml', '1e3', v_label);
    raise exception 'invalid decimal unexpectedly accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_native_manual_food_diary_v1(v_food_id, v_serving_entry, date '2026-01-01', 'lunch',
      'Volume test', 'PER_100_ML', 'ml', '1', v_label - 'protein');
    raise exception 'missing label field unexpectedly accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_native_manual_food_diary_v1(v_food_id, v_serving_entry, date '2026-01-01', 'lunch',
      'Volume test', 'PER_100_ML', 'ml', '1', v_label, null, 'Fake/Zone');
    raise exception 'unrecognized time zone unexpectedly accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_native_manual_food_diary_v1(v_food_id, v_serving_entry, v_today + 1, 'lunch',
      'Volume test', 'PER_100_ML', 'ml', '200', v_label);
    raise exception 'future record unexpectedly accepted as fact';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_native_manual_food_diary_v1(v_food_id, v_serving_entry, date '2026-01-01', 'lunch',
      'Volume test', 'PER_100_ML', 'ml', '999999999', v_label);
    raise exception 'out of range totals unexpectedly accepted';
  exception when invalid_parameter_value then null;
  end;

  v_half := public.save_native_manual_food_diary_v1(
    v_serving_food, v_serving_entry, date '2026-01-01', 'dinner', 'Portion test',
    'PER_PORTION', 'portion', '0.500', jsonb_set(v_label, '{fiber}', '"0"'), 'Test brand');
  if v_half -> 'totals' is distinct from '{"calories":"37.750","protein":"1.000","fat":"1.175","carbs":"4.701","fiber":"0.000"}'::jsonb
    or v_half -> 'normalized_grams' is distinct from 'null'::jsonb
    or v_half ->> 'brand' is distinct from 'Test brand' then
    raise exception 'incorrect serving result: %', v_half;
  end if;

  if public.read_native_manual_food_diary_day_v1(date '2026-01-01') is distinct from jsonb_build_array(v_first, v_half)
    or public.read_native_manual_food_diary_day_v1(date '2026-01-02') is distinct from '[]'::jsonb then
    raise exception 'day read did not return exactly the two captured entries';
  end if;

  begin
    perform 1 from potok_native_manual_v1.entries;
    raise exception 'direct table read unexpectedly allowed';
  exception when insufficient_privilege then null;
  end;
end;
$$;

set local request.jwt.claim.sub = '20f8d2b5-360e-4e51-9032-3f5a0b7a855a';
do $$
declare
  v_result jsonb;
begin
  if public.read_native_manual_food_diary_day_v1(date '2026-01-01') is distinct from '[]'::jsonb then
    raise exception 'foreign user read saw another owner entry';
  end if;
  v_result := public.save_native_manual_food_diary_v1(
    '30f8d2b5-360e-4e51-9032-3f5a0b7a855a',
    '40f8d2b5-360e-4e51-9032-3f5a0b7a855a',
    date '2026-01-01', 'lunch', 'Second user', 'PER_100_ML', 'ml', '100',
    '{"calories":"42","protein":"2","fat":"2","carbs":"9","fiber":null}');
  if public.read_native_manual_food_diary_day_v1(date '2026-01-01') is distinct from jsonb_build_array(v_result) then
    raise exception 'identical IDs across owners caused scope collision';
  end if;
end;
$$;
reset role;

do $$
begin
  if (select count(*) from potok_native_manual_v1.labels where user_id in ('10f8d2b5-360e-4e51-9032-3f5a0b7a855a', '20f8d2b5-360e-4e51-9032-3f5a0b7a855a')) <> 3 or
     (select count(*) from potok_native_manual_v1.entries where user_id in ('10f8d2b5-360e-4e51-9032-3f5a0b7a855a', '20f8d2b5-360e-4e51-9032-3f5a0b7a855a')) <> 3 or
     exists (select 1 from potok_native_manual_v1.labels where id = '70f8d2b5-360e-4e51-9032-3f5a0b7a855a') then
    raise exception 'replay broke atomicity or caused unintended extra writes';
  end if;
  if has_table_privilege('authenticated', 'potok_native_manual_v1.entries', 'INSERT,SELECT,UPDATE,DELETE') or
     has_table_privilege('authenticated', 'potok_native_manual_v1.labels', 'INSERT,SELECT,UPDATE,DELETE') then
    raise exception 'unexpected direct table privileges';
  end if;
end;
$$;

rollback;
