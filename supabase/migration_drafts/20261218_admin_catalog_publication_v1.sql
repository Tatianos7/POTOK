-- Additive queue provenance. No prior confirmation is promoted by this migration.
-- Requires explicit admin workspace v1 migration before applying.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';

-- The previous global index prevented the very same product from being both
-- an owner's private food and a public catalog card. Preserve public and
-- per-owner duplicate prevention; require both replacement indexes before
-- releasing the old uniqueness rule. No rows are edited or deleted.
create unique index foods_public_name_brand_unique_v2
  on public.foods (normalized_name, coalesce(normalized_brand, ''))
  where source in ('core','brand');
create unique index foods_owner_name_brand_unique_v2
  on public.foods (created_by_user_id, normalized_name, coalesce(normalized_brand, ''))
  where source = 'user' and created_by_user_id is not null;
drop index public.foods_normalized_unique;

alter table potok_private_catalog_intake.product_offers_v1
  add column published_food_id uuid references public.foods(id) on delete set null;
create unique index product_offers_published_food_v1_idx
  on potok_private_catalog_intake.product_offers_v1 (published_food_id)
  where published_food_id is not null;

create or replace function potok_private_admin.offer_issue_v1(p jsonb, conflict jsonb)
returns text language sql stable security invoker set search_path = '' as $$
  select case
    when conflict is not null then conflict->>'source'
    when p->>'basis' <> 'grams' then 'check_basis'
    when public.normalize_food_text(p->>'name')='' or
      (p->>'calories')::numeric + (p->>'protein')::numeric + (p->>'fat')::numeric + (p->>'carbs')::numeric <= 0 or (p->>'calories')::numeric > 1000
      or (p->>'protein')::numeric+(p->>'fat')::numeric+(p->>'carbs')::numeric > 101 then 'check_nutrition'
    when p->>'barcode' is not null and (
      length(p->>'barcode') not in (8,12,13,14) or (
        select sum(substr(p->>'barcode',g.i,1)::integer * (case when (length(p->>'barcode')-g.i)%2=0 then 1 else 3 end))%10 <> 0
        from generate_series(1,length(p->>'barcode')) as g(i)
      )
    ) then 'check_barcode'
    else null end;
$$;
revoke all on function potok_private_admin.offer_issue_v1(jsonb,jsonb) from public, anon, authenticated;

create or replace function potok_private_admin.offers_v1(p_status text,p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform potok_private_admin.require_admin_v1();
  if p_status is null or p_status not in ('pending','accepted','rejected') or p_page is null or p_page not between 0 and 10000
  then raise exception 'invalid offers filter' using errcode='22023'; end if;
  with slice as (
    select fingerprint,product,created_at,published_food_id from potok_private_catalog_intake.product_offers_v1
    where review_status=p_status order by created_at desc,fingerprint limit 26 offset 25*p_page
  ), with_conflict as materialized (
    select *,case when p_status='pending' then potok_private_admin.offer_conflict_v1(fingerprint,product) end as conflict
    from slice order by created_at desc,fingerprint limit 25
  ), rendered as (
    select fingerprint,created_at,
      jsonb_build_object('key',fingerprint,'product',product,'date',(created_at at time zone 'Europe/Moscow')::date,
        'issue',case when p_status='pending' then potok_private_admin.offer_issue_v1(product,conflict) end,
        'conflict',conflict,'published',published_food_id is not null) as item
    from with_conflict
  )
  select jsonb_build_object('items',coalesce((select jsonb_agg(item order by created_at desc,fingerprint) from rendered),'[]'::jsonb),
    'hasMore',(select count(*)>25 from slice))
  into result;
  return result;
end;
$$;

-- A versioned action prevents a stale page from silently treating review-only
-- v1 as a publication. The older function remains review-only.
create function potok_private_admin.publish_offers_v1(p_keys text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  candidate record;
  existing_conflict jsonb;
  catalog_id uuid;
  candidate_food_id uuid;
  claimed_count integer;
  changed_count integer := 0;
begin
  perform potok_private_admin.require_admin_v1();
  if p_keys is null or cardinality(p_keys) not between 1 and 25
     or exists(select 1 from unnest(p_keys) as k(key) where key is null or key !~ '^[a-f0-9]{32}$')
  then raise exception 'invalid publication batch' using errcode='22023'; end if;

  perform set_config('lock_timeout','2s',true);
  lock table potok_private_catalog_intake.product_offers_v1 in share row exclusive mode;
  lock table public.foods in share row exclusive mode;
  select count(distinct k) into claimed_count from unnest(p_keys) as s(k);

  for candidate in
    select fingerprint, product from potok_private_catalog_intake.product_offers_v1
    where fingerprint=any(p_keys) and review_status='pending'
    order by fingerprint
  loop
    existing_conflict := potok_private_admin.offer_conflict_v1(candidate.fingerprint,candidate.product);
    continue when potok_private_admin.offer_issue_v1(candidate.product,existing_conflict) is not null;
    catalog_id := null;
    candidate_food_id := gen_random_uuid();
    insert into public.foods (
      id, canonical_food_id, name, brand, barcode, unit, calories, protein, fat, carbs,
      normalized_name, normalized_brand, source, verified, created_by_user_id,
      source_version
    ) values (
      candidate_food_id, candidate_food_id, candidate.product->>'name',
      candidate.product->>'brand', candidate.product->>'barcode',
      'g', (candidate.product->>'calories')::numeric, (candidate.product->>'protein')::numeric,
      (candidate.product->>'fat')::numeric, (candidate.product->>'carbs')::numeric,
      public.normalize_food_text(candidate.product->>'name'),
      public.normalize_food_text(candidate.product->>'brand'),
      'brand', true, null, 'admin-reviewed-voluntary-offer-v1'
    ) on conflict do nothing returning id into catalog_id;
    continue when catalog_id is null;
    update potok_private_catalog_intake.product_offers_v1
      set review_status='accepted',reviewed_at=statement_timestamp(),reviewed_by=auth.uid(),
          published_food_id=catalog_id
      where fingerprint=candidate.fingerprint;
    changed_count := changed_count + 1;
  end loop;
  return jsonb_build_object('changed',changed_count,'skipped',claimed_count-changed_count);
end;
$$;
revoke all on function potok_private_admin.publish_offers_v1(text[]) from public,anon,authenticated;
grant execute on function potok_private_admin.publish_offers_v1(text[]) to authenticated;

create function public.admin_workspace_publish_offers_v1(p_keys text[])
returns jsonb language sql security invoker set search_path='' as $$
select potok_private_admin.publish_offers_v1(p_keys);
$$;
revoke all on function public.admin_workspace_publish_offers_v1(text[]) from public,anon,authenticated;
grant execute on function public.admin_workspace_publish_offers_v1(text[]) to authenticated;
commit;
