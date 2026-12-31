import {canPairBreakfastSaladV35,canPairSnackSaladV35,canPairLunchSoupV35,isLunchSoupV35,isLunchSoupSideV35,canPairLunchSoupSideV35,isOptionalSoupV35,isOptionalSmoothieV35,isSmoothieV35,canPairSnackSmoothieV35,isFreshFruitV44,canPairSnackFruitV44,isVegetableStickV45,canPairSnackVegetableV45} from './stagingMealCompatibilityV35';
import {parseNutritionDate} from '../utils/nutritionWeek';
import {premiumCutPolicyV63,isSpecialGoalV19,isPremiumPolicyForGoalV63} from './stagingPremiumGoalV19';
import {personalMenuCalorieToleranceV5,assertPersonalGoalValuesV5,type PersonalGoalTargetV5,type GoalValuesV5} from './stagingPersonalGoalTargetV5';
/** Isolated reference generator. V4 control scenarios remain fixed. Never publishes
 * a source. The trusted caller must recompile/pin the source catalog. Portions
 * are exact rational weighed references, not claims about finished yield.
 */
export const referenceGoalsV4 = ['loss','maintain','gain','cut'] as const;
export type ReferenceGoalV4 = typeof referenceGoalsV4[number];
const axes=['calories','protein','fat','carbs','fiber'] as const;
type Axis=typeof axes[number];
type Numbers=[number,number,number,number,number];
const targets:Readonly<Record<ReferenceGoalV4,readonly[number,number,number,number]>>=Object.freeze({
 loss:[1700,110,60,180],maintain:[2100,130,70,237.5],gain:[2400,150,75,281.25],cut:[1703,145,65,134],
});
const slotTypes=['breakfast','lunch','dinner','snack'] as const;
const slotPercents=[[25,35],[20,35],[20,35],[10,20]] as const;
const units=12000; // exact 1/12000 unit; 1 portion = 12 twelfths.
const portionChoices={fixed:[12],grain:[12,15,18,21,24],fruit:[12,15,18],cookedProtein:[10,12,14,16]} as const;
// The generator keeps its small original search grid. Only the exact V46
// catalogue admits the finer, bounded replacement grid (1/12 of a source
// serving), so historical plans retain the original serving contract.
const rangeV47=(lo:number,hi:number)=>Array.from({length:hi-lo+1},(_,i)=>lo+i);
const flexibleChoicesV47={fixed:rangeV47(6,18),grain:rangeV47(6,24),fruit:rangeV47(6,18),cookedProtein:rangeV47(8,18)};
export function admittedPortionsV47(r:Pick<RefRecipeV4,'role'|'portionKind'>,catalogSize:number):readonly number[]{
 return r.role==='BEVERAGE'?[12]:[192,205,206,228,236].includes(catalogSize)?flexibleChoicesV47[r.portionKind]:portionChoices[r.portionKind];
}
/** Newly source-reviewed complete V59 dishes scale within existing admitted portions. Legacy complete recipes keep their original generation size. */
export function completeGenerationPortionsV59(r:Pick<RefRecipeV4,'id'|'role'|'portionKind'>,catalogSize:number):readonly number[]{return ([228,236].includes(catalogSize)&&r.id.startsWith('V59_')||catalogSize===236&&r.id.startsWith('V62_'))?admittedPortionsV47(r,catalogSize):[12];}
export type RefRecipeV4={
 id:string;name:string;allowedMealTypes:readonly string[];role:'MAIN_COMPONENT'|'CARB_SIDE'|'VEGETABLE_SIDE'|'SALAD'|'EXTRA'|'BEVERAGE';
 anchor:'COMPLETE'|'PARTIAL'|'NONE';reusable:boolean;repeatFamily:string;dominantFamily:string;specialty:boolean;expensive:boolean;
 proteinSource:boolean;produceSource:boolean;nutrition:Readonly<Record<Axis,string>>;
 proteinGroup:string|null;cutEligible:boolean;savoryBreakfast?:boolean;dishKind?:'SOUP'|'SMOOTHIE';smoothieKind?:'fruit'|'savory';companionRequired?:boolean;allowedGoals?:readonly (ReferenceGoalV4|'recomposition')[];portionKind:keyof typeof portionChoices;porridge:boolean;breakfastCompanion:boolean;snackEligible:boolean;
};
export type PortionV4={id:string;twelfths:number};
export type WeekV4=PortionV4[][][];
type RequestV4={goal:ReferenceGoalV4;unavailable?:readonly string[];seed?:number;maxSamples?:number;preferVariety?:boolean;previousWeek?:WeekV4;reserveExactRounding?:boolean;breakfastDrinkId?:string|null;breakfastDrinkIds?:readonly string[];includeSoup?:boolean;includeSmoothies?:boolean;personalGoal?:ReferenceGoalV4|'recomposition';adaptiveCutV63?:boolean};
const re=/^(0|[1-9][0-9]{0,5})\.[0-9]{3}$/;
const reportFlags={mayActivate:false,createsDiaryFact:false,createsCookEvent:false,claimsPreparedBatch:false} as const;
const empty=():Numbers=>[0,0,0,0,0];
const add=(a:Numbers,b:Numbers):Numbers=>a.map((v,i)=>v+b[i]) as Numbers;
const sign=(p:readonly PortionV4[],map?:ReadonlyMap<string,RefRecipeV4>)=>JSON.stringify(p.filter(x=>map?.get(x.id)?.role!=='BEVERAGE').map(x=>x.id).sort());
const mains=(p:readonly PortionV4[])=>p[0].id;
const fishFormerSnack='59718a40-3152-5196-919c-aabeabae2fa7';
const boolFields=['reusable','specialty','expensive','proteinSource','produceSource','cutEligible','porridge','breakfastCompanion','snackEligible'] as const;
function context(catalog:readonly RefRecipeV4[],request:RequestV4,confirmedValues?:GoalValuesV5){
 if(!referenceGoalsV4.includes(request.goal)||catalog.length===0||catalog.length>500)throw Error('V4_SCOPE');
 const map=new Map<string,RefRecipeV4>();
 for(const r of catalog){
  if(!r.id||map.has(r.id)||!r.name||!r.repeatFamily||!r.dominantFamily||!axes.every(k=>re.test(r.nutrition[k]))||!boolFields.every(k=>typeof r[k]==='boolean')||
      !Object.prototype.hasOwnProperty.call(portionChoices,r.portionKind)||!r.allowedMealTypes.every(x=>slotTypes.includes(x as typeof slotTypes[number])))throw Error('V4_CATALOG');
  const roleOk=r.anchor==='NONE'&&['CARB_SIDE','VEGETABLE_SIDE','SALAD','EXTRA','BEVERAGE'].includes(r.role)||r.role==='MAIN_COMPONENT'&&['COMPLETE','PARTIAL'].includes(r.anchor);
  if(r.allowedGoals!==undefined&&(!Array.isArray(r.allowedGoals)||!r.allowedGoals.length||new Set(r.allowedGoals).size!==r.allowedGoals.length||r.allowedGoals.some(g=>!['loss','maintain','gain','cut','recomposition'].includes(g))))throw Error('V35_GOAL_ROLE');
  if(r.dishKind!==undefined&&!(r.dishKind==='SOUP'&&(isLunchSoupV35(r)||isLunchSoupSideV35(r))||isSmoothieV35(r)))throw Error('V35_DISH_ROLE');
  if(r.savoryBreakfast!==undefined&&typeof r.savoryBreakfast!=='boolean')throw Error('V35_BREAKFAST_ROLE');
  if(r.role==='BEVERAGE'&&(r.anchor!=='NONE'||r.portionKind!=='fixed'||r.porridge||r.breakfastCompanion||r.snackEligible||r.allowedMealTypes.length!==1||r.allowedMealTypes[0]!=='breakfast'))throw Error('V35_DRINK_ROLE');
  if(!roleOk||r.reusable!==(r.anchor!=='COMPLETE')||r.porridge&&!(r.role==='MAIN_COMPONENT'&&r.portionKind==='grain')||r.portionKind==='cookedProtein'&&r.anchor!=='PARTIAL'||r.snackEligible&&!r.allowedMealTypes.includes('snack'))throw Error('V4_CATALOG_ROLE');
  map.set(r.id,r);
 }
 const unavailable=new Set(request.unavailable??[]);if([...unavailable].some(id=>!map.has(id)))throw Error('V4_UNAVAILABLE_UNKNOWN');
 if(request.includeSoup!==undefined&&typeof request.includeSoup!=='boolean'||request.includeSmoothies!==undefined&&typeof request.includeSmoothies!=='boolean')throw Error('V35_OPTION');
 const eligible=(r:RefRecipeV4)=>(request.includeSoup!==false||!isOptionalSoupV35(r))&&(request.includeSmoothies!==false||!isOptionalSmoothieV35(r))&&!r.specialty&&!r.expensive&&!unavailable.has(r.id)&&(request.goal!=='cut'||r.cutEligible)&&(!r.allowedGoals||r.allowedGoals.includes(request.personalGoal??request.goal));
 const target=confirmedValues??targets[request.goal];const low=[target[0]-personalMenuCalorieToleranceV5,target[1]*.9,target[2]*.9,target[3]*.85].map(x=>Math.ceil(x*units-1e-6));
 if(request.adaptiveCutV63)low[3]=Math.max(low[3],130*units);
 const high=[target[0]+personalMenuCalorieToleranceV5,target[1]*1.1,target[2]*1.1,target[3]*1.15].map(x=>Math.floor(x*units+1e-6));
 const ids=request.breakfastDrinkIds??(request.breakfastDrinkId?[request.breakfastDrinkId]:[]);
 if(ids.length>19||new Set(ids).size!==ids.length||ids.some(id=>!map.has(id)||map.get(id)!.role!=='BEVERAGE'||!eligible(map.get(id)!)))throw Error('V35_DRINK_UNAVAILABLE');
 const drinks=ids.map(id=>map.get(id)!);
 return {map,eligible,target,low,high,drinks,adaptiveCutV63:request.adaptiveCutV63===true,includeSoup:request.includeSoup,includeSmoothies:request.includeSmoothies,expandedCatalog:catalog.length>116,catalogSize:catalog.length};
}
type Context=ReturnType<typeof context>;
function resolve(c:Context,p:PortionV4){
 const r=c.map.get(p.id);
 if(!r||!c.eligible(r)||!admittedPortionsV47(r,c.catalogSize).includes(p.twelfths))throw Error('V4_UNADMITTED_PORTION');
 return r;
}
function nutrient(r:RefRecipeV4,p:PortionV4):Numbers{return axes.map(k=>Math.round(Number(r.nutrition[k])*1000)*p.twelfths) as Numbers;}
function slotRange(n:number,c:Context,slot:number){const [lo,hi]=slotPercents[slot];return n*100>=c.target[0]*units*lo&&n*100<=c.target[0]*units*hi;}
function slot(c:Context,plate:readonly PortionV4[],j:number){
 if(!Array.isArray(plate)||plate.length<1||plate.length>3||new Set(plate.map(p=>p.id)).size!==plate.length)throw Error('V4_PLATE');
 const all=plate.map(p=>resolve(c,p));const drinks=all.filter(r=>r.role==='BEVERAGE');
 if(drinks.length&&(j!==0||drinks.length!==1||all[all.length-1]!==drinks[0]||plate[plate.length-1].twelfths!==12))throw Error('V35_DRINK_SLOT');
 if(all.some(r=>r.dishKind==='SMOOTHIE')&&j!==3)throw Error('V35_SMOOTHIE_SLOT');
 if((c.includeSoup!==undefined||c.expandedCatalog)&&j!==1&&all.some(isOptionalSoupV35))throw Error('V35_SOUP_SLOT');
 const rs=drinks.length?all.slice(0,-1):all;const first=rs[0];if(!first)throw Error('V35_DRINK_ALONE');const mainSlot=j===1||j===2;
 if(j===3){
  if(!first.snackEligible||first.id===fishFormerSnack||!first.allowedMealTypes.includes('snack')||!(rs.length===1&&first.companionRequired!==true||rs.length===2&&(canPairSnackSaladV35(first,rs[1])||canPairSnackSmoothieV35(first,rs[1])||canPairSnackFruitV44(first,rs[1])||canPairSnackVegetableV45(first,rs[1]))))throw Error('V4_SNACK');
 }else if(j===0){
  if(!first.allowedMealTypes.includes('breakfast')||first.anchor!=='COMPLETE'||first.role!=='MAIN_COMPONENT')throw Error('V4_BREAKFAST');
  if(first.porridge){
   // V50: preserve the qualified companion and its admitted portion bounds.
   // Legacy catalogues still require the original fixed portion.
   if(rs.length!==2||!rs[1].breakfastCompanion||
      ([205,206,228,236].includes(c.catalogSize)?(plate[1].twelfths<9||plate[1].twelfths>15):plate[1].twelfths!==12))throw Error('V4_BREAKFAST_COMPANION');
  }
  else if(!(rs.length===1&&first.proteinSource&&first.produceSource||rs.length===2&&canPairBreakfastSaladV35(first,rs[1])))throw Error('V4_BREAKFAST');
 }else if(mainSlot){
  if(first.role!=='MAIN_COMPONENT'||!first.proteinSource||!(first.allowedMealTypes.includes(slotTypes[j])||first.id===fishFormerSnack))throw Error('V4_MAIN');
  if(first.dishKind==='SOUP'){
   if(j!==1||!canPairLunchSoupV35(first,rs.slice(1)))throw Error('V35_SOUP_SLOT');
  }else if(first.anchor==='COMPLETE'){
   if(rs.length!==1||!first.produceSource)throw Error('V4_MAIN');
  }else if(first.anchor==='PARTIAL'){
   const sides=rs.slice(1);
   if(sides.some(x=>x.dishKind==='SOUP')&&(j!==1||!canPairLunchSoupSideV35(first,sides)))throw Error('V35_SOUP_SIDE');
   if(!sides.length||sides.some(x=>x.anchor!=='NONE'||!x.allowedMealTypes.includes(slotTypes[j])||!['CARB_SIDE','VEGETABLE_SIDE','SALAD'].includes(x.role))||
      sides.filter(x=>x.role==='CARB_SIDE').length>1||sides.filter(x=>x.role!=='CARB_SIDE').length>1||!rs.some(x=>x.produceSource))throw Error('V4_SIDE');
  }else throw Error('V4_MAIN');
 }
 const n=plate.reduce((acc,p,i)=>add(acc,nutrient(all[i],p)),empty());
 if(!slotRange(n[0],c,j))throw Error('V4_SLOT_ENERGY');
 return n;
}
function adaptiveCutDay(c:Context,sums:readonly number[],margin=0){
 return !c.adaptiveCutV63||9*(sums[2]-margin)>=.20*(sums[0]+margin)&&9*(sums[2]+margin)<=.35*(sums[0]-margin)&&sums[3]>=130*units+margin;
}
function validDay(c:Context,day:readonly (readonly PortionV4[])[]){
 if(day.length!==4)throw Error('V4_DAY');
 const ns=day.map((p,j)=>slot(c,p,j));const sums=ns.reduce(add,empty());
 if(c.map.get(mains(day[1]))!.repeatFamily===c.map.get(mains(day[2]))!.repeatFamily)throw Error('V4_SAME_MAIN');
 if(new Set(day.map(p=>sign(p,c.map))).size!==4)throw Error('V4_IDENTICAL_PLATE');
 const count=new Map<string,number>();for(const p of day.flat()){const n=(count.get(p.id)??0)+1;count.set(p.id,n);if(n>2||n>1&&!c.map.get(p.id)!.reusable)throw Error('V4_SAME_DAY_REPEAT');}
 if(!c.low.every((v,i)=>v<=sums[i]&&sums[i]<=c.high[i])||!adaptiveCutDay(c,sums))throw Error('V4_DAILY_KBJU');
 return sums;
}
/** Distinguish repeated finished plates from ingredients in differing plates.
 * Repeating an independently prepared dish is NOT an assertion of leftovers.
 * Main base <=2, main family <=3; exactly same plate <=2, no duplicate day.
 */
