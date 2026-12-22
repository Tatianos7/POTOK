import test from 'node:test';
import assert from 'node:assert/strict';
import {changeRecipeCover,ownedRecipeCoverPath} from '../recipeCoverReleaseCandidate';
const owner='79ac47de-5380-452e-8e7c-0accc16d25b8',recipe='89ac47de-5380-452e-8e7c-0accc16d25b8',id='99ac47de-5380-452e-8e7c-0accc16d25b8';
const old='user/'+owner+'/recipes/'+recipe+'/cover.jpg',next='user/'+owner+'/recipes/'+recipe+'/cover_'+id+'.jpg';
const blob=new Blob([new Uint8Array([255,216,255,1])],{type:'image/jpeg'});
function fixture(){
 let token='a',pointer:string|null=old;const calls:string[]=[];
 return {calls,pointer:()=>pointer,revoke:()=>{token='b';},port:{
 session:async()=>({user:{id:owner},access_token:token}),protectedOwner:async()=>true,
 readPointer:async()=>pointer,reserve:async()=>{calls.push('reserve');return next;},
 upload:async()=>{calls.push('upload');},link:async(_t:string,_o:string,_r:string,expected:string|null,target:string|null)=>{calls.push('link');assert.equal(expected,pointer);pointer=target;return 'linked';},makeId:()=>id
 }};
}
test('cover upload reserves before writing and switches pointer only on confirmed receipt',async()=>{
 const f=fixture();assert.equal(await changeRecipeCover(f.port,owner,recipe,blob),next);assert.deepEqual(f.calls,['reserve','upload','link']);assert.equal(f.pointer(),next);
 const g=fixture();assert.equal(await changeRecipeCover(g.port,owner,recipe,null),null);assert.deepEqual(g.calls,['link']);assert.equal(g.pointer(),null);
});
test('lost upload response or session change never links or destroys prior cover',async()=>{
 const f=fixture();await assert.rejects(changeRecipeCover({...f.port,upload:async()=>{throw Error('network');}},owner,recipe,blob));assert.equal(f.pointer(),old);assert.deepEqual(f.calls,['reserve']);
 const g=fixture();await assert.rejects(changeRecipeCover({...g.port,upload:async()=>{g.revoke();}},owner,recipe,blob),/session_changed/);assert.equal(g.pointer(),old);
});
test('rejects unknown path and unconfirmed receipt, never signs foreign or arbitrary references',async()=>{
 const f=fixture();await assert.rejects(changeRecipeCover({...f.port,readPointer:async()=> 'https://other.invalid/img'},owner,recipe,blob),/previous_unknown/);
 await assert.rejects(changeRecipeCover({...f.port,link:async()=> 'unknown'},owner,recipe,blob),/link_unconfirmed/);
 assert.equal(ownedRecipeCoverPath(owner,recipe,next),true);assert.equal(ownedRecipeCoverPath(recipe,owner,next),false);assert.equal(ownedRecipeCoverPath(owner,recipe,next+'.png'),false);
});
