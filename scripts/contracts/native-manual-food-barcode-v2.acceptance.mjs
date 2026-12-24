/** Disposable PostgreSQL only. No database URL/credentials accepted. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {gramLedgerFixture} from './native-manual-food-diary-v1.fixture.mjs';
const stage=process.env.POTOK_TEST_NATIVE_BARCODE_STAGE==='true';
const path=process.env.POTOK_PGLITE_MODULE;
if(!path)throw Error('Provide local PGlite module');
const {PGlite}=await import(pathToFileURL(path).href);
const db=await PGlite.create();
const A='a0000000-0000-4000-8000-000000000001', B='b0000000-0000-4000-8000-000000000002';
const SA='a1000000-0000-4000-8000-000000000001', SB='b1000000-0000-4000-8000-000000000002';
const uuid=n=>'c0000000-0000-4000-8000-'+String(n).padStart(12,'0');
const code='0123456789012', other='4006381333931', third='96385074';
const root=new URL('../../supabase/migration_drafts/',import.meta.url);
const migration=async name=>db.exec(await readFile(new URL(name,root),'utf8'));
const role=async(owner,session)=>{
 await db.exec('reset role; set role authenticated;');
 await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:owner,role:'authenticated',session_id:session})]);
};
const sql='select public.save_native_manual_food_diary_barcode_v2($1::uuid,$2::uuid,$3::date,$4::text,$5::text,$6::text,$7::text,$8::text,$9::jsonb,$10::text,$11::text,$12::text) as data';
const label={calories:'80',protein:'2',fat:'3',carbs:'5',fiber:null};
const save=async(food,entry,barcode,basis='PER_100_ML',amount='150')=>(await db.query(sql,[uuid(food),uuid(entry),'2026-01-01','lunch','Synthetic '+food,basis,basis==='PER_100_ML'?'ml':'portion',amount,JSON.stringify(label),null,'UTC',barcode])).rows[0].data;
const lookup=async barcode=>(await db.query('select public.lookup_native_manual_food_barcode_v2($1) as data',[barcode])).rows[0].data;
const exportData=async()=>(await db.query('select public.export_own_free_data_v1() as data')).rows[0].data;

try{
 await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create schema auth; grant usage on schema auth to authenticated;
 create table auth.users(id uuid primary key);
 create table auth.sessions(id uuid primary key,user_id uuid not null);
 create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
 create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
 insert into auth.users values ('${A}'),('${B}');
 insert into auth.sessions values ('${SA}','${A}'),('${SB}','${B}');
 `);
 await db.exec(gramLedgerFixture);
 await db.exec("alter table public.foods add column barcode text; alter table public.foods enable row level security; create policy own_food on public.foods for all to authenticated using (created_by_user_id=auth.uid()) with check(created_by_user_id=auth.uid()); grant select,insert,update on public.foods to authenticated;");
 if(stage) await migration('20261203_native_manual_food_diary_v1.sql');
 else{
  await migration('20261204_native_diary_reader_only_v1.sql');
  await migration('20261204_native_diary_web_pilot_v1.sql');
  await migration('20261206_native_diary_free_rollout_v1.sql');
 }
 await migration('20261207_native_manual_food_label_reuse_v1.sql');
 await migration('20261221_free_data_export_v1.sql');
 await migration(stage?'20261224_native_label_barcode_staging_v2.sql':'20261224_native_label_barcode_v2.sql');
 await migration('20261224_native_label_save_only_v2.sql');
 await migration('20261224_native_label_barcode_export_v2.sql');
 if(!stage) await db.exec("update potok_native_manual_v1.free_rollout set enabled=true");
 await role(A,SA);
 assert.deepEqual(await lookup(code),{status:'none'});
 const drink=await save(1,2,code);
 assert.equal(drink.barcode,code);assert.equal(drink.unit,'ml');assert.equal(drink.amount,'150.000');assert.equal(drink.totals.calories,'120.000');
 assert.deepEqual(await save(1,2,code),drink);
 await assert.rejects(save(1,2,other),{code:'23505'});
 await assert.rejects(save(3,4,code),{code:'23505'});
 await assert.rejects(save(3,4,'0123456789013'),{code:'22023'});
 const half=await save(3,4,other,'PER_PORTION','0.5');
 assert.equal(half.barcode,other);assert.equal(half.unit,'portion');assert.equal(half.totals.calories,'40.000');
 const result=await lookup(code);assert.equal(result.status,'native');assert.equal(result.label.barcode,code);assert.equal(result.label.unit,'ml');
 assert.equal((await lookup(other)).label.unit,'portion');
 await assert.rejects(db.query("insert into public.foods(id,source,created_by_user_id,barcode) values($1,'user',$2,$3)",[uuid(8),A,code]),{code:'23505'});
 await db.query("insert into public.foods(id,source,created_by_user_id,barcode) values($1,'user',$2,$3)",[uuid(8),A,third]);
 await assert.rejects(save(5,6,third),{code:'23505'});
 assert.equal((await db.query("select public.reuse_native_manual_food_label_v1($1,$2,'2026-01-02','lunch','200','UTC') as data",[uuid(1),uuid(9)])).rows[0].data.entry_id,uuid(9));
 assert.equal((await lookup(code)).label.barcode,code);
 const aExport=await exportData();
 const own=aExport.sections.native_personal_labels.rows;
 assert.deepEqual(new Set(own.map(x=>x.barcode)),new Set([code,other]));
 assert.ok(!JSON.stringify(own).includes(A));
 await role(B,SB);
 await assert.rejects(db.query("insert into public.foods(id,source,created_by_user_id,barcode) values($1,'user',$2,$3)",[uuid(10),A,code]),{code:'42501'});
 await role(B,SA); // valid-looking token, wrong live session owner
 await assert.rejects(lookup(code),{code:'42501'});
 await role(B,SB);
 assert.deepEqual(await lookup(code),{status:'none'});
 assert.deepEqual((await exportData()).sections.native_personal_labels.rows,[]);
 const b=await save(1,2,code,'PER_PORTION','0.5');
 assert.equal(b.unit,'portion');assert.equal((await lookup(code)).label.unit,'portion');
 await role(A,SA);
 assert.equal((await lookup(code)).label.unit,'ml');
 await db.exec('reset role; set role anon;');
 await assert.rejects(lookup(code),{code:'42501'});
 if(!stage){
  await db.exec("reset role; update potok_native_manual_v1.free_rollout set enabled=false");
  await role(A,SA);
  await assert.rejects(lookup(code),{code:'42501'});
 }else await role(A,SA);
 // Export remains independent of the feature-gate, so data rights are preserved.
 assert.equal((await exportData()).sections.native_personal_labels.rows.length,2);
 // A label-only save has its own receipt and never creates a diary row.
 await db.exec('reset role;');
 if(!stage) await db.exec('update potok_native_manual_v1.free_rollout set enabled=true');
 await role(A,SA);
 const onlyCode='4601234567893';
 const saveOnly=async(food,barcode,basis='PER_100_ML',perBasis=label,name='Label only')=>(await db.query(
  'select public.save_native_manual_food_label_only_v2($1::uuid,$2::text,$3::text,$4::text,$5::jsonb,$6::text) as data',
  [uuid(food),name,null,basis,JSON.stringify(perBasis),barcode])).rows[0].data;
 const dayRows=async()=>(await db.query("select public.read_native_manual_food_diary_day_v1('2026-01-01') as data")).rows[0].data;
 const baseline=await dayRows();
 const trimCase=(await db.query('select public.save_native_manual_food_label_only_v2($1::uuid,$2::text,$3::text,$4::text,$5::jsonb,$6::text) as data',
  [uuid(19),'  Tart\t','  Brand\n','PER_PORTION',JSON.stringify(label),null])).rows[0].data;
 assert.equal(trimCase.name,'Tart');assert.equal(trimCase.brand,'Brand');
 const solo=await saveOnly(20,onlyCode);
 assert.equal(solo.id,uuid(20));assert.equal(solo.barcode,onlyCode);assert.equal(solo.unit,'ml');
 assert.deepEqual(await saveOnly(20,onlyCode),solo);
 assert.deepEqual(await saveOnly(21,onlyCode),solo); // identical product reused, not duplicated
 assert.deepEqual(await dayRows(),baseline);
 assert.equal((await lookup(onlyCode)).label.id,solo.id);
 const unbarcoded=await saveOnly(22,null,'PER_PORTION');
 assert.equal(unbarcoded.unit,'portion');
 assert.deepEqual(await saveOnly(23,null,'PER_PORTION'),unbarcoded);
 assert.deepEqual(await dayRows(),baseline);
 const labels=(await db.query('select public.list_native_manual_food_labels_v1(null,100) as data')).rows[0].data.labels;
 assert.equal(labels.filter(x=>x.name==='Label only').length,2);
 assert.ok(labels.some(x=>x.id===solo.id&&x.unit==='ml'));
 assert.ok(labels.some(x=>x.id===unbarcoded.id&&x.unit==='portion'));
 const exported=(await exportData()).sections.native_personal_labels.rows;
 assert.ok(exported.some(x=>x.barcode===onlyCode));
 assert.equal(exported.length,5);
 await assert.rejects(saveOnly(20,null),{code:'23505'});
 await assert.rejects(saveOnly(21,onlyCode,'PER_PORTION'),{code:'23505'});
 await assert.rejects(saveOnly(24,third),{code:'23505'}); // existing gram blocks native
 await assert.rejects(saveOnly(24,'0123456789013'),{code:'22023'});
 await assert.rejects(saveOnly(24,null,'PER_100_ML',{...label,fat:'-1'}),{code:'22023'});
 await assert.rejects(db.query("insert into public.foods(id,source,created_by_user_id,barcode) values($1,'user',$2,$3)",[uuid(25),A,onlyCode]),{code:'23505'});
 await role(B,SB);
 assert.equal((await lookup(onlyCode)).status,'none');
 assert.equal((await db.query('select public.list_native_manual_food_labels_v1(null,100) as data')).rows[0].data.labels.some(x=>x.id===solo.id),false);
 await role(B,SA);
 await assert.rejects(saveOnly(27,onlyCode),{code:'42501'});
 await db.exec('reset role; set role anon;');
 await assert.rejects(saveOnly(27,onlyCode),{code:'42501'});
 await db.exec('reset role;');
 assert.equal((await db.query("select has_table_privilege('authenticated','potok_native_manual_v1.labels','INSERT') as direct")).rows[0].direct,false);
 assert.equal((await db.query("select has_function_privilege('anon','public.save_native_manual_food_label_only_v2(uuid,text,text,text,jsonb,text)','EXECUTE') as allowed")).rows[0].allowed,false);
 if(!stage){
  await db.exec('update potok_native_manual_v1.free_rollout set enabled=false');
  await role(A,SA); await assert.rejects(saveOnly(27,onlyCode),{code:'42501'});
  await db.exec('reset role; update potok_native_manual_v1.free_rollout set enabled=true');
 }
 await role(A,SA);
 const reuse=(await db.query("select public.reuse_native_manual_food_label_v1($1,$2,'2026-01-01','lunch','125','UTC') as data",[solo.id,uuid(28)])).rows[0].data;
 assert.equal(reuse.entry_id,uuid(28));
 assert.equal((await dayRows()).length,baseline.length+1);
 assert.equal((await dayRows()).find(x=>x.id===uuid(28)).totals.calories,'100.000');
 console.log('PASS isolated label-only: owner/session gate, exact barcode, no diary entry, repeat and name reuse, both cross-basis claims, later explicit diary addition ('+(stage?'staging':'production')+')');
 await db.exec('reset role;');
 await db.query('delete from auth.users where id=$1',[A]);
 assert.equal((await db.query('select count(*)::int as count from potok_native_manual_v1.labels where user_id=$1',[A])).rows[0].count,0);
 assert.equal((await db.query('select count(*)::int as count from potok_native_manual_v1.labels where user_id=$1',[B])).rows[0].count,1);
 console.log('PASS isolated native barcode: exact GTIN, units, owner separation, conflict, retry, reuse, export, erasure cascade');
}finally{await db.close();}
