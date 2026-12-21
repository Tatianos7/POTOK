import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const module = process.env.POTOK_PGLITE_MODULE || process.env.PGLITE_MODULE;
if (!module) throw new Error('Provide isolated PGlite module');
const { PGlite } = await import(module);
const migration = await readFile(new URL('../../supabase/migration_drafts/20261221_free_notification_inbox_v1.sql', import.meta.url), 'utf8');
const phase8 = await readFile(new URL('../../supabase/phase8_notifications.sql', import.meta.url), 'utf8');
const A='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const N1='11111111-1111-4111-8111-111111111111',N2='22222222-2222-4222-8222-222222222222',N3='33333333-3333-4333-8333-333333333333';
const fn='public.update_own_notification_flags_v1(uuid,text,boolean,boolean,boolean)';
const bootstrap=`create role anon; create role authenticated; create role service_role; create schema auth;
create table auth.users(id uuid primary key); insert into auth.users values ('${A}'),('${B}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated,service_role;
create schema potok_private_support; create table potok_private_support.cases_v1(id int,subject text); insert into potok_private_support.cases_v1 values(7,'support unchanged');`;
async function role(db,name,id='') {await db.exec(`reset role; set role ${name}; select set_config('request.jwt.claim.sub','${id}',false);`);}
async function call(db,id,action,r=false,d=false,a=false) {
  return (await db.query('select public.update_own_notification_flags_v1($1::uuid,$2,$3,$4,$5) as result',[id,action,r,d,a])).rows[0].result;
}
async function metadata(db,id) {await db.exec('reset role'); return (await db.query('select explainability,message from public.notification_history where id=$1',[id])).rows[0];}

test('absence is skipped safely; no legacy table or RPC is silently introduced', async()=>{
  const db=new PGlite(); try {
    await db.exec(bootstrap); await db.exec(migration);
    const r=(await db.query(`select to_regclass('public.notification_history') as tbl,to_regprocedure('${fn}') as proc`)).rows[0];
    assert.deepEqual(r,{tbl:null,proc:null});
  } finally {await db.close();}
});

test('preflight refuses an unprotected or incompatible legacy table without expanding permissions',async()=>{
  const db=new PGlite(); try {
    await db.exec(bootstrap); await db.exec(phase8);
    await assert.rejects(db.exec(migration),/preflight failed/);
    await db.exec('grant select,update on public.notification_history to authenticated; alter table public.notification_history disable row level security;');
    await assert.rejects(db.exec(migration),/preflight failed/);
    assert.equal((await db.query(`select to_regprocedure('${fn}') as proc`)).rows[0].proc,null);
  } finally {await db.close();}
});

test('phase8 exact schema: invoker ACL, owner isolation, row-lock flag changes preserve every unrelated value',async()=>{
  const db=new PGlite();try{
    await db.exec(bootstrap); await db.exec(phase8);
    await db.exec(`grant select,insert,update,delete on public.notification_history to authenticated;
      insert into public.notification_history(id,user_id,channel,message,status,explainability) values
      ('${N1}','${A}','support','A private message','delivered','{"title":"A","thread":[{"text":"thread-A"}],"trace":{"private":"keep"},"isRead":false,"isDeleted":false,"isArchived":false}'),
      ('${N2}','${B}','support','B private message','delivered','{"thread":[{"text":"thread-B"}]}'),
      ('${N3}','${A}','news','legacy','opened',null);`);
    const before=(await db.query('select id,user_id,message,explainability from public.notification_history order by id')).rows;
    await db.exec(migration); await db.exec(migration);
    assert.deepEqual((await db.query('select id,user_id,message,explainability from public.notification_history order by id')).rows,before);
    const rights=(await db.query(`select has_function_privilege('authenticated','${fn}','EXECUTE') as auth,has_function_privilege('anon','${fn}','EXECUTE') as anon,has_function_privilege('service_role','${fn}','EXECUTE') as service,(select prosecdef from pg_proc where oid='${fn}'::regprocedure) as definer`)).rows[0];
    assert.deepEqual(rights,{auth:true,anon:false,service:false,definer:false});
    await role(db,'anon');await assert.rejects(call(db,N1,'read'),e=>e.code==='42501');
    await role(db,'authenticated');await assert.rejects(call(db,N1,'read'),e=>e.code==='42501');
    await role(db,'authenticated',B);assert.equal(await call(db,N1,'read'),null);
    assert.equal((await db.query('select * from public.notification_history where id=$1',[N1])).rows.length,0);
    await role(db,'authenticated',A);
    assert.equal(await call(db,N2,'trash'),null);
    let confirmed=await call(db,N1,'read');
    assert.equal(confirmed.explainability.isRead,true); assert.equal(confirmed.user_id,A);
    assert.equal(confirmed.message,'A private message'); assert.ok(!JSON.stringify(confirmed).includes('thread-A'));
    let current=await metadata(db,N1);
    assert.deepEqual(current.explainability.thread,[{text:'thread-A'}]);assert.deepEqual(current.explainability.trace,{private:'keep'});
    await role(db,'authenticated',A);
    // Other device adds a message and a flag after this browser loaded. The
    // old browser's next action changes only its own requested flags.
    await db.exec(`update public.notification_history set message='updated original',explainability=explainability || '{"thread":[{"text":"new thread"}],"other":42,"isArchived":true}'::jsonb where id='${N1}'`);
    await assert.rejects(call(db,N1,'trash',true,false,false),e=>e.code==='40001');
    confirmed=await call(db,N1,'trash',true,false,true);
    assert.equal(confirmed.explainability.isDeleted,true);assert.equal(confirmed.explainability.isArchived,false);
    assert.equal(confirmed.message,'updated original');assert.equal(confirmed.explainability.isRead,true);
    confirmed=await call(db,N1,'trash',true,false,true);assert.equal(confirmed.explainability.isDeleted,true);
    confirmed=await call(db,N1,'restore',true,true,false);assert.equal(confirmed.explainability.isDeleted,false);
    await assert.rejects(call(db,N1,'arbitrary'),e=>e.code==='22023');
    const legacy=await call(db,N3,'unread',true,false,false);assert.equal(legacy.explainability.isRead,false);
    current=await metadata(db,N1);assert.deepEqual(current.explainability.thread,[{text:'new thread'}]);assert.equal(current.explainability.other,42);assert.equal(current.explainability.trace.private,'keep');
    const b=await metadata(db,N2);assert.deepEqual(b.explainability,before[1].explainability);assert.equal(b.message,'B private message');
    assert.deepEqual((await db.query('select * from potok_private_support.cases_v1')).rows,[{id:7,subject:'support unchanged'}]);
  }finally{await db.close();}
});
