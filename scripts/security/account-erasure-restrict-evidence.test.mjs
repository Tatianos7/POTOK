import test from 'node:test';
import assert from 'node:assert/strict';
import {stagingRestrictManifest as manifest,evaluateStagingRestrictReadback,restrictCountsSql,restrictMetadataSql} from './account-erasure-restrict-evidence.mjs';
import {authRestrictReview} from './account-erasure-durable-rehearsal.mjs';
const a='12000000-0000-4000-8000-000000000001',b='12000000-0000-4000-8000-000000000002';
const fixture=()=>({accountId:a,expectedAccountId:a,metadata:manifest.map(x=>({...x,definition:`FOREIGN KEY (${x.ownerColumn}) REFERENCES auth.users(id)${x.deleteAction==='r'?' ON DELETE RESTRICT':''}`})),counts:manifest.map(x=>({relation:x.relation,remaining:'0'}))});
test('exact Staging FK inventory: 17 fixed parameterized owner-count queries, no mutation',()=>{
 assert.deepEqual(manifest.map(x=>x.relation).sort(),[...authRestrictReview.staging].sort());
 assert.equal((restrictCountsSql.match(/\$1::uuid/g)||[]).length,17);
 assert.equal((restrictCountsSql.match(/\bselect\b/g)||[]).length,17);
 assert.ok(!/\b(delete|update|insert|truncate|alter|drop)\b/i.test(restrictCountsSql));
 assert.match(restrictMetadataSql,/confdeltype in \('a','r'\)/);
 const r=evaluateStagingRestrictReadback(fixture());assert.equal(r.zeroRestrictReferences,true);assert.equal(r.hostedActivationAllowed,false);
});
test('any remaining FK blocks: never convert approved shared catalog rule into event retention or auth cleanup',()=>{
 for(const item of manifest){const f=fixture();f.counts.find(x=>x.relation===item.relation).remaining='1';const r=evaluateStagingRestrictReadback(f);assert.equal(r.zeroRestrictReferences,false);assert.equal(r.reason,'canonical_cleanup_required');assert.deepEqual(r.remaining,[{relation:item.relation,review:item.review}]);}
});
test('owner substitution, extra/missing/changed/duplicate constraints and missing/malformed counts all block',()=>{
 const changes=[f=>f.accountId=b,f=>f.metadata.pop(),f=>f.metadata.push({...f.metadata[0]}),f=>f.metadata[0].constraint='changed',f=>f.metadata[0].definition='FOREIGN KEY (actor_id) REFERENCES auth.users(id)',f=>f.metadata[0].deleteAction='a',f=>f.counts.pop(),f=>f.counts[0].remaining=0,f=>f.counts[0].remaining='NaN',f=>f.counts[0].remaining='-1',f=>f.counts[0].remaining='00',f=>f.counts[0].relation=f.counts[1].relation];
 for(const change of changes){const f=fixture();change(f);assert.equal(evaluateStagingRestrictReadback(f).zeroRestrictReferences,false);}
});

const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
test('two-account PostgreSQL exact FK readback, actual RESTRICT, owner scope and drift',{skip:!PGlite},async()=>{
 const db=new PGlite();
 try{
  await db.exec("create schema auth;create table auth.users(id uuid primary key);");
  await db.query("insert into auth.users values($1),($2)",[a,b]);
  for(const schema of new Set(manifest.map(x=>x.relation.split('.')[0])))if(schema!=='public') await db.exec("create schema "+schema);
  for(const x of manifest){
   await db.exec(`create table ${x.relation}(id int primary key,${x.ownerColumn} uuid not null constraint ${x.constraint} references auth.users(id)${x.deleteAction==='r'?' on delete restrict':''});`);
   await db.query(`insert into ${x.relation} values(1,$1),(2,$2)`,[a,b]);
  }
  const metadata=(await db.query(restrictMetadataSql)).rows;
  const read=async owner=>evaluateStagingRestrictReadback({accountId:owner,expectedAccountId:owner,metadata,counts:(await db.query(restrictCountsSql,[owner])).rows});
  assert.equal((await read(a)).remaining.length,17);
  await assert.rejects(db.query('delete from auth.users where id=$1',[a]),/foreign key/);
  // Only test tables in disposable DB. Hosted cleanup is not implemented.
  for(const x of manifest)await db.query(`delete from ${x.relation} where ${x.ownerColumn}=$1`,[a]);
  assert.equal((await read(a)).zeroRestrictReferences,true);
  assert.equal((await read(b)).remaining.length,17);
  await db.query('delete from auth.users where id=$1',[a]);
  assert.deepEqual((await db.query('select id from auth.users')).rows,[{id:b}]);
  await db.exec('create table public.extra_ref(id uuid references auth.users(id));');
  const drift=evaluateStagingRestrictReadback({accountId:a,expectedAccountId:a,metadata:(await db.query(restrictMetadataSql)).rows,counts:(await db.query(restrictCountsSql,[a])).rows});
  assert.equal(drift.reason,'restrict_schema_drift');
 }finally{await db.close();}
});
