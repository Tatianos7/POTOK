import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {planMeasurementGatewayProbe} from './staging-measurement-gateway-probe-plan.mjs';
import {makeMeasurementGatewayProbePackage} from './staging-measurement-gateway-probe-package.mjs';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const id=n=>'b9910000-0000-4000-8000-'+String(n).padStart(12,'0');
const run=id(1),A=id(2),B=id(3),C=id(4),SA=id(5),SB=id(6),SC=id(7),AA=id(8),AB=id(9),AC=id(10);
const now=Date.now(),args={projectId:'ozidryfvhkcbtpnulakq',run,a:A,b:B,assetA:AA,assetB:AB,now,expiresAt:now+600000};
const canonical=readFileSync(new URL('./private-storage-closure-canonical-fixture.sql',import.meta.url),'utf8');
test('one exact plan includes bounded resolver, 8 policies, same UUIDs and exact cleanup, no global grant',async()=>{
 const p=planMeasurementGatewayProbe(args);assert.match(p.sql,/PROBE_ASSETS_ALREADY_EXIST/);assert.match(p.sql,/measurement_probe_grant_/);assert.equal((p.sql.match(/create policy /g)||[]).length,8);assert.equal((p.cleanup.match(/drop policy /g)||[]).length,8);assert.doesNotMatch(p.cleanup,/cascade/i);
 assert.throws(()=>planMeasurementGatewayProbe({...args,assetA:B}),/invalid_gateway_probe_scope/);
 let i=1;const bundle=await makeMeasurementGatewayProbePackage({now,idFactory:()=>id(i++),tokenFactory:()=>('a'.repeat(64))});
 assert.equal(bundle.metadata.action,'auth-gateway');assert.equal(bundle.metadata.a,bundle.plan.a);assert.equal(bundle.metadata.assetA,bundle.plan.assetA);assert.equal(bundle.deployment.verify_jwt,true);assert.ok(bundle.deployment.files.every(f=>!f.content.includes(bundle.operatorToken)));
});
for(const s3Diagnostic of [false,true])test('actual Postgres scoped gateway migration preserves C and original policies, grants only active A/B, denies direct REST and gates S3='+s3Diagnostic,{skip:!PGlite},async()=>{
 const db=new PGlite(),p=planMeasurementGatewayProbe({...args,s3Diagnostic});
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
 create table public.measurement_photo_assets(id uuid primary key,user_id uuid,day date,slot text,storage_path text,thumb_path text);
 create table public.measurement_photo_retirements(user_id uuid,object_path text);
 create table storage.objects(id uuid primary key,name text,bucket_id text,owner uuid,owner_id text,version text,updated_at timestamptz,metadata jsonb);
 grant usage on schema storage,auth to authenticated;
 grant select,insert,update,delete on storage.objects to authenticated;
 alter table storage.objects enable row level security;
 create policy own_fixture on storage.objects to authenticated using (name like 'user/'||auth.uid()::text||'/%') with check (name like 'user/'||auth.uid()::text||'/%');
 create function storage.operation() returns text language sql stable as $$select current_setting('storage.operation',true)$$;
 create function storage.allow_any_operation(expected_operations text[]) returns boolean language sql stable as $$select coalesce(replace(storage.operation(),'storage.','')=any(array(select replace(x,'storage.','') from unnest(expected_operations) x)),false)$$;
 create function storage.allow_only_operation(expected_operation text) returns boolean language sql stable as $$select storage.allow_any_operation(array[expected_operation])$$;
 `);
 const create=async(a,s,asset,file)=>{const path='user/'+a+'/measurements/2026-12-22/v2/main_1_'+run+'.jpg';await db.query("insert into auth.users values($1,false,null,null)",[a]);await db.query("insert into auth.sessions values($1,$2,null)",[s,a]);await db.query("insert into potok_closure.accounts_v1 values($1,'ACTIVE',1)",[a]);await db.query("insert into public.measurement_photo_assets values($1,$2,'2026-12-22','main_1',$3,null)",[asset,a,path]);await db.query("insert into storage.objects values($1,$2,'measurements-photos',$3::uuid,$3::uuid::text,'v1',now(),$4)",[file,path,a,JSON.stringify({size:4,mimetype:'image/jpeg',eTag:'a'.repeat(32)})]);};
 await create(C,SC,AC,id(11));await db.exec(p.sql);await create(A,SA,AA,id(12));await create(B,SB,AB,id(13));
 const call=async(owner,session,asset)=>(await db.query('select public.'+p.rpc+'($1,$2,$3,$4,$5) g',[owner,session,4102444800,asset,'original'])).rows[0].g;
 const bind=async(a,s)=>{await db.query("select set_config('fixture.claims',$1,false)",[JSON.stringify({sub:a,session_id:s,exp:4102444800,role:'authenticated'})]);await db.exec('set role authenticated');};
 const set=op=>db.query("select set_config('storage.operation',$1,false)",[op]);
 const count=async()=>Number((await db.query('select count(*) n from storage.objects')).rows[0].n);
 await db.exec('set role service_role');assert.ok(await call(A,SA,AA));assert.ok(await call(B,SB,AB));assert.equal(await call(A,SA,AB),null);assert.equal(await call(C,SC,AC),null);await db.exec('reset role');
 await bind(A,SA);await set('storage.object.get_authenticated');assert.equal(await count(),0);await set('storage.object.sign');assert.equal(await count(),0);await set('storage.object.list');assert.equal(await count(),1);await set('storage.s3.object.get');assert.equal(await count(),s3Diagnostic?1:0);await db.exec('reset role');
 await bind(C,SC);await set('storage.object.get_authenticated');assert.equal(await count(),1);await db.exec('reset role');
 await db.query('delete from auth.sessions where id=$1',[SA]);await bind(A,SA);await set('storage.s3.object.get');assert.equal(await count(),0);await db.exec('reset role');await db.exec('set role service_role');assert.equal(await call(A,SA,AA),null);assert.ok(await call(B,SB,AB));await db.exec('reset role');
 await db.exec(p.cleanup);assert.equal((await db.query("select count(*) n from pg_policies where policyname='own_fixture'")).rows[0].n,1);
 }finally{await db.close();}
});
test('concrete gateway hooks bind exact synthetic asset rows and avoid deleting unrelated metadata',async()=>{
 const {createGatewayProbeHooks}=await import('./staging-measurement-gateway-hooks.mjs');
 const rows=new Map(),fixedPath='user/'+A+'/measurements/2026-12-22/v2/main_1_'+run+'.jpg',jpeg=new Uint8Array([255,216,255,217]);
 let sessionActive=true;const seen=[];
 const config={...args};
 const service={from(table){
  assert.equal(table,'measurement_photo_assets');let filters={};
  return {select(){return {eq(k,v){assert.equal(k,'id');return {maybeSingle:async()=>({data:rows.get(v)??null,error:null})}}}},
   insert:async row=>{rows.set(row.id,row);return {error:null}},
   delete(){const query={eq(k,v){filters[k]=v;return query},then(resolve){const row=rows.get(filters.id);if(row&&Object.keys(filters).every(k=>row[k]===filters[k]))rows.delete(filters.id);seen.push(filters);resolve({error:null});}};return query;}
  };
 },rpc:async(name,params)=>{assert.match(name,/measurement_probe_grant_/);return {error:null,data:sessionActive&&params.p_owner===A&&params.p_asset===AA?{bucket:'measurements-photos',path:fixedPath,objectId:id(15),version:'v1',updatedAt:'2026-12-22T00:00:00Z',bytes:4,etag:'a'.repeat(32)}:null}}};
 const user={auth:{getClaims:async()=>({data:{claims:{sub:A,session_id:SA,role:'authenticated',exp:4102444800}},error:null})}};
 const hooks=createGatewayProbeHooks(config,{origin:'https://ozidryfvhkcbtpnulakq.supabase.co',serviceKey:'service-key',anonKey:'anon-key',now:()=>now,clientFactory:(_,key)=>key==='service-key'?service:user,
 fetchImpl:async(url,init)=>{if(url.pathname.includes('/sign/'))return new Response(JSON.stringify({statusCode:'404',message:'Object not found'}),{status:400,headers:{'content-type':'application/json'}});
 assert.equal(init.headers.Authorization,'Bearer service-key');return new Response(jpeg,{headers:{'content-type':'image/jpeg',etag:'"'+('a'.repeat(32))+'"','content-length':'4'}})}});
 rows.set(AC,{id:AC,user_id:C,storage_path:'unrelated'});
 await hooks.createAsset('A',fixedPath);assert.equal((await hooks.read('A','aaaaaaaa.aaaaaaaa.aaaaaaaa',jpeg)).present,true);assert.equal((await hooks.read('B','aaaaaaaa.aaaaaaaa.aaaaaaaa',jpeg)).denied,true);
 assert.equal((await hooks.signDirect('A','aaaaaaaa.aaaaaaaa.aaaaaaaa',fixedPath)).denied,true);
 sessionActive=false;assert.equal((await hooks.read('A','aaaaaaaa.aaaaaaaa.aaaaaaaa',jpeg)).denied,true);
 assert.equal(await hooks.cleanupAssets(),true);assert.ok(rows.has(AC));assert.equal(rows.has(AA),false);assert.deepEqual(seen,[{id:AA,user_id:A,storage_path:fixedPath}]);
});
