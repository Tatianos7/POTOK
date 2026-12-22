import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {draftOneReviewedRegistration,STAGING_PROJECT} from './staging-reviewed-registration-plan.mjs';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const definitions=readFileSync(new URL('./staging-registration-review-fixture.sql',import.meta.url),'utf8');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',C='33333333-3333-4333-8333-333333333333',PERMIT='44444444-4444-4444-8444-444444444444', CREATED='2026-09-10 12:15:20.765019+00';
async function fixture(){
 const db=new PGlite();
 await db.exec(`
 create schema auth;create schema potok_closure;
 create table auth.users(id uuid primary key, created_at timestamptz, is_anonymous boolean,banned_until timestamptz,deleted_at timestamptz);
 create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id));
 create table potok_closure.accounts_v1(account_id uuid primary key references auth.users(id) on delete restrict,state text not null check(state in ('ACTIVE','CLOSING')),revision bigint not null default 1,closure_key uuid,check((state='ACTIVE' and closure_key is null) or (state='CLOSING' and closure_key is not null)));
 create table potok_closure.registration_permits_v1(permit_id uuid primary key,account_id uuid not null references auth.users(id) on delete restrict,expected_created_at timestamptz not null check(isfinite(expected_created_at)),reviewed_source_sha256 text not null check(reviewed_source_sha256 ~ '^[a-f0-9]{64}$'),expires_at timestamptz not null check(isfinite(expires_at)));
 create table potok_closure.registration_records_v1(account_id uuid primary key references auth.users(id) on delete restrict,origin text not null,auth_created_at timestamptz not null check(isfinite(auth_created_at)),permit_id uuid unique references potok_closure.registration_permits_v1(permit_id) on delete restrict,check((origin='NEW_AUTH_INSERT' and permit_id is null) or(origin='REVIEWED_EXISTING' and permit_id is not null)));
 create table test_diary(account_id uuid not null references auth.users(id),data text not null);
 insert into auth.users values ('${A}','${CREATED}',false,null,null),('${B}','2026-01-01',false,null,null);
 insert into potok_closure.registration_records_v1 values('${B}','NEW_AUTH_INSERT','2026-01-01',null);
 insert into potok_closure.accounts_v1(account_id,state) values('${B}','ACTIVE');
 insert into auth.sessions values('${C}','${A}');
 insert into test_diary values('${A}','synthetic A diary'),('${B}','synthetic B diary');
 `);
 await db.exec(definitions);
 await db.exec(`
 create trigger immutable_registration_permit_v1 before delete or update or truncate on potok_closure.registration_permits_v1 for each statement execute function potok_closure.reject_registration_mutation_v1();
 create trigger immutable_registration_record_v1 before delete or update or truncate on potok_closure.registration_records_v1 for each statement execute function potok_closure.reject_registration_mutation_v1();
 create constraint trigger registration_commit_v1 after insert on potok_closure.registration_records_v1 deferrable initially deferred for each row execute function potok_closure.registration_commit_v1();
 `);
 const reviewedFunctionSHA256=(await db.query("select encode(sha256(convert_to(pg_get_functiondef('potok_closure.register_reviewed_existing_v1(uuid)'::regprocedure),'UTF8')),'hex') as h")).rows[0].h;
 const spec={projectId:STAGING_PROJECT,candidate:{accountId:A,expectedCreatedAt:CREATED,nonanonymous:true,banned:false,providerDeleted:false,priorPermits:0,missingBoth:true},permitId:PERMIT,reviewedFunctionSHA256,approvalId:'Sentinel_'+'a'.repeat(32)};
 const count=async()=>Number((await db.query('select count(*) n from potok_closure.registration_records_v1')).rows[0].n);
 const run=async(spec2=spec)=>{const p=draftOneReviewedRegistration(spec2);try{await db.exec(p.sql)}catch(e){try{await db.exec('rollback')}catch{};throw e;}return p;};
 return {db,spec,count,run};
}
test('exact canonical legacy registration preserves Auth, sessions, diary and other registered account',{skip:!PGlite},async()=>{const f=await fixture();try{
 assert.equal(await f.count(),1);
 const p=await f.run();
 assert.equal(p.hostedActivationAllowed,false);assert.equal(await f.count(),2);
 const r=(await f.db.query('select state,revision,closure_key from potok_closure.accounts_v1 where account_id=$1',[A])).rows[0];
 assert.equal(r.state,'ACTIVE');assert.equal(Number(r.revision),1);assert.equal(r.closure_key,null);
 const entry=(await f.db.query('select origin,permit_id from potok_closure.registration_records_v1 where account_id=$1',[A])).rows[0];assert.deepEqual(entry,{origin:'REVIEWED_EXISTING',permit_id:PERMIT});
 assert.deepEqual((await f.db.query('select * from test_diary order by account_id')).rows,[{account_id:A,data:'synthetic A diary'},{account_id:B,data:'synthetic B diary'}]);
 assert.equal((await f.db.query('select count(*) n from auth.sessions')).rows[0].n,1);
 assert.equal((await f.db.query('select count(*) n from auth.users')).rows[0].n,2);
 await assert.rejects(f.run(),/REGISTRATION_INVENTORY_CHANGED/);assert.equal(await f.count(),2);
 }finally{await f.db.close()}});
