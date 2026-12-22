/** Draft only. A verified user's live session must authorize a specific recipe
 * both before and after the fully bounded, no-CDN S3 read. */
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const maxBytes=5*1024*1024;
const types=new Set(['image/jpeg','image/png','image/webp']);
const headers={'Cache-Control':'private, no-store, max-age=0, must-revalidate','Pragma':'no-cache','Expires':'0','X-Content-Type-Options':'nosniff','Vary':'Authorization, Origin'};
const deny=(status=403)=>new Response(null,{status,headers});
const bound=(c,now)=>c&&c.role==='authenticated'&&uuid.test(c.sub??'')&&uuid.test(c.session_id??'')&&Number.isSafeInteger(c.exp)&&c.exp>now()/1000;
const recipePath=(path,owner,recipe,allowVersionedPaths)=>{
 if(!uuid.test(owner??'')||!uuid.test(recipe??'')||typeof path!=='string')return false;
 const prefix=`user/${owner}/recipes/${recipe}/`;
 if(path===prefix+'cover.jpg')return true;
 return allowVersionedPaths===true&&path.startsWith(prefix+'cover_')&&path.endsWith('.jpg')&&uuid.test(path.slice((prefix+'cover_').length,-4));
};
const binding=(g,owner,recipe,allowVersionedPaths=false)=>g?.bucket==='recipe-photos'&&recipePath(g.path,owner,recipe,allowVersionedPaths)&&
 uuid.test(g.objectId??'')&&typeof g.version==='string'&&g.version.length>0&&typeof g.updatedAt==='string'&&g.updatedAt.length>0&&
 Number.isSafeInteger(g.bytes)&&g.bytes>=4&&g.bytes<=maxBytes&&types.has(g.mime)&&/^[0-9a-fA-F]{32}(-[0-9]+)?$/.test(g.etag??'');
const same=(a,b)=>a&&b&&['bucket','path','objectId','version','updatedAt','bytes','etag','mime'].every(k=>a[k]===b[k]);
async function rasterHeaderValid(blob){
 const p=new Uint8Array(await blob.slice(0,12).arrayBuffer());
 if(blob.type==='image/jpeg')return p[0]===255&&p[1]===216&&p[2]===255;
 if(blob.type==='image/png')return [137,80,78,71,13,10,26,10].every((v,i)=>p[i]===v);
 return blob.type==='image/webp'&&String.fromCharCode(...p.slice(0,4))==='RIFF'&&String.fromCharCode(...p.slice(8,12))==='WEBP';
}
export function createRecipeMediaHandler(port,{now=Date.now,allowVersionedPaths=false}={}){
 return async req=>{
  try{
   if(req.method!=='POST'||new URL(req.url).search||req.headers.has('range'))return deny(400);
   const auth=req.headers.get('authorization')??'';
   if(!/^Bearer [A-Za-z0-9._-]{20,8192}$/.test(auth))return deny(401);
   const c=await port.verifyClaims(auth.slice(7));if(!bound(c,now))return deny(401);
   if(!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')??''))return deny(400);
   const reader=req.body?.getReader();if(!reader)return deny(400);
   const chunks=[];let total=0;try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.length;if(total>256){await reader.cancel();return deny(400)}chunks.push(x.value);}}catch{return deny(400)}
   const bytes=new Uint8Array(total);let at=0;for(const x of chunks){bytes.set(x,at);at+=x.length;}
   let body;try{body=JSON.parse(new TextDecoder().decode(bytes));}catch{return deny(400)}
   if(!body||Object.keys(body).sort().join(',')!=='recipeId'||!uuid.test(body.recipeId??''))return deny(400);
   const args={owner:c.sub,session:c.session_id,exp:c.exp,recipe:body.recipeId};
   const g=await port.authorize(args);if(!binding(g,c.sub,body.recipeId,allowVersionedPaths))return deny();
   const blob=await port.readTrustedObject(g,auth.slice(7));
   if(!(blob instanceof Blob)||blob.type!==g.mime||blob.size!==g.bytes||!await rasterHeaderValid(blob))return deny(502);
   if(!bound(c,now)||!same(g,await port.authorize(args)))return deny();
   return new Response(blob,{status:200,headers:{...headers,'Content-Type':g.mime,'Content-Length':String(blob.size),'ETag':'"'+g.etag+'"'}});
  }catch{return deny(503);}
 };
}
export function createStagingRecipeMediaPorts({origin,serviceKey,anonKey,userAuth,service,S3Client,GetObjectCommand,allowVersionedPaths=false}){
 if(origin!=='https://ozidryfvhkcbtpnulakq.supabase.co'||typeof serviceKey!=='string'||!serviceKey||
 typeof anonKey!=='string'||anonKey===serviceKey||!anonKey.startsWith('ey')||
 typeof S3Client!=='function'||typeof GetObjectCommand!=='function')throw Error('invalid_recipe_media_config');
 return {
  async verifyClaims(token){const {data,error}=await userAuth.getClaims(token);return error?null:data?.claims??null;},
  async authorize(args){const {data,error}=await service.rpc('recipe_private_media_read_grant_v1',{p_owner:args.owner,p_session:args.session,p_exp:args.exp,p_recipe:args.recipe});if(error)throw Error('recipe_media_auth_unavailable');return data??null;},
  async readTrustedObject(g,token){
   const parts=g?.path?.split('/')??[];
   if(!uuid.test(parts[1]??'')||!uuid.test(parts[3]??'')||!binding(g,parts[1],parts[3],allowVersionedPaths)||
      typeof token!=='string'||!/^([A-Za-z0-9_-]+\.){2}[A-Za-z0-9_-]+$/.test(token)||token.length>8192)throw Error('invalid_recipe_media_binding');
   const client=new S3Client({endpoint:'https://ozidryfvhkcbtpnulakq.storage.supabase.co/storage/v1/s3',region:'eu-west-1',forcePathStyle:true,followRegionRedirects:false,maxAttempts:1,credentials:{accessKeyId:'ozidryfvhkcbtpnulakq',secretAccessKey:anonKey,sessionToken:token}});
   try{
    const r=await client.send(new GetObjectCommand({Bucket:'recipe-photos',Key:g.path,IfMatch:'"'+g.etag+'"'}),{abortSignal:AbortSignal.timeout(8000)});
    if(r.$metadata?.httpStatusCode!==200||r.ETag?.replace(/^"|"$/g,'')!==g.etag||r.ContentLength!==g.bytes||r.ContentType!==g.mime||!r.Body)throw Error('recipe_media_binding_failed');
    const reader=r.Body.transformToWebStream().getReader();const chunks=[];let total=0;
    try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.length;if(total>g.bytes){await reader.cancel();throw Error('recipe_media_size_failed')}chunks.push(x.value);}}catch(e){try{await reader.cancel()}catch{};throw e}
    if(total!==g.bytes)throw Error('recipe_media_size_failed');return new Blob(chunks,{type:g.mime});
   }finally{client.destroy();}
  }
 };
}
