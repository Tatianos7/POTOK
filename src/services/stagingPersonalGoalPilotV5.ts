import {decodePersonalCatalogV28,personalCatalogForDraft,personalCatalogDigestV28,personalCatalogDigestV30,personalCatalogDigestV33,personalCatalogDigestV35,personalCatalogDigestV44,personalCatalogDigestV45,personalCatalogDigestV46,personalCatalogDigestV49,personalCatalogDigestV51,personalCatalogDigestV59,personalCatalogDigestV62,multiGoalDigestV4,type MultiGoalDraft,type MultiGoalRecipe} from './stagingMultiGoalPilotV4';
import {decodePersonalGoalTargetV5,type PersonalGoalTargetV5} from './stagingPersonalGoalTargetV5';
import {verifyPersonalReferenceWeekV5,swapPersonalReferenceSideV5,type WeekV4} from './stagingMultiGoalVarietyV4';
export const personalPilotContractV5='potok-staging-personal-goal-pilot-v5';
const axes=['calories','protein','fat','carbs','fiber'] as const,slots=['breakfast','lunch','dinner','snack'] as const;
export type PersonalDraftV5={target:PersonalGoalTargetV5;catalogDigest:string;version:number;createdAt:string;days:MultiGoalDraft['days']};
export type PersonalHistoryV5={goalRevision:string;target:PersonalGoalTargetV5;version:number;createdAt:string};
const obj=(v:unknown)=>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('V5_RESPONSE');return v as Record<string,unknown>;};
const num=(v:unknown)=>{const a=obj(v);if(!axes.every(k=>typeof a[k]==='number'&&Number.isFinite(a[k])&&(a[k] as number)>=0))throw Error('V5_TOTAL');return a as MultiGoalDraft['days'][number]['totals'];};
export function isStagingPersonalGoalPilotEnabled(env:Record<string,string|undefined>=import.meta.env){return env.MODE==='staging-preview'&&env.VITE_POTOK_STAGING_PREVIEW==='true'&&env.VITE_SUPABASE_URL==='https://ozidryfvhkcbtpnulakq.supabase.co'&&env.VITE_POTOK_STAGING_PERSONAL_GOAL_PILOT==='true';}
export const weekOfPersonalDraftV5=(d:PersonalDraftV5):WeekV4=>d.days.map(x=>x.meals.map(m=>m.portions));
export async function decodePersonalDraftV5(raw:unknown,catalog:readonly MultiGoalRecipe[],expectedTarget?:PersonalGoalTargetV5):Promise<PersonalDraftV5>{
 const r=obj(raw);
 if(r.contract!=='potok-staging-personal-goal-draft-v5'||(r.catalogDigest!==multiGoalDigestV4&&r.catalogDigest!==personalCatalogDigestV28&&r.catalogDigest!==personalCatalogDigestV30&&r.catalogDigest!==personalCatalogDigestV33&&r.catalogDigest!==personalCatalogDigestV35&&r.catalogDigest!==personalCatalogDigestV44&&r.catalogDigest!==personalCatalogDigestV45&&r.catalogDigest!==personalCatalogDigestV46&&r.catalogDigest!==personalCatalogDigestV49&&r.catalogDigest!==personalCatalogDigestV51&&r.catalogDigest!==personalCatalogDigestV59&&r.catalogDigest!==personalCatalogDigestV62)||r.status!=='REFERENCE_ONLY'||r.mayActivate!==false||r.createsDiaryFact!==false||r.createsCookEvent!==false||r.claimsPreparedBatch!==false||typeof r.createdAt!=='string'||typeof r.version!=='number'||!Number.isInteger(r.version)||r.version<1||!Array.isArray(r.days)||r.days.length!==7)throw Error('V5_DRAFT');
 const target=await decodePersonalGoalTargetV5(r.target);
 if(r.goal!==target.snapshot.goal||expectedTarget&&(target.targetDigest!==expectedTarget.targetDigest||target.snapshot.goalRevision!==expectedTarget.snapshot.goalRevision))throw Error('V5_TARGET_STALE');
 const versioned=personalCatalogForDraft(catalog,r.catalogDigest as string);
 const by=new Map(versioned.map(x=>[x.id,x]));
 const days=r.days.map((x,j)=>{const d=obj(x);if(d.day!==j+1||!Array.isArray(d.meals)||d.meals.length!==4)throw Error('V5_DAY');return {day:j+1,totals:num(d.totals),meals:d.meals.map((v,k)=>{const m=obj(v);if(m.mealType!==slots[k]||!Array.isArray(m.portions)||m.portions.length<1||m.portions.length>3)throw Error('V5_MEAL');const portions=m.portions.map(x=>{const p=obj(x);if(typeof p.id!=='string'||!by.has(p.id)||typeof p.twelfths!=='number'||!Number.isInteger(p.twelfths)||Object.keys(p).length!==2)throw Error('V5_PORTION');return {id:p.id,twelfths:p.twelfths};});const nutrition=num(m.nutrition);for(const axis of axes){const expected=portions.reduce((s,p)=>s+Math.round(Number(by.get(p.id)!.nutrition[axis])*1000)*p.twelfths,0)/12000;if(Math.abs(nutrition[axis]-expected)>1e-8)throw Error('V5_MEAL_TOTAL');}return {mealType:slots[k],portions,nutrition};})};});
 const draft={version:r.version,target,catalogDigest:r.catalogDigest as string,createdAt:r.createdAt,days};const totals=verifyPersonalReferenceWeekV5(versioned,target,weekOfPersonalDraftV5(draft)).totals;
 for(let d=0;d<7;d++)for(const axis of axes)if(Math.abs(totals[d][axis]-draft.days[d].totals[axis])>1e-8)throw Error('V5_DAILY_TOTAL');
 return draft;
}
export async function decodePersonalContextV5(raw:unknown){
 const r=obj(raw);if(r.contract!==personalPilotContractV5||(r.catalogDigest!==multiGoalDigestV4&&r.catalogDigest!==personalCatalogDigestV28&&r.catalogDigest!==personalCatalogDigestV30&&r.catalogDigest!==personalCatalogDigestV33&&r.catalogDigest!==personalCatalogDigestV35&&r.catalogDigest!==personalCatalogDigestV44&&r.catalogDigest!==personalCatalogDigestV45&&r.catalogDigest!==personalCatalogDigestV46&&r.catalogDigest!==personalCatalogDigestV49&&r.catalogDigest!==personalCatalogDigestV51&&r.catalogDigest!==personalCatalogDigestV59&&r.catalogDigest!==personalCatalogDigestV62)||!['CONFIRMED','NO_GOAL','GOAL_REVIEW_REQUIRED'].includes(String(r.status))||!Array.isArray(r.history)||r.history.length>100)throw Error('V5_CONTEXT');
 const catalog=await decodePersonalCatalogV28(r.catalog,r.catalogDigest);
 const target=r.status==='CONFIRMED'?await decodePersonalGoalTargetV5(r.target):null;
 if(!target&&(r.target!==null||r.draft!==null))throw Error('V5_CONTEXT');
 const history:PersonalHistoryV5[]=await Promise.all(r.history.map(async h=>{const x=obj(h),t=await decodePersonalGoalTargetV5(x.target);if(x.goalRevision!==t.snapshot.goalRevision||x.goalRevision===target?.snapshot.goalRevision||typeof x.version!=='number'||!Number.isInteger(x.version)||x.version<1||typeof x.createdAt!=='string')throw Error('V5_HISTORY');return {goalRevision:t.snapshot.goalRevision,target:t,version:x.version,createdAt:x.createdAt};}));
 if(new Set(history.map(h=>h.goalRevision)).size!==history.length)throw Error('V5_HISTORY');
 return {catalog,target,status:r.status as 'CONFIRMED'|'NO_GOAL'|'GOAL_REVIEW_REQUIRED',draft:r.draft===null?null:await decodePersonalDraftV5(r.draft,catalog,target??undefined),history};
}
export function eligiblePersonalSwapsV5(catalog:readonly MultiGoalRecipe[],draft:PersonalDraftV5,day:number,slot:number){
 catalog=personalCatalogForDraft(catalog,draft.catalogDigest);const week=weekOfPersonalDraftV5(draft);const old=week[day]?.[slot]?.find(p=>catalog.find(x=>x.id===p.id)?.role==='CARB_SIDE');if(!old)return [];
 return catalog.filter(c=>c.role==='CARB_SIDE'&&c.id!==old.id).filter(c=>{try{swapPersonalReferenceSideV5(catalog,draft.target,week,day,slot,c.id);return true;}catch{return false;}});
}