function verifyCore(catalog:readonly RefRecipeV4[],request:RequestV4,week:WeekV4,confirmedValues?:GoalValuesV5){
 return verifyWeekContext(context(catalog,request,confirmedValues),week);
}
function verifyWeekContext(c:Context,week:WeekV4){
 if(!Array.isArray(week)||week.length!==7)throw Error('V4_WEEK');
 const counts=new Map<string,number>();
 const bump=(key:string,cap:number)=>{const n=(counts.get(key)??0)+1;if(n>cap)throw Error('V4_WEEK_REPEAT');counts.set(key,n);};
 const totals=week.map(day=>{
  const n=validDay(c,day);const ss=day.map(p=>sign(p,c.map));
  bump('day:'+JSON.stringify(ss.slice().sort()),1);
  ss.forEach(s=>bump('plate:'+s,2));
  for(let j=1;j<=2;j++){const r=c.map.get(mains(day[j]))!;bump('main:'+r.id,2);bump('family:'+r.repeatFamily,3);}
  return Object.fromEntries(axes.map((k,i)=>[k,n[i]/units])) as Record<Axis,number>;
 });
 return {totals,...reportFlags};
}
export function verifyReferenceWeekV4(catalog:readonly RefRecipeV4[],request:RequestV4,week:WeekV4){return verifyCore(catalog,request,week);}
type Meal={p:PortionV4[];n:Numbers;signature:string;family:string;group:string|null};
function pools(c:Context,onlySlot?:number){
 const rs=[...c.map.values()].filter(c.eligible);
 const variants=(r:RefRecipeV4)=>(c.catalogSize===236&&r.id.startsWith('V62_')?[8,12,16].filter(f=>admittedPortionsV47(r,c.catalogSize).includes(f)):portionChoices[r.portionKind]).map(twelfths=>({id:r.id,twelfths}));
 // V59 complete dishes are newly reviewed single-portion formulations. Unlike
 // old fixed legacy meals, they must be able to scale to the admitted slot
 // range in the initial generator and the replacement worker.
 const completeVariants=(r:RefRecipeV4)=>completeGenerationPortionsV59(r,c.catalogSize).map(twelfths=>({id:r.id,twelfths}));
 const bs:PortionV4[][]=[],ms:PortionV4[][]=[],ss:PortionV4[][]=[];
 const eggs=rs.filter(r=>r.breakfastCompanion).map(r=>({id:r.id,twelfths:12}));
 const carbs=rs.filter(r=>r.role==='CARB_SIDE').flatMap(variants);
 const veg=rs.filter(r=>['VEGETABLE_SIDE','SALAD'].includes(r.role)).flatMap(variants);
 const salads=rs.filter(r=>r.role==='SALAD');
 const smoothies=rs.filter(isSmoothieV35),fruits=rs.filter(isFreshFruitV44),sticks=rs.filter(isVegetableStickV45);
 for(const r of rs){
  if((onlySlot===undefined||onlySlot===3)&&r.snackEligible)for(const p of variants(r)){if(r.companionRequired!==true)ss.push([p]);for(const salad of salads)if(canPairSnackSaladV35(r,salad))for(const v of variants(salad))ss.push([p,v]);for(const smoothie of smoothies)if(canPairSnackSmoothieV35(r,smoothie))for(const v of variants(smoothie))ss.push([p,v]);for(const fruit of fruits)if(canPairSnackFruitV44(r,fruit))for(const v of variants(fruit))ss.push([p,v]);for(const stick of sticks)if(canPairSnackVegetableV45(r,stick))for(const v of variants(stick))ss.push([p,v]);}
  if((onlySlot===undefined||onlySlot===0)&&r.allowedMealTypes.includes('breakfast')&&r.anchor==='COMPLETE'){
   if(r.porridge){for(const p of variants(r))for(const e of eggs)bs.push([p,e]);}
   else {for(const main of completeVariants(r)){bs.push([main]);for(const salad of salads)if(canPairBreakfastSaladV35(r,salad))for(const v of variants(salad))bs.push([main,v]);}}
  }
  if((onlySlot===undefined||onlySlot===1||onlySlot===2)&&r.role==='MAIN_COMPONENT'&&(r.allowedMealTypes.includes('lunch')||r.id===fishFormerSnack)){
   if(r.anchor==='COMPLETE')for(const main of completeVariants(r))ms.push([main]);
   if(r.anchor==='PARTIAL')for(const p of variants(r)){
    for(const v of veg)ms.push([p,v]);
    for(const g of carbs){ms.push([p,g]);for(const v of veg)ms.push([p,g,v]);}
   }
  }
 }
 const convert=(ps:PortionV4[][],j:number)=>ps.flatMap(p=>{try{const n=slot(c,p,j);const first=c.map.get(p[0].id)!;return [{p,n,signature:sign(p,c.map),family:first.repeatFamily,group:first.proteinGroup}];}catch{return [];}});
 const breakfasts=c.drinks.length?bs.flatMap(p=>c.drinks.map(r=>[...p,{id:r.id,twelfths:12}])):bs;
 return [onlySlot===undefined||onlySlot===0?convert(breakfasts,0):[],onlySlot===undefined||onlySlot===1?convert(ms,1):[],onlySlot===undefined||onlySlot===2?convert(ms,2):[],onlySlot===undefined||onlySlot===3?convert(ss,3):[]] as const;
}
type Day={meals:Meal[];key:string;tokens:number[];softTokens:number[];score:number};
function rng(seed:number){let state=seed|0;return ()=>{state=(Math.imul(state,1664525)+1013904223)|0;return (state>>>0)/4294967296;};}
/** Bounded deterministic search. SEARCH_LIMIT/NO_WITNESS never means no
 * feasible human diet; don't quietly widen nutrition or publish fake menus. */
