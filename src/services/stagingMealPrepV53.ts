import {personalCatalogDigestV51,personalCatalogCountV51,type MultiGoalRecipe} from './stagingMultiGoalPilotV4';
import type {PersonalDraftV5} from './stagingPersonalGoalPilotV5';
import {rollingCalendarDatesV17,type PersonalCalendarV17} from './stagingPersonalCalendarV17';
import type {FactMealV25,FactStatusV25} from './stagingPersonalFactV25';

// Advice only. The pinned V51 catalogue was reviewed recipe by recipe. Reusable
// is not proof of freezer suitability. Unreviewed recipes, raw salads, smoothies,
// beverages, boiled eggs, potato-based dishes and unknown versions are excluded.
export type PrepKindV53='protein'|'soup'|'grain'|'vegetable'|'breakfast';
export const prepKindsV53:Record<PrepKindV53,string>={protein:'Мясные и рыбные основы',soup:'Супы',grain:'Гарниры',vegetable:'Овощи для горячих блюд',breakfast:'Завтраки и перекусы'};
const reviewed:Readonly<Record<string,PrepKindV53>>=Object.freeze({
 D13:'protein',D21:'protein',D22:'protein',D23:'protein',D24:'protein',D25:'protein',D26:'protein',D35:'protein',D36:'protein',P01:'protein',P02:'protein',P03:'protein',P14:'protein',P16:'protein',P20:'protein',
 V35_P10:'soup',V35_P15:'soup',
 D01:'grain',D03:'grain',D04:'grain',D05:'grain',G04:'grain',G07:'grain',OLD040:'grain',
 D07:'vegetable',D08:'vegetable',D09:'vegetable',D10:'vegetable',D11:'vegetable',G10:'vegetable',G11:'vegetable',G13:'vegetable',G17:'vegetable',
 Q2:'breakfast',Q4:'breakfast',H6:'breakfast',
});
export type PrepOccurrenceV53={date:string;mealType:FactMealV25;twelfths:number};
export type PrepCandidateV53={recipe:MultiGoalRecipe;kind:PrepKindV53;mode:'freeze'|'dry';occurrences:PrepOccurrenceV53[];totalTwelfths:number};
export type PrepAdviceV53={groups:PrepCandidateV53[];todayIncluded:boolean;startDate:string;endDate:string;today:string;freshByMeal:Record<FactMealV25,string[]>};

/** A read-only view over the already validated account-scoped draft. All dates
 * and factors are copied, never estimated. No stock, preparation, or diary fact. */
export function deriveMealPrepV53(draft:PersonalDraftV5,catalog:readonly MultiGoalRecipe[],calendar:PersonalCalendarV17,today:string,blocked:readonly string[],fact:FactStatusV25|null):PrepAdviceV53|null{
 if(draft.catalogDigest!==personalCatalogDigestV51||catalog.length!==personalCatalogCountV51||calendar.goalRevision!==draft.target.snapshot.goalRevision||calendar.version!==draft.version||JSON.stringify(calendar.dates)!==JSON.stringify(rollingCalendarDatesV17(calendar.startDate))||draft.days.length!==7)return null;
 const todayIncluded=!!fact&&fact.goalRevision===calendar.goalRevision&&fact.version===draft.version&&fact.calendarRevision===calendar.revision&&fact.today===today;
 const recorded=new Set(todayIncluded?fact!.recorded.map(r=>`${r.date}:${r.mealType}`):[]);
 const by=new Map(catalog.map(r=>[r.id,r]));if(by.size!==catalog.length)return null;
 const excluded=new Set(blocked),groups=new Map<string,PrepCandidateV53>();
 const fresh:Record<FactMealV25,Set<string>>={breakfast:new Set(),lunch:new Set(),dinner:new Set(),snack:new Set()};
 for(const day of draft.days){
  const date=calendar.dates[day.day-1];if(!date)return null;
  if(date<today||date===today&&!todayIncluded)continue;
  for(const meal of day.meals){
   if(recorded.has(`${date}:${meal.mealType}`))continue;
   for(const p of meal.portions){
    const recipe=by.get(p.id);if(!recipe||!Number.isSafeInteger(p.twelfths)||p.twelfths<=0)return null;
    if(excluded.has(p.id))continue;
    const eligible=Object.prototype.hasOwnProperty.call(reviewed,p.id)&&recipe.role!=='BEVERAGE'&&recipe.role!=='SALAD';
    // Dry grains in an actual planned porridge can be weighed ahead without
    // making any claim that the cooked dish is suitable for freezing.
    const dry=!eligible&&recipe.porridge===true&&recipe.role!=='BEVERAGE'&&recipe.role!=='SALAD'&&recipe.ingredients.some(i=>i.state==='dry');
    if(!eligible&&!dry){if(recipe.role!=='BEVERAGE')fresh[meal.mealType].add(recipe.name);continue;}
    if(dry)fresh[meal.mealType].add(recipe.name);
    const kind=eligible?reviewed[p.id]:'breakfast';
    const group=groups.get(p.id)??{recipe,kind,mode:eligible?'freeze':'dry',occurrences:[],totalTwelfths:0};
    group.occurrences.push({date,mealType:meal.mealType,twelfths:p.twelfths});group.totalTwelfths+=p.twelfths;groups.set(p.id,group);
   }
  }
 }
 // The whole remaining week, including a single planned breakfast or snack.
 // Each component is counted once even if used for different meal types.
 const sorted=[...groups.values()].sort((a,b)=>b.occurrences.length-a.occurrences.length||a.occurrences[0].date.localeCompare(b.occurrences[0].date)||a.recipe.id.localeCompare(b.recipe.id));
 return {groups:sorted,todayIncluded,startDate:calendar.startDate,endDate:calendar.dates[6],today,freshByMeal:{breakfast:[...fresh.breakfast],lunch:[...fresh.lunch],dinner:[...fresh.dinner],snack:[...fresh.snack]}};
}
