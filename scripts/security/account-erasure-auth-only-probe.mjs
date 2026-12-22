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
 ensure([run,a,b].every(v=>uuid.test(v??''))&&new Set([run,a,b]).size===3&&hex.test(tokenDigest??''),'invalid_fixed_config');
 ensure(Number.isSafeInteger(issuedAt)&&Number.isSafeInteger(expiresAt)&&expiresAt-issuedAt<=30*60_000&&expiresAt>issuedAt,'invalid_expiry');
 const name='potok-erasure-auth-probe-'+run.replaceAll('-','').slice(0,12);
 const email=side=>'potok-auth-probe-'+run.replaceAll('-','')+'-'+side.toLowerCase()+'@example.com';
 return {run,a,b,issuedAt,expiresAt,tokenDigest,name,emailA:email('A'),emailB:email('B')};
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
export function createAuthOnlyProbeHandler(config,{env,fetchImpl=fetch,now=()=>Date.now()}){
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
  let step='guard',aCreated=false, aDisabled=false;const checks={};
  if(!validTime())return reply(410,{status:'expired'});
  const deny=reason=>reply(403,{status:'denied',reason});
  if(request.headers.get('x-potok-probe-action')!=='auth-only')return deny('fixed_action_required');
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
  if(!service||!anon||service===anon)return reply(503,{status:'configuration_missing'});
  async function raw(endpoint,{method='GET',body,bearer,admin=false}={}){
   ensure(validTime(),'expired_before_operation');ensure(exactPaths.has(endpoint),'unexpected_provider_path');
   const url=new URL(endpoint,STAGING_ORIGIN);ensure(url.origin===STAGING_ORIGIN,'unexpected_provider_origin');
   const headers={apikey:admin?service:anon,Authorization:'Bearer '+(admin?service:bearer??anon)};
   if(body!==undefined)headers['Content-Type']='application/json';
   return fetchImpl(url,{method,headers,body:body===undefined?undefined:JSON.stringify(body),redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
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
   step='global_signout_A';
   const logout=await raw('/auth/v1/logout?scope=global',{method:'POST',bearer:a1.access});
   checks.logoutStatus=logout.status;ensure(logout.ok,'global_signout_failed');
   step='observe_two_refresh_denials';
   checks.ARefresh=[await inspectARefresh(a1),await inspectARefresh(a2)];
   // This is observation of provider user lookup only, not a proof of
   // PostgREST/Storage denial; old JWT may remain valid.
   checks.AAccess=[await observeAAccess(a1),await observeAAccess(a2)];
   step='verify_B_after_signout';
   await lookup('B');await verifyAccess(b,'B');
   const rotated=await readSession(await raw('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:b.refresh}}),'B');
   ensure(rotated.id===b.id,'control_session_changed');await verifyAccess(rotated,'B');checks.BRefreshContinues=true;
   step='disable_verified_A';aDisabled=await disableA();checks.ADisabled=aDisabled;
   // A only is disabled even if the diagnostic succeeded. No retry on unknown
   // results from a prior invocation: fixed identities now exist.
   if(!aDisabled||!checks.ARefresh.every(x=>x.denied))return reply(409,{status:'auth_diagnostic_inconclusive',step:!aDisabled?'disable_verified_A':'observe_two_refresh_denials',checks});
   return reply(200,{status:'auth_diagnostic_typed_denials_observed',checks,independentScopedSessionReadbackRequired:true,actualOldJwtWriteFenceVerified:false});
  }catch(e){
   if(aCreated&&!aDisabled)checks.ADisabled=await disableA();
   return reply(409,{status:'blocked',step,reason:e instanceof Blocked?e.message:'provider_transport_unknown',checks,independentScopedSessionReadbackRequired:true,actualOldJwtWriteFenceVerified:false});
  }
 };
}
