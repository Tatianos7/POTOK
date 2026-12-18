-- Review candidate only. Do not apply to a hosted database without approval.
begin;

create schema potok_private_admin;
revoke all on schema potok_private_admin from public, anon, authenticated;
grant usage on schema potok_private_admin to authenticated;

create table potok_private_admin.presence_v1 (
  user_id uuid primary key references auth.users(id) on delete cascade,
  seen_at timestamptz not null
);
alter table potok_private_admin.presence_v1 enable row level security;
create index admin_presence_seen_at_idx on potok_private_admin.presence_v1(seen_at);

create table potok_private_admin.settings_v1 (
  singleton boolean primary key check (singleton),
  presence_enabled boolean not null default false,
  first_signal_at timestamptz
);
alter table potok_private_admin.settings_v1 enable row level security;
insert into potok_private_admin.settings_v1 (singleton) values (true);
revoke all on all tables in schema potok_private_admin from public, anon, authenticated;

create function potok_private_admin.require_admin_v1()
returns void language plpgsql stable security invoker set search_path = '' as $$
begin
  if auth.uid() is null or (auth.jwt()->>'role') is distinct from 'authenticated'
     or not coalesce(public.has_verified_entitlement_v1('admin'), false) then
    raise exception 'admin permission required' using errcode = '42501';
  end if;
end;
$$;
revoke all on function potok_private_admin.require_admin_v1() from public, anon, authenticated;

create function potok_private_admin.mark_presence_v1()
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null or (auth.jwt()->>'role') is distinct from 'authenticated'
     or not exists(select 1 from auth.users u where u.id=uid
                   and u.confirmed_at is not null and u.deleted_at is null and not u.is_anonymous)
  then raise exception 'active account required' using errcode = '42501'; end if;

  if not exists(select 1 from potok_private_admin.settings_v1 where singleton and presence_enabled) then
    return; -- separately enable only after scheduled pruning is configured
  end if;

  insert into potok_private_admin.presence_v1 as p (user_id,seen_at)
  values (uid, statement_timestamp())
  on conflict (user_id) do update set seen_at=excluded.seen_at
  where p.seen_at < excluded.seen_at - interval '30 seconds';
  update potok_private_admin.settings_v1
     set first_signal_at=statement_timestamp() where singleton and first_signal_at is null;
end;
$$;

-- Requires scheduled housekeeping on the hosted database before enabling collection.
create function potok_private_admin.prune_presence_v1()
returns bigint language sql security invoker set search_path = '' as $$
  with pruned as (delete from potok_private_admin.presence_v1
    where seen_at < statement_timestamp() - interval '5 minutes' returning 1)
  select count(*) from pruned;
$$;
revoke all on function potok_private_admin.prune_presence_v1() from public, anon, authenticated;

create function potok_private_admin.overview_v1()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform potok_private_admin.require_admin_v1();
  with users as materialized (
    select u.id, u.last_sign_in_at, p.seen_at
    from auth.users u left join potok_private_admin.presence_v1 p on p.user_id=u.id
    where u.confirmed_at is not null and u.deleted_at is null and not u.is_anonymous
  ), signals as (
    select singleton, presence_enabled, first_signal_at from potok_private_admin.settings_v1
  ), counts as (
    select count(*) as registered,
      count(*) filter (where potok_control.is_effective_entitlement_v2(id,'premium',statement_timestamp())) as premium_access,
      count(*) filter (where seen_at >= statement_timestamp()-interval '2 minutes') as online,
      count(*) filter (where last_sign_in_at < statement_timestamp()-interval '30 days') as inactive,
      count(*) filter (where last_sign_in_at is null) as no_sign_in
    from users
  )
  select jsonb_build_object(
    'registered',c.registered,'premiumAccess',c.premium_access,'inactive',c.inactive,'noSignIn',c.no_sign_in,
    'online',case when s.presence_enabled and s.first_signal_at is not null then c.online end,
    'deletionsSince',(select min(created_at) from auth.audit_log_entries where created_at >= statement_timestamp()-interval '30 days'),
    'deletions',(select case when count(*)=0 then null else count(*) filter (where payload->>'action'='user_deleted') end
        from auth.audit_log_entries where created_at >= statement_timestamp()-interval '30 days'),
    'nutrition',(select count(distinct d.user_id) from public.food_diary_entries d join users u on u.id=d.user_id
      where d.created_at >= statement_timestamp()-interval '30 days'),
    'workouts',(select count(distinct d.user_id) from public.workout_days d join users u on u.id=d.user_id
      join public.workout_entries e on e.workout_day_id=d.id
      where e.deleted_at is null and e.created_at >= statement_timestamp()-interval '30 days'),
    'goals',(select count(*) from public.user_goals g join users u on u.id=g.user_id
      where g.updated_at >= statement_timestamp()-interval '30 days'),
    'measurements',(select count(*) from public.user_measurements m join users u on u.id=m.user_id
      where m.updated_at >= statement_timestamp()-interval '30 days')
  ) into result from counts c cross join signals s;
  return result;
