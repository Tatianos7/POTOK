import test from 'node:test';
import assert from 'node:assert/strict';
import {privateMediaStagePreviewAllowed} from '../privateMediaStageEnrollment';
const owner='11111111-2222-4333-8444-555555555555',other='11111111-2222-4333-8444-555555555556';
const s={user:{id:owner},access_token:'token'};
const result=(session:typeof s|null=s)=>({data:{session},error:null});
test('fresh self-only server enrollment required',async()=>{
 let calls=0;
 const client={auth:{getSession:async()=>result()},rpc:async(name:string)=>{calls++;assert.equal(name,'private_media_stage_preview_allowed_v1');return {data:true,error:null}}};
 assert.equal(await privateMediaStagePreviewAllowed(client,owner),true);
 assert.equal(await privateMediaStagePreviewAllowed(client,other),false);
 assert.equal(calls,1);
 for(const data of [false,null,{},'true',1]) assert.equal(await privateMediaStagePreviewAllowed({...client,rpc:async()=>({data,error:null})},owner),false);
 assert.equal(await privateMediaStagePreviewAllowed({...client,rpc:async()=>({data:true,error:'network'})},owner),false);
});
test('session replacement and logout during enrollment request deny access',async()=>{
 for(const after of [null,{user:{id:other},access_token:'other'},{user:{id:owner},access_token:'rotated'}]){
 let reads=0;
 const client={auth:{getSession:async()=>result(++reads===1?s:after)},rpc:async()=>({data:true,error:null})};
 assert.equal(await privateMediaStagePreviewAllowed(client,owner),false);
 }
});
