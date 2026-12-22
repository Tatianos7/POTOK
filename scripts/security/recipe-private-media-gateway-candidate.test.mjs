import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
const gateway=readFileSync(new URL('../../supabase/migration_drafts/20261222_recipe_private_media_gateway_candidate_v1.sql',import.meta.url),'utf8');
const policy=readFileSync(new URL('../../supabase/migration_drafts/20261222_recipe_private_media_direct_route_candidate_v1.sql',import.meta.url),'utf8');
const canonical=readFileSync(new URL('./private-storage-closure-canonical-fixture.sql',import.meta.url),'utf8');
const fence=readFileSync(new URL('../../supabase/migration_drafts/20261222_private_storage_closure_session_candidate_v1.sql',import.meta.url),'utf8');
const id=n=>'11110000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),B=id(2),SA=id(3),SB=id(4),RA=id(5),RB=id(6),RC=id(7),FA=id(8),FB=id(9),FC=id(10);
const path=(u,r)=>`user/${u}/recipes/${r}/cover.jpg`;
const expiry=4102444800;
async function fixture(){
 const db=new PGlite();
 await db.exec(`
 create role anon;create role authenticated;create role service_role bypassrls;
 create schema auth;create schema storage;create schema potok_closure;create schema potok_food_evidence;
 create table auth.users(id uuid primary key,is_anonymous boolean not null,banned_until timestamptz,deleted_at timestamptz);
 create table auth.sessions(id uuid primary key,user_id uuid not null references auth.users(id),not_after timestamptz);
 create table potok_closure.accounts_v1(account_id uuid primary key,state text not null,revision bigint not null default 1);
 create table potok_closure.retirement_fences_v1(account_id uuid primary key);
 create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('fixture.claims',true),'')::jsonb$$;
 create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
 ${canonical}
 create table public.recipes(id uuid primary key,user_id uuid,name text,image text);
 alter table public.recipes enable row level security;create policy recipe_owner on public.recipes to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
 grant select on public.recipes to authenticated;
 create table storage.objects(id uuid primary key,bucket_id text,name text,owner uuid,owner_id text,version text,updated_at timestamptz,metadata jsonb,archived_at timestamptz,is_delete_marker boolean);
 alter table storage.objects enable row level security;
 grant usage on schema auth,storage to authenticated,anon,service_role;
 grant select,insert,update,delete on storage.objects to authenticated,anon,service_role;
 create function storage.operation() returns text language sql stable as $$select current_setting('storage.operation',true)$$;
 create function storage.allow_any_operation(expected_operations text[]) returns boolean language sql stable as $$select coalesce(replace(storage.operation(),'storage.','')=any(array(select replace(x,'storage.','') from unnest(expected_operations) x)),false)$$;
 create function storage.allow_only_operation(expected_operation text) returns boolean language sql stable as $$select storage.allow_any_operation(array[expected_operation])$$;
 create policy potok_recipe_photo_owner_guard_v1 on storage.objects as restrictive for all to public using(bucket_id<>'recipe-photos' or name ~ ('^user/'||auth.uid()::text||'/recipes/[0-9a-f-]{36}/cover[.]jpg$')) with check(bucket_id<>'recipe-photos' or name ~ ('^user/'||auth.uid()::text||'/recipes/[0-9a-f-]{36}/cover[.]jpg$'));
 create policy recipe_photos_select_own on storage.objects for select to authenticated using(bucket_id='recipe-photos' and split_part(name,'/',2)=auth.uid()::text);
 create policy recipe_photos_insert_own on storage.objects for insert to authenticated with check(bucket_id='recipe-photos' and split_part(name,'/',2)=auth.uid()::text and exists(select 1 from public.recipes r where r.id::text=split_part(r.name,'/',4) and r.user_id=auth.uid()));
 create policy recipe_photos_update_own on storage.objects for update to authenticated using(bucket_id='recipe-photos' and split_part(name,'/',2)=auth.uid()::text) with check(bucket_id='recipe-photos' and split_part(name,'/',2)=auth.uid()::text and exists(select 1 from public.recipes r where r.id::text=split_part(r.name,'/',4) and r.user_id=auth.uid()));
 create policy recipe_photos_delete_own on storage.objects for delete to authenticated using(bucket_id='recipe-photos' and split_part(name,'/',2)=auth.uid()::text);
 insert into auth.users values('${A}',false,null,null),('${B}',false,null,null);
 insert into auth.sessions values('${SA}','${A}',null),('${SB}','${B}',null);
 insert into potok_closure.accounts_v1 values('${A}','ACTIVE',1),('${B}','ACTIVE',1);
 insert into public.recipes values('${RA}','${A}','recipe A','${path(A,RA)}'),('${RB}','${B}','recipe B','${path(B,RB)}'),('${RC}','${A}','recipe C',null);
 `);
 const insert=(id,u,r)=>db.query("insert into storage.objects values($1,'recipe-photos',$2,$3::uuid,$3::uuid::text,'v1',now(),$4,null,false)",[id,path(u,r),u,JSON.stringify({size:5,mimetype:'image/jpeg',eTag:'a'.repeat(32)})]);
 await insert(FA,A,RA);await insert(FB,B,RB);
 await db.exec(gateway);await db.exec(fence);
 const bind=async(owner,session,role='authenticated')=>{await db.query("select set_config('fixture.claims',$1,false)",[JSON.stringify({sub:owner,session_id:session,role,exp:expiry})]);await db.exec('set role '+role)};
 const op=name=>db.query("select set_config('storage.operation',$1,false)",[name]);
 const count=async()=>Number((await db.query("select count(*) n from storage.objects where bucket_id='recipe-photos'")).rows[0].n);
 const grant=async(owner=A,session=SA,recipe=RA)=>(await db.query('select public.recipe_private_media_read_grant_v1($1,$2,$3,$4) g',[owner,session,expiry,recipe])).rows[0].g;
 return {db,bind,insert,op,count,grant};
}
test('real local PostgreSQL service grant rejects foreign, stale, deleted or unreferenced media', {skip:!PGlite},async()=>{
 const f=await fixture();try{
 await f.db.exec('set role authenticated');await assert.rejects(f.grant(),/permission denied/);await f.db.exec('reset role');
 await f.db.exec('set role service_role');assert.equal((await f.grant()).path,path(A,RA));assert.equal(await f.grant(A,SB),null);assert.equal(await f.grant(B,SB,RA),null);assert.equal(await f.grant(A,SA,RB),null);await f.db.exec('reset role');
 await f.db.query('update public.recipes set image=null where id=$1',[RA]);assert.equal(await f.grant(),null);
 await f.db.query('update public.recipes set image=$1 where id=$2',[path(A,RA),RA]);assert.ok(await f.grant());
 await f.db.query('update storage.objects set owner_id=$1 where id=$2',[B,FA]);assert.equal(await f.grant(),null);await f.db.query('update storage.objects set owner_id=$1 where id=$2',[A,FA]);
 await f.db.query("update storage.objects set archived_at=now() where id=$1",[FA]);assert.equal(await f.grant(),null);await f.db.query("update storage.objects set archived_at=null where id=$1",[FA]);
 await f.db.query("update potok_closure.accounts_v1 set state='CLOSING' where account_id=$1",[A]);assert.equal(await f.grant(),null);await f.db.query("update potok_closure.accounts_v1 set state='ACTIVE' where account_id=$1",[A]);
 await f.db.query('insert into potok_closure.retirement_fences_v1 values($1)',[A]);assert.equal(await f.grant(),null);await f.db.query('delete from potok_closure.retirement_fences_v1 where account_id=$1',[A]);
 await f.db.query('delete from auth.sessions where id=$1',[SA]);assert.equal(await f.grant(),null);assert.ok(await f.grant(B,SB,RB));
 }finally{await f.db.close()}
});
test('real local PostgreSQL reproduces Stage policy bug then fixes owner upload, replace, deletes and blocks stale/direct/S3 foreign', {skip:!PGlite},async()=>{
 const f=await fixture();try{
 await f.bind(A,SA);await f.op('storage.object.upload');await assert.rejects(f.insert(FC,A,RC),/row-level security/);
 await f.db.exec('reset role');await f.db.exec(policy);
 await f.bind(A,SA);await f.op('storage.object.upload');await f.insert(FC,A,RC);
 await assert.rejects(f.insert(id(11),A,RB),/row-level security/);
 await f.op('storage.object.upload_update');assert.equal((await f.db.query("update storage.objects set version='v2' where id=$1 returning id",[FC])).rows.length,1);
 for(const op of ['storage.object.get_authenticated','storage.object.sign','storage.object.sign_many','storage.render.image_authenticated','storage.object.copy','storage.object.move','']){await f.op(op);assert.equal(await f.count(),0);}
 await f.op('storage.s3.object.get');assert.equal(await f.count(),1);
 await f.op('storage.object.delete_many');assert.equal((await f.db.query("delete from storage.objects where id=$1 returning id",[FC])).rows.length,1);
 await f.db.exec('reset role');await f.db.query('delete from auth.sessions where id=$1',[SA]);await f.bind(A,SA);
 for(const op of ['storage.s3.object.get','storage.object.upload','storage.object.upload_update','storage.object.delete_many']){await f.op(op);assert.equal(await f.count(),0);}
 await f.op('storage.object.upload');await assert.rejects(f.insert(id(12),A,RC),/row-level security/);
 await f.db.exec('reset role');await f.bind(B,SB);await f.op('storage.s3.object.get');assert.equal(await f.count(),1);
 }finally{await f.db.close()}
});
