import type {MultiGoalRecipe} from './stagingMultiGoalPilotV4';
import type {PersonalGoalTargetV5} from './stagingPersonalGoalTargetV5';
export type MenuPreferencesV36={revision:number;excludeSoup:boolean;excludeSmoothie:boolean;breakfastDrinkId:string|null};
export function decodeMenuPreferencesV36(raw:unknown):MenuPreferencesV36{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('V36_PREF');
 const v=raw as Record<string,unknown>;
 if(v.contract!=='potok-staging-menu-preferences-v36'||!Number.isSafeInteger(v.revision)||Number(v.revision)<0||typeof v.excludeSoup!=='boolean'||typeof v.excludeSmoothie!=='boolean'||!(v.breakfastDrinkId===null||typeof v.breakfastDrinkId==='string'&&/^V35_(?:BD0[1-5]|B07)$/.test(v.breakfastDrinkId)))throw Error('V36_PREF');
 return {revision:v.revision as number,excludeSoup:v.excludeSoup,excludeSmoothie:v.excludeSmoothie,breakfastDrinkId:v.breakfastDrinkId};
}
export function eligibleBreakfastDrinksV36(catalog:readonly MultiGoalRecipe[],target:PersonalGoalTargetV5|null,blocked:readonly string[]){
 return catalog.filter(r=>r.role==='BEVERAGE'&&!blocked.includes(r.id)&&!!target&&(target.snapshot.goal!=='cut'||r.cutEligible)&&(!r.allowedGoals||r.allowedGoals.includes(target.snapshot.goal)));
}
export function effectiveBreakfastDrinkV36(prefs:MenuPreferencesV36,options:readonly MultiGoalRecipe[]){return options.some(r=>r.id===prefs.breakfastDrinkId)?prefs.breakfastDrinkId:null;}
