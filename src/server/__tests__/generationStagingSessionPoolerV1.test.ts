import assert from 'node:assert/strict';
import test from 'node:test';
import {rootCertificates} from 'node:tls';
import {X509Certificate} from 'node:crypto';
import {readFile,mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fenceGenerationSessionPoolV1,generationStagingSessionPoolerConfigV1,generationStagingPgConfigV1,generationProductionPgConfigV1, type GenerationNodePgPoolV1} from '../generationNodePgPoolV1';
import {runGenerationNodeWorkerOnceV1} from '../generationNodeWorkerHostV1';

const ca=await readFile(new URL('./fixtures/supabase-root-2021-public.crt',import.meta.url),'utf8');
const otherCa=rootCertificates.find(raw=>{const c=new X509Certificate(raw);return c.ca&&c.checkIssued(c)&&c.verify(c.publicKey)&&Date.now()>Date.parse(c.validFrom)&&Date.now()<Date.parse(c.validTo)})!;
const secrets={ca,readerPassword:'fixture-reader',gatewayPassword:'fixture-gateway'};
test('pooler is fixed to trusted Staging route and qualified least privilege role; TLS full verification unchanged',()=>{
 assert.ok(ca);
 const reader=generationStagingSessionPoolerConfigV1('reader',secrets),gateway=generationStagingSessionPoolerConfigV1('gateway',secrets);
 for(const config of [reader,gateway]){
  assert.equal(config.host,'aws-0-eu-west-1.pooler.supabase.com');assert.equal(config.port,5432);assert.equal(config.database,'postgres');
  assert.equal((config.ssl as any).rejectUnauthorized,true);assert.equal((config.ssl as any).servername,config.host);assert.equal((config.ssl as any).ca,ca);
 }
 assert.equal(reader.user,'potok_generation_reader_v1.ozidryfvhkcbtpnulakq');
 assert.equal(gateway.user,'potok_generation_gateway_v1.ozidryfvhkcbtpnulakq');
 assert.equal(reader.password,secrets.readerPassword);assert.equal(gateway.password,secrets.gatewayPassword);
 assert.equal(generationStagingPgConfigV1('reader',secrets).user,'potok_generation_reader_v1');
 assert.equal(generationProductionPgConfigV1('reader',secrets).host,'db.dtsdnhbcwpbfrhcazqkb.supabase.co');
 assert.throws(()=>generationStagingSessionPoolerConfigV1('reader',{...secrets,ca:'untrusted'}));
 assert.throws(()=>generationStagingSessionPoolerConfigV1('reader',{...secrets,ca:otherCa}),/CA_PIN_MISMATCH/);
 assert.throws(()=>generationStagingSessionPoolerConfigV1('reader',{...secrets,gatewayPassword:secrets.readerPassword}));
});
test('every pooled lease proves SESSION_USER, CURRENT_USER and database; wrong identity is destroyed',async()=>{
 const expected='potok_generation_reader_v1';
 for(const [row,ok] of [[{session_user:expected,current_user:expected,database:'postgres'},true],
  [{session_user:'postgres',current_user:expected,database:'postgres'},false],
  [{session_user:expected,current_user:'postgres',database:'postgres'},false],
  [{session_user:expected,current_user:expected,database:'other'},false],[null,false]] as const){
  const events:string[]=[];
  const raw={async acquire(){return {async query(sql:string){events.push(sql);return {rows:row?[row]:[]}},
   async release(discard:boolean){events.push(`release:${discard}`)}}},async close(){events.push('close')}} as GenerationNodePgPoolV1<unknown>;
  const fenced=fenceGenerationSessionPoolV1(raw,expected);
  if(ok){const lease=await fenced.acquire();await lease.release(false);const l2=await fenced.acquire();await l2.release(false);
   assert.equal(events.filter(x=>x.startsWith('SELECT SESSION_USER')).length,2);}
  else{await assert.rejects(fenced.acquire(),/ROLE_ADMISSION_FAILED/);assert.equal(events[events.length-1],'release:true');}
  await fenced.close();assert.equal(events[events.length-1],'close');
 }
});
test('explicit session mode cannot select Production or become a failed-direct fallback',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'potok-pooler-test-'));const configPath=join(dir,'private.json');
 const op='93020000-0000-4000-8000-000000000060';let direct=0,pooler=0,prod=0,aaaa=0;
 const runtime=async()=>({continue:async()=>({contract:'potok-adaptive-generation-request-status-v2' as const,requestOperationId:op,status:'ACTIVE' as const,retryable:false,reasonCode:null}),close:async()=>{}});
 const factory=async()=>{direct++;throw Error('direct failed');};
 const af=async()=>{aaaa++;return runtime();};const pf=async()=>{prod++;return runtime();};const sf=async()=>{pooler++;return runtime();};
 try{
  await writeFile(configPath,JSON.stringify({contract:'potok-staging-node-worker-config-v1',secrets,optimizationPolicyRaw:'{}',metricPolicyRaw:'{}',comparison:'ROBUST_CONVENIENCE_BOUNDS',limitsRaw:null}),{mode:0o600});
  const base={enabled:true,configPath,requestOperationId:op,signal:new AbortController().signal};
  assert.equal((await runGenerationNodeWorkerOnceV1({...base,target:'STAGING',dnsMode:'SYSTEM'},factory,af,pf,sf)).outcome,'FAILED');
  assert.equal((await runGenerationNodeWorkerOnceV1({...base,target:'PRODUCTION',dnsMode:'SESSION_POOLER'},factory,af,pf,sf)).outcome,'FAILED');
  assert.equal((await runGenerationNodeWorkerOnceV1({...base,target:'STAGING',dnsMode:'SESSION_POOLER'},factory,af,pf,sf)).status,'ACTIVE');
  assert.deepEqual({direct,aaaa,prod,pooler},{direct:1,aaaa:0,prod:0,pooler:1});
 }finally{await rm(dir,{recursive:true,force:true});}
});
