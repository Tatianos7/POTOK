import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const draft=readFileSync(new URL('../../supabase/migration_drafts/20261222_private_storage_closure_session_candidate_v1.sql',import.meta.url),'utf8');
const uuid=n=>'99100000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=uuid(1),B=uuid(2),C=uuid(3),SA=uuid(4),SB=uuid(5),SC=uuid(6);
const future=4102444800; // 2100 fixed synthetic JWT exp.
const buckets=['measurements-photos','recipe-photos','user-exercise-media'];
const path=(owner,bucket,suffix='base')=>bucket==='user-exercise-media'?owner+'/'+suffix:'user/'+owner+'/'+suffix;
async function fixture(){
 const db=new PGlite();
 await db.exec(`
 create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create schema storage;create schema potok_closure;
 create table auth.users(id uuid primary key,is_anonymous boolean not null,banned_until timestamptz);
 create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id),not_after timestamptz);
 create table potok_closure.accounts_v1(account_id uuid primary key,state text not null,revision bigint not null default 1);
 create table potok_closure.retirement_fences_v1(account_id uuid primary key);
 create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('fixture.claims',true),'')::jsonb$$;
 create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
 -- Fixture models actual reviewed canonical assert_active lock and state check.
 -- Its execution and permissions are not evidence of provider runtime.
 create function potok_closure.assert_active_v1() returns bigint language plpgsql set search_path='pg_catalog' as $$declare actor uuid:=auth.uid();v potok_closure.accounts_v1%rowtype;begin
  if current_setting('transaction_isolation')<>'read committed' then raise exception 'READ_COMMITTED_TRANSACTION_REQUIRED' using errcode='25000';end if;
  perform pg_advisory_xact_lock(hashtextextended('potok-entitlement-v2:'||actor::text||':admin',0));
  if not exists(select 1 from auth.sessions s where s.user_id=actor and s.id=(auth.jwt()->>'session_id')::uuid) then raise exception 'LIVE_AUTH_SESSION_REQUIRED' using errcode='42501';end if;
  perform pg_advisory_xact_lock(hashtextextended('potok-closure-v1:'||actor::text,0));select * into v from potok_closure.accounts_v1 where account_id=actor for update;
  if not found or v.state<>'ACTIVE' then raise exception 'ACCOUNT_NOT_ACTIVE' using errcode='42501';end if;return v.revision;end$$;
 create table storage.objects(id serial primary key,bucket_id text not null,name text not null,payload text not null default 'fixture');
 alter table storage.objects enable row level security;
 grant usage on schema storage,auth to anon,authenticated,service_role;
 grant select,insert,update,delete on storage.objects to anon,authenticated,service_role;
 grant usage on sequence storage.objects_id_seq to anon,authenticated,service_role;
 -- Deliberately leave potok_closure schema usage and all private tables ungranted.
 revoke all on schema potok_closure from public,anon,authenticated,service_role;
 revoke all on function potok_closure.assert_active_v1() from public,anon,authenticated,service_role;
 -- Representative existing path ownership checks compose with restrictive policies.
 create policy existing_owner on storage.objects to authenticated using (name like 'user/'||auth.uid()::text||'/%' or name like auth.uid()::text||'/%') with check (name like 'user/'||auth.uid()::text||'/%' or name like auth.uid()::text||'/%');
 create policy legacy_all_anon_fixture on storage.objects to anon using(true) with check(true);
 create policy existing_other on storage.objects to authenticated using(bucket_id='other') with check (bucket_id='other');
 insert into auth.users values ('${A}',false,null),('${B}',false,null),('${C}',false,null);
 insert into auth.sessions values ('${SA}','${A}',null),('${SB}','${B}',null),('${SC}','${C}',null);
 insert into potok_closure.accounts_v1 values ('${A}','ACTIVE',1),('${B}','ACTIVE',1);
 `);
 for(const owner of [A,B,C])for(const bucket of buckets)await db.query('insert into storage.objects(bucket_id,name) values($1,$2)',[bucket,path(owner,bucket)]);
 await db.query("insert into storage.objects(bucket_id,name) values('other','public')");
 await db.exec(draft);
 const bind=async(owner,session,exp=future,role='authenticated')=>{
  await db.query("select set_config('fixture.claims',$1,false)",[JSON.stringify({sub:owner,session_id:session,exp,role})]);
  await db.exec('set role '+role);
 };
 const root=()=>db.exec('reset role');
 const count=async()=>Number((await db.query("select count(*) n from storage.objects where bucket_id<>'other'")).rows[0].n);
 const visible=async()=>Number((await db.query('select count(*) n from storage.objects')).rows[0].n);
 const insert=async(owner,bucket,tag)=>db.query('insert into storage.objects(bucket_id,name) values($1,$2)',[bucket,path(owner,bucket,tag)]);
 return {db,bind,root,count,visible,insert};
}
test('real PostgreSQL RLS private bucket access composes with existing ownership, all three buckets, no schema usage granted', {skip:!PGlite},async()=>{
 const f=await fixture();try{
  const {rows:[priv]}=await f.db.query("select has_schema_privilege('authenticated','potok_closure','USAGE') u,has_function_privilege('authenticated','potok_closure.private_storage_read_allowed_v1()','EXECUTE') e,has_function_privilege('anon','potok_closure.private_storage_read_allowed_v1()','EXECUTE') anon_e,has_function_privilege('service_role','potok_closure.private_storage_write_allowed_v1()','EXECUTE') svc_e");
  assert.deepEqual(priv,{u:false,e:true,anon_e:false,svc_e:false});
  await f.bind(A,SA);assert.equal(await f.count(),3);
  for(const bucket of buckets)await f.insert(A,bucket,'new');
  assert.equal(await f.count(),6);
  await assert.rejects(f.insert(B,buckets[0],'foreign'),/row-level security/);
  const updated=await f.db.query("update storage.objects set payload='changed' where bucket_id<>'other' returning id");assert.equal(updated.rows.length,6);
  await f.root();await f.bind(B,SB);assert.equal(await f.count(),3);
 }finally{await f.db.close();}
});
test('revoked session with unexpired JWT prevents reads, uploads, changes and deletes; other owner unchanged', {skip:!PGlite},async()=>{
 const f=await fixture();try{
  await f.db.query('delete from auth.sessions where id=$1',[SA]);
  await f.bind(A,SA);assert.equal(await f.count(),0);assert.equal(await f.visible(),1);
  for(const bucket of buckets)await assert.rejects(f.insert(A,bucket,'stale'),/row-level security/);
  assert.equal((await f.db.query("update storage.objects set payload='bad' where bucket_id<>'other' returning id")).rows.length,0);
  assert.equal((await f.db.query("delete from storage.objects where bucket_id<>'other' returning id")).rows.length,0);
  await f.root();await f.bind(B,SB);assert.equal(await f.count(),3);await f.insert(B,buckets[0],'normal');
 }finally{await f.db.close();}
});
test('freeze, surviving tombstone and missing canonical registration fail closed even with a live session', {skip:!PGlite},async()=>{
 const f=await fixture();try{
  await f.db.query("update potok_closure.accounts_v1 set state='CLOSING' where account_id=$1",[A]);await f.db.query("insert into potok_closure.retirement_fences_v1 values($1)",[A]);
  await f.bind(A,SA);assert.equal(await f.count(),0);await assert.rejects(f.insert(A,buckets[0],'frozen'),/row-level security/);
  await f.root();await f.db.query("update potok_closure.accounts_v1 set state='ACTIVE' where account_id=$1",[A]);
  await f.bind(A,SA);assert.equal(await f.count(),0);await assert.rejects(f.insert(A,buckets[1],'retained-fence'),/row-level security/);
  await f.root();await f.bind(C,SC);assert.equal(await f.count(),0);await assert.rejects(f.insert(C,buckets[0],'legacy-unregistered'),/row-level security/);
  await f.root();await f.bind(B,SB);assert.equal(await f.count(),3);
 }finally{await f.db.close();}
});
test('malformed/foreign session, expired JWT and banned user fail closed; read-only transaction can read active account', {skip:!PGlite},async()=>{
 const f=await fixture();try{
  for(const [sid,exp] of [['not-a-uuid',future],[SB,future],[SA,1]]){
   await f.bind(A,sid,exp);assert.equal(await f.count(),0);await f.root();
  }
  await f.db.query("update auth.sessions set not_after=now()-interval '1 minute' where id=$1",[SA]);
  await f.bind(A,SA);assert.equal(await f.count(),0);await f.root();
  await f.db.query("update auth.users set banned_until=now()+interval '1 hour' where id=$1",[B]);
  await f.bind(B,SB);assert.equal(await f.count(),0);await f.root();
  await f.db.query("update auth.users set banned_until=null where id=$1",[B]);
  await f.bind(B,SB);await f.db.exec('begin read only');try{assert.equal(await f.count(),3);}finally{await f.db.exec('rollback');}
  await f.db.exec('begin isolation level repeatable read');try{assert.equal(await f.count(),0);}finally{await f.db.exec('rollback');}
 }finally{await f.db.close();}
});
test('anon denied even with legacy permissive grant; service-role RLS bypass is deliberately not represented as secured', {skip:!PGlite},async()=>{
 const f=await fixture();try{
  await f.bind(A,SA,future,'anon');assert.equal(await f.count(),0);assert.equal(await f.visible(),1);await f.root();
  await f.db.exec('set role service_role');assert.equal(await f.count(),9);
  // No direct provider metadata mutation; RLS-bypass is an explicit unresolved
  // service-role write path and not a completed account-erasure proof.
 }finally{await f.db.close();}
});