function generateCore(catalog:readonly RefRecipeV4[],request:RequestV4,confirmedValues?:GoalValuesV5){
 const c=context(catalog,request,confirmedValues),ps=pools(c);if(ps.some(x=>!x.length))return {status:'NO_ELIGIBLE_SLOT' as const,...reportFlags};
 const seed=request.seed??851,maxSamples=request.maxSamples??1_500_000;
 if(!Number.isSafeInteger(seed)||!Number.isSafeInteger(maxSamples)||maxSamples<1||maxSamples>4_000_000)throw Error('V4_SEARCH_BOUNDS');
 // The seven-day policy permits at most two occurrences of the same finished
 // plate. A different portion of the same snack is still the same plate.
 // With fewer than four distinct eligible snacks no legal week can exist.
 // This is a proved catalogue-capacity limit, not a random-search failure.
 if(confirmedValues){
  const snackPlates=new Set(ps[3].map(m=>m.signature)).size;
  if(snackPlates*2<7)return {status:'INSUFFICIENT_SNACK_VARIETY' as const,eligibleSnackPlates:snackPlates,maxSnackDays:snackPlates*2,...reportFlags};
 }
 // SQL recomputes reviewed ingredients (maximum ±0.010 per component)
 // and rounds each component to two decimals (±0.005). A day has at most
 // nine components, so reserve 0.150 of each axis during search. The
 // hard verifier and the user's accepted tolerances remain unchanged.
 const margin=request.reserveExactRounding?1800:0;
 const rand=rng(seed),pick=(pool:Meal[])=>pool[Math.floor(rand()*pool.length)];
 const tokenIndex=new Map<string,number>(),caps:number[]=[];
 const token=(k:string,cap:number)=>{let ix=tokenIndex.get(k);if(ix===undefined){ix=caps.length;caps.push(cap);tokenIndex.set(k,ix);}return ix;};
 const days:Day[]=[],seen=new Set<string>();
 const softIndex=new Map<string,number>(),softCaps:number[]=[];
 const softToken=(key:string,cap:number)=>{let ix=softIndex.get(key);if(ix===undefined){ix=softCaps.length;softCaps.push(cap);softIndex.set(key,ix);}return ix;};
 const preferSalads=request.preferVariety&&['loss','cut'].includes(request.goal)&&[...c.map.values()].some(r=>r.role==='SALAD'&&c.eligible(r)&&(r.allowedMealTypes.includes('breakfast')||r.allowedMealTypes.includes('snack')));
 const priorPlates=new Set(request.previousWeek?.flat().map(p=>sign(p,c.map))??[]);
 // These are preferences, never admission rules. A restricted catalog may
 // legitimately need repeated breakfast bases to meet the exact target.
 for(let i=0;i<maxSamples&&days.length<25000;i++){
  const b=pick(ps[0]),l=pick(ps[1]),d=pick(ps[2]),s=pick(ps[3]);
  if(l.family===d.family)continue;
  const ms=[b,l,d,s];let good=true;
  for(let j=0;j<4;j++){const n=b.n[j]+l.n[j]+d.n[j]+s.n[j];if(n<c.low[j]+margin||n>c.high[j]-margin){good=false;break;}}
  if(!good||c.adaptiveCutV63&&!adaptiveCutDay(c,ms.reduce((n,m)=>add(n,m.n),empty()),margin))continue;
  const key=JSON.stringify(ms.map(m=>m.signature).sort());if(seen.has(key))continue;
  try{validDay(c,ms.map(m=>m.p));}catch{continue;}
  seen.add(key);
  const ts=[token('day:'+key,1),...ms.map(m=>token('plate:'+m.signature,2)),...ms.slice(1,3).flatMap(m=>[token('main:'+m.p[0].id,2),token('family:'+m.family,3)])];
  const sameSides=l.p.slice(1).filter(p=>d.p.slice(1).some(q=>q.id===p.id)).length;
  const preference=request.preferVariety? 1.5*sameSides+ms.reduce((n,m)=>n+Number(priorPlates.has(m.signature))*1.5,0):0;
  const saladRows=ms.flatMap(m=>m.p).map(p=>c.map.get(p.id)!).filter(r=>r.role==='SALAD');
  const saladPreference=preferSalads?Math.max(0,2-saladRows.length)*.8:0;
  const optionalPreference=(request.includeSoup===true&&!l.p.some(p=>isOptionalSoupV35(c.map.get(p.id)!)) ? .3 : 0)+(request.includeSmoothies===true&&!s.p.some(p=>isOptionalSmoothieV35(c.map.get(p.id)!)) ? .3 : 0);
  // Prefer slack for later component replacement; never make it an admission rule.
  const adaptiveFlex=c.adaptiveCutV63? Number(s.p.some(p=>p.id==='REFERENCE_SINGLE_WALNUT_30G'))*1.5+ms.reduce((n,m)=>n+m.n[2],0)/(c.target[2]*units)*.3:0;
  const score=adaptiveFlex+optionalPreference+saladPreference+Number(!!l.group&&l.group===d.group)*4 + ms.reduce((n,m)=>n+m.p.reduce((s,p)=>s+Math.abs(p.twelfths-12)/12,0)*.05,0)+preference;
  const softTokens=request.preferVariety?[softToken('breakfast:'+b.p[0].id,2),...(preferSalads?saladRows.map(r=>softToken('salad:'+r.repeatFamily,2)):[]),...(request.includeSoup===true&&l.p.some(p=>isOptionalSoupV35(c.map.get(p.id)!))?[softToken('soup:week',3)]:[]),...(request.includeSmoothies===true&&s.p.some(p=>isOptionalSmoothieV35(c.map.get(p.id)!))?[softToken('smoothie:week',4)]:[])]:[];
  days.push({meals:ms,key,tokens:ts,softTokens,score});
 }
 if(days.length<7)return {status:'NO_WEEK_WITNESS' as const,dayCandidates:days.length,...reportFlags};
 let best:Day[]|null=null,bestScore=Infinity;
 const randomDay=()=>days[Math.floor(rand()*days.length)];
 for(let restart=0;restart<16;restart++){
  const current=Array.from({length:7},randomDay),counts=new Int16Array(caps.length),softCounts=new Int16Array(softCaps.length);
  for(const d of current){for(const t of d.tokens)counts[t]++;for(const t of d.softTokens)softCounts[t]++;}
  const softPenalty=()=>softCaps.reduce((sum,cap,i)=>sum+Math.max(0,softCounts[i]-cap)*3,0);
  for(let it=0;it<160;it++){
   let hard=0;for(let k=0;k<caps.length;k++)hard+=Math.max(0,counts[k]-caps[k]);
   if(hard===0){const score=current.reduce((s,d)=>s+d.score,0)+softPenalty();if(score<bestScore){bestScore=score;best=current.slice();}if(bestScore<2)break;}
   const j=Math.floor(rand()*7);for(const t of current[j].tokens)counts[t]--;for(const t of current[j].softTokens)softCounts[t]--;
   let chosen=current[j],score=Infinity;
   // All tokens for a legal day are unique. No exact week claim from a bounded search.
   for(let z=0;z<Math.min(days.length,700);z++){
    const d=randomDay();let s=d.score;
    for(const t of d.tokens)s+=Math.max(0,counts[t]+1-caps[t])*1000;
    for(const t of d.softTokens)s+=Number(softCounts[t]>=softCaps[t])*3;
    if(rand()<.04)s+=rand()*5000;
    if(s<score){score=s;chosen=d;}
   }
   current[j]=chosen;for(const t of chosen.tokens)counts[t]++;for(const t of chosen.softTokens)softCounts[t]++;
  }
  if(bestScore<2)break;
 }
 if(!best)return {status:'SEARCH_LIMIT' as const,dayCandidates:days.length,...reportFlags};
 // Reorder only for preference: a non-adjacent repeat is fresh preparation.
 const selected=best.slice();let order=selected.slice(),penaltyBest=Infinity;
 function arrange(prefix:Day[],remaining:Day[]){
  if(remaining.length){for(let i=0;i<remaining.length;i++)arrange([...prefix,remaining[i]],remaining.filter((_,j)=>i!==j));return;}
  const last=new Map<string,number>();let penalty=0;
  prefix.forEach((d,i)=>d.meals.slice(1,3).forEach(m=>{const k=m.p[0].id;const prev=last.get(k);if(prev!==undefined&&i-prev>1)penalty++;last.set(k,i);}));
  if(penalty<penaltyBest){penaltyBest=penalty;order=prefix;}
 }
 arrange([],selected);
 const week=order.map(d=>d.meals.map(m=>m.p.map(p=>({...p}))));
 return {status:'WITNESS' as const,week,dayCandidates:days.length,...verifyCore(catalog,request,week,confirmedValues)};
}
export function generateReferenceWeekV4(catalog:readonly RefRecipeV4[],request:RequestV4){return generateCore(catalog,request);}
/** Replaces only the starch side, retaining its exact portion factor. */
function swapCore(catalog:readonly RefRecipeV4[],request:RequestV4,week:WeekV4,day:number,meal:number,newId:string,confirmedValues?:GoalValuesV5){
 verifyCore(catalog,request,week,confirmedValues);const c=context(catalog,request,confirmedValues);
 if(!Number.isInteger(day)||day<0||day>6||![1,2].includes(meal))throw Error('V4_SWAP_SLOT');
 const old=week[day][meal].findIndex(x=>c.map.get(x.id)?.role==='CARB_SIDE');
 if(old<0||c.map.get(newId)?.role!=='CARB_SIDE'||week[day][meal][old].id===newId)throw Error('V4_SWAP_SIDE');
 const next=week.map(d=>d.map(m=>m.map(p=>({...p}))));next[day][meal][old].id=newId;
 return {week:next,...verifyCore(catalog,request,next,confirmedValues)};
}

