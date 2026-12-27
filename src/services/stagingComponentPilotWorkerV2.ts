import {generateComponentPilotWeekV2} from './stagingComponentPilotV2';
self.onmessage=(event:MessageEvent)=>{try{self.postMessage({kind:'ready',week:generateComponentPilotWeekV2(event.data)});}catch{self.postMessage({kind:'failed'});}};
