/** Read-only, privileged operator inventory: synthetic local/staging accounts only.
 * Never expose via API. Counts are not proof of erasure or backup cleanup. */
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const STAGING = 'ozidryfvhkcbtpnulakq';
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const OWNERS = new Set(['account_id','user_id','owner_id','id_user','owner','owner_user_id','created_by_user_id','created_by_account_id','created_by','submitted_by_user_id','submitted_by']);
const REFERENCES = new Set(['actor_id','actor_user_id','assignee_id','author_id','reviewer_id','admin_id','reviewed_by','updated_by_user_id','deleted_by_user_id','approved_by_user_id','published_by_user_id','modified_by_user_id']);
const COLUMN_SQL = `select n.nspname as schema_name, c.relname as table_name,
 a.attname as column_name, t.typname as type_name
 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 join pg_catalog.pg_attribute a on a.attrelid=c.oid join pg_catalog.pg_type t on t.oid=a.atttypid
 where (n.nspname in ('public','auth','storage') or left(n.nspname,6)='potok_')
 and c.relkind in ('r','p') and not c.relispartition and a.attnum>0 and not a.attisdropped
 order by 1,2,a.attnum`;
const FK_SQL = `select src_ns.nspname as child_schema, src.relname as child_table,
 dst_ns.nspname as parent_schema,dst.relname as parent_table,
 array_agg(sa.attname::text order by sk.ord) as child_columns,
 array_agg(da.attname::text order by sk.ord) as parent_columns
 from pg_catalog.pg_constraint fk join pg_catalog.pg_class src on src.oid=fk.conrelid
 join pg_catalog.pg_namespace src_ns on src_ns.oid=src.relnamespace
 join pg_catalog.pg_class dst on dst.oid=fk.confrelid
 join pg_catalog.pg_namespace dst_ns on dst_ns.oid=dst.relnamespace
 cross join lateral unnest(fk.conkey) with ordinality as sk(num,ord)
 join lateral unnest(fk.confkey) with ordinality as dk(num,ord) on dk.ord=sk.ord
 join pg_catalog.pg_attribute sa on sa.attrelid=src.oid and sa.attnum=sk.num
 join pg_catalog.pg_attribute da on da.attrelid=dst.oid and da.attnum=dk.num
 where fk.contype='f' group by 1,2,3,4,fk.oid order by 1,2,3,4,5,6`;
const key = (schema, table) => JSON.stringify([schema,table]);
const q = s => '"' + s.replaceAll('"','""') + '"';
const qualified = r => q(r.schema) + '.' + q(r.table);
const display = r => r.schema+'.'+r.table;
const ref = (a,c) => a+'.'+q(c);
const typed = t => ['uuid','text','varchar','bpchar'].includes(t);
const or = xs => xs.length ? 'coalesce(('+xs.join(' OR ')+'), false)' : 'false';
const match = (a,c) => c.type==='uuid' ? ref(a,c.name)+' = ($1::text)::uuid' : 'lower('+ref(a,c.name)+') = $1::text';