test('wrong creation timestamp or banned/deleted provider identity leaves registration unchanged',{skip:!PGlite},async()=>{const f=await fixture();try{
 await assert.rejects(f.run({...f.spec,candidate:{...f.spec.candidate,expectedCreatedAt:'2026-09-10 12:15:20.765000+00'}}),/REVIEWED_AUTH_BINDING_CHANGED/);
 await f.db.query("update auth.users set banned_until=now()+interval '1 hour' where id=$1",[A]);await assert.rejects(f.run(),/REVIEWED_AUTH_BINDING_CHANGED/);
 await f.db.query("update auth.users set banned_until=null,deleted_at=now() where id=$1",[A]);await assert.rejects(f.run(),/REVIEWED_AUTH_BINDING_CHANGED/);
 assert.equal(await f.count(),1);
 assert.equal((await f.db.query('select count(*) n from potok_closure.registration_permits_v1')).rows[0].n,0);
 }finally{await f.db.close()}});
test('new unregistered account or existing permit blocks reviewed single-account transaction',{skip:!PGlite},async()=>{const f=await fixture();try{
 await f.db.query("insert into auth.users values($1,'2026-01-01',false,null,null)",[C]);await assert.rejects(f.run(),/REGISTRATION_INVENTORY_CHANGED/);
 await f.db.query('delete from auth.users where id=$1',[C]);
 await f.db.query("insert into potok_closure.registration_permits_v1 values($1,$2,$3,$4,now()+interval '5 mins')",[PERMIT,A,CREATED,'b'.repeat(64)]);
 await assert.rejects(f.run(),/REGISTRATION_INVENTORY_CHANGED/);assert.equal(await f.count(),1);
 }finally{await f.db.close()}});
test('changed canonical function or non-Staging/uncertain review cannot write',{skip:!PGlite},async()=>{const f=await fixture();try{
 await assert.rejects(f.run({...f.spec,reviewedFunctionSHA256:'0'.repeat(64)}),/REGISTRATION_FUNCTION_CHANGED/);
 assert.throws(()=>draftOneReviewedRegistration({...f.spec,projectId:'production'}),/staging_only/);
 assert.throws(()=>draftOneReviewedRegistration({...f.spec,candidate:{...f.spec.candidate,missingBoth:false}}),/unreviewed_candidate/);
 assert.throws(()=>draftOneReviewedRegistration({...f.spec,approvalId:'synthetic'}),/external_review_binding/);
 assert.equal(await f.count(),1);
 }finally{await f.db.close()}});
