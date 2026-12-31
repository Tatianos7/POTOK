import {mealReplacementChoicesV44} from './stagingMultiGoalVarietyV4';
import {decodePersonalCatalogV28,personalCatalogDigestV35,personalCatalogDigestV44,personalCatalogCountV44,personalCatalogDigestV45,personalCatalogCountV45,personalCatalogDigestV46,personalCatalogCountV46,personalCatalogDigestV49,personalCatalogCountV49,personalCatalogDigestV51,personalCatalogCountV51,personalCatalogDigestV59,personalCatalogCountV59,personalCatalogDigestV62,personalCatalogCountV62} from './stagingMultiGoalPilotV4';
import {decodePersonalGoalTargetV5} from './stagingPersonalGoalTargetV5';
import {decodeMenuPreferencesV36} from './stagingMenuPreferencesV36';

// Only the pinned V35/V44 catalogue is admitted to the replacement worker.
// The server separately validates actor, saved revision, exact nutrients and
// source heads before a selected replacement can be persisted.
self.onmessage=async(e:MessageEvent)=>{try{
 const {catalog:raw,target:wire,week,day,unavailable,prefs:rawPrefs}=e.data;
 const catalog=await decodePersonalCatalogV28(raw,Array.isArray(raw)&&raw.length===personalCatalogCountV62?personalCatalogDigestV62:Array.isArray(raw)&&raw.length===personalCatalogCountV59?personalCatalogDigestV59:Array.isArray(raw)&&raw.length===personalCatalogCountV51?personalCatalogDigestV51:Array.isArray(raw)&&raw.length===personalCatalogCountV49?personalCatalogDigestV49:Array.isArray(raw)&&raw.length===personalCatalogCountV46?personalCatalogDigestV46:Array.isArray(raw)&&raw.length===personalCatalogCountV45?personalCatalogDigestV45:Array.isArray(raw)&&raw.length===personalCatalogCountV44?personalCatalogDigestV44:personalCatalogDigestV35);
 const target=await decodePersonalGoalTargetV5({snapshot:wire.snapshot,targetDigest:wire.targetDigest});
 const prefs=decodeMenuPreferencesV36({...rawPrefs,contract:'potok-staging-menu-preferences-v36'});
 const choices=mealReplacementChoicesV44(catalog,target,week,day,unavailable,prefs);
 self.postMessage({kind:'ready',options:choices.map(x=>x.whole),components:choices.map(x=>x.components)});
}catch{self.postMessage({kind:'failed'});}};
