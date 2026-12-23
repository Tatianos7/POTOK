-- Draft only. Apply separately on approved environment after reviewing current RLS.
-- Existing profile rows remain NULL; future inserted profile rows inherit one
-- migration-time activation timestamp. The authenticated account creation time
-- is compared by the UI, so older accounts creating profiles lazily are unaffected.
begin;
set local lock_timeout = '5s';
alter table public.user_profiles
  add column if not exists exercise_visual_sex text,
  add column if not exists profile_intro_status text,
  add column if not exists profile_intro_activation_at timestamptz;
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.user_profiles'::regclass
      and conname='user_profiles_exercise_visual_sex_check') then
    alter table public.user_profiles add constraint user_profiles_exercise_visual_sex_check
      check (exercise_visual_sex is null or exercise_visual_sex in ('female','male'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.user_profiles'::regclass
      and conname='user_profiles_intro_status_check') then
    alter table public.user_profiles add constraint user_profiles_intro_status_check
      check (profile_intro_status is null or profile_intro_status in ('pending','completed','skipped'));
  end if;
  if not exists (select 1 from pg_attrdef d join pg_attribute a
      on a.attrelid=d.adrelid and a.attnum=d.adnum where a.attrelid='public.user_profiles'::regclass
        and a.attname='profile_intro_activation_at') then
    execute format('alter table public.user_profiles alter column profile_intro_activation_at set default %L::timestamptz', transaction_timestamp());
  end if;
end $$;
alter table public.user_profiles alter column profile_intro_status set default 'pending';
-- Existing table SELECT and owner RLS preserved. Only explicitly new
-- ordinary preference/status columns writeable; no grant on activation column.
grant insert (exercise_visual_sex, profile_intro_status), update (exercise_visual_sex, profile_intro_status)
  on public.user_profiles to authenticated;
commit;
