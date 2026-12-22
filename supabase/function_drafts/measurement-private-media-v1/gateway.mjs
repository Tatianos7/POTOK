/** Local candidate only; no provider credentials, runtime route or deployment.
 * Trusted adapters must verify JWT signature/expiry and query real session and
 * object bindings; storage bytes are never fetched using the caller's token.
 * Checks before and after the fully bounded read close the demonstrated stale
 * session path. A request already delivered cannot revoke downloaded bytes.
 */
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const headers={'Cache-Control':'private, no-store, max-age=0, must-revalidate','Pragma':'no-cache','Expires':'0','X-Content-Type-Options':'nosniff','Vary':'Authorization'};
const deny=(status=403)=>new Response(null,{status,headers});
const bound=(c,now)=>c&&c.role==='authenticated'&&uuid.test(c.sub??'')&&uuid.test(c.session_id??'')&&Number.isSafeInteger(c.exp)&&c.exp>now()/1000;
const binding=(g,owner)=>{
 if(!g||g.bucket!=='measurements-photos'||!uuid.test(g.objectId??'')||typeof g.version!=='string'||!g.version||typeof g.updatedAt!=='string'||!Number.isSafeInteger(g.bytes)||g.bytes<4||g.bytes>10485760||!(/^[0-9a-fA-F]{32}(-[0-9]+)?$/).test(g.etag??''))return false;
 return new RegExp('^user/'+owner+'/measurements/[0-9]{4}-[0-9]{2}-[0-9]{2}/(?:v2/(?:thumb_)?(?:main|extra)_[1-3]_[0-9a-f-]{36}|(?:thumb_)?(?:main|extra)_[1-3])[.]jpg$').test(g.path??'');
};
const same=(a,b)=>a&&b&&['bucket','path','objectId','version','updatedAt','bytes','etag'].every(k=>a[k]===b[k]);
export function createMeasurementMediaCandidate(port,{now=Date.now,maxBytes=10*1024*1024}={}){
 if(!Number.isSafeInteger(maxBytes)||maxBytes<4||maxBytes>10*1024*1024)throw Error('invalid_media_limit');
 return async req=>{
  try{
   if(req.method!=='POST'||new URL(req.url).search||req.headers.has('range'))return deny(400);
   const auth=req.headers.get('authorization')??'';
   if(!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(auth))return deny(401);
   const c=await port.verifyClaims(auth.slice(7));if(!bound(c,now))return deny(401);
   if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')??''))return deny(400);
   const reader=req.body?.getReader();if(!reader)return deny(400);
   const chunks=[];let total=0;try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.length;if(total>512){await reader.cancel();return deny(400)}chunks.push(x.value);}}catch{return deny(400)}
   const bytes=new Uint8Array(total);let at=0;for(const x of chunks){bytes.set(x,at);at+=x.length;}
   let body;try{body=JSON.parse(new TextDecoder().decode(bytes));}catch{return deny(400)}
   if(!body||Object.keys(body).sort().join(',')!=='assetId,variant'||!uuid.test(body.assetId??'')||!['original','thumbnail'].includes(body.variant))return deny(400);
   const args={owner:c.sub,session:c.session_id,exp:c.exp,asset:body.assetId,variant:body.variant};
   const g=await port.authorize(args);if(!binding(g,c.sub))return deny();
   const blob=await port.readTrustedObject(g,auth.slice(7));
   if(!(blob instanceof Blob)||blob.type!=='image/jpeg'||blob.size!==g.bytes||blob.size>maxBytes)return deny(502);
   const prefix=new Uint8Array(await blob.slice(0,3).arrayBuffer());if(prefix[0]!==255||prefix[1]!==216||prefix[2]!==255)return deny(502);
   if(!bound(c,now)||!same(g,await port.authorize(args)))return deny();
   return new Response(blob,{status:200,headers:{...headers,'Content-Type':'image/jpeg','Content-Length':String(blob.size)}});
  }catch{return deny(503);}
 };
}

/** Candidate concrete adapter; restricted to Staging until approved integration.
 * userAuth.getClaims verifies token signature/expiry. service.rpc is a trusted
 * server client, never available to browsers. The CDN response must match
 * the independently authorized object hash tag and exact byte count; do not
 * stream unbounded bytes or return a signed URL. */
export function createStagingMeasurementMediaPorts({origin,serviceKey,userAuth,service,fetchImpl=fetch,nonce=()=>crypto.randomUUID(),rpcName='measurement_private_media_read_grant_v1'}){
 if(origin!=='https://ozidryfvhkcbtpnulakq.supabase.co'||typeof serviceKey!=='string'||!serviceKey||!userAuth||!service||!/^measurement_(?:private_media_read_grant_v1|probe_grant_[0-9a-f]{12})$/.test(rpcName))throw Error('invalid_staging_media_config');
 return {
  async verifyClaims(token){
   const {data,error}=await userAuth.getClaims(token);return error?null:data?.claims??null;
  },
  async authorize(args){
   const {data,error}=await service.rpc(rpcName,{p_owner:args.owner,p_session:args.session,p_exp:args.exp,p_asset:args.asset,p_variant:args.variant});
   if(error)throw Error('media_authorization_unavailable');return data??null;
  },
  async readTrustedObject(g){
   const owner=g?.path?.split('/')[1];if(!uuid.test(owner??'')||!binding(g,owner))throw Error('invalid_media_binding');
   const fresh=nonce();if(!uuid.test(fresh??''))throw Error('invalid_cache_nonce');
   const url=new URL('/storage/v1/object/authenticated/measurements-photos/'+g.path,origin);url.searchParams.set('cacheNonce',fresh);
   const r=await fetchImpl(url,{headers:{Authorization:'Bearer '+serviceKey,apikey:serviceKey,'Cache-Control':'no-store'},cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8000)});
   if(!r.ok||r.headers.get('content-type')?.split(';')[0]!=='image/jpeg'||r.headers.get('etag')?.replace(/^"|"$/g,'')!==g.etag)throw Error('media_provider_binding_failed');
   const len=r.headers.get('content-length');if(len!==null&&Number(len)!==g.bytes)throw Error('media_provider_size_failed');
   const reader=r.body?.getReader();if(!reader)throw Error('media_provider_body_missing');
   const chunks=[];let total=0;try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.length;if(total>g.bytes){await reader.cancel();throw Error('media_provider_size_failed')}chunks.push(x.value);}}catch(e){try{await reader.cancel()}catch{};throw e}
   if(total!==g.bytes)throw Error('media_provider_size_failed');
   return new Blob(chunks,{type:'image/jpeg'});
  }
 };
}
