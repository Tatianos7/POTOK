-- Additive draft: requires Staging authorization, never applies automatically.
begin;

create function potok_native_manual_v1.progress_days_v1(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner uuid := auth.uid();
begin
  if v_owner is null then raise exception 'native_manual_auth_required' using errcode = '42501'; end if;
  if p_from is null or p_to is null or not pg_catalog.isfinite(p_from) or not pg_catalog.isfinite(p_to)
     or p_to < p_from or p_to - p_from > 365 then
    raise exception 'native_manual_invalid_progress_range' using errcode = '22023';
  end if;
  return coalesce((
    select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'date', d.day, 'entry_count', d.entries, 'calories', d.calories::text,
      'protein', d.protein::text, 'fat', d.fat::text, 'carbs', d.carbs::text
    ) order by d.day)
    from (
      select e.day, count(*) as entries,
        sum((e.totals->>'calories')::numeric) as calories,
        sum((e.totals->>'protein')::numeric) as protein,
        sum((e.totals->>'fat')::numeric) as fat,
        sum((e.totals->>'carbs')::numeric) as carbs
      from potok_native_manual_v1.entries e
      where e.user_id = v_owner and e.day between p_from and p_to and e.deleted_at is null
      group by e.day
    ) d
  ), '[]'::jsonb);
end;
$$;
revoke all on function potok_native_manual_v1.progress_days_v1(date,date) from public, anon, authenticated, service_role;
grant execute on function potok_native_manual_v1.progress_days_v1(date,date) to authenticated;

create function public.read_native_manual_diary_progress_v1(p_from date, p_to date)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select potok_native_manual_v1.progress_days_v1(p_from,p_to);
$$;
revoke all on function public.read_native_manual_diary_progress_v1(date,date) from public, anon, authenticated, service_role;
grant execute on function public.read_native_manual_diary_progress_v1(date,date) to authenticated;

commit;
