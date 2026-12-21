-- Forward-only compatibility guard for legacy permissive catalog policies.
-- No data changes; apply after free_catalog_verified_access_v1.
begin;
set local lock_timeout='2s';
set local statement_timeout='30s';
do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='food_aliases' and policyname='food_aliases_modify_own')
   or not exists (select 1 from pg_policies where schemaname='public' and tablename='food_aliases' and policyname='food_aliases_select_public')
   or not exists (select 1 from pg_policies where schemaname='public' and tablename='food_aliases' and policyname='food_aliases_modify_admin') then
    raise exception 'verified catalog access migration required first';
  end if;
end $$;

-- Production carried these permissive legacy policies under distinct names.
-- PostgreSQL ORs permissive policies. Retire only the reviewed duplicates.
drop policy if exists food_aliases_select_catalog on public.food_aliases;
drop policy if exists food_aliases_select_own on public.food_aliases;
drop policy if exists food_aliases_insert_own on public.food_aliases;
drop policy if exists food_aliases_update_own on public.food_aliases;
drop policy if exists food_aliases_delete_own on public.food_aliases;

-- A restrictive write policy prevents an old or future broad permissive
-- policy from admitting unverified global aliases or verified personal ones.
drop policy if exists free_alias_privacy_read_v1 on public.food_aliases;
create policy free_alias_privacy_read_v1 on public.food_aliases as restrictive
for select to anon,authenticated using (
  exists (select 1 from public.foods f where f.id=food_aliases.canonical_food_id and f.catalog_hidden_at is null
    and ((food_aliases.source<>'user' and f.source in ('core','brand'))
      or (food_aliases.source='user' and (f.source in ('core','brand') or (f.source='user' and f.created_by_user_id=(select auth.uid()))))))
  and ((source='user' and created_by_user_id=(select auth.uid()))
       or (source<>'user' and (created_by_user_id is null or verified is true)))
);
drop policy if exists free_alias_privacy_insert_v1 on public.food_aliases;
create policy free_alias_privacy_insert_v1 on public.food_aliases as restrictive
for insert to authenticated with check (
  (source='user' and verified is false and created_by_user_id=(select auth.uid())
    and exists (select 1 from public.foods f where f.id=food_aliases.canonical_food_id and f.catalog_hidden_at is null
      and (f.source in ('core','brand') or (f.source='user' and f.created_by_user_id=(select auth.uid())))))
  or (source<>'user' and coalesce((select public.has_verified_entitlement_v1('admin')),false)
    and exists (select 1 from public.foods f where f.id=food_aliases.canonical_food_id and f.catalog_hidden_at is null and f.source in ('core','brand')))
);
drop policy if exists free_alias_privacy_update_v1 on public.food_aliases;
create policy free_alias_privacy_update_v1 on public.food_aliases as restrictive
for update to authenticated using (
  (source='user' and verified is false and created_by_user_id=(select auth.uid()))
  or (source<>'user' and coalesce((select public.has_verified_entitlement_v1('admin')),false))
) with check (
  (source='user' and verified is false and created_by_user_id=(select auth.uid())
    and exists (select 1 from public.foods f where f.id=food_aliases.canonical_food_id and f.catalog_hidden_at is null
      and (f.source in ('core','brand') or (f.source='user' and f.created_by_user_id=(select auth.uid())))))
  or (source<>'user' and coalesce((select public.has_verified_entitlement_v1('admin')),false)
    and exists (select 1 from public.foods f where f.id=food_aliases.canonical_food_id and f.catalog_hidden_at is null and f.source in ('core','brand')))
);
drop policy if exists free_alias_privacy_delete_v1 on public.food_aliases;
create policy free_alias_privacy_delete_v1 on public.food_aliases as restrictive
for delete to authenticated using (
  (source='user' and verified is false and created_by_user_id=(select auth.uid()))
  or (source<>'user' and coalesce((select public.has_verified_entitlement_v1('admin')),false))
);
commit;
