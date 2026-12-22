/** Draft only: bounded 4 MiB reads, each independently authorized; no REST fallback. */
export const CHUNK_BYTES=4*1024*1024;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const uuidPath='[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const extensions={'image/jpeg':'jpe?g','image/png':'png','image/webp':'webp','video/mp4':'mp4','video/quicktime':'mov'};
const headers={'Cache-Control':'private, no-store, max-age=0, must-revalidate','Pragma':'no-cache','Expires':'0','X-Content-Type-Options':'nosniff','Vary':'Authorization'};
const deny=(status=403)=>new Response(null,{status,headers});
const bound=(c,now)=>c?.role==='authenticated'&&uuid.test(c.sub??'')&&uuid.test(c.session_id??'')&&Number.isSafeInteger(c.exp)&&c.exp>now()/1000;
const binding=(g,owner,mediaId)=>g?.bucket==='user-exercise-media'&&g.mediaId===mediaId&&uuid.test(g.objectId??'')&&typeof g.version==='string'&&g.version.length>0&&typeof g.updatedAt==='string'&&Number.isSafeInteger(g.bytes)&&g.bytes>=4&&Object.hasOwn(extensions,g.mime)&&g.bytes<=(g.mime.startsWith('video/')?50:10)*1024*1024&&/^[0-9a-fA-F]{32}(-[0-9]+)?$/.test(g.etag??'')&&new RegExp('^'+owner+'/'+uuidPath+'/'+uuidPath+'[.]'+extensions[g.mime]+'$').test(g.path??'');
const same=(a,b)=>a&&b&&['bucket','path','mediaId','objectId','version','updatedAt','bytes','mime','etag'].every(k=>a[k]===b[k]);
const tag=g=>[g.objectId,g.version,g.updatedAt,g.etag,g.bytes,g.mime];
async function revision(g){const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(tag(g))));return Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')}
export function createExerciseMediaCandidate(port,{now=Date.now}={}){
 return async req=>{
  try{
   if(req.method!=='POST'||new URL(req.url).search||req.headers.has('range')||!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')??''))return deny(400);
   const auth=req.headers.get('authorization')??'';if(!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(auth))return deny(401);
   const c=await port.verifyClaims(auth.slice(7));if(!bound(c,now))return deny(401);
   const reader=req.body?.getReader();if(!reader)return deny(400);
   let text='',total=0;const decoder=new TextDecoder('utf-8',{fatal:true});
   for(;;){const x=await reader.read();if(x.done)break;total+=x.value.length;if(total>512){await reader.cancel();return deny(400)}text+=decoder.decode(x.value,{stream:true})}text+=decoder.decode();
   let body;try{body=JSON.parse(text)}catch{return deny(400)}
   if(!body||Object.keys(body).sort().join(',')!=='mediaId,offset,revision'||!uuid.test(body.mediaId??'')||!Number.isSafeInteger(body.offset)||body.offset<0||body.offset%CHUNK_BYTES!==0||!(body.offset===0&&body.revision===null||typeof body.revision==='string'&&/^[a-f0-9]{64}$/.test(body.revision)))return deny(400);
   const args={owner:c.sub,session:c.session_id,exp:c.exp,mediaId:body.mediaId};
   const g=await port.authorize(args);if(!binding(g,c.sub,body.mediaId))return deny();
   const rev=await revision(g);if(body.revision!==null&&body.revision!==rev)return deny(409);
   if(body.offset>=g.bytes)return deny(416);
   const end=Math.min(g.bytes-1,body.offset+CHUNK_BYTES-1);
   const blob=await port.readRange(g,auth.slice(7),body.offset,end);
   if(!(blob instanceof Blob)||blob.type!==g.mime||blob.size!==end-body.offset+1)return deny(502);
   if(!bound(c,now)||!same(g,await port.authorize(args)))return deny();
   return new Response(blob,{status:200,headers:{...headers,'Content-Type':g.mime,'Content-Length':String(blob.size),'X-Potok-Media-Revision':rev,'X-Potok-Media-Size':String(g.bytes),'X-Potok-Media-Offset':String(body.offset)}});
  }catch{return deny(503)}
 };
}
export function createStagingExerciseMediaPorts({origin,serviceKey,anonKey,userAuth,service,S3Client,GetObjectCommand}){
 if(origin!=='https://ozidryfvhkcbtpnulakq.supabase.co'||typeof anonKey!=='string'||anonKey===serviceKey||!anonKey.startsWith('ey')||!serviceKey||typeof S3Client!=='function'||typeof GetObjectCommand!=='function')throw Error('invalid_stage_config');
 return {
  async verifyClaims(token){const {data,error}=await userAuth.getClaims(token);return error?null:data?.claims??null},
  async authorize(args){const {data,error}=await service.rpc('exercise_private_media_read_grant_v1',{p_owner:args.owner,p_session:args.session,p_exp:args.exp,p_media:args.mediaId});if(error)throw Error('authorization_unavailable');return data??null},
  async readRange(g,token,start,end){
   if(!binding(g,g.path?.split('/')[0],g.mediaId)||!/^([A-Za-z0-9_-]+\.){2}[A-Za-z0-9_-]+$/.test(token)||token.length>8192||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end>=g.bytes||end<start||end-start+1>CHUNK_BYTES)throw Error('invalid_range');
   const client=new S3Client({endpoint:'https://ozidryfvhkcbtpnulakq.storage.supabase.co/storage/v1/s3',region:'eu-west-1',forcePathStyle:true,followRegionRedirects:false,maxAttempts:1,credentials:{accessKeyId:'ozidryfvhkcbtpnulakq',secretAccessKey:anonKey,sessionToken:token}});
   try{
    const r=await client.send(new GetObjectCommand({Bucket:g.bucket,Key:g.path,IfMatch:'"'+g.etag+'"',Range:'bytes='+start+'-'+end}),{abortSignal:AbortSignal.timeout(15000)});
    const expected=end-start+1;
    if(r.$metadata?.httpStatusCode!==206||r.ContentRange!=='bytes '+start+'-'+end+'/'+g.bytes||r.ETag?.replace(/^"|"$/g,'')!==g.etag||r.ContentLength!==expected||r.ContentType!==g.mime||!r.Body)throw Error('range_binding_failed');
    const reader=r.Body.transformToWebStream().getReader();let total=0;const chunks=[];try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.length;if(total>expected){await reader.cancel();throw Error('range_size_failed')}chunks.push(x.value)}}catch(e){try{await reader.cancel()}catch{};throw e}
    if(total!==expected)throw Error('range_size_failed');return new Blob(chunks,{type:g.mime});
   }finally{client.destroy()}
  }
 };
}
/** CORS is only a browser boundary; server authorization remains mandatory.
 * Explicit deployment origins are configuration, never reflected by default. */
