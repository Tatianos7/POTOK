/** AUTH ONLY, disabled candidate for an explicitly authorized disposable Staging test.
 * No deploy/serve entry point, no account/Storage deletion, no personal data.
 * The provider may still accept old access JWTs. This is diagnostic evidence,
 * not a full closure or deletion receipt. */
import { classifyRefreshDenial } from './account-erasure-auth-evidence.mjs';
export const STAGING_ORIGIN='https://ozidryfvhkcbtpnulakq.supabase.co';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
class Blocked extends Error {}
const ensure=(x,code)=>{if(!x)throw new Blocked(code);};
const sha=async data=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))),n=>n.toString(16).padStart(2,'0')).join('');
const same=(a,b)=>{if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};
const reply=(status,data)=>new Response(JSON.stringify({...data,fullErasureVerified:false,hostedActivationAllowed:false}),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
export function defineAuthOnlyProbe(c) {
 const {run,a,b,issuedAt,expiresAt,tokenDigest}=c;
 const storage=c.storageDiagnostic===true;
 const gateway=c.gatewayDiagnostic===true;
 const s3=c.s3Diagnostic===true;ensure(!s3||gateway,'s3_requires_gateway');
 ensure(!gateway||storage,'gateway_requires_storage');
 ensure([run,a,b].every(v=>uuid.test(v??''))&&new Set([run,a,b]).size===3&&hex.test(tokenDigest??''),'invalid_fixed_config');
 ensure(Number.isSafeInteger(issuedAt)&&Number.isSafeInteger(expiresAt)&&expiresAt-issuedAt<=30*60_000&&expiresAt>issuedAt,'invalid_expiry');
 const name='potok-erasure-'+(s3?'s3':gateway?'gateway':storage?'storage':'auth')+'-probe-'+run.replaceAll('-','').slice(0,12);
 const email=side=>'potok-auth-probe-'+run.replaceAll('-','')+'-'+side.toLowerCase()+'@example.com';
 return {run,a,b,issuedAt,expiresAt,tokenDigest,name,storage,gateway,s3,emailA:email('A'),emailB:email('B')};
}
function sessionId(token,owner){
 // Only for distinguishing two sessions returned by the trusted provider; not
 // a signature verifier and never used as an authorization input.
 try{
  if(typeof token!=='string'||token.length>8192)return null;
  const bits=token.split('.');if(bits.length!==3)return null;
  const payload=JSON.parse(atob(bits[1].replace(/-/g,'+').replace(/_/g,'/')));
  if(payload.sub!==owner||!uuid.test(payload.session_id??'')||payload.role!=='authenticated')return null;
  return payload.session_id;
 }catch{return null;}
}
async function boundedJSON(res){
 ensure((res.headers.get('content-type')??'').toLowerCase().includes('application/json'),'provider_content_type_unknown');
 const len=res.headers.get('content-length');
 ensure(len===null||/^\d+$/.test(len)&&Number(len)<=65536,'provider_body_too_large');
 const reader=res.body?.getReader();ensure(reader,'provider_body_missing');
 const chunks=[];let total=0;
 try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.length;
  ensure(total<=65536,'provider_body_too_large');chunks.push(x.value);}
 }catch(e){try{await reader.cancel();}catch{};throw e;}
 const bytes=new Uint8Array(total);let p=0;for(const x of chunks){bytes.set(x,p);p+=x.length;}
 try{return JSON.parse(new TextDecoder().decode(bytes));}catch{throw new Blocked('provider_response_unreadable');}
}
export function createAuthOnlyProbeHandler(config,{env,fetchImpl=fetch,now=()=>Date.now(),gatewayHooks}){
 const c=defineAuthOnlyProbe(config), validTime=()=>now()>=c.issuedAt&&now()<c.expiresAt;
 const owner=side=>side==='A'?c.a:c.b, email=side=>side==='A'?c.emailA:c.emailB;
 const userEndpoint=side=>'/auth/v1/admin/users/'+owner(side);
 const exactPaths=new Set(['/auth/v1/admin/users',userEndpoint('A'),userEndpoint('B'),'/auth/v1/token?grant_type=password','/auth/v1/token?grant_type=refresh_token','/auth/v1/logout?scope=global','/auth/v1/user']);
 function verifyUser(data,side){
  const u=data?.user??data, t=Date.parse(u?.created_at??'');
  ensure(u?.id===owner(side)&&u?.email===email(side)&&u?.role==='authenticated'&&u?.is_anonymous!==true&&!!u.email_confirmed_at&&u.app_metadata?.potok_auth_probe===c.run&&u.app_metadata?.potok_probe_side===side&&Number.isFinite(t)&&t>=c.issuedAt-1000&&t<=now()+1000,'unexpected_auth_identity');
  return u;
 }
 return async request=>{
  let step='guard',aCreated=false, aDisabled=false,storageStarted=false,assetsStarted=false;const checks={};
  if(!validTime())return reply(410,{status:'expired'});
  const deny=reason=>reply(403,{status:'denied',reason});
  if(request.headers.get('x-potok-probe-action')!==(c.s3?'auth-s3':c.gateway?'auth-gateway':c.storage?'auth-storage':'auth-only'))return deny('fixed_action_required');
  const token=request.headers.get('x-potok-probe-token');
  if(!hex.test(token??'')||!same(await sha(token),c.tokenDigest))return deny('operator_token_mismatch');
  if(env('SUPABASE_URL')?.replace(/\/$/,'')!==STAGING_ORIGIN)return deny('wrong_environment');
  let u;try{u=new URL(request.url);}catch{return deny('request_url_invalid');}
  const allowedRoute=(u.origin===STAGING_ORIGIN&&u.pathname==='/functions/v1/'+c.name)||(u.origin==='http://ozidryfvhkcbtpnulakq.supabase.co'&&u.pathname==='/'+c.name);
  if(!allowedRoute||u.search||u.hash||u.username||u.password||request.method!=='POST')return deny('fixed_route_required');
  const len=request.headers.get('content-length');
  if(len!==null&&len!=='0')return deny('empty_body_required');
  if(request.body!==null){
   const reader=request.body.getReader();let done=false;
   try{for(let i=0;i<2;i++){const x=await Promise.race([reader.read(),new Promise(resolve=>setTimeout(()=>resolve(null),500))]);if(!x||!x.done&&x.value?.byteLength!==0)break;if(x.done){done=true;break;}}}catch{}
   if(!done){reader.cancel().catch(()=>{});return deny('empty_body_required');}
  }
  if(c.expiresAt-now()<180_000)return reply(410,{status:'insufficient_time'});
  const service=env('SUPABASE_SERVICE_ROLE_KEY'),anon=env('SUPABASE_ANON_KEY');
  if(!service||!anon||service===anon||c.gateway&&!gatewayHooks)return reply(503,{status:'configuration_missing'});
  async function raw(endpoint,{method='GET',body,bearer,admin=false}={}){
   ensure(validTime(),'expired_before_operation');ensure(exactPaths.has(endpoint),'unexpected_provider_path');
   const url=new URL(endpoint,STAGING_ORIGIN);ensure(url.origin===STAGING_ORIGIN,'unexpected_provider_origin');
   const headers={apikey:admin?service:anon,Authorization:'Bearer '+(admin?service:bearer??anon)};
   if(body!==undefined)headers['Content-Type']='application/json';
   return fetchImpl(url,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  }
  // Temporary synthetic Storage diagnostic. Only known IDs, known tiny JPEG,
  // exact keys, and no listing of real user records. Not a general deletion API.
  const paths=side=>['main','extra'].map((slot,i)=>'user/'+owner(side)+'/measurements/2026-12-22/v2/'+slot+'_1_'+c.run+'.jpg');
  const bucket='measurements-photos';
  const picture=Uint8Array.from(atob('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwC9RRRXWeWf/9k='),x=>x.charCodeAt(0));
  const objectEndpoint=path=>'/storage/v1/object/'+bucket+'/'+path;
  const readEndpoint=path=>'/storage/v1/object/authenticated/'+bucket+'/'+path;
  const fixedObjects=[...paths('A'),...paths('B')];
  async function storageRaw(path,action,bearer,admin=false){
   ensure(c.storage&&validTime()&&fixedObjects.includes(path),'storage_probe_scope_invalid');
   const endpoint=action==='read'?readEndpoint(path):action==='write'?objectEndpoint(path):'/storage/v1/object/'+bucket;
   ensure(['read','write','remove'].includes(action)&&(action!=='remove'||admin),'storage_probe_operation_invalid');
   const headers={apikey:admin?service:anon,Authorization:'Bearer '+(admin?service:bearer)};
   if(action==='write'){headers['Content-Type']='image/jpeg';headers['x-upsert']='false';if(c.s3)headers['Cache-Control']='max-age=0';}
   if(action==='remove')headers['Content-Type']='application/json';
   return fetchImpl(new URL(endpoint,STAGING_ORIGIN),{method:action==='read'?'GET':action==='write'?'POST':'DELETE',headers,
    body:action==='write'?picture:action==='remove'?JSON.stringify({prefixes:[path]}):undefined,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
  }
  async function readPicture(path,bearer,admin=false){
   const r=await storageRaw(path,'read',bearer,admin);
   if(!r.ok){let v;try{v=await boundedJSON(r);}catch{return {status:r.status,present:false,denied:false,missing:false};}
    const code=String(v?.statusCode??v?.status??'');
    const message=String(v?.error??'')+' '+String(v?.message??'');
    const missing=(r.status===404||code==='404')&&/not found|not_found|nosuchkey/i.test(message);
    const denied=missing||((r.status===401||r.status===403||code==='401'||code==='403')&&/unauthoriz|forbidden|row.level security|permission|jwt/i.test(message));
    return {status:r.status,present:false,denied,missing};
   }
   const len=r.headers.get('content-length');ensure(len===null||Number(len)<=4096,'storage_probe_unexpected_size');
   const reader=r.body?.getReader();ensure(reader,'storage_probe_body_missing');
   const chunks=[];let total=0;try{for(;;){const x=await reader.read();if(x.done)break;total+=x.value.length;ensure(total<=4096,'storage_probe_unexpected_size');chunks.push(x.value);}}catch(e){try{await reader.cancel();}catch{};throw e;}
   const bytes=new Uint8Array(total);let at=0;for(const x of chunks){bytes.set(x,at);at+=x.length;}
   ensure(bytes.length===picture.length&&bytes.every((x,i)=>x===picture[i]),'storage_probe_unexpected_content');
   return {status:r.status,present:true,denied:false,missing:false};
  }
  async function putPicture(path,bearer){
   const r=await storageRaw(path,'write',bearer);
   if(r.ok){r.body?.cancel().catch(()=>{});return {status:r.status,created:true,denied:false};}
   let v;try{v=await boundedJSON(r);}catch{return {status:r.status,created:false,denied:false};}
   const code=String(v?.statusCode??v?.status??'');
   const message=String(v?.error??'')+' '+String(v?.message??'');
   return {status:r.status,created:false,denied:(r.status===401||r.status===403||code==='401'||code==='403')&&/unauthoriz|forbidden|row.level security|permission|jwt/i.test(message)};
  }
  async function cleanupTestPictures(){
   // Successful creation OR uncertain write response requires exact readback;
   // never remove an object unless its known synthetic bytes are verified.
   const states=[];
   for(const path of fixedObjects){
    const pre=await readPicture(path,undefined,true);
    if(pre.present){const r=await storageRaw(path,'remove',undefined,true);ensure(r.ok,'probe_cleanup_rejected');r.body?.cancel().catch(()=>{});}
    else ensure(pre.missing,'probe_cleanup_inventory_unknown');
    const post=await readPicture(path,undefined,true);ensure(post.missing,'probe_cleanup_not_verified');states.push(true);
   }
   return states.length===4;
  }
  async function create(side){
   const password=await sha(token+'|'+c.run+'|'+side)+'!Aa9';
   const r=await raw('/auth/v1/admin/users',{method:'POST',admin:true,body:{id:owner(side),email:email(side),email_confirm:true,password,app_metadata:{potok_auth_probe:c.run,potok_probe_side:side}}});
   ensure(r.ok,'auth_create_rejected');verifyUser(await boundedJSON(r),side);
  }
  async function lookup(side){const r=await raw(userEndpoint(side),{admin:true});ensure(r.status===200,'auth_lookup_failed');return verifyUser(await boundedJSON(r),side);}
  async function readSession(response,side){
   ensure(response.ok,'session_creation_rejected');
   const x=await boundedJSON(response), sid=sessionId(x?.access_token,owner(side));
   ensure(x?.user?.id===owner(side)&&sid&&typeof x.refresh_token==='string'&&x.refresh_token.length>=8&&x.refresh_token.length<=8192,'session_identity_mismatch');
   return {id:sid,access:x.access_token,refresh:x.refresh_token};
  }
  async function login(side){const password=await sha(token+'|'+c.run+'|'+side)+'!Aa9';return readSession(await raw('/auth/v1/token?grant_type=password',{method:'POST',body:{email:email(side),password}}),side);}
  async function verifyAccess(s,side){const r=await raw('/auth/v1/user',{bearer:s.access});ensure(r.ok,'control_access_denied');const u=await boundedJSON(r);ensure((u?.user??u)?.id===owner(side),'control_access_wrong_identity');}
  async function inspectARefresh(s){
   try{
    const r=await raw('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:s.refresh}});
    if(r.status!==400){r.body?.cancel().catch(()=>{});return {status:r.status,denied:false,reason:'unexpected_status'};}
    let v;try{v=await boundedJSON(r);}catch{return {status:r.status,denied:false,reason:'unreadable_or_untyped_response'};}
    return {status:r.status,...classifyRefreshDenial(r.status,v)};
   }catch{return {status:null,denied:false,reason:'provider_transport_unknown'};}
  }
  async function observeAAccess(s){
   try{const r=await raw('/auth/v1/user',{bearer:s.access});if(r.ok){const u=await boundedJSON(r);return {status:r.status,ownerStillReadable:(u?.user??u)?.id===c.a};}
    r.body?.cancel().catch(()=>{});return {status:r.status,ownerStillReadable:false};}
   catch{return {status:null,ownerStillReadable:null};}
  }
  async function disableA(){
   if(!aCreated)return false;
   try{await lookup('A');const r=await raw(userEndpoint('A'),{method:'PUT',admin:true,body:{ban_duration:'24h'}});
    if(!r.ok)return false;const a=verifyUser(await boundedJSON(r),'A');return Date.parse(a.banned_until)>now()+60_000;
   }catch{return false;}
  }
  try{
   step='fixed_ids_must_be_absent';
   for(const side of ['A','B']){const r=await raw(userEndpoint(side),{admin:true});ensure(r.status===404,'fixed_id_present_or_lookup_uncertain');r.body?.cancel().catch(()=>{});}
   step='create_A';await create('A');aCreated=true;checks.ACreated=true;
   step='create_B';await create('B');checks.BCreated=true;
   step='login_independent_sessions';
   const a1=await login('A'),a2=await login('A'),b=await login('B');
   ensure(new Set([a1.id,a2.id,b.id]).size===3&&new Set([a1.refresh,a2.refresh,b.refresh]).size===3&&new Set([a1.access,a2.access,b.access]).size===3,'sessions_not_independent');
   await verifyAccess(a1,'A');await verifyAccess(a2,'A');await verifyAccess(b,'B');checks.AInitialSessions=2;checks.BInitialSessionVerified=true;
   if(c.storage){
    step='synthetic_storage_baseline';
    for(const path of fixedObjects)ensure((await readPicture(path,undefined,true)).missing,'storage_probe_path_not_empty');
    storageStarted=true;
    for(const [side,session] of [['A',a1],['B',b]]){
      ensure((await putPicture(paths(side)[0],session.access)).created,'storage_baseline_upload_failed');
      if(c.gateway){assetsStarted=true;await gatewayHooks.createAsset(side,paths(side)[0]);ensure((await gatewayHooks.read(side,session.access,picture)).present,'gateway_baseline_read_failed');}
      else ensure((await readPicture(paths(side)[0],session.access)).present,'storage_baseline_read_failed');
    }
    if(c.gateway){
      ensure((await gatewayHooks.read('A',a2.access,picture)).present,'second_A_gateway_baseline_failed');
      checks.initialDirectRead=[await readPicture(paths('A')[0],a1.access),await readPicture(paths('B')[0],b.access)];
      checks.directReadDeniedBeforeLogout=checks.initialDirectRead.every(x=>x.denied&&!x.present);
      checks.directSignDeniedBeforeLogout=(await gatewayHooks.signDirect('A',a1.access,paths('A')[0])).denied;
      checks.crossAccountGatewayDenied=(await gatewayHooks.read('B',a1.access,picture)).denied;
      if(c.s3){checks.initialDirectS3=[await gatewayHooks.readDirectS3('A',a1.access,picture),await gatewayHooks.readDirectS3('B',b.access,picture)];ensure(checks.initialDirectS3.every(x=>x.present),'s3_active_control_failed');}
      ensure(checks.directReadDeniedBeforeLogout&&checks.directSignDeniedBeforeLogout&&checks.crossAccountGatewayDenied,'gateway_direct_or_foreign_access_not_denied');
    }else ensure((await readPicture(paths('A')[0],a2.access)).present,'second_A_storage_baseline_failed');
    checks.storageBaselineVerified=true;
   }
   step='global_signout_A';
   const logout=await raw('/auth/v1/logout?scope=global',{method:'POST',bearer:a1.access});
   checks.logoutStatus=logout.status;ensure(logout.ok,'global_signout_failed');
   step='observe_two_refresh_denials';
   checks.ARefresh=[await inspectARefresh(a1),await inspectARefresh(a2)];
   // This is observation of provider user lookup only, not a proof of
   // PostgREST/Storage denial; old JWT may remain valid.
   checks.AAccess=[await observeAAccess(a1),await observeAAccess(a2)];
   if(c.storage){
    step='observe_old_storage_tokens';
    checks.oldStorageReads=c.gateway?[await gatewayHooks.read('A',a1.access,picture),await gatewayHooks.read('A',a2.access,picture)]:[await readPicture(paths('A')[0],a1.access),await readPicture(paths('A')[0],a2.access)];
    if(c.gateway){checks.oldDirectRead=[await readPicture(paths('A')[0],a1.access),await readPicture(paths('A')[0],a2.access)];checks.oldDirectReadsDenied=checks.oldDirectRead.every(x=>x.denied&&!x.present);}
    if(c.s3){checks.oldDirectS3=[await gatewayHooks.readDirectS3('A',a1.access,picture),await gatewayHooks.readDirectS3('A',a2.access,picture)];checks.BDirectS3=await gatewayHooks.readDirectS3('B',b.access,picture);}
    checks.oldStorageWrite=await putPicture(paths('A')[1],a1.access);
    checks.adminOriginalStillPresent=(await readPicture(paths('A')[0],undefined,true)).present;
    checks.adminStaleWriteAbsent=(await readPicture(paths('A')[1],undefined,true)).missing;
    checks.BStorageRead=c.gateway?(await gatewayHooks.read('B',b.access,picture)).present:(await readPicture(paths('B')[0],b.access)).present;
    checks.BStorageWrite=(await putPicture(paths('B')[1],b.access)).created;
    checks.BStorageNewRead=(await readPicture(paths('B')[1],c.gateway?undefined:b.access,c.gateway)).present;
    checks.storageSessionFenceObserved=checks.oldStorageReads.every(x=>x.denied&&!x.present)&&checks.oldStorageWrite.denied&&checks.adminOriginalStillPresent&&checks.adminStaleWriteAbsent&&checks.BStorageRead&&checks.BStorageWrite&&checks.BStorageNewRead&&(!c.gateway||checks.oldDirectReadsDenied&&checks.directReadDeniedBeforeLogout&&checks.directSignDeniedBeforeLogout&&checks.crossAccountGatewayDenied)&&(!c.s3||checks.oldDirectS3.every(x=>x.denied&&!x.present)&&checks.BDirectS3.present);
    step='cleanup_only_synthetic_pictures';
    if(c.gateway){checks.syntheticAssetsAbsent=await gatewayHooks.cleanupAssets();ensure(checks.syntheticAssetsAbsent,'gateway_asset_cleanup_unverified');}
    checks.syntheticPicturesAbsent=await cleanupTestPictures();
   }
   step='verify_B_after_signout';
   await lookup('B');await verifyAccess(b,'B');
   const rotated=await readSession(await raw('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:b.refresh}}),'B');
   ensure(rotated.id===b.id,'control_session_changed');await verifyAccess(rotated,'B');checks.BRefreshContinues=true;
   step='disable_verified_A';aDisabled=await disableA();checks.ADisabled=aDisabled;
   // A only is disabled even if the diagnostic succeeded. No retry on unknown
   // results from a prior invocation: fixed identities now exist.
   if(!aDisabled||!checks.ARefresh.every(x=>x.denied)||c.storage&&(!checks.storageSessionFenceObserved||!checks.syntheticPicturesAbsent))return reply(409,{status:'auth_diagnostic_inconclusive',step:!aDisabled?'disable_verified_A':'observe_two_refresh_denials',checks});
   return reply(200,{status:c.s3?'s3_gateway_session_diagnostic_observed':c.gateway?'gateway_session_diagnostic_observed':c.storage?'storage_session_diagnostic_observed':'auth_diagnostic_typed_denials_observed',checks,independentScopedSessionReadbackRequired:true,actualOldJwtWriteFenceVerified:false});
  }catch(e){
   if(storageStarted&&step!=='cleanup_only_synthetic_pictures'&&!checks.syntheticPicturesAbsent){try{if(assetsStarted){checks.syntheticAssetsAbsent=await gatewayHooks.cleanupAssets();ensure(checks.syntheticAssetsAbsent,'gateway_asset_cleanup_unverified');}checks.syntheticPicturesAbsent=await cleanupTestPictures();}catch{checks.syntheticPicturesAbsent=false;}}
   if(aCreated&&!aDisabled)checks.ADisabled=await disableA();
   return reply(409,{status:'blocked',step,reason:e instanceof Blocked?e.message:'provider_transport_unknown',checks,independentScopedSessionReadbackRequired:true,actualOldJwtWriteFenceVerified:false});
  }
 };
}
