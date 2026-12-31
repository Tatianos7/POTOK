import {calculateBMR,getActivityFactor,isGoalEnergyConsistent} from '../utils/goalProjection';
import {isStagingGoalPreferencesEnabledV18} from './stagingGoalPreferencesV18';
export const premiumCutPolicyV63='63d8b210-59c4-4ca6-962f-c4ac210fa6d3';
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
/** Explain trial policy rejection separately from an unconfirmed server operation. */
export function premiumGoalIssueTextV19(error:unknown):string{
 const code=error instanceof Error?error.message:'';
 switch(code){
  case 'V19_STRENGTH_REQUIRED':return 'Рекомпозиция доступна только при силовых тренировках.';
  case 'V19_PROFILE':return 'Проверьте параметры и тип тренировок.';
  case 'V19_INTENSITY':return 'Выберите доступную интенсивность цели.';
  case 'V19_REVIEW':return 'При выбранных параметрах расчёт не проходит ограничения по калориям или КБЖУ. Цель не изменена. Выберите другую цель или обсудите индивидуальный расчёт со специалистом.';
  case 'V19_SESSION':case 'V19_SESSION_CHANGED':case 'V19_ACCESS':return 'Не удалось подтвердить доступ. Проверьте вход в аккаунт и попробуйте снова.';
  default:return 'Не удалось подтвердить расчёт или сохранение цели. Проверьте подключение и повторите попытку.';
 }
}
export function strengthSelectedV19(kind:TrainingKindV19){return kind==='strength'||kind==='mixed';}
export const isCutIntensityV60=(v:number)=>Number.isFinite(v)&&v>=1&&v<=15&&Math.abs(v*10-Math.round(v*10))<1e-8;
export const formatCutIntensityV60=(v:number)=>v.toLocaleString('ru-RU',{maximumFractionDigits:1});
export function validateSpecialInputV19(x:PremiumGoalInputV19){
 if(!isSpecialGoalV19(x.goal)||!['male','female'].includes(x.gender)||!Number.isInteger(x.age)||x.age<19||x.age>64||!Number.isFinite(x.weight)||x.weight<30||x.weight>300||!Number.isFinite(x.height)||x.height<120||x.height>250||!['sedentary','light','moderate','high','very-high'].includes(x.lifestyle)||!['none','home','gym'].includes(x.trainingPlace)||!['none','cardio','strength','mixed'].includes(x.trainingKind)||x.trainingPlace==='none'&&x.trainingKind!=='none'||x.trainingPlace!=='none'&&x.trainingKind==='none'||x.bodyFat!==null&&(!Number.isFinite(x.bodyFat)||x.bodyFat<=0||x.bodyFat>=100))throw Error('V19_PROFILE');
 if(x.goal==='recomposition'&&!strengthSelectedV19(x.trainingKind))throw Error('V19_STRENGTH_REQUIRED');
 if(x.goal==='cut'&&(!isCutIntensityV60(x.intensity))||x.goal==='recomposition'&&![0,5].includes(x.intensity))throw Error('V19_INTENSITY');
 // Conservative trial screening, not medical clearance: abstain on low BMI or very high activity.
 if(x.weight/(x.height/100)**2<18.5||x.lifestyle==='very-high')throw Error('V19_REVIEW');
}
/** Trial-only calculation. The published policy must be independently reviewed
 * before broad rollout. The basal expenditure is not a clinical safety threshold.
 * Owner-approved trial 2026-12-28: 10/15% cut, 0/5% recomposition.
 * 2026-12-31: offer only an explicitly accepted lower cut deficit, at 0.1 percentage-point precision,
 * with the same nutrient, energy, screening and rate-of-loss guards.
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
/** An offer only: the caller must explicitly save using the offered intensity.
 * Never reinterpret invalid profiles, session errors, or recomposition.
 * Tenths of a percentage point are the displayed and persisted precision. */
