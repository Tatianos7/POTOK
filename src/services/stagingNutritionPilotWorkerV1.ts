import {generateStagingNutritionPilotWeekV1} from './stagingNutritionPilotV1';
self.onmessage=(event:MessageEvent<unknown>)=>{try{self.postMessage({kind:'ready',week:generateStagingNutritionPilotWeekV1(event.data)});}catch{self.postMessage({kind:'failed'});}};
