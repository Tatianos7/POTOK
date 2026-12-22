/** Native-shaped browser + disposable PostgreSQL; no hosted support traffic. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { installGoalWeightFixture } from '../android/goal-weight-fixture.mjs';
const origin=new URL(process.env.POTOK_TEST_ORIGIN??'http://127.0.0.1:4639');
assert.equal(origin.hostname,'127.0.0.1');
const host='dtsdnhbcwpbfrhcazqkb.supabase.co';
const {PGlite}=await import(pathToFileURL(process.env.POTOK_PGLITE_MODULE).href);
const {default:runtime}=await import(pathToFileURL(process.env.POTOK_CHROMIUM_MODULE).href);
const db=await PGlite.create();
const browser=await chromium.launch({executablePath:await runtime.executablePath(),args:runtime.args.filter(a=>a!=='--single-process')});
const [a,b,staff]=[1,2,3].map(x=>'4aa00000-0000-4000-8000-00000000000'+x);
const login=async id=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role','authenticated',false)",[id]);await db.exec('set role authenticated');};
let staffRequests=0;
try {
 await db.exec(`create role anon;create role authenticated;create schema auth;create schema potok_control;
 grant usage on schema auth to authenticated;
 create table auth.users(id uuid primary key,confirmed_at timestamptz,deleted_at timestamptz,is_anonymous boolean not null default false);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('role',current_setting('request.jwt.claim.role',true))$$;
 create function public.has_verified_entitlement_v1(text) returns boolean language sql stable as $$select false$$;
 create function potok_control.is_effective_entitlement_v2(uuid,text,timestamptz) returns boolean language sql stable as $$select false$$;
 insert into auth.users(id,confirmed_at) values ('${a}',now()),('${b}',now()),('${staff}',now());`);
 await db.exec(await readFile(new URL('../../supabase/migration_drafts/20261218_support_cases_v1.sql',import.meta.url),'utf8'));
 await db.exec(`insert into potok_private_support.staff_v1(account_id,issued_at,valid_until) values ('${staff}',now()-interval '1 hour',null);`);
 const sql={
 support_can_staff_v1:['select public.support_can_staff_v1() as data',()=>[]],
 support_list_cases_v1:['select public.support_list_cases_v1($1::boolean,$2::text,$3::integer) as data',p=>[p.p_staff,p.p_status,p.p_page]],
 support_create_case_v1:['select public.support_create_case_v1($1::text,$2::text,$3::text,$4::jsonb) as data',p=>[p.p_category,p.p_subject,p.p_message,JSON.stringify(p.p_diagnostics)]],
 support_get_case_v1:['select public.support_get_case_v1($1::uuid,$2::boolean,$3::bigint) as data',p=>[p.p_case_id,p.p_staff,p.p_before]],
 support_reply_v1:['select public.support_reply_v1($1::uuid,$2::boolean,$3::text) as data',p=>[p.p_case_id,p.p_staff,p.p_message]],
 };
 const prepare=async owner=>{
  await login(owner); const page=await browser.newPage({viewport:{width:360,height:800}});
  await page.route(/https?:\/\/[^/]+\.supabase\.co\//,async route=>{
   const req=route.request(),u=new URL(req.url()),name=u.pathname.split('/').pop();
   if(u.hostname!==host||!sql[name])return route.abort();
   const headers={'access-control-allow-origin':origin.origin,'access-control-allow-headers':'*','access-control-allow-methods':'POST,OPTIONS'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   const p=req.postDataJSON()??{};
   if(p.p_staff||name==='support_can_staff_v1')staffRequests++;
   try{const result=await db.query(sql[name][0],sql[name][1](p));return route.fulfill({headers,json:result.rows[0].data??null});}
   catch(e){return route.fulfill({status:400,headers,json:{code:e.code,message:e.message}});}
  });
  await page.addInitScript({content:`window.androidBridge={};const network=window.fetch.bind(window);(${installGoalWeightFixture})(${JSON.stringify(host)},${JSON.stringify(owner)});const regular=window.fetch.bind(window);window.fetch=(input,init)=>{const req=new Request(input,init),u=new URL(req.url);return u.hostname===${JSON.stringify(host)}&&u.pathname.startsWith('/rest/v1/rpc/support_')?network(input,init):regular(input,init);};`});
  await page.goto(origin.origin+'/support'); await page.getByRole('heading',{name:'Мои обращения'}).waitFor();
  assert.equal(await page.evaluate(()=>window.Capacitor.getPlatform()),'android');
  assert.equal(await page.getByText('Рабочее место поддержки',{exact:true}).count(),0);
  return page;
 };
 let page=await prepare(a);
 await page.getByRole('button',{name:'Новое обращение'}).click();await page.getByLabel('Тема обращения').selectOption('barcode');
 await page.getByLabel('Краткий заголовок').fill('Синтетическое обращение Android');
 await page.getByLabel('Что произошло?').fill('Пробный вопрос.');
 await page.getByRole('button',{name:'Отправить обращение'}).click();
 await page.getByRole('heading',{name:'Синтетическое обращение Android'}).waitFor();
 const cases=(await db.query("select public.support_list_cases_v1(false,'all',0) as data")).rows[0].data;
 assert.equal(cases.items.length,1);const id=cases.items[0].id;
 await page.close();
 page=await prepare(b);assert.equal(await page.getByText('Синтетическое обращение Android').count(),0);await page.close();
 await login(staff);await db.query("select public.support_reply_v1($1,true,'Пробный ответ поддержки')",[id]);
 page=await prepare(a);await page.getByRole('button',{name:/Синтетическое обращение Android/}).click();
 await page.getByText('Пробный ответ поддержки',{exact:true}).waitFor();
 await page.getByLabel('Ответ',{exact:true}).fill('Пробный ответ пользователя');await page.getByRole('button',{name:'Отправить ответ'}).click();
 await page.getByText('Пробный ответ пользователя',{exact:true}).waitFor();
 assert.equal((await db.query('select public.support_get_case_v1($1,false,null) as data',[id])).rows[0].data.messages.length,3);
 await page.close();assert.equal(staffRequests,0,'Native UI must not invoke staff APIs');
 console.log('PASS native Android-shaped private support: create, other account cannot see, staff reply read, user reply persisted, no staff RPC from native');
} finally {await browser.close();await db.close();}