export function previewSpecialGoalOfferV60(input:PremiumGoalInputV19):GoalPreviewV19{
 try{return previewSpecialGoalV19(input);}
 catch(err){
  if(input.goal!=='cut'||!(err instanceof Error)||err.message!=='V19_REVIEW')throw err;
  for(let tenth=Math.round(input.intensity*10)-1;tenth>=10;tenth--){
   try{return previewSpecialGoalV19({...input,intensity:tenth/10});}
   catch(candidateError){if(!(candidateError instanceof Error)||candidateError.message!=='V19_REVIEW')throw candidateError;}
  }
  throw err;
 }
}
export function assertSpecialValuesV19(x:PremiumGoalInputV19,p:Pick<GoalPreviewV19,'calories'|'protein'|'fat'|'carbs'>){
 validateSpecialInputV19(x);
 const bmr=calculateBMR(x.gender,x.weight,x.height,x.age),tdee=bmr*getActivityFactor(x.lifestyle);
 const {calories,protein,fat,carbs}=p;
 if(!isGoalEnergyConsistent(calories,protein,fat,carbs)||calories-50<Math.max(1000,bmr)||tdee-(calories-50)>x.weight*.005*7700/7+1||calories>Math.round(tdee)||calories<Math.round(tdee*(1-x.intensity/100))||x.goal==='cut'&&(calories>Math.round(tdee*(1-([10,15].includes(x.intensity)?10:x.intensity)/100))||![10,15].includes(x.intensity)&&calories+50>tdee)||x.goal==='recomposition'&&x.intensity===0&&calories!==Math.round(tdee)
 ||protein<Math.ceil(2*x.weight)||protein>Math.round(2.2*x.weight)||fat*.9+1e-8<.8*x.weight||81*fat<2*(calories+50)||990*fat>35*(calories-50)||carbs*.85+1e-8<2*x.weight)throw Error('V19_REVIEW');
 return p;
}

/** Stage-only adaptive cut: retain conservative protein, minimum fat, energy and
 * loss-rate guards. Adjust carbohydrate floor only for low-load adults; the
 * actual day's carb and fat percentage constraints are enforced separately.
 * 130 g is a population reference intake, not medical clearance; higher-load
 * profiles retain the former 2 g/kg lower-band requirement. Sources: PMID
 * 32148575; National Academies DRI, https://www.ncbi.nlm.nih.gov/books/NBK545442/.
 * Clinical review still required before broad publication. */
export function assertCutValuesV63(x:PremiumGoalInputV19,p:Pick<GoalPreviewV19,'calories'|'protein'|'fat'|'carbs'>){
 if(x.goal!=='cut'){assertSpecialValuesV19(x,p);return;}
 validateSpecialInputV19(x);
 const bmr=calculateBMR(x.gender,x.weight,x.height,x.age),tdee=bmr*getActivityFactor(x.lifestyle);
 const {calories,protein,fat,carbs}=p;
 const lowLoad=['sedentary','light'].includes(x.lifestyle)&&['none','strength'].includes(x.trainingKind);
 const lowerCarbs=Math.max(130,carbs*.85);
 if(![calories,protein,fat,carbs].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=99999)||!isGoalEnergyConsistent(calories,protein,fat,carbs)||
 calories-50<Math.max(1000,bmr)||tdee-(calories-50)>x.weight*.005*7700/7+1||calories>Math.round(tdee)||calories<Math.round(tdee*(1-x.intensity/100))||
 calories>Math.round(tdee*(1-([10,15].includes(x.intensity)?10:x.intensity)/100))||![10,15].includes(x.intensity)&&calories+50>tdee||
 protein<Math.ceil(2*x.weight)||protein>Math.round(2.2*x.weight)||fat*.9+1e-8<.8*x.weight||
 9*fat<.20*calories||9*fat>.35*calories||carbs<130||(lowLoad?lowerCarbs+1e-8<1.5*x.weight:carbs*.85+1e-8<Math.max(130,2*x.weight)))throw Error('V19_REVIEW');
}
export function previewSpecialGoalV63(x:PremiumGoalInputV19):GoalPreviewV19{
 if(x.goal!=='cut')return previewSpecialGoalV19(x);
 validateSpecialInputV19(x);
 const bmr=calculateBMR(x.gender,x.weight,x.height,x.age),tdee=bmr*getActivityFactor(x.lifestyle);
 const calories=Math.round(tdee*(1-x.intensity/100)),protein=Math.ceil(2*x.weight),fat=Math.ceil(Math.max(.8*x.weight/.9,calories*.25/9));
 const carbs=Math.round((calories-4*protein-9*fat)/4);
 const p={goal:x.goal,intensity:x.intensity,bmr:Math.round(bmr),tdee:Math.round(tdee),calories,protein,fat,carbs};
 assertCutValuesV63(x,p);return p;
}
export function previewSpecialGoalOfferV63(input:PremiumGoalInputV19):GoalPreviewV19{
 if(input.goal!=='cut')return previewSpecialGoalOfferV60(input);
 try{return previewSpecialGoalV63(input);}catch(err){
  if(!(err instanceof Error)||err.message!=='V19_REVIEW')throw err;
  for(let tenth=Math.round(input.intensity*10)-1;tenth>=10;tenth--){
   try{return previewSpecialGoalV63({...input,intensity:tenth/10});}catch(e){if(!(e instanceof Error)||e.message!=='V19_REVIEW')throw e;}
  }
  throw err;
 }
}
export function isPremiumPolicyForGoalV63(goal:unknown,policy:unknown){
 return isSpecialGoalV19(goal)&&(policy===premiumGoalPolicyV19||goal==='cut'&&policy===premiumCutPolicyV63);
}
