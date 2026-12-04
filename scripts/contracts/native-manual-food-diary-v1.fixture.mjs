/** Disposable test schema for the gram-side dependencies of native copy. */
export const gramLedgerFixture = `
create table public.foods (id uuid primary key, canonical_food_id uuid, source text, created_by_user_id uuid);
create table public.food_diary_entries (
 id uuid primary key default gen_random_uuid(), user_id uuid not null, date date not null, meal_type text not null,
 canonical_food_id uuid, product_name text not null default 'test', calories numeric(8,2) not null default 0,
 protein numeric(8,2) not null default 0, fat numeric(8,2) not null default 0, carbs numeric(8,2) not null default 0,
 fiber numeric(8,2), weight numeric(8,2) not null default 1, base_unit text, display_unit text,
 display_amount numeric, idempotency_key text, created_at timestamptz not null default now(), nutrition_event_id uuid, nutrition_component_id text
);
create unique index diary_idempotency_fixture on public.food_diary_entries(user_id,idempotency_key) where idempotency_key is not null;
alter table public.food_diary_entries enable row level security;
create policy fixture_own_read on public.food_diary_entries for select to authenticated using (auth.uid() = user_id);
grant select on public.food_diary_entries to authenticated;
`;
