import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const id=n=>`f1a3700${n}-0000-4000-8000-00000000000${n}`;
const [A,B,SA,SB,C,K,Shared,Personal,Entry]=[1,2,3,4,5,6,7,8,9].map(id);
const sha='a'.repeat(64),wrong='b'.repeat(64);
async function fixture(){
 const db=new PGlite();await db.exec(await readFile(new URL('./account-erasure-bounded-fixture.sql',import.meta.url),'utf8'));
 await db.exec(`
  insert into auth_fixture.users values('${A}'),('${B}');
  insert into auth_fixture.sessions values('${SA}','${A}',now()+interval '1 hour'),('${SB}','${B}',now()+interval '1 hour');
  insert into closure_fixture.accounts(account_id,state) values('${A}','ACTIVE'),('${B}','ACTIVE');
  insert into closure_fixture.cases values('${C}','${A}',null),('00000000-0000-4000-8000-000000000099','${B}','${A}');
  insert into account_fixture.profiles values('${A}','A private'),('${B}','B private');
  insert into account_fixture.foods values('${Shared}','${A}','shared'),('${Personal}','${A}','personal');
  insert into account_fixture.diary values('${B}','${Entry}','${Shared}',500),('${A}','00000000-0000-4000-8000-000000000011','${Personal}',300);
  insert into account_fixture.recipes values('${A}','00000000-0000-4000-8000-000000000012','A recipe'),('${B}','00000000-0000-4000-8000-000000000013','B recipe');
  insert into account_fixture.ingredients values('00000000-0000-4000-8000-000000000012','${A}','00000000-0000-4000-8000-000000000014','A ingredient'),('00000000-0000-4000-8000-000000000013','${B}','00000000-0000-4000-8000-000000000015','B ingredient');
 `);
 for(const table of ['diary','recipes','ingredients','profiles','outbox'])await db.exec(`create trigger fixture_guard before insert or update or delete on account_fixture.${table} for each row execute function closure_fixture.guard_owned_row()`);
 return db;
}
async function actor(db,who,session){await db.exec(`reset role;set role fixture_authenticated;select set_config('fixture.claim.sub','${who}',false),set_config('fixture.claim.session','${session}',false)`);}
async function role(db,name){await db.exec(`reset role;set role ${name};select set_config('fixture.claim.sub','',false),set_config('fixture.claim.session','',false)`);}
async function closeBegin(db){
 await actor(db,A,SA);await db.query('select closure_fixture.confirm_owner($1,$2,$3)',[C,K,sha]);
 await role(db,'fixture_operator');await db.query('select closure_fixture.begin_approved($1,$2,$3)',[C,A,K]);
}
test('real isolated PostgreSQL: confirmed support owner, atomic session fencing, exact bounded erasure and foreign preservation',{skip:!PGlite},async()=>{
 const db=await fixture();try{
  await role(db,'fixture_operator');await assert.rejects(db.query('select closure_fixture.begin_approved($1,$2,$3)',[C,A,K]),/CONFIRMATION_REQUIRED/);
  await actor(db,B,SB);await assert.rejects(db.query('select closure_fixture.confirm_owner($1,$2,$3)',[C,K,sha]),/CASE_OWNER_MISMATCH/);
  await actor(db,A,SA);await assert.rejects(db.query('select closure_fixture.begin_approved($1,$2,$3)',[C,A,K]),/permission denied/);
  await db.query('select account_fixture.definer_write($1,$2)',['00000000-0000-4000-8000-000000000016','normal']);
  await closeBegin(db);await db.query('select closure_fixture.begin_approved($1,$2,$3)',[C,A,K]); // idempotent
  await db.exec('reset role');
  assert.deepEqual((await db.query('select state,revision from closure_fixture.accounts where account_id=$1',[A])).rows,[{state:'CLOSING',revision:2}]);
  assert.equal((await db.query('select count(*)::int as c from auth_fixture.sessions where user_id=$1',[A])).rows[0].c,0);
  assert.equal((await db.query('select count(*)::int as c from auth_fixture.sessions where user_id=$1',[B])).rows[0].c,1);
  // A stale token's claims are still present but no write is allowed.
  await actor(db,A,SA);await assert.rejects(db.query('insert into account_fixture.diary values($1,$2,$3,10)',[A,'00000000-0000-4000-8000-000000000019',Shared]),/ACCOUNT_NOT_ACTIVE/);
  await assert.rejects(db.query('select account_fixture.definer_write($1,$2)',['00000000-0000-4000-8000-000000000018','stale']),/ACCOUNT_NOT_ACTIVE/);
  await role(db,'fixture_worker');await assert.rejects(db.query('select account_fixture.worker_write($1,$2,$3)',[A,'00000000-0000-4000-8000-000000000017','retry']),/ACCOUNT_NOT_ACTIVE/);
  await actor(db,B,SB);await db.query('update account_fixture.diary set nutrients_snapshot=501 where id=$1',[Entry]);
  await role(db,'fixture_operator');await assert.rejects(db.query('select closure_fixture.erase_bounded($1,$2)',[A,K]),/ERASURE_GATE_REQUIRED/);
  await assert.rejects(db.query('select closure_fixture.record_synthetic_storage_proof($1,$2,$3)',[K,2,wrong]),/STORAGE_PROOF_MISMATCH/);
  await db.query('select closure_fixture.record_synthetic_storage_proof($1,$2,$3)',[K,2,sha]);
  await db.query('select closure_fixture.erase_bounded($1,$2)',[A,K]);await db.query('select closure_fixture.erase_bounded($1,$2)',[A,K]); // idempotent
  await db.exec('reset role');
  assert.deepEqual((await db.query('select id from auth_fixture.users order by id')).rows,[{id:B}]);
  assert.deepEqual((await db.query('select id,source from account_fixture.foods')).rows,[{id:Shared,source:'shared'}]);
  assert.deepEqual((await db.query('select user_id,nutrients_snapshot from account_fixture.diary')).rows,[{user_id:B,nutrients_snapshot:501}]);
  for(const name of ['profiles','recipes','ingredients'])assert.deepEqual((await db.query(`select user_id from account_fixture.${name}`)).rows,[{user_id:B}]);
  assert.equal((await db.query('select count(*)::int as c from account_fixture.outbox')).rows[0].c,0);
  assert.equal((await db.query('select state from closure_fixture.accounts where account_id=$1',[A])).rows[0].state,'TEST_CLOSED');
  assert.equal((await db.query('select count(*)::int as c from closure_fixture.cases where owner_id=$1',[B])).rows[0].c,1);
 }finally{await db.close();}
});
test('real isolated PostgreSQL: foreign private product reference aborts atomically, zero owned rows removed',{skip:!PGlite},async()=>{
 const db=await fixture();try{
  await actor(db,B,SB);await db.query('insert into account_fixture.diary values($1,$2,$3,500)',[B,'00000000-0000-4000-8000-000000000031',Personal]);
  await closeBegin(db);await db.query('select closure_fixture.record_synthetic_storage_proof($1,$2,$3)',[K,2,sha]);
  await assert.rejects(db.query('select closure_fixture.erase_bounded($1,$2)',[A,K]),/FOREIGN_REFERENCE_REVIEW_REQUIRED/);
  await db.exec('reset role');assert.equal((await db.query('select count(*)::int as c from auth_fixture.users')).rows[0].c,2);
  assert.equal((await db.query('select count(*)::int as c from account_fixture.recipes')).rows[0].c,2);
  assert.equal((await db.query('select state from closure_fixture.accounts where account_id=$1',[A])).rows[0].state,'CLOSING');
 }finally{await db.close();}
});