export function createExerciseMediaCorsHandler(handler,allowedOrigins){
 const allowed=new Set(allowedOrigins);
 if(!allowed.size||[...allowed].some(origin=>{
   try {const u=new URL(origin);return u.origin!==origin||!['https:','http:'].includes(u.protocol)||origin==='null'}
   catch{return true}
 }))throw Error('invalid_cors_origins');
 return async req=>{
   const origin=req.headers.get('origin');
   if(origin&&!allowed.has(origin))return deny(403);
   if(req.method==='OPTIONS'){
    if(!origin||req.headers.get('access-control-request-method')!=='POST')return deny(403);
    const requested=(req.headers.get('access-control-request-headers')??'').toLowerCase().split(',').map(x=>x.trim()).filter(Boolean);
    if(requested.some(x=>!['authorization','apikey','content-type'].includes(x)))return deny(403);
    return new Response(null,{status:204,headers:{...headers,'Vary':'Origin, Authorization','Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type'}});
   }
   const result=await handler(req);
   if(!origin)return result;
   const h=new Headers(result.headers);h.set('Vary','Origin, Authorization');h.set('Access-Control-Allow-Origin',origin);
   h.set('Access-Control-Expose-Headers','Content-Length, Cache-Control, X-Potok-Media-Offset, X-Potok-Media-Size, X-Potok-Media-Revision');
   return new Response(result.body,{status:result.status,headers:h});
 };
}
