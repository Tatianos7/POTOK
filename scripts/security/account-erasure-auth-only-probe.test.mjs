import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {STAGING_ORIGIN,defineAuthOnlyProbe,createAuthOnlyProbeHandler} from './account-erasure-auth-only-probe.mjs';
const id=n=>'99000000-0000-4000-8000-'+String(n).padStart(12,'0');
const now=Date.parse('2026-12-22T00:00:00Z'),run=id(1),a=id(2),b=id(3),token='f'.repeat(64),digest=createHash('sha256').update(token).digest('hex');
const config={run,a,b,issuedAt:now-1000,expiresAt:now+20*60_000,tokenDigest:digest}, c=defineAuthOnlyProbe(config);
const env=n=>({SUPABASE_URL:STAGING_ORIGIN,SUPABASE_ANON_KEY:'synthetic-anon-key',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service-key'}[n]);
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
function mock({denial='legacy',initialIds=false,duplicateSession=false,controlRefreshFailure=false,banFailure=false,logoutFailure=false,storageMode=false,storageLeak=false,ambiguousStorageDenial=false,directDenied=false}={}){
 const users=new Map(), sessions=new Map(),refreshToSession=new Map(),calls=[],objects=new Map();let counter=10;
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
  const path=url.pathname, method=init.method;
  if(path.startsWith('/storage/v1/object/')){
   assert.equal(storageMode,true);const admin=getBearer(init)==='synthetic-service-key',s=sessions.get(getBearer(init));
   calls.push({path,method,query:url.search});
   const key=method==='DELETE'?JSON.parse(init.body).prefixes[0]:path.split('/measurements-photos/')[1];
   assert.ok(key&&[a,b].some(x=>key.startsWith('user/'+x+'/measurements/2026-12-22/v2/')));
   if(method==='DELETE'){assert.ok(admin);objects.delete(key);return json(200,[]);}
   if(!admin){assert.ok(s);assert.ok(key.startsWith('user/'+s.owner+'/'));
    if(directDenied&&method==='GET')return json(400,{statusCode:'404',message:'Object not found'});
    if(s.revoked&&!storageLeak)return ambiguousStorageDenial?json(400,{error:'unknown'}):method==='GET'?json(400,{statusCode:'404',message:'Object not found'}):json(400,{statusCode:'403',message:'new row violates row-level security policy'});}
   if(method==='POST'){assert.equal(init.headers['x-upsert'],'false');assert.ok(init.body instanceof Uint8Array);objects.set(key,init.body);return json(200,{key});}
   assert.equal(method,'GET');return objects.has(key)?new Response(objects.get(key),{status:200,headers:{'content-type':'image/jpeg'}}):json(400,{statusCode:'404',message:'Object not found'});
  }
  const body=init.body===undefined?undefined:JSON.parse(init.body);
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
 return {fetchImpl,calls,users,objects,sessions};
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

test('storage extension tests old tokens and B control, deletes exactly verified synthetic files only',async()=>{
 const sc={...config,storageDiagnostic:true},name=defineAuthOnlyProbe(sc).name;
 const m=mock({storageMode:true}),handler=createAuthOnlyProbeHandler(sc,{env,fetchImpl:m.fetchImpl,now:()=>now});
 const r=await handler(request({url:STAGING_ORIGIN+'/functions/v1/'+name,action:'auth-storage'})),data=await r.json();
 assert.equal(r.status,200);assert.equal(data.checks.storageSessionFenceObserved,true);assert.equal(data.checks.syntheticPicturesAbsent,true);assert.equal(data.fullErasureVerified,false);
 assert.equal(m.objects.size,0);assert.equal(m.calls.filter(x=>x.method==='DELETE').length,3);assert.ok(m.calls.filter(x=>x.method==='DELETE').every(x=>x.path==='/storage/v1/object/measurements-photos'));
});
test('storage extension does not claim safety after accepted old token or ambiguous refusal',async()=>{
 for(const options of [{storageLeak:true},{ambiguousStorageDenial:true}]){
  const sc={...config,storageDiagnostic:true},m=mock({storageMode:true,...options}),handler=createAuthOnlyProbeHandler(sc,{env,fetchImpl:m.fetchImpl,now:()=>now});
  const r=await handler(request({url:STAGING_ORIGIN+'/functions/v1/'+defineAuthOnlyProbe(sc).name,action:'auth-storage'})),data=await r.json();
  assert.equal(r.status,409);assert.equal(data.checks.storageSessionFenceObserved,false);assert.equal(data.checks.syntheticPicturesAbsent,true);assert.equal(data.fullErasureVerified,false);assert.equal(m.objects.size,0);
 }
});

test('gateway extension proves active A/B and cross-account denial, stale gateway and direct denial, cleans exact assets and files',async()=>{
 const sc={...config,storageDiagnostic:true,gatewayDiagnostic:true},m=mock({storageMode:true,directDenied:true}),assets=new Set();
 const hooks={createAsset:async side=>{assets.add(side)},read:async(side,t)=>{const s=m.sessions.get(t);return s&&!s.revoked&&s.owner===(side==='A'?a:b)&&assets.has(side)?{status:200,present:true,denied:false}:{status:403,present:false,denied:true}},signDirect:async()=>({denied:true}),cleanupAssets:async()=>{assets.clear();return true}};
 const handler=createAuthOnlyProbeHandler(sc,{env,fetchImpl:m.fetchImpl,now:()=>now,gatewayHooks:hooks});
 const r=await handler(request({url:STAGING_ORIGIN+'/functions/v1/'+defineAuthOnlyProbe(sc).name,action:'auth-gateway'})),d=await r.json();
 assert.equal(r.status,200);assert.equal(d.status,'gateway_session_diagnostic_observed');assert.equal(d.checks.crossAccountGatewayDenied,true);assert.equal(d.checks.oldDirectReadsDenied,true);assert.equal(d.checks.syntheticAssetsAbsent,true);assert.equal(d.checks.syntheticPicturesAbsent,true);assert.equal(assets.size,0);assert.equal(m.objects.size,0);assert.equal(d.fullErasureVerified,false);
});
test('gateway extension refuses to proceed when direct URL remains available while active',async()=>{
 const sc={...config,storageDiagnostic:true,gatewayDiagnostic:true},m=mock({storageMode:true}),assets=new Set();
 const hooks={createAsset:async side=>{assets.add(side)},read:async(side,t)=>({present:m.sessions.get(t)?.owner===(side==='A'?a:b),denied:m.sessions.get(t)?.owner!==(side==='A'?a:b)}),signDirect:async()=>({denied:true}),cleanupAssets:async()=>{assets.clear();return true}};
 const r=await createAuthOnlyProbeHandler(sc,{env,fetchImpl:m.fetchImpl,now:()=>now,gatewayHooks:hooks})(request({url:STAGING_ORIGIN+'/functions/v1/'+defineAuthOnlyProbe(sc).name,action:'auth-gateway'})),d=await r.json();
 assert.equal(r.status,409);assert.equal(d.reason,'gateway_direct_or_foreign_access_not_denied');assert.equal(d.checks.syntheticPicturesAbsent,true);assert.equal(assets.size,0);assert.equal(m.objects.size,0);
});

test('S3 diagnostic observes direct uncached old-token denials as well as gateway and avoids declaring success on ambiguous S3 read',async()=>{
 for(const oldAllowed of [false,true]){
  const sc={...config,storageDiagnostic:true,gatewayDiagnostic:true,s3Diagnostic:true},m=mock({storageMode:true,directDenied:true}),assets=new Set();
  const read=async(side,t)=>{const s=m.sessions.get(t);return s&&(!s.revoked||oldAllowed)&&s.owner===(side==='A'?a:b)&&assets.has(side)?{status:200,present:true,denied:false}:{status:403,present:false,denied:true}};
  const hooks={createAsset:async side=>{assets.add(side)},read:async(side,t)=>{const s=m.sessions.get(t);return s&&!s.revoked&&s.owner===(side==='A'?a:b)&&assets.has(side)?{status:200,present:true,denied:false}:{status:403,present:false,denied:true}},readDirectS3:read,signDirect:async()=>({denied:true}),cleanupAssets:async()=>{assets.clear();return true}};
  const r=await createAuthOnlyProbeHandler(sc,{env,fetchImpl:m.fetchImpl,now:()=>now,gatewayHooks:hooks})(request({url:STAGING_ORIGIN+'/functions/v1/'+defineAuthOnlyProbe(sc).name,action:'auth-s3'})),d=await r.json();
  assert.equal(r.status,oldAllowed?409:200);assert.equal(d.checks.storageSessionFenceObserved,!oldAllowed);assert.equal(d.checks.syntheticPicturesAbsent,true);assert.equal(d.checks.syntheticAssetsAbsent,true);assert.equal(m.objects.size,0);
 }
});
