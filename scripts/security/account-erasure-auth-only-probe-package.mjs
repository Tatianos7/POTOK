/** Local-only packaging for a future, explicitly approved Staging Auth diagnostic.
 * There is intentionally no deploy or invocation command in this module.
 */
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {readFile,mkdtemp,writeFile,chmod} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {planStagingStorageProbe} from './staging-storage-session-probe-plan.mjs';
import {defineAuthOnlyProbe} from './account-erasure-auth-only-probe.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
export async function makeAuthOnlyProbePackage({now=Date.now(),minutes=20,storageDiagnostic=false,idFactory=randomUUID,tokenFactory=()=>randomBytes(32).toString('hex')}={}){
 if(!Number.isSafeInteger(now)||!Number.isInteger(minutes)||minutes<15||minutes>30)throw Error('invalid_package_lifetime');
 const token=tokenFactory();
 const config={run:idFactory(),a:idFactory(),b:idFactory(),issuedAt:now,expiresAt:now+minutes*60_000,tokenDigest:sha(token)};
 if(!/^[a-f0-9]{64}$/.test(token))throw Error('invalid_local_operator_token');
 if(storageDiagnostic===true)config.storageDiagnostic=true;
 const c=defineAuthOnlyProbe(config);
 const evidence=await readFile(new URL('./account-erasure-auth-evidence.mjs',import.meta.url),'utf8');
 const probe=await readFile(new URL('./account-erasure-auth-only-probe.mjs',import.meta.url),'utf8');
 const importLine="import { classifyRefreshDenial } from './account-erasure-auth-evidence.mjs';";
 if(probe.split(importLine).length!==2)throw Error('unexpected_probe_import');
 const source=['// @ts-nocheck',evidence,probe.replace(importLine,''),'Deno.serve(createAuthOnlyProbeHandler('+JSON.stringify(config)+',{env:name=>Deno.env.get(name)}));',''].join('\n');
 if(source.includes(token))throw Error('operator_token_in_source');
 return {
  // Public/package metadata contains no credentials.
  deployment:{project_id:'ozidryfvhkcbtpnulakq',name:c.name,verify_jwt:true,entrypoint_path:'index.ts',files:[{name:'index.ts',content:source}]},
  storagePlan:c.storage?planStagingStorageProbe({projectId:'ozidryfvhkcbtpnulakq',run:c.run,a:c.a,b:c.b,expiresAt:c.expiresAt,now}):undefined,
  metadata:{run:c.run,a:c.a,b:c.b,issuedAt:c.issuedAt,expiresAt:c.expiresAt,sourceSHA256:sha(source),action:c.storage?'auth-storage':'auth-only',invocationPath:'/functions/v1/'+c.name,sessionReadbackRequired:true,fullErasureVerified:false},
  operatorToken:token,
 };
}
export async function writeLocalAuthOnlyProbePackage(options){
 const p=await makeAuthOnlyProbePackage(options);
 const dir=await mkdtemp(join(tmpdir(),'potok-auth-probe-local-'));
 await chmod(dir,0o700);
 const opts={mode:0o600,flag:'wx'};
 await writeFile(join(dir,'deployment.json'),JSON.stringify(p.deployment),opts);
 await writeFile(join(dir,'operator-token.txt'),p.operatorToken+'\n',opts);
 await writeFile(join(dir,'metadata.json'),JSON.stringify(p.metadata),opts);
 if(p.storagePlan)await writeFile(join(dir,'storage-plan.json'),JSON.stringify(p.storagePlan),opts);
 return {dir,metadata:p.metadata};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv.length!==3||process.argv[2]!=='--local-package')throw Error('Use --local-package only after the staging scope is approved');
 const p=await writeLocalAuthOnlyProbePackage();
 console.log(JSON.stringify(p)); // no operator token.
}
