/** Read-only closure review; no account rows and no SQL mutation. */
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
export const manifest = JSON.parse(await readFile(new URL('./account-erasure-schema-manifest.json',import.meta.url),'utf8'));
export const relationMetadataSql = `select n.nspname||'.'||c.relname as name,c.relkind::text as kind,
 array_agg(a.attname||':'||t.typname order by a.attnum) as columns
 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace
 join pg_catalog.pg_attribute a on a.attrelid=c.oid join pg_catalog.pg_type t on t.oid=a.atttypid
 where (n.nspname in ('public','auth','storage') or left(n.nspname,6)='potok_') and
 c.relkind in ('r','p','v','m','f') and a.attnum>0 and not a.attisdropped
 group by 1,2 order by 1,2`;
const allowed=['direct_owner_candidate','linked_owner_candidate','provider_review','undecided'];
export function compareClosureSchema(actual, baseline=manifest) {
 const expected=new Map(), actualMap=new Map();
 for(const x of baseline.relations){
  if(expected.has(x.name)||!allowed.includes(x.classification)||!Array.isArray(x.columns))throw Error('invalid_manifest');
  expected.set(x.name,x);
 }
 for(const x of expected.values()){
  if(x.classification==='direct_owner_candidate'&&!x.columns.includes(x.owner+':uuid'))throw Error('invalid_owner_column');
  if(x.classification==='linked_owner_candidate'){
   if(!Array.isArray(x.link)||x.link.length!==3)throw Error('invalid_owner_link');
   const [key,parent,pkey]=x.link,p=expected.get(parent);
   if(!x.columns.includes(key+':uuid')||!p||p.classification!=='direct_owner_candidate'||!p.columns.includes(pkey+':uuid'))throw Error('invalid_owner_link');
  }
 }
 for(const x of actual){
  if(actualMap.has(x.name)||!Array.isArray(x.columns)||typeof x.kind!=='string')throw Error('invalid_actual_metadata');
  actualMap.set(x.name,x);
 }
 const added=[...actualMap.keys()].filter(x=>!expected.has(x));
 const missing=[...expected.keys()].filter(x=>!actualMap.has(x));
 const changed=[...expected.values()].filter(x=>actualMap.has(x.name)&&(x.kind!==actualMap.get(x.name).kind||JSON.stringify(x.columns)!==JSON.stringify(actualMap.get(x.name).columns))).map(x=>x.name);
 const blockers=[...expected.values()].filter(x=>!['direct_owner_candidate','linked_owner_candidate'].includes(x.classification)).map(x=>x.name);
 return {status:added.length||missing.length||changed.length?'schema_drift_blocked':'schema_inventory_matches_review_needed',
   completeWriteFenceVerified:false,completedErasure:false,added,missing,changed,blockers,
   candidateRelations:[...expected.values()].filter(x=>!blockers.includes(x.name)).map(x=>x.name),
   observedFingerprint:createHash('sha256').update(JSON.stringify([...actualMap.values()].map(({name,kind,columns})=>({name,kind,columns})).sort((a,b)=>a.name.localeCompare(b.name)))).digest('hex')};
}
export async function inspectClosureSchema(client) {
 await client.query('begin isolation level repeatable read read only');
 try{
  await client.query("set local statement_timeout = '8s'");
  await client.query('set local search_path = pg_catalog');
  return compareClosureSchema((await client.query(relationMetadataSql)).rows);
 }finally{await client.query('rollback');}
}

/** Heuristic source inventory: all literal and dynamic .from/.rpc/.storage.from
 * calls are reported, even reads. It cannot certify JS aliases or SQL/HTTP
 * dynamic dispatch; those require independent code and runtime review. */
export function scanClosureSourceCalls(files){
 const found=[];
 for(const {path,content} of files){
  if(typeof path!=='string'||typeof content!=='string')throw Error('invalid_source_file');
  const matcher=/(?:\.\s*(storage\s*\.\s*from|from|rpc)\s*\(\s*)(?:(['"])([a-zA-Z0-9_]+)\2|(`)([a-zA-Z0-9_]+)\4)?/g;
  for(const x of content.matchAll(matcher)){
   const api=x[1].replace(/\s/g,''),name=x[3]??x[5]??null;
   const line=content.slice(0,x.index).split('\n').length;
   found.push({path,line,api,name});
  }
 }
 const tables=new Map(manifest.relations.map(x=>[x.name,x.classification]));
 const annotated=found.map(x=>({...x,review:x.name===null?'dynamic_call_review':x.api==='rpc'?'rpc_body_review':x.api==='storage.from'?'storage_api_review':tables.get('public.'+x.name)??'unresolved_literal_review'}));
 return {status:'source_path_review_required',completeWriteFenceVerified:false,calls:annotated,
  counts:Object.fromEntries([...new Set(annotated.map(x=>x.review))].sort().map(k=>[k,annotated.filter(x=>x.review===k).length]))};
}