export function swapReferenceSideV4(catalog:readonly RefRecipeV4[],request:RequestV4,week:WeekV4,day:number,meal:number,newId:string){return swapCore(catalog,request,week,day,meal,newId);}
/** V5 reference pilot receives only the server-bound exact target. The server
 * independently recomputes the target from its locked owner row before save. */
function personalRequest(target:PersonalGoalTargetV5,search:{seed?:number;maxSamples?:number;unavailable?:readonly string[]}={}){
 const s=target.snapshot,values=assertPersonalGoalValuesV5(target.values);
 if(!['loss','maintain','gain','cut','recomposition'].includes(s.goal)||isSpecialGoalV19(s.goal)&&!isPremiumPolicyForGoalV63(s.goal,s.targetPolicyRevision)||values.some((v,i)=>v!==Number([s.calories,s.protein,s.fat,s.carbs][i])))throw Error('V5_GOAL_TARGET');
 return {goal:s.goal==='recomposition'?'maintain' as const:s.goal,personalGoal:s.goal,adaptiveCutV63:s.targetPolicyRevision===premiumCutPolicyV63,seed:search.seed,maxSamples:search.maxSamples,unavailable:[...new Set([...(s.goal==='cut'?[]:['REFERENCE_SINGLE_WALNUT_30G']),...(search.unavailable??[])])]};
}
export function generatePersonalReferenceWeekV5(catalog:readonly RefRecipeV4[],target:PersonalGoalTargetV5,search:{seed?:number;maxSamples?:number;unavailable?:readonly string[]}={}){
 return generateCore(catalog,personalRequest(target,search),target.values);
}
/** Stable per new request; saved weeks are never regenerated on read.
 * Previous-week input is a soft diversity preference, not an exclusion. */
