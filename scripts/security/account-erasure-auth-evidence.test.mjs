import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyRefreshDenial,inspectRefreshDenial,assessRefreshFence} from './account-erasure-auth-evidence.mjs';
test('legacy numeric HTTP code and semantic error_code',()=>{
  assert.deepEqual(classifyRefreshDenial(400,{code:400,error_code:'refresh_token_not_found',msg:'redacted'}),{denied:true,reason:'refresh_token_not_found'});
});
test('current semantic code and matching redundant fields',()=>{
  for(const reason of ['refresh_token_not_found','session_not_found','session_expired']){
    assert.deepEqual(classifyRefreshDenial(400,{code:reason}),{denied:true,reason});
    assert.deepEqual(classifyRefreshDenial(400,{error_code:reason,code:reason}),{denied:true,reason});
  }
});
test('known and unknown nondefinitive errors block',()=>{
  for(const reason of ['user_banned','refresh_token_already_used','unexpected_failure','validation_failed','unknown','bad_jwt']){
    assert.equal(classifyRefreshDenial(400,{error_code:reason}).denied,false);
  }
});
test('conflicting or malformed responses and wrong statuses block',()=>{
  for(const [status,body] of [
    [400,{code:401,error_code:'refresh_token_not_found'}],
    [400,{code:'session_expired',error_code:'refresh_token_not_found'}],
    [400,{error_code:'refresh_token_not_found',error:'unexpected_failure'}],
    [400,{code:400}],[400,{}],[400,null],[400,[]],
    [400,{error_code:42}],[400,{error_code:'refresh_token_not_found '}],
    [200,{error_code:'refresh_token_not_found'}],[401,{error_code:'refresh_token_not_found'}],
    [403,{error_code:'refresh_token_not_found'}],[429,{error_code:'refresh_token_not_found'}],
    [500,{error_code:'refresh_token_not_found'}]
  ]) assert.equal(classifyRefreshDenial(status,body).denied,false);
});
test('real Response decode and transport exceptions remain fail closed',async()=>{
  const response=()=>new Response(JSON.stringify({code:400,error_code:'refresh_token_not_found'}),{status:400,headers:{'content-type':'application/json'}});
  assert.equal((await inspectRefreshDenial(response)).denied,true);
  for(const req of [()=>{throw Error('secret must not appear')},()=>new Response('<html>',{status:400}),()=>new Response('not json',{status:400,headers:{'content-type':'application/json'}}),()=>({status:400})]){
    const result=await inspectRefreshDenial(req);assert.equal(result.denied,false);assert.equal(JSON.stringify(result).includes('secret'),false);
  }
});
test('one refresh denial never proves global fencing',()=>{
  const A='12000000-0000-4000-8000-000000000001',B='12000000-0000-4000-8000-000000000002';
  const base={accountId:A,expectedAccountId:A,refreshDenial:classifyRefreshDenial(400,{error_code:'refresh_token_not_found'}),sessionCount:0,activeRefreshCount:0,oldJwtDenied:true,writeFenceActive:true,otherAccountUnchanged:true};
  assert.equal(assessRefreshFence(base),true);
  for(const changed of [{accountId:B},{sessionCount:1},{activeRefreshCount:1},{oldJwtDenied:false},{writeFenceActive:false},{otherAccountUnchanged:false},{refreshDenial:{denied:false}},{sessionCount:'0'},{activeRefreshCount:null}]){
    assert.equal(assessRefreshFence({...base,...changed}),false);
  }
});