export function validateLifecycleTarget(connection, environment, accountId) {
 if(!UUID.test(accountId)) throw Error('An exact synthetic account UUID is required.');
 let url; try { url = new URL(connection); } catch { throw Error('A dedicated PostgreSQL connection URL is required.'); }
 if(!['postgres:','postgresql:'].includes(url.protocol)||url.search||url.hash) throw Error('Invalid database protocol or URL overrides.');
 const db=url.pathname.slice(1);
 if(environment==='local') {
  if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||!/^potok_lifecycle_[a-z0-9_]+$/.test(db))
   throw Error('Local mode requires a dedicated loopback potok_lifecycle_* database.');
 } else if(environment==='staging') {
  if(url.hostname!=='db.'+STAGING+'.supabase.co'||db!=='postgres') throw Error('Only the approved POTOK staging direct endpoint is allowed.');
 } else throw Error('Only local or staging inventory is supported.');
 return {ssl:environment==='staging'?{rejectUnauthorized:true}:false};
}
function buildPlan(columns, foreignKeys, limits) {
 const relations=new Map();
 for(const x of columns) {
  const k=key(x.schema_name,x.table_name);
  if(!relations.has(k)) relations.set(k,{key:k,schema:x.schema_name,table:x.table_name,columns:new Map(),direct:[],owner:[],linked:[],unknown:[]});
  const r=relations.get(k), c={name:x.column_name,type:x.type_name};
  r.columns.set(c.name,c);
  const own=OWNERS.has(c.name)||(r.schema==='auth'&&r.table==='users'&&c.name==='id'), reference=REFERENCES.has(c.name);
  if(typed(c.type)&&(own||reference)) {r.direct.push(c); if(own)r.owner.push(c);}
  else if(own||reference||(c.type==='uuid'&&/(?:user|account|owner|actor)/.test(c.name)&&!/(?:operation|provenance|attestation|revision|selection|goal)_id$/.test(c.name)))r.unknown.push(c.name);
 }
 const auth=relations.get(key('auth','users'));
 if(!auth?.owner.some(c=>c.name==='id'&&c.type==='uuid')) throw Error('Missing authoritative auth.users UUID identity; inventory is incomplete.');
 const storage=relations.get(key('storage','objects'));
 const storageScopeAvailable=Boolean(storage?.columns.has('name')&&storage?.columns.has('bucket_id')&&storage.direct.some(c=>['owner','owner_id'].includes(c.name)));
 const children=new Map(), outside=[];
 for(const fk of foreignKeys) {
  const parent=relations.get(key(fk.parent_schema,fk.parent_table)), child=relations.get(key(fk.child_schema,fk.child_table));
  if(!parent||!child){if(parent)outside.push(display(parent)+' -> '+fk.child_schema+'.'+fk.child_table);continue;}
  const edge={parent,child,parentCols:fk.parent_columns,childCols:fk.child_columns};
  if(!Array.isArray(edge.childCols)||!Array.isArray(edge.parentCols)||!edge.childCols.length||edge.childCols.length!==edge.parentCols.length||
    edge.childCols.some(c=>!child.columns.has(c))||edge.parentCols.some(c=>!parent.columns.has(c))) throw Error('Unexpected foreign-key metadata; inventory incomplete.');
  if(parent===auth&&edge.parentCols.length===1&&edge.parentCols[0]==='id') {
   const col=child.columns.get(edge.childCols[0]);
   if(typed(col.type)&&!child.direct.some(c=>c.name===col.name)) {
    child.direct.push(col);if(!OWNERS.has(col.name)&&!REFERENCES.has(col.name)&&!child.unknown.includes(col.name))child.unknown.push(col.name);
   }
  }
  if(!children.has(parent.key))children.set(parent.key,[]);children.get(parent.key).push(edge);
 }
 let totalPaths=0,truncated=false;
 function expand(root,current,outward,visited) {
  for(const edge of children.get(current.key)??[]) {
   if(visited.has(edge.child.key)){truncated=true;continue;}
   if(outward.length>=(limits.maxDepth??4)||totalPaths>=(limits.maxPaths??1500)||edge.child.linked.length>=64){truncated=true;continue;}
   const path=[edge,...outward];edge.child.linked.push({path,root});totalPaths++;
   expand(root,edge.child,path,new Set([...visited,edge.child.key]));
  }
 }
 // Auth FKs (including assignee/actor) counted directly. Do not follow
 // other people's records merely because a staff account is referenced.
 for(const root of relations.values())if(root!==auth&&root.owner.length)expand(root,root,[],new Set([root.key]));
 return {relations,storageScopeAvailable,truncated,unknownAccountLikeColumns:[...relations.values()].flatMap(r=>r.unknown.map(column=>({relation:display(r),column}))),outOfScopeForeignKeys:[...new Set(outside)].sort()};
}
function pathPredicate({path,root}) {
 function next(i,a) {
  if(i===path.length)return or(root.owner.map(c=>match(a,c)));
  const e=path[i], parent='p'+i, joins=e.childCols.map((c,j)=>ref(a,c)+' = '+ref(parent,e.parentCols[j])).join(' AND ');
  return 'exists (select 1 from '+qualified(e.parent)+' '+parent+' where '+joins+' and '+next(i+1,parent)+')';
 }
 return next(0,'t');
}
function storagePath(r) {
 return r.schema==='storage'&&r.table==='objects'&&r.columns.has('name') ?
  "(lower(split_part(t.\"name\", '/', 1)) = $1::text) OR (lower(split_part(t.\"name\", '/', 1)) = 'user' and lower(split_part(t.\"name\", '/', 2)) = $1::text)" : null;
}
function count(x) {
 const n=Number(x);
 if(typeof x!=='string'||!/^\d+$/.test(x)||!Number.isSafeInteger(n)||n<0)throw Error('Invalid inventory count; no completion claim allowed.');
 return n;
}
export async function inspectAccountLifecycle(client, accountId, limits={}) {
 if(!UUID.test(accountId))throw Error('An exact synthetic account UUID is required.');
 const uuid=accountId.toLowerCase();
 await client.query('begin isolation level repeatable read read only');
 try {
  await client.query("set local statement_timeout = '4s'");
  await client.query("set local lock_timeout = '1s'");
  await client.query('set local row_security = off'); // RLS must fail, not hide rows.
  const columns=(await client.query(COLUMN_SQL)).rows, foreignKeys=(await client.query(FK_SQL)).rows;
  const plan=buildPlan(columns,foreignKeys,limits), relations=[];
  for(const r of plan.relations.values()) {
   if(!r.direct.length&&!r.linked.length&&!storagePath(r))continue;
   const direct=or([...r.direct.map(c=>match('t',c)),...[storagePath(r)].filter(Boolean)]), linked=or(r.linked.map(pathPredicate));
   const sql='select count(*) filter (where '+direct+')::text as direct_count, count(*) filter (where not '+direct+' and '+linked+')::text as linked_only_count from '+qualified(r)+' t where '+direct+' or '+linked;
   const rows=(await client.query(sql,[uuid])).rows;
   if(rows.length!==1)throw Error('Unexpected inventory result.');
   relations.push({relation:display(r),directMatches:count(rows[0].direct_count),linkedOnlyMatches:count(rows[0].linked_only_count)});
  }
  let storageByBucket=[];
  if(plan.storageScopeAvailable) {
   const r=plan.relations.get(key('storage','objects')), predicate=or([...r.direct.map(c=>match('t',c)),storagePath(r)]);
   storageByBucket=(await client.query('select bucket_id,count(*)::text as matches from storage.objects t where '+predicate+' group by bucket_id order by bucket_id',[uuid])).rows.map(r=>({bucket:r.bucket_id,metadataMatches:count(r.matches)}));
  }
  const totals=relations.reduce((a,r)=>({directMatches:a.directMatches+r.directMatches,linkedOnlyMatches:a.linkedOnlyMatches+r.linkedOnlyMatches}),{directMatches:0,linkedOnlyMatches:0});
  const coverageIncomplete=plan.truncated||!plan.storageScopeAvailable||plan.unknownAccountLikeColumns.length>0||plan.outOfScopeForeignKeys.length>0;
  return {status:totals.directMatches+totals.linkedOnlyMatches>0?'linked_records_found':coverageIncomplete?'coverage_review_required':'no_matches_in_inspected_sql_scope',
   completedErasure:false,scope:'sql_metadata_only',inspectedRelations:relations.length,
   metadataFingerprint:createHash('sha256').update(JSON.stringify([columns,foreignKeys])).digest('hex'),
   totals,relations,storageByBucket,coverageIncomplete,truncatedForeignKeyPaths:plan.truncated,storageMetadataAvailable:plan.storageScopeAvailable,
   unknownAccountLikeColumns:plan.unknownAccountLikeColumns,outOfScopeForeignKeys:plan.outOfScopeForeignKeys,
   requiresSeparateVerification:['identity_and_authorization','write_fence_and_sessions','unlinked_legacy_or_json_identifiers','storage_api_objects_and_old_signed_urls','device_and_offline_caches','email_and_provider_logs','backup_retention_and_isolated_restore_replay','retention_policy_and_shared_catalog_records']};
 } finally {await client.query('rollback');}
}
async function main() {
 if(process.env.POTOK_LIFECYCLE_AUTHORIZED_SYNTHETIC!=='yes')throw Error('Explicit synthetic authorization required.');
 const environment=process.env.POTOK_LIFECYCLE_TARGET,connectionString=process.env.POTOK_LIFECYCLE_DB_URL,accountId=process.env.POTOK_LIFECYCLE_SYNTHETIC_UUID;
 const options=validateLifecycleTarget(connectionString,environment,accountId);
 const {Client}=await import('pg');
 const db=new Client({connectionString,...options,application_name:'potok-lifecycle-readonly'});
 await db.connect();
 try {
  const report=await inspectAccountLifecycle(db,accountId);
  console.log(JSON.stringify(report,null,2));
  if(report.coverageIncomplete||report.status!=='no_matches_in_inspected_sql_scope')process.exitCode=2;
 }finally{await db.end();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 main().catch(()=>{console.error('Lifecycle inventory aborted; no completion claim. Check the authorized synthetic target and database access privately.');process.exitCode=1;});
