import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {STAGING_ORIGIN,defineAuthOnlyProbe,createAuthOnlyProbeHandler} from './account-erasure-auth-only-probe.mjs';
const id=n=>'99000000-0000-4000-8000-'+String(n).padStart(12,'0');
const now=Date.parse('2026-12-22T00:00:00Z'),run=id(1),a=id(2),b=id(3),token='f'.repeat(64),digest=createHash('sha256').update(token).digest('hex');
const config={run,a,b,issuedAt:now-1000,expiresAt:now+20*60_000,tokenDigest:digest}, c=defineAuthOnlyProbe(config);
const env=n=>({SUPABASE_URL:STAGING_ORIGIN,SUPABASE_ANON_KEY:'synthetic-anon-key',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service-key'}[n]);
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
function mock({denial='legacy',initialIds=false,duplicateSession=false,controlRefreshFailure=false,banFailure=false,logoutFailure=false}={}){
 const users=new Map(), sessions=new Map(),refreshToSession=new Map(),calls=[];let counter=10;
 if(initialIds)users.set(a,{id:a});
 const json=(status,x)=>new Response(JSON.stringify(x),{status,headers:{'content-type':'application/json'}});
 const getBearer=init=>init.headers.Authorization.substring(7);
 const syntheticUser=(id,body)=>({id,email:body.email,role:'authenticated',email_confirmed_at:new Date(now).toISOString(),created_at:new Date(now).toISOString(),is_anonymous:false,app_metadata:body.app_metadata});
 function newSession(user,sid=id(counter++)){
   const access=encode({alg:'none'})+'.'+encode({sub:user.id,role:'authenticated',session_id:sid,jti:counter++})+'.synthetic';
   const refresh='synthetic-refresh-'+counter++;
   const row={sid,owner:user.id,access,refresh,revoked:false};sessions.set(access,row);refreshToSession.set(refresh,row);
   return {access_token:access,refresh_token:refresh,user};
 }
 async function fetchImpl(url,init){
  assert.equal(url.origin,STAGING_ORIGIN);assert.equal(init.redirect,'error');
  const path=url.pathname, method=init.method, body=init.body===undefined?undefined:JSON.parse(init.body);
  calls.push({path,method,query:url.search});
  if(path==='/auth/v1/admin/users'&&method==='POST'){
   assert.equal(getBearer(init),'synthetic-service-key');
   assert.ok([a,b].includes(body.id));assert.equal(body.app_metadata.potok_auth_probe,run);assert.ok(body.email.endsWith('@example.com'));
   if(users.has(body.id))return json(409,{error_code:'user_already_exists'});
   const u=syntheticUser(body.id,body);users.set(u.id,u);return json(201,u);
  }
  if(path.startsWith('/auth/v1/admin/users/')){
   assert.equal(getBearer(init),'synthetic-service-key');
   const uid=path.split('/').at(-1);assert.ok([a,b].includes(uid));
   if(method==='GET')return users.has(uid)?json(200,users.get(uid)):json(404,{error_code:'user_not_found'});
   assert.equal(method,'PUT');assert.equal(uid,a);assert.deepEqual(body,{ban_duration:'24h'});
   if(banFailure)return json(500,{error_code:'unexpected_failure'});
   const u={...users.get(a),banned_until:new Date(now+24*60*60_000).toISOString()};users.set(a,u);return json(200,u);
  }
  if(path==='/auth/v1/token'&&url.searchParams.get('grant_type')==='password'){
   const u=[...users.values()].find(x=>x.email===body.email);assert.ok(u);
   return json(200,newSession(u,duplicateSession&&u.id===a?id(40):undefined));
  }
  if(path==='/auth/v1/logout'){
   if(logoutFailure)return json(500,{error_code:'unexpected_failure'});
   assert.equal(url.search,'?scope=global');const s=sessions.get(getBearer(init));assert.equal(s.owner,a);
   for(const r of sessions.values())if(r.owner===a)r.revoked=true;
   return new Response(null,{status:204});
  }
  if(path==='/auth/v1/token'&&url.searchParams.get('grant_type')==='refresh_token'){
   const s=refreshToSession.get(body.refresh_token);assert.ok(s);
   if(s.owner===a){
    assert.ok(s.revoked);
    if(denial==='transport')throw Error('DO_NOT_DISCLOSE');
    if(denial==='success')return json(200,newSession(users.get(a),s.sid));
    if(denial==='generic')return json(400,{code:400,msg:'DO_NOT_DISCLOSE'});
    if(denial==='wrong_status')return json(403,{error_code:'refresh_token_not_found'});
    if(denial==='conflicting')return json(400,{code:'invalid_grant',error_code:'refresh_token_not_found'});
    return json(400,{code:400,error_code:'refresh_token_not_found',msg:'DO_NOT_DISCLOSE'});
   }
   if(controlRefreshFailure)return json(400,{error_code:'refresh_token_not_found'});
   assert.equal(s.revoked,false);return json(200,newSession(users.get(b),s.sid));
  }
  if(path==='/auth/v1/user'){
   const s=sessions.get(getBearer(init));assert.ok(s);
   // Deliberately model old JWT still valid even after global logout.
   return json(200,users.get(s.owner));
  }
  throw Error('unexpected path '+path);
 }
 return {fetchImpl,calls,users};
}
const request=(opts={})=>new Request(opts.url??STAGING_ORIGIN+'/functions/v1/'+c.name,{method:opts.method??'POST',headers:{'x-potok-probe-token':opts.token??token,'x-potok-probe-action':opts.action??'auth-only'},body:opts.body});
const invoke=async (m,opts={},ena=env,clock=()=>now)=>{const handler=createAuthOnlyProbeHandler(config,{env:ena,fetchImpl:m.fetchImpl,now:clock});const r=await handler(request(opts));return {status:r.status,data:await r.json()};};
test('two actual provider-shaped refresh denials, A disabled; B still refreshes; old access validity honestly reported',async()=>{
 const m=mock(),r=await invoke(m);
 assert.equal(r.status,200);assert.equal(r.data.status,'auth_diagnostic_typed_denials_observed');
 assert.deepEqual(r.data.checks.ARefresh,[{status:400,denied:true,reason:'refresh_token_not_found'},{status:400,denied:true,reason:'refresh_token_not_found'}]);
 assert.deepEqual(r.data.checks.AAccess,[{status:200,ownerStillReadable:true},{status:200,ownerStillReadable:true}]);
 assert.equal(r.data.checks.BRefreshContinues,true);assert.equal(r.data.checks.ADisabled,true);
 assert.equal(r.data.actualOldJwtWriteFenceVerified,false);assert.equal(r.data.independentScopedSessionReadbackRequired,true);assert.equal(r.data.fullErasureVerified,false);
 assert.equal(r.data.hostedActivationAllowed,false);assert.equal(m.calls.filter(x=>x.method==='DELETE'||x.path.includes('/storage/')).length,0);
 assert.ok(!JSON.stringify(r.data).includes('DO_NOT_DISCLOSE')&&!JSON.stringify(r.data).includes('synthetic-refresh-'));
});
test('gateway stripped internal HTTP route is accepted, outbound exact HTTPS only',async()=>{
 const m=mock(),r=await invoke(m,{url:'http://ozidryfvhkcbtpnulakq.supabase.co/'+c.name});assert.equal(r.status,200);
});
test('wrong site, route, token, body, method or expiry causes no provider calls',async()=>{
 for(const opts of [{url:'https://example.com/functions/v1/'+c.name},{url:STAGING_ORIGIN+'/functions/v1/'+c.name+'?x=1'},{token:'e'.repeat(64)},{action:'delete'},{body:'{}'},{method:'GET'}]){
  const m=mock(),r=await invoke(m,opts);assert.equal(r.status,403);assert.equal(m.calls.length,0);
 }
 const m=mock();assert.equal((await invoke(m,{},n=>n==='SUPABASE_URL'?'https://dtsdnhbcwpbfrhcazqkb.supabase.co':env(n))).status,403);assert.equal(m.calls.length,0);
 assert.equal((await invoke(m,{},env,()=>config.expiresAt)).status,410);assert.equal(m.calls.length,0);
});
test('existing identity prevents all create, ban, logout or retry effects',async()=>{
 const m=mock({initialIds:true}),r=await invoke(m);assert.equal(r.status,409);assert.equal(m.calls.length,1);assert.equal(m.calls[0].method,'GET');
});
test('ambiguous denial, transport, 403 or surprising refresh success never advances closure',async()=>{
 for(const denial of ['generic','transport','wrong_status','success','conflicting']){
  const m=mock({denial}),r=await invoke(m);assert.equal(r.status,409);assert.equal(r.data.status,'auth_diagnostic_inconclusive');
  assert.equal(r.data.checks.ARefresh.length,2);assert.ok(r.data.checks.ARefresh.every(x=>!x.denied));assert.equal(r.data.checks.BRefreshContinues,true);
  assert.equal(r.data.checks.ADisabled,true);assert.equal(r.data.fullErasureVerified,false);assert.ok(!JSON.stringify(r.data).includes('DO_NOT_DISCLOSE'));
  assert.ok(m.calls.every(x=>x.method!=='DELETE'&&!x.path.includes('/storage/')));
 }
});
test('false independence prevents logout; no negative conclusion from one session',async()=>{
 const m=mock({duplicateSession:true}),r=await invoke(m);assert.equal(r.status,409);assert.equal(r.data.reason,'sessions_not_independent');assert.ok(m.calls.every(x=>x.path!=='/auth/v1/logout'));
});
test('B refresh failure is blocked rather than claiming isolation; only A may be disabled',async()=>{
 const m=mock({controlRefreshFailure:true}),r=await invoke(m);assert.equal(r.status,409);assert.equal(r.data.status,'blocked');assert.equal(r.data.step,'verify_B_after_signout');assert.equal(r.data.checks.BRefreshContinues,undefined);assert.equal(r.data.checks.ADisabled,true);
 assert.ok(m.calls.filter(x=>x.method==='PUT').every(x=>x.path==='/auth/v1/admin/users/'+a));
});
test('ban failure or logout failure remains incomplete; no hidden retry except verified A safety action',async()=>{
 let m=mock({banFailure:true}),r=await invoke(m);assert.equal(r.status,409);assert.equal(r.data.checks.ADisabled,false);assert.equal(m.calls.filter(x=>x.method==='PUT').length,1);
 m=mock({logoutFailure:true});r=await invoke(m);assert.equal(r.status,409);assert.equal(r.data.step,'global_signout_A');assert.equal(r.data.checks.ADisabled,true);assert.equal(m.calls.filter(x=>x.path==='/auth/v1/logout').length,1);
});
