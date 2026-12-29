import {mealReplacementsV41} from './stagingMultiGoalVarietyV4';
import {decodePersonalCatalogV28,personalCatalogDigestV35} from './stagingMultiGoalPilotV4';
import {decodePersonalGoalTargetV5} from './stagingPersonalGoalTargetV5';
import {decodeMenuPreferencesV36} from './stagingMenuPreferencesV36';

// Only the already pinned V35 catalogue is admitted to the replacement worker.
// The server separately validates actor, saved revision, exact nutrients and
// source heads before a selected replacement can be persisted.
self.onmessage=async(e:MessageEvent)=>{try{
 const {catalog:raw,target:wire,week,day,unavailable,prefs:rawPrefs}=e.data;
 const catalog=await decodePersonalCatalogV28(raw,personalCatalogDigestV35);
 const target=await decodePersonalGoalTargetV5({snapshot:wire.snapshot,targetDigest:wire.targetDigest});
 const prefs=decodeMenuPreferencesV36({...rawPrefs,contract:'potok-staging-menu-preferences-v36'});
 const options=mealReplacementsV41(catalog,target,week,day,unavailable,prefs);
 self.postMessage({kind:'ready',options});
}catch{self.postMessage({kind:'failed'});}};