export function generateVariedPersonalReferenceWeekV31(catalog:readonly RefRecipeV4[],target:PersonalGoalTargetV5,search:{startDate:string;baseVersion:number;unavailable?:readonly string[];previousWeek?:WeekV4;maxSamples?:number;breakfastDrinkId?:string|null;breakfastDrinkIds?:readonly string[];includeSoup?:boolean;includeSmoothies?:boolean}){
 try{parseNutritionDate(search.startDate);}catch{throw Error('V31_REQUEST');}
 if(!Number.isSafeInteger(search.baseVersion)||search.baseVersion<0)throw Error('V31_REQUEST');
 let seed=2166136261;
 for(const c of target.targetDigest+':'+search.startDate+':'+search.baseVersion)seed=Math.imul(seed^c.charCodeAt(0),16777619)>>>0;
 const request={...personalRequest(target,{...search,seed}),preferVariety:true,reserveExactRounding:true,previousWeek:search.previousWeek,breakfastDrinkId:search.breakfastDrinkId,breakfastDrinkIds:search.breakfastDrinkIds,includeSoup:search.includeSoup,includeSmoothies:search.includeSmoothies};
 const result=generateCore(catalog,request,target.values);
 // An alternative search order cannot weaken a verified feasibility contract.
 if(result.status==='WITNESS'||result.status==='NO_ELIGIBLE_SLOT'||result.status==='INSUFFICIENT_SNACK_VARIETY')return result;
 return generateCore(catalog,{...request,seed:851},target.values);
}
export function verifyPersonalReferenceWeekV5(catalog:readonly RefRecipeV4[],target:PersonalGoalTargetV5,week:WeekV4,unavailable:readonly string[]=[]){
 return verifyCore(catalog,personalRequest(target,{unavailable}),week,target.values);
}
export function swapPersonalReferenceSideV5(catalog:readonly RefRecipeV4[],target:PersonalGoalTargetV5,week:WeekV4,day:number,meal:number,newId:string,unavailable:readonly string[]=[]){
 return swapCore(catalog,personalRequest(target,{unavailable}),week,day,meal,newId,target.values);
}

/** One-slot replacements: use the same admissible pools as generation.
 * Saved plates in other slots remain byte-for-byte unchanged. Persistent
 * taste preferences apply to the new plate, not retroactively to old meals. */
export function optionalMealReplacementsV36(catalog:readonly RefRecipeV4[],target:PersonalGoalTargetV5,week:WeekV4,day:number,meal:number,unavailable:readonly string[],prefs:{excludeSoup:boolean;excludeSmoothie:boolean}){
 if(!Number.isInteger(day)||day<0||day>6||![1,3].includes(meal))return [];
 const request=personalRequest(target,{unavailable});
 verifyCore(catalog,request,week,target.values);
 const c=context(catalog,request,target.values);
 const classify=(plate:readonly PortionV4[])=>plate.some(p=>(meal===1?isOptionalSoupV35:isOptionalSmoothieV35)(c.map.get(p.id)!));
 const current=week[day][meal],oldOptional=classify(current),wanted=!oldOptional;
 if(wanted&&(meal===1?prefs.excludeSoup:prefs.excludeSmoothie))return [];
 const oldN=slot(c,current,meal),rest=week[day].reduce((n,p,i)=>i===meal?n:add(n,slot(c,p,i)),empty());
 const candidates:Meal[]=pools(c,meal)[meal].filter(m=>classify(m.p)===wanted&&c.low.every((v,i)=>rest[i]+m.n[i]>=v+1800&&rest[i]+m.n[i]<=c.high[i]-1800)&&adaptiveCutDay(c,add(rest,m.n),1800));
 const score=(m:Meal)=>m.n.slice(0,4).reduce((s:number,v:number,i:number)=>s+Math.abs(v-oldN[i])/(c.target[i]*units||1),0);
 candidates.sort((a,b)=>score(a)-score(b)||a.signature.localeCompare(b.signature));
 const seen=new Set<string>(),out:{id:string;name:string;plate:PortionV4[]}[]=[];
 for(const m of candidates){
  if(seen.has(m.signature))continue;
  const next=week.map((d,i)=>i===day?d.map((p,j)=>j===meal?m.p:p):d);
  try{verifyCore(catalog,request,next,target.values);}catch{continue;}
  seen.add(m.signature);out.push({id:JSON.stringify(m.p),name:m.p.map(p=>c.map.get(p.id)!.name).join(' + ')+ ' · '+Math.round(m.n[0]/units)+' ккал',plate:m.p});
  if(out.length>=5)break;
 }
 return out;
}

