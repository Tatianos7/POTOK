import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');

test('private support queue scopes accounts, staff, data, diagnostics, history and limits',async t=>{
 const db=new PGlite(); t.after(()=>db.close());
 const ids=Array.from({length:6},(_,i)=>'4aa00000-0000-4000-8000-00000000000'+(i+1));
 const [owner,other,staff,expired,staff2,admin]=ids;
 await db.exec(`
   create role anon; create role authenticated;
   create schema auth; create schema potok_control;
   grant usage on schema auth to authenticated;
   create table auth.users(id uuid primary key,confirmed_at timestamptz,deleted_at timestamptz,is_anonymous boolean not null default false);
   create function auth.uid() returns uuid language sql stable as $$
     select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
   create function auth.jwt() returns jsonb language sql stable as $$
     select jsonb_build_object('role',current_setting('request.jwt.claim.role',true)) $$;
   create function public.has_verified_entitlement_v1(text) returns boolean language sql stable as $$
     select $1='admin' and auth.uid()='${admin}' $$;
   create function potok_control.is_effective_entitlement_v2(uuid,text,timestamptz) returns boolean language sql stable as $$
     select $1='${admin}' and $2='admin' $$;
   create table public.fixture_diary(owner_id uuid not null, confidential text);
   insert into public.fixture_diary values ('${owner}','private record');
   alter table public.fixture_diary enable row level security;
   grant select on public.fixture_diary to authenticated;
   create policy fixture_owner on public.fixture_diary for select to authenticated using (owner_id=auth.uid());
   insert into auth.users(id,confirmed_at) values ${ids.map(x=>`('${x}',now())`).join(',')};
 `);
 await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261218_support_cases_v1.sql',import.meta.url),'utf8'));
 await db.exec(`insert into potok_private_support.staff_v1(account_id,issued_at,valid_until) values
 ('${staff}',now()-interval '1 hour',now()+interval '1 hour'),
 ('${staff2}',now()-interval '1 hour',null),
 ('${expired}',now()-interval '2 hours',now()-interval '1 hour');`);
 const role=async (id='',name='authenticated')=>{
   await db.exec('reset role');
   await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[id,name]);
   await db.exec('set role '+name);
 };
 const rpc=async (name,...values)=>(await db.query('select public.support_'+name+'_v1('+values.map((_,i)=>'$'+(i+1)).join(',')+') as data',values)).rows[0].data;
 const fails=(promise, code)=>assert.rejects(promise,e=>e.code===code);
 await role('','anon');
 await fails(rpc('can_staff'),'42501');
 await role(owner);
 assert.equal(await rpc('can_staff'),false);
 await fails(rpc('create_case','barcode','Barcode problem','Could not find',{barcode:'4601234567893'}),'22023');
 await fails(rpc('create_case','login','Login problem','No email',{deliveryStatus:'delivered'}),'22023');
 await fails(rpc('create_case','app','Crash','No display',{errorCode:'test@example.invalid'}),'22023');
 const id=await rpc('create_case','barcode','Barcode problem','Could not find',{barcodeState:'not_found'});
 const appId=await rpc('create_case','app','App crash','No display',{appVersion:'1.0.0',errorCode:'SAVE_ERROR'});
 assert.ok(id!==appId);
 assert.equal((await rpc('list_cases',false,'all',0)).items.length,2);
 await fails(rpc('get_case',id,true,null),'42501');
 await fails(rpc('set_status',id,'closed'),'42501');
 await fails(db.query('select * from potok_private_support.cases_v1'),'42501');
 await role(other);
 assert.deepEqual((await rpc('list_cases',false,'all',0)).items,[]);
 await fails(rpc('get_case',id,false,null),'P0002');
 await fails(rpc('reply',id,false,'Not my case'),'P0002');
 await role(expired);
 assert.equal(await rpc('can_staff'),false);
 await fails(rpc('list_cases',true,'all',0),'42501');
 await role(staff);
 assert.equal(await rpc('can_staff'),true);
 assert.equal((await db.query('select * from public.fixture_diary')).rows.length,0);
 assert.equal((await db.query("select public.has_verified_entitlement_v1('admin') as value")).rows[0].value,false);
 assert.equal((await rpc('list_cases',true,'new',0)).items.length,2);
 assert.deepEqual((await rpc('get_case',appId,true,null)).diagnostics,{appVersion:'1.0.0',errorCode:'SAVE_ERROR'});
 await rpc('set_status',id,'in_progress');
 await rpc('reply',id,true,'Staff answered');
 const thread=(await rpc('get_case',id,true,null));
 assert.equal(thread.ticket.status,'waiting_user');
 assert.match(thread.ticket.assigneeCode,/^P-[a-f0-9]{12}$/);
 assert.deepEqual(thread.diagnostics,{barcodeState:'not_found'});
 assert.deepEqual(thread.messages.map(m=>m.text),['Could not find','Staff answered']);
 assert.ok(thread.events.some(e=>e.action==='assigned'));
 assert.ok(thread.events.every(e=>!('text' in e)&&!('body' in e)));
 await role(staff2);
 assert.equal(await rpc('can_staff'),true);
 assert.equal((await db.query("select public.has_verified_entitlement_v1('admin') as value")).rows[0].value,false);
 await fails(rpc('reply',id,true,'Do not steal this case'),'55000');
 await role(owner);
 let own=await rpc('get_case',id,false,null);
 assert.equal(own.ticket.assigneeCode,null);
 assert.deepEqual(own.events,[]);
 await rpc('reply',id,false,'The issue is solved');
 own=await rpc('get_case',id,false,null);
 assert.equal(own.ticket.status,'in_progress');
 await role(staff);
 await rpc('set_status',id,'closed');
 await role(owner);
 await fails(rpc('reply',id,false,'Cannot send'),'55000');
 await role(admin);
 assert.equal(await rpc('can_staff'),true);
 await rpc('set_status',id,'in_progress');
 await role(owner);
 for(let i=0;i<3;i++)await rpc('create_case','other','Other request','Message',{});
 await fails(rpc('create_case','other','Over quota','Message',{}),'54000');
 for(let i=0;i<18;i++)await rpc('reply',id,false,'Count test');
 await fails(rpc('reply',id,false,'Over quota'),'54000');
 await db.exec('reset role');
 await db.query("insert into potok_private_support.messages_v1(case_id,author,body) select $1,'support','Pagination fixture' from generate_series(1,35)",[id]);
 await role(owner);
 const newest=await rpc('get_case',id,false,null);
 assert.equal(newest.messages.length,50);
 assert.match(newest.nextBefore,/^[0-9]+$/);
 assert.equal((await rpc('get_case',id,false,newest.nextBefore)).messages.length,6);
 await db.exec('reset role');
 await db.query('delete from potok_private_support.staff_v1 where account_id=$1',[staff2]);
 await role(staff2);
 assert.equal(await rpc('can_staff'),false);
 await fails(rpc('list_cases',true,'all',0),'42501');
 await db.exec('reset role');
 await db.query('delete from auth.users where id=$1',[owner]);
 assert.equal((await db.query('select count(*)::int as n from potok_private_support.cases_v1')).rows[0].n,0);
 assert.equal((await db.query('select count(*)::int as n from potok_private_support.messages_v1')).rows[0].n,0);
});
