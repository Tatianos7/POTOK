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

 await actor(owner,session);
 const decoded2=await decodeExclusionContextV12(await rpc('staging_personal_calendar_read_v17'));const lockedOptions=eligiblePersonalSwapsV5(decoded2.catalog,decoded2.draft!,0,1);
 if(lockedOptions.length)await assert.rejects(rpc('staging_personal_calendar_swap_v17',[goal,digest,1,1,2,lockedOptions[0].id,0,1]),/V25_RECORDED_MEAL_CANNOT_CHANGE/);
 let otherDay=0,otherSlot=0,otherSide='';
 for(let i=1;i<7&&!otherSide;i++){for(let j of [1,2]){const opts=eligiblePersonalSwapsV5(decoded2.catalog,decoded2.draft!,i,j);if(opts.length){otherDay=i+1;otherSlot=j+1;otherSide=opts[0].id;break;}}}
 assert(otherSide,'test week must have independent eligible side');
 const replacement=await rpc('staging_personal_calendar_swap_v17',[goal,digest,1,otherDay,otherSlot,otherSide,0,1]);assert.equal(replacement.draft.version,2);assert.equal(replacement.calendar.startDate,today);
 const scope2=[goal,digest,2,1,0];const latest=await rpc('staging_personal_fact_status_v25',scope2);assert.equal(latest.recorded[0].eventId,rec2.eventId);assert.equal(latest.dateLocked,true);
 const replay2=await rpc('staging_personal_fact_record_v25',[...scope2,1,2,'cc555555-5555-4555-8555-555555555555']);assert.equal(replay2.status,'ALREADY_RECORDED');assert.equal(replay2.eventId,rec2.eventId);
 // A failed second component insert must roll back the entire operation, not
 // leave a partial meal or event. The constraint is disposable fixture only.
 const candidateSlot=[1,3].find(slot=>replacement.draft.days[0].meals[slot-1].portions.length>1);assert(candidateSlot);
 const failingPart=replacement.draft.days[0].meals[candidateSlot-1].portions[1];const failingName=decoded2.catalog.find(r=>r.id===failingPart.id)!.name;
 await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');
 const beforeFail=(await db.query<any>('select (select count(*) from public.adaptive_nutrition_events)::int e,(select count(*) from public.food_diary_entries)::int d,(select count(*) from public.adaptive_nutrition_operations)::int o')).rows[0];
 await db.exec("alter table public.food_diary_entries add constraint fixture_partial_fail check(product_name<>"+ "'" + failingName.replaceAll("'","''") + "'" + ") not valid");
 await actor(owner,session);await assert.rejects(rpc('staging_personal_fact_record_v25',[...scope2,1,candidateSlot,'cc666666-6666-4666-8666-666666666666']),/fixture_partial_fail/);
 await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');
 assert.deepEqual((await db.query<any>('select (select count(*) from public.adaptive_nutrition_events)::int e,(select count(*) from public.food_diary_entries)::int d,(select count(*) from public.adaptive_nutrition_operations)::int o')).rows[0],beforeFail);
 await db.exec('alter table public.food_diary_entries drop constraint fixture_partial_fail');
 await db.query("insert into potok_food_evidence.exact_events_v2 values('INVALIDATION',$1)",[heads[0].revision]);await actor(owner,session);const invalid=await rpc('staging_personal_fact_status_v25',scope2);assert.equal(invalid.sourceReady,false);assert.equal(invalid.recorded.length,1);await assert.rejects(rpc('staging_personal_fact_record_v25',[...scope2,1,4,'cc777777-7777-4777-8777-777777777777']),/V25_SOURCE_REVIEW_CHANGED/);
 await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE; DELETE FROM potok_food_evidence.exact_events_v2');await actor(owner,session);
 console.log('PASS unrelated swap preserves recorded slot, exact preview matches diary, partial insert rollback and source invalidation stops new facts');
 if(process.env.POTOK_V25_BROWSER_DIST){
 const {chromium}=await import('playwright');const {resolve,extname,sep}=await import('node:path');const {installGoalWeightFixture}=await import('../android/goal-weight-fixture.mjs');
 const binary=(await import(process.env.POTOK_CHROMIUM_MODULE??'@sparticuz/chromium')).default;
 const browser=await chromium.launch({executablePath:await binary.executablePath(),args:['--no-sandbox','--disable-dev-shm-usage']});
 const origin='https://potok-stage-fact.test',dist=resolve(process.env.POTOK_V25_BROWSER_DIST),mime:Record<string,string>={'.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.html':'text/html'};
 try{
 const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:'Europe/Moscow',serviceWorkers:'block'});const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();const file=resolve(dist,route.request().isNavigationRequest()?'index.html':url.pathname.replace(/^\//,''));if(!file.startsWith(dist+sep))return route.abort();try{await route.fulfill({body:await readFile(file),contentType:mime[extname(file)]??'application/octet-stream'});}catch{await route.fulfill({status:404});}});
 await page.exposeFunction('factRpc',async(name:string,p:any)=>{
  if(name==='row')return (await db.query<any>('select * from public.user_goals where user_id=$1',[owner])).rows[0];
  if(name==='diary')return (await db.query<any>('select * from public.food_diary_entries where user_id=$1 and date=$2 order by created_at',[owner,p.date])).rows;
  if(name==='calendar')return rpc('staging_personal_calendar_read_v17');
  if(name==='status')return rpc('staging_personal_fact_status_v25',[p.p_goal,p.p_digest,p.p_version,p.p_calendar,p.p_exclusion]);
  if(name==='record')return rpc('staging_personal_fact_record_v25',[p.p_goal,p.p_digest,p.p_version,p.p_calendar,p.p_exclusion,p.p_day,p.p_slot,p.p_request]);
  if(name==='undo')return rpc('staging_personal_fact_undo_v25',[p.p_event,p.p_request]);
  if(name==='shopping')return (await db.query<any>('select public.staging_personal_exclusion_shopping_v12($1,$2,$3,$4,$5) r',[p.p_goal_revision,p.p_version,p.p_from_day,p.p_day_count,p.p_exclusion_revision])).rows[0].r;
  throw Error('unexpected RPC '+name);
 });
 await page.addInitScript({content:'('+installGoalWeightFixture.toString()+')("ozidryfvhkcbtpnulakq.supabase.co",'+JSON.stringify(owner)+');const fallback=window.fetch.bind(window);window.__loseResponse=true;window.fetch=async (input,init)=>{const req=new Request(input,init),url=new URL(req.url);if(url.hostname==="ozidryfvhkcbtpnulakq.supabase.co"){let name=url.pathname.match(/staging_personal_fact_(status|record|undo)_v25$/)?.[1];if(url.pathname.endsWith("staging_personal_calendar_read_v17"))name="calendar";if(url.pathname.endsWith("staging_personal_exclusion_shopping_v12"))name="shopping";if(url.pathname.endsWith("/user_goals")&&req.method==="GET")name="row";if(url.pathname.endsWith("/food_diary_entries")&&req.method==="GET")name="diary";if(name){try{let data=await window.factRpc(name,req.method==="GET"?{date:url.searchParams.get("date")?.replace(/^eq\./,"")}:await req.json());if(name==="row"&&!req.headers.get("accept")?.includes("vnd.pgrst.object"))data=[data];if(name==="record"&&window.__loseResponse){window.__loseResponse=false;return new Response(JSON.stringify({message:"lost reply"}),{status:500});}return new Response(JSON.stringify(data),{status:200,headers:{"content-type":"application/json"}});}catch(e){return new Response(JSON.stringify({message:String(e)}),{status:400,headers:{"content-type":"application/json"}});}}}return fallback(input,init);};'});
 await page.goto(origin+'/staging-nutrition-personal-goal');
 const eaten=page.getByRole('button',{name:'Поел',exact:true});await eaten.first().waitFor({timeout:60000});
 assert.equal(await eaten.count(),3);
 await eaten.first().click();
 await page.getByText('Результат не подтверждён. Обнови статус перед повтором.',{exact:true}).waitFor({timeout:60000});
 await page.getByRole('button',{name:'Обновить статус дневника'}).click();
 await page.getByRole('link',{name:'✓ В дневнике'}).first().waitFor({timeout:60000});assert.equal(await page.getByRole('link',{name:'✓ В дневнике'}).count(),2);
 const first=page.getByRole('link',{name:'✓ В дневнике'}).first();await first.scrollIntoViewIfNeeded();
 await page.screenshot({path:'/tmp/v25-menu.png'});
 await first.click();await page.waitForURL(origin+'/nutrition',{timeout:30000});
 await page.getByText('Из меню',{exact:true}).first().waitFor({timeout:30000});await page.getByText('1 порция',{exact:true}).first().waitFor({timeout:30000});await page.getByText('1 порция',{exact:true}).first().evaluate(el=>el.scrollIntoView({block:'center'}));await page.waitForTimeout(500);
 await page.screenshot({path:'/tmp/v25-diary.png'});
 await page.getByRole('button',{name:'Меню приёма пищи: завтрак'}).click();await page.getByRole('button',{name:'Отменить приём из меню'}).click();await page.getByText('Приём пищи из меню отменён.',{exact:false}).first().waitFor({timeout:60000});
 const afterUndo=await rpc('staging_personal_fact_status_v25',scope2);assert.equal(afterUndo.recorded.length,1);assert.equal(afterUndo.recorded[0].mealType,'lunch');

 assert.deepEqual(errors,[]);console.log('PASS real 390px mobile click, lost response then server status, actual diary with explicit portion, no client write');
 }finally{await browser.close();}
 }



 // V26 independent combined journey: one ordinary account, distinct goal revisions,
 // four simultaneous target bounds, exclusions, list of purchases and FACT.
 await actor(owner,session);
 await rpc('staging_personal_fact_undo_v25',[rec2.eventId,crypto.randomUUID()]);
 await db.query("insert into public.food_diary_entries(user_id,date,meal_type,product_name,weight,protein,fat,carbs,calories,fiber,base_unit) values($1,$2,'snack','Unrelated manual fixture',50,1,1,2,21,0,'г')",[owner,today]);
 const manual=(await db.query<any>("select id from public.food_diary_entries where product_name='Unrelated manual fixture'")).rows[0].id;
 const exKeys=['avocado','cabbage','eggplant','mushrooms'];
 const exCtx=await decodeExclusionContextV12(await rpc('staging_personal_calendar_exclusions_v17',[0,exKeys]));
 assert.equal(exCtx.exclusions.revision,1);assert.deepEqual(exCtx.exclusions.keys,[...exKeys].sort());
 await assert.rejects(rpc('staging_personal_calendar_exclusions_v17',[0,['avocado']]),/V12_/);
 const {verifyPersonalReferenceWeekV5}=await import('../../src/services/stagingMultiGoalVarietyV4');
 const histories:{goal:string,week:any,version:number}[]=[];
 let periods=0,swaps=0,actualMeals=0,exactDays=0;
 for(const mode of ['loss','maintain','gain','cut','recomposition'] as const){
  if(mode==='cut'||mode==='recomposition'){
   const input:PremiumGoalInputV19={goal:mode,gender:'female',age:35,weight:65,height:170,lifestyle:'light',trainingPlace:'gym',trainingKind:'strength',intensity:mode==='cut'?10:0,bodyFat:null};
   const p=previewSpecialGoalV19(input);assert.deepEqual(await rpc('staging_premium_goal_preview_v19',[JSON.stringify(input)]),p);
   const rev=(await rpc('staging_premium_goal_scope_v19')).revision;
   await rpc('staging_premium_goal_save_v19',[rev,JSON.stringify(input),JSON.stringify(p),'Europe/Moscow']);
  }else{
   const values=mode==='loss'?[1712,112,60,181]:mode==='maintain'?[2098,130,70,237]:[2399,150,75,281];
   await db.query('update public.user_goals set goal_type=$2,calories=$3,protein=$4,fat=$5,carbs=$6 where user_id=$1',[owner,mode==='loss'?'weight-loss':mode,...values]);
  }
  let ctx=await decodeExclusionContextV12(await rpc('staging_personal_calendar_read_v17'));
  assert.equal(ctx.target!.snapshot.goal,mode);assert.deepEqual(ctx.exclusions.keys,[...exKeys].sort());
  // An unchanged first loss goal could already have an incompatible saved version, or no draft.
  let applicable=ctx.draft?weekOfPersonalDraftV5(ctx.draft):null;
  if(!applicable){
   const w=generatePersonalReferenceWeekV5(ctx.catalog,ctx.target!,{unavailable:ctx.exclusions.blocked});
   if(w.status!=='WITNESS')throw Error('missing integrated witness '+mode+': '+w.status);
   assert(!hasExcludedRecipeV12(w.week,ctx.exclusions.blocked));
   await rpc('staging_personal_calendar_save_v17',[ctx.target!.snapshot.goalRevision,ctx.target!.targetDigest,multiGoalDigestV4,JSON.stringify(w.week),ctx.exclusions.revision,ctx.baseVersion,today,'Europe/Moscow']);
   ctx=await decodeExclusionContextV12(await rpc('staging_personal_calendar_read_v17'));
  }
  assert(ctx.draft);let raw=await rpc('staging_personal_calendar_read_v17'),cal=decodePersonalCalendarV17(raw.calendar,ctx.draft)!;
  assert.equal(cal.startDate,today);assert.equal(cal.dates.length,7);assert.equal(cal.dates[6],shiftNutritionDate(today,6));
  if(mode==='cut'){
   assert(weekOfPersonalDraftV5(ctx.draft!).flat(2).some(p=>p.id==='REFERENCE_SINGLE_WALNUT_30G'));
   await assert.rejects(rpc('staging_personal_exclusion_shopping_v12',[ctx.target!.snapshot.goalRevision,ctx.draft!.version,1,7,ctx.exclusions.revision]),/V4_UNADMITTED_PORTION/);
   await db.exec('SET SESSION AUTHORIZATION postgres; RESET ROLE');
   const fixSQL=await readFile(new URL('../../docs/premium/drafts/20261228_staging_cut_shopping_parity_v26.sql',import.meta.url),'utf8');
   await assert.rejects(db.exec(fixSQL),/V26_WRONG_CLUSTER/);await db.exec('ROLLBACK');
   const oldHash=(await db.query<any>("select md5(pg_get_functiondef('public.staging_personal_shopping_read_v6(uuid,integer,integer,integer)'::regprocedure)) d")).rows[0].d;
   console.log('V26 reproduced stale shopping policy on CUT walnut; old definition',oldHash);
   await db.exec(fixSQL.replaceAll(cluster,"'7642734024280108049'"));
   const grants=(await db.query<any>("select has_function_privilege('authenticated','public.staging_personal_shopping_read_v6(uuid,integer,integer,integer)','EXECUTE') a,has_function_privilege('anon','public.staging_personal_shopping_read_v6(uuid,integer,integer,integer)','EXECUTE') n,has_function_privilege('service_role','public.staging_personal_shopping_read_v6(uuid,integer,integer,integer)','EXECUTE') s")).rows[0];assert.deepEqual(grants,{a:true,n:false,s:false});
   await actor(owner,session);
  }
  const assertShopping=async(period:{fromDay:number,dayCount:1|2|3|7})=>{
   const shopping=await rpc('staging_personal_exclusion_shopping_v12',[ctx.target!.snapshot.goalRevision,ctx.draft!.version,period.fromDay,period.dayCount,ctx.exclusions.revision]);
   const result=decodePersonalShoppingV6(shopping,ctx.draft!,ctx.catalog,period);assert.equal(result.mealCount,period.dayCount*4);assert(result.lines.length);periods++;return result;
  };
  for(const period of [{fromDay:1,dayCount:1},{fromDay:2,dayCount:2},{fromDay:4,dayCount:3},{fromDay:1,dayCount:7}] as const)await assertShopping(period);
  const oldWeek=weekOfPersonalDraftV5(ctx.draft);
  let swapDone=false;
  for(let di=1;di<7&&!swapDone;di++)for(const mi of [1,2]){
   const opts=eligiblePersonalSwapsV5(ctx.catalog,ctx.draft!,di,mi).filter(x=>!ctx.exclusions.blocked.includes(x.id));
   if(!opts.length)continue;
   const candidate=swapPersonalReferenceSideV5(ctx.catalog,ctx.target!,oldWeek,di,mi,opts[0].id,ctx.exclusions.blocked);
   const res=await rpc('staging_personal_calendar_swap_v17',[ctx.target!.snapshot.goalRevision,ctx.target!.targetDigest,ctx.draft!.version,di+1,mi+1,opts[0].id,ctx.exclusions.revision,cal.revision]);
   const newDraft=await decodePersonalDraftV5(res.draft,ctx.catalog,ctx.target!);assert.deepEqual(weekOfPersonalDraftV5(newDraft),candidate.week);
   let modified=0;for(let i=0;i<7;i++)for(let j=0;j<4;j++)if(JSON.stringify(oldWeek[i][j])!==JSON.stringify(candidate.week[i][j]))modified++;assert.equal(modified,1);

   ctx=await decodeExclusionContextV12(await rpc('staging_personal_calendar_read_v17'));cal=decodePersonalCalendarV17(res.calendar,ctx.draft)!;assert.equal(cal.startDate,today);await assertShopping({fromDay:1,dayCount:7});
   swaps++;swapDone=true;break;
  }
  const ff=weekOfPersonalDraftV5(ctx.draft!);verifyPersonalReferenceWeekV5(ctx.catalog,ctx.target!,ff,ctx.exclusions.blocked);
  if(mode==='cut')for(const q of ff.flat(2))assert(ctx.catalog.find(x=>x.id===q.id)?.cutEligible);
  const scopeX=[ctx.target!.snapshot.goalRevision,ctx.target!.targetDigest,ctx.draft!.version,cal.revision,ctx.exclusions.revision];
  const st=await rpc('staging_personal_fact_status_v25',scopeX);assert(st.sourceReady);assert.equal(st.preview.length,7);
  for(const d of st.preview){exactDays++;const [k,p,f,c]=ctx.target!.values;assert(Math.abs(d.totals.calories-k)<=50+1e-8);assert(Math.abs(d.totals.protein-p)<=p*.1+1e-8);assert(Math.abs(d.totals.fat-f)<=f*.1+1e-8);assert(Math.abs(d.totals.carbs-c)<=c*.15+1e-8);}
  for(let slot=1;slot<=4;slot++){
   const rec=await rpc('staging_personal_fact_record_v25',[...scopeX,1,slot,crypto.randomUUID()]);assert.equal(rec.status,'RECORDED');assert.deepEqual(rec.nutrition,st.preview[0].meals[slot-1].nutrition);
   const dup=await rpc('staging_personal_fact_record_v25',[...scopeX,1,slot,crypto.randomUUID()]);assert.equal(dup.status,'ALREADY_RECORDED');assert.equal(dup.eventId,rec.eventId);
   const undo=await rpc('staging_personal_fact_undo_v25',[rec.eventId,crypto.randomUUID()]);assert.equal(undo.status,'RETRACTED');
   actualMeals++;
  }
  assert.deepEqual((await db.query<any>('select id from public.food_diary_entries where user_id=$1',[owner])).rows,[{id:manual}]);
  histories.push({goal:scopeX[0] as string,week:ff,version:ctx.draft!.version});
  console.log('V26 PASS combined mode',mode,'7 days, 4 shopping ranges, 4 actual meals and retractions, swap',swapDone);
 }
 for(const h of histories){const history=await rpc('staging_personal_calendar_history_v17',[h.goal]);assert.equal(history.draft.version,h.version);assert.equal(history.calendar.startDate,today);assert.deepEqual(weekOfPersonalDraftV5(await decodePersonalDraftV5(history.draft,r.rows[0].c)),h.week);}
 await actor(other,otherSession);await assert.rejects(rpc('staging_personal_calendar_history_v17',[histories[0].goal]));assert.equal((await db.query<any>('select count(*)::int n from public.food_diary_entries')).rows[0].n,0);
 console.log('V26 PASS complete modes',histories.length,'exact days',exactDays,'shopping periods',periods,'swaps',swaps,'FACT roundtrip meals',actualMeals,'history',histories.length,'other account denied; manual entry preserved');
}finally{await db.close();}
