import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {planStagingStorageProbe} from './staging-storage-session-probe-plan.mjs';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const id=n=>'b9910000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),B=id(2),C=id(3),SA=id(4),SB=id(5),SC=id(6),run=id(7);
const projectId='ozidryfvhkcbtpnulakq';
const canonical=readFileSync(new URL('./private-storage-closure-canonical-fixture.sql',import.meta.url),'utf8');
test('requires fixed new identities, exact test project and bounded expiry',()=>{
 const now=Date.now(),args={projectId,run,a:A,b:B,expiresAt:now+600_000,now};
 const p=planStagingStorageProbe(args);
 assert.equal(p.hostedActivationAllowed,false);assert.equal(p.fullErasureVerified,false);
 for(const bad of [{projectId:'dtsdnhbcwpbfrhcazqkb'},{a:B},{expiresAt:now-1},{expiresAt:now+3600_000},{run:'invalid'}])assert.throws(()=>planStagingStorageProbe({...args,...bad}),/invalid_scoped_probe/);
 assert.doesNotMatch(p.sql,/retirement_fences_v1/);assert.match(p.sql,/PROBE_IDENTITIES_ALREADY_EXIST/);
 assert.doesNotMatch(p.cleanup,/cascade/i);
});
test('real local Postgres test-only policy denies revoked A session, B and existing C unchanged, exact cleanup',{skip:!PGlite},async()=>{
 const p=planStagingStorageProbe({projectId,run,a:A,b:B,expiresAt:Date.now()+600_000});
 const db=new PGlite();
 try{
  await db.exec(`
   create role anon;create role authenticated;create role service_role;
   create schema auth;create schema storage;create schema potok_closure;create schema potok_food_evidence;
   create table auth.users(id uuid primary key,is_anonymous boolean not null,banned_until timestamptz,deleted_at timestamptz);
   create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id),not_after timestamptz);
   create table potok_closure.accounts_v1(account_id uuid primary key,state text not null,revision bigint not null default 1);
   create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('fixture.claims',true),'')::jsonb$$;
   create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
   `+canonical+`
   create table storage.objects(id serial primary key,bucket_id text not null,name text not null);
   alter table storage.objects enable row level security;
   grant usage on schema storage,auth to authenticated;
   grant select,insert,update,delete on storage.objects to authenticated;
   grant usage on sequence storage.objects_id_seq to authenticated;
   create policy own_fixture on storage.objects to authenticated using (name like 'user/'||auth.uid()::text||'/%') with check (name like 'user/'||auth.uid()::text||'/%');
   `);
  await db.query("insert into auth.users values($1,false,null,null)",[C]);await db.query("insert into auth.sessions values($1,$2,null)",[SC,C]);
  await db.exec(p.sql);
  for(const [a,s] of [[A,SA],[B,SB]]){await db.query("insert into auth.users values($1,false,null,null)",[a]);await db.query("insert into auth.sessions values($1,$2,null)",[s,a]);await db.query("insert into potok_closure.accounts_v1 values($1,'ACTIVE',1)",[a]);}
  const bind=async(a,s)=>{await db.query("select set_config('fixture.claims',$1,false)",[JSON.stringify({sub:a,session_id:s,exp:4102444800,role:'authenticated'})]);await db.exec('set role authenticated');};
  const root=()=>db.exec('reset role');
  const put=(a,tag)=>db.query("insert into storage.objects(bucket_id,name) values('measurements-photos',$1)",['user/'+a+'/'+tag]);
  const count=async()=>Number((await db.query('select count(*) n from storage.objects')).rows[0].n);
  for(const [a,s] of [[A,SA],[B,SB],[C,SC]]){await bind(a,s);await put(a,'initial');assert.equal(await count(),1);await root();}
  await db.query('delete from auth.sessions where user_id=$1',[A]);
  await bind(A,SA);assert.equal(await count(),0);await assert.rejects(put(A,'stale'),/row-level security/);await root();
  for(const [a,s] of [[B,SB],[C,SC]]){await bind(a,s);assert.equal(await count(),1);await put(a,'continued');assert.equal(await count(),2);await root();}
  await db.exec(p.cleanup);
  assert.equal((await db.query("select count(*) n from pg_policies where policyname like 'storage_probe_%'")).rows[0].n,0);
  assert.equal((await db.query("select count(*) n from pg_policies where policyname='own_fixture'")).rows[0].n,1);
 }finally{await db.close();}
});
