-- Free catalog access repair. Reviewed against Staging policy/function inventory.
-- Forward-only, no row rewrites. Apply only to an explicitly approved environment.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';

-- The existing v1 public entitlement facade delegates to the trusted v2 ledger.
-- Refuse an incomplete baseline rather than accidentally install a different
-- entitlement mechanism or silently fall back to a legacy profile flag.
do $preflight$
begin
  if pg_catalog.to_regprocedure('public.has_verified_entitlement_v1(text)') is null
     or pg_catalog.to_regprocedure('public.has_verified_entitlement_v2(text)') is null
     or pg_catalog.to_regprocedure('potok_control.is_effective_entitlement_v2(uuid,text,timestamp with time zone)') is null
     or pg_catalog.to_regclass('public.foods') is null
     or pg_catalog.to_regclass('public.food_aliases') is null
     or not exists (select 1 from pg_catalog.pg_class where oid='public.foods'::regclass and relrowsecurity)
     or not exists (select 1 from pg_catalog.pg_class where oid='public.food_aliases'::regclass and relrowsecurity)
     or not exists (select 1 from pg_catalog.pg_attribute
       where attrelid='public.foods'::regclass and attname='catalog_hidden_at' and not attisdropped) then
    raise exception 'expected trusted entitlement and catalog RLS baseline missing';
  end if;
end
$preflight$;

-- Neither a stale profile bit nor a user-editable flag is an authorization
-- source. Re-check the entitlement at statement time for every catalog write.
drop policy if exists foods_insert_admin on public.foods;
create policy foods_insert_admin on public.foods
for insert to authenticated
with check (
  source in ('core','brand') and
  coalesce((select public.has_verified_entitlement_v1('admin')), false)
);

drop policy if exists foods_update_admin on public.foods;
create policy foods_update_admin on public.foods
for update to authenticated
using (
  source in ('core','brand') and
  coalesce((select public.has_verified_entitlement_v1('admin')), false)
)
with check (
  source in ('core','brand') and
  coalesce((select public.has_verified_entitlement_v1('admin')), false)
);

-- A public alias must point to a visible catalog food, not a private/hidden
-- product. Preserve imported aliases (including unverified food_core_v02 rows)
-- and reviewed global aliases; never publish owner-created unverified aliases.
drop policy if exists food_aliases_select_public on public.food_aliases;
create policy food_aliases_select_public on public.food_aliases
for select to anon, authenticated
using (
  source <> 'user'
  and (created_by_user_id is null or verified is true)
  and exists (
    select 1 from public.foods f
     where f.id=food_aliases.canonical_food_id
       and f.source in ('core','brand') and f.catalog_hidden_at is null
  )
);

-- Preserve the owner path for truly personal aliases; it must not be a
-- backdoor for creating a global/verified alias or referencing another owner's
-- private product. Public read visibility is independent of this owner path.
drop policy if exists food_aliases_modify_own on public.food_aliases;
create policy food_aliases_modify_own on public.food_aliases
for all to authenticated
using (
  source='user' and verified is false and created_by_user_id=(select auth.uid())
)
with check (
  source='user' and verified is false and created_by_user_id=(select auth.uid())
  and exists (
    select 1 from public.foods f
     where f.id=food_aliases.canonical_food_id and f.catalog_hidden_at is null
       and (f.source in ('core','brand') or
         (f.source='user' and f.created_by_user_id=(select auth.uid())))
  )
);

-- Admin access is restricted to public/catalog aliases. An effective admin
-- must not gain read/write access to another person's private aliases.
drop policy if exists food_aliases_modify_admin on public.food_aliases;
create policy food_aliases_modify_admin on public.food_aliases
for all to authenticated
using (
  source <> 'user' and
  coalesce((select public.has_verified_entitlement_v1('admin')), false)
  and exists (
    select 1 from public.foods f
     where f.id=food_aliases.canonical_food_id and f.source in ('core','brand')
       and f.catalog_hidden_at is null
  )
)
with check (
  source <> 'user' and
  coalesce((select public.has_verified_entitlement_v1('admin')), false)
  and exists (
    select 1 from public.foods f
     where f.id=food_aliases.canonical_food_id and f.source in ('core','brand')
       and f.catalog_hidden_at is null
  )
);

-- These two legacy trigger functions historically used an unqualified
-- normalize_food_text. Keep their exact behavior but qualify the helper and
-- Russian configuration before pinning the search path.
create or replace function public.foods_update_search_vector()
returns trigger language plpgsql set search_path=pg_catalog,pg_temp as $$
begin
  new.normalized_name := public.normalize_food_text(new.name);
  new.normalized_brand := public.normalize_food_text(new.brand);
  if new.canonical_food_id is null then
    new.canonical_food_id := new.id;
  end if;
  new.search_vector :=
    pg_catalog.setweight(pg_catalog.to_tsvector('pg_catalog.russian'::regconfig, coalesce(new.name, '')), 'A') ||
    pg_catalog.setweight(pg_catalog.to_tsvector('pg_catalog.russian'::regconfig, coalesce(new.name_original, '')), 'B') ||
    pg_catalog.setweight(pg_catalog.to_tsvector('pg_catalog.russian'::regconfig, coalesce(pg_catalog.array_to_string(new.aliases, ' '), '')), 'C');
  return new;
end;
$$;

create or replace function public.food_aliases_normalize()
returns trigger language plpgsql set search_path=pg_catalog,pg_temp as $$
begin
  new.normalized_alias := public.normalize_food_text(new.alias);
  return new;
end;
$$;

-- The remaining reviewed legacy helpers already use explicit schema names
-- for all application objects. Pin only these exact signatures, never blanket
-- change the search paths of arbitrary functions or privileged RPCs.
do $search_paths$
declare
  signature text;
  fn regprocedure;
begin
  foreach signature in array array[
    'public.normalize_food_text(text)',
    'public.update_foods_updated_at()',
    'public.update_updated_at_column()',
    'public.update_recipe_ingredients_updated_at()',
    'public.recompute_recipe_totals(uuid)',
    'public.recipe_ingredients_recompute_trigger()',
    'public.update_premium_updated_at()',
    'public.validate_user_exercise_media()'
  ] loop
    fn := pg_catalog.to_regprocedure(signature);
    if fn is null then
      continue;
    end if;
    if exists (select 1 from pg_catalog.pg_proc where oid=fn and prosecdef) then
      raise exception 'unexpected privileged function baseline: %', signature;
    end if;
    execute 'alter function ' || signature || ' set search_path = pg_catalog, pg_temp';
  end loop;
end
$search_paths$;

commit;
