import additionsV62 from './stagingExclusionCatalogV62.json';
import additionsV59 from './stagingExclusionCatalogV59.json';
import menuChanges from './stagingExclusionCatalogV35.json';
import oldGroups from './stagingExclusionCatalogV12.json';
import changes from './stagingExclusionCatalogV28.json';
import dairyChanges from './stagingExclusionCatalogV30.json';
import breakfastChanges from './stagingExclusionCatalogV33.json';
import {decodePersonalContextV5,weekOfPersonalDraftV5,type PersonalDraftV5} from './stagingPersonalGoalPilotV5';
import type {WeekV4} from './stagingMultiGoalVarietyV4';
const delta=changes.existing as Record<string,{identities?:string[];recipeIds?:string[]}>;
const groups=[...oldGroups.map(g=>{const d=delta[g.key];if(!d)return g;return {...g,identities:[...new Set([...g.identities,...(d.identities??[])])].sort(),recipeIds:[...new Set([...g.recipeIds,...(d.recipeIds??[])])].sort(),additionalRecipeIds:[...new Set([...g.additionalRecipeIds,...(d.recipeIds??[])])].sort()};}),...changes.newGroups];
const d30=dairyChanges.existing as Record<string,{identities?:string[];recipeIds?:string[]}>;
const expanded=[...groups.map(g=>{const d=d30[g.key];if(!d)return g;return {...g,identities:[...new Set([...g.identities,...(d.identities??[])])].sort(),recipeIds:[...new Set([...g.recipeIds,...(d.recipeIds??[])])].sort(),additionalRecipeIds:[...new Set([...g.additionalRecipeIds,...(d.recipeIds??[])])].sort()};}),...dairyChanges.newGroups];
const d33=breakfastChanges as Record<string,{recipeIds:string[]}>;
const full=expanded.map(g=>{const d=d33[g.key];if(!d)return g;return {...g,recipeIds:[...new Set([...g.recipeIds,...d.recipeIds])].sort(),additionalRecipeIds:[...new Set([...g.additionalRecipeIds,...d.recipeIds])].sort()};});
const d35=menuChanges.existing as Record<string,{identities:string[];recipeIds:string[]}>;
const menuExpanded=[...full.map(g=>{const d=d35[g.key];if(!d)return g;return {...g,identities:[...new Set([...g.identities,...d.identities])].sort(),recipeIds:[...new Set([...g.recipeIds,...d.recipeIds])].sort(),additionalRecipeIds:[...new Set([...g.additionalRecipeIds,...d.recipeIds])].sort()};}),...menuChanges.newGroups];
const fruitIds:Record<string,string[]>={"apple":["V44_FR_APPLE"],"pear":["V44_FR_PEAR","V44_SN_PEAR_CURD"],"orange":["V44_FR_ORANGE","V44_SN_ORANGE_CURD"],"kiwi":["V44_FR_KIWI","V44_SN_KIWI_CURD"],"banana":["V44_FR_BANANA"],"strawberry":["V44_FR_STRAWBERRY"],"curd":["V44_SN_PEAR_CURD","V44_SN_KIWI_CURD","V44_SN_ORANGE_CURD"],"dairy":["V44_SN_PEAR_CURD","V44_SN_KIWI_CURD","V44_SN_ORANGE_CURD"]};
const fruitExpanded=menuExpanded.map(g=>fruitIds[g.key]?{...g,recipeIds:[...g.recipeIds,...fruitIds[g.key]].sort(),additionalRecipeIds:[...g.additionalRecipeIds,...fruitIds[g.key]].sort()}:g);
const snackIdsV45:Record<string,string[]>={"avocado":["V45_TOAST_GUAC","V45_OMELET_ROLL"],"black_pepper":["V45_TOAST_GUAC","V45_OMELET_ROLL"],"butter":["V45_OMELET_ROLL"],"carrot":["V45_VEG_CARROT","V45_VEG_MIX"],"celery":["V45_VEG_CELERY","V45_VEG_MIX"],"cilantro":["V45_TOAST_GUAC"],"coriander":["V45_TOAST_GUAC"],"cucumber":["V45_VEG_CUCUMBER","V45_VEG_MIX","V45_TOAST_GUAC"],"dairy":["V45_OMELET_ROLL"],"egg":["V45_OMELET_ROLL"],"garlic":["V45_TOAST_GUAC"],"hot_pepper":["V45_TOAST_GUAC"],"lemon":["V45_TOAST_GUAC","V45_OMELET_ROLL"],"milk":["V45_OMELET_ROLL"],"olive_oil":["V45_OMELET_ROLL"],"onion":["V45_OMELET_ROLL"],"parsley":["V45_OMELET_ROLL"],"salt":["V45_TOAST_GUAC","V45_OMELET_ROLL"],"tomato":["V45_OMELET_ROLL"],"wheat":["V45_TOAST_GUAC"],"wholegrain_bread":["V45_TOAST_GUAC"]};
const snackExpanded=fruitExpanded.map(g=>snackIdsV45[g.key]?{...g,recipeIds:[...g.recipeIds,...snackIdsV45[g.key]].sort(),additionalRecipeIds:[...g.additionalRecipeIds,...snackIdsV45[g.key]].sort()}:g);
const snackIdsV46:Record<string,string[]>={"beans":["V46_BEAN_ROLL"],"carrot":["V46_BEAN_ROLL","V46_TUNA_TOAST"],"cheese":["V46_CHEESE_WAFFLE"],"cucumber":["V46_BEAN_ROLL","V46_TUNA_TOAST"],"curd":["V46_CHEESE_WAFFLE"],"dairy":["V46_FIBER_BREAD","V46_TUNA_TOAST","V46_CHEESE_WAFFLE"],"dill":["V46_TUNA_TOAST"],"egg":["V46_FIBER_BREAD","V46_TUNA_TOAST","V46_CHEESE_WAFFLE"],"fish":["V46_TUNA_TOAST"],"flour":["V46_BEAN_ROLL","V46_CHEESE_WAFFLE"],"garlic":["V46_BEAN_ROLL"],"kefir":["V46_FIBER_BREAD"],"leaf_lettuce":["V46_BEAN_ROLL"],"mustard":["V46_TUNA_TOAST"],"onion":["V46_BEAN_ROLL"],"parsley":["V46_BEAN_ROLL"],"rice":["V46_CHEESE_WAFFLE"],"rye":["V46_TUNA_TOAST"],"salt":["V46_BEAN_ROLL","V46_CHEESE_WAFFLE"],"sour_cream":["V46_TUNA_TOAST"],"tomato":["V46_BEAN_ROLL"],"tuna":["V46_TUNA_TOAST"],"vinegar":["V46_TUNA_TOAST"],"wheat":["V46_FIBER_BREAD","V46_BEAN_ROLL","V46_TUNA_TOAST"]};
const snackExpandedV46=snackExpanded.map(g=>snackIdsV46[g.key]?{...g,recipeIds:[...g.recipeIds,...snackIdsV46[g.key]].sort(),additionalRecipeIds:[...g.additionalRecipeIds,...snackIdsV46[g.key]].sort()}:g);
const drinkIdsV49:Record<string,string[]>={dairy:['V49_DECAF_MILK','V49_RYAZHENKA','V49_YOGURT','V49_TEA_LF','V49_COFFEE_LF','V49_DECAF_LF','V49_COCOA_LF','V49_KEFIR_LF','V49_RYAZHENKA_LF','V49_YOGURT_LF'], milk:['V49_DECAF_MILK','V49_TEA_LF','V49_COFFEE_LF','V49_DECAF_LF','V49_COCOA_LF'], yogurt:['V49_YOGURT','V49_YOGURT_LF'],kefir:['V49_KEFIR_LF'],cocoa:['V49_COCOA_WATER','V49_COCOA_LF'],tea:['V49_CHAMOMILE','V49_TEA_LF'],coffee:['V49_DECAF','V49_DECAF_MILK','V49_COFFEE_LF','V49_DECAF_LF']};
const drinkExpandedV49=snackExpandedV46.map(g=>drinkIdsV49[g.key]?{...g,recipeIds:[...g.recipeIds,...drinkIdsV49[g.key]].sort(),additionalRecipeIds:[...g.additionalRecipeIds,...drinkIdsV49[g.key]].sort()}:g);
const teaExpandedV51=drinkExpandedV49.map(g=>g.key==='tea'?{...g,recipeIds:[...g.recipeIds,'V51_GREEN_TEA'].sort(),additionalRecipeIds:[...g.additionalRecipeIds,'V51_GREEN_TEA'].sort()}:g);
const d59=additionsV59.existing as Record<string,{identities:string[];recipeIds:string[]}>;
const expandedV59=[...teaExpandedV51.map(g=>{const d=d59[g.key];if(!d)return g;return {...g,identities:[...new Set([...g.identities,...d.identities])].sort(),recipeIds:[...new Set([...g.recipeIds,...d.recipeIds])].sort(),additionalRecipeIds:[...new Set([...g.additionalRecipeIds,...d.recipeIds])].sort()};}),...additionsV59.newGroups];
const d62=additionsV62.existing as Record<string,{identities:string[];recipeIds:string[]}>;
const expandedV62=[...expandedV59.map(g=>{const d=d62[g.key];if(!d)return g;return {...g,identities:[...new Set([...g.identities,...d.identities])].sort(),recipeIds:[...new Set([...g.recipeIds,...d.recipeIds])].sort(),additionalRecipeIds:[...new Set([...g.additionalRecipeIds,...d.recipeIds])].sort()};}),...additionsV62.newGroups];
export const exclusionGroupsV12=expandedV62.map(g=>Object.freeze({...g,identities:Object.freeze(g.identities),recipeIds:Object.freeze(g.recipeIds),additionalRecipeIds:Object.freeze(g.additionalRecipeIds)}));
export type ExclusionsV12={revision:number;keys:string[];blocked:string[]};
const by=new Map(exclusionGroupsV12.map(g=>[g.key,g]));
const oldBy=new Map(oldGroups.map(g=>[g.key,g]));
export function normalizeExclusionsV12(keys:unknown):string[]{
 if(!Array.isArray(keys)||keys.length>by.size||keys.some(k=>typeof k!=='string'||!by.has(k))||new Set(keys).size!==keys.length)throw Error('V12_KEYS');
 return [...keys].sort();
}
export function blockedRecipeIdsV12(keys:unknown,catalog?:readonly {id:string}[]):string[]{
 const normalized=normalizeExclusionsV12(keys);
 const mapping=catalog?.length===99?oldBy:catalog?.length===104?new Map(groups.map(g=>[g.key,g])):catalog?.length===110?new Map(expanded.map(g=>[g.key,g])):catalog?.length===116?new Map(full.map(g=>[g.key,g])):catalog?.length===173?new Map(menuExpanded.map(g=>[g.key,g])):catalog?.length===182?new Map(fruitExpanded.map(g=>[g.key,g])):catalog?.length===188?new Map(snackExpanded.map(g=>[g.key,g])):catalog?.length===192?new Map(snackExpandedV46.map(g=>[g.key,g])):catalog?.length===205?new Map(drinkExpandedV49.map(g=>[g.key,g])):catalog?.length===206?new Map(teaExpandedV51.map(g=>[g.key,g])):catalog?.length===228?new Map(expandedV59.map(g=>[g.key,g])):by;
 if(normalized.some(k=>!mapping.has(k)&&![...additionsV59.newGroups,...additionsV62.newGroups].some(g=>g.key===k)))throw Error('V12_CATALOG');
 const ids=[...new Set(normalized.flatMap(k=>mapping.get(k)?.recipeIds??[]))].sort();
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
