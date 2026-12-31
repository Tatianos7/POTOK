import {referenceGoalsV4,verifyReferenceWeekV4,swapReferenceSideV4,type ReferenceGoalV4,type RefRecipeV4,type PortionV4,type WeekV4} from './stagingMultiGoalVarietyV4';
export const multiGoalDigestV4='4e82a20e18dae15adcf0aaeb592aa203fb8cea83c4efc779461d5b644ca2b23e';
export const multiGoalContractV4='potok-staging-multi-goal-pilot-v4';
export const multiGoalLabelsV4:Record<ReferenceGoalV4,string>={loss:'Похудение',maintain:'Поддержание',gain:'Набор',cut:'Сушка'};
export const multiGoalTargetsV4:Record<ReferenceGoalV4,readonly[number,number,number,number]>={loss:[1700,110,60,180],maintain:[2100,130,70,237.5],gain:[2400,150,75,281.25],cut:[1703,145,65,134]};
export function isStagingMultiGoalPilotEnabled(env:Record<string,string|undefined>=import.meta.env){return env.MODE==='staging-preview'&&env.VITE_POTOK_STAGING_PREVIEW==='true'&&env.VITE_SUPABASE_URL==='https://ozidryfvhkcbtpnulakq.supabase.co'&&env.VITE_POTOK_STAGING_MULTI_GOAL_PILOT==='true';}
const axes=['calories','protein','fat','carbs','fiber'] as const,slots=['breakfast','lunch','dinner','snack'] as const;
const decimal=/^(0|[1-9][0-9]{0,5})\.[0-9]{3}$/;
const fields=['id','name','allowedMealTypes','role','anchor','reusable','repeatFamily','dominantFamily','specialty','expensive','proteinSource','produceSource','nutrition','proteinGroup','cutEligible','portionKind','porridge','breakfastCompanion','snackEligible'] as const;
type Nutrition=Record<typeof axes[number],number>;
export type MultiGoalRecipe=RefRecipeV4&{ingredients:{name:string;amount:string;unit:string;state:string;sourceKey?:string}[];referenceOnly:boolean;method?:string;baseServings?:string};
export type MultiGoalDraft={version:number;goal:ReferenceGoalV4;noAvocado:boolean;createdAt:string;days:{day:number;totals:Nutrition;meals:{mealType:typeof slots[number];portions:PortionV4[];nutrition:Nutrition}[]}[]};
const obj=(v:unknown)=>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('V4_RESPONSE');return v as Record<string,unknown>;};
const stable=(v:unknown):string=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(stable).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable((v as Record<string,unknown>)[k])).join(',')+'}';
function decodeRecipe(v:unknown):MultiGoalRecipe{
 const r=obj(v);if(fields.some(k=>!Object.prototype.hasOwnProperty.call(r,k))||typeof r.id!=='string'||!r.id||typeof r.name!=='string'||!r.name||!Array.isArray(r.ingredients)||!r.ingredients.length||typeof r.referenceOnly!=='boolean')throw Error('V4_CATALOG');
 if(r.referenceOnly&&(typeof r.baseServings!=='string'||!decimal.test(r.baseServings)||typeof r.method!=='string'))throw Error('V4_REFERENCE');
 for(const item of r.ingredients){const a=obj(item);if(typeof a.name!=='string'||typeof a.amount!=='string'||!decimal.test(a.amount)||Number(a.amount)<=0||typeof a.unit!=='string'||!['g','ml','piece'].includes(a.unit)||typeof a.state!=='string'||r.referenceOnly&&typeof a.sourceKey!=='string')throw Error('V4_INGREDIENT');}
 const n=obj(r.nutrition);if(!axes.every(k=>typeof n[k]==='string'&&decimal.test(n[k] as string)))throw Error('V4_NUTRIENT');
 return r as unknown as MultiGoalRecipe;
}
export function multiGoalUnavailableV4(goal:ReferenceGoalV4,noAvocado:boolean){if(!referenceGoalsV4.includes(goal)||noAvocado&&goal!=='cut')throw Error('V4_SCOPE');return noAvocado?['D34','2625d36f-2671-5f16-b50e-333f87a6b4fb']:['REFERENCE_SINGLE_WALNUT_30G'];}
export async function decodeMultiGoalCatalogV4(raw:unknown){
 if(!Array.isArray(raw)||raw.length!==99)throw Error('V4_CATALOG');
 const catalog=raw.map(decodeRecipe);if(new Set(catalog.map(x=>x.id)).size!==99||catalog.filter(x=>!x.referenceOnly).length!==24)throw Error('V4_CATALOG');
 const projection=catalog.map(r=>Object.fromEntries(fields.map(k=>[k,r[k]])));
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable({domain:'potok-staging-multi-goal-reference-v4',payload:projection})));
 if([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')!==multiGoalDigestV4)throw Error('V4_CATALOG_DIGEST');
 return catalog;
}
// V28 expands only the personal pilot. The legacy V4 decoder remains strict.
export const personalCatalogDigestV28='c5f2c3db6176c13ad3203f28292f3bd9a3461dc6cece591b8ded8c05f9cf428f';
export const personalCatalogDigestV30='13771aeb4d11477608f877233cd2fd24c22d91ca9ca81e92f824ed347765cd4e';
export const personalCatalogDigestV33='7966ff4d464c920ce98ad7fadaf8e5f12a933f4460a0acc0822130bb8749837d';
export const personalCatalogDigestV35='63767d8000003bdd0946554cc2cc114e2631540a9321f9594d25e834dfca4c63';
export const personalCatalogCountV35=173;
export const personalCatalogDigestV44='dde193f9cdf57a9a66a566984171d89968691275319c874fdda515135a28431a';
export const personalCatalogCountV44=182;
export const personalCatalogDigestV45='ec18fafcf546e3291f679ac9aa56f3599dc6c35f8d51f6c8cbb48e952c9f8e60';
export const personalCatalogCountV45=188;
export const personalCatalogDigestV46='ce744f4ad510c8c4f25733a4efe4e7cd3d337d194066c1a2fe62cbe568d9d797';
export const personalCatalogCountV46=192;
export const personalCatalogDigestV49='63d2eb0d9fc605ad36282d024782256a4844e00b40211e9e6b49ae8db785940d';
export const personalCatalogCountV49=205;
export const personalCatalogDigestV51='3d3862e71a444d7428b7a17f40afc0a98a75b85780df808195cbccfb773bb78e';
export const personalCatalogCountV51=206;
export const personalCatalogDigestV59='35c09d5ea3936842e5351833a6593be8beb313956ad01085b9f053ce6e44820e';
export const personalCatalogCountV59=228;
export const personalCatalogDigestV62='c344e69fb0bcfcbde4b5d2abae7d70d1c4f01401c5d74c23da37175733b804c9';
export const personalCatalogCountV62=236;
export const personalCatalogRevision=(catalog:readonly MultiGoalRecipe[])=>catalog.length===personalCatalogCountV62?personalCatalogDigestV62:catalog.length===personalCatalogCountV59?personalCatalogDigestV59:catalog.length===personalCatalogCountV51?personalCatalogDigestV51:catalog.length===personalCatalogCountV49?personalCatalogDigestV49:catalog.length===personalCatalogCountV46?personalCatalogDigestV46:catalog.length===personalCatalogCountV45?personalCatalogDigestV45:catalog.length===personalCatalogCountV44?personalCatalogDigestV44:catalog.length===personalCatalogCountV35?personalCatalogDigestV35:catalog.length===116?personalCatalogDigestV33:catalog.length===110?personalCatalogDigestV30:catalog.length===104?personalCatalogDigestV28:multiGoalDigestV4;
export const personalCatalogForDraft=(catalog:readonly MultiGoalRecipe[],digest:string)=>{
 if(digest===multiGoalDigestV4&&[99,104,110,116,personalCatalogCountV35,personalCatalogCountV44,personalCatalogCountV45,personalCatalogCountV46,personalCatalogCountV49,personalCatalogCountV51,personalCatalogCountV59,personalCatalogCountV62].includes(catalog.length))return catalog.slice(0,99);
 if(digest===personalCatalogDigestV28&&[104,110,116,personalCatalogCountV35,personalCatalogCountV44,personalCatalogCountV45,personalCatalogCountV46,personalCatalogCountV49,personalCatalogCountV51,personalCatalogCountV59,personalCatalogCountV62].includes(catalog.length))return catalog.slice(0,104);
 if(digest===personalCatalogDigestV30&&[110,116,personalCatalogCountV35,personalCatalogCountV44,personalCatalogCountV45,personalCatalogCountV46,personalCatalogCountV49,personalCatalogCountV51,personalCatalogCountV59,personalCatalogCountV62].includes(catalog.length))return catalog.slice(0,110);
 if(digest===personalCatalogDigestV62&&catalog.length===personalCatalogCountV62)return catalog;
 if(digest===personalCatalogDigestV59&&[personalCatalogCountV59,personalCatalogCountV62].includes(catalog.length))return catalog.slice(0,personalCatalogCountV59);
 if(digest===personalCatalogDigestV51&&[personalCatalogCountV51,personalCatalogCountV59,personalCatalogCountV62].includes(catalog.length))return catalog.slice(0,personalCatalogCountV51);
 if(digest===personalCatalogDigestV49&&[personalCatalogCountV49,personalCatalogCountV51,personalCatalogCountV59,personalCatalogCountV62].includes(catalog.length))return catalog.slice(0,personalCatalogCountV49);
 if(digest===personalCatalogDigestV46&&[personalCatalogCountV46,personalCatalogCountV49,personalCatalogCountV51,personalCatalogCountV59,personalCatalogCountV62].includes(catalog.length))return catalog.slice(0,personalCatalogCountV46);
 if(digest===personalCatalogDigestV45&&[personalCatalogCountV45,personalCatalogCountV46,personalCatalogCountV49,personalCatalogCountV51,personalCatalogCountV59,personalCatalogCountV62].includes(catalog.length))return catalog.slice(0,personalCatalogCountV45);
 if(digest===personalCatalogDigestV44&&[personalCatalogCountV44,personalCatalogCountV45,personalCatalogCountV46,personalCatalogCountV49,personalCatalogCountV51,personalCatalogCountV59,personalCatalogCountV62].includes(catalog.length))return catalog.slice(0,personalCatalogCountV44);
 if(digest===personalCatalogDigestV35&&[personalCatalogCountV35,personalCatalogCountV44,personalCatalogCountV45,personalCatalogCountV46,personalCatalogCountV49,personalCatalogCountV51,personalCatalogCountV59,personalCatalogCountV62].includes(catalog.length))return catalog.slice(0,personalCatalogCountV35);
 if(digest===personalCatalogDigestV33&&[116,personalCatalogCountV35,personalCatalogCountV44,personalCatalogCountV45,personalCatalogCountV46,personalCatalogCountV49,personalCatalogCountV51,personalCatalogCountV59,personalCatalogCountV62].includes(catalog.length))return catalog.slice(0,116);
 throw Error('V28_CATALOG_REVISION');
};
export async function decodePersonalCatalogV28(raw:unknown,digest:unknown){
 if(digest===multiGoalDigestV4)return decodeMultiGoalCatalogV4(raw);
 if(digest===personalCatalogDigestV62){
  if(!Array.isArray(raw)||raw.length!==personalCatalogCountV62)throw Error('V62_CATALOG');
  await decodePersonalCatalogV28(raw.slice(0,personalCatalogCountV59),personalCatalogDigestV59);
  const c=raw.map(decodeRecipe);if(new Set(c.map(r=>r.id)).size!==personalCatalogCountV62)throw Error('V62_CATALOG');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable({domain:'potok-staging-full-catalog-v62',payload:c})));
  if([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')!==digest)throw Error('V62_CATALOG_DIGEST');
  return c;
 }
 if(digest===personalCatalogDigestV59){
  if(!Array.isArray(raw)||raw.length!==personalCatalogCountV59)throw Error('V59_CATALOG');
  await decodePersonalCatalogV28(raw.slice(0,personalCatalogCountV51),personalCatalogDigestV51);
  const c=raw.map(decodeRecipe);if(new Set(c.map(r=>r.id)).size!==personalCatalogCountV59)throw Error('V59_CATALOG');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable({domain:'potok-staging-full-catalog-v59',payload:c})));
  if([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')!==digest)throw Error('V59_CATALOG_DIGEST');
  return c;
 }
 if(digest===personalCatalogDigestV51){
  if(!Array.isArray(raw)||raw.length!==personalCatalogCountV51)throw Error('V51_CATALOG');
  await decodePersonalCatalogV28(raw.slice(0,personalCatalogCountV49),personalCatalogDigestV49);
  const c=raw.map(decodeRecipe);if(new Set(c.map(r=>r.id)).size!==personalCatalogCountV51)throw Error('V51_CATALOG');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable({domain:'potok-staging-full-catalog-v51',payload:c})));
  if([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')!==digest)throw Error('V51_CATALOG_DIGEST');
  return c;
 }
 if(digest===personalCatalogDigestV49){
  if(!Array.isArray(raw)||raw.length!==personalCatalogCountV49)throw Error('V49_CATALOG');
  await decodePersonalCatalogV28(raw.slice(0,personalCatalogCountV46),personalCatalogDigestV46);
  const c=raw.map(decodeRecipe);if(new Set(c.map(r=>r.id)).size!==personalCatalogCountV49)throw Error('V49_CATALOG');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable({domain:'potok-staging-full-catalog-v49',payload:c})));
  if([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')!==digest)throw Error('V49_CATALOG_DIGEST');
  return c;
 }
 if(digest===personalCatalogDigestV46){
  if(!Array.isArray(raw)||raw.length!==personalCatalogCountV46)throw Error('V46_CATALOG');
  await decodePersonalCatalogV28(raw.slice(0,personalCatalogCountV45),personalCatalogDigestV45);
  const c=raw.map(decodeRecipe);if(new Set(c.map(r=>r.id)).size!==personalCatalogCountV46)throw Error('V46_CATALOG');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable({domain:'potok-staging-full-catalog-v46',payload:c})));
  if([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')!==digest)throw Error('V46_CATALOG_DIGEST');
  return c;
 }
 if(digest===personalCatalogDigestV45){
  if(!Array.isArray(raw)||raw.length!==personalCatalogCountV45)throw Error('V45_CATALOG');
  await decodePersonalCatalogV28(raw.slice(0,personalCatalogCountV44),personalCatalogDigestV44);
  const c=raw.map(decodeRecipe);if(new Set(c.map(r=>r.id)).size!==personalCatalogCountV45)throw Error('V45_CATALOG');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable({domain:'potok-staging-full-catalog-v45',payload:c})));
  if([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')!==digest)throw Error('V45_CATALOG_DIGEST');
  return c;
 }
 if(digest===personalCatalogDigestV44){
  if(!Array.isArray(raw)||raw.length!==personalCatalogCountV44)throw Error('V44_CATALOG');
  await decodePersonalCatalogV28(raw.slice(0,personalCatalogCountV35),personalCatalogDigestV35);
  const c=raw.map(decodeRecipe);if(new Set(c.map(r=>r.id)).size!==personalCatalogCountV44)throw Error('V44_CATALOG');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable({domain:'potok-staging-full-catalog-v44',payload:c})));
  if([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')!==digest)throw Error('V44_CATALOG_DIGEST');
  return c;
 }
 if(digest===personalCatalogDigestV35){
  if(!Array.isArray(raw)||raw.length!==personalCatalogCountV35)throw Error('V35_CATALOG');
  await decodePersonalCatalogV28(raw.slice(0,116),personalCatalogDigestV33);
  const c=raw.map(decodeRecipe);if(new Set(c.map(r=>r.id)).size!==personalCatalogCountV35)throw Error('V35_CATALOG');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable({domain:'potok-staging-full-catalog-v35',payload:c})));
  if([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')!==digest)throw Error('V35_CATALOG_DIGEST');
  return c;
 }
 if(digest===personalCatalogDigestV33){
  if(!Array.isArray(raw)||raw.length!==116)throw Error('V33_CATALOG');
  await decodePersonalCatalogV28(raw.slice(0,110),personalCatalogDigestV30);
  const c=raw.map(decodeRecipe);if(new Set(c.map(r=>r.id)).size!==116)throw Error('V33_CATALOG');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable({domain:'potok-staging-full-catalog-v33',payload:c})));
  if([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')!==digest)throw Error('V33_CATALOG_DIGEST');
  return c;
 }
 if(digest===personalCatalogDigestV30){
  if(!Array.isArray(raw)||raw.length!==110)throw Error('V30_CATALOG');
  await decodePersonalCatalogV28(raw.slice(0,104),personalCatalogDigestV28);
  const c=raw.map(decodeRecipe);if(new Set(c.map(r=>r.id)).size!==110)throw Error('V30_CATALOG');
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable({domain:'potok-staging-full-catalog-v30',payload:c})));
  if([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')!==digest)throw Error('V30_CATALOG_DIGEST');
  return c;
 }
 if(digest!==personalCatalogDigestV28||!Array.isArray(raw)||raw.length!==104)throw Error('V28_CATALOG');
 await decodeMultiGoalCatalogV4(raw.slice(0,99));
 const catalog=raw.map(decodeRecipe);
 if(new Set(catalog.map(x=>x.id)).size!==104)throw Error('V28_CATALOG');
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stable({domain:'potok-staging-full-catalog-v28',payload:catalog})));
 if([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('')!==digest)throw Error('V28_CATALOG_DIGEST');
 return catalog;
}
export async function decodeMultiGoalContextV4(raw:unknown,goal:ReferenceGoalV4,noAvocado:boolean){
 const r=obj(raw),unavailable=multiGoalUnavailableV4(goal,noAvocado);
 if(r.contract!==multiGoalContractV4||r.catalogDigest!==multiGoalDigestV4||r.goal!==goal||r.noAvocado!==noAvocado||JSON.stringify(r.unavailable)!==JSON.stringify(unavailable)||!Array.isArray(r.catalog)||r.catalog.length!==99)throw Error('V4_CONTEXT');
 const catalog=await decodeMultiGoalCatalogV4(r.catalog);
 return {catalog,unavailable,draft:r.draft===null?null:decodeMultiGoalDraftV4(r.draft,catalog,goal,noAvocado)};
}
const num=(v:unknown)=>{const a=obj(v);if(!axes.every(k=>typeof a[k]==='number'&&Number.isFinite(a[k])&&(a[k] as number)>=0))throw Error('V4_TOTAL');return a as Nutrition;};
export const weekOfMultiGoalV4=(d:MultiGoalDraft):WeekV4=>d.days.map(x=>x.meals.map(m=>m.portions));
export function decodeMultiGoalDraftV4(raw:unknown,catalog:readonly MultiGoalRecipe[],goal:ReferenceGoalV4,noAvocado:boolean):MultiGoalDraft{
 const r=obj(raw);if(r.contract!=='potok-staging-multi-goal-draft-v4'||r.catalogDigest!==multiGoalDigestV4||r.status!=='REFERENCE_ONLY'||r.goal!==goal||r.noAvocado!==noAvocado||r.mayActivate!==false||r.createsDiaryFact!==false||r.createsCookEvent!==false||r.claimsPreparedBatch!==false||typeof r.createdAt!=='string'||typeof r.version!=='number'||!Number.isInteger(r.version)||r.version<1||!Array.isArray(r.days)||r.days.length!==7)throw Error('V4_DRAFT');
 const by=new Map(catalog.map(x=>[x.id,x]));
 const days=r.days.map((x,j)=>{const d=obj(x);if(d.day!==j+1||!Array.isArray(d.meals)||d.meals.length!==4)throw Error('V4_DAY');
 return {day:j+1,totals:num(d.totals),meals:d.meals.map((v,k)=>{const m=obj(v);if(m.mealType!==slots[k]||!Array.isArray(m.portions)||m.portions.length<1||m.portions.length>3)throw Error('V4_MEAL');const portions=m.portions.map(x=>{const p=obj(x);if(typeof p.id!=='string'||!by.has(p.id)||typeof p.twelfths!=='number'||!Number.isInteger(p.twelfths)||Object.keys(p).length!==2)throw Error('V4_PORTION');return {id:p.id,twelfths:p.twelfths};});
 const nutrition=num(m.nutrition);for(const axis of axes){const expected=portions.reduce((s,p)=>s+Math.round(Number(by.get(p.id)!.nutrition[axis])*1000)*p.twelfths,0)/12000;if(Math.abs(nutrition[axis]-expected)>1e-8)throw Error('V4_MEAL_TOTAL');}
 return {mealType:slots[k],portions,nutrition};})};});
 const draft={version:r.version,goal,noAvocado,createdAt:r.createdAt,days};const totals=verifyReferenceWeekV4(catalog,{goal,unavailable:multiGoalUnavailableV4(goal,noAvocado)},weekOfMultiGoalV4(draft)).totals;
 for(let d=0;d<7;d++)for(const axis of axes)if(Math.abs(totals[d][axis]-draft.days[d].totals[axis])>1e-8)throw Error('V4_DAILY_TOTAL');
 return draft;
}
export function eligibleMultiGoalSwapsV4(catalog:readonly MultiGoalRecipe[],draft:MultiGoalDraft,day:number,slot:number){
 const week=weekOfMultiGoalV4(draft),request={goal:draft.goal,unavailable:multiGoalUnavailableV4(draft.goal,draft.noAvocado)};
 const old=week[day]?.[slot]?.find(p=>catalog.find(x=>x.id===p.id)?.role==='CARB_SIDE');if(!old)return [];
 return catalog.filter(c=>c.role==='CARB_SIDE'&&c.id!==old.id).filter(c=>{try{swapReferenceSideV4(catalog,request,week,day,slot,c.id);return true;}catch{return false;}});
}
