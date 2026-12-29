import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {decodePersonalCatalogV28,personalCatalogDigestV35} from '../../src/services/stagingMultiGoalPilotV4';
import type {WeekV4} from '../../src/services/stagingMultiGoalVarietyV4';
// Local SQL rehearsal only. Catalog is an exact read-only V35 fixture; user/session,
// calendar and source-lock services are synthetic. Runs the exact V35 structural
// validator and V41 RPC body, not the cluster-specific migration guard.
const [catalogPath,matrixPath,modulePath]=process.argv.slice(2);
if(!catalogPath||!matrixPath||!modulePath)throw Error('catalog, candidate matrix and PGlite module path required');
const { PGlite } = await import(pathToFileURL(modulePath).href);
const db=new PGlite();
const catalog=await decodePersonalCatalogV28(JSON.parse(readFileSync(catalogPath,'utf8')).catalog,personalCatalogDigestV35);
const rawMatrix=JSON.parse(readFileSync(matrixPath,'utf8'));
const matrix=rawMatrix.flatMap((r:any)=>[0,1,2,3].flatMap(slot=>{const option=r.witnesses.find((w:any)=>w.slot===slot);return option?[{...r,day:option.day,options:[0,1,2,3].map(i=>i===slot?[option]:[])}]:[];}));
const c=JSON.stringify(catalog);
const source=(name:string)=>readFileSync(new URL('../../docs/premium/drafts/'+name,import.meta.url),'utf8');
const v35=source('20261229_staging_menu_catalog_v35.sql'),v36=source('20261229_staging_menu_preferences_v36.sql'),v5=source('20261227_staging_personal_goal_pilot_v5.sql'),v41=source('20261229_staging_all_meal_replace_v41.sql');
const pick=(s:string,a:string,b:string)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
try{
await db.exec(`
CREATE SCHEMA potok_nutrition;
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE TABLE potok_nutrition.test_actor(a uuid PRIMARY KEY,t jsonb NOT NULL,s jsonb NOT NULL,p jsonb NOT NULL);
CREATE TABLE potok_nutrition.test_catalog(c jsonb);
CREATE TABLE potok_nutrition.staging_personal_goal_drafts_v5(account_id uuid,goal_revision uuid,target_digest text,target jsonb,version int,catalog_digest text,week jsonb,draft jsonb,PRIMARY KEY(account_id,goal_revision,version));
CREATE TABLE potok_nutrition.staging_personal_calendar_v17(account_id uuid,goal_revision uuid,version int,calendar_revision int,start_day date,time_zone text,PRIMARY KEY(account_id,goal_revision,version));
CREATE TABLE potok_nutrition.staging_personal_fact_v25(account_id uuid,local_date date,meal_type text,retraction_event_id uuid);
CREATE FUNCTION potok_nutrition.staging_personal_goal_actor_v5() RETURNS uuid LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT nullif(current_setting('test.actor',true),'')::uuid $$;
CREATE FUNCTION potok_nutrition.staging_personal_goal_current_v5(a uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT jsonb_build_object('status','CONFIRMED','target',t) FROM potok_nutrition.test_actor WHERE test_actor.a=$1 $$;
CREATE FUNCTION potok_nutrition.staging_exclusion_current_v12(a uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT s FROM potok_nutrition.test_actor WHERE test_actor.a=$1 $$;
CREATE FUNCTION potok_nutrition.staging_menu_pref_current_v36(a uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT p FROM potok_nutrition.test_actor WHERE test_actor.a=$1 $$;
CREATE FUNCTION potok_nutrition.staging_breakfast_catalog_v33(text) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT c FROM potok_nutrition.test_catalog $$;
CREATE FUNCTION potok_nutrition.staging_breakfast_heads_v33(text) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT '[]'::jsonb $$;
CREATE FUNCTION potok_nutrition.staging_breakfast_verify_exact_v33(text,jsonb,jsonb) RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN IF current_setting('test.reject_source',true)='yes' THEN RAISE EXCEPTION 'SYNTHETIC_SOURCE_REJECTION';END IF; END $$;
CREATE FUNCTION potok_nutrition.staging_calendar_binding_v17(a uuid,g uuid,v int) RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT jsonb_build_object('revision',calendar_revision,'startDate',start_day,'timeZone',time_zone) FROM potok_nutrition.staging_personal_calendar_v17 WHERE account_id=$1 AND goal_revision=$2 AND version=$3 $$;
CREATE FUNCTION potok_nutrition.staging_calendar_today_v17(text) RETURNS date LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ SELECT '2026-12-29'::date $$;
`);
await db.query('INSERT INTO potok_nutrition.test_catalog(c) VALUES($1::jsonb)',[c]);
await db.exec(pick(v35,'CREATE FUNCTION potok_nutrition.staging_salad_companion_v35','\nALTER TABLE potok_nutrition.staging_personal_goal_drafts_v5'));
await db.exec(pick(v36,'CREATE FUNCTION potok_nutrition.staging_menu_optional_v36','CREATE FUNCTION potok_nutrition.staging_menu_preference_check_v36'));
await db.exec(pick(v5,'CREATE FUNCTION potok_nutrition.staging_personal_goal_values_v5','CREATE FUNCTION public.staging_personal_goal_read_v5'));
await db.exec(pick(v41,'CREATE FUNCTION public.staging_menu_replace_v41','COMMIT;'));
const digest=personalCatalogDigestV35,actor='00000000-0000-4000-8000-000000000001',foreign='00000000-0000-4000-8000-000000000002';
const current=(sql:string,args:unknown[]=[])=>db.query(sql,args);
const reset=async(row:any,day:number)=>{
 await db.exec("RESET ROLE; TRUNCATE potok_nutrition.test_actor,potok_nutrition.staging_personal_goal_drafts_v5,potok_nutrition.staging_personal_calendar_v17,potok_nutrition.staging_personal_fact_v25; SELECT set_config('test.reject_source','no',false);");
 const t={snapshot:row.target.snapshot,targetDigest:row.target.targetDigest};const g=t.snapshot.goalRevision;
 await current('INSERT INTO potok_nutrition.test_actor VALUES($1,$2::jsonb,$3::jsonb,$4::jsonb)',[actor,JSON.stringify(t),JSON.stringify({revision:2,blocked:row.unavailable}),JSON.stringify(row.prefs)]);
 await current('INSERT INTO potok_nutrition.test_actor VALUES($1,$2::jsonb,$3::jsonb,$4::jsonb)',[foreign,JSON.stringify({...t,snapshot:{...t.snapshot,goalRevision:'00000000-0000-4000-8000-000000000003'}}),JSON.stringify({revision:2,blocked:[]}),JSON.stringify(row.prefs)]);
 await current('INSERT INTO potok_nutrition.staging_personal_goal_drafts_v5 VALUES($1,$2,$3,$4::jsonb,1,$5,$6::jsonb,\'{}\')',[actor,g,t.targetDigest,JSON.stringify(t),digest,JSON.stringify(row.week)]);
 await current("INSERT INTO potok_nutrition.staging_personal_calendar_v17 VALUES($1,$2,1,1,'2026-12-29','Europe/Moscow')",[actor,g]);
 await current("SELECT set_config('test.actor',$1,false)",[actor]);await db.exec('SET ROLE authenticated');
 return [g,t.targetDigest,1,day+1,0,'[]',2,1,row.prefs.revision] as any[];
};
const invoke=(args:any[])=>current("SELECT public.staging_menu_replace_v41($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9) AS out",args);
let passes=0;let example:any=null;
for(const row of matrix){
 for(let slot=0;slot<4;slot++){
  const option=row.options[slot]?.[0];if(!option)continue;
  const args=await reset(row,row.day);args[4]=slot+1;args[5]=JSON.stringify(option.plate);
  const x=await invoke(args);const out=(x.rows[0] as any).out;assert.equal(out.draft.version,2);assert.equal(out.calendar.startDate,'2026-12-29');
  const expected:WeekV4=structuredClone(row.week);expected[row.day][slot]=option.plate;
  assert.deepEqual(out.draft.days.map((d:any)=>d.meals.map((m:any)=>m.portions)),expected);
  // A stale request is rejected without creating a third version.
  await assert.rejects(invoke(args),/V41_STALE_DRAFT/);
  await db.exec('RESET ROLE');
  const saved=await current('SELECT version,week FROM potok_nutrition.staging_personal_goal_drafts_v5 ORDER BY version');assert.equal(saved.rows.length,2);assert.deepEqual((saved.rows[0] as any).week,row.week);
  passes++;example??={row,slot,plate:option.plate};
 }
}
assert.equal(passes,20,'five goals × four distinct slot witnesses');assert.ok(example);
const {row,slot,plate}=example;const base=async()=>{const a=await reset(row,row.day);a[4]=slot+1;a[5]=JSON.stringify(plate);return a;};
let args=await base();args[8]+=1;await assert.rejects(invoke(args),/V41_STALE_TARGET/);
args=await base();args[7]=3;await assert.rejects(invoke(args),/V41_STALE_CALENDAR/);
args=await base();args[4]=5;await assert.rejects(invoke(args),/V41_SWAP_SCOPE/);
args=await base();args[5]=JSON.stringify([...row.week[row.day][slot]].reverse());await assert.rejects(invoke(args),/V41_NO_CHANGE/);
args=await base();await db.exec('RESET ROLE');await current("INSERT INTO potok_nutrition.staging_personal_fact_v25 VALUES($1,'2026-12-29'::date+$2::int,$3,NULL)",[actor,row.day,['breakfast','lunch','dinner','snack'][slot]]);await db.exec('SET ROLE authenticated');await assert.rejects(invoke(args),/V41_RECORDED/);
args=await base();await current("SELECT set_config('test.actor',$1,false)",[foreign]);await assert.rejects(invoke(args),/V41_STALE_TARGET/);
args=await base();await db.exec("SELECT set_config('test.reject_source','yes',false)");await assert.rejects(invoke(args),/SYNTHETIC_SOURCE_REJECTION/);await db.exec('RESET ROLE');assert.equal((await current('SELECT version FROM potok_nutrition.staging_personal_goal_drafts_v5')).rows.length,1);
// Validate slot-specific recorded protection and preferences with real candidate plates.
for(let s=0;s<4;s++){const row=matrix.find((r:any)=>r.options[s].length);const a=await reset(row,row.day);a[4]=s+1;a[5]=JSON.stringify(row.options[s][0].plate);await db.exec('RESET ROLE');await current("INSERT INTO potok_nutrition.staging_personal_fact_v25 VALUES($1,'2026-12-29'::date+$2::int,$3,NULL)",[actor,row.day,['breakfast','lunch','dinner','snack'][s]]);await db.exec('SET ROLE authenticated');await assert.rejects(invoke(a),/V41_RECORDED/);}
const br=rawMatrix.find((r:any)=>r.prefs.breakfastDrinkId&&r.witnesses.some((w:any)=>w.slot===0));const bw=br.witnesses.find((w:any)=>w.slot===0);args=await reset(br,bw.day);args[4]=1;args[5]=JSON.stringify(bw.plate.filter((p:any)=>catalog.find(r=>r.id===p.id)?.role!=='BEVERAGE'));await assert.rejects(invoke(args),/V41_DRINK_MISMATCH/);
for(const [kind,flag,s] of [['SOUP','excludeSoup',1],['SMOOTHIE','excludeSmoothie',3]] as const){
 const row=rawMatrix.find((r:any)=>r.witnesses.some((w:any)=>w.slot===s&&w.plate.some((p:any)=>catalog.find(x=>x.id===p.id)?.dishKind===kind)));assert.ok(row);
 const w=row.witnesses.find((w:any)=>w.slot===s&&w.plate.some((p:any)=>catalog.find(x=>x.id===p.id)?.dishKind===kind));
 args=await reset({...row,prefs:{...row.prefs,[flag]:true}},w.day);args[4]=s+1;args[5]=JSON.stringify(w.plate);await assert.rejects(invoke(args),/V41_EXCLUDED_CATEGORY/);
}
args=await base();await db.exec("RESET ROLE; UPDATE potok_nutrition.staging_personal_calendar_v17 SET start_day='2026-12-01'; SET ROLE authenticated");await assert.rejects(invoke(args),/V41_STALE_CALENDAR/);
args=await base();await db.exec('RESET ROLE; SET ROLE anon');await assert.rejects(invoke(args),/permission denied/);
await db.exec('RESET ROLE; SET ROLE service_role');await assert.rejects(invoke(args),/permission denied/);
await db.exec('RESET ROLE');
console.log('PASS',passes,'one-slot changes; stale/recorded (all slots)/foreign/invalid/noop/preferences/drink/past/source rollback/anon & service ACL');
}finally{await db.close();}
