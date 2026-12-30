import {generateVariedPersonalReferenceWeekV31} from './stagingMultiGoalVarietyV4';
import {blockedRecipeIdsV12} from './stagingPersonalExclusionsV12';
import {decodePersonalContextV5} from './stagingPersonalGoalPilotV5';
self.onmessage=async(e:MessageEvent)=>{try{
 const context=await decodePersonalContextV5(e.data);
 if(context.status!=='CONFIRMED'||!context.target)throw Error('V5_TARGET');
 const unavailable=e.data.exclusionKeys===undefined?[]:blockedRecipeIdsV12(e.data.exclusionKeys,context.catalog);
 const result=generateVariedPersonalReferenceWeekV31(context.catalog,context.target,{unavailable,startDate:e.data.startDate,baseVersion:e.data.baseVersion,previousWeek:e.data.previousWeek,breakfastDrinkId:e.data.breakfastDrinkId,breakfastDrinkIds:e.data.breakfastDrinkIds,includeSoup:e.data.includeSoup,includeSmoothies:e.data.includeSmoothies});
 if(result.status==='INSUFFICIENT_SNACK_VARIETY'){self.postMessage({kind:'insufficient_snack_variety'});return;}
 if(result.status!=='WITNESS'){self.postMessage({kind:'no_witness'});return;}
 self.postMessage({kind:'ready',week:result.week});
}catch{self.postMessage({kind:'failed'});}};
