import {generateReferenceWeekV4,type ReferenceGoalV4} from './stagingMultiGoalVarietyV4';
import {decodeMultiGoalContextV4} from './stagingMultiGoalPilotV4';
self.onmessage=async(e:MessageEvent)=>{try{
 const goal=e.data.goal as ReferenceGoalV4,noAvocado=e.data.noAvocado===true;
 const {catalog,unavailable}=await decodeMultiGoalContextV4(e.data,goal,noAvocado);
 // Exact original four-goal witness used 98 references, excluding walnut.
 const eligibleCatalog=noAvocado?catalog:catalog.filter(r=>!unavailable.includes(r.id));
 const request={goal,unavailable:noAvocado?unavailable:[],maxSamples:noAvocado?4_000_000:1_500_000};
 const r=generateReferenceWeekV4(eligibleCatalog,request);
 if(r.status!=='WITNESS')throw Error('V4_SEARCH');
 self.postMessage({kind:'ready',week:r.week});
}catch{self.postMessage({kind:'failed'});}};
