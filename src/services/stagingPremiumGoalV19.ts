import {calculateBMR,getActivityFactor,isGoalEnergyConsistent} from '../utils/goalProjection';
import {isStagingGoalPreferencesEnabledV18} from './stagingGoalPreferencesV18';
export const premiumGoalPolicyV19='b793f6a4-d7aa-4ac4-86af-66c8001f9019';
export const premiumSpecialGoalsV19=['cut','recomposition'] as const;
export type PremiumSpecialGoalV19=typeof premiumSpecialGoalsV19[number];
export type TrainingKindV19='none'|'cardio'|'strength'|'mixed';
export type PremiumGoalInputV19={goal:PremiumSpecialGoalV19;gender:'male'|'female';age:number;weight:number;height:number;lifestyle:string;trainingPlace:'none'|'home'|'gym';trainingKind:TrainingKindV19;intensity:number;bodyFat:number|null};
export type GoalPreviewV19={calories:number;protein:number;fat:number;carbs:number;bmr:number;tdee:number;intensity:number;goal:PremiumSpecialGoalV19};
export type GoalScopeV19={revision:string|null;goal:PremiumSpecialGoalV19|null;trainingKind:TrainingKindV19|null;bodyFat:number|null};
export function isStagingPremiumGoalEnabledV19(env:Record<string,string|undefined>=import.meta.env){return isStagingGoalPreferencesEnabledV18(env)&&env.VITE_POTOK_STAGING_PREMIUM_GOALS==='true';}
export const isSpecialGoalV19=(v:unknown):v is PremiumSpecialGoalV19=>v==='cut'||v==='recomposition';
export const specializedGoalFromLabelV19=(v:string):PremiumSpecialGoalV19|null=>v==='Сушка'||v==='cut'?'cut':v==='Рекомпозиция тела'||v==='recomposition'?'recomposition':null;
export function strengthSelectedV19(kind:TrainingKindV19){return kind==='strength'||kind==='mixed';}
export function validateSpecialInputV19(x:PremiumGoalInputV19){
 if(!isSpecialGoalV19(x.goal)||!['male','female'].includes(x.gender)||!Number.isInteger(x.age)||x.age<19||x.age>64||!Number.isFinite(x.weight)||x.weight<30||x.weight>300||!Number.isFinite(x.height)||x.height<120||x.height>250||!['sedentary','light','moderate','high','very-high'].includes(x.lifestyle)||!['none','home','gym'].includes(x.trainingPlace)||!['none','cardio','strength','mixed'].includes(x.trainingKind)||x.trainingPlace==='none'&&x.trainingKind!=='none'||x.trainingPlace!=='none'&&x.trainingKind==='none'||x.bodyFat!==null&&(!Number.isFinite(x.bodyFat)||x.bodyFat<=0||x.bodyFat>=100))throw Error('V19_PROFILE');
 if(x.goal==='recomposition'&&!strengthSelectedV19(x.trainingKind))throw Error('V19_STRENGTH_REQUIRED');
 if(x.goal==='cut'&&![10,15].includes(x.intensity)||x.goal==='recomposition'&&![0,5].includes(x.intensity))throw Error('V19_INTENSITY');
 // Conservative trial screening, not medical clearance: abstain on low BMI or very high activity.
 if(x.weight/(x.height/100)**2<18.5||x.lifestyle==='very-high')throw Error('V19_REVIEW');
}
/** Trial-only calculation. The published policy must be independently reviewed
 * before broad rollout. The basal expenditure is not a clinical safety threshold.
 * Owner-approved trial 2026-12-28: 10/15% cut, 0/5% recomposition.
 * Context: Roberts et al. PMID 32148575; ISSN PMID 28642676; Murphy/Koehler
 * PMID 34623696; IOC REDs PMID 37752011. Margins are conservative app trial
 * constraints, not validated diagnoses or universal nutrition requirements. */
export function previewSpecialGoalV19(x:PremiumGoalInputV19):GoalPreviewV19{
 validateSpecialInputV19(x);
 const bmr=calculateBMR(x.gender,x.weight,x.height,x.age), tdee=bmr*getActivityFactor(x.lifestyle);
 const calories=Math.round(tdee*(1-x.intensity/100));
 // Protein 2 g/kg; 25% fat target with headroom so the lower menu band remains ≥0.8 g/kg; remaining energy carbs.
 // No forced restriction when the candidate cannot fit all trial guards.
 const protein=Math.ceil(2*x.weight),fat=Math.ceil(Math.max(.8*x.weight/.9,calories*.25/9));
 const carbs=Math.round((calories-4*protein-9*fat)/4);
 const p={goal:x.goal,intensity:x.intensity,bmr:Math.round(bmr),tdee:Math.round(tdee),calories,protein,fat,carbs};
 assertSpecialValuesV19(x,p);
 return p;
}
export function assertSpecialValuesV19(x:PremiumGoalInputV19,p:Pick<GoalPreviewV19,'calories'|'protein'|'fat'|'carbs'>){
 validateSpecialInputV19(x);
 const bmr=calculateBMR(x.gender,x.weight,x.height,x.age),tdee=bmr*getActivityFactor(x.lifestyle);
 const {calories,protein,fat,carbs}=p;
 if(!isGoalEnergyConsistent(calories,protein,fat,carbs)||calories-50<Math.max(1000,bmr)||tdee-(calories-50)>x.weight*.005*7700/7+1||calories>Math.round(tdee)||calories<Math.round(tdee*(1-x.intensity/100))||x.goal==='cut'&&calories>Math.round(tdee*.9)||x.goal==='recomposition'&&x.intensity===0&&calories!==Math.round(tdee)
 ||protein<Math.ceil(2*x.weight)||protein>Math.round(2.2*x.weight)||fat*.9+1e-8<.8*x.weight||fat*.9*9<(calories+50)*.20||fat*1.1*9>(calories-50)*.35||carbs*.85+1e-8<2*x.weight)throw Error('V19_REVIEW');
 return p;
}
