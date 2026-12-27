import {verifyVarietyReferenceWeek,swapVarietyReferenceSide,type VarietyWeek} from './stagingComponentVarietyV3';
import type {ComponentPilotRecipe,ComponentPilotDraft} from './stagingComponentPilotV2';
export const varietyPilotDigest='c1461aacd20da8ca0f497ff044e2fbe58eafa7c56ea1d4505662ddde17799c55';
export const varietyPilotContract='potok-staging-component-variety-pilot-v3';
export function isStagingVarietyPilotEnabled(env:Record<string,string|undefined>=import.meta.env){
 return env.MODE==='staging-preview'&&env.VITE_POTOK_STAGING_PREVIEW==='true'&&env.VITE_SUPABASE_URL==='https://ozidryfvhkcbtpnulakq.supabase.co'&&env.VITE_POTOK_STAGING_VARIETY_PILOT==='true';
}
const axes=['calories','protein','fat','carbs','fiber'] as const,slots=['breakfast','lunch','dinner','snack'] as const;
const decimal=/^(0|[1-9][0-9]{0,8})\.[0-9]{3}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const candidateIds=['P02','G03','G04','G09','D31','B14','P01','P03','P14','P16','P20','G05','G07','D29','D30','D34','OLD043','OLD044','OLD045','OLD056','OLD070','OLD076','OLD083'];
function record(v:unknown){if(!v||typeof v!=='object'||Array.isArray(v))throw Error('VARIETY_RESPONSE');return v as Record<string,unknown>;}
const stable=(v:unknown):string=>JSON.stringify(v===null||typeof v!=='object'?v:Array.isArray(v)?v.map(x=>JSON.parse(stable(x))):Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,JSON.parse(stable(x))])));
function decodeRecipe(v:unknown):ComponentPilotRecipe{
 const r=record(v);const ref=typeof r.id==='string'&&candidateIds.includes(r.id);
 if(typeof r.id!=='string'||(!uuid.test(r.id)&&!ref)||typeof r.name!=='string'||!r.name||typeof r.repeatFamily!=='string'||!r.repeatFamily||typeof r.dominantFamily!=='string'||!r.dominantFamily||['reusable','specialty','expensive','proteinSource','produceSource','referenceOnly'].some(k=>typeof r[k]!=='boolean')||r.referenceOnly!==ref||!Array.isArray(r.allowedMealTypes)||r.allowedMealTypes.some(x=>!slots.includes(x))||!Array.isArray(r.ingredients)||!r.ingredients.length)throw Error('VARIETY_CATALOG_ROW');
 if(!(r.role==='MAIN_COMPONENT'&&r.anchor==='COMPLETE'&&r.reusable===false||ref&&r.role==='MAIN_COMPONENT'&&r.anchor==='PARTIAL'&&r.reusable===true||ref&&r.role==='CARB_SIDE'&&r.anchor==='NONE'&&r.reusable===true))throw Error('VARIETY_CATALOG_ROLE');
 if(ref&&(typeof r.method!=='string'||typeof r.baseServings!=='string'))throw Error('VARIETY_REFERENCE');
 const n=record(r.nutrition);if(!axes.every(k=>typeof n[k]==='string'&&decimal.test(n[k] as string)))throw Error('VARIETY_NUTRITION');
 for(const item of r.ingredients){const a=record(item);if(typeof a.name!=='string'||typeof a.amount!=='string'||!decimal.test(a.amount)||Number(a.amount)<=0||typeof a.unit!=='string'||!['g','ml','piece'].includes(a.unit)||typeof a.state!=='string'||ref&&typeof a.sourceKey!=='string')throw Error('VARIETY_INGREDIENT');}
 return r as unknown as ComponentPilotRecipe;
}
export function decodeVarietyContext(raw:unknown){
 const r=record(raw);if(r.contract!==varietyPilotContract||r.catalogDigest!==varietyPilotDigest||!Array.isArray(r.catalog)||r.catalog.length!==47)throw Error('VARIETY_CONTEXT');
 const catalog=r.catalog.map(decodeRecipe);if(new Set(catalog.map(x=>x.id)).size!==47||catalog.filter(x=>!x.referenceOnly).length!==24||candidateIds.some(id=>!catalog.some(r=>r.id===id)))throw Error('VARIETY_CATALOG_SHAPE');
 return {catalog,draft:r.draft===null?null:decodeVarietyDraft(r.draft,catalog)};
}
export function weekOfDraft(d:ComponentPilotDraft):VarietyWeek{return d.days.map(day=>day.meals.map(m=>m.components.map(r=>r.id)));}
export function decodeVarietyDraft(raw:unknown,catalog:readonly ComponentPilotRecipe[]):ComponentPilotDraft{
 const r=record(raw);if(r.contract!=='potok-staging-component-variety-draft-v3'||r.catalogDigest!==varietyPilotDigest||r.status!=='TEST_REFERENCE_ONLY'||r.mayActivate!==false||r.createsDiaryFact!==false||r.createsCookEvent!==false||typeof r.createdAt!=='string'||typeof r.version!=='number'||!Number.isInteger(r.version)||r.version<1||!Array.isArray(r.days)||r.days.length!==7)throw Error('VARIETY_DRAFT');
 const by=new Map(catalog.map(x=>[x.id,x]));
 const num=(v:unknown)=>{const a=record(v);if(!axes.every(k=>typeof a[k]==='number'&&Number.isFinite(a[k])&&(a[k] as number)>=0))throw Error('VARIETY_TOTAL');return a as Record<string,number>;};
 const days=r.days.map((x,j)=>{const d=record(x);if(d.day!==j+1||!Array.isArray(d.meals)||d.meals.length!==4)throw Error('VARIETY_DAY');const meals=d.meals.map((v,k)=>{const m=record(v);if(m.mealType!==slots[k]||!Array.isArray(m.components)||m.components.length<1||m.components.length>2)throw Error('VARIETY_MEAL');const components=m.components.map(x=>{const c=decodeRecipe(x);if(!by.has(c.id)||stable(c)!==stable(by.get(c.id)))throw Error('VARIETY_COMPONENT_CHANGED');return c;});const nutrition=num(m.nutrition);for(const axis of axes)if(Math.round(nutrition[axis]*1000)!==components.reduce((s,c)=>s+Math.round(Number(c.nutrition[axis])*1000),0))throw Error('VARIETY_MEAL_TOTAL');return {mealType:slots[k],nutrition,components};});return {day:j+1,totals:num(d.totals),meals};});
 const draft={version:r.version,days,createdAt:r.createdAt};const totals=verifyVarietyReferenceWeek(catalog,weekOfDraft(draft));
 for(let d=0;d<7;d++)for(const axis of axes)if(Math.round(totals[d][axis]*1000)!==Math.round(draft.days[d].totals[axis]*1000))throw Error('VARIETY_DAILY_TOTAL');
 return draft;
}
export function eligibleVarietySwaps(catalog:readonly ComponentPilotRecipe[],draft:ComponentPilotDraft,day:number,slot:number){
 const week=weekOfDraft(draft);if(![1,2].includes(slot)||week[day]?.[slot]?.length!==2)return [];
 return catalog.filter(c=>c.role==='CARB_SIDE'&&c.id!==week[day][slot][1]).filter(c=>{try{swapVarietyReferenceSide(catalog,week,day,slot,c.id);return true;}catch{return false;}});
}
