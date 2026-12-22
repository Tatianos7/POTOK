/** Preparation only. No connector calls, no deployment, no credentials stored. */
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const STAGE='ozidryfvhkcbtpnulakq';
const files=[
 'private_media_stage_cohort_candidate_v1',
 'measurement_media_stage_cohort_candidate_v1',
 'recipe_media_stage_cohort_candidate_v1',
 'exercise_private_media_stage_cohort_candidate_v1',
];
const fromRepo=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
const digest=text=>createHash('sha256').update(text).digest('hex');
export function privateMediaStageCohortPlan({projectId}){
 if(projectId!==STAGE)throw Error('stage_only');
 const chunks=files.map(n=>fromRepo('supabase/migration_drafts/20261222_'+n+'.sql'));
 let body=chunks.join('\n\n');
 // The enrollment entry remains unavailable until the three readiness
 // functions exist. Install in one transaction; do not enroll here.
 const marker='-- Only the reviewed migration operator';
 const common=chunks[0],at=common.indexOf(marker);
 if(at<0)throw Error('cohort_source_drift');
 body=common.slice(0,at)+'\n'+chunks.slice(1).join('\n\n')+'\n'+common.slice(at);
 const setup="BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='30s';\n"+body+"\nCOMMIT;";
 // Safe pre-enrollment-only rollback. Never drop enforcement while an enrolled
 // account exists: doing so would re-enable the old signed/REST path.
 const policies=[...body.matchAll(/create policy ([a-z0-9_]+) on ([a-z0-9_.]+)/g)].map(([,p,t])=>'drop policy '+p+' on '+t+';');
 const triggers=[...body.matchAll(/create trigger ([a-z0-9_]+)[^\n]*? on ([a-z0-9_.]+) for each row/g)].map(([,p,t])=>'drop trigger '+p+' on '+t+';');
 const fns=[...new Set([...body.matchAll(/revoke all on function ([a-z0-9_.]+\([^\n]*?\)) from public,anon,authenticated,service_role;/g)].map(([,n])=>n))].reverse();
 if(policies.length<20||triggers.length!==7||fns.length<10)throw Error('cohort_rollback_inventory_drift');
 const rollback="BEGIN; SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='30s';\nDO $$ BEGIN IF EXISTS(select 1 from potok_closure.private_media_stage_cohort_v1) THEN RAISE EXCEPTION 'NEVER_REOPEN_ENROLLED_LEGACY_ACCESS'; END IF; END $$;\n"+[...triggers,...policies,...fns.map(n=>'drop function '+n+';'),'drop table potok_closure.private_media_stage_cohort_v1;'].join('\n')+"\nCOMMIT;";
 return {projectId,setup,rollback,setupSha256:digest(setup),rollbackSha256:digest(rollback),counts:{policies:policies.length,triggers:triggers.length,functions:fns.length},explicitEnrollmentRequired:true,productionAllowed:false};
}
function requireStageLegacyPublicJwt(key){
 if(typeof key!=='string'||key.length>4096||!/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key))throw Error('stage_legacy_public_key_required');
 let claims;try{claims=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8'));}catch{throw Error('stage_legacy_public_key_required');}
 if(claims.role!=='anon'||claims.ref!==STAGE||claims.iss!=='supabase'||typeof claims.exp!=='number'||claims.exp<=Date.now()/1000)throw Error('stage_legacy_public_key_required');
}
function exactOrigin(origin){
 const u=new URL(origin);
 if(u.origin!==origin||u.protocol!=='https:'||!u.hostname.endsWith('.vercel.app')||!u.hostname.startsWith('potok-staging-'))throw Error('exact_stage_vercel_preview_origin_required');
 return u.origin;
}
export function privateMediaStageEdgeCandidates({projectId,previewOrigin,publicLegacyAnonKey,androidTrial=false}){
 if(projectId!==STAGE)throw Error('stage_only');
 requireStageLegacyPublicJwt(publicLegacyAnonKey);const origins=[exactOrigin(previewOrigin),...(androidTrial?['https://localhost']:[])];
 const envReplace=(s,mapping)=>{
  for(const [name,value] of Object.entries(mapping)){
   if(!s.includes(name))throw Error('edge_config_source_drift '+name);
   const forms=[`env('${name}')`,`Deno.env.get('${name}')`];
   let count=0;for(const form of forms){const n=s.split(form).length-1;if(n){s=s.replaceAll(form,JSON.stringify(value));count+=n;}}
   if(count!==1)throw Error('edge_config_source_drift '+name);
  }return s;
 };
 const measurementBase='supabase/function_drafts/measurement-private-media-v1/';
 const recipeBase='supabase/function_drafts/recipe-private-media/';
 const exerciseBase='supabase/function_candidates/exercise-private-media-v1/';
 const measurementIndex=envReplace(fromRepo(measurementBase+'index.ts'),{
  POTOK_S3_LEGACY_ANON_KEY:publicLegacyAnonKey,POTOK_MEASUREMENT_MEDIA_STAGE_ENABLED:'true',POTOK_MEASUREMENT_MEDIA_ALLOWED_ORIGINS:origins.join(','),
 });
 const recipeIndex=envReplace(fromRepo(recipeBase+'index.ts').replace('npm:@supabase/supabase-js@2.120.1','npm:@supabase/supabase-js@2.88.0'),{
  POTOK_S3_LEGACY_ANON_KEY:publicLegacyAnonKey,POTOK_RECIPE_MEDIA_ALLOWED_ORIGINS:origins.join(','),
 });
 const exerciseIndex=envReplace(fromRepo(exerciseBase+'index.ts').replace('npm:@supabase/supabase-js@2.120.1','npm:@supabase/supabase-js@2.88.0').replace('../../../scripts/security/exercise-private-media-candidate.mjs','./exercise-private-media-candidate.mjs'),{
  POTOK_S3_LEGACY_ANON_JWT:publicLegacyAnonKey,POTOK_EXERCISE_PRIVATE_MEDIA_ORIGINS:origins.join(','),
 });
 const entry=(name,content,additional)=>({project_id:STAGE,name,entrypoint_path:'index.ts',verify_jwt:true,files:[{name:'index.ts',content},...additional]});
 const local=(base,names)=>names.map(name=>({name,content:fromRepo(base+name)}));
 return [
  entry('measurement-private-media-v1',measurementIndex,local(measurementBase,['gateway.mjs','http.mjs','s3.mjs'])),
  entry('recipe-private-media',recipeIndex,local(recipeBase,['handler.mjs'])),
  entry('exercise-private-media-v1',exerciseIndex,local('scripts/security/',['exercise-private-media-candidate.mjs'])),
 ];
}