export type MealSwapOptionV41={id:string;name:string;plate:PortionV4[];group:'Приём пищи'|'Суп / без супа'|'Смузи / без смузи'};
export type MealComponentSwapV44={componentId:string;options:MealSwapOptionV41[]};
export type MealReplacementChoicesV44={whole:MealSwapOptionV41[];components:MealComponentSwapV44[]};
type MealSwapPreferencesV41={excludeSoup:boolean;excludeSmoothie:boolean;breakfastDrinkId:string|null;breakfastDrinkIds?:readonly string[]};

/** All four one-slot alternatives for the current saved week, using the
 * generator's admitted pools and hard day/week verifier. Saved other slots
 * are copied unchanged; changed tastes are prospective for the new plate.
 * No alternatives is a valid result, never permission to relax any bounds. */
function collectMealReplacements(catalog:readonly RefRecipeV4[],target:PersonalGoalTargetV5,week:WeekV4,day:number,unavailable:readonly string[],prefs:MealSwapPreferencesV41,withComponents:boolean):MealReplacementChoicesV44[]{
 if(!Number.isInteger(day)||day<0||day>6||catalog.length>236||typeof prefs.excludeSoup!=='boolean'||typeof prefs.excludeSmoothie!=='boolean'||prefs.breakfastDrinkId!==null&&typeof prefs.breakfastDrinkId!=='string')throw Error('V41_SCOPE');
 const request=personalRequest(target,{unavailable});
 const c=context(catalog,request,target.values);
 verifyWeekContext(c,week);
 const selectedIds=prefs.breakfastDrinkIds??(prefs.breakfastDrinkId?[prefs.breakfastDrinkId]:[]);
 if(selectedIds.length>19||new Set(selectedIds).size!==selectedIds.length||selectedIds.some(id=>!c.map.has(id)||c.map.get(id)!.role!=='BEVERAGE'))throw Error('V41_DRINK');
 const eligibleIds=selectedIds.filter(id=>c.eligible(c.map.get(id)!));
 const currentDrink=week[day][0].find(p=>c.map.get(p.id)?.role==='BEVERAGE')?.id;
 // Preserve the saved drink for normal component/whole-meal choices whenever allowed.
 const allowedDrink=prefs.breakfastDrinkIds!==undefined?(currentDrink?(eligibleIds.includes(currentDrink)?currentDrink:eligibleIds[0]??null):null):eligibleIds[0]??null;
 const replacementContext=context(catalog,{...request,breakfastDrinkId:allowedDrink,includeSoup:!prefs.excludeSoup,includeSmoothies:!prefs.excludeSmoothie},target.values);
 const classify=(plate:readonly PortionV4[],j:number)=>plate.some(p=>(j===1?isOptionalSoupV35:isOptionalSmoothieV35)(c.map.get(p.id)!));
 const meals=pools(replacementContext);
 return meals.map((candidates,j)=>{
  const current=week[day][j],currentSignature=sign(current,c.map),oldN=slot(c,current,j);
  const rest=week[day].reduce((n,p,i)=>i===j?n:add(n,slot(c,p,i)),empty());
  const optionalSlot=j===1||j===3,oldOptional=optionalSlot&&classify(current,j);
  // Reserve the generator's exact source-recalculation margin: never offer a
  // new plate if rounded ingredient totals may push its day out of bounds.
  const margin=[192,205,206,228,236].includes(c.catalogSize)?2160:1800; // 0.18 protects up to 12 rounded exact portions
  const allowed=candidates.filter(m=>m.signature!==currentSignature&&c.low.every((v,i)=>rest[i]+m.n[i]>=v+margin&&rest[i]+m.n[i]<=c.high[i]-margin)&&adaptiveCutDay(c,add(rest,m.n),margin));
  const score=(m:Meal)=>m.n.slice(0,4).reduce((s:number,v:number,i:number)=>s+Math.abs(v-oldN[i])/(c.target[i]*units||1),0);
  allowed.sort((a,b)=>score(a)-score(b)||a.signature.localeCompare(b.signature)||JSON.stringify(a.p).localeCompare(JSON.stringify(b.p)));
  const seen=new Set<string>(),ordinary:MealSwapOptionV41[]=[],category:MealSwapOptionV41[]=[];
  // Prefer visibly different main dishes/snacks before using variants of the
  // same main. Keep separately-bounded category transitions so existing
  // soup/smoothie replacement affordances are not hidden by normal results.
  const mainsSeen=[new Set<string>(),new Set<string>()];
  const tested=new Set<string>(),verified=new Map<string,boolean>();
  const valid=(m:Meal)=>{if(j===0&&m.p.some(p=>c.map.get(p.id)?.role==='BEVERAGE'&&!eligibleIds.includes(p.id)))return false;const exact=JSON.stringify(m.p);const cached=verified.get(exact);if(cached!==undefined)return cached;const next=week.map((d,i)=>i===day?d.map((p,k)=>k===j?m.p:p):d);try{verifyWeekContext(c,next);verified.set(exact,true);return true;}catch{verified.set(exact,false);return false;}};
  const groupOf=(m:Meal):MealSwapOptionV41['group']=>optionalSlot&&classify(m.p,j)!==oldOptional?(j===1?'Суп / без супа':'Смузи / без смузи'):'Приём пищи';
  for(const distinctMain of [true,false]){
   for(const m of allowed){
    if(ordinary.length>=5&&(!optionalSlot||category.length>=5))break;
    const transition=optionalSlot&&classify(m.p,j)!==oldOptional,groupIndex=transition?1:0;
    const out=transition?category:ordinary;
    if(out.length>=5||seen.has(m.signature)||distinctMain&&(m.p[0].id===current[0].id||mainsSeen[groupIndex].has(m.p[0].id)))continue;
    // Exhaust the finite pinned generation pool when options run out;
    // an empty result is not a sampling-limit artifact. Exact plate variants
    // may share a recipe signature, so remember rejected portions separately.
    const exact=JSON.stringify(m.p);if(tested.has(exact))continue;tested.add(exact);
    if(!valid(m))continue;
    seen.add(m.signature);mainsSeen[groupIndex].add(m.p[0].id);
    const group=groupOf(m);
    out.push({id:exact,name:m.p.map(p=>c.map.get(p.id)!.name).join(' + ')+' · '+Math.round(m.n[0]/units)+' ккал',plate:m.p.map(p=>({...p})),group});
   }
  }
  const whole=[...ordinary,...category];
  // Targeted fine-grained search: only the selected source recipe changes
  // identity. First preserve every other portion; if necessary, try a single
  // adjacent component's serving size. Beverage and porridge companion rules
  // remain enforced by slot(). No other meal/day is ever a search variable.
  const fineFor=(component:PortionV4,seenNames:Set<string>)=>{
   const at=current.findIndex(p=>p.id===component.id),oldRecipe=c.map.get(component.id)!;
   if(![192,205,206,228,236].includes(c.catalogSize)||oldRecipe.role==='BEVERAGE')return [];
   const best=new Map<string,{option:MealSwapOptionV41;changed:number;delta:number;distance:number;portionDistance:number}>();
   const alternatives=[...replacementContext.map.values()].filter(r=>replacementContext.eligible(r)&&r.role!=='BEVERAGE'&&r.id!==component.id&&!current.some(p=>p.id===r.id)&&r.allowedMealTypes.includes(slotTypes[j])&&
    (j===3||(oldRecipe.role==='MAIN_COMPONENT'?r.role==='MAIN_COMPONENT':oldRecipe.role==='CARB_SIDE'?r.role==='CARB_SIDE':(r.role==='SALAD'||r.role==='VEGETABLE_SIDE'||r.role==='EXTRA'))));
   const rank=(a:{changed:number;delta:number;distance:number;portionDistance:number},b:typeof a)=>a.changed-b.changed||a.delta-b.delta||a.distance-b.distance||a.portionDistance-b.portionDistance;
   const evaluate=(plate:PortionV4[],replacement:RefRecipeV4,changed:number,delta:number)=>{
    const n=plate.reduce((acc,p)=>add(acc,nutrient(c.map.get(p.id)!,p)),empty());
    if(!slotRange(n[0],c,j)||!c.low.every((v,i)=>rest[i]+n[i]>=v+margin&&rest[i]+n[i]<=c.high[i]-margin)||!adaptiveCutDay(c,add(rest,n),margin))return;
    const m:Meal={p:plate,n,signature:sign(plate,c.map),family:c.map.get(plate[0].id)!.repeatFamily,group:c.map.get(plate[0].id)!.proteinGroup};
    const quality={changed,delta,distance:score(m),portionDistance:Math.abs(plate[at].twelfths-12)};
    const prev=best.get(replacement.id);if(prev&&rank(quality,prev)>=0)return;
    try{slot(replacementContext,plate,j);}catch{return;}
    if(!valid(m))return;
    best.set(replacement.id,{...quality,option:{id:JSON.stringify(plate),name:replacement.name+' · '+Math.round(nutrient(replacement,plate[at])[0]/units)+' ккал',plate,group:groupOf(m)}});
   };
   for(const r of alternatives){
    if(seenNames.has(r.id))continue;
    const factors=admittedPortionsV47(r,c.catalogSize);
    for(const f of factors)evaluate(current.map((p,i)=>i===at?{id:r.id,twelfths:f}:{...p}),r,0,0);
    if(best.has(r.id))continue;
    for(let k=0;k<current.length;k++){
     if(k===at)continue;const retained=c.map.get(current[k].id)!;
     if(retained.role==='BEVERAGE')continue;
     for(const g of admittedPortionsV47(retained,c.catalogSize)){
      const delta=Math.abs(g-current[k].twelfths);if(!delta||delta>3)continue;
      for(const f of factors)evaluate(current.map((p,i)=>i===at?{id:r.id,twelfths:f}:i===k?{...p,twelfths:g}:{...p}),r,1,delta);
     }
    }
   }
   return [...best.values()].sort(rank).map(x=>x.option);
  };
  const beverageChoices=(oldDrinkId:string|null):MealSwapOptionV41[]=>{
   const opts:MealSwapOptionV41[]=[];
   if(j!==0||![192,205,206,228,236].includes(c.catalogSize)||prefs.breakfastDrinkIds===undefined)return opts;
   const consider=(id:string|null)=>{
     const base=id?[...current.filter(p=>p.id!==oldDrinkId).map(p=>({...p})),{id,twelfths:12}]:current.filter(p=>p.id!==oldDrinkId).map(p=>({...p}));
     const candidates=[base];
     // Keep the other dish portions first; if needed, vary at most one by 1–3 twelfths.
     for(let k=0;k<base.length;k++){
      const r=c.map.get(base[k].id)!;if(r.role==='BEVERAGE')continue;
      for(const f of admittedPortionsV47(r,c.catalogSize))if(f!==base[k].twelfths&&Math.abs(f-base[k].twelfths)<=3)candidates.push(base.map((p,i)=>i===k?{...p,twelfths:f}:{...p}));
     }
     const distance=(plate:PortionV4[])=>plate.reduce((n,p,i)=>n+Math.abs(p.twelfths-base[i].twelfths),0);
     candidates.sort((a,b)=>distance(a)-distance(b));
     // When neither keeping portions nor adjusting one works, try a bounded
     // joint adjustment of the same two non-drink components (no new foods).
     // Keep the entire earlier search ahead of this additional fallback.
     if([205,206,228,236].includes(c.catalogSize)){
      const combined:PortionV4[][]=[];
      const adjustable=base.map((p,i)=>c.map.get(p.id)!.role==='BEVERAGE'?-1:i).filter(i=>i>=0);
      for(const i of adjustable)for(const k of adjustable.filter(k=>k>i)){
       const factors=(at:number)=>admittedPortionsV47(c.map.get(base[at].id)!,c.catalogSize)
        .filter(f=>f!==base[at].twelfths&&Math.abs(f-base[at].twelfths)<=3);
       for(const f of factors(i))for(const g of factors(k))combined.push(base.map((p,j)=>j===i?{...p,twelfths:f}:j===k?{...p,twelfths:g}:{...p}));
      }
      combined.sort((a,b)=>distance(a)-distance(b)||JSON.stringify(a).localeCompare(JSON.stringify(b)));
      candidates.push(...combined);
     }
     for(const plate of candidates){
      const n=plate.reduce((acc,p)=>add(acc,nutrient(c.map.get(p.id)!,p)),empty());
      if(!slotRange(n[0],c,j)||!c.low.every((v,i)=>rest[i]+n[i]>=v+margin&&rest[i]+n[i]<=c.high[i]-margin)||!adaptiveCutDay(c,add(rest,n),margin))continue;
      const m:Meal={p:plate,n,signature:sign(plate,c.map),family:c.map.get(plate[0].id)!.repeatFamily,group:c.map.get(plate[0].id)!.proteinGroup};
      if(!valid(m))continue;
      const name=id?c.map.get(id)!.name+' · '+Math.round(nutrient(c.map.get(id)!,{id,twelfths:12})[0]/units)+' ккал':'Без напитка';
      opts.push({id:JSON.stringify(plate),name,plate,group:'Приём пищи'});break;
     }
    };
   for(const id of eligibleIds)if(id!==oldDrinkId)consider(id);
   if(oldDrinkId!==null)consider(null);
   return opts;
  };
  // Component options are independently enumerated, never truncated by the
  // whole-meal cap. Other components retain their exact ids and twelfths,
  // and all other slots remain unchanged by the verified candidate.
  const components:MealComponentSwapV44[]=withComponents?current.map(component=>{
   const keep=current.filter(p=>p.id!==component.id),same=(a:PortionV4,b:PortionV4)=>a.id===b.id&&a.twelfths===b.twelfths;
   const opts:MealSwapOptionV41[]=[],seenNames=new Set<string>();
   if(c.map.get(component.id)?.role==='BEVERAGE')return {componentId:component.id,options:beverageChoices(component.id)};
   for(const m of allowed){
    if(m.p.some(p=>p.id===component.id)||!keep.every(p=>m.p.some(q=>same(p,q)))||m.p.length<keep.length||m.p.length>keep.length+1)continue;
    const replacement=m.p.find(p=>!keep.some(q=>same(p,q)));const key=replacement?.id??'removed';if(seenNames.has(key))continue;
    if(!valid(m))continue;
    const name=replacement?c.map.get(replacement.id)!.name+' · '+Math.round(nutrient(c.map.get(replacement.id)!,replacement)[0]/units)+' ккал':'Убрать '+c.map.get(component.id)!.name;
    opts.push({id:JSON.stringify(m.p),name,plate:m.p.map(p=>({...p})),group:groupOf(m)});seenNames.add(key);
   }
   // Exact choices remain first. Fill the missing distinct recipes with
   // finer portions. Do not remove any existing category-transition choice.
   if([192,205,206,228,236].includes(c.catalogSize)&&(opts.length<5||optionalSlot&&!opts.some(x=>x.group!=='Приём пищи'))){
    opts.push(...fineFor(component,seenNames));
   }
   // Category-changing alternatives are independent of same-category limits.
   const changed=opts.filter(x=>x.group!=='Приём пищи').slice(0,5),sameCategory=opts.filter(x=>x.group==='Приём пищи').slice(0,5);
   return {componentId:component.id,options:[...changed,...sameCategory]};
  }):[];
  if(withComponents&&j===0&&!current.some(p=>c.map.get(p.id)?.role==='BEVERAGE')&&prefs.breakfastDrinkIds!==undefined){const options=beverageChoices(null);if(options.length)components.push({componentId:'V48_ADD_DRINK',options});}
  // A breakfast with no whole-plate candidate can now offer the complete
  // verified replacement plate from component search, rather than a dead end.
  if([192,205,206,228,236].includes(c.catalogSize)&&whole.length<5){
   const seenPlates=new Set(whole.map(x=>sign(x.plate,c.map)));
   for(const component of components)for(const alt of component.options){
    const signature=sign(alt.plate,c.map);if(signature===currentSignature||seenPlates.has(signature))continue;
    whole.push({...alt,name:alt.plate.map(p=>c.map.get(p.id)!.name).join(' + ')+' · '+Math.round(alt.plate.reduce((n,p)=>n+nutrient(c.map.get(p.id)!,p)[0],0)/units)+' ккал'});seenPlates.add(signature);
    if(whole.length>=5)break;
   }
  }
  // Last resort for an empty whole-meal result: vary a complete eligible
  // plate from the existing generation pool, rather than changing another
  // meal. This is bounded to two non-beverage components and only runs when
  // exact and component-based whole-plate alternatives are absent.
  if([192,205,206,228,236].includes(c.catalogSize)&&whole.length===0){
   const bestWhole=new Map<string,{option:MealSwapOptionV41;distance:number;delta:number}>();
   const unique=new Map(candidates.map(m=>[m.signature,m]));
   for(const base of unique.values()){
    if(base.signature===currentSignature)continue;
    const adjustable=base.p.map((p,i)=>c.map.get(p.id)!.role==='BEVERAGE'?-1:i).filter(i=>i>=0);
    const evaluateWhole=(plate:PortionV4[])=>{
     const n=plate.reduce((acc,p)=>add(acc,nutrient(c.map.get(p.id)!,p)),empty());
     if(!slotRange(n[0],c,j)||!c.low.every((v,i)=>rest[i]+n[i]>=v+margin&&rest[i]+n[i]<=c.high[i]-margin)||!adaptiveCutDay(c,add(rest,n),margin))return;
     const m:Meal={...base,p:plate,n};const distance=score(m),delta=plate.reduce((sum,p)=>sum+Math.abs(p.twelfths-12),0);
     const previous=bestWhole.get(base.signature);if(previous&&(previous.distance<distance||previous.distance===distance&&previous.delta<=delta))return;
     try{slot(replacementContext,plate,j);}catch{return;}
     if(!valid(m))return;
     bestWhole.set(base.signature,{distance,delta,option:{id:JSON.stringify(plate),name:plate.map(p=>c.map.get(p.id)!.name).join(' + ')+' · '+Math.round(n[0]/units)+' ккал',plate,group:groupOf(m)}});
    };
    for(const i of adjustable){
     for(const f of admittedPortionsV47(c.map.get(base.p[i].id)!,c.catalogSize)){
      const p=base.p.map((q,k)=>k===i?{...q,twelfths:f}:{...q});evaluateWhole(p);
      for(const k of adjustable.filter(q=>q>i))for(const g of admittedPortionsV47(c.map.get(base.p[k].id)!,c.catalogSize))evaluateWhole(p.map((q,l)=>l===k?{...q,twelfths:g}:{...q}));
     }
    }
   }
   whole.push(...[...bestWhole.values()].sort((a,b)=>a.distance-b.distance||a.delta-b.delta).slice(0,5).map(x=>x.option));
  }
  // Adaptive cut may narrow the feasible snack interval near the carbohydrate
  // floor. The generation pool only contains its coarse initial portion grid.
  // Search the full admitted snack identity/portion grid once before declaring
  // that this particular slot has no safe replacement. All other meals stay put.
  if(c.adaptiveCutV63&&j===3&&whole.length===0){
   const best=new Map<string,{option:MealSwapOptionV41;distance:number}>();
   const eligible=[...replacementContext.map.values()].filter(replacementContext.eligible);
   const evaluate=(plate:PortionV4[])=>{
    const signature=sign(plate,c.map);if(signature===currentSignature)return;
    const n=plate.reduce((acc,p)=>add(acc,nutrient(c.map.get(p.id)!,p)),empty());
    if(!slotRange(n[0],c,j)||!c.low.every((v,i)=>rest[i]+n[i]>=v+margin&&rest[i]+n[i]<=c.high[i]-margin)||!adaptiveCutDay(c,add(rest,n),margin))return;
    const main=c.map.get(plate[0].id)!,m:Meal={p:plate,n,signature,family:main.repeatFamily,group:main.proteinGroup};
    const distance=score(m);if((best.get(signature)?.distance??Infinity)<=distance)return;
    try{slot(replacementContext,plate,j);}catch{return;}
    if(!valid(m))return;
    best.set(signature,{distance,option:{id:JSON.stringify(plate),name:plate.map(p=>c.map.get(p.id)!.name).join(' + ')+' · '+Math.round(n[0]/units)+' ккал',plate,group:groupOf(m)}});
   };
   for(const a of eligible.filter(r=>r.snackEligible&&r.allowedMealTypes.includes('snack'))){
    const paired=eligible.filter(b=>a.id!==b.id&&(canPairSnackSaladV35(a,b)||canPairSnackSmoothieV35(a,b)||canPairSnackFruitV44(a,b)||canPairSnackVegetableV45(a,b)));
    for(const f of admittedPortionsV47(a,c.catalogSize)){
     const first={id:a.id,twelfths:f};if(!a.companionRequired)evaluate([first]);
     for(const b of paired)for(const g of admittedPortionsV47(b,c.catalogSize))evaluate([first,{id:b.id,twelfths:g}]);
    }
   }
   whole.push(...[...best.values()].sort((a,b)=>a.distance-b.distance).slice(0,5).map(x=>x.option));
  }
  return {whole:whole.slice(0,optionalSlot?10:5),components};
 });
}
export function mealReplacementsV41(catalog:readonly RefRecipeV4[],target:PersonalGoalTargetV5,week:WeekV4,day:number,unavailable:readonly string[],prefs:MealSwapPreferencesV41){return collectMealReplacements(catalog,target,week,day,unavailable,prefs,false).map(x=>x.whole);}
export function mealReplacementChoicesV44(catalog:readonly RefRecipeV4[],target:PersonalGoalTargetV5,week:WeekV4,day:number,unavailable:readonly string[],prefs:MealSwapPreferencesV41){return collectMealReplacements(catalog,target,week,day,unavailable,prefs,true);}
