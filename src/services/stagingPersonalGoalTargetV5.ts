/** Reference-only target read from the owner-scoped Staging endpoint.
 * Does not invent a target, change goal, or confer Premium entitlement.
 */
import {premiumGoalPolicyV19,premiumCutPolicyV63,isSpecialGoalV19,isPremiumPolicyForGoalV63} from './stagingPremiumGoalV19';
import {canonicalJsonV1,adaptiveNutritionSha256HexV1} from '../utils/adaptiveNutritionWireV1';
export type PersonalGoalModeV5='loss'|'maintain'|'gain'|'cut'|'recomposition';
export type GoalValuesV5=readonly[number,number,number,number];
/** Daily menu calories are permitted to vary by this amount around the
 * confirmed target; the server enforces the same ±50 kcal contract. */
export const personalMenuCalorieToleranceV5=50;
export function personalMenuCalorieRangeV64(calories:number):readonly[number,number]|null{
 if(!Number.isSafeInteger(calories)||calories-personalMenuCalorieToleranceV5<1000||calories>999999999)return null;
 return [calories-personalMenuCalorieToleranceV5,calories+personalMenuCalorieToleranceV5];
}
export const personalGoalContractV5='potok-staging-personal-goal-target-v5';
export const personalGoalPolicyRevisionV5='55b89e33-34dc-5ba9-a356-939de8f1b120';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const decimal=/^(0|[1-9][0-9]{0,8})$/;
const keys=['contract','goalRevision','goal','targetPolicyRevision','calories','protein','fat','carbs'] as const;
export type PersonalGoalSnapshotV5={contract:typeof personalGoalContractV5;goalRevision:string;goal:PersonalGoalModeV5;targetPolicyRevision:typeof personalGoalPolicyRevisionV5|typeof premiumGoalPolicyV19|typeof premiumCutPolicyV63;calories:string;protein:string;fat:string;carbs:string};
export type PersonalGoalTargetV5={snapshot:PersonalGoalSnapshotV5;targetDigest:string;values:GoalValuesV5};
export function assertPersonalGoalValuesV5(values:GoalValuesV5){
 const [cal,b,f,c]=values;
 if(values.length!==4||!values.every(x=>Number.isSafeInteger(x)&&x>=0&&x<=999999999)||cal-personalMenuCalorieToleranceV5<1000||Math.abs(cal-4*b-9*f-4*c)>2)throw Error('GOAL_NUTRITION_TARGET_REVIEW_REQUIRED');
 return values;
}
export async function decodePersonalGoalTargetV5(raw:unknown):Promise<PersonalGoalTargetV5>{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw Error('V5_GOAL_TARGET');
 const t=raw as Record<string,unknown>,s=t.snapshot as Record<string,unknown>;
 if(!s||typeof s!=='object'||Array.isArray(s)||Object.keys(s).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(s,k))||Object.keys(t).length!==2||
  s.contract!==personalGoalContractV5||(isSpecialGoalV19(s.goal)?!isPremiumPolicyForGoalV63(s.goal,s.targetPolicyRevision):s.targetPolicyRevision!==personalGoalPolicyRevisionV5)||typeof s.goalRevision!=='string'||!uuid.test(s.goalRevision)||
  !['loss','maintain','gain','cut','recomposition'].includes(String(s.goal))||!['calories','protein','fat','carbs'].every(k=>typeof s[k]==='string'&&decimal.test(s[k] as string))||typeof t.targetDigest!=='string'||!/^[a-f0-9]{64}$/.test(t.targetDigest))throw Error('V5_GOAL_TARGET');
 const values=assertPersonalGoalValuesV5([Number(s.calories),Number(s.protein),Number(s.fat),Number(s.carbs)]);
 const digest=await adaptiveNutritionSha256HexV1(new TextEncoder().encode(canonicalJsonV1({domain:personalGoalContractV5,payload:s})));
 if(digest!==t.targetDigest)throw Error('V5_GOAL_DIGEST');
 return {snapshot:s as unknown as PersonalGoalSnapshotV5,targetDigest:digest,values};
}
