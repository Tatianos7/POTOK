import {useEffect,useState} from 'react';
import {supabase} from '../lib/supabaseClient';
import {getPrivateMediaReleaseMode,PRIVATE_MEDIA_RELEASE_CANDIDATE} from '../services/privateMediaReleaseRuntime';
import {loadUndatedArchive,removeUndatedArchive} from '../services/undatedProgressArchiveRuntime';
import {UndatedProgressArchiveCandidate} from './UndatedProgressArchiveCandidate';

/** Only enabled in the separately reviewed candidate build, never in the
 * current production or existing Stage preview. Reauthorization on auth
 * change/focus unmounts and revokes existing image blobs before rereading. */
export function ProtectedUndatedProgressArchive({owner}:{owner:string}){
 const [epoch,setEpoch]=useState(0);
 const [state,setState]=useState<{owner:string;epoch:number;mode:'legacy'|'protected'|'unavailable'}|null>(null);
 useEffect(()=>{
  if(!PRIVATE_MEDIA_RELEASE_CANDIDATE||!supabase)return;
  const refresh=()=>{setState(null);setEpoch(x=>x+1);};
  const {data}=supabase.auth.onAuthStateChange(refresh);
  const onVisible=()=>{if(document.visibilityState==='visible')refresh();else setState(null);};
  document.addEventListener('visibilitychange',onVisible);
  window.addEventListener('focus',refresh);
  return()=>{data.subscription.unsubscribe();document.removeEventListener('visibilitychange',onVisible);window.removeEventListener('focus',refresh);};
 },[]);
 useEffect(()=>{
  if(!PRIVATE_MEDIA_RELEASE_CANDIDATE)return;
  let active=true;
  void getPrivateMediaReleaseMode(owner).then(mode=>{if(active)setState({owner,epoch,mode});});
  return()=>{active=false;};
 },[owner,epoch]);
 if(!PRIVATE_MEDIA_RELEASE_CANDIDATE||state?.owner!==owner||state.epoch!==epoch||state.mode!=='protected')return null;
 return <UndatedProgressArchiveCandidate key={owner+':'+epoch} owner={owner} load={loadUndatedArchive} remove={removeUndatedArchive}/>;
}
