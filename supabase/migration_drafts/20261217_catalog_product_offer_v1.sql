-- Draft for staging. Only explicit, previewed offers. No automatic catalog writes.
begin;
create schema if not exists potok_private_catalog_intake;
revoke all on schema potok_private_catalog_intake from public, anon, authenticated;
grant usage on schema potok_private_catalog_intake to authenticated;

create table if not exists potok_private_catalog_intake.product_offers_v1 (
  fingerprint text primary key,
  product jsonb not null,
  created_at timestamptz not null default now(),
  review_status text not null default 'pending' check (review_status in ('pending','accepted','rejected'))
);
alter table potok_private_catalog_intake.product_offers_v1 enable row level security;
revoke all on table potok_private_catalog_intake.product_offers_v1 from public, anon, authenticated;

create or replace function potok_private_catalog_intake.submit_offer_v1(p_product jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  nutrient text;
  accepted jsonb;
  keys constant text[] := array['name','brand','barcode','basis','calories','protein','fat','carbs'];
begin
  if auth.uid() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_product is null or jsonb_typeof(p_product) <> 'object' or pg_column_size(p_product) > 4096 then
    raise exception 'invalid product offer' using errcode = '22023';
  end if;
  if not (p_product ?& keys) or (p_product - keys) <> '{}'::jsonb
    or jsonb_typeof(p_product->'name') <> 'string'
    or char_length(btrim(p_product->>'name')) not between 1 and 200
    or jsonb_typeof(p_product->'brand') not in ('string','null')
    or char_length(btrim(p_product->>'brand')) > 120
    or jsonb_typeof(p_product->'barcode') not in ('string','null')
    or (p_product->>'barcode') !~ '^[0-9]{8,14}$'
    or jsonb_typeof(p_product->'basis') <> 'string'
    or (p_product->>'basis') not in ('grams','PER_100_ML','PER_PORTION')
  then
    raise exception 'invalid product offer' using errcode = '22023';
  end if;
  foreach nutrient in array array['calories','protein','fat','carbs'] loop
    if jsonb_typeof(p_product->nutrient) <> 'number'
       or coalesce((p_product->>nutrient)::numeric not between 0 and 999999.99, true) then
      raise exception 'invalid product offer' using errcode = '22023';
    end if;
  end loop;

  accepted := p_product || jsonb_build_object(
    'name', btrim(p_product->>'name'),
    'brand', nullif(btrim(p_product->>'brand'),'')
  );
  insert into potok_private_catalog_intake.product_offers_v1 (fingerprint, product)
  values (md5(accepted::text), accepted)
  on conflict (fingerprint) do nothing;
end;
$$;
revoke all on function potok_private_catalog_intake.submit_offer_v1(jsonb) from public, anon, authenticated;
grant execute on function potok_private_catalog_intake.submit_offer_v1(jsonb) to authenticated;

create or replace function public.submit_catalog_product_offer_v1(p_product jsonb)
returns void
language sql
security invoker
set search_path = ''
as $$
  select potok_private_catalog_intake.submit_offer_v1(p_product);
$$;
revoke all on function public.submit_catalog_product_offer_v1(jsonb) from public, anon, authenticated;
grant execute on function public.submit_catalog_product_offer_v1(jsonb) to authenticated;
commit;
