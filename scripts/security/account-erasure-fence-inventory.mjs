/** Operator metadata-only preflight for a future closure write fence.
 * A catalog inventory is not proof of fencing. In particular JWT revocation,
 * private definer RPCs and background worker paths require actual execution
 * tests and review. This module NEVER installs triggers or changes a role. */
import {createHash} from 'node:crypto';
const scope="(n.nspname in ('public','auth','storage') or left(n.nspname,6)='potok_')";
const RELATIONS=`select n.nspname::text as schema_name, c.relname::text as relation_name,
 c.relkind::text as relation_kind, c.relrowsecurity, c.relforcerowsecurity,
 pg_catalog.has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE') as auth_write,
 pg_catalog.has_any_column_privilege('authenticated',c.oid,'INSERT,UPDATE') as auth_column_write,
 pg_catalog.has_table_privilege('anon',c.oid,'INSERT,UPDATE,DELETE') as anon_write,
 pg_catalog.has_any_column_privilege('anon',c.oid,'INSERT,UPDATE') as anon_column_write,
 pg_catalog.has_table_privilege('service_role',c.oid,'INSERT,UPDATE,DELETE') as service_write,
 md5(coalesce(c.relacl::text,'')) as relation_acl_hash,
 (select md5(coalesce(string_agg(a.attname||':'||a.atttypid::text||':'||a.attnotnull::text||':'||coalesce(a.attacl::text,''),',' order by a.attnum),'')) from pg_catalog.pg_attribute a where a.attrelid=c.oid and a.attnum>0 and not a.attisdropped) as columns_hash,
 (select md5(coalesce(string_agg(pg_catalog.pg_get_constraintdef(z.oid),',' order by z.conname),'')) from pg_catalog.pg_constraint z where z.conrelid=c.oid) as constraints_hash,
 (select md5(coalesce(string_agg(p.polname||':'||p.polcmd::text||':'||p.polpermissive::text||':'||p.polroles::text||':'||coalesce(pg_catalog.pg_get_expr(p.polqual,p.polrelid),'')||':'||coalesce(pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid),''),',' order by p.polname),'')) from pg_catalog.pg_policy p where p.polrelid=c.oid) as rls_policy_hash,
 (select md5(coalesce(string_agg(t.tgenabled::text||':'||pg_catalog.pg_get_triggerdef(t.oid),',' order by t.tgname),'')) from pg_catalog.pg_trigger t where t.tgrelid=c.oid and not t.tgisinternal) as triggers_hash,
 case when c.relkind='v' then md5(pg_catalog.pg_get_viewdef(c.oid,true)) else null end as view_hash
 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 where ${scope} and c.relkind in ('r','p','v','f') and not c.relispartition order by 1,2`;
const FUNCTIONS=`select n.nspname::text as schema_name,p.proname::text as function_name,
 pg_catalog.pg_get_function_identity_arguments(p.oid) as arguments,
 p.prosecdef as security_definer,p.provolatile::text as volatility,
 pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') as auth_execute,
 pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
 pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE') as service_execute,
 md5(pg_catalog.pg_get_functiondef(p.oid)||':'||p.proowner::text||':'||coalesce(p.proacl::text,'')||':'||coalesce(p.proconfig::text,'')) as definition_hash
 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
 where ${scope} and p.prokind in ('f','p')
 and not exists(select 1 from pg_catalog.pg_depend d where d.classid='pg_catalog.pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
 order by 1,2,3`;
export async function inspectAccountClosureWriteSurface(client){
 await client.query('begin isolation level repeatable read read only');
 try{
  await client.query("set local statement_timeout = '8s'");
  await client.query('set local search_path = pg_catalog');
  const relations=(await client.query(RELATIONS)).rows, functions=(await client.query(FUNCTIONS)).rows;
  if(!relations.some(x=>x.schema_name==='auth'&&x.relation_name==='users')||
     !relations.some(x=>x.schema_name==='storage'&&x.relation_name==='objects'))throw Error('closure_authoritative_schema_missing');
  const fingerprint=createHash('sha256').update(JSON.stringify([relations,functions])).digest('hex');
  return {
   status:'closure_fence_review_required',completeWriteFenceVerified:false,
   fingerprint,relationCount:relations.length,functionCount:functions.length,
   relations,functions,
   requiresSeparateRuntimeEvidence:['verified_subject_and_support_confirmation','canonical_registered_closure_state','direct_rls_mutation_and_storage_api_coverage','old_jwt_and_revoked_session_rejection','definer_rpc_and_private_write_paths','service_role_and_background_workers','inflight_transaction_fence_and_recreation_after_close','auth_provider_endpoints_and_refresh_revocation','restore_tombstone_and_device_outbox_replay'],
  };
 }finally{await client.query('rollback');}
}
