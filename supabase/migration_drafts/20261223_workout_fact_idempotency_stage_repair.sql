-- Staging repair only. Match the existing production ON CONFLICT contract
-- without replacing the existing partial unique index or modifying any rows.
begin;
set local lock_timeout = '5s';
lock table public.workout_entries in share mode;
do $guard$
begin
  if exists (
    select 1 from public.workout_entries
      where idempotency_key is not null
      group by workout_day_id,idempotency_key having count(*) > 1
  ) then raise exception 'duplicate workout idempotency keys; review before repair'; end if;
end
$guard$;
create unique index if not exists workout_entries_day_idempotency_full_idx
  on public.workout_entries(workout_day_id,idempotency_key);
do $verify$
begin
  if not exists (
    select 1 from pg_index i
      join pg_class c on c.oid=i.indexrelid
      where i.indrelid='public.workout_entries'::regclass
        and c.relname='workout_entries_day_idempotency_full_idx'
        and i.indisunique and i.indisvalid and i.indisready and i.indpred is null
        and i.indexprs is null and i.indnkeyatts=2 and i.indnatts=2
        and pg_get_indexdef(i.indexrelid,1,true)='workout_day_id'
        and pg_get_indexdef(i.indexrelid,2,true)='idempotency_key'
  ) then raise exception 'workout idempotency index contract mismatch'; end if;
end
$verify$;
commit;