end;
$$;

create function potok_private_admin.accounts_v1(p_filter text, p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform potok_private_admin.require_admin_v1();
  if p_filter is null or p_filter not in ('all','online','offline','inactive') or p_page is null or p_page not between 0 and 10000
  then raise exception 'invalid account filter' using errcode='22023'; end if;
  with u as (
    select a.id, a.created_at, a.last_sign_in_at,
      case when s.presence_enabled and s.first_signal_at is not null then coalesce(p.seen_at >= statement_timestamp()-interval '2 minutes',false) end as online
    from auth.users a
    cross join potok_private_admin.settings_v1 s
    left join potok_private_admin.presence_v1 p on p.user_id=a.id
    where a.confirmed_at is not null and a.deleted_at is null and not a.is_anonymous
  ), slice as (
    select id,created_at,last_sign_in_at,online from u
    where p_filter='all' or (p_filter='online' and online is true) or (p_filter='offline' and online is false)
      or (p_filter='inactive' and last_sign_in_at < statement_timestamp()-interval '30 days')
    order by created_at desc, id desc limit 26 offset 25*p_page
  ), rendered as (
    select id,created_at,jsonb_build_object('code',left(id::text,8)||'…'||right(id::text,4),'lastSignInDay',
      (last_sign_in_at at time zone 'Europe/Moscow')::date,'online',online) as item
    from slice order by created_at desc,id desc limit 25
  )
  select jsonb_build_object('items',coalesce((select jsonb_agg(item order by created_at desc,id desc) from rendered),'[]'::jsonb),
    'hasMore', (select count(*)>25 from slice),'presenceAvailable',
    (select presence_enabled and first_signal_at is not null from potok_private_admin.settings_v1))
  into result;
  return result;
end;
$$;

alter table potok_private_catalog_intake.product_offers_v1 add column reviewed_at timestamptz;
alter table potok_private_catalog_intake.product_offers_v1 add column reviewed_by uuid references auth.users(id) on delete set null;
create index admin_offer_review_order_idx on potok_private_catalog_intake.product_offers_v1(review_status,created_at desc,fingerprint);
create index admin_offer_review_barcode_idx on potok_private_catalog_intake.product_offers_v1 (lpad(product->>'barcode',14,'0')) where review_status in ('pending','accepted');
create index admin_offer_review_identity_idx on potok_private_catalog_intake.product_offers_v1
  (public.normalize_food_text(product->>'name'),public.normalize_food_text(product->>'brand'))
  where review_status in ('pending','accepted');

-- Same classifier serves display and mutation. A matching barcode or name+brand is
-- a review signal; never delete existing catalog or private foods to resolve it.
create function potok_private_admin.offer_conflict_v1(p_key text,p jsonb)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(
    (select jsonb_build_object('source','duplicate_queue','name',q.product->>'name',
        'brand',q.product->>'brand','barcode',q.product->>'barcode')
      from potok_private_catalog_intake.product_offers_v1 q
      where q.fingerprint<>p_key and q.review_status in ('pending','accepted') and (
        (p->>'barcode' is not null and lpad(p->>'barcode',14,'0')=lpad(q.product->>'barcode',14,'0')) or
        (public.normalize_food_text(p->>'name')=public.normalize_food_text(q.product->>'name')
         and public.normalize_food_text(p->>'brand')=public.normalize_food_text(q.product->>'brand'))
      ) order by q.created_at desc,q.fingerprint limit 1),
    (select jsonb_build_object('source','duplicate_catalog','name',f.name,'brand',f.brand,'barcode',f.barcode)
      from public.foods f where f.source in ('core','brand') and (
        (p->>'barcode' is not null and f.barcode in (right(lpad(p->>'barcode',14,'0'),8),right(lpad(p->>'barcode',14,'0'),12),
           right(lpad(p->>'barcode',14,'0'),13),lpad(p->>'barcode',14,'0'))
          and lpad(p->>'barcode',14,'0')=lpad(f.barcode,14,'0')) or
        (public.normalize_food_text(p->>'name')=f.normalized_name
         and public.normalize_food_text(p->>'brand')=coalesce(f.normalized_brand,''))
      ) order by f.id limit 1)
  );
$$;
revoke all on function potok_private_admin.offer_conflict_v1(text,jsonb) from public, anon, authenticated;

create function potok_private_admin.offer_issue_v1(p jsonb, conflict jsonb)
returns text language sql stable security invoker set search_path = '' as $$
  select case
    when conflict is not null then conflict->>'source'
    when p->>'basis' <> 'grams' then 'check_basis'
    when public.normalize_food_text(p->>'name')='' or (p->>'calories')::numeric > 1000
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

create function potok_private_admin.offers_v1(p_status text,p_page integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  perform potok_private_admin.require_admin_v1();
  if p_status is null or p_status not in ('pending','accepted','rejected') or p_page is null or p_page not between 0 and 10000
  then raise exception 'invalid offers filter' using errcode='22023'; end if;
  with slice as (
    select fingerprint,product,created_at from potok_private_catalog_intake.product_offers_v1
    where review_status=p_status order by created_at desc,fingerprint limit 26 offset 25*p_page
  ), with_conflict as materialized (
    select *,case when p_status='pending' then potok_private_admin.offer_conflict_v1(fingerprint,product) end as conflict
    from slice order by created_at desc,fingerprint limit 25
  ), rendered as (
    select fingerprint,created_at,
      jsonb_build_object('key',fingerprint,'product',product,'date',(created_at at time zone 'Europe/Moscow')::date,
        'issue',case when p_status='pending' then potok_private_admin.offer_issue_v1(product,conflict) end,
        'conflict',conflict) as item
    from with_conflict
  )
  select jsonb_build_object('items',coalesce((select jsonb_agg(item order by created_at desc,fingerprint) from rendered),'[]'::jsonb),
    'hasMore',(select count(*)>25 from slice))
  into result;
  return result;
end;
$$;

create function potok_private_admin.review_v1(p_keys text[],p_action text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare offers_count integer; changed_count integer;
begin
  perform potok_private_admin.require_admin_v1();
  if p_action is null or p_action not in ('accepted','rejected') or p_keys is null
     or cardinality(p_keys) not between 1 and 25 or (p_action='rejected' and cardinality(p_keys)<>1)
     or exists(select 1 from unnest(p_keys) as k(key) where key is null or key !~ '^[a-f0-9]{32}$')
  then raise exception 'invalid review batch' using errcode='22023'; end if;

  -- Serialize moderator actions and briefly prevent concurrent queue inserts while
  -- rechecking candidate collisions. Never take a catalog write lock.
  perform set_config('lock_timeout','2s',true);
  lock table potok_private_catalog_intake.product_offers_v1 in share row exclusive mode;
  select count(distinct k) into offers_count from unnest(p_keys) as s(k);
  update potok_private_catalog_intake.product_offers_v1 o
     set review_status=p_action,reviewed_at=statement_timestamp(),reviewed_by=auth.uid()
   where o.fingerprint=any(p_keys) and o.review_status='pending'
     and (p_action='rejected' or potok_private_admin.offer_issue_v1(o.product,potok_private_admin.offer_conflict_v1(o.fingerprint,o.product)) is null);
  get diagnostics changed_count=row_count;
  return jsonb_build_object('changed',changed_count,'skipped',offers_count-changed_count);
end;
$$;

revoke all on function potok_private_admin.mark_presence_v1(),potok_private_admin.overview_v1(),
  potok_private_admin.accounts_v1(text,integer),potok_private_admin.offers_v1(text,integer),
  potok_private_admin.review_v1(text[],text) from public, anon, authenticated;
grant execute on function potok_private_admin.mark_presence_v1(),potok_private_admin.overview_v1(),
  potok_private_admin.accounts_v1(text,integer),potok_private_admin.offers_v1(text,integer),
  potok_private_admin.review_v1(text[],text) to authenticated;

create function public.admin_workspace_presence_v1()
returns void language sql security invoker set search_path='' as $$ select potok_private_admin.mark_presence_v1(); $$;
create function public.admin_workspace_overview_v1()
returns jsonb language sql stable security invoker set search_path='' as $$ select potok_private_admin.overview_v1(); $$;
create function public.admin_workspace_accounts_v1(p_filter text,p_page integer)
returns jsonb language sql stable security invoker set search_path='' as $$ select potok_private_admin.accounts_v1(p_filter,p_page); $$;
create function public.admin_workspace_offers_v1(p_status text,p_page integer)
returns jsonb language sql stable security invoker set search_path='' as $$ select potok_private_admin.offers_v1(p_status,p_page); $$;
create function public.admin_workspace_review_v1(p_keys text[],p_action text)
returns jsonb language sql security invoker set search_path='' as $$ select potok_private_admin.review_v1(p_keys,p_action); $$;

revoke all on function public.admin_workspace_presence_v1(),public.admin_workspace_overview_v1(),public.admin_workspace_accounts_v1(text,integer),
  public.admin_workspace_offers_v1(text,integer),public.admin_workspace_review_v1(text[],text) from public,anon,authenticated;
grant execute on function public.admin_workspace_presence_v1(),public.admin_workspace_overview_v1(),public.admin_workspace_accounts_v1(text,integer),
  public.admin_workspace_offers_v1(text,integer),public.admin_workspace_review_v1(text[],text) to authenticated;
commit;
