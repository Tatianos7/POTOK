-- DRAFT ONLY. No runtime grant, no migration applied.
-- Requires the canonical closure coordinator (not implemented here) to bind
-- approved owner, support confirmation, exact manifest, complete live fence,
-- row phase, environment schema and retention review, and persist receipt in
-- the same transaction. Legacy closure_begin is NOT sufficient.
begin;
set local lock_timeout='2s';
set local statement_timeout='30s';

create or replace function potok_private_catalog_intake.account_catalog_erasure_manifest_v1(p_owner uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object(
 'foods',coalesce((select jsonb_agg(jsonb_build_object(
   'id',f.id,'action',case
   when f.source='user' and f.verified is false and f.product_scope is null
     and (f.canonical_food_id is null or f.canonical_food_id=f.id) and f.photo is null then 'delete_personal'
   when f.source='brand' and f.verified is true and f.canonical_food_id=f.id
     and (f.product_scope is null or f.product_scope='brand') and f.photo is null and f.unit='g'
     and f.source_version='admin-reviewed-voluntary-offer-v1'
     and exists(select 1 from potok_private_catalog_intake.product_offers_v1 o where o.published_food_id=f.id and o.review_status='accepted'
       and o.product ?& array['name','brand','barcode','basis','calories','protein','fat','carbs']
       and (o.product-array['name','brand','barcode','basis','calories','protein','fat','carbs'])='{}'::jsonb
       and o.product->>'name'=f.name and o.product->>'brand' is not distinct from f.brand
       and o.product->>'barcode' is not distinct from f.barcode and o.product->>'basis'='grams'
       and o.product->'calories'=to_jsonb(f.calories) and o.product->'protein'=to_jsonb(f.protein)
       and o.product->'fat'=to_jsonb(f.fat) and o.product->'carbs'=to_jsonb(f.carbs))
     and strpos(lower((to_jsonb(f)-'created_by_user_id')::text),p_owner::text)=0 then 'scrub_shared_author'
   else 'review_required' end,
   'before',encode(sha256(convert_to(to_jsonb(f)::text,'UTF8')),'hex'),
   'preserve',encode(sha256(convert_to((to_jsonb(f)-'created_by_user_id'-'updated_at')::text,'UTF8')),'hex'))
   order by f.id) from public.foods f where f.created_by_user_id=p_owner),'[]'::jsonb),
 'aliases',coalesce((select jsonb_agg(jsonb_build_object(
   'id',a.id,'action',case
   when a.source='user' and a.verified is false and exists(
     select 1 from public.foods f where f.id=a.canonical_food_id and
      (f.source in ('core','brand') or (f.source='user' and f.created_by_user_id=p_owner))) then 'delete_personal'
   -- Global alias author provenance is not established by verified alone.
   -- Leave it blocked until independently approved in canonical review.
   else 'review_required' end,
   'before',encode(sha256(convert_to(to_jsonb(a)::text,'UTF8')),'hex'),
   'preserve',encode(sha256(convert_to((to_jsonb(a)-'created_by_user_id'-'updated_at')::text,'UTF8')),'hex'))
   order by a.id) from public.food_aliases a where a.created_by_user_id=p_owner),'[]'::jsonb))
$$;
revoke all on function potok_private_catalog_intake.account_catalog_erasure_manifest_v1(uuid) from public,anon,authenticated,service_role;

create or replace function potok_private_catalog_intake.account_catalog_erasure_apply_v1(
 p_owner uuid,p_closure_key uuid,p_manifest jsonb
) returns jsonb language plpgsql volatile security invoker set search_path='' as $$
declare
 approved text; plan_digest text; expected jsonb; x jsonb; recorded boolean;
 personal_foods uuid[]; personal_aliases uuid[]; shared_foods uuid[];
 actual_fk text[]; expected_fk text[]:=array[
 'potok_private_catalog_intake.product_offers_v1|published_food_id|public.foods|id|n',
 'public.favorite_products|canonical_food_id|public.foods|id|a',
 'public.food_alias_apply_audit|alias_id|public.food_aliases|id|n',
 'public.food_alias_apply_audit|canonical_food_id|public.foods|id|n',
 'public.food_aliases|canonical_food_id|public.foods|id|c',
 'public.food_diary_entries|canonical_food_id|public.foods|id|n',
 'public.food_missing_food_drafts|applied_food_id|public.foods|id|n',
 'public.food_search_events|selected_canonical_food_id|public.foods|id|n',
 'public.food_search_review_queue|applied_alias_id|public.food_aliases|id|n',
 'public.food_search_review_queue|suggested_canonical_food_id|public.foods|id|n',
 'public.foods|canonical_food_id|public.foods|id|n',
 'public.recipe_ingredients|food_id|public.foods|id|a'];
begin
 if p_owner is null or p_closure_key is null or jsonb_typeof(p_manifest) is distinct from 'object'
    or (p_manifest-array['foods','aliases'])<>'{}'::jsonb
    or jsonb_typeof(p_manifest->'foods') is distinct from 'array' or jsonb_typeof(p_manifest->'aliases') is distinct from 'array'
 then raise exception 'CATALOG_ERASURE_INVALID_MANIFEST';end if;
 if to_regprocedure('potok_closure.authorize_catalog_erasure_v1(uuid,uuid,text)') is null
    or to_regprocedure('potok_closure.record_catalog_erasure_v1(uuid,uuid,text)') is null
 then raise exception 'CATALOG_ERASURE_CANONICAL_COORDINATOR_REQUIRED';end if;
 plan_digest:=encode(sha256(convert_to(p_manifest::text,'UTF8')),'hex');
 -- Authorization hook must lock canonical closure row, verify account and
 -- immutable digest; 'applied' only after trusted transactional receipt.
 execute 'select potok_closure.authorize_catalog_erasure_v1($1,$2,$3)' into approved using p_owner,p_closure_key,plan_digest;
 if approved is null or approved not in ('ready','applied') then raise exception 'CATALOG_ERASURE_NOT_AUTHORIZED';end if;
 perform set_config('lock_timeout','2s',true);
 -- Stabilize DDL without blocking unrelated normal writes. Exact target row
 -- locks below block foreign-key references; the canonical fence must also
 -- cover all non-FK writers and JSON references.
 lock table potok_private_catalog_intake.product_offers_v1,public.foods,public.food_aliases,
 public.favorite_products,public.food_alias_apply_audit,public.food_diary_entries,
 public.food_missing_food_drafts,public.food_search_events,public.food_search_review_queue,
 public.recipe_ingredients,public.recipes in access share mode;
 select coalesce(array_agg(t.edge order by t.edge),'{}') into actual_fk from (
  select n.nspname||'.'||c.relname||'|'||
   coalesce((select string_agg(a.attname,',' order by i.ord) from unnest(k.conkey) with ordinality i(num,ord)
     join pg_attribute a on a.attrelid=c.oid and a.attnum=i.num),'')||'|'||
   pn.nspname||'.'||p.relname||'|'||
   coalesce((select string_agg(a.attname,',' order by i.ord) from unnest(k.confkey) with ordinality i(num,ord)
     join pg_attribute a on a.attrelid=p.oid and a.attnum=i.num),'')||'|'||k.confdeltype::text as edge
  from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace
  join pg_class p on p.oid=k.confrelid join pg_namespace pn on pn.oid=p.relnamespace
  where k.contype='f' and k.confrelid in ('public.foods'::regclass,'public.food_aliases'::regclass)
 ) t;
 if actual_fk is distinct from (select array_agg(v order by v) from unnest(expected_fk) v) then raise exception 'CATALOG_ERASURE_FK_DRIFT';end if;
 for x in select value from jsonb_array_elements(p_manifest->'foods') union all select value from jsonb_array_elements(p_manifest->'aliases') loop
  if jsonb_typeof(x) is distinct from 'object' or (x-array['id','action','before','preserve'])<>'{}'::jsonb
    or coalesce(x->>'id','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    or coalesce(x->>'before','') !~ '^[a-f0-9]{64}$' or coalesce(x->>'preserve','') !~ '^[a-f0-9]{64}$'
    or coalesce(x->>'action','') not in ('scrub_shared_author','delete_personal')
  then raise exception 'CATALOG_ERASURE_REVIEW_REQUIRED';end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(p_manifest->'foods' ) item group by item->>'id' having count(*)>1)
 or exists(select 1 from jsonb_array_elements(p_manifest->'aliases' ) item group by item->>'id' having count(*)>1)
 or exists(select 1 from jsonb_array_elements(p_manifest->'aliases') item where item->>'action'<>'delete_personal')
 then raise exception 'CATALOG_ERASURE_DUPLICATE_OR_UNREVIEWED_ID';end if;
 select coalesce(array_agg((i->>'id')::uuid) filter(where i->>'action'='delete_personal'),'{}'),
 coalesce(array_agg((i->>'id')::uuid) filter(where i->>'action'='scrub_shared_author'),'{}')
 into personal_foods,shared_foods from jsonb_array_elements(p_manifest->'foods') i;
 select coalesce(array_agg((i->>'id')::uuid),'{}') into personal_aliases from jsonb_array_elements(p_manifest->'aliases') i;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'CATALOG_ERASURE_ISOLATION_REQUIRED';end if;
 -- Same order as admin publication: offer, food row, alias row. No global
 -- table-write lock. A short lock timeout fails closed on contention.
 perform 1 from potok_private_catalog_intake.product_offers_v1 where published_food_id=any(personal_foods||shared_foods) order by fingerprint for update;
 perform 1 from public.foods where id=any(personal_foods||shared_foods) or created_by_user_id=p_owner order by id for update;
 perform 1 from public.food_aliases where id=any(personal_aliases) or created_by_user_id=p_owner order by id for update;
 if approved='ready' then
  expected:=potok_private_catalog_intake.account_catalog_erasure_manifest_v1(p_owner);
  if expected is distinct from p_manifest then raise exception 'CATALOG_ERASURE_MANIFEST_DRIFT';end if;
  -- Any unresolved reference (including same owner's history) must be
  -- handled explicitly by prior canonical owner cleanup. Never use cascade
  -- or nulling to change other owner's histories.
  if exists(select 1 from public.foods where canonical_food_id=any(personal_foods) and not(id=any(personal_foods)))
  or exists(select 1 from public.food_aliases where canonical_food_id=any(personal_foods) and not(id=any(personal_aliases)))
  or exists(select 1 from public.favorite_products where canonical_food_id=any(personal_foods))
  or exists(select 1 from public.food_diary_entries where canonical_food_id=any(personal_foods))
  or exists(select 1 from public.recipe_ingredients where food_id=any(personal_foods))
  or exists(select 1 from public.food_search_events where selected_canonical_food_id=any(personal_foods))
  or exists(select 1 from public.food_alias_apply_audit where canonical_food_id=any(personal_foods) or alias_id=any(personal_aliases))
  or exists(select 1 from public.food_search_review_queue where suggested_canonical_food_id=any(personal_foods) or applied_alias_id=any(personal_aliases))
  or exists(select 1 from public.food_missing_food_drafts where applied_food_id=any(personal_foods))
  or exists(select 1 from potok_private_catalog_intake.product_offers_v1 where published_food_id=any(personal_foods))
  or exists(select 1 from public.recipes r cross join unnest(personal_foods) p where strpos(lower(r.ingredients::text),p::text)>0)
  then raise exception 'CATALOG_ERASURE_LINKED_REFERENCE_REVIEW';end if;
  delete from public.food_aliases where id=any(personal_aliases) and created_by_user_id=p_owner and source='user' and verified is false;
  delete from public.foods where id=any(personal_foods) and created_by_user_id=p_owner and source='user' and verified is false;
  -- Author only; no scope, ID, nutrient, source, visibility or link changes.
  update public.foods set created_by_user_id=null where id=any(shared_foods) and created_by_user_id=p_owner;
 end if;
 if exists(select 1 from public.foods where created_by_user_id=p_owner or id=any(personal_foods))
 or exists(select 1 from public.food_aliases where created_by_user_id=p_owner or id=any(personal_aliases))
 or exists(select 1 from jsonb_array_elements(p_manifest->'foods') i where i->>'action'='scrub_shared_author'
   and not exists(select 1 from public.foods f where f.id=(i->>'id')::uuid and f.created_by_user_id is null
    and encode(sha256(convert_to((to_jsonb(f)-'created_by_user_id'-'updated_at')::text,'UTF8')),'hex')=i->>'preserve'))
 then raise exception 'CATALOG_ERASURE_READBACK_FAILED';end if;
 if approved='ready' then
  execute 'select potok_closure.record_catalog_erasure_v1($1,$2,$3)' into recorded using p_owner,p_closure_key,plan_digest;
  if recorded is distinct from true then raise exception 'CATALOG_ERASURE_RECEIPT_REQUIRED';end if;
 end if;
 return jsonb_build_object('status','catalog_scope_verified','planDigest',plan_digest,
 'personalFoods',cardinality(personal_foods),'personalAliases',cardinality(personal_aliases),
 'sharedFoods',cardinality(shared_foods),'completedErasure',false);
end $$;
revoke all on function potok_private_catalog_intake.account_catalog_erasure_apply_v1(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
commit;
