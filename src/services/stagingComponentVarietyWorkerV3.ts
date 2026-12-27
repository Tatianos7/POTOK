import {generateVarietyReferenceWeek} from './stagingComponentVarietyV3';
import {decodeVarietyContext} from './stagingComponentVarietyPilotV3';
self.onmessage=(event:MessageEvent)=>{try{
 const {catalog}=decodeVarietyContext(event.data);
 const result=generateVarietyReferenceWeek(catalog);
 if(result.repeatedMainFallback)throw Error('REFERENCE_FALLBACK_REVIEW_REQUIRED');
 self.postMessage({kind:'ready',week:result.week});
}catch{self.postMessage({kind:'failed'});}};
