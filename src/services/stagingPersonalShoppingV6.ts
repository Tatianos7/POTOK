import { multiGoalDigestV4, personalCatalogForDraft, personalCatalogCountV35, personalCatalogCountV44, personalCatalogCountV45, personalCatalogCountV46, personalCatalogCountV49, personalCatalogCountV51, personalCatalogCountV59, personalCatalogCountV62, type MultiGoalRecipe } from './stagingMultiGoalPilotV4';
import type { PersonalDraftV5 } from './stagingPersonalGoalPilotV5';

export const shoppingContractV6='potok-staging-personal-shopping-v6';
export const isStagingPersonalShoppingEnabledV6=(env:Record<string,string|undefined>=import.meta.env)=>env.MODE==='staging-preview'&&env.VITE_POTOK_STAGING_PREVIEW==='true'&&env.VITE_SUPABASE_URL==='https://ozidryfvhkcbtpnulakq.supabase.co'&&env.VITE_POTOK_STAGING_PERSONAL_GOAL_PILOT==='true'&&env.VITE_POTOK_STAGING_PERSONAL_SHOPPING_PILOT==='true';
type Ingredient={identity:string;name:string;kind:'food'|'water';state:string;unit:string;milli:number};
export type ShoppingFactV6={id:string;ingredients:Ingredient[]};
export type ShoppingLineV6=Omit<Ingredient,'milli'>&{amount12:number;occurrences:number;recipeIds:string[]};
export type PrepCandidateV6={recipe:string;startDay:number;name:string;portions12:number;occurrences:{day:number;slot:number;twelfths:number}[]};
export type ShoppingPeriodV6={fromDay:number;dayCount:1|2|3|7};
const states=['raw','dry','frozen','cooked','as-sold'];
const identity=/^(?:(?:canonical|water):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|reference:[0-9]{5})$/;
const obj=(x:unknown)=>{if(!x||typeof x!=='object'||Array.isArray(x))throw Error('V6_RESPONSE');return x as Record<string,unknown>;};
const compare=(a:string,b:string)=>a<b?-1:a>b?1:0;
const stable=(v:unknown):string=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(stable).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable((v as Record<string,unknown>)[k])).join(',')+'}';
export function decodeShoppingFactsV6(raw:unknown,catalog:readonly MultiGoalRecipe[]):ShoppingFactV6[]{
 if(!Array.isArray(raw)||raw.length!==catalog.length||![99,104,110,116,personalCatalogCountV35,personalCatalogCountV44,personalCatalogCountV45,personalCatalogCountV46,personalCatalogCountV49,personalCatalogCountV51,personalCatalogCountV59,personalCatalogCountV62].includes(catalog.length))throw Error('V6_FACTS');
 const map=new Map(catalog.map(c=>[c.id,c])); const ids=new Set<string>();
 return raw.map(x=>{const f=obj(x),c=typeof f.id==='string'&&map.get(f.id);if(!c||ids.has(c.id)||!Array.isArray(f.ingredients)||f.ingredients.length!==c.ingredients.length)throw Error('V6_FACTS');ids.add(c.id);
 return {id:c.id,ingredients:f.ingredients.map((v,j)=>{const a=obj(v),i=c.ingredients[j];if(typeof a.identity!=='string'||!identity.test(a.identity)||!['food','water'].includes(String(a.kind))||a.kind==='water'&&!a.identity.startsWith('water:')||a.kind==='food'&&a.identity.startsWith('water:')||a.name!==i.name||a.state!==i.state||!states.includes(String(a.state))||a.unit!==i.unit||!['g','ml','piece'].includes(String(a.unit))||!Number.isSafeInteger(a.milli)||Number(a.milli)<=0||a.milli!==Math.round(Number(i.amount)*1000))throw Error('V6_FACT_INGREDIENT');return {identity:a.identity,name:i.name,kind:a.kind as Ingredient['kind'],state:i.state,unit:i.unit,milli:a.milli as number};})};});
}
/** Reference ingredient requirements only; never raw/cooked conversion, package rounding, or stored batch assertion. */
export function derivePersonalShoppingV6(draft:PersonalDraftV5,catalog:readonly MultiGoalRecipe[],facts:readonly ShoppingFactV6[],period:ShoppingPeriodV6){
 const {fromDay,dayCount}=period;if(!Number.isInteger(fromDay)||fromDay<1||![1,2,3,7].includes(dayCount)||fromDay+dayCount-1>7||draft.days.length!==7)throw Error('V6_PERIOD');
 const by=new Map(catalog.map(c=>[c.id,c])), fby=new Map(facts.map(f=>[f.id,f]));if(fby.size!==catalog.length)throw Error('V6_FACTS');
 const grouped=new Map<string,ShoppingLineV6>(), prep=new Map<string,PrepCandidateV6[]>();
 for(let k=fromDay-1;k<fromDay+dayCount-1;k++){const day=draft.days[k];if(day.day!==k+1||day.meals.length!==4)throw Error('V6_DAY');
 day.meals.forEach((meal,slot)=>{if(!meal.portions.length||new Set(meal.portions.map(p=>p.id)).size!==meal.portions.length)throw Error('V6_OCCURRENCE');meal.portions.forEach(p=>{const recipe=by.get(p.id),f=fby.get(p.id);if(!recipe||!f||!Number.isSafeInteger(p.twelfths)||p.twelfths<=0)throw Error('V6_COMPONENT');
 for(const a of f.ingredients){const key=JSON.stringify([a.identity,a.state,a.unit]);const prev=grouped.get(key);const amount12=(prev?.amount12??0)+a.milli*p.twelfths;if(!Number.isSafeInteger(amount12)||amount12<=0||prev&&prev.kind!==a.kind)throw Error('V6_AMOUNT');grouped.set(key,{identity:a.identity,kind:a.kind,state:a.state,unit:a.unit,name:prev&&compare(prev.name,a.name)<0?prev.name:a.name,amount12,occurrences:(prev?.occurrences??0)+1,recipeIds:[...new Set([...(prev?.recipeIds??[]),p.id])].sort(compare)});}
 if(recipe.reusable){const groups=prep.get(p.id)??[];let candidate=groups[groups.length-1];if(!candidate||day.day>candidate.startDay+1){candidate={recipe:p.id,startDay:day.day,name:recipe.name,portions12:0,occurrences:[]};groups.push(candidate);}candidate.portions12+=p.twelfths;candidate.occurrences.push({day:day.day,slot:slot+1,twelfths:p.twelfths});prep.set(p.id,groups);}
 });});}
 const lines=[...grouped.values()].sort((a,b)=>compare(a.identity,b.identity)||compare(a.state,b.state)||compare(a.unit,b.unit));
 const prepCandidates=[...prep.values()].flat().filter(p=>p.occurrences.length>=2).sort((a,b)=>compare(a.recipe,b.recipe)||a.startDay-b.startDay);const rawConversionRequired=lines.filter(x=>x.state==='cooked').length;
 return {fromDay,dayCount,mealCount:dayCount*4,lines,prepCandidates,rawConversionRequired,mayActivate:false,createsDiaryFact:false,createsCookEvent:false,claimsPreparedBatch:false,purchaseListComplete:false,rawQuantitiesComplete:rawConversionRequired===0};
}
export function decodePersonalShoppingV6(raw:unknown,draft:PersonalDraftV5,catalog:readonly MultiGoalRecipe[],period:ShoppingPeriodV6){
 const r=obj(raw);if(r.contract!==shoppingContractV6||r.goalRevision!==draft.target.snapshot.goalRevision||r.targetDigest!==draft.target.targetDigest||r.version!==draft.version||r.catalogDigest!==(draft.catalogDigest??multiGoalDigestV4))throw Error('V6_STALE_PLAN');
 const versioned=personalCatalogForDraft(catalog,draft.catalogDigest??multiGoalDigestV4);
 const facts=decodeShoppingFactsV6(r.facts,versioned);const expected=derivePersonalShoppingV6(draft,versioned,facts,period);
 if(Object.keys(expected).some(k=>stable(r[k])!==stable(expected[k as keyof typeof expected])))throw Error('V6_PROJECTION_MISMATCH');return expected;
}
