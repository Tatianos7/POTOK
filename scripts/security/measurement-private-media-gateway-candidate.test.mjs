import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createMeasurementMediaCandidate,createStagingMeasurementMediaPorts} from './measurement-private-media-gateway-candidate.mjs';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const id=n=>'b9910000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),B=id(2),SA=id(3),SB=id(4),ASSET=id(5),OTHER=id(6),FILE=id(7);
const expiry=4102444800,now=()=>Date.parse('2026-12-22T05:00:00Z');
const path='user/'+A+'/measurements/2026-12-22/v2/main_1_'+FILE+'.jpg';
const grant={bucket:'measurements-photos',path,objectId:FILE,version:'v1',updatedAt:'2026-12-22T00:00:00+00',bytes:4,etag:'a'.repeat(32)};
const serve=(options={})=>{
 let calls={verify:0,grant:0,read:0};
 const handler=createMeasurementMediaCandidate({
  verifyClaims:async()=>{calls.verify++;return options.claims===null?null:options.claims??{role:'authenticated',sub:A,session_id:SA,exp:expiry}},
  authorize:async a=>{calls.grant++;assert.deepEqual(a,{owner:A,session:SA,exp:expiry,asset:ASSET,variant:'original'});return options.noGrant?null:options.revoked&&calls.grant>1?null:options.replaced&&calls.grant>1?{...grant,version:'v2'}:options.foreign?{...grant,path:path.replace(A,B)}:grant},
  readTrustedObject:async g=>{calls.read++;assert.deepEqual(g,grant);return options.badMedia?new Blob(['<html>'],{type:'image/jpeg'}):new Blob([new Uint8Array([255,216,255,217])],{type:'image/jpeg'})}
 },{now});
 const request=(body={assetId:ASSET,variant:'original'},method='POST',auth='Bearer aaaaaaaa.aaaaaaaa.aaaaaaaa')=>new Request('https://staging.invalid/media',{method,headers:{Authorization:auth,'Content-Type':'application/json'},body:method==='POST'?JSON.stringify(body):undefined});
 return {handler,request,calls};
};
test('active owner receives actual bytes, never signed URL; response no-store',async()=>{
 const x=serve();const r=await x.handler(x.request());assert.equal(r.status,200);assert.equal(r.headers.get('cache-control'),'private, no-store, max-age=0, must-revalidate');assert.equal(r.headers.get('location'),null);assert.deepEqual(new Uint8Array(await r.arrayBuffer()),new Uint8Array([255,216,255,217]));assert.deepEqual(x.calls,{verify:1,grant:2,read:1});
});
test('unsigned, unknown, foreign or already revoked session cannot reach storage',async()=>{
 for(const option of [{claims:null},{claims:{role:'authenticated',sub:A,session_id:SA,exp:1}},{noGrant:true},{foreign:true}]){
  const x=serve(option),r=await x.handler(x.request());assert.ok([401,403].includes(r.status));assert.equal(x.calls.read,0);assert.equal((await r.arrayBuffer()).byteLength,0);
 }
});
test('revocation or replacement during read returns no payload; wrong content denied',async()=>{
 for(const option of [{revoked:true},{replaced:true},{badMedia:true}]){
  const x=serve(option),r=await x.handler(x.request());assert.ok([403,502].includes(r.status));assert.equal((await r.arrayBuffer()).byteLength,0);assert.equal(x.calls.read,1);
 }
});
test('client cannot nominate another owner, URL, path, bucket or arbitrary operation',async()=>{
 const x=serve();for(const extra of [{userId:B},{path:'fake'},{bucket:'recipe-photos'},{url:'https://example.com'},{variant:'raw'}]){
  assert.equal((await x.handler(x.request({assetId:ASSET,variant:'original',...extra}))).status,400);
 }
 assert.equal((await x.handler(x.request({},'GET'))).status,400);assert.equal(x.calls.read,0);assert.equal(x.calls.grant,0);
});
const sql=readFileSync(new URL('../../supabase/migration_drafts/20261222_measurement_private_media_gateway_candidate_v1.sql',import.meta.url),'utf8');
const policy=readFileSync(new URL('../../supabase/migration_drafts/20261222_measurement_private_media_direct_route_candidate_v1.sql',import.meta.url),'utf8');
test('real local Postgres resolver requires live session, exact ownership, active asset and matching object; only service role can invoke',{skip:!PGlite},async()=>{
 const db=new PGlite();try{
 await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create schema auth;create schema storage;create schema potok_closure;
 create table auth.users(id uuid primary key,is_anonymous boolean not null,banned_until timestamptz,deleted_at timestamptz);
 create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
 create table potok_closure.accounts_v1(account_id uuid primary key,state text);
 create table public.measurement_photo_assets(id uuid primary key,user_id uuid,day date,slot text,storage_path text,thumb_path text);
 create table public.measurement_photo_retirements(user_id uuid,object_path text);
 create table storage.objects(id uuid primary key,name text,bucket_id text,owner uuid,owner_id text,version text,updated_at timestamptz,metadata jsonb);
 `);
 await db.exec(sql);
 await db.query("insert into auth.users values($1,false,null,null),($2,false,null,null)",[A,B]);await db.query("insert into auth.sessions values($1,$2,null),($3,$4,null)",[SA,A,SB,B]);await db.query("insert into potok_closure.accounts_v1 values($1,'ACTIVE'),($2,'ACTIVE')",[A,B]);
 await db.query("insert into public.measurement_photo_assets values($1,$2,'2026-12-22','main_1',$3,null),($4,$5,'2026-12-22','main_1',$3,null)",[ASSET,A,path,OTHER,B]);
 await db.query("insert into storage.objects values($1,$2,'measurements-photos',$3::uuid,$3::uuid::text,'v1',now(),$4)",[FILE,path,A,JSON.stringify({size:4,mimetype:'image/jpeg',eTag:'a'.repeat(32)})]);
 const call=async(owner=A,session=SA,asset=ASSET,variant='original')=>(await db.query("select public.measurement_private_media_read_grant_v1($1,$2,$3,$4,$5) g",[owner,session,expiry,asset,variant])).rows[0].g;
 for(const role of ['anon','authenticated']){await db.exec('set role '+role);await assert.rejects(call(),/permission denied/);await db.exec('reset role');}
 await db.exec('set role service_role');assert.equal((await call()).path,path);assert.equal(await call(B,SB,ASSET),null);assert.equal(await call(B,SB,OTHER),null);assert.equal(await call(A,SB),null);assert.equal(await call(A,SA,ASSET,'thumbnail'),null);
 await db.exec('reset role');await db.query("insert into public.measurement_photo_retirements values($1,$2)",[A,path]);assert.equal(await call(),null);await db.exec('delete from public.measurement_photo_retirements');
 await db.query("update storage.objects set owner_id=$1 where id=$2",[B,FILE]);assert.equal(await call(),null);await db.query("update storage.objects set owner_id=$1 where id=$2",[A,FILE]);
 await db.query("update potok_closure.accounts_v1 set state='CLOSING' where account_id=$1",[A]);assert.equal(await call(),null);await db.query("update potok_closure.accounts_v1 set state='ACTIVE' where account_id=$1",[A]);await db.query('delete from auth.sessions where id=$1',[SA]);assert.equal(await call(),null);
 }finally{await db.close();}
});
test('real local Postgres direct operation allowlist denies sign/download/transform and signed upload, retains ordinary metadata/write paths',{skip:!PGlite},async()=>{
 const db=new PGlite();try{
 await db.exec(`
 create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create schema potok_closure;
 create table auth.users(id uuid primary key,is_anonymous boolean not null,banned_until timestamptz,deleted_at timestamptz);
 create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz);
 create table potok_closure.accounts_v1(account_id uuid primary key,state text);
 create function auth.uid() returns uuid language sql stable as $$select '${A}'::uuid$$;
 create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('role','authenticated','sub','${A}','session_id','${SA}','exp',4102444800)$$;
 grant usage on schema auth to authenticated;
 create table public.measurement_photo_assets(id uuid,user_id uuid,storage_path text,thumb_path text);
 create table public.measurement_photo_retirements(user_id uuid,object_path text);
 create table public.measurement_photo_history(user_id uuid,photos jsonb);
 grant select,insert,update,delete on public.measurement_photo_assets,public.measurement_photo_history to authenticated;
 grant select on public.measurement_photo_retirements to authenticated;
 alter table public.measurement_photo_assets enable row level security;
 alter table public.measurement_photo_history enable row level security;
 create policy own_assets on public.measurement_photo_assets to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
 create policy own_history on public.measurement_photo_history to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
 insert into public.measurement_photo_history values('${A}','[]');
 insert into auth.users values('${A}',false,null,null);
 insert into auth.sessions values('${SA}','${A}',null);
 insert into potok_closure.accounts_v1 values('${A}','ACTIVE');
 insert into public.measurement_photo_assets values('${ASSET}','${A}','${path}',null);
 create schema storage;create table storage.objects(id serial primary key,bucket_id text not null,name text,owner uuid,owner_id text);
 grant usage on schema storage to anon,authenticated,service_role;
 grant select,insert,update,delete on storage.objects to anon,authenticated,service_role;
 grant usage on sequence storage.objects_id_seq to anon,authenticated,service_role;
 alter table storage.objects enable row level security;create policy existing on storage.objects to public using(true) with check(true);
 create function storage.operation() returns text language sql stable as $$select current_setting('storage.operation',true)$$;
 create function storage.allow_any_operation(expected_operations text[]) returns boolean language sql stable as $$select coalesce(replace(storage.operation(),'storage.','')=any(array(select replace(x,'storage.','') from unnest(expected_operations) x)),false)$$;
 create function storage.allow_only_operation(expected_operation text) returns boolean language sql stable as $$select storage.allow_any_operation(array[expected_operation])$$;
 insert into storage.objects(bucket_id,name,owner,owner_id) values('measurements-photos','${path}','${A}','${A}'),('recipe-photos','recipe','${B}','${B}');
 `);await db.exec(policy);await db.exec('set role authenticated');
 const set=op=>db.query("select set_config('storage.operation',$1,false)",[op]);
 const count=async()=>Number((await db.query("select count(*) n from storage.objects where bucket_id='measurements-photos'")).rows[0].n);
 for(const op of ['storage.object.get_authenticated','storage.render.image_authenticated','storage.object.sign','storage.object.sign_many','storage.object.copy','storage.object.move','']){await set(op);assert.equal(await count(),0);}
 for(const op of ['storage.object.upload','storage.object.upload_update','storage.object.delete_many','storage.object.list','storage.object.list_v2','object.get_authenticated_info']){await set(op);assert.equal(await count(),1);}
 for(const op of ['storage.object.sign_upload_url','storage.object.upload_signed','storage.object.copy','']){await set(op);await assert.rejects(db.exec("insert into storage.objects(bucket_id) values('measurements-photos')"),/row-level security/);}
 await set('storage.s3.object.get');assert.equal(await count(),1);
 assert.equal(Number((await db.query('select count(*) n from public.measurement_photo_history')).rows[0].n),1);
 await db.exec('reset role');await db.query("insert into public.measurement_photo_retirements values($1,$2)",[A,path]);await db.exec('set role authenticated');assert.equal(await count(),0);
 await db.exec('reset role');await db.exec('delete from public.measurement_photo_retirements');await db.exec('set role authenticated');assert.equal(await count(),1);
 await set('storage.object.upload');await db.exec("insert into storage.objects(bucket_id) values('measurements-photos')");assert.equal(await count(),2);
 await db.exec('reset role');await db.query('delete from auth.sessions where id=$1',[SA]);await db.exec('set role authenticated');
 for(const op of ['storage.s3.object.get','storage.object.list','storage.object.upload']){await set(op);assert.equal(await count(),0);}
 assert.equal(Number((await db.query('select count(*) n from public.measurement_photo_history')).rows[0].n),0);
 assert.equal(Number((await db.query('select count(*) n from public.measurement_photo_assets')).rows[0].n),0);
 await assert.rejects(db.exec("insert into storage.objects(bucket_id) values('measurements-photos')"),/row-level security/);
 await db.exec('reset role');await db.exec('set role anon');assert.equal(await count(),0);await db.exec('reset role');await db.exec('set role service_role');assert.equal(await count(),2);
 }finally{await db.close();}
});

test('candidate adapter binds exact Stage origin, validates provider entity tag and bounded bytes, no caller token to storage',async()=>{
 const cfg={origin:'https://ozidryfvhkcbtpnulakq.supabase.co',serviceKey:'synthetic-server-secret',userAuth:{getClaims:async t=>({data:{claims:{sub:A}},error:null})},service:{rpc:async()=>({data:grant,error:null})},nonce:()=>FILE};
 assert.throws(()=>createStagingMeasurementMediaPorts({...cfg,origin:'https://dtsdnhbcwpbfrhcazqkb.supabase.co'}),/invalid_staging/);
 const fetchImpl=async(url,init)=>{assert.equal(url.origin,cfg.origin);assert.equal(url.searchParams.get('cacheNonce'),FILE);assert.equal(init.headers.Authorization,'Bearer synthetic-server-secret');assert.equal(init.redirect,'error');return new Response(new Uint8Array([255,216,255,217]),{headers:{'Content-Type':'image/jpeg','ETag':'"'+grant.etag+'"','Content-Length':'4'}});};
 const p=createStagingMeasurementMediaPorts({...cfg,fetchImpl});assert.equal((await p.verifyClaims('signed-token')).sub,A);assert.equal((await p.authorize({})).etag,grant.etag);assert.equal((await p.readTrustedObject(grant)).size,4);
 for(const headers of [{'Content-Type':'image/jpeg','ETag':'wrong'},{'Content-Type':'image/jpeg','ETag':grant.etag,'Content-Length':'5'}]){
  const bad=createStagingMeasurementMediaPorts({...cfg,fetchImpl:async()=>new Response(new Uint8Array([255,216,255,217]),{headers})});
  await assert.rejects(bad.readTrustedObject(grant),/media_provider/);
 }
});
