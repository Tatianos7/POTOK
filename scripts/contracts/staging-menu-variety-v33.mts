import assert from 'node:assert/strict';
import {readFileSync as read, writeFileSync as write} from 'node:fs';
import {generateVariedPersonalReferenceWeekV31,verifyPersonalReferenceWeekV5} from '../../src/services/stagingMultiGoalVarietyV4';
import {decodePersonalCatalogV28,personalCatalogDigestV33} from '../../src/services/stagingMultiGoalPilotV4';
import {blockedRecipeIdsV12} from '../../src/services/stagingPersonalExclusionsV12';
import {personalPilotContractV5} from '../../src/services/stagingPersonalGoalPilotV5';
import {decodePersonalGoalTargetV5} from '../../src/services/stagingPersonalGoalTargetV5';
const root=process.env.POTOK_STAGE_FIXTURE_ROOT+'/recipe-review';
const output=process.env.POTOK_V33_OUTPUT;if(!process.env.POTOK_STAGE_FIXTURE_ROOT||!output)throw Error('Provide verified private Stage fixture root and output prefix');
const load=(s:string)=>JSON.parse(read(root+'/'+s,'utf8'));
const c=await decodePersonalCatalogV28([...load('admission-v36/live-facts-input.json').catalog,...load('admission-v51/additions.json'),...load('admission-v52/candidate-recipes.json'),...load('admission-v55/breakfasts.json')],personalCatalogDigestV33);
const rows=load('admission-v52/candidate-matrix-final.json');
const signatures=(week:any)=>week.flatMap((d:any)=>d.map((m:any)=>m.map((p:any)=>p.id).sort().join('+')));
const baseMax=(w:any)=>Math.max(...Object.values(w.reduce((a:any,d:any)=>(a[d[0][0].id]=(a[d[0][0].id]??0)+1,a),{})) as number[]);
const sameSides=(w:any)=>w.reduce((s:number,d:any)=>s+d[1].slice(1).filter((p:any)=>d[2].slice(1).some((q:any)=>q.id===p.id)).length,0);
const overlap=(previous:any,current:any)=>{const a=signatures(previous),b=signatures(current);return b.filter((s:string)=>a.includes(s)).length;};
const result=[],sqlRows=[];
const workerMessages:any[]=[];
const worker:any={postMessage:(x:any)=>workerMessages.push(x)};
Object.defineProperty(globalThis,'self',{value:worker,configurable:true});
await import('../../src/services/stagingPersonalGoalWorkerV5');
const entryChecked=new Set<string>();
for(const row of rows){
 row.blocked=blockedRecipeIdsV12(row.keys,c);
 const target=await decodePersonalGoalTargetV5(row.target);
 const trials=[];
 for(const startDate of ['2026-12-29','2027-01-05']){
  const previous=trials.length?trials[0].week:undefined;
  const t=Date.now();
  const r=generateVariedPersonalReferenceWeekV31(c,target,{startDate,baseVersion:trials.length,unavailable:row.blocked,previousWeek:previous});
  if(r.status!=='WITNESS'){trials.push({startDate,status:r.status});continue;}
  verifyPersonalReferenceWeekV5(c,target,r.week,row.blocked);
  if(!trials.length&&!entryChecked.has(row.mode)){
   workerMessages.length=0;
   await worker.onmessage({data:{contract:personalPilotContractV5,catalogDigest:personalCatalogDigestV33,status:'CONFIRMED',target:row.target,catalog:c,draft:null,history:[],exclusionKeys:row.keys,startDate,baseVersion:0}});
   assert.equal(workerMessages.length,1);assert.equal(workerMessages[0].kind,'ready');assert.deepEqual(workerMessages[0].week,r.week);
   entryChecked.add(row.mode);
  }
  trials.push({startDate,status:r.status,ms:Date.now()-t,baseMax:baseMax(r.week),sameSides:sameSides(r.week),week:r.week});
  sqlRows.push({...row,week:r.week,admitted:{...row.admitted,status:r.status}});
 }
 const q={profile:row.profile,mode:row.mode,keys:row.keys,values:row.values,baseMax:baseMax(row.week),baseSameSides:sameSides(row.week),overlap:trials.every(x=>x.status==='WITNESS')?overlap(trials[0].week,trials[1].week):null,trials};
 result.push(q);console.log(JSON.stringify({...q,trials:trials.map(({week,...t})=>t)}));
 write(output+'.json',JSON.stringify(result));write(output+'-sql.json',JSON.stringify(sqlRows));
}

if(result.length!==54||result.some(r=>r.trials.some(t=>t.status!=='WITNESS')||r.overlap===28))throw Error('V31_MATRIX');
assert.equal(entryChecked.size,5);console.log('PASS',sqlRows.length,'weeks,',entryChecked.size,'actual worker entry goals');
