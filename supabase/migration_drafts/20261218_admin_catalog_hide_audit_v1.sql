-- Forward-only after admin catalog hardening. No existing product is hidden
-- and no historical diary or audit rows are reconstructed by this migration.
begin;
set local lock_timeout='2s';
set local statement_timeout='30s';
alter table public.foods add column catalog_hidden_at timestamptz;
alter table public.foods add constraint foods_catalog_hidden_offers_v1
  check (catalog_hidden_at is null or
    (source='brand' and created_by_user_id is null and source_version is not distinct from 'admin-reviewed-voluntary-offer-v1'));

-- Restrictive policies are ANDed with existing permissive policies. They do
-- not broaden access to private products or grant new writes. Only the
-- checked, narrow definer action below can write the hidden marker.
create policy foods_hidden_read_boundary_v1 on public.foods
  as restrictive for select to anon,authenticated using(catalog_hidden_at is null);
create policy foods_hidden_insert_boundary_v1 on public.foods
  as restrictive for insert to anon,authenticated with check(catalog_hidden_at is null);
create policy foods_hidden_update_boundary_v1 on public.foods
  as restrictive for update to anon,authenticated using(catalog_hidden_at is null) with check(catalog_hidden_at is null);
create policy foods_hidden_delete_boundary_v1 on public.foods
  as restrictive for delete to anon,authenticated using(catalog_hidden_at is null);

create table potok_private_admin.catalog_audit_v1 (
  id bigint generated always as identity primary key,
  happened_at timestamptz not null default statement_timestamp(),
  admin_id uuid not null,
  action text not null check(action in ('corrected','published','rejected','hidden')),
  offer_key text not null check(offer_key ~ '^[a-f0-9]{32}$'),
  product_name text not null check(char_length(product_name) between 1 and 200)
);
alter table potok_private_admin.catalog_audit_v1 enable row level security;
revoke all on table potok_private_admin.catalog_audit_v1 from public,anon,authenticated;

create function potok_private_admin.record_offer_event_v1()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  event text;
begin
  if old.review_status='pending' and new.review_status='rejected' then event := 'rejected';
  elsif old.published_food_id is null and new.published_food_id is not null and
        old.review_status='pending' and new.review_status='accepted' then event := 'published';
  elsif old.review_status='pending' and new.review_status='pending' and old.product is distinct from new.product
    then event := 'corrected';
  end if;
  if event is not null then
    insert into potok_private_admin.catalog_audit_v1(admin_id,action,offer_key,product_name)
      values(auth.uid(),event,new.fingerprint,new.product->>'name');
  end if;
  return new;
end;
$$;
revoke all on function potok_private_admin.record_offer_event_v1() from public,anon,authenticated;
create trigger catalog_offer_audit_v1 after update on potok_private_catalog_intake.product_offers_v1
  for each row execute function potok_private_admin.record_offer_event_v1();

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
        'conflict',conflict,'published',published_food_id is not null,
        'hidden',exists(select 1 from public.foods f where f.id=published_food_id and f.catalog_hidden_at is not null)) as item
    from with_conflict
  )
  select jsonb_build_object('items',coalesce((select jsonb_agg(item order by created_at desc,fingerprint) from rendered),'[]'::jsonb),
    'hasMore',(select count(*)>25 from slice))
  into result;
  return result;
end;
$$;

create function potok_private_admin.hide_offer_v1(p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  candidate record;
  changed boolean;
begin
  perform potok_private_admin.require_admin_v1();
  if p_key is null or p_key !~ '^[a-f0-9]{32}$' then
    raise exception 'invalid product offer key' using errcode='22023';
  end if;
  perform set_config('lock_timeout','2s',true);
  select o.published_food_id, o.product->>'name' as name into candidate
  from potok_private_catalog_intake.product_offers_v1 o
  where o.fingerprint=p_key and o.review_status='accepted' and o.published_food_id is not null
  for update;
  if not found then
    raise exception 'published product offer not found' using errcode='P0002';
  end if;
  update public.foods set catalog_hidden_at=statement_timestamp()
    where id=candidate.published_food_id and source='brand'
      and created_by_user_id is null and source_version='admin-reviewed-voluntary-offer-v1'
      and catalog_hidden_at is null;
  changed := found;
  if changed then
    insert into potok_private_admin.catalog_audit_v1(admin_id,action,offer_key,product_name)
      values(auth.uid(),'hidden',p_key,candidate.name);
  end if;
  return jsonb_build_object('changed',changed);
end;
$$;
create function potok_private_admin.audit_offers_v1(p_page integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare response jsonb;
begin
  perform potok_private_admin.require_admin_v1();
  if p_page is null or p_page not between 0 and 10000 then
    raise exception 'invalid audit page' using errcode='22023';
  end if;
  with events as materialized (
    select * from potok_private_admin.catalog_audit_v1
    order by id desc limit 26 offset 25*p_page
  ), render as (
    select id,jsonb_build_object('action',action,'key',offer_key,'at',happened_at,
      'actorCode',left(admin_id::text,8)||'…'||right(admin_id::text,4),
      'isCurrentActor',admin_id=auth.uid(),'productName',product_name) as item
    from events order by id desc limit 25
  )
  select jsonb_build_object('items',coalesce((select jsonb_agg(item order by id desc) from render),'[]'::jsonb),
    'hasMore',(select count(*)>25 from events)) into response;
  return response;
end;
$$;
revoke all on function potok_private_admin.hide_offer_v1(text),potok_private_admin.audit_offers_v1(integer) from public,anon,authenticated;
grant execute on function potok_private_admin.hide_offer_v1(text),potok_private_admin.audit_offers_v1(integer) to authenticated;
create function public.admin_workspace_hide_offer_v1(p_key text)
returns jsonb language sql security invoker set search_path='' as $$
  select potok_private_admin.hide_offer_v1(p_key);
$$;
create function public.admin_workspace_audit_v1(p_page integer)
returns jsonb language sql stable security invoker set search_path='' as $$
  select potok_private_admin.audit_offers_v1(p_page);
$$;
revoke all on function public.admin_workspace_hide_offer_v1(text),public.admin_workspace_audit_v1(integer) from public,anon,authenticated;
grant execute on function public.admin_workspace_hide_offer_v1(text),public.admin_workspace_audit_v1(integer) to authenticated;
commit;
