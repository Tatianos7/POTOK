/** A no-CDN alternative to the failed REST read pilot.
 * Exact Staging endpoint, documented S3 session-token auth (legacy anon key
 * plus VERIFIED caller JWT). No generated admin S3 keys or new credentials.
 * The S3 GET must ALSO be constrained by live-session, owner/path and exact
 * operation storage.s3.object.get policies. No REST fallback. This candidate
 * cannot be considered deployed or verified until the hosted test succeeds.
 */
import {createStagingMeasurementMediaPorts} from './gateway.mjs';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const endpoint='https://ozidryfvhkcbtpnulakq.storage.supabase.co/storage/v1/s3';
const region='eu-west-1',accessKeyId='ozidryfvhkcbtpnulakq';
export function createStagingMeasurementS3Ports({origin,serviceKey,anonKey,userAuth,service,S3Client,GetObjectCommand,rpcName}){
 if(origin!=='https://ozidryfvhkcbtpnulakq.supabase.co'||typeof anonKey!=='string'||anonKey===serviceKey||!anonKey.startsWith('ey')||typeof S3Client!=='function'||typeof GetObjectCommand!=='function')throw Error('invalid_s3_candidate_config');
 const base=createStagingMeasurementMediaPorts({origin,serviceKey,userAuth,service,rpcName});
 const read=async(g,token)=>{
  const owner=g?.path?.split('/')[1];if(!uuid.test(owner??'')||g.bucket!=='measurements-photos'||!uuid.test(g.objectId??'')||!Number.isSafeInteger(g.bytes)||g.bytes<4||g.bytes>10485760||!(/^[0-9a-fA-F]{32}(-[0-9]+)?$/).test(g.etag??'')||
    !new RegExp('^user/'+owner+'/measurements/[0-9]{4}-[0-9]{2}-[0-9]{2}/(?:v2/(?:thumb_)?(?:main|extra)_[1-3]_[0-9a-f-]{36}|(?:thumb_)?(?:main|extra)_[1-3])[.]jpg$').test(g.path??'')||
    typeof token!=='string'||!/^([A-Za-z0-9_-]+\.){2}[A-Za-z0-9_-]+$/.test(token)||token.length>8192)throw Error('invalid_s3_binding');
  const client=new S3Client({endpoint,region,forcePathStyle:true,followRegionRedirects:false,maxAttempts:1,credentials:{accessKeyId,secretAccessKey:anonKey,sessionToken:token}});
  try{
   const r=await client.send(new GetObjectCommand({Bucket:'measurements-photos',Key:g.path,IfMatch:'"'+g.etag+'"'}),{abortSignal:AbortSignal.timeout(8000)});
   if(r.$metadata?.httpStatusCode!==200||r.ETag?.replace(/^"|"$/g,'')!==g.etag||r.ContentLength!==g.bytes||r.ContentType!=='image/jpeg'||!r.Body)throw Error('s3_candidate_binding_failed');
   const reader=r.Body.transformToWebStream().getReader();
   const chunks=[];let total=0;try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.length;if(total>g.bytes){await reader.cancel();throw Error('s3_candidate_size_failed')}chunks.push(x.value);}}catch(e){try{await reader.cancel()}catch{};throw e}
   if(total!==g.bytes)throw Error('s3_candidate_size_failed');return new Blob(chunks,{type:'image/jpeg'});
  }finally{client.destroy();}
 };
 return {verifyClaims:base.verifyClaims,authorize:base.authorize,readTrustedObject:read};
}
