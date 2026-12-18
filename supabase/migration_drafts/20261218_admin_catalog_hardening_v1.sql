-- Forward-only hardening: apply after admin catalog publication; pg_cron required.
begin;
set local lock_timeout='2s';
set local statement_timeout='30s';

create function potok_private_catalog_intake.normalize_offer_v2(p_product jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  nutrient text;
  keys constant text[] := array['name','brand','barcode','basis','calories','protein','fat','carbs'];
begin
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

  return p_product || jsonb_build_object(
    'name', btrim(p_product->>'name'),
    'brand', nullif(btrim(p_product->>'brand'),'')
  );
end;
$$;
revoke all on function potok_private_catalog_intake.normalize_offer_v2(jsonb) from public,anon,authenticated;

-- No offer points at a user. Store only an opaque day-specific token and count,
-- expire at UTC midnight, and prune even when nobody submits. Tokens are salted
-- by a private random secret so prior account IDs cannot be guessed from counters.
create table potok_private_catalog_intake.quota_salt_v1 (
  singleton boolean primary key default true check(singleton),
  salt uuid not null default gen_random_uuid()
);
insert into potok_private_catalog_intake.quota_salt_v1 default values;
create table potok_private_catalog_intake.daily_quota_v1 (
  day date not null, token text not null, used smallint not null check(used between 1 and 20),
  primary key(day,token)
);
alter table potok_private_catalog_intake.quota_salt_v1 enable row level security;
alter table potok_private_catalog_intake.daily_quota_v1 enable row level security;
revoke all on table potok_private_catalog_intake.quota_salt_v1,
  potok_private_catalog_intake.daily_quota_v1 from public,anon,authenticated;

create or replace function potok_private_catalog_intake.submit_offer_v1(p_product jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare
  owner_id uuid := auth.uid();
  bucket date := (statement_timestamp() at time zone 'UTC')::date;
  quota_token text;
  accepted jsonb;
  used_slots smallint;
begin
  if owner_id is null then
    raise exception 'authentication required' using errcode='42501';
  end if;
  accepted := potok_private_catalog_intake.normalize_offer_v2(p_product);
  select encode(sha256(convert_to(salt::text||':'||bucket::text||':'||owner_id::text,'UTF8')),'hex')
    into strict quota_token from potok_private_catalog_intake.quota_salt_v1;
  insert into potok_private_catalog_intake.daily_quota_v1 as q(day,token,used)
    values(bucket,quota_token,1)
    on conflict(day,token) do update set used=q.used+1 where q.used<20
    returning used into used_slots;
  if used_slots is null then
    raise exception 'daily product offer limit reached' using errcode='P0001';
  end if;
  insert into potok_private_catalog_intake.product_offers_v1(fingerprint,product)
    values(md5(accepted::text),accepted) on conflict(fingerprint) do nothing;
end;
$$;

select cron.schedule('potok-offer-quota-prune-v1','*/15 * * * *',
  $job$delete from potok_private_catalog_intake.daily_quota_v1
        where day < (statement_timestamp() at time zone 'UTC')::date$job$);

create or replace function potok_private_admin.offer_issue_v1(p jsonb, conflict jsonb)
returns text language sql stable security invoker set search_path = '' as $$
  select case
    when conflict is not null then conflict->>'source'
    when p->>'basis' <> 'grams' then 'check_basis'
    when public.normalize_food_text(p->>'name')='' or
      (p->>'calories')::numeric + (p->>'protein')::numeric + (p->>'fat')::numeric + (p->>'carbs')::numeric <= 0 or (p->>'calories')::numeric > 1000
      or (p->>'protein')::numeric+(p->>'fat')::numeric+(p->>'carbs')::numeric > 101
      or (abs(((p->>'calories')::numeric)-(4*((p->>'protein')::numeric+(p->>'carbs')::numeric)+9*(p->>'fat')::numeric))>80
        and abs(((p->>'calories')::numeric)-(4*((p->>'protein')::numeric+(p->>'carbs')::numeric)+9*(p->>'fat')::numeric))>0.25*greatest(((p->>'calories')::numeric),(4*((p->>'protein')::numeric+(p->>'carbs')::numeric)+9*(p->>'fat')::numeric))) then 'check_nutrition'
    when p->>'barcode' is not null and (
      length(p->>'barcode') not in (8,12,13,14) or (
        select sum(substr(p->>'barcode',g.i,1)::integer * (case when (length(p->>'barcode')-g.i)%2=0 then 1 else 3 end))%10 <> 0
        from generate_series(1,length(p->>'barcode')) as g(i)
      )
    ) then 'check_barcode'
    else null end;
$$;
revoke all on function potok_private_admin.offer_issue_v1(jsonb,jsonb) from public, anon, authenticated;

create function potok_private_admin.correct_offer_v1(p_key text,p_product jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  edited jsonb;
  old_product jsonb;
  new_key text;
begin
  perform potok_private_admin.require_admin_v1();
  if p_key is null or p_key !~ '^[a-f0-9]{32}$' then
    raise exception 'invalid product offer key' using errcode='22023';
  end if;
  edited := potok_private_catalog_intake.normalize_offer_v2(p_product);
  new_key := md5(edited::text);
  perform set_config('lock_timeout','2s',true);
  lock table potok_private_catalog_intake.product_offers_v1 in share row exclusive mode;
  select product into old_product from potok_private_catalog_intake.product_offers_v1
    where fingerprint=p_key and review_status='pending';
  if not found then
    raise exception 'pending product offer not found' using errcode='P0002';
  end if;
  if edited=old_product then
    return jsonb_build_object('key',p_key,'changed',false);
  end if;
  update potok_private_catalog_intake.product_offers_v1 set fingerprint=new_key,product=edited
    where fingerprint=p_key and review_status='pending';
  return jsonb_build_object('key',new_key,'changed',true);
end;
$$;
revoke all on function potok_private_admin.correct_offer_v1(text,jsonb) from public,anon,authenticated;
grant execute on function potok_private_admin.correct_offer_v1(text,jsonb) to authenticated;
create function public.admin_workspace_correct_offer_v1(p_key text,p_product jsonb)
returns jsonb language sql security invoker set search_path='' as $$
select potok_private_admin.correct_offer_v1(p_key,p_product);
$$;
revoke all on function public.admin_workspace_correct_offer_v1(text,jsonb) from public,anon,authenticated;
grant execute on function public.admin_workspace_correct_offer_v1(text,jsonb) to authenticated;
commit;
