-- Disposable PostgreSQL only. Apply base native diary, native-copy and mixed
-- copy drafts in order. Never run this data-writing file against a hosted DB.
begin;
insert into auth.users(id) values ('10f8d2b5-360e-4e51-9032-3f5a0b7a855a'), ('20f8d2b5-360e-4e51-9032-3f5a0b7a855a');
insert into public.foods (id, canonical_food_id, source, created_by_user_id) values
  ('31000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'core', null),
  ('31000000-0000-0000-0000-000000000002', '31000000-0000-0000-0000-000000000002', 'brand', null),
  ('31000000-0000-0000-0000-000000000003', '31000000-0000-0000-0000-000000000003', 'user', '20f8d2b5-360e-4e51-9032-3f5a0b7a855a'),
  ('31000000-0000-0000-0000-000000000004', '31000000-0000-0000-0000-000000000001', 'core', null),
  ('31000000-0000-0000-0000-000000000005', '31000000-0000-0000-0000-000000000005', 'user', '10f8d2b5-360e-4e51-9032-3f5a0b7a855a');
insert into public.food_diary_entries (
  id, user_id, date, meal_type, canonical_food_id, product_name, calories, protein, fat, carbs, fiber, weight,
  base_unit, display_unit, display_amount, idempotency_key, nutrition_event_id, nutrition_component_id
)
select x.id::uuid, x.owner_id::uuid, (now() at time zone 'UTC')::date - x.age, x.meal_type, x.food_id::uuid,
  x.label, x.kcal, 1.15, 2.26, 3.37, x.fiber, x.grams, 'г', 'кг', x.grams / 1000, x.copy_key,
  x.event_id::uuid, x.component_id
from (values
  ('41000000-0000-0000-0000-000000000001', '10f8d2b5-360e-4e51-9032-3f5a0b7a855a', 1, 'lunch', '31000000-0000-0000-0000-000000000001', 'Gram source', 79.29, null::numeric, 124.55, null::text, null::text, null::text),
  ('41000000-0000-0000-0000-000000000002', '10f8d2b5-360e-4e51-9032-3f5a0b7a855a', 1, 'lunch', null, 'Recipe', 60, 0, 100, null, null, null),
  ('41000000-0000-0000-0000-000000000003', '10f8d2b5-360e-4e51-9032-3f5a0b7a855a', 1, 'lunch', '31000000-0000-0000-0000-000000000003', 'Foreign canonical', 60, 0, 100, null, null, null),
  ('41000000-0000-0000-0000-000000000004', '10f8d2b5-360e-4e51-9032-3f5a0b7a855a', 1, 'lunch', '31000000-0000-0000-0000-000000000004', 'Alias', 60, 0, 100, null, null, null),
  ('41000000-0000-0000-0000-000000000005', '10f8d2b5-360e-4e51-9032-3f5a0b7a855a', 1, 'lunch', '31000000-0000-0000-0000-000000000005', 'Premium projection', 60, 0, 100, null, '51000000-0000-0000-0000-000000000005', 'fixture-component'),
  ('41000000-0000-0000-0000-000000000006', '20f8d2b5-360e-4e51-9032-3f5a0b7a855a', 1, 'lunch', '31000000-0000-0000-0000-000000000001', 'Foreign source', 60, 0, 100, null, null, null),
  ('41000000-0000-0000-0000-000000000007', '10f8d2b5-360e-4e51-9032-3f5a0b7a855a', 0, 'dinner', '31000000-0000-0000-0000-000000000002', 'Unrelated target', 12, 0, 45, null, null, null),
  ('41000000-0000-0000-0000-000000000008', '10f8d2b5-360e-4e51-9032-3f5a0b7a855a', 0, 'snack', '31000000-0000-0000-0000-000000000001', 'Edited target', 12, 0, 13, null, null, null),
  ('41000000-0000-0000-0000-000000000009', '10f8d2b5-360e-4e51-9032-3f5a0b7a855a', 0, 'breakfast', '31000000-0000-0000-0000-000000000001', 'Gram source', 79.29, null, 124.55,
    ((now() at time zone 'UTC')::date::text || ':breakfast:31000000-0000-0000-0000-000000000001'), null, null)
) x(id, owner_id, age, meal_type, food_id, label, kcal, fiber, grams, copy_key, event_id, component_id);

set local role anon;
do $$
begin
  perform public.copy_mixed_food_diary_v1(current_date - 1, 'lunch', current_date, 'dinner',
    array[]::uuid[], array[]::text[], array[]::uuid[], array[]::text[]);
  raise exception 'anonymous mixed RPC unexpectedly allowed';
exception when insufficient_privilege then null;
end;
$$;
reset role;

set local role authenticated;
set local request.jwt.claim.sub = '10f8d2b5-360e-4e51-9032-3f5a0b7a855a';
do $$
declare
  v_today date := (now() at time zone 'UTC')::date;
  v_gram uuid := '41000000-0000-0000-0000-000000000001';
  v_ml uuid := '61000000-0000-0000-0000-000000000001';
  v_portion uuid := '61000000-0000-0000-0000-000000000002';
  v_label jsonb := '{"calories":"75.500","protein":"2","fat":"2.349","carbs":"9.401","fiber":null}';
  v_foreign uuid := '41000000-0000-0000-0000-000000000006';
  v_bad uuid;
begin
  perform public.save_native_manual_food_diary_v1(
    '71000000-0000-0000-0000-000000000001', v_ml, v_today-1, 'lunch', 'Juice', 'PER_100_ML', 'ml', '200', v_label);
  perform public.save_native_manual_food_diary_v1(
    '71000000-0000-0000-0000-000000000002', v_portion, v_today-1, 'lunch', 'Serving', 'PER_PORTION', 'portion', '0.5', v_label);

  begin
    perform public.copy_native_manual_food_diary_v1(v_today-1, 'lunch', v_today, 'dinner',
      array[v_ml], array['200.000']);
    raise exception 'old native-only endpoint bypassed mixed restriction';
  exception when sqlstate 'PM001' then null;
  end;
  begin
    perform potok_native_manual_v1.copy_native_rows_internal_v1(v_today-1, 'lunch', v_today, 'dinner',
      array[v_ml], array['200.000'], 'UTC', false);
    raise exception 'private internal copy unexpectedly callable';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.copy_mixed_food_diary_v1(v_today-1, 'lunch', v_today, 'dinner',
      array[v_gram], array['124.55'], array[v_ml,v_portion], array['200.000','0.490']);
    raise exception 'stale native amount unexpectedly successful';
  exception when no_data_found then null;
  end;
  if public.read_native_manual_food_diary_day_v1(v_today) is distinct from '[]'::jsonb then
    raise exception 'stale last item caused partial native write';
  end if;

  begin
    perform public.copy_mixed_food_diary_v1(v_today-1, 'lunch', v_today, 'snack',
      array[v_gram], array['124.55'], array[v_ml], array['200.000']);
    raise exception 'edited nonstandard-key destination was overwritten or duplicated';
  exception when unique_violation then null;
  end;
  begin
    perform public.copy_mixed_food_diary_v1(v_today-1, 'lunch', v_today, 'dinner',
      array[v_foreign], array['100'], array[v_ml], array['200.000']);
    raise exception 'foreign gram entry unexpectedly copied';
  exception when no_data_found then null;
  end;
  begin
    perform public.copy_mixed_food_diary_v1(v_today-1, 'lunch', v_today, 'dinner',
      array[v_gram], array['124.54'], array[v_ml], array['200.000']);
    raise exception 'stale gram amount unexpectedly successful';
  exception when no_data_found then null;
  end;
  foreach v_bad in array array['41000000-0000-0000-0000-000000000002','41000000-0000-0000-0000-000000000003',
    '41000000-0000-0000-0000-000000000004','41000000-0000-0000-0000-000000000005']::uuid[] loop
    begin
      perform public.copy_mixed_food_diary_v1(v_today-1, 'lunch', v_today, 'dinner',
        array[v_bad], array['100'], array[v_ml], array['200.000']);
      raise exception 'unsupported recipe, foreign/alias food or Premium row copied';
    exception when sqlstate 'PM002' then null;
    end;
  end loop;
  begin
    perform public.copy_mixed_food_diary_v1(v_today-1, 'lunch', v_today-1, 'lunch',
      array[v_gram], array['124.55'], array[v_ml], array['200.000']);
    raise exception 'same destination copied';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.copy_mixed_food_diary_v1(v_today-1, 'lunch', v_today+1, 'dinner',
      array[v_gram], array['124.55'], array[v_ml], array['200.000']);
    raise exception 'future fact copied';
  exception when invalid_parameter_value then null;
  end;
  if public.read_native_manual_food_diary_day_v1(v_today) is distinct from '[]'::jsonb then
    raise exception 'failed batch created a native destination row';
  end if;
end;
$$;
reset role;

do $$
begin
  if (select count(*) from public.food_diary_entries) <> 9 or
     (select count(*) from potok_native_manual_v1.copy_receipts) <> 0 then
    raise exception 'failed mixed batch partially committed gram rows or native receipts';
  end if;
end;
$$;

set local role authenticated;
do $$
declare
  v_today date := (now() at time zone 'UTC')::date;
  v_gram uuid := '41000000-0000-0000-0000-000000000001';
  v_ml uuid := '61000000-0000-0000-0000-000000000001';
  v_portion uuid := '61000000-0000-0000-0000-000000000002';
  v_before jsonb := public.read_native_manual_food_diary_day_v1(v_today-1);
  v_after jsonb;
  v_row jsonb;
begin
  if public.copy_mixed_food_diary_v1(v_today-1, 'lunch', v_today, 'dinner',
       array[v_gram], array['124.55'], array[v_ml,v_portion], array['200.000','0.500']) <> 3 then
    raise exception 'mixed copy did not confirm three rows';
  end if;
  v_after := public.read_native_manual_food_diary_day_v1(v_today);
  if jsonb_array_length(v_after) <> 2 then
    raise exception 'mixed copy did not persist both native units';
  end if;
  for v_row in select value from jsonb_array_elements(v_after) loop
    if not exists (
      select 1 from jsonb_array_elements(v_before) src where
        (src - array['day','meal_type','id','created_at']) =
        (v_row - array['day','meal_type','id','created_at'])
    ) or v_row ->> 'meal_type' <> 'dinner' then
      raise exception 'native copy did not preserve source snapshots and destination';
    end if;
  end loop;
  if public.copy_mixed_food_diary_v1(v_today-1, 'lunch', v_today, 'dinner',
      array[v_gram], array['124.550'], array[v_portion,v_ml], array['0.500','200.000']) <> 3 or
      public.read_native_manual_food_diary_day_v1(v_today) is distinct from v_after or
      public.read_native_manual_food_diary_day_v1(v_today-1) is distinct from v_before then
    raise exception 'retry duplicated or altered rows';
  end if;
  -- Legacy gram receipt is recognized; deselect native rows, then copy only
  -- a selected native row from the same mixed source into that meal.
  if public.copy_mixed_food_diary_v1(v_today-1, 'lunch', v_today, 'breakfast',
      array[v_gram], array['124.55'], array[]::uuid[], array[]::text[]) <> 1 or
     public.copy_mixed_food_diary_v1(v_today-1, 'lunch', v_today, 'breakfast',
      array[]::uuid[], array[]::text[], array[v_ml], array['200.000']) <> 1 then
    raise exception 'selected one-ledger subset failed';
  end if;
end;
$$;
reset role;
set constraints all immediate;

do $$
declare
  v_today date := (now() at time zone 'UTC')::date;
  v_copy public.food_diary_entries%rowtype;
begin
  select e.* into strict v_copy from public.food_diary_entries e
    where e.date = v_today and e.meal_type = 'dinner' and e.canonical_food_id = '31000000-0000-0000-0000-000000000001';
  if v_copy.weight <> 124.55 or v_copy.display_amount <> 0.12455 or v_copy.display_unit <> 'кг' or
     v_copy.calories <> 79.29 or v_copy.protein <> 1.15 or v_copy.fat <> 2.26 or v_copy.carbs <> 3.37 or
     v_copy.fiber is not null or v_copy.nutrition_event_id is not null or v_copy.nutrition_component_id is not null or
     v_copy.idempotency_key <> (v_today::text || ':dinner:31000000-0000-0000-0000-000000000001') then
    raise exception 'gram copy failed to preserve snapshot and canonical receipt';
  end if;
  if (select count(*) from public.food_diary_entries) <> 10 or
     (select count(*) from potok_native_manual_v1.copy_receipts) <> 3 or
     (select weight from public.food_diary_entries where id='41000000-0000-0000-0000-000000000008') <> 13 or
     (select calories from public.food_diary_entries where id='41000000-0000-0000-0000-000000000007') <> 12 then
    raise exception 'unexpected duplicate or unrelated destination modified';
  end if;
end;
$$;
rollback;

-- A prior native-only copy can exist before a gram record is added to that
-- source meal. The subsequently mixed copy must reuse the old native receipt.
begin;
insert into auth.users(id) values ('10f8d2b5-360e-4e51-9032-3f5a0b7a855a');
insert into public.foods (id, canonical_food_id, source)
values ('31000000-0000-0000-0000-000000000001', '31000000-0000-0000-0000-000000000001', 'core');

set local role authenticated;
set local request.jwt.claim.sub = '10f8d2b5-360e-4e51-9032-3f5a0b7a855a';
select public.save_native_manual_food_diary_v1(
  '71000000-0000-0000-0000-000000000001', '61000000-0000-0000-0000-000000000001',
  (now() at time zone 'UTC')::date-1, 'lunch', 'Juice', 'PER_100_ML', 'ml', '200',
  '{"calories":"75.500","protein":"2","fat":"2.349","carbs":"9.401","fiber":null}');
select public.copy_native_manual_food_diary_v1(
  (now() at time zone 'UTC')::date-1, 'lunch', (now() at time zone 'UTC')::date, 'dinner',
  array['61000000-0000-0000-0000-000000000001']::uuid[], array['200.000']);
reset role;

insert into public.food_diary_entries (
  id, user_id, date, meal_type, canonical_food_id, product_name, calories, protein, fat, carbs, fiber, weight
) values (
  '41000000-0000-0000-0000-000000000001', '10f8d2b5-360e-4e51-9032-3f5a0b7a855a',
  (now() at time zone 'UTC')::date-1, 'lunch',
  '31000000-0000-0000-0000-000000000001', 'Gram source', 79.29, 1.15, 2.26, 3.37, null, 124.55
);

set local role authenticated;
do $$
declare
  v_today date := (now() at time zone 'UTC')::date;
  v_before jsonb := public.read_native_manual_food_diary_day_v1(v_today);
begin
  if jsonb_array_length(v_before) <> 1 or
     public.copy_mixed_food_diary_v1(v_today-1, 'lunch', v_today, 'dinner',
       array['41000000-0000-0000-0000-000000000001']::uuid[], array['124.55'],
       array['61000000-0000-0000-0000-000000000001']::uuid[], array['200.000']) <> 2 or
     public.read_native_manual_food_diary_day_v1(v_today) is distinct from v_before then
    raise exception 'old native copy was not replayed exactly';
  end if;
end;
$$;
reset role;
set constraints all immediate;

do $$
begin
  if (select count(*) from public.food_diary_entries) <> 2 or
     (select count(*) from potok_native_manual_v1.copy_receipts) <> 1 then
    raise exception 'mixed copy did not preserve the old native receipt';
  end if;
end;
$$;
rollback;
