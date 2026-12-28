import groups from './stagingExclusionCatalogV12.json';
import {decodePersonalContextV5,weekOfPersonalDraftV5,type PersonalDraftV5} from './stagingPersonalGoalPilotV5';
import type {MultiGoalRecipe} from './stagingMultiGoalPilotV4';
import type {WeekV4} from './stagingMultiGoalVarietyV4';
export const exclusionGroupsV12=groups.map(g=>Object.freeze({...g,identities:Object.freeze(g.identities),recipeIds:Object.freeze(g.recipeIds),additionalRecipeIds:Object.freeze(g.additionalRecipeIds)}));
export type ExclusionsV12={revision:number;keys:string[];blocked:string[]};
const by=new Map(exclusionGroupsV12.map(g=>[g.key,g]));
export function normalizeExclusionsV12(keys:unknown):string[]{
 if(!Array.isArray(keys)||keys.length>by.size||keys.some(k=>typeof k!=='string'||!by.has(k))||new Set(keys).size!==keys.length)throw Error('V12_KEYS');
 return [...keys].sort();
}
export function blockedRecipeIdsV12(keys:unknown,catalog?:readonly MultiGoalRecipe[]):string[]{
 const ids=[...new Set(normalizeExclusionsV12(keys).flatMap(k=>by.get(k)!.recipeIds))].sort();
 if(catalog&&ids.some(id=>!catalog.some(c=>c.id===id)))throw Error('V12_CATALOG');
 return ids;
}
export function hasExcludedRecipeV12(w:WeekV4,blocked:readonly string[]){
 const set=new Set(blocked);return w.some(d=>d.some(m=>m.some(p=>set.has(p.id))));
}
export function requireExcludedFreeV12(draft:PersonalDraftV5,exclusions:ExclusionsV12){
 if(hasExcludedRecipeV12(weekOfPersonalDraftV5(draft),exclusions.blocked))throw Error('V12_EXCLUDED_RECIPE');
}
export async function decodeExclusionContextV12(raw:unknown){
 const c=await decodePersonalContextV5(raw); const x=raw as Record<string,unknown>,e=x.exclusions as ExclusionsV12;
 if(!e||!Number.isSafeInteger(e.revision)||e.revision<0||!Array.isArray(e.blocked)||!Number.isSafeInteger(x.baseVersion)||Number(x.baseVersion)<0||typeof x.previousPlanIncompatible!=='boolean')throw Error('V12_CONTEXT');
 const keys=normalizeExclusionsV12(e.keys),blocked=blockedRecipeIdsV12(keys,c.catalog);
 if(JSON.stringify(keys)!==JSON.stringify(e.keys)||JSON.stringify(blocked)!==JSON.stringify(e.blocked)||e.revision===0&&keys.length>0)throw Error('V12_MISMATCH');
 if(c.draft){if(x.previousPlanIncompatible||c.draft.version!==x.baseVersion)throw Error('V12_DRAFT');requireExcludedFreeV12(c.draft,e);}
 else if((Number(x.baseVersion)>0)!==x.previousPlanIncompatible)throw Error('V12_DRAFT');
 return {...c,exclusions:{revision:e.revision,keys,blocked},baseVersion:Number(x.baseVersion),previousPlanIncompatible:x.previousPlanIncompatible};
}
