import type {PrepCandidateV6} from './stagingPersonalShoppingV6';
import type {MultiGoalRecipe} from './stagingMultiGoalPilotV4';
import type {PersonalDraftV5} from './stagingPersonalGoalPilotV5';
export type Note={weightGrams:number|null;cookedAt:number|null;chilledAt:number|null;weekStart:string;offsetMinutes:number;mealTimes:(number|null)[];coldConfirmed:boolean;notReheated:boolean};
export type Group=PrepCandidateV6&{key:string;hours:number|null;revision:number;record:Note|null};
export type PrepView={goalRevision:string;version:number;groups:Group[];checkedAt:number;unassigned:number;anchor:Pick<Note,'weekStart'|'offsetMinutes'>|null};
export const keyFor=(g:PrepCandidateV6)=>g.recipe+'|'+g.occurrences.map(o=>[o.day,o.slot,o.twelfths].join(':')).join(',');
export function hoursFor(id:string):number|null{
 if(['D03','D06','G05'].includes(id))return 12;
 if(['D07','D08','D09','D10','D11','D12','G10','G11','G13','G16','G17'].includes(id))return 18;
 if(['D01','D04','D05','D13','D21','D22','D23','D24','D25','D26','D35','D36','P01','P02','P03','P14','P16','P20','G03','G04','G07','G09'].includes(id))return 24;
 return null;
}
export function expectedGroups(draft:PersonalDraftV5,catalog:readonly MultiGoalRecipe[]){
 const by=new Map(catalog.map(c=>[c.id,c])),groups=new Map<string,PrepCandidateV6[]>();
 for(const day of draft.days)day.meals.forEach((m,slot)=>m.portions.forEach(p=>{
 const recipe=by.get(p.id);if(!recipe)throw Error('V10_RECIPE');if(!recipe.reusable)return;
 const list=groups.get(p.id)??[];let g=list[list.length-1];if(!g||day.day>g.startDay+1){g={recipe:p.id,name:recipe.name,startDay:day.day,portions12:0,occurrences:[]};list.push(g);groups.set(p.id,list);}
 g.portions12+=p.twelfths;g.occurrences.push({day:day.day,slot:slot+1,twelfths:p.twelfths});
 }));
 return [...groups.values()].flat().filter(g=>g.occurrences.length>=2);
}
export function plannedMainGrams(g:PrepCandidateV6,recipe:MultiGoalRecipe):number|null{
 if(!['D06','D07','D08','D09','D10','D11','D12','D13','D21','D22','D23','D24','D25','D26','D35','D36'].includes(recipe.id))return null;
 const [main,...rest]=recipe.ingredients;
 if(!main||main.unit!=='g'||main.state!=='cooked'||rest.some(i=>i.sourceKey!=='02030'||i.unit!=='g'||Number(i.amount)>1))return null;
 return Number(main.amount)*g.portions12/12;
}
export function storageStatus(r:Note|null,hours:number|null,at:number|null,now:number):'unknown'|'outside'|'within'{
 if(!r||hours===null||at===null||r.cookedAt===null||r.chilledAt===null||!r.coldConfirmed||!r.notReheated)return 'unknown';
 if(r.cookedAt>now||r.chilledAt>now||r.chilledAt<r.cookedAt||r.chilledAt-r.cookedAt>3600000||at<r.chilledAt||Math.max(at,now)-r.cookedAt>hours*3600000)return 'outside';
 return 'within';
}
export const civilDate=(ms:number,offset:number)=>new Date(ms+offset*60000).toISOString().slice(0,10);
export const dateFor=(start:string,day:number)=>new Date(Date.parse(start+'T00:00:00Z')+(day-1)*86400000).toISOString().slice(0,10);
export const toLocal=(ms:number|null,offset:number)=>ms===null?'':new Date(ms+offset*60000).toISOString().slice(0,16);
export const fromLocal=(value:string,offset:number)=>value?Date.parse(value+'Z')-offset*60000:null;
function validNote(r:Note,g:Group,checked:number){
 return !!r&&typeof r==='object'&&Object.keys(r).length===8&&(r.weightGrams===null||Number.isInteger(r.weightGrams)&&r.weightGrams>=1&&r.weightGrams<=100000)&&typeof r.weekStart==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.weekStart)&&Number.isInteger(r.offsetMinutes)&&Math.abs(r.offsetMinutes)<=840&&typeof r.coldConfirmed==='boolean'&&typeof r.notReheated==='boolean'&&[r.cookedAt,r.chilledAt].every(t=>t===null||Number.isSafeInteger(t)&&t>=1e12&&t<=checked)&& (r.chilledAt===null||r.cookedAt!==null&&r.chilledAt>=r.cookedAt)&&Array.isArray(r.mealTimes)&&r.mealTimes.length===g.occurrences.length&&r.mealTimes.every((t,i)=>t===null||Number.isSafeInteger(t)&&t>=1e12&&civilDate(t,r.offsetMinutes)===dateFor(r.weekStart,g.occurrences[i].day)&&(r.cookedAt===null||t>=r.cookedAt));
}
export function decodePrep(raw:unknown,draft:PersonalDraftV5,catalog:readonly MultiGoalRecipe[]):PrepView{
 const r=raw as PrepView;if(!r||r.goalRevision!==draft.target.snapshot.goalRevision||r.version!==draft.version||!Number.isSafeInteger(r.checkedAt)||r.checkedAt<1e12||!Number.isInteger(r.unassigned)||r.unassigned<0||!Array.isArray(r.groups))throw Error('V10_SCOPE');
 const expected=new Map(expectedGroups(draft,catalog).map(g=>[keyFor(g),g]));
 if(expected.size!==r.groups.length)throw Error('V10_GROUPS');
 for(const g of r.groups){const e=expected.get(g.key);if(!e||g.recipe!==e.recipe||g.name!==e.name||g.startDay!==e.startDay||g.portions12!==e.portions12||g.hours!==hoursFor(e.recipe)||!Array.isArray(g.occurrences)||g.occurrences.length!==e.occurrences.length||g.occurrences.some((o,i)=>o.day!==e.occurrences[i].day||o.slot!==e.occurrences[i].slot||o.twelfths!==e.occurrences[i].twelfths)||!Number.isInteger(g.revision)||g.revision<0||(g.revision===0)!==(g.record===null)||g.record!==null&&(!validNote(g.record,g,r.checkedAt)||!r.anchor||g.record.weekStart!==r.anchor.weekStart||g.record.offsetMinutes!==r.anchor.offsetMinutes))throw Error('V10_GROUP');
 expected.delete(g.key);}
 if(r.anchor!==null&&(!r.anchor||typeof r.anchor.weekStart!=='string'||!Number.isInteger(r.anchor.offsetMinutes)||Math.abs(r.anchor.offsetMinutes)>840))throw Error('V10_ANCHOR');
 return r;
}
