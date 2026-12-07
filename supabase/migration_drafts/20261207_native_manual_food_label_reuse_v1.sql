-- Additive draft only: test against a disposable database before any rollout.
begin;
set local lock_timeout = '4s';

create table potok_native_manual_v1.label_reuse_receipts (
  user_id uuid not null,
  entry_id uuid not null,
  food_id uuid not null,
  day date not null,
  meal_type text not null,
  amount numeric(12,3) not null,
  time_zone text not null,
  primary key(user_id, entry_id),
  foreign key(user_id, entry_id) references potok_native_manual_v1.entries(user_id, id)
    on delete cascade deferrable initially deferred
);
alter table potok_native_manual_v1.label_reuse_receipts enable row level security;
revoke all on potok_native_manual_v1.label_reuse_receipts from public, anon, authenticated, service_role;

create function potok_native_manual_v1.list_labels_v1(p_after_id uuid, p_limit integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_allowed boolean;
begin
  if v_owner is null then raise exception 'native_manual_auth_required' using errcode = '42501'; end if;
  if pg_catalog.to_regprocedure('potok_native_manual_v1.web_pilot_access_v1()') is not null then
    execute 'select potok_native_manual_v1.web_pilot_access_v1()' into v_allowed;
    if v_allowed is distinct from true then
      raise exception 'native_diary_pilot_unavailable' using errcode = '42501';
    end if;
  end if;
  if p_limit is null or p_limit not between 1 and 100 then
    raise exception 'native_manual_invalid_page' using errcode = '22023';
  end if;
  return (
    with page as (
      select l.id, l.name, l.brand, l.basis, l.per_basis
      from potok_native_manual_v1.labels l
      where l.user_id = v_owner and (p_after_id is null or l.id > p_after_id)
      order by l.id limit (p_limit + 1)
    ), visible as (select * from page order by id limit p_limit)
    select pg_catalog.jsonb_build_object(
      'labels', coalesce((select pg_catalog.jsonb_agg(
        pg_catalog.to_jsonb(v) || pg_catalog.jsonb_build_object(
          'unit', case when v.basis = 'PER_100_ML' then 'ml' else 'portion' end)
        order by v.id) from visible v), '[]'::jsonb),
      'next_after_id', case when (select count(*) from page) > p_limit
        then (select id from visible order by id desc limit 1) else null end
    )
  );
end; $$;

create function potok_native_manual_v1.reuse_label_v1(
  p_food_id uuid, p_entry_id uuid, p_day date, p_meal_type text, p_amount text, p_time_zone text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
  v_allowed boolean;
  v_amount numeric(12,3);
  v_label potok_native_manual_v1.labels%rowtype;
  v_receipt potok_native_manual_v1.label_reuse_receipts%rowtype;
  v_inserted boolean;
begin
  if v_owner is null then raise exception 'native_manual_auth_required' using errcode = '42501'; end if;
  if pg_catalog.to_regprocedure('potok_native_manual_v1.web_pilot_access_v1()') is not null then
    execute 'select potok_native_manual_v1.web_pilot_access_v1()' into v_allowed;
    if v_allowed is distinct from true then
      raise exception 'native_diary_pilot_unavailable' using errcode = '42501';
    end if;
  end if;
  v_amount := potok_native_manual_v1.decimal_v1(pg_catalog.replace(pg_catalog.btrim(p_amount), ',', '.'));
  if p_food_id is null or p_entry_id is null or p_day is null or not pg_catalog.isfinite(p_day)
    or p_meal_type is null or p_meal_type not in ('breakfast', 'lunch', 'dinner', 'snack')
    or v_amount is null or v_amount <= 0 or p_time_zone is null then
    raise exception 'native_manual_invalid_entry' using errcode = '22023';
  end if;

  select l.* into v_label from potok_native_manual_v1.labels l
    where l.user_id = v_owner and l.id = p_food_id;
  if not found then raise exception 'native_manual_label_unavailable' using errcode = 'P0002'; end if;

  -- Reserving this operation ID serializes identical (or conflicting) requests.
  -- If the write below fails, this insert rolls back in the same transaction.
  insert into potok_native_manual_v1.label_reuse_receipts(user_id, entry_id, food_id, day, meal_type, amount, time_zone)
    values (v_owner, p_entry_id, p_food_id, p_day, p_meal_type, v_amount, p_time_zone)
    on conflict (user_id, entry_id) do nothing;
  v_inserted := found;
  if v_inserted then
    if exists(select 1 from potok_native_manual_v1.entries e where e.user_id = v_owner and e.id = p_entry_id) then
      raise exception 'native_manual_request_conflict' using errcode = '23505';
    end if;
    perform potok_native_manual_v1.save_entry_v1(v_label.id, p_entry_id, p_day, p_meal_type,
      v_label.name, v_label.basis, case when v_label.basis = 'PER_100_ML' then 'ml' else 'portion' end,
      v_amount::text, v_label.per_basis, v_label.brand, p_time_zone);
  else
    select r.* into strict v_receipt from potok_native_manual_v1.label_reuse_receipts r
      where r.user_id = v_owner and r.entry_id = p_entry_id;
    if (v_receipt.food_id, v_receipt.day, v_receipt.meal_type, v_receipt.amount, v_receipt.time_zone)
      is distinct from (p_food_id, p_day, p_meal_type, v_amount, p_time_zone) then
      raise exception 'native_manual_request_conflict' using errcode = '23505';
    end if;
  end if;
  -- Return only a receipt. Callers must refresh the diary; a retry must not
  -- replace or restore the current quantity after an edit or a soft delete.
  return pg_catalog.jsonb_build_object('entry_id', p_entry_id, 'replayed', not v_inserted);
end; $$;

create function public.list_native_manual_food_labels_v1(p_after_id uuid default null, p_limit integer default 50)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select potok_native_manual_v1.list_labels_v1(p_after_id, p_limit);
$$;
create function public.reuse_native_manual_food_label_v1(
  p_food_id uuid, p_entry_id uuid, p_day date, p_meal_type text, p_amount text, p_time_zone text
) returns jsonb language sql security invoker set search_path = '' as $$
  select potok_native_manual_v1.reuse_label_v1(p_food_id, p_entry_id, p_day, p_meal_type, p_amount, p_time_zone);
$$;

revoke all on function potok_native_manual_v1.list_labels_v1(uuid,integer),
  potok_native_manual_v1.reuse_label_v1(uuid,uuid,date,text,text,text),
  public.list_native_manual_food_labels_v1(uuid,integer),
  public.reuse_native_manual_food_label_v1(uuid,uuid,date,text,text,text)
  from public, anon, authenticated, service_role;
grant execute on function potok_native_manual_v1.list_labels_v1(uuid,integer),
  potok_native_manual_v1.reuse_label_v1(uuid,uuid,date,text,text,text),
  public.list_native_manual_food_labels_v1(uuid,integer),
  public.reuse_native_manual_food_label_v1(uuid,uuid,date,text,text,text) to authenticated;
commit;
