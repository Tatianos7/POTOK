import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectAccountClosureWriteSurface} from './account-erasure-fence-inventory.mjs';
const PGlite=process.env.POTOK_PGLITE_MODULE?(await import(process.env.POTOK_PGLITE_MODULE)).PGlite:null;
test('fence metadata failures roll back without successful status',async()=>{
 const statements=[];await assert.rejects(inspectAccountClosureWriteSurface({query:async sql=>{
  statements.push(sql);if(sql.includes('pg_catalog.pg_class'))throw Error('schema unavailable');return {rows:[]};
 }}),/schema unavailable/);
 assert.equal(statements.at(-1),'rollback');assert.match(statements[0],/read only/);
});
test('real PostgreSQL discovers direct write, private worker and privileged RPC surfaces, fingerprints drift',{skip:!PGlite},async()=>{
 const db=new PGlite();try{
  await db.exec(`
   create role anon;create role authenticated;create role service_role;
   create schema auth;create schema storage;create schema potok_fixture_private;
   create table auth.users(id uuid primary key);create table storage.objects(id uuid primary key,name text);
   create table public.profile(user_id uuid,comment text);alter table public.profile enable row level security;
   create table potok_fixture_private.internal_outbox(user_id uuid,body text);
   create policy own_profile on public.profile to authenticated using (false) with check(false);
   grant update(comment) on public.profile to authenticated;grant insert on storage.objects to service_role;
   create function public.fixture_rpc() returns void security definer language plpgsql set search_path=pg_catalog as $$begin insert into potok_fixture_private.internal_outbox values(null,'private synthetic content');end$$;
   create function potok_fixture_private.worker() returns void language plpgsql set search_path=pg_catalog as $$begin delete from potok_fixture_private.internal_outbox;end$$;
   revoke all on function potok_fixture_private.worker() from public;grant execute on function potok_fixture_private.worker() to service_role;
   create function public.fixture_trigger() returns trigger language plpgsql as $$begin return new;end$$;
   create trigger fixture_trigger before insert on public.profile for each row execute function public.fixture_trigger();
   create view public.fixture_view as select * from public.profile;
  `);
  const first=await inspectAccountClosureWriteSurface(db),rel=name=>first.relations.find(x=>x.relation_name===name),fn=name=>first.functions.find(x=>x.function_name===name);
  assert.equal(first.status,'closure_fence_review_required');assert.equal(first.completeWriteFenceVerified,false);
  assert.equal(rel('profile').auth_column_write,true);assert.equal(rel('objects').service_write,true);
  assert.ok(rel('internal_outbox'));assert.equal(fn('fixture_rpc').security_definer,true);assert.equal(fn('fixture_rpc').auth_execute,true);
  assert.equal(fn('worker').auth_execute,false);assert.equal(fn('worker').service_execute,true);assert.ok(rel('fixture_view').view_hash);
  assert.ok(!JSON.stringify(first).includes('private synthetic content'));
  assert.equal((await inspectAccountClosureWriteSurface(db)).fingerprint,first.fingerprint);
  await db.exec('drop policy own_profile on public.profile;create policy own_profile on public.profile to authenticated using (true) with check(true)');
  const second=await inspectAccountClosureWriteSurface(db);assert.notEqual(first.fingerprint,second.fingerprint);
  await db.exec('revoke execute on function public.fixture_rpc() from public');
  assert.notEqual((await inspectAccountClosureWriteSurface(db)).fingerprint,second.fingerprint);
 }finally{await db.close();}
});
