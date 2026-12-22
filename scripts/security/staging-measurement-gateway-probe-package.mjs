/** Local package creation only; no deploy/invoke. Stored operator token never
 * printed. Uses exact tested one-time runner with verified JWT and service RPC. */
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {readFile,mkdtemp,writeFile,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {defineAuthOnlyProbe} from './account-erasure-auth-only-probe.mjs';
import {planMeasurementGatewayProbe} from './staging-measurement-gateway-probe-plan.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
export async function makeMeasurementGatewayProbePackage({now=Date.now(),minutes=25,s3Diagnostic=false,idFactory=randomUUID,tokenFactory=()=>randomBytes(32).toString('hex')}={}){
 if(!Number.isSafeInteger(now)||!Number.isInteger(minutes)||minutes<15||minutes>30)throw Error('invalid_package_lifetime');
 const token=tokenFactory();if(!/^[a-f0-9]{64}$/.test(token))throw Error('invalid_operator_token');
 const config={run:idFactory(),a:idFactory(),b:idFactory(),assetA:idFactory(),assetB:idFactory(),issuedAt:now,expiresAt:now+minutes*60_000,tokenDigest:sha(token),storageDiagnostic:true,gatewayDiagnostic:true,s3Diagnostic};
 const c=defineAuthOnlyProbe(config),plan=planMeasurementGatewayProbe({...config,projectId:'ozidryfvhkcbtpnulakq',now});
 const file=async name=>{
  if(name==='measurement-private-media-gateway-candidate.mjs')return readFile(new URL('../../supabase/function_drafts/measurement-private-media-v1/gateway.mjs',import.meta.url),'utf8');
  if(name==='measurement-private-media-s3-candidate.mjs')return (await readFile(new URL('../../supabase/function_drafts/measurement-private-media-v1/s3.mjs',import.meta.url),'utf8')).replace("'./gateway.mjs'","'./measurement-private-media-gateway-candidate.mjs'");
  return readFile(new URL('./'+name,import.meta.url),'utf8');
 };
 // Keep modules separated because each uses lexical helpers.
 const files=[
  {name:'index.ts',content:
  'import {createClient} from "npm:@supabase/supabase-js@2.88.0";\n'+(s3Diagnostic?'import {S3Client,GetObjectCommand} from "npm:@aws-sdk/client-s3@3.1194.0";\n':'const S3Client=undefined,GetObjectCommand=undefined;\n')+
  'import {createAuthOnlyProbeHandler} from "./account-erasure-auth-only-probe.mjs";\n'+
  'import {createGatewayProbeHooks} from "./staging-measurement-gateway-hooks.mjs";\n'+
  'const c='+JSON.stringify(config)+';\n'+
  'const env=(name:string)=>Deno.env.get(name);\n'+
  'const origin=env("SUPABASE_URL"),serviceKey=env("SUPABASE_SERVICE_ROLE_KEY"),anonKey=env("SUPABASE_ANON_KEY");\n'+
  'Deno.serve(async req=>{try {const hooks=createGatewayProbeHooks(c,{origin,serviceKey,anonKey,clientFactory:createClient,S3Client,GetObjectCommand});return await createAuthOnlyProbeHandler(c,{env,gatewayHooks:hooks})(req);}catch{return new Response(JSON.stringify({status:"configuration_missing",fullErasureVerified:false}),{status:503,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});}});\n'},
  ...await Promise.all(['account-erasure-auth-only-probe.mjs','account-erasure-auth-evidence.mjs','staging-measurement-gateway-hooks.mjs','measurement-private-media-gateway-candidate.mjs','measurement-private-media-s3-candidate.mjs'].map(async name=>({name,content:await file(name)})))
 ];
 if(files.some(x=>x.content.includes(token)))throw Error('operator_token_in_source');
 return {deployment:{project_id:'ozidryfvhkcbtpnulakq',name:c.name,verify_jwt:true,entrypoint_path:'index.ts',files},plan,
 metadata:{run:c.run,a:c.a,b:c.b,assetA:config.assetA,assetB:config.assetB,issuedAt:c.issuedAt,expiresAt:c.expiresAt,sourceSHA256:sha(JSON.stringify(files)),action:s3Diagnostic?'auth-s3':'auth-gateway',invocationPath:'/functions/v1/'+c.name,fullErasureVerified:false},operatorToken:token};
}
export async function writeMeasurementGatewayProbePackage(options){
 const p=await makeMeasurementGatewayProbePackage(options),dir=await mkdtemp(join(tmpdir(),'potok-gateway-probe-local-'));
 await chmod(dir,0o700);const opts={mode:0o600,flag:'wx'};
 for(const [name,value] of [['deployment.json',JSON.stringify(p.deployment)],['plan.json',JSON.stringify(p.plan)],['metadata.json',JSON.stringify(p.metadata)],['operator-token.txt',p.operatorToken+'\n']])await writeFile(join(dir,name),value,opts);
 return {dir,metadata:p.metadata};
}
