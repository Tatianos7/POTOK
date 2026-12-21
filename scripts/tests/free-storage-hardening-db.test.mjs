import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';

const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const migration = await fs.readFile(new URL('../../supabase/migration_drafts/20261221_free_private_storage_hardening_v1.sql',import.meta.url), 'utf8');
const A='11111111-1111-4111-8111-111111111111';
const B='22222222-2222-4222-8222-222222222222';
const RA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const RB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PA='user/'+A+'/recipes/'+RA+'/cover.jpg';
const PB='user/'+B+'/recipes/'+RB+'/cover.jpg';
const missing='user/'+A+'/recipes/cccccccc-cccc-4ccc-8ccc-cccccccccccc/cover.jpg';

test('private storage hardening preserves existing media and enforces recipe photo ownership',async t=>{
  const db=new PGlite(); t.after(()=>db.close());
  await db.exec(`
    create role authenticated nologin; create role anon nologin;
    create schema auth; create schema storage;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    grant usage on schema auth,storage to authenticated,anon;
    create table public.recipes (id uuid primary key,user_id uuid not null);
    alter table public.recipes enable row level security;
    grant select on public.recipes to authenticated;
    create policy recipe_owner on public.recipes for select to authenticated using (user_id=auth.uid());
    insert into public.recipes values ('${RA}','${A}'),('${RB}','${B}');
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    insert into storage.buckets values ('measurements-photos','measurements-photos',false,null,null),('user-exercise-media','user-exercise-media',false,null,null);
    create table storage.objects(bucket_id text not null,name text not null,body text,primary key(bucket_id,name));
    alter table storage.objects enable row level security;
    grant select,insert,update,delete on storage.objects to authenticated,anon;
    -- Deliberately broad SELECT: restrictive recipe guard must override it.
    create policy existing_select on storage.objects for select to public using(true);
    insert into storage.objects values ('measurements-photos','legacy-original.jpg','unchanged'),('user-exercise-media','legacy-video.mov','unchanged');
  `);
  await db.exec(migration); await db.exec(migration);
  const buckets=(await db.query('select * from storage.buckets order by id')).rows;
  assert.equal(buckets.length,3);
  assert.ok(buckets.every(x=>x.public===false));
  assert.deepEqual(buckets.map(x=>+x.file_size_limit),[10485760,5242880,52428800]);
  assert.deepEqual(buckets[0].allowed_mime_types,['image/jpeg']);
  assert.deepEqual(buckets[1].allowed_mime_types,['image/jpeg','image/png','image/webp']);
  assert.deepEqual(buckets[2].allowed_mime_types,['image/jpeg','image/png','image/webp','video/mp4','video/quicktime']);
  assert.equal((await db.query("select count(*)::int as n from storage.objects where body='unchanged'")).rows[0].n,2);
  const role=async(uid,role='authenticated')=>{
    await db.exec('reset role'); await db.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]); await db.exec('set role '+role);
  };
  const upload=(path)=>db.query("insert into storage.objects values ('recipe-photos',$1,'fake image') returning name",[path]);
  const read=(path)=>db.query("select body from storage.objects where bucket_id='recipe-photos' and name=$1",[path]);
  await role(A); assert.equal((await upload(PA)).rows.length,1);
  await assert.rejects(upload(PB),/row-level security/);
  await assert.rejects(upload(missing),/row-level security/);
  await assert.rejects(upload('user/'+A+'/recipes/'+RA+'/anything.svg'),/row-level security/);
  assert.equal((await read(PA)).rows.length,1);
  await role(B); assert.equal((await upload(PB)).rows.length,1);
  assert.equal((await read(PA)).rows.length,0);
  assert.equal((await db.query("update storage.objects set body='changed' where name=$1 returning name",[PA])).rows.length,0);
  assert.equal((await db.query("delete from storage.objects where name=$1 returning name",[PA])).rows.length,0);
  await role('', 'anon'); assert.equal((await read(PA)).rows.length,0);
  await role(A); assert.equal((await read(PA)).rows[0].body,'fake image');
  assert.equal((await db.query("update storage.objects set body='own updated' where name=$1 returning name",[PA])).rows.length,1);
  // Cleanup remains allowed even if recipe metadata was already deleted.
  await db.exec('reset role');
  await db.query('delete from public.recipes where id=$1',[RA]);
  await role(A);
  assert.equal((await db.query("delete from storage.objects where name=$1 returning name",[PA])).rows.length,1);
  assert.equal((await read(PA)).rows.length,0);
  await db.exec('reset role');
  assert.equal((await db.query("select count(*)::int n from storage.objects where name=$1",[PB])).rows[0].n,1);
});
