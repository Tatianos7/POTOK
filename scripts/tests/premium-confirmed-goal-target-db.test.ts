/** Disposable embedded PostgreSQL only. No Supabase connection or actual user data.
 * Set POTOK_PGLITE_MODULE to pinned local @electric-sql/pglite dist/index.js.
 * Uses the exact captured Staging request body and existing canonical SQL functions;
 * only auth/entitlement/account gate and surrounding tables are synthetic fixtures.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {decodeTrustedGenerationInputV1} from '../../src/utils/adaptiveNutritionGraphV2';
const configured=process.env.POTOK_PGLITE_MODULE;
if(!configured)throw new Error('Provide pinned local POTOK_PGLITE_MODULE (no external database)');
const url=pathToFileURL(configured);
const {PGlite}=await import(url.href);
const {pgcrypto}=await import(new URL('./contrib/pgcrypto.js',url).href);
const root=new URL('../../',import.meta.url);
const read=(path:string)=>readFile(new URL(path,root),'utf8');
const [draft,baseline,publisherBaseline,canonicalSource,requireSource]=await Promise.all([
 read('docs/premium/drafts/20261224_staging_confirmed_goal_target_v1.sql'),
 read('scripts/tests/fixtures/staging-generation-request-baseline-20261224.sql'),
 read('scripts/tests/fixtures/staging-catalog-publication-baseline-20261225.sql'),
 read('docs/premium/drafts/20261129_production_adaptive_runtime_activation_v1.sql'),
 read('docs/premium/drafts/20261129_production_graph_v2_compat_v1.sql'),
]);
function fn(source:string,name:string){const start=source.indexOf('CREATE FUNCTION potok_nutrition.'+name+'(');assert.ok(start>=0);const end=source.indexOf('$function$;',start);assert.ok(end>start);return source.slice(start,end+'$function$;'.length);}
const id=(n:number)=>'55b89000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=id(1),B=id(2),FREE=id(3),goalA=id(11),goalB=id(12),goalFree=id(13),policy='55b89e33-34dc-5ba9-a356-939de8f1b120',key=id(99);
const protocol='potok-adaptive-generation-request-v2';
const rows=async(db:any,sql:string,params:unknown[]=[]) => (await db.query(sql,params)).rows;
const scalar=async(db:any,sql:string,params:unknown[]=[])=>Object.values((await rows(db,sql,params))[0])[0];
const count=(db:any,table:string)=>scalar(db,'select count(*)::int from '+table);
const targetTable='potok_nutrition.adaptive_nutrition_goal_targets_v1';
const requestTable='potok_nutrition.adaptive_nutrition_generation_requests_v2';
async function prep(db:any,installDraft=true){
  await db.exec(`
   CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
   CREATE SCHEMA auth; CREATE SCHEMA potok_control; CREATE SCHEMA potok_nutrition; CREATE SCHEMA extensions;
   CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
   CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('test.account',true),'')::uuid$$;
   CREATE TABLE potok_control.access_attestations(account_id uuid, capability text, issued_at timestamptz, lineage_sequence int, attestation_id uuid, active boolean);
   CREATE FUNCTION potok_control.is_effective_entitlement_v2(uuid,text,timestamptz) RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT coalesce((SELECT active FROM potok_control.access_attestations WHERE account_id=$1 AND capability=$2 AND issued_at<=$3 ORDER BY lineage_sequence DESC LIMIT 1),false)
   $$;
   CREATE FUNCTION potok_nutrition.acquire_shared_account_gate_v1(uuid) RETURNS void LANGUAGE plpgsql AS $$BEGIN IF $1 IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'forbidden'; END IF; END$$;
   CREATE TABLE public.user_goals(user_id uuid PRIMARY KEY,goal_revision uuid NOT NULL,goal_type text,age integer,calories integer,protein numeric(6,2),fat numeric(6,2),carbs numeric(6,2),
     current_weight numeric,target_weight numeric,start_date date,end_date date,months_to_goal numeric,bmr numeric,tdee numeric,training_place text,gender text,height numeric,lifestyle text,intensity text);
   CREATE TABLE public.user_premium_plan_selections(id uuid PRIMARY KEY,user_id uuid,goal_revision uuid,contract_version int,status text,plan_revision uuid,week_anchor date,timezone text,origin_lineage jsonb);
   CREATE TABLE public.adaptive_nutrition_operations(user_id uuid,idempotency_key text,operation_id uuid PRIMARY KEY,selection_id uuid,contract_version text,action_type text,canonical_request bytea,digest_version text,request_digest bytea,outcome text,UNIQUE(user_id,idempotency_key));
   CREATE TABLE potok_nutrition.nutrition_authority_heads_v1(account_id uuid PRIMARY KEY,current_preference_revision uuid,current_safety_revision uuid);
   CREATE TABLE potok_nutrition.nutrition_preference_snapshots_v1(account_id uuid,revision_id uuid,dietary_pattern text,excluded_meal_types text[],excluded_ingredient_ids uuid[],excluded_recipe_ids uuid[]);
   CREATE TABLE potok_nutrition.nutrition_safety_snapshots_v1(account_id uuid,revision_id uuid,declared_allergen_codes text[],declared_intolerance_codes text[],dietary_hard_exclusion_codes text[]);
   CREATE TABLE potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2(singleton bool PRIMARY KEY,current_manifest_revision uuid);
   CREATE TABLE potok_nutrition.adaptive_nutrition_candidate_manifests_v2(manifest_revision uuid PRIMARY KEY,publication_state text,canonical_bytes bytea,canonical_digest bytea);
   CREATE TABLE potok_nutrition.adaptive_nutrition_candidate_manifest_entries_v2(manifest_revision uuid,allowed_meal_types text[]);
   CREATE TABLE potok_nutrition.adaptive_nutrition_generation_policy_head_v2(singleton bool PRIMARY KEY,target_policy_revision uuid,composition_policy_revision uuid,validation_policy_revision uuid,optimization_policy_revision uuid,generation_policy_revision uuid,publication_state text);
   CREATE TABLE ${targetTable}(account_id uuid,goal_revision uuid,target_policy_revision uuid,canonical_bytes bytea,canonical_snapshot jsonb,canonical_digest bytea,evidence_ref text,PRIMARY KEY(account_id,goal_revision,target_policy_revision));
   CREATE TABLE ${requestTable}(account_id uuid,request_operation_id uuid PRIMARY KEY,selection_id uuid UNIQUE,request_idempotency_key uuid,attempt_operation_id uuid,attempt_idempotency_key uuid,record_idempotency_key uuid,activation_idempotency_key uuid,proposed_plan_revision uuid,generation_input_canonical bytea,generation_input_digest bytea,status text,reason_code text,UNIQUE(account_id,request_idempotency_key));
   CREATE TABLE public.food_diary_entries(id int PRIMARY KEY,user_id uuid,note text);
   ALTER TABLE ${targetTable} ENABLE ROW LEVEL SECURITY; ALTER TABLE ${targetTable} FORCE ROW LEVEL SECURITY;
   REVOKE ALL ON ${targetTable} FROM PUBLIC,anon,authenticated,service_role;
   CREATE FUNCTION potok_nutrition.goal_target_immutable_test() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'immutable'; END$$;
   CREATE TRIGGER immutable_test BEFORE UPDATE OR DELETE OR TRUNCATE ON ${targetTable} FOR EACH STATEMENT EXECUTE FUNCTION potok_nutrition.goal_target_immutable_test();
   CREATE FUNCTION potok_nutrition.generation_request_status_json_v2(uuid,text,text) RETURNS jsonb LANGUAGE sql AS $$SELECT jsonb_build_object('contract','potok-adaptive-generation-request-status-v2','requestOperationId',$1,'status',$2,'retryable',$2 NOT IN ('ACTIVE','REJECTED','CONFLICT'),'reasonCode',$3)$$;
   GRANT USAGE ON SCHEMA auth,potok_nutrition TO authenticated,anon,service_role;
  `);
  await db.exec(fn(canonicalSource,'json_has_duplicate_keys_v1'));await db.exec(fn(canonicalSource,'canonical_jsonb_text_v1'));
  await db.exec(fn(requireSource,'require_canonical_json_v2'));await db.exec(baseline);
  const fingerprint=await scalar(db,"select md5(pg_get_functiondef('public.adaptive_nutrition_request_generation_v2(text,uuid)'::regprocedure))");
  assert.equal(fingerprint,'a75102ee9331dabcff785ea068f9381f','exact Staging function precondition');
  await db.exec('revoke all on function public.adaptive_nutrition_request_generation_v2(text,uuid) from PUBLIC,anon,service_role; grant execute on function public.adaptive_nutrition_request_generation_v2(text,uuid) to authenticated;');
  for(const [i,user,rev] of [[1,A,goalA],[2,B,goalB],[3,FREE,goalFree]] as const){
    await db.query("insert into public.user_goals(user_id,goal_revision,goal_type,age,calories,protein,fat,carbs) values ($1,$2,'Похудение',35,1703,145,65,134)",[user,rev]);
    await db.query("insert into potok_control.access_attestations values($1,'premium',now()-interval '1 second',1,$2,$3)",[user,id(20+i),user!==FREE]);
    await db.query("insert into public.user_premium_plan_selections values($1,$2,$3,1,'pending_generation',null,date_trunc('week',now() at time zone 'UTC')::date,'UTC',jsonb_build_object('provisionOperationId',$4::uuid))",[id(30+i),user,rev,id(40+i)]);
    await db.query("insert into potok_nutrition.nutrition_authority_heads_v1 values($1,$2,$3)",[user,id(50+i),id(60+i)]);
    await db.query("insert into potok_nutrition.nutrition_preference_snapshots_v1 values($1,$2,'UNSPECIFIED','{}','{}','{}')",[user,id(50+i)]);
    await db.query("insert into potok_nutrition.nutrition_safety_snapshots_v1 values($1,$2,'{}','{}','{}')",[user,id(60+i)]);
    await db.query("insert into food_diary_entries values ($1,$2,'existing fixture')",[i,user]);
  }
  await db.exec(fn((await read('docs/premium/drafts/20260921_adaptive_nutrition_persistence_v1.sql')),'advance_goal_revision_v1'));
  await db.exec('create trigger goal_revision_test before insert or update on public.user_goals for each row execute function potok_nutrition.advance_goal_revision_v1()');
  await db.exec(publisherBaseline);
  await db.exec('revoke all on function potok_nutrition.publish_candidate_manifest_v2(bytea,uuid,uuid,uuid) from PUBLIC,anon,authenticated,service_role;');
  assert.equal(await scalar(db,"select md5(pg_get_functiondef('potok_nutrition.publish_candidate_manifest_v2(bytea,uuid,uuid,uuid)'::regprocedure))"),'181a35f43a9f0f718e921c93ea84eca3');
  if(installDraft)await db.exec(draft);
}
async function publishFixture(db:any,rev=policy,meals=['breakfast','lunch','dinner','snack']){
  await db.query("insert into potok_nutrition.adaptive_nutrition_candidate_manifests_v2 values ($1,'PUBLISHED',convert_to('{}','UTF8'),extensions.digest(convert_to('{}','UTF8'),'sha256'))",[id(70)]);
  await db.query('insert into potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2 values(true,$1)',[id(70)]);
  await db.query('insert into potok_nutrition.adaptive_nutrition_candidate_manifest_entries_v2 values($1,$2)',[id(70),meals]);
  await db.query("insert into potok_nutrition.adaptive_nutrition_generation_policy_head_v2 values(true,$1,$2,$3,$4,$5,'PUBLISHED')",[rev,id(71),id(72),id(73),id(74)]);
}
async function request(db:any,user:string,k=key,role='authenticated'){
  await db.query("select set_config('test.account',$1,false)",[user]);
  await db.exec('set role '+role);
  try{return await scalar(db,'select public.adaptive_nutrition_request_generation_v2($1,$2::uuid)',[protocol,k]);}
  finally{await db.exec('reset role');}
}
async function noNew(db:any){assert.equal(await count(db,targetTable),0);assert.equal(await count(db,requestTable),0);assert.equal(await count(db,'public.adaptive_nutrition_operations'),0);assert.equal(await count(db,'food_diary_entries'),3);}
async function isolated(t:any){const db=new PGlite({extensions:{pgcrypto}});t.after(()=>db.close());await prep(db);return db;}

test('draft installation keeps authorizations, no new data, no published policies and no direct app access',async t=>{
  const db=await isolated(t);await noNew(db);assert.equal(await count(db,'potok_nutrition.adaptive_nutrition_generation_policy_head_v2'),0);
  for(const role of ['anon','authenticated','service_role']){
    assert.equal(await scalar(db,"select has_function_privilege($1,'potok_nutrition.prepare_confirmed_goal_target_v1(uuid,uuid,uuid)','EXECUTE')",[role]),false);
    assert.equal(await scalar(db,"select has_table_privilege($1,$2,'INSERT')",[role,targetTable]),false);
  }
  await assert.rejects(request(db,A),/GENERATOR_NOT_READY/);await noNew(db);
});
test('confirmed 1703 goal -> exact target envelope and durable request, repeats once without diary/goal edits',async t=>{
  const db=await isolated(t);await publishFixture(db);
  const before=await rows(db,'select * from user_goals order by user_id');
  const first:any=await request(db,A);const replay=await request(db,A);
  assert.deepEqual(replay,first);assert.equal(first.status,'REQUESTED');
  assert.equal(await count(db,targetTable),1);assert.equal(await count(db,requestTable),1);
  assert.equal(await count(db,'public.adaptive_nutrition_operations'),1);
  const [stored]=await rows(db,`select account_id,canonical_snapshot,convert_from(canonical_bytes,'UTF8') bytes,encode(canonical_digest,'hex') digest from ${targetTable}`);
  const target=stored.canonical_snapshot;
  assert.equal(stored.account_id,A);assert.deepEqual(target,{
    contract:'potok-adaptive-goal-nutrition-target-v1',goalRevision:goalA,targetPolicyRevision:policy,
    calories:{target:'1703.000',min:'1653.000',max:'1753.000'},
    protein:{target:'145.000',min:'130.500',max:'159.500'},
    fat:{target:'65.000',min:'58.500',max:'71.500'},
    carbs:{target:'134.000',min:'113.900',max:'154.100'},fiber:null,
  });
  assert.equal(stored.digest,createHash('sha256').update(stored.bytes).digest('hex'));
  const [bound]=await rows(db,`select convert_from(generation_input_canonical,'UTF8') as input from ${requestTable}`);
  const decoded=decodeTrustedGenerationInputV1(JSON.parse(bound.input));
  assert.deepEqual(decoded.goalNutritionTarget,target);assert.equal(decoded.accountId,A);
  await assert.rejects(request(db,A,id(98)),/GENERATION_REQUEST_ALREADY_EXISTS/);
  assert.deepEqual(await rows(db,'select * from user_goals order by user_id'),before);
  assert.equal(await count(db,'food_diary_entries'),3);
});
test('free and anonymous denied; two premium accounts cannot share target or request identity',async t=>{
  const db=await isolated(t);await publishFixture(db);
  await assert.rejects(request(db,FREE),/VERIFIED_PREMIUM_REQUIRED/);
  await assert.rejects(request(db,A,key,'anon'),/permission denied/);await noNew(db);
  const a:any=await request(db,A);const b:any=await request(db,B);
  assert.notEqual(a.requestOperationId,b.requestOperationId);
  assert.equal(await count(db,targetTable),2);
  assert.deepEqual((await rows(db,`select account_id,goal_revision from ${targetTable} order by account_id`)),[{account_id:A,goal_revision:goalA},{account_id:B,goal_revision:goalB}]);
  await db.exec('set role authenticated');
  await assert.rejects(rows(db,`select * from ${targetTable}`),/permission denied/);
  await assert.rejects(rows(db,'select potok_nutrition.prepare_confirmed_goal_target_v1($1,$2,$3)',[A,goalA,policy]),/permission denied/);
  await db.exec('reset role');
});
test('wrong policy and declared restrictions cannot create targets or request',async t=>{
  const db=await isolated(t);await publishFixture(db,id(92));
  await assert.rejects(request(db,A),/GENERATOR_NOT_READY/);await noNew(db);
  await db.query('update potok_nutrition.adaptive_nutrition_generation_policy_head_v2 set target_policy_revision=$1',[policy]);
  await db.query("update potok_nutrition.nutrition_safety_snapshots_v1 set declared_allergen_codes=array['milk'] where account_id=$1",[A]);
  await assert.rejects(request(db,A),/FOOD_RESTRICTIONS_UNSUPPORTED/);await noNew(db);
});
test('stale goal cannot silently rebase, new revision requires a deliberate new selection',async t=>{
  const db=await isolated(t);await publishFixture(db);
  await db.query('update user_goals set calories=1801,carbs=159 where user_id=$1',[A]);
  const revised=await scalar(db,'select goal_revision from user_goals where user_id=$1',[A]);
  assert.notEqual(revised,goalA);
  await assert.rejects(request(db,A),/GOAL_NUTRITION_TARGET_STALE/);await noNew(db);
});
test('unsupported goals, inconsistent macros, low band and incomplete values cannot create a target',async t=>{
  const db=await isolated(t);await publishFixture(db);
  for(const [cal,p,f,c,g] of [[1703,10,65,134,'Похудение'],[1703,145,65,134,'CUT'],[1000,100,40,60,'Похудение'],[1703,145,null,134,'Похудение'],[1703,145.5,65,134,'Похудение']]){
    await db.query('update user_goals set calories=$1,protein=$2,fat=$3,carbs=$4,goal_type=$5 where user_id=$6',[cal,p,f,c,g,A]);
    // Fixture provisioning only: bind the new revision explicitly (not an app rewrite).
    await db.query('update user_premium_plan_selections s set goal_revision=g.goal_revision from user_goals g where s.user_id=g.user_id and s.user_id=$1',[A]);
    await assert.rejects(request(db,A),/GOAL_NUTRITION_TARGET_REVIEW_REQUIRED/);await noNew(db);
  }
});
test('existing contradictory immutable target is rejected, never overwritten or used',async t=>{
 const db=await isolated(t);await publishFixture(db);
 await db.query(`insert into ${targetTable} values ($1,$2,$3,convert_to('{}','UTF8'),'{}',extensions.digest(convert_to('{}','UTF8'),'sha256'),'fixture-only')`,[A,goalA,policy]);
 await assert.rejects(request(db,A),/GOAL_NUTRITION_TARGET_INVALID/);assert.equal(await count(db,targetTable),1);
 assert.equal(await count(db,requestTable),0);
 assert.deepEqual(await scalar(db,`select canonical_snapshot from ${targetTable}`),{});
});

test('partial real-shaped catalog coverage cannot be treated as an entire-week catalog',async t=>{
  const db=await isolated(t);await publishFixture(db,policy,['lunch','dinner']);
  await assert.rejects(request(db,A),/GENERATOR_NOT_READY/);await noNew(db);
});

test('exact Staging publisher pin rolls forward atomically without weakening catalog controls or ACL',async t=>{
 const db=await isolated(t);
 const f="potok_nutrition.publish_candidate_manifest_v2(bytea,uuid,uuid,uuid)";
 const next=await scalar(db,"select pg_get_functiondef($1::regprocedure)",[f]);
 assert.equal(next,publisherBaseline.replace('a75102ee9331dabcff785ea068f9381f','60c7029db85d3b19292935ff2c6b2466'));
 assert.equal(await scalar(db,"select md5(pg_get_functiondef($1::regprocedure))",[f]),'dc12c748ca704e47ae060b2d959b50a0');
 assert.equal(await scalar(db,"select md5(pg_get_functiondef('public.adaptive_nutrition_request_generation_v2(text,uuid)'::regprocedure))"),'60c7029db85d3b19292935ff2c6b2466');
 assert.equal(await scalar(db,"select proacl::text from pg_proc where oid=$1::regprocedure",[f]),'{postgres=X/postgres}');
 for(const role of ['anon','authenticated','service_role'])assert.equal(await scalar(db,"select has_function_privilege($1,$2,'EXECUTE')",[role,f]),false);
 assert.equal(await count(db,'potok_nutrition.adaptive_nutrition_candidate_manifests_v2'),0);
 assert.equal(await count(db,'potok_nutrition.adaptive_nutrition_candidate_manifest_head_v2'),0);
 await noNew(db);
});
test('publisher definition drift blocks the entire goal package before changes',async t=>{
 const db=new PGlite({extensions:{pgcrypto}});t.after(()=>db.close());await prep(db,false);
 await db.exec(publisherBaseline.replace('owner-controlled manifest publication required','changed publisher'));
 await assert.rejects(db.exec(draft),/Staging request definition changed/);
 await db.exec('rollback');
 assert.equal(await scalar(db,"select to_regprocedure('potok_nutrition.prepare_confirmed_goal_target_v1(uuid,uuid,uuid)') is null"),true);
 assert.equal(await scalar(db,"select md5(pg_get_functiondef('public.adaptive_nutrition_request_generation_v2(text,uuid)'::regprocedure))"),'a75102ee9331dabcff785ea068f9381f');
 await noNew(db);
});
test('publisher ACL drift rolls back the changed request and helper',async t=>{
 const db=new PGlite({extensions:{pgcrypto}});t.after(()=>db.close());await prep(db,false);
 await db.exec('grant execute on function potok_nutrition.publish_candidate_manifest_v2(bytea,uuid,uuid,uuid) to authenticated');
 await assert.rejects(db.exec(draft),/Staging catalog publisher ACL\/owner drift/);
 await db.exec('rollback');
 assert.equal(await scalar(db,"select to_regprocedure('potok_nutrition.prepare_confirmed_goal_target_v1(uuid,uuid,uuid)') is null"),true);
 assert.equal(await scalar(db,"select md5(pg_get_functiondef('public.adaptive_nutrition_request_generation_v2(text,uuid)'::regprocedure))"),'a75102ee9331dabcff785ea068f9381f');
 assert.equal(await scalar(db,"select md5(pg_get_functiondef('potok_nutrition.publish_candidate_manifest_v2(bytea,uuid,uuid,uuid)'::regprocedure))"),'181a35f43a9f0f718e921c93ea84eca3');
 await noNew(db);
});
