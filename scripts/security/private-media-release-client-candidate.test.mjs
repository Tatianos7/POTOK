import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePrivateMediaReleaseMode as mode} from './private-media-release-client-candidate.mjs';
const a='user-A',b='user-B',session=(id=a,access_token='abc')=>({data:{session:{user:{id},access_token}},error:null});
function client({first=session(),last=session(),data='protected',error=null,throws=false}={}){let n=0,calls=0;return {auth:{getSession:async()=>n++?last:first},rpc:async name=>{assert.equal(name,'private_media_release_mode_v1');calls++;if(throws)throw Error('offline');return {data,error};},count:()=>calls};}
test('legacy and protected only returned from explicit same-session server response',async()=>{
 for(const data of ['legacy','protected'])assert.equal(await mode(client({data}),a),data);
});
test('unknown, revoked, unavailable, server errors and invalid values never return legacy',async()=>{
 for(const data of ['unknown','unavailable','revoked',null,true,{},''])assert.equal(await mode(client({data}),a),'unavailable');
 assert.equal(await mode(client({data:'legacy',error:{code:'timeout'}}),a),'unavailable');assert.equal(await mode(client({throws:true}),a),'unavailable');
});
test('owner and token checked again after RPC; stale A reply cannot become B mode',async()=>{
 for(const last of [session(b),session(a,'newtoken'),{data:{session:null},error:null},{data:undefined,error:'error'}])assert.equal(await mode(client({last,data:'legacy'}),a),'unavailable');
 const c=client({first:session(b),data:'legacy'});assert.equal(await mode(c,a),'unavailable');assert.equal(c.count(),0);
});
test('no permission cache: same client can move from legacy to protected or become unavailable',async()=>{
 let state='legacy';const c={auth:{getSession:async()=>session()},rpc:async()=>({data:state,error:null})};
 assert.equal(await mode(c,a),'legacy');state='protected';assert.equal(await mode(c,a),'protected');state='unavailable';assert.equal(await mode(c,a),'unavailable');
});
