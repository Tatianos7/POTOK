import {optionalMealReplacementsV36} from './stagingMultiGoalVarietyV4';
self.onmessage=(e:MessageEvent)=>{try{
 const {catalog,target,week,day,unavailable,prefs}=e.data;
 const options=[1,3].map(slot=>optionalMealReplacementsV36(catalog,target,week,day,slot,unavailable,prefs));
 self.postMessage({kind:'ready',options});
}catch{self.postMessage({kind:'failed'});}};
