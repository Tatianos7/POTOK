// Disposable rehearsal only; requires locally retained reviewed test-catalog fixtures.
import {previewSpecialGoalV19,type PremiumGoalInputV19} from '../../src/services/stagingPremiumGoalV19';
import {decodePersonalCalendarV17,rollingCalendarDatesV17,localCalendarTodayV17,shortCalendarDateV17} from '../../src/services/stagingPersonalCalendarV17';
import {shiftNutritionDate} from '../../src/utils/nutritionWeek';
import {exclusionGroupsV12,blockedRecipeIdsV12,decodeExclusionContextV12,hasExcludedRecipeV12} from '../../src/services/stagingPersonalExclusionsV12';
import {decodePersonalShoppingV6,decodeShoppingFactsV6,derivePersonalShoppingV6} from '../../src/services/stagingPersonalShoppingV6';
import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';
import {generatePersonalReferenceWeekV5,swapPersonalReferenceSideV5} from '../../src/services/stagingMultiGoalVarietyV4';
import {multiGoalDigestV4} from '../../src/services/stagingMultiGoalPilotV4';
import {decodePersonalContextV5,decodePersonalDraftV5,eligiblePersonalSwapsV5,weekOfPersonalDraftV5} from '../../src/services/stagingPersonalGoalPilotV5';
const root=process.env.POTOK_STAGE_FIXTURE_ROOT;if(!root)throw Error('Provide verified, private Stage fixture root through POTOK_STAGE_FIXTURE_ROOT');const dir=root+'/recipe-review/admission-v29';const payload=JSON.parse(await readFile(dir+'/payload.json','utf8'));const old=JSON.parse(await readFile(root+'/premium-catalog-source/stage_control_manifest_candidate_v3.json','utf8')).manifest;old.digest=payload.oldManifestDigest;old.publishedAt='2026-12-25T07:10:06.564Z';
const pgModule=process.env.POTOK_PGLITE_MODULE;const {PGlite}=await import(pgModule?pathToFileURL(pgModule).href:'@electric-sql/pglite');const db=await PGlite.create();
const v3dir=root+'/recipe-review/admission-v31';
const localOnlyAccount=(sql:string)=>sql.replace(/WHERE lower\(email\)='[^']+'/g,"WHERE lower(email)='fact-owner@example.invalid'");
const owner='a1111111-1111-4111-8111-111111111111',other='b2222222-2222-4222-8222-222222222222',session='f1111111-1111-4111-8111-111111111111',otherSession='f2222222-2222-4222-8222-222222222222';const cluster='(SELECT system_identifier::text FROM pg_control_system())';
try{
 await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin;create schema auth;create schema potok_nutrition;create schema potok_food_evidence;create schema potok_nonfood;create schema extensions;create function extensions.digest(b bytea, a text) returns bytea language sql immutable as $$select pg_catalog.sha256(b) where a='sha256'$$;create table auth.users(id uuid primary key,email text);create table auth.sessions(id uuid primary key,user_id uuid references auth.users);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('session_id',nullif(current_setting('request.jwt.claim.session_id',true),''))$$;grant usage on schema auth to authenticated;grant execute on function auth.uid(),auth.jwt() to authenticated;create table potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2(current_manifest_revision uuid);create table potok_nutrition.adaptive_nutrition_candidate_manifests_v2(manifest_revision uuid primary key,canonical_digest bytea,manifest_snapshot jsonb,publication_state text);create table public.food_diary_entries(id int);create table public.adaptive_nutrition_graph_revisions(id int);create table potok_food_evidence.exact_heads_v2(canonical_food_id uuid,food_state text,revision_id uuid,digest text);create table potok_food_evidence.exact_revisions_v2(revision_id uuid,digest text,snapshot jsonb);create table potok_food_evidence.current_heads_v1(canonical_food_id uuid,food_state text,target_kind text,revision_id uuid,digest text);create table potok_nonfood.heads_v1(definition_id uuid,kind text,revision_id uuid,digest text);create table potok_nonfood.nutrition_v1(revision_id uuid,definition_id uuid,definition_revision uuid,definition_digest text,digest text,snapshot jsonb);`);
 await db.exec(await readFile(dir+'/pure-stage-dependencies.sql','utf8'));await db.exec(await readFile(dir+'/pure-stage-functions.sql','utf8'));
 await db.query('insert into auth.users values($1,$2),($3,$4)',[owner,'fact-owner@example.invalid',other,'fixture2@example.invalid']);await db.query('insert into auth.sessions values($1,$2),($3,$4)',[session,owner,otherSession,other]);
 await db.query('insert into potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 values($1)',[old.manifestRevision]);await db.query('insert into potok_nutrition.adaptive_nutrition_candidate_manifests_v2 values($1,decode($2,\'hex\'),$3::jsonb,\'PUBLISHED\')',[old.manifestRevision,old.digest,JSON.stringify(old)]);
 for(const x of payload.linkedSources){if(x.kind==='WATER'){const def='5c9f988adf31c1ba23c512c0f9865ac021cfe75fcaf402d4d2491ba66408cdde';await db.query("insert into potok_nonfood.heads_v1 values($1,'DEFINITION',$2,$3),($1,'NUTRITION',$4,$5)",[x.definitionId,x.definitionRevision,def,x.revision,x.digest]);await db.query('insert into potok_nonfood.nutrition_v1 values($1,$2,$3,$4,$5,$6::jsonb)',[x.revision,x.definitionId,x.definitionRevision,def,x.digest,JSON.stringify({proposal:{nutrition:x.values}})]);}else{await db.query('insert into potok_food_evidence.exact_heads_v2 values($1,$2,$3,$4)',[x.foodId,x.state,x.revision,x.digest]);await db.query('insert into potok_food_evidence.exact_revisions_v2 values($1,$2,$3::jsonb)',[x.revision,x.digest,JSON.stringify({sourceProposal:{numericInput:{mappedDecimalText:x.values}}})]);await db.query("insert into potok_food_evidence.current_heads_v1 values($1,$2,'CANONICAL_REVIEWED_REVISION',$3,$4)",[x.foodId,x.state,x.canonicalRevision,x.canonicalDigest]);}}
 const oldSql=await readFile(new URL('../../docs/premium/drafts/20261225_staging_nutrition_pilot_draft_v1.sql',import.meta.url),'utf8');await db.exec(oldSql.replaceAll(cluster,"'7642734024280108049'"));
 const sql=await readFile(dir+'/install-stage-v2.sql','utf8');await assert.rejects(db.exec(sql));await db.exec('ROLLBACK');await db.exec(localOnlyAccount(sql).replaceAll(cluster,"'7642734024280108049'"));
 async function actor(who:string,sessionId:string){await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE; SET SESSION AUTHORIZATION authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.session_id',$2,false)",[who,sessionId]);}
 const v4dir=root+'/recipe-review/admission-v34';
 const v3=await readFile(v3dir+'/install-stage-v3.sql','utf8');await db.exec(localOnlyAccount(v3).replaceAll(cluster,"'7642734024280108049'"));
 const v4=await readFile(v4dir+'/install-stage-v4.sql','utf8');await assert.rejects(db.exec(v4));await db.exec('ROLLBACK');await db.exec(localOnlyAccount(v4).replaceAll(cluster,"'7642734024280108049'"));
 const v5dir=root+'/recipe-review/admission-v35';
 // Disposable local copy of the exact Stage goal revision contract (no real user data).
 await db.exec(`CREATE TABLE public.user_goals(user_id uuid PRIMARY KEY REFERENCES auth.users,goal_revision uuid NOT NULL,goal_type text,age integer,calories integer NOT NULL,protein numeric NOT NULL,fat numeric NOT NULL,carbs numeric NOT NULL,updated_at timestamptz NOT NULL DEFAULT now(),current_weight numeric,target_weight numeric,start_date date,end_date date,months_to_goal integer,bmr integer,tdee integer,training_place text,gender text,height numeric,lifestyle text,intensity text);
 CREATE FUNCTION potok_nutrition.advance_goal_revision_v1() RETURNS trigger LANGUAGE plpgsql SET search_path='pg_catalog' AS $$
 DECLARE v_semantic_change boolean;
 BEGIN IF TG_OP='INSERT' THEN NEW.goal_revision:=gen_random_uuid();RETURN NEW;END IF;
 v_semantic_change:=ROW(NEW.calories,NEW.protein,NEW.fat,NEW.carbs,NEW.goal_type,NEW.current_weight,NEW.target_weight,NEW.start_date,NEW.end_date,NEW.months_to_goal,NEW.bmr,NEW.tdee,NEW.training_place,NEW.gender,NEW.age,NEW.height,NEW.lifestyle,NEW.intensity) IS DISTINCT FROM ROW(OLD.calories,OLD.protein,OLD.fat,OLD.carbs,OLD.goal_type,OLD.current_weight,OLD.target_weight,OLD.start_date,OLD.end_date,OLD.months_to_goal,OLD.bmr,OLD.tdee,OLD.training_place,OLD.gender,OLD.age,OLD.height,OLD.lifestyle,OLD.intensity);
 NEW.goal_revision:=CASE WHEN v_semantic_change THEN gen_random_uuid() ELSE OLD.goal_revision END;RETURN NEW;END $$;
 CREATE TRIGGER potok_advance_goal_revision_v1 BEFORE INSERT OR UPDATE ON public.user_goals FOR EACH ROW EXECUTE FUNCTION potok_nutrition.advance_goal_revision_v1();
 ALTER TABLE public.user_goals ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE ON public.user_goals TO authenticated;CREATE POLICY owner_goal ON public.user_goals TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());`);
 const template=await readFile(new URL('../../docs/premium/drafts/20261227_staging_personal_goal_pilot_v5.sql',import.meta.url),'utf8');
 const v5=template.replaceAll('__TEST_ACCOUNT_EMAIL__','fact-owner@example.invalid');
 await assert.rejects(db.exec(v5));await db.exec('ROLLBACK');await db.exec(v5.replaceAll(cluster,"'7642734024280108049'"));
 const v6dir=root+'/recipe-review/admission-v36';const v6=await readFile(new URL('../../docs/premium/drafts/20261227_staging_personal_shopping_v6.sql',import.meta.url),'utf8');await assert.rejects(db.exec(v6));await db.exec('ROLLBACK');await db.exec(v6.replaceAll(cluster,"'7642734024280108049'"));
 const v12=await readFile(new URL('../../docs/premium/drafts/20261228_staging_food_exclusions_v12.sql',import.meta.url),'utf8');await assert.rejects(db.exec(v12));await db.exec('ROLLBACK');await db.exec(v12.replaceAll(cluster,"'7642734024280108049'"));
 const v17=await readFile(new URL('../../docs/premium/drafts/20261228_staging_personal_calendar_v17.sql',import.meta.url),'utf8');
 await db.exec(v17.replaceAll(cluster,"'7642734024280108049'"));
 const v19=await readFile(new URL('../../docs/premium/drafts/20261228_staging_premium_goals_v19.sql',import.meta.url),'utf8');
 await assert.rejects(db.exec(v19),/V19_WRONG_CLUSTER/);await db.exec('ROLLBACK');
 await db.exec(v19.replaceAll(cluster,"'7642734024280108049'"));

 const heads=JSON.parse(await readFile(root+'/recipe-review/admission-v50/heads.json','utf8'));
 await db.exec(`ALTER TABLE potok_food_evidence.exact_revisions_v2 ADD COLUMN source_digest text;CREATE TABLE potok_food_evidence.exact_sources_v2(digest text,canonical_revision_id uuid,canonical_revision_digest text);CREATE TABLE potok_food_evidence.exact_events_v2(kind text,target_revision_id uuid);CREATE TABLE potok_food_evidence.invalidated_heads_test(id uuid);CREATE FUNCTION potok_food_evidence.invalidated_v1(t text,r uuid) RETURNS uuid LANGUAGE sql STABLE AS $$SELECT id FROM potok_food_evidence.invalidated_heads_test WHERE id=r$$;TRUNCATE potok_food_evidence.exact_heads_v2,potok_food_evidence.exact_revisions_v2,potok_food_evidence.current_heads_v1;`);
 for(const h of heads){await db.query('insert into potok_food_evidence.exact_heads_v2 values($1,$2,$3,$4)',[h.id,h.state,h.revision,h.digest]);await db.query('insert into potok_food_evidence.exact_revisions_v2 values($1,$2,$3::jsonb,$4)',[h.revision,h.digest,JSON.stringify({sourceProposal:{numericInput:{mappedDecimalText:h.per100}}}),h.sourceDigest]);await db.query("insert into potok_food_evidence.current_heads_v1 values($1,$2,'CANONICAL_REVIEWED_REVISION',$3,$4)",[h.id,h.state,h.canonicalRevision,h.canonicalDigest]);await db.query('insert into potok_food_evidence.exact_sources_v2 values($1,$2,$3)',[h.sourceDigest,h.canonicalRevision,h.canonicalDigest]);}
 const sourceV15=await readFile(new URL('../../docs/premium/drafts/20261228_staging_source_review_v15.sql',import.meta.url),'utf8');
 // Only the unchanged payload helper is needed. The review tables/API are not simulated as approvals.
 await db.exec(sourceV15.slice(sourceV15.indexOf('CREATE FUNCTION potok_nutrition.staging_source_review_payload_v15()'),sourceV15.indexOf('-- Existing real review receipts')));

 await db.exec(`DROP TABLE public.food_diary_entries;DROP TABLE public.adaptive_nutrition_graph_revisions;
 CREATE TABLE public.user_premium_plan_selections(user_id uuid,id uuid,PRIMARY KEY(user_id,id));
 CREATE TABLE public.adaptive_nutrition_graph_revisions(user_id uuid,selection_id uuid,plan_revision uuid,PRIMARY KEY(user_id,selection_id,plan_revision));
 CREATE TABLE public.food_diary_entries(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL,date date NOT NULL,meal_type text NOT NULL CHECK(meal_type IN ('breakfast','lunch','dinner','snack')),product_name text NOT NULL,canonical_food_id uuid,weight numeric(8,2) NOT NULL,protein numeric(8,2) NOT NULL,fat numeric(8,2) NOT NULL,carbs numeric(8,2) NOT NULL,calories numeric(8,2) NOT NULL,fiber numeric(8,2),base_unit text,display_unit text,display_amount numeric,idempotency_key text,created_at timestamptz NOT NULL DEFAULT now());
 CREATE UNIQUE INDEX diary_idempotency_fixture ON public.food_diary_entries(user_id,idempotency_key) WHERE idempotency_key IS NOT NULL;
 ALTER TABLE public.food_diary_entries ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON public.food_diary_entries TO authenticated;CREATE POLICY own_diary ON public.food_diary_entries TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());`);
 const realPersistence=await readFile(new URL('../../docs/premium/drafts/20260921_adaptive_nutrition_persistence_v1.sql',import.meta.url),'utf8');
 await db.exec(realPersistence.slice(realPersistence.indexOf('CREATE TABLE public.adaptive_nutrition_operations ('),realPersistence.indexOf('CREATE TABLE public.adaptive_nutrition_graph_revisions (')));
 await db.exec(realPersistence.slice(realPersistence.indexOf('CREATE TABLE public.adaptive_nutrition_events ('),realPersistence.indexOf('REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')));

 const beginGuards=realPersistence.indexOf('CREATE FUNCTION potok_nutrition.reject_immutable_change_v1()');
 const endGuards=realPersistence.indexOf('CREATE FUNCTION',realPersistence.indexOf('REVOKE ALL ON public.adaptive_nutrition_graph_revisions,',beginGuards));
 await db.exec(realPersistence.slice(beginGuards,endGuards));
 const v25=await readFile(new URL('../../docs/premium/drafts/20261228_staging_source_bound_fact_v25.sql',import.meta.url),'utf8');
 await assert.rejects(db.exec(v25),/V25_WRONG_CLUSTER/);await db.exec('ROLLBACK');await db.exec(v25.replaceAll(cluster,"'7642734024280108049'"));
 const r=await db.query<any>("select potok_nutrition.staging_fact_heads_v25() h, potok_nutrition.staging_multi_goal_catalog_v4() c");
 assert.equal(r.rows[0].h.length,86);assert.equal(r.rows[0].c.length,99);
 const map={fixed:[12],grain:[12,15,18,21,24],fruit:[12,15,18],cookedProtein:[10,12,14,16]};
 let options=0;let maxDelta=0;const actual=[];
 for(const ref of r.rows[0].c){for(const factor of map[ref.portionKind]){const x=(await db.query<any>('select potok_nutrition.staging_fact_portion_v25($1,$2,$3,$4,$5,$6) r',[JSON.stringify(r.rows[0].c),JSON.stringify(payload),JSON.stringify(old),JSON.stringify(r.rows[0].h),ref.id,factor])).rows[0].r;assert(x.ingredients.length>0);for(const k of ['calories','protein','fat','carbs','fiber'])maxDelta=Math.max(maxDelta,Math.abs(Number(x.nutrition[k])-Number(ref.nutrition[k])*factor/12));assert.equal(x.weightGrams,ref.id==='REFERENCE_SINGLE_WALNUT_30G'?30:null);actual.push(x);options++;}}
 console.log('PASS all source-bound recipes, original snapshot grams and permitted variants',options,'max delta',maxDelta);
 const former=JSON.parse(await readFile(root+'/recipe-review/admission-v35/isolated-rehearsal.json','utf8'));
 const {decodePersonalGoalTargetV5,personalGoalContractV5}=await import('../../src/services/stagingPersonalGoalTargetV5');const {premiumGoalPolicyV19}=await import('../../src/services/stagingPremiumGoalV19');const {canonicalJsonV1,adaptiveNutritionSha256HexV1}=await import('../../src/utils/adaptiveNutritionWireV1');
 const examples=former.map(x=>({target:{snapshot:x.target.snapshot,targetDigest:x.target.targetDigest},week:x.week}));
 for(const mode of ['cut','recomposition'] as const){
  const special=previewSpecialGoalV19({goal:mode,gender:'female',age:35,weight:65,height:170,lifestyle:'light',trainingPlace:'gym',trainingKind:'strength',intensity:mode==='cut'?10:0,bodyFat:null});
  const snapshot={contract:personalGoalContractV5,goalRevision:mode==='cut'?'e1111111-1111-4111-8111-111111111111':'e2222222-2222-4222-8222-222222222222',goal:mode,targetPolicyRevision:premiumGoalPolicyV19,calories:String(special.calories),protein:String(special.protein),fat:String(special.fat),carbs:String(special.carbs)};
  const targetDigest=await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:snapshot})));const target=await decodePersonalGoalTargetV5({snapshot,targetDigest});
  const generated=generatePersonalReferenceWeekV5(r.rows[0].c,target,{maxSamples:4_000_000});assert.equal(generated.status,'WITNESS');if(generated.status!=='WITNESS')throw Error('missing special witness');examples.push({target:{snapshot,targetDigest},week:generated.week});
 }
 const modes=new Set<string>();let plannedDays=0;
 for(const ex of examples){const out=(await db.query<any>('select potok_nutrition.staging_fact_week_preview_v25($1,$2,$3,$4,$5,$6) p',[JSON.stringify(r.rows[0].c),JSON.stringify(payload),JSON.stringify(old),JSON.stringify(r.rows[0].h),JSON.stringify(ex.week),JSON.stringify(ex.target)])).rows[0].p;assert.equal(out.length,7);assert(out.every(d=>d.meals.length===4));plannedDays+=7;modes.add(ex.target.snapshot.goal);}
 assert.equal(modes.size,5);console.log('PASS exact source/diary rounding remains within target bands for five goal modes',plannedDays,'days',plannedDays*4,'meals');

 await db.query("insert into potok_food_evidence.exact_events_v2 values('INVALIDATION',$1)",[heads[0].revision]);await assert.rejects(db.query('select potok_nutrition.staging_fact_heads_v25()'),/V25_SOURCE_REVIEW_CHANGED/);await db.exec('delete from potok_food_evidence.exact_events_v2');await db.query("insert into potok_food_evidence.invalidated_heads_test values($1)",[heads[0].canonicalRevision]);await assert.rejects(db.query('select potok_nutrition.staging_fact_heads_v25()'),/V25_SOURCE_REVIEW_CHANGED/);await db.exec('delete from potok_food_evidence.invalidated_heads_test');
 console.log('PASS invalidation denied on either head, no live data');
 await db.query("insert into public.user_goals(user_id,goal_revision,goal_type,age,calories,protein,fat,carbs,current_weight,target_weight,height,gender,lifestyle,training_place) values($1,gen_random_uuid(),'Похудение',35,1712,112,60,181,70,65,170,'female','light','none')",[owner]);
 await actor(owner,session);
 const rpc=async(name:string,args:any[]=[])=>{const out=await db.query<any>('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') r',args);return out.rows[0].r;};
 const context=await rpc('staging_personal_calendar_read_v17');
 const witness=generatePersonalReferenceWeekV5((await decodeExclusionContextV12(context)).catalog,(await decodeExclusionContextV12(context)).target!,{maxSamples:4_000_000});assert.equal(witness.status,'WITNESS');if(witness.status!=='WITNESS')throw Error('missing witness');
 const today=localCalendarTodayV17('Europe/Moscow'),goal=context.target.snapshot.goalRevision,digest=context.target.targetDigest;
 const saved=await rpc('staging_personal_calendar_save_v17',[goal,digest,multiGoalDigestV4,JSON.stringify(witness.week),0,0,today,'Europe/Moscow']);
 const scope=[goal,digest,1,1,0];const status=()=>rpc('staging_personal_fact_status_v25',scope);const record=(day:number,slot:number,id:string)=>rpc('staging_personal_fact_record_v25',[...scope,day,slot,id]);
 const req1='cc111111-1111-4111-8111-111111111111',req2='cc222222-2222-4222-8222-222222222222',req3='cc333333-3333-4333-8333-333333333333';
 assert.equal((await status()).recorded.length,0);
 await assert.rejects(record(2,1,req1),/V25_FUTURE_MEAL/);
 await assert.rejects(rpc('staging_personal_fact_record_v25',[goal,digest,99,1,0,1,1,req1]),/V25_STALE_PLAN/);
 const initialStatus=await status();assert.equal(initialStatus.sourceReady,true);assert.equal(initialStatus.preview.length,7);
 const rec=await record(1,2,req1);assert.equal(rec.status,'RECORDED');assert.equal(rec.date,today);assert.equal(rec.mealType,'lunch');assert.equal(rec.entryIds.length,witness.week[0][1].length);assert.deepEqual(rec.nutrition,initialStatus.preview[0].meals[1].nutrition);
 assert.deepEqual(await record(1,2,req1),rec);const dup=await record(1,2,req2);assert.equal(dup.status,'ALREADY_RECORDED');assert.equal(dup.eventId,rec.eventId);
 await assert.rejects(record(1,3,req1),/V25_IDEMPOTENCY_CONFLICT/);
 assert.equal((await status()).recorded.length,1);assert.equal((await status()).dateLocked,true);
 const rows=(await db.query<any>('select id,weight,display_unit,display_amount,calories,protein,fat,carbs,fiber,nutrition_event_id from public.food_diary_entries where user_id=$1',[owner])).rows;
 assert.equal(rows.length,rec.entryIds.length);assert(rows.every(r=>r.weight===null&&r.display_unit==='порция'&&Number(r.display_amount)===1&&r.nutrition_event_id===rec.eventId));
 for(const k of ['calories','protein','fat','carbs','fiber'])assert(Math.abs(rows.reduce((t,r)=>t+Number(r[k]),0)-rec.nutrition[k])<1e-8);
 await assert.rejects(db.query('delete from public.food_diary_entries where id=$1',[rec.entryIds[0]]),/server-managed/);
 await assert.rejects(rpc('staging_personal_calendar_set_v17',[goal,digest,1,0,1,shiftNutritionDate(today,1),'Europe/Moscow']),/V25_DATE_ALREADY_RECORDED/);
 await actor(other,otherSession);await assert.rejects(rpc('staging_personal_fact_undo_v25',[rec.eventId,req3]),/V5_ACCESS/);assert.equal((await db.query<any>('select count(*)::int n from public.food_diary_entries')).rows[0].n,0);
 await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');await db.query("insert into potok_nutrition.staging_personal_goal_access_v5(account_id,expires_at) values($1,now()+interval '1 hour')",[other]);await actor(other,otherSession);
 await assert.rejects(rpc('staging_personal_fact_undo_v25',[rec.eventId,req3]),/V25_ACCESS/);await assert.rejects(rpc('staging_personal_fact_status_v25',scope),/V25_STALE_PLAN/);assert.equal((await db.query<any>('select count(*)::int n from public.food_diary_entries')).rows[0].n,0);

 await actor(owner,session);
 const undo=await rpc('staging_personal_fact_undo_v25',[rec.eventId,req3]);assert.equal(undo.status,'RETRACTED');assert.deepEqual(await rpc('staging_personal_fact_undo_v25',[rec.eventId,req3]),undo);assert.deepEqual(await record(1,2,req2),dup);assert.equal((await status()).recorded.length,0);
 assert.equal((await db.query<any>('select count(*)::int n from public.food_diary_entries')).rows[0].n,0);
 const rec2=await record(1,2,'cc444444-4444-4444-8444-444444444444');assert.equal(rec2.status,'RECORDED');assert.notEqual(rec2.eventId,rec.eventId);
 await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');
 assert.equal((await db.query<any>('select count(*)::int n from public.adaptive_nutrition_events')).rows[0].n,3);
 assert.equal((await db.query<any>('select count(*)::int n from public.adaptive_nutrition_graph_revisions')).rows[0].n,0);
 console.log('PASS explicit meal record, native diary projection, idempotency, future/stale/foreign protection, date lock, undo and replay after undo');


 // V28 deployment rehearsal, only disposable fixture; 4 reviewed head snapshots
 // were imported read-only from Stage. No user review or live data is simulated.
 const before=(await db.query<any>("select md5(coalesce(jsonb_agg(to_jsonb(d) order by d.goal_revision,d.version)::text,'')) plan from potok_nutrition.staging_personal_goal_drafts_v5 d")).rows[0];
 const priorDiary=(await db.query<any>("select md5(jsonb_agg(to_jsonb(d) order by id)::text) diary from public.food_diary_entries d")).rows[0];
 const reviewedFixture=process.env.POTOK_V28_HEADS,matrixFixture=process.env.POTOK_V28_MATRIX;if(!reviewedFixture||!matrixFixture)throw Error('Provide private exact reviewed-source and matrix fixtures.');
 const more=JSON.parse(await readFile(reviewedFixture,'utf8'));
 for(const h of more){await db.query('insert into potok_food_evidence.exact_heads_v2 values($1,$2,$3,$4)',[h.id,h.state,h.revision,h.digest]);await db.query('insert into potok_food_evidence.exact_revisions_v2 values($1,$2,$3::jsonb,$4)',[h.revision,h.digest,JSON.stringify({sourceProposal:{numericInput:{mappedDecimalText:h.per100}}}),h.sourceDigest]);await db.query("insert into potok_food_evidence.current_heads_v1 values($1,$2,'CANONICAL_REVIEWED_REVISION',$3,$4)",[h.id,h.state,h.canonicalRevision,h.canonicalDigest]);await db.query('insert into potok_food_evidence.exact_sources_v2 values($1,$2,$3)',[h.sourceDigest,h.canonicalRevision,h.canonicalDigest]);}
 const sourceV27=await readFile(new URL('../../docs/premium/drafts/20261229_staging_snack_source_review_v27.sql',import.meta.url),'utf8');
 await db.exec(sourceV27.slice(sourceV27.indexOf('CREATE FUNCTION potok_nutrition.staging_source_review_payload_v27()'),sourceV27.indexOf('-- Existing real review receipts/heads')));
 // The fixture status stub only represents the already independently verified live 8/8 readback; it does not attest or create a review.
 await db.exec("CREATE FUNCTION potok_nutrition.staging_source_review_status_v27(jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{\"nutrition\":8}'::jsonb $$;");
 const v26=await readFile(new URL('../../docs/premium/drafts/20261228_staging_cut_shopping_parity_v26.sql',import.meta.url),'utf8');await db.exec(v26.replaceAll(cluster,"'7642734024280108049'"));
 const v28=await readFile(new URL('../../docs/premium/drafts/20261229_staging_snack_catalog_v28.sql',import.meta.url),'utf8');await assert.rejects(db.exec(v28),/V28_WRONG_CLUSTER/);await db.exec('ROLLBACK');await db.exec(v28.replaceAll(cluster,"'7642734024280108049'"));
 assert.deepEqual((await db.query<any>("select md5(coalesce(jsonb_agg(to_jsonb(d) order by d.goal_revision,d.version)::text,'')) plan from potok_nutrition.staging_personal_goal_drafts_v5 d")).rows[0],before);
 assert.deepEqual((await db.query<any>("select md5(jsonb_agg(to_jsonb(d) order by id)::text) diary from public.food_diary_entries d")).rows[0],priorDiary);
 const rev='c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f';
 const fresh=(await db.query<any>('select potok_nutrition.staging_snack_catalog_v28($1) c,potok_nutrition.staging_snack_heads_v28($1) h,potok_nutrition.staging_snack_payload_v28($1) p',[rev])).rows[0];
 assert.equal(fresh.h.length,90);assert.equal(fresh.c.length,104);assert.deepEqual(fresh.c.slice(0,99),r.rows[0].c);
 for(const k of ['Q1','Q2','Q6','Q7','Q10']){const portion=(await db.query<any>('select potok_nutrition.staging_fact_portion_v25($1,$2,$3,$4,$5,12) r',[JSON.stringify(fresh.c),JSON.stringify(fresh.p),JSON.stringify(old),JSON.stringify(fresh.h),k])).rows[0].r;assert.equal(portion.referenceId,k);}
 // Cross-check all 36 generated witnesses using the independent actual SQL validator and exact source compiler.
 const matrix=JSON.parse(await readFile(matrixFixture,'utf8'));assert.equal(matrix.length,36);let checkedDays=0;
 for(const row of matrix){assert.equal(row.admitted.status,'WITNESS');const blocked=row.mode==='cut'?row.blocked:[...row.blocked,'REFERENCE_SINGLE_WALNUT_30G'];const result=(await db.query<any>('select potok_nutrition.staging_personal_goal_validate_v5($1,$2,$3,$4,$5) d',[JSON.stringify(row.week),JSON.stringify(fresh.c),row.mode,blocked,row.values])).rows[0].d;assert.equal(result.days.length,7);const exact=(await db.query<any>('select potok_nutrition.staging_fact_week_preview_v25($1,$2,$3,$4,$5,$6) p',[JSON.stringify(fresh.c),JSON.stringify(fresh.p),JSON.stringify(old),JSON.stringify(fresh.h),JSON.stringify(row.week),JSON.stringify(row.target)])).rows[0].p;assert.equal(exact.length,7);checkedDays+=exact.length;}
 console.log('V28 PASS independent SQL validation and reviewed source preview',matrix.length,'weeks',checkedDays,'days',checkedDays*4,'meals');
 await actor(owner,session);
 const oldctx=await decodeExclusionContextV12(await rpc('staging_personal_calendar_read_v17'));assert.equal(oldctx.draft?.catalogDigest,multiGoalDigestV4);assert.deepEqual(weekOfPersonalDraftV5(oldctx.draft!),witness.week);
 const oldshop=await rpc('staging_personal_exclusion_shopping_v12',[goal,1,1,7,0]);assert.equal(decodePersonalShoppingV6(oldshop,oldctx.draft!,oldctx.catalog,{fromDay:1,dayCount:7}).mealCount,28);
 const oldstatus=await status();assert(oldstatus.sourceReady);assert.equal(oldstatus.recorded[0].eventId,rec2.eventId);
 // New-only exclusion must not break a legacy plan/swap. Exercise and roll back just this local fixture branch.
 await db.exec('BEGIN');const excluded=await rpc('staging_personal_calendar_exclusions_v17',[0,['rye']]);const exctx=await decodeExclusionContextV12(excluded);assert.deepEqual(exctx.exclusions.blocked,['Q6']);assert(exctx.draft);
 let legacySwapped=false;for(let di=1;di<7&&!legacySwapped;di++)for(const mi of [1,2]){const opts=eligiblePersonalSwapsV5(exctx.catalog,exctx.draft!,di,mi);if(!opts.length)continue;const z=await rpc('staging_personal_calendar_swap_v17',[goal,digest,1,di+1,mi+1,opts[0].id,exctx.exclusions.revision,1]);assert.equal(z.draft.catalogDigest,multiGoalDigestV4);legacySwapped=true;break;}assert(legacySwapped);await db.exec('ROLLBACK');
 await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');await db.query("update public.user_goals set goal_type='gain',calories=3254,protein=158,fat=74,carbs=489,gender='male',current_weight=80,height=180 where user_id=$1",[owner]);await actor(owner,session);
 let ctx=await decodeExclusionContextV12(await rpc('staging_personal_calendar_read_v17'));assert.equal(ctx.catalog.length,104);assert.equal(ctx.draft,null);assert(ctx.target);
 const gen=generatePersonalReferenceWeekV5(ctx.catalog,ctx.target,{unavailable:ctx.exclusions.blocked});assert.equal(gen.status,'WITNESS');if(gen.status!=='WITNESS')throw Error('NO_WITNESS');
 assert(gen.week.flat(2).some(p=>/^Q/.test(p.id)));
 // Rotate an entire valid week so a new snack is available today; verifier still checks every rule.
 const snackDay=gen.week.findIndex(d=>d[3].some(p=>/^Q/.test(p.id)));assert(snackDay>=0);const week=[...gen.week.slice(snackDay),...gen.week.slice(0,snackDay)];
 const g=ctx.target.snapshot.goalRevision,td=ctx.target.targetDigest;
 const save=await rpc('staging_personal_calendar_save_v17',[g,td,rev,JSON.stringify(week),ctx.exclusions.revision,0,today,'Europe/Moscow']);
 ctx=await decodeExclusionContextV12(await rpc('staging_personal_calendar_read_v17'));assert.equal(ctx.draft?.catalogDigest,rev);assert.deepEqual(weekOfPersonalDraftV5(ctx.draft!),week);
 for(const period of [{fromDay:1,dayCount:1},{fromDay:2,dayCount:2},{fromDay:4,dayCount:3},{fromDay:1,dayCount:7}] as const){const shop=await rpc('staging_personal_exclusion_shopping_v12',[g,1,period.fromDay,period.dayCount,ctx.exclusions.revision]);assert.equal(decodePersonalShoppingV6(shop,ctx.draft!,ctx.catalog,period).mealCount,period.dayCount*4);}
 const sc=[g,td,1,1,ctx.exclusions.revision];const st=await rpc('staging_personal_fact_status_v25',sc);assert(st.sourceReady);assert.equal(st.preview.length,7);
 const request=crypto.randomUUID();const snack=await rpc('staging_personal_fact_record_v25',[...sc,1,4,request]);assert.equal(snack.status,'RECORDED');assert.deepEqual(snack.nutrition,st.preview[0].meals[3].nutrition);assert.deepEqual(await rpc('staging_personal_fact_record_v25',[...sc,1,4,request]),snack);
 const undoNew=await rpc('staging_personal_fact_undo_v25',[snack.eventId,crypto.randomUUID()]);assert.equal(undoNew.status,'RETRACTED');
 let swapped=false;
 for(let di=1;di<7&&!swapped;di++)for(const mi of [1,2]){const opts=eligiblePersonalSwapsV5(ctx.catalog,ctx.draft!,di,mi).filter(x=>!ctx.exclusions.blocked.includes(x.id));if(!opts.length)continue;const candidate=swapPersonalReferenceSideV5(ctx.catalog,ctx.target!,week,di,mi,opts[0].id,ctx.exclusions.blocked);const result=await rpc('staging_personal_calendar_swap_v17',[g,td,1,di+1,mi+1,opts[0].id,ctx.exclusions.revision,1]);const newer=await decodePersonalDraftV5(result.draft,ctx.catalog,ctx.target!);assert.equal(newer.catalogDigest,rev);assert.deepEqual(weekOfPersonalDraftV5(newer),candidate.week);let changed=0;for(let i=0;i<7;i++)for(let j=0;j<4;j++)if(JSON.stringify(week[i][j])!==JSON.stringify(candidate.week[i][j]))changed++;assert.equal(changed,1);swapped=true;break;}assert(swapped);
 const hist=await rpc('staging_personal_calendar_history_v17',[goal]);assert.deepEqual(weekOfPersonalDraftV5(await decodePersonalDraftV5(hist.draft,ctx.catalog)),witness.week);
 await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');assert.deepEqual((await db.query<any>("select md5(jsonb_agg(to_jsonb(d) order by id)::text) diary from public.food_diary_entries d")).rows[0],priorDiary);

 // V30: replay the full previously verified V28 journey before installing the new catalog.
 const v30heads=JSON.parse(await readFile(process.env.POTOK_V30_HEADS!,'utf8'));
 for(const h of v30heads){await db.query('insert into potok_food_evidence.exact_heads_v2 values($1,$2,$3,$4)',[h.id,h.state,h.revision,h.digest]);await db.query('insert into potok_food_evidence.exact_revisions_v2 values($1,$2,$3::jsonb,$4)',[h.revision,h.digest,JSON.stringify({sourceProposal:{numericInput:{mappedDecimalText:h.per100}}}),h.sourceDigest]);await db.query("insert into potok_food_evidence.current_heads_v1 values($1,$2,'CANONICAL_REVIEWED_REVISION',$3,$4)",[h.id,h.state,h.canonicalRevision,h.canonicalDigest]);await db.query('insert into potok_food_evidence.exact_sources_v2 values($1,$2,$3)',[h.sourceDigest,h.canonicalRevision,h.canonicalDigest]);}
 const sv29=await readFile(new URL('../../docs/premium/drafts/20261229_staging_snack_source_review_v29.sql',import.meta.url),'utf8');
 await db.exec(sv29.slice(sv29.indexOf('CREATE FUNCTION potok_nutrition.staging_source_review_payload_v29()'),sv29.indexOf('-- Only the two retained non-SR28 source formats')));
 // Exact reviewed status imported from independently observed Stage. No approval is simulated or written.
 await db.exec("CREATE FUNCTION potok_nutrition.staging_source_review_status_v29(jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{\"nutrition\":4}'::jsonb $$;");
 const fingerprint=async()=> (await db.query<any>("select md5(coalesce(jsonb_agg(to_jsonb(d) order by d.goal_revision,d.version)::text,'')) plan from potok_nutrition.staging_personal_goal_drafts_v5 d")).rows[0];
 const fp=await fingerprint(),v30=await readFile(new URL('../../docs/premium/drafts/20261229_staging_snack_catalog_v30.sql',import.meta.url),'utf8');
 await assert.rejects(db.exec(v30),/V30_WRONG_CLUSTER/);await db.exec('ROLLBACK');await db.exec(v30.replaceAll(cluster,"'7642734024280108049'"));
 assert.deepEqual(await fingerprint(),fp);
 const rev30='13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e';
 const ext=(await db.query<any>('select potok_nutrition.staging_snack_catalog_v30($1) c,potok_nutrition.staging_snack_heads_v30($1) h,potok_nutrition.staging_snack_payload_v30($1) p',[rev30])).rows[0];
 assert.equal(ext.c.length,110);assert.equal(ext.h.length,95);assert.deepEqual(ext.c.slice(0,104),fresh.c);
 for(const id of ['Q3','Q4','Q5','Q8','Q9','Q11']){const portion=(await db.query<any>('select potok_nutrition.staging_fact_portion_v25($1,$2,$3,$4,$5,12) r',[JSON.stringify(ext.c),JSON.stringify(ext.p),JSON.stringify(old),JSON.stringify(ext.h),id])).rows[0].r;assert.equal(portion.referenceId,id);console.log('V30 source-checked',id,portion.nutrition);}
 const matrix30=JSON.parse(await readFile(process.env.POTOK_V30_MATRIX!,'utf8'));assert.equal(matrix30.length,54);let days30=0;
 for(const row of matrix30){assert.equal(row.admitted.status,'WITNESS');const blocked=row.mode==='cut'?row.blocked:[...row.blocked,'REFERENCE_SINGLE_WALNUT_30G'];const result=(await db.query<any>('select potok_nutrition.staging_personal_goal_validate_v5($1,$2,$3,$4,$5) d',[JSON.stringify(row.week),JSON.stringify(ext.c),row.mode,blocked,row.values])).rows[0].d;assert.equal(result.days.length,7);const exact=(await db.query<any>('select potok_nutrition.staging_fact_week_preview_v25($1,$2,$3,$4,$5,$6) p',[JSON.stringify(ext.c),JSON.stringify(ext.p),JSON.stringify(old),JSON.stringify(ext.h),JSON.stringify(row.week),JSON.stringify(row.target)])).rows[0].p;assert.equal(exact.length,7);days30+=exact.length;}
 console.log('V30 PASS exact source-bound 54 weeks',days30,'days',days30*4,'meals');
 await actor(owner,session);const priorCtx=await decodeExclusionContextV12(await rpc('staging_personal_calendar_read_v17'));assert.equal(priorCtx.catalog.length,110);assert.equal(priorCtx.draft?.catalogDigest,rev);
 const priorShop=await rpc('staging_personal_exclusion_shopping_v12',[g,priorCtx.draft!.version,1,7,priorCtx.exclusions.revision]);assert.equal(decodePersonalShoppingV6(priorShop,priorCtx.draft!,priorCtx.catalog,{fromDay:1,dayCount:7}).mealCount,28);
 await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');await db.query("update public.user_goals set goal_type='weight-loss',calories=1712,protein=118,fat=52,carbs=193,gender='female',current_weight=60,height=165 where user_id=$1",[owner]);await actor(owner,session);
 let c30=await decodeExclusionContextV12(await rpc('staging_personal_calendar_read_v17'));assert(c30.target);assert.equal(c30.draft,null);
 const row30=matrix30.find(x=>x.profile==='F60'&&x.mode==='loss'&&x.keys.length===0);assert.deepEqual(c30.target!.values,row30.values);
 const di30=row30.week.findIndex(d=>d[3].some(p=>p.id==='Q11'));assert(di30>=0);
 const w30=[...row30.week.slice(di30),...row30.week.slice(0,di30)];const g30=c30.target!.snapshot.goalRevision,td30=c30.target!.targetDigest;
 await rpc('staging_personal_calendar_save_v17',[g30,td30,rev30,JSON.stringify(w30),c30.exclusions.revision,0,today,'Europe/Moscow']);c30=await decodeExclusionContextV12(await rpc('staging_personal_calendar_read_v17'));assert.equal(c30.draft?.catalogDigest,rev30);assert.deepEqual(weekOfPersonalDraftV5(c30.draft!),w30);
 for(const period of [{fromDay:1,dayCount:1},{fromDay:2,dayCount:2},{fromDay:4,dayCount:3},{fromDay:1,dayCount:7}] as const){const sh=await rpc('staging_personal_exclusion_shopping_v12',[g30,1,period.fromDay,period.dayCount,c30.exclusions.revision]);assert.equal(decodePersonalShoppingV6(sh,c30.draft!,c30.catalog,period).mealCount,period.dayCount*4);}
 const args30=[g30,td30,1,1,c30.exclusions.revision],st30=await rpc('staging_personal_fact_status_v25',args30);assert(st30.sourceReady);const req30=crypto.randomUUID();const rec30=await rpc('staging_personal_fact_record_v25',[...args30,1,4,req30]);assert.equal(rec30.status,'RECORDED');assert.deepEqual(rec30.nutrition,st30.preview[0].meals[3].nutrition);assert.deepEqual(await rpc('staging_personal_fact_record_v25',[...args30,1,4,req30]),rec30);assert.equal((await rpc('staging_personal_fact_undo_v25',[rec30.eventId,crypto.randomUUID()])).status,'RETRACTED');
 const ex30=await rpc('staging_personal_calendar_exclusions_v17',[c30.exclusions.revision,['dairy','strawberry']]);const checkedEx30=await decodeExclusionContextV12(ex30);assert(checkedEx30.previousPlanIncompatible);assert(['Q3','Q4','Q5','Q8','Q9','Q11'].every(k=>checkedEx30.exclusions.blocked.includes(k)));
 await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');assert.deepEqual((await db.query<any>("select md5(jsonb_agg(to_jsonb(d) order by id)::text) diary from public.food_diary_entries d")).rows[0],priorDiary);

 if(process.env.POTOK_V33_SQL_MATRIX){
  const before32=await fingerprint(),calendarFp=async()=> (await db.query<any>("select md5(coalesce(jsonb_agg(to_jsonb(d) order by d.goal_revision,d.version,d.calendar_revision)::text,'')) fp from potok_nutrition.staging_personal_calendar_v17 d")).rows[0],calendarBefore=await calendarFp();
  const diaryFp=async()=> (await db.query<any>("select md5(coalesce(jsonb_agg(to_jsonb(d) order by id)::text,'')) fp from public.food_diary_entries d")).rows[0],diaryBefore=await diaryFp();
  const v32=await readFile(new URL('../../docs/premium/drafts/20261229_staging_personal_periods_v32.sql',import.meta.url),'utf8');
  await assert.rejects(db.exec(v32),/V32_WRONG_CLUSTER/);await db.exec('ROLLBACK');await db.exec(v32.replaceAll(cluster,"'7642734024280108049'"));
  const v33=await readFile(new URL('../../docs/premium/drafts/20261229_staging_breakfast_catalog_v33.sql',import.meta.url),'utf8');
  await assert.rejects(db.exec(v33),/V33_WRONG_CLUSTER/);await db.exec('ROLLBACK');await db.exec(v33.replaceAll(cluster,"'7642734024280108049'"));
  assert.deepEqual(await fingerprint(),before32);assert.deepEqual(await calendarFp(),calendarBefore);assert.deepEqual(await diaryFp(),diaryBefore);
  const rev33=process.env.POTOK_V33_DIGEST!;
  const ext33=(await db.query<any>('select potok_nutrition.staging_breakfast_catalog_v33($1) c,potok_nutrition.staging_breakfast_heads_v33($1) h,potok_nutrition.staging_breakfast_payload_v33($1) p',[rev33])).rows[0];
  assert.equal(ext33.c.length,116);assert.deepEqual(ext33.c.slice(0,110),ext.c);assert.deepEqual(ext33.h,ext.h);
  for(const id of ['H1','H2','H3','H4','H5','H6'])for(const factor of id==='H6'?[12]:[12,15,18,21,24]){const portion=(await db.query<any>('select potok_nutrition.staging_fact_portion_v25($1,$2,$3,$4,$5,$6) r',[JSON.stringify(ext33.c),JSON.stringify(ext33.p),JSON.stringify(old),JSON.stringify(ext33.h),id,factor])).rows[0].r;assert.equal(portion.referenceId,id);}
  console.log('V33 PASS six breakfast recipes, all 26 portions, unchanged 95 reviewed source pins');
  if(process.env.POTOK_V34_TEST){
   const revisions=[multiGoalDigestV4,rev,rev30,rev33];
   const queryFor=async(revision:string)=>(await db.query<any>('select potok_nutrition.staging_breakfast_catalog_v33($1) c,potok_nutrition.staging_breakfast_payload_v33($1) p,potok_nutrition.staging_breakfast_heads_v33($1) h',[revision])).rows[0];
   const priorValues=[];for(const revision of revisions)priorValues.push(await queryFor(revision));
   const perfBefore=Date.now();await queryFor(rev33);const beforeMs=Date.now()-perfBefore;
   const v34=await readFile(new URL('../../docs/premium/drafts/20261229_staging_menu_cache_v34.sql',import.meta.url),'utf8');
   await assert.rejects(db.exec(v34),/V34_WRONG_CLUSTER/);await db.exec('ROLLBACK');await db.exec(v34.replaceAll(cluster,"'7642734024280108049'"));
   for(let i=0;i<revisions.length;i++)assert.deepEqual(await queryFor(revisions[i]),priorValues[i]);
   const perfAfter=Date.now();await queryFor(rev33);const afterMs=Date.now()-perfAfter;
   console.log('V34 PASS four exact catalog/payload/head snapshots unchanged; benchmark ms',beforeMs,afterMs);
   assert(afterMs<beforeMs);
   await db.exec('BEGIN');await assert.rejects(db.exec("update potok_nutrition.staging_menu_catalog_cache_v34 set catalog='[]'::jsonb"),/V34_CACHE_IMMUTABLE/);await db.exec('ROLLBACK');
   await db.exec('BEGIN');await db.exec("update potok_nutrition.staging_component_reference_v2 set payload=payload||jsonb_build_object('fixtureDrift',true)");await assert.rejects(queryFor(rev33),/V34_INPUT_DRIFT/);await db.exec('ROLLBACK');
   await db.exec('BEGIN');await db.query("insert into potok_food_evidence.exact_events_v2 values('INVALIDATION',$1)",[v30heads[0].revision]);await db.exec('SAVEPOINT source_fail');await assert.rejects(queryFor(rev33),/V34_SOURCE_CHANGED/);await db.exec('ROLLBACK TO SAVEPOINT source_fail');
   assert.deepEqual((await db.query<any>('select potok_nutrition.staging_breakfast_catalog_v33($1) c,potok_nutrition.staging_breakfast_payload_v33($1) p',[rev33])).rows[0],{c:priorValues[3].c,p:priorValues[3].p});
   assert.deepEqual(await queryFor(rev),priorValues[1]);await db.exec('ROLLBACK');
   await actor(owner,session);await assert.rejects(db.query('select * from potok_nutrition.staging_menu_catalog_cache_v34'),/permission denied/);await assert.rejects(db.query("select * from potok_nutrition.staging_menu_cache_read_v34($1,true)",[rev33]),/permission denied/);
   await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');assert.deepEqual(await fingerprint(),before32);assert.deepEqual(await calendarFp(),calendarBefore);assert.deepEqual(await diaryFp(),diaryBefore);
   if(process.env.POTOK_V34_REPRO){const user=JSON.parse(await readFile(process.env.POTOK_V34_REPRO,'utf8'));const t=Date.now();
    const validated=(await db.query<any>('select potok_nutrition.staging_personal_goal_validate_v5($1,$2,$3,$4,$5) d',[JSON.stringify(user.week),JSON.stringify(ext33.c),'loss',[...user.blocked,'REFERENCE_SINGLE_WALNUT_30G'],[1698,111,54,192]])).rows[0].d;assert.equal(validated.days.length,7);
    const exact=(await db.query<any>('select potok_nutrition.staging_fact_week_preview_v25($1,$2,$3,$4,$5,$6) p',[JSON.stringify(ext33.c),JSON.stringify(ext33.p),JSON.stringify(old),JSON.stringify(ext33.h),JSON.stringify(user.week),JSON.stringify(user.target)])).rows[0].p;assert.equal(exact.length,7);assert(exact.every(d=>d.meals.length===4));console.log('V34 PASS exact reported 1698 kcal goal with five exclusions, 7 days/28 meals; validation ms',Date.now()-t);}
   console.log('V34 PASS immutable cache, input drift, source invalidation, private access, all user data unchanged');
  }

  const matrix33=JSON.parse(await readFile(process.env.POTOK_V33_SQL_MATRIX,'utf8'));assert.equal(matrix33.length,108);
  let exactDays=0;
  for(const row of matrix33){
   const blocked=row.mode==='cut'?row.blocked:[...row.blocked,'REFERENCE_SINGLE_WALNUT_30G'];
   const valid=(await db.query<any>('select potok_nutrition.staging_personal_goal_validate_v5($1,$2,$3,$4,$5) d',[JSON.stringify(row.week),JSON.stringify(ext33.c),row.mode,blocked,row.values])).rows[0].d;assert.equal(valid.days.length,7);
   const exact=(await db.query<any>('select potok_nutrition.staging_fact_week_preview_v25($1,$2,$3,$4,$5,$6) p',[JSON.stringify(ext33.c),JSON.stringify(ext33.p),JSON.stringify(old),JSON.stringify(ext33.h),JSON.stringify(row.week),JSON.stringify(row.target)])).rows[0].p;assert.equal(exact.length,7);assert(exact.every(d=>d.meals.length===4));exactDays+=exact.length;
  }
  console.log('V33 PASS exact SQL',matrix33.length,'weeks',exactDays,'days',exactDays*4,'meals');
  await actor(owner,session);
  let ctx33=await decodeExclusionContextV12(await rpc('staging_personal_calendar_exclusions_v17',[checkedEx30.exclusions.revision,[]]));assert(ctx33.draft);assert.equal(ctx33.draft.catalogDigest,rev30);
  const oldVersion=ctx33.draft.version,oldGoal=ctx33.target!.snapshot.goalRevision,oldDigest=ctx33.target!.targetDigest,oldCalendar=decodePersonalCalendarV17((await rpc('staging_personal_calendar_read_v17')).calendar,ctx33.draft)!;
  const oldArgs=[oldGoal,oldDigest,oldVersion,oldCalendar.revision,ctx33.exclusions.revision];
  const priorStatus=await rpc('staging_personal_fact_status_v25',oldArgs);
  const freeSlots=['breakfast','lunch','dinner','snack'].map((m,i)=>({m,slot:i+1})).filter(x=>!priorStatus.recorded.some(y=>y.date===today&&y.mealType===x.m));assert(freeSlots.length>=2);
  const oldRecord=await rpc('staging_personal_fact_record_v25',[...oldArgs,1,freeSlots[0].slot,crypto.randomUUID()]);assert.equal(oldRecord.status,'RECORDED');
  const oldWeek=weekOfPersonalDraftV5(ctx33.draft),nextStart=shiftNutritionDate(today,7);
  const {generateVariedPersonalReferenceWeekV31}=await import('../../src/services/stagingMultiGoalVarietyV4');
  const alt=generateVariedPersonalReferenceWeekV31(ctx33.catalog,ctx33.target!,{startDate:nextStart,baseVersion:oldVersion,previousWeek:oldWeek,unavailable:ctx33.exclusions.blocked});
  assert.equal(alt.status,'WITNESS');if(alt.status!=='WITNESS')throw Error('missing next week');
  const nextPayload=[oldGoal,oldDigest,rev33,JSON.stringify(alt.week),ctx33.exclusions.revision,oldVersion,oldCalendar.revision,nextStart,'Europe/Moscow'];
  await assert.rejects(rpc('staging_personal_next_week_v32',[...nextPayload.slice(0,7),shiftNutritionDate(today,6),'Europe/Moscow']),/V32_NEXT_START/);
  await assert.rejects(rpc('staging_personal_next_week_v32',[...nextPayload.slice(0,3),JSON.stringify(oldWeek),...nextPayload.slice(4)]),/V32_IDENTICAL_MENU/);
  const nextStartClock=Date.now();const next=await rpc('staging_personal_next_week_v32',nextPayload);console.log('NEXT_WEEK_RPC_MS',Date.now()-nextStartClock);if(process.env.POTOK_V34_TEST)assert(Date.now()-nextStartClock<8000);assert.equal(next.draft.version,oldVersion+1);assert.equal(next.calendar.startDate,nextStart);
  await assert.rejects(rpc('staging_personal_next_week_v32',nextPayload),/V32_STALE_PERIOD/);
  const {decodePeriodsV32}=await import('../../src/services/stagingPersonalPeriodsV32');
  const periods=await decodePeriodsV32(await rpc('staging_personal_periods_v32',[0]));assert.equal(periods.periods.filter(p=>p.goalRevision===oldGoal).length,2);
  const savedOld=await rpc('staging_personal_period_history_v32',[oldGoal,oldVersion]);assert.deepEqual(weekOfPersonalDraftV5(await decodePersonalDraftV5(savedOld.draft,ctx33.catalog)),oldWeek);
  assert.equal(savedOld.calendar.startDate,today);
  const oldStatus=await rpc('staging_personal_fact_status_v25',oldArgs);assert(oldStatus.sourceReady);assert(oldStatus.recorded.some(x=>x.eventId===oldRecord.eventId));
  const nextArgs=[oldGoal,oldDigest,oldVersion+1,1,ctx33.exclusions.revision];
  const nextStatus=await rpc('staging_personal_fact_status_v25',nextArgs);assert(nextStatus.sourceReady);assert.equal(nextStatus.dateLocked,false);assert.equal(nextStatus.recorded.length,0);
  await assert.rejects(rpc('staging_personal_fact_record_v25',[...nextArgs,1,1,crypto.randomUUID()]),/V25_FUTURE_MEAL/);
  const oldAfter=await rpc('staging_personal_fact_record_v25',[...oldArgs,1,freeSlots[1].slot,crypto.randomUUID()]);assert.equal(oldAfter.status,'RECORDED');
  const oldShop=await rpc('staging_personal_exclusion_shopping_v12',[oldGoal,oldVersion,1,7,ctx33.exclusions.revision]);assert.equal(decodePersonalShoppingV6(oldShop,ctx33.draft,ctx33.catalog,{fromDay:1,dayCount:7}).mealCount,28);
  const nextDraft=await decodePersonalDraftV5(next.draft,ctx33.catalog,ctx33.target!);const newShop=await rpc('staging_personal_exclusion_shopping_v12',[oldGoal,oldVersion+1,1,7,ctx33.exclusions.revision]);assert.equal(decodePersonalShoppingV6(newShop,nextDraft,ctx33.catalog,{fromDay:1,dayCount:7}).mealCount,28);
  await assert.rejects(rpc('staging_personal_calendar_set_v17',[oldGoal,oldDigest,oldVersion+1,ctx33.exclusions.revision,1,shiftNutritionDate(today,6),'Europe/Moscow']),/V32_PERIOD_OVERLAP/);
  const moved=await rpc('staging_personal_calendar_set_v17',[oldGoal,oldDigest,oldVersion+1,ctx33.exclusions.revision,1,shiftNutritionDate(today,8),'Europe/Moscow']);assert.equal(moved.revision,2);
  await assert.rejects(rpc('staging_personal_fact_status_v25',nextArgs),/V25_STALE_PLAN/);
  const {eligiblePersonalSwapsV5}=await import('../../src/services/stagingPersonalGoalPilotV5');let swappedNew=false;
  for(let di=0;di<7&&!swappedNew;di++)for(const mi of [1,2]){for(const choice of eligiblePersonalSwapsV5(ctx33.catalog,nextDraft,di,mi)){
   try{const swapped=await rpc('staging_personal_calendar_swap_v17',[oldGoal,oldDigest,oldVersion+1,di+1,mi+1,choice.id,ctx33.exclusions.revision,2]);assert.equal(swapped.draft.version,oldVersion+2);assert.equal(swapped.calendar.startDate,moved.startDate);swappedNew=true;break;}
   catch(e){if(!String(e).includes('V25_EXACT_TARGET_BAND'))throw e;}
  }if(swappedNew)break;}
  assert(swappedNew);
  const updatedPeriods=await decodePeriodsV32(await rpc('staging_personal_periods_v32',[0]));assert.equal(updatedPeriods.periods.filter(p=>p.goalRevision===oldGoal).length,2);
  assert(updatedPeriods.periods.some(p=>p.goalRevision===oldGoal&&p.firstVersion===oldVersion+1&&p.version===oldVersion+2));

  await actor(other,otherSession);await assert.rejects(rpc('staging_personal_period_history_v32',[oldGoal,oldVersion]),/V32_STALE_PERIOD/);
  assert(!(await decodePeriodsV32(await rpc('staging_personal_periods_v32',[0]))).periods.some(p=>p.goalRevision===oldGoal));
  await actor(owner,session);
  if(process.env.POTOK_V33_BROWSER_DIST&&process.env.POTOK_CHROMIUM_MODULE){
   const {rehearseNextWeekBrowserV32}=await import('./staging-periods-v32-browser.mts');
   await rehearseNextWeekBrowserV32({owner,dist:process.env.POTOK_V33_BROWSER_DIST,rpc,module:process.env.POTOK_CHROMIUM_MODULE,row:async()=> (await db.query<any>('select * from public.user_goals where user_id=$1',[owner])).rows[0]});
  }
  assert.equal((await rpc('staging_personal_fact_undo_v25',[oldRecord.eventId,crypto.randomUUID()])).status,'RETRACTED');
  assert.equal((await rpc('staging_personal_fact_undo_v25',[oldAfter.eventId,crypto.randomUUID()])).status,'RETRACTED');
  await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');assert.deepEqual(await diaryFp(),diaryBefore);
  console.log('V32/V33 PASS atomic next week, no goal change, archive, old and new shopping, old active FACT after next, future block, undo, overlap, stale and foreign denial; diary unchanged after undo');
  // New goal still supports the normal initial-generation entry point.
  await db.query("update public.user_goals set goal_type='gain',calories=3254,protein=158,fat=74,carbs=489,gender='male',current_weight=80,height=180 where user_id=$1",[owner]);
  await actor(owner,session);
  let gain=await decodeExclusionContextV12(await rpc('staging_personal_calendar_read_v17'));
  assert(gain.target);assert.equal(gain.draft,null);assert.equal(gain.target.snapshot.goal,'gain');
  const gweek=generateVariedPersonalReferenceWeekV31(gain.catalog,gain.target,{startDate:today,baseVersion:0,unavailable:gain.exclusions.blocked});
  assert.equal(gweek.status,'WITNESS');if(gweek.status!=='WITNESS')throw Error('new goal no week');
  assert(new Set(gweek.week.map(d=>d[0][0].id)).size>=4);assert(gweek.week.some(d=>d[0][0].id.startsWith('H')));
  const gg=gain.target.snapshot.goalRevision,gt=gain.target.targetDigest;
  await rpc('staging_personal_calendar_save_v17',[gg,gt,rev33,JSON.stringify(gweek.week),gain.exclusions.revision,0,today,'Europe/Moscow']);
  gain=await decodeExclusionContextV12(await rpc('staging_personal_calendar_read_v17'));assert(gain.draft);assert.equal(gain.draft.catalogDigest,rev33);assert.deepEqual(weekOfPersonalDraftV5(gain.draft),gweek.week);
  const gs=await rpc('staging_personal_fact_status_v25',[gg,gt,1,1,gain.exclusions.revision]);assert(gs.sourceReady);assert.equal(gs.preview.length,7);
  const gp=await rpc('staging_personal_exclusion_shopping_v12',[gg,1,1,7,gain.exclusions.revision]);assert.equal(decodePersonalShoppingV6(gp,gain.draft,gain.catalog,{fromDay:1,dayCount:7}).mealCount,28);
  assert((await rpc('staging_personal_periods_v32',[0])).total>=3);
  await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');assert.deepEqual(await diaryFp(),diaryBefore);
  console.log('V33 PASS first new gain week, four or more different breakfasts, source-ready and shopping, older history and diary preserved');

 }
 await db.query("insert into potok_food_evidence.exact_events_v2 values('INVALIDATION',$1)",[v30heads[0].revision]);await assert.rejects(db.query('select potok_nutrition.staging_snack_heads_v30($1)',[rev30]),/V30_SOURCE_CHANGED/);assert.equal((await db.query<any>('select jsonb_array_length(potok_nutrition.staging_snack_heads_v30($1)) n',[rev])).rows[0].n,90);
 console.log('V30 PASS 99/104 historical plan, 110 catalog, shopping periods, journal explicitly recorded/replayed/undone, exclusions, source invalidation isolation');
 await db.query("insert into potok_food_evidence.exact_events_v2 values('INVALIDATION',$1)",[more[0].revision]);await assert.rejects(db.query('select potok_nutrition.staging_snack_heads_v28($1)',[rev]),/V28_SOURCE_CHANGED/);assert.equal((await db.query<any>('select jsonb_array_length(potok_nutrition.staging_fact_heads_v25()) n')).rows[0].n,86);
 console.log('V28 PASS old saved week and active FACT preserved; new 104 catalog; 5 source-bound snacks; 4 shopping ranges; new explicit snack FACT and undo; real source invalidation fails new only');
}finally{await db.close();}
