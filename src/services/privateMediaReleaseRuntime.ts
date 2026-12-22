import {supabase} from '../lib/supabaseClient';
import {canAccessPrivateDeviceCache} from './privateDeviceCache';

type Env=Record<string,string|boolean|undefined>;
const STAGE='https://ozidryfvhkcbtpnulakq.supabase.co';
export function privateMediaReleaseCandidateEnabled(e:Env={}):boolean {
 return e.MODE==='staging-preview'&&e.VITE_POTOK_STAGING_PREVIEW==='true'
 &&e.VITE_POTOK_PRIVATE_MEDIA_RELEASE_CANDIDATE==='true'&&e.VITE_SUPABASE_URL===STAGE;
}
export const PRIVATE_MEDIA_RELEASE_CANDIDATE=privateMediaReleaseCandidateEnabled(import.meta.env);
type Session={user:{id:string};access_token:string};
type Port={
 session:()=>Promise<Session|null>;
 mode:(token:string)=>Promise<unknown>;
 ownerAllowed:(owner:string)=>boolean;
};
export type ReleaseMode='legacy'|'protected'|'unavailable';
export async function resolveReleaseMode(port:Port,owner:string):Promise<ReleaseMode>{
 if(!owner||!port.ownerAllowed(owner))return 'unavailable';
 try{
  const first=await port.session();
  if(first?.user.id!==owner||!first.access_token)return 'unavailable';
  const mode=await port.mode(first.access_token);
  const last=await port.session();
  if(last?.user.id!==owner||last.access_token!==first.access_token||!port.ownerAllowed(owner))return 'unavailable';
  return mode==='legacy'||mode==='protected'?mode:'unavailable';
 }catch{return 'unavailable';}
}
export async function getPrivateMediaReleaseSession():Promise<Session|null>{
 if(!supabase)return null;
 const {data,error}=await supabase.auth.getSession();
 return error?null:data.session;
}
type Rpc='private_media_release_mode_v1'|'undated_progress_list_v1'|'undated_progress_read_v1'|'undated_progress_delete_v1';
async function postCandidateRpc(name:Rpc|'recipe_cover_link_v1'|'recipe_cover_reserve_v1',token:string,args:Record<string,unknown>):Promise<unknown>{
 const key=import.meta.env.VITE_SUPABASE_ANON_KEY;
 if(!PRIVATE_MEDIA_RELEASE_CANDIDATE||!key||!token)throw Error('private_media_release_unavailable');
 const response=await fetch(STAGE+'/rest/v1/rpc/'+name,{
  method:'POST',headers:{Authorization:'Bearer '+token,apikey:key,'Content-Type':'application/json'},
  body:JSON.stringify(args),cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(15000)
 });
 if(!response.ok)throw Error('private_media_release_unavailable');
 // Bounded raw response for one compressed image or small manifest.
 const max=14*1024*1024,reader=response.body?.getReader();
 if(!reader)throw Error('private_media_release_unavailable');
 let n=0,s='';const decoder=new TextDecoder();
 try{for(;;){const x=await reader.read();if(x.done)break;n+=x.value.length;if(n>max)throw Error('private_media_release_unavailable');s+=decoder.decode(x.value,{stream:true});}s+=decoder.decode();return JSON.parse(s);}
 finally{try{await reader.cancel();}catch{/* closed */}}
}
export function releaseCandidateRpc(name:Rpc,token:string,id?:string){return postCandidateRpc(name,token,id?{p_id:id}:{});}
export function recipeCoverCandidateRpc(name:'recipe_cover_link_v1'|'recipe_cover_reserve_v1',token:string,args:Record<string,unknown>){return postCandidateRpc(name,token,args);}
export async function getPrivateMediaReleaseMode(owner:string):Promise<ReleaseMode>{
 if(!PRIVATE_MEDIA_RELEASE_CANDIDATE)return 'unavailable';
 return resolveReleaseMode({session:getPrivateMediaReleaseSession,mode:token=>releaseCandidateRpc('private_media_release_mode_v1',token),ownerAllowed:canAccessPrivateDeviceCache},owner);
}
