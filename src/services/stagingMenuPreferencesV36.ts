import type {MultiGoalRecipe} from './stagingMultiGoalPilotV4';
import type {PersonalGoalTargetV5} from './stagingPersonalGoalTargetV5';
import {decodeDrinkPreferencesV49,drinkAllowedByPolicyV49,drinkTraitsV49,type DrinkPreferencesV49} from './stagingDrinkPolicyV49';
const drinkIdAllowed=(id:string)=>Object.prototype.hasOwnProperty.call(drinkTraitsV49,id);
export type MenuPreferencesV36={revision:number;excludeSoup:boolean;excludeSmoothie:boolean;breakfastDrinkId:string|null;breakfastDrinkIds?:readonly string[];drinkPolicy?:DrinkPreferencesV49};
export function selectedBreakfastDrinksV48(prefs:Pick<MenuPreferencesV36,'breakfastDrinkId'|'breakfastDrinkIds'>):readonly string[]{
 return prefs.breakfastDrinkIds??(prefs.breakfastDrinkId?[prefs.breakfastDrinkId]:[]);
}
export function decodeMenuPreferencesV36(raw:unknown):MenuPreferencesV36{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('V36_PREF');
 const v=raw as Record<string,unknown>;
 if(v.contract!=='potok-staging-menu-preferences-v36'||!Number.isSafeInteger(v.revision)||Number(v.revision)<0||typeof v.excludeSoup!=='boolean'||typeof v.excludeSmoothie!=='boolean'||!(v.breakfastDrinkId===null||typeof v.breakfastDrinkId==='string'&&drinkIdAllowed(v.breakfastDrinkId)))throw Error('V36_PREF');
 const ids=v.breakfastDrinkIds;
 if(ids!==undefined&&(!Array.isArray(ids)||ids.length>Object.keys(drinkTraitsV49).length||ids.some(x=>typeof x!=='string'||!drinkIdAllowed(x))||new Set(ids).size!==ids.length||JSON.stringify(ids)!==JSON.stringify([...ids].sort())||(ids[0]??null)!==v.breakfastDrinkId))throw Error('V48_PREF');
 const policy=v.drinkPolicy===undefined?undefined:decodeDrinkPreferencesV49(v.drinkPolicy);
 if(policy&&(!Array.isArray(ids)||ids.some(id=>!drinkAllowedByPolicyV49(id,policy))))throw Error('V49_PREF_PROJECTION');
 return {revision:v.revision as number,excludeSoup:v.excludeSoup,excludeSmoothie:v.excludeSmoothie,breakfastDrinkId:v.breakfastDrinkId,...(ids!==undefined?{breakfastDrinkIds:ids as string[]}:{}),...(policy?{drinkPolicy:policy}:{})};
}
export function eligibleBreakfastDrinksV36(catalog:readonly MultiGoalRecipe[],target:PersonalGoalTargetV5|null,blocked:readonly string[]){
 return catalog.filter(r=>r.role==='BEVERAGE'&&!blocked.includes(r.id)&&!!target&&(target.snapshot.goal!=='cut'||r.cutEligible)&&(!r.allowedGoals||r.allowedGoals.includes(target.snapshot.goal)));
}
export function effectiveBreakfastDrinkIdsV48(prefs:MenuPreferencesV36,options:readonly Pick<MultiGoalRecipe,'id'>[]){
 return selectedBreakfastDrinksV48(prefs).filter(id=>options.some(r=>r.id===id)&&(!prefs.drinkPolicy||drinkAllowedByPolicyV49(id,prefs.drinkPolicy)));
}
export function effectiveBreakfastDrinkV36(prefs:MenuPreferencesV36,options:readonly MultiGoalRecipe[]){return effectiveBreakfastDrinkIdsV48(prefs,options)[0]??null;}
