-- Additive rollout for environments without a favorite_recipes table.
-- The staging environment already has the owner-scoped equivalent; do not rewrite it.
begin;
set local lock_timeout = '4s';

do $body$
begin
  if pg_catalog.to_regclass('public.favorite_recipes') is null then
    create table public.favorite_recipes (
      id uuid primary key default pg_catalog.gen_random_uuid(),
      user_id uuid not null references auth.users(id) on delete cascade,
      recipe_id uuid not null references public.recipes(id) on delete cascade,
      created_at timestamptz not null default pg_catalog.now(),
      unique (user_id, recipe_id)
    );
    alter table public.favorite_recipes enable row level security;
    revoke all on public.favorite_recipes from public, anon, authenticated, service_role;
    grant select, insert, delete on public.favorite_recipes to authenticated;

    create policy favorite_recipes_select_own on public.favorite_recipes for select to authenticated
      using (user_id = (select auth.uid()));
    create policy favorite_recipes_insert_own_recipe on public.favorite_recipes for insert to authenticated
      with check (user_id = (select auth.uid()) and exists (
        select 1 from public.recipes r where r.id = favorite_recipes.recipe_id and r.user_id = (select auth.uid())
      ));
    create policy favorite_recipes_delete_own on public.favorite_recipes for delete to authenticated
      using (user_id = (select auth.uid()));
  end if;
end
$body$;

commit;
