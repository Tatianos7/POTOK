/** The flag is intentionally Stage-only and defaults off. No signed URL or
 * direct Storage fallback is allowed when this client is selected. */
const STAGE='https://ozidryfvhkcbtpnulakq.supabase.co';
const MAX_BYTES=10*1024*1024;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
type Env=Record<string,string|boolean|undefined>;
export function measurementGatewayEnabled(env:Env={}):boolean {
 return env.VITE_SUPABASE_URL===STAGE && env.VITE_POTOK_PRIVATE_MEASUREMENT_GATEWAY==='true'
  && env.MODE==='staging-preview' && env.VITE_POTOK_STAGING_PREVIEW==='true';
}
type Session={user:{id:string};access_token:string};
type Port={session:()=>Promise<Session|null>;ownerAllowed:(owner:string)=>boolean;fetch:typeof fetch;anonKey:string};
export async function readMeasurementPrivateMedia(port:Port,owner:string,assetId:string,variant:'thumbnail'|'original'):Promise<Blob|null>{
 if(!uuid.test(owner)||!uuid.test(assetId)||!port.ownerAllowed(owner)||!port.anonKey)return null;
 try{
  const before=await port.session();
  if(!before||before.user.id!==owner||!before.access_token||!port.ownerAllowed(owner))return null;
  const r=await port.fetch(STAGE+'/functions/v1/measurement-private-media-v1',{
   method:'POST',headers:{Authorization:'Bearer '+before.access_token,apikey:port.anonKey,'Content-Type':'application/json'},
   body:JSON.stringify({assetId,variant}),cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(12000),
  });
  const size=Number(r.headers.get('content-length'));
  if(r.status!==200||r.headers.get('content-type')!=='image/jpeg'||!r.headers.get('cache-control')?.includes('no-store')||
    !Number.isSafeInteger(size)||size<4||size>MAX_BYTES)return null;
  const reader=r.body?.getReader();if(!reader)return null;
  const chunks:Uint8Array<ArrayBuffer>[]=[];let total=0;
  try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.length;if(total>size){await reader.cancel();return null;}chunks.push(new Uint8Array(x.value));}}
  catch{try{await reader.cancel();}catch{}return null;}
  if(total!==size)return null;
  const blob=new Blob(chunks,{type:'image/jpeg'});
  const header=new Uint8Array(await blob.slice(0,3).arrayBuffer());
  if(header[0]!==255||header[1]!==216||header[2]!==255)return null;
  const after=await port.session();
  // Conservative refresh race: discard, let subsequent authorized refresh retry.
  return after?.user.id===owner&&after.access_token===before.access_token&&port.ownerAllowed(owner)?blob:null;
 }catch{return null;}
}
