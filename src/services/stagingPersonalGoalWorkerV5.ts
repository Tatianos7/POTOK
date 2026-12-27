import {generatePersonalReferenceWeekV5} from './stagingMultiGoalVarietyV4';
import {decodePersonalContextV5} from './stagingPersonalGoalPilotV5';
self.onmessage=async(e:MessageEvent)=>{try{
 const context=await decodePersonalContextV5(e.data);
 if(context.status!=='CONFIRMED'||!context.target)throw Error('V5_TARGET');
 const result=generatePersonalReferenceWeekV5(context.catalog,context.target);
 if(result.status!=='WITNESS'){self.postMessage({kind:'no_witness'});return;}
 self.postMessage({kind:'ready',week:result.week});
}catch{self.postMessage({kind:'failed'});}};
