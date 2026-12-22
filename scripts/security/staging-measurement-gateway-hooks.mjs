/** Only a temporary synthetic runner. No public media route. This hooks the
 * actual candidate into one authenticated test, including real asset rows. */
import {createStagingMeasurementS3Ports} from './measurement-private-media-s3-candidate.mjs';
import {createMeasurementMediaCandidate,createStagingMeasurementMediaPorts} from './measurement-private-media-gateway-candidate.mjs';
export function createGatewayProbeHooks(config,{origin,serviceKey,anonKey,clientFactory,fetchImpl=fetch,now=Date.now,S3Client,GetObjectCommand}){
 const {run,a,b,assetA,assetB,expiresAt}=config;
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
 if(origin!=='https://ozidryfvhkcbtpnulakq.supabase.co'||![run,a,b,assetA,assetB].every(x=>uuid.test(x??''))||new Set([run,a,b,assetA,assetB]).size!==5||!serviceKey||!anonKey||serviceKey===anonKey)throw Error('gateway_probe_config_invalid');
 const service=clientFactory(origin,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}}),user=clientFactory(origin,anonKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const exp=()=>{if(now()>=expiresAt)throw Error('gateway_probe_expired')};
 const ids=side=>{if(!['A','B'].includes(side))throw Error('gateway_probe_side_invalid');return side==='A'?{owner:a,id:assetA}:{owner:b,id:assetB}};
 const row=side=>{const {owner,id}=ids(side);return {id,user_id:owner,day:'2026-12-22',slot:'main_1',storage_path:'user/'+owner+'/measurements/2026-12-22/v2/main_1_'+run+'.jpg',thumb_path:null}};
 const same=(x,y)=>x&&Object.keys(y).every(k=>x[k]===y[k]);
 const readRow=async(side)=>{exp();const expected=row(side);const {data,error}=await service.from('measurement_photo_assets').select('id,user_id,day,slot,storage_path,thumb_path').eq('id',expected.id).maybeSingle();if(error)throw Error('gateway_probe_asset_lookup');if(data&&!same(data,expected))throw Error('gateway_probe_asset_identity_conflict');return data??null;};
 const common={origin,serviceKey,userAuth:user.auth,service,fetchImpl,rpcName:'measurement_probe_grant_'+run.replaceAll('-','').slice(0,12)};
 const port=config.s3Diagnostic===true?createStagingMeasurementS3Ports({...common,anonKey,S3Client,GetObjectCommand}):createStagingMeasurementMediaPorts(common);
 const gateway=createMeasurementMediaCandidate(port,{now});
 return {
  async createAsset(side,path){exp();const expected=row(side);if(path!==expected.storage_path||await readRow(side))throw Error('gateway_probe_asset_exists');const {error}=await service.from('measurement_photo_assets').insert(expected);if(error||!same(await readRow(side),expected))throw Error('gateway_probe_asset_create_failed');},
  async read(side,token,expectedBytes){exp();const r=await gateway(new Request(origin+'/synthetic-gateway-test',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({assetId:ids(side).id,variant:'original'})}));
   if(r.status===200){const bytes=new Uint8Array(await r.arrayBuffer());return {status:r.status,present:expectedBytes instanceof Uint8Array&&bytes.length===expectedBytes.length&&bytes.every((x,i)=>x===expectedBytes[i]),denied:false};}
   return {status:r.status,present:false,denied:[401,403].includes(r.status)&&(await r.arrayBuffer()).byteLength===0};},
  async readDirectS3(side,token,expectedBytes){
   exp();if(config.s3Diagnostic!==true||!(expectedBytes instanceof Uint8Array))throw Error('s3_probe_mode_invalid');
   const client=new S3Client({endpoint:'https://ozidryfvhkcbtpnulakq.storage.supabase.co/storage/v1/s3',region:'eu-west-1',forcePathStyle:true,followRegionRedirects:false,maxAttempts:1,credentials:{accessKeyId:'ozidryfvhkcbtpnulakq',secretAccessKey:anonKey,sessionToken:token}});
   try{
    const r=await client.send(new GetObjectCommand({Bucket:'measurements-photos',Key:row(side).storage_path}),{abortSignal:AbortSignal.timeout(8000)});
    if(r.$metadata?.httpStatusCode!==200||r.ContentLength!==expectedBytes.length||r.ContentType!=='image/jpeg'||!r.Body)return {status:r.$metadata?.httpStatusCode??null,present:false,denied:false};
    const reader=r.Body.transformToWebStream().getReader();let i=0;
    try{for(;;){const x=await reader.read();if(x.done)break;if(i+x.value.length>expectedBytes.length||!x.value.every((v,n)=>v===expectedBytes[i+n])){await reader.cancel();return {status:200,present:false,denied:false};}i+=x.value.length;}}catch{try{await reader.cancel()}catch{};return {status:null,present:false,denied:false};}
    return {status:200,present:i===expectedBytes.length,denied:false};
   }catch(e){const status=e?.$metadata?.httpStatusCode??null;return {status,present:false,denied:[401,403,404].includes(status)&&['AccessDenied','NoSuchKey','InvalidToken','ExpiredToken','Unauthorized','Forbidden','NotFound'].includes(e?.name)};}finally{client.destroy();}
  },
  async signDirect(side,token,path){exp();if(path!==row(side).storage_path)throw Error('gateway_probe_path_invalid');
   const r=await fetchImpl(new URL('/storage/v1/object/sign/measurements-photos/'+path,origin),{method:'POST',headers:{Authorization:'Bearer '+token,apikey:anonKey,'Content-Type':'application/json'},body:JSON.stringify({expiresIn:60}),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
   if(r.ok){r.body?.cancel().catch(()=>{});return {status:r.status,denied:false};}let v;try{v=await r.json()}catch{return {status:r.status,denied:false}}
   const code=String(v?.statusCode??v?.status??'');const message=String(v?.error??'')+' '+String(v?.message??'');
   return {status:r.status,denied:([401,403,404].includes(r.status)||['401','403','404'].includes(code))&&/unauthoriz|forbidden|row.level security|permission|jwt|not found|not_found/i.test(message)};},
  async cleanupAssets(){for(const side of ['A','B']){exp();const expected=row(side);if(await readRow(side)){const {error}=await service.from('measurement_photo_assets').delete().eq('id',expected.id).eq('user_id',expected.user_id).eq('storage_path',expected.storage_path);if(error||await readRow(side))return false;}}return true;}
 };
}
