import {supabase} from '../lib/supabaseClient';
import {decodePersonalGoalTargetV5} from './stagingPersonalGoalTargetV5';
import {isStagingPremiumGoalEnabledV19,isSpecialGoalV19,previewSpecialGoalOfferV63,type PremiumGoalInputV19,type GoalPreviewV19,type GoalScopeV19} from './stagingPremiumGoalV19';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
async function clientFor(owner:string){
 if(!isStagingPremiumGoalEnabledV19()||!supabase)throw Error('V19_DISABLED');
 const s=await supabase.auth.getSession();if(s.error||s.data.session?.user.id!==owner)throw Error('V19_SESSION');
 return {c:supabase,token:s.data.session.access_token};
}
async function recheck(owner:string,token:string){if((await clientFor(owner)).token!==token)throw Error('V19_SESSION_CHANGED');}
export async function readPremiumGoalScopeV19(owner:string):Promise<GoalScopeV19>{
 const {c,token}=await clientFor(owner);const r=await c.rpc('staging_premium_goal_scope_v19');await recheck(owner,token);
 if(r.error)throw Error(r.error.code==='42501'||r.error.message.includes('V5_ACCESS')?'V19_ACCESS':'V19_SCOPE_UNAVAILABLE');const s=r.data;
 if(!s||!(s.revision===null||typeof s.revision==='string'&&uuid.test(s.revision))||!(s.goal===null||isSpecialGoalV19(s.goal))||!(s.trainingKind===null||['none','cardio','strength','mixed'].includes(s.trainingKind))||!(s.bodyFat===null||typeof s.bodyFat==='number'&&Number.isFinite(s.bodyFat)))throw Error('V19_SCOPE');
 return s;
}
export async function previewPremiumGoalV19(owner:string,input:PremiumGoalInputV19){
 const expected=previewSpecialGoalOfferV63(input);const {c,token}=await clientFor(owner);const r=await c.rpc('staging_premium_goal_preview_v63',{p_input:{...input,intensity:expected.intensity}});await recheck(owner,token);
 if(r.error||!r.data||Object.keys(expected).some(k=>r.data[k]!==expected[k as keyof GoalPreviewV19]))throw Error('V19_PREVIEW_MISMATCH');
 return expected;
}
export async function savePremiumGoalV19(owner:string,scope:GoalScopeV19,input:PremiumGoalInputV19,preview:GoalPreviewV19){
 if(input.intensity!==preview.intensity||input.goal!==preview.goal)throw Error('V19_SAVE_MISMATCH');
 const {c,token}=await clientFor(owner);const r=await c.rpc('staging_premium_goal_save_v63',{p_revision:scope.revision,p_input:input,p_preview:preview,p_zone:Intl.DateTimeFormat().resolvedOptions().timeZone});await recheck(owner,token);
 if(r.error||r.data?.status!=='CONFIRMED')throw Error('V19_SAVE');
 const t=await decodePersonalGoalTargetV5(r.data.target);
 if(t.snapshot.goal!==input.goal||t.values.some((v,i)=>v!==[preview.calories,preview.protein,preview.fat,preview.carbs][i]))throw Error('V19_SAVE_MISMATCH');
 return t;
}
export async function savePremiumManualV19(owner:string,scope:GoalScopeV19,values:number[]){
 const {c,token}=await clientFor(owner);const r=await c.rpc('staging_premium_goal_manual_v63',{p_revision:scope.revision,p_values:values});await recheck(owner,token);
 if(r.error||r.data?.status!=='CONFIRMED')throw Error('Для этой цели значения выходят за границы тестового расчёта или цель уже изменилась. Проверьте КБЖУ.');
 const t=await decodePersonalGoalTargetV5(r.data.target);
 if(t.snapshot.goal!==scope.goal||t.values.some((v,i)=>v!==values[i]))throw Error('Сохранение не подтверждено.');
 return t;
}
