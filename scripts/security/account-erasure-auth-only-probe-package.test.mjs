import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,stat,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {makeAuthOnlyProbePackage,writeLocalAuthOnlyProbePackage} from './account-erasure-auth-only-probe-package.mjs';
const now=Date.parse('2026-12-22T00:00:00Z');
const id=n=>'99000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(){let i=1;return {now,idFactory:()=>id(i++),tokenFactory:()=>('f'.repeat(64))};}
test('exact Staging deployment payload bundles actual parser, verify_jwt true, new route, no plaintext operator token',async()=>{
 const p=await makeAuthOnlyProbePackage(fixture());
 assert.equal(p.deployment.project_id,'ozidryfvhkcbtpnulakq');assert.equal(p.deployment.verify_jwt,true);
 assert.equal(p.deployment.entrypoint_path,'index.ts');assert.equal(p.metadata.run,id(1));assert.equal(p.metadata.a,id(2));assert.equal(p.metadata.b,id(3));
 assert.equal(p.metadata.expiresAt-now,20*60000);assert.equal(p.deployment.files.length,1);
 const src=p.deployment.files[0].content;
 assert.ok(src.includes('classifyRefreshDenial'));assert.ok(src.includes('Deno.serve(createAuthOnlyProbeHandler'));
 assert.ok(!src.includes(p.operatorToken));assert.ok(!/import\s+.*from\s+["']/.test(src));
 // Execute actual generated source through its Deno.serve entrypoint with no
 // network allowed; exact guard denial proves wrapper wired to the candidate.
 let handler;globalThis.Deno={serve:v=>{handler=v;},env:{get:()=>undefined}};
 try{await import('data:text/javascript;base64,'+Buffer.from(src).toString('base64'));assert.equal(typeof handler,'function');
  const r=await handler(new Request('https://ozidryfvhkcbtpnulakq.supabase.co/'+p.deployment.name,{method:'POST'}));
  assert.ok([403,410].includes(r.status));assert.equal((await r.json()).fullErasureVerified,false);
 }finally{delete globalThis.Deno;}
});
test('fresh local package filesystem permissions and no plaintext token in public deployment metadata',async()=>{
 const p=await writeLocalAuthOnlyProbePackage(fixture());
 try{
  const privateToken=join(p.dir,'operator-token.txt'),deployment=join(p.dir,'deployment.json');
  assert.equal((await stat(p.dir)).mode&0o777,0o700);assert.equal((await stat(privateToken)).mode&0o777,0o600);assert.equal((await stat(deployment)).mode&0o777,0o600);
  const token=(await readFile(privateToken,'utf8')).trim();assert.ok(!JSON.stringify(p).includes(token));
  assert.ok(!(await readFile(deployment,'utf8')).includes(token));
 }finally{await rm(p.dir,{recursive:true,force:true});}
});
test('package lifetime and unique fixed identities fail closed',async()=>{
 await assert.rejects(makeAuthOnlyProbePackage({...fixture(),minutes:31}),/invalid_package_lifetime/);
 await assert.rejects(makeAuthOnlyProbePackage({...fixture(),minutes:14}),/invalid_package_lifetime/);
 await assert.rejects(makeAuthOnlyProbePackage({...fixture(),idFactory:()=>id(1)}),/invalid_fixed_config/);
});
test('storage extension binds same new identities, expiry, explicit action and exact policy cleanup',async()=>{
 const p=await makeAuthOnlyProbePackage({...fixture(),storageDiagnostic:true});
 assert.equal(p.metadata.action,'auth-storage');assert.equal(p.metadata.a,p.storagePlan.a);assert.equal(p.metadata.b,p.storagePlan.b);
 assert.equal(p.metadata.run,p.storagePlan.run);assert.equal(p.metadata.expiresAt,p.storagePlan.expiresAt);
 assert.match(p.deployment.name,/potok-erasure-storage-probe/);assert.match(p.storagePlan.sql,/PROBE_IDENTITIES_ALREADY_EXIST/);
 assert.ok(!JSON.stringify(p.storagePlan).includes(p.operatorToken));assert.ok(!p.deployment.files[0].content.includes(p.operatorToken));
});
