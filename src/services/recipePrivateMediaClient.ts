import { supabase } from '../lib/supabaseClient';
import { canAccessPrivateDeviceCache } from './privateDeviceCache';
import {PRIVATE_MEDIA_RELEASE_CANDIDATE,getPrivateMediaReleaseMode} from './privateMediaReleaseRuntime';

const STAGING_ORIGIN='https://ozidryfvhkcbtpnulakq.supabase.co';
const MAX_BYTES=5*1024*1024;
const RASTER=new Set(['image/jpeg','image/png','image/webp']);
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
type Session={userId:string;token:string};
type Ports={session:()=>Promise<Session|null>;allowed:(owner:string)=>boolean;
  request:(token:string,recipeId:string)=>Promise<Response>;create:(blob:Blob)=>string;revoke:(url:string)=>void};

/** Never satisfy an online read out of a previously downloaded object URL.
 * Reauthorize every request; reuse URL only after a fresh server success. */
export class RecipePrivateMediaClient {
 private generation=0;
 private revisions=new Map<string,number>();
 private urls=new Map<string,{url:string;etag:string}>();
 constructor(private readonly ports:Ports){}
 clear(){
  this.generation++;
  for(const entry of this.urls.values())this.ports.revoke(entry.url);
  this.urls.clear();
  this.revisions.clear();
 }
 retire(owner:string,recipe:string){
  const key=JSON.stringify([owner,recipe]);this.revisions.set(key,(this.revisions.get(key)??0)+1);
  const e=this.urls.get(key);
  if(e)this.ports.revoke(e.url);
  this.urls.delete(key);
 }
 async read(owner:string,recipe:string):Promise<string|null>{
  if(!UUID.test(owner)||!UUID.test(recipe)||!this.ports.allowed(owner))return null;
  const generation=this.generation,key=JSON.stringify([owner,recipe]);
  const revision=this.revisions.get(key)??0;
  const stillCurrent=()=>this.generation===generation&&(this.revisions.get(key)??0)===revision&&this.ports.allowed(owner);
  try{
   const first=await this.ports.session();
   if(first?.userId!==owner||!first.token||!stillCurrent())return null;
   const response=await this.ports.request(first.token,recipe);
   const mime=response.headers.get('content-type'),etag=response.headers.get('etag')??'';
   const length=Number(response.headers.get('content-length'));
   if(response.status!==200||!mime||!RASTER.has(mime)||!/^"[0-9a-fA-F]{32}(-[0-9]+)?"$/.test(etag)||
      !Number.isSafeInteger(length)||length<4||length>MAX_BYTES||
      !/(?:^|,)\s*no-store\s*(?:,|$)/i.test(response.headers.get('cache-control')??'')) {
     if(stillCurrent())this.retire(owner,recipe);
     return null;
   }
   const reader=response.body?.getReader();
   if(!reader){if(stillCurrent())this.retire(owner,recipe);return null;}
   const chunks:Uint8Array<ArrayBuffer>[]=[];let total=0;
   try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.length;
    if(total>length){await reader.cancel();throw new Error('size_mismatch');}
    chunks.push(Uint8Array.from(x.value));}}
   catch(e){try{await reader.cancel()}catch{ /* already closed */ }throw e;}
   if(total!==length)throw new Error('size_mismatch');
   const last=await this.ports.session();
   if(!stillCurrent()||last?.userId!==owner||last.token!==first.token)return null;
   const prior=this.urls.get(key);if(prior?.etag===etag)return prior.url;
   if(prior)this.ports.revoke(prior.url);
   const url=this.ports.create(new Blob(chunks,{type:mime}));this.urls.set(key,{url,etag});return url;
  }catch{if(stillCurrent())this.retire(owner,recipe);return null;}
 }
}

const env=import.meta.env;
export const RECIPE_PRIVATE_MEDIA_PREVIEW=!PRIVATE_MEDIA_RELEASE_CANDIDATE&&env?.MODE==='staging-preview'&&
 env.VITE_POTOK_STAGING_PREVIEW==='true'&&env.VITE_POTOK_RECIPE_PRIVATE_MEDIA==='true'&&
 env.VITE_SUPABASE_URL===STAGING_ORIGIN;

export const recipePrivateMediaClient=new RecipePrivateMediaClient({
 async session(){
  if(!supabase)return null;
  const {data,error}=await supabase.auth.getSession();
  if(error||!data.session?.access_token)return null;
  if(PRIVATE_MEDIA_RELEASE_CANDIDATE&&await getPrivateMediaReleaseMode(data.session.user.id)!=='protected')return null;
  return {userId:data.session.user.id,token:data.session.access_token};
 },
 allowed:canAccessPrivateDeviceCache,
 async request(token,recipeId){
  if((!RECIPE_PRIVATE_MEDIA_PREVIEW&&!PRIVATE_MEDIA_RELEASE_CANDIDATE)||!env.VITE_SUPABASE_ANON_KEY)throw new Error('recipe_media_disabled');
  return fetch(STAGING_ORIGIN+'/functions/v1/recipe-private-media',{method:'POST',
   headers:{Authorization:'Bearer '+token,apikey:env.VITE_SUPABASE_ANON_KEY,'Content-Type':'application/json'},
   body:JSON.stringify({recipeId}),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000)});
 },
 create:blob=>URL.createObjectURL(blob),revoke:url=>URL.revokeObjectURL(url),
});
