import test from 'node:test';
import assert from 'node:assert/strict';
import {privateMediaReleaseCandidateEnabled,resolveReleaseMode} from '../privateMediaReleaseRuntime';
const owner='synthetic';
test('successor runtime cannot activate in current Stage, production, mobile or foreign project',()=>{
 const env={MODE:'staging-preview',VITE_POTOK_STAGING_PREVIEW:'true',VITE_POTOK_PRIVATE_MEDIA_RELEASE_CANDIDATE:'true',VITE_SUPABASE_URL:'https://ozidryfvhkcbtpnulakq.supabase.co'};
 assert.equal(privateMediaReleaseCandidateEnabled(env),true);
 for(const override of [{MODE:'production'},{MODE:'mobile'},{VITE_POTOK_PRIVATE_MEDIA_RELEASE_CANDIDATE:'false'},{VITE_SUPABASE_URL:'https://dtsdnhbcwpbfrhcazqkb.supabase.co'}])assert.equal(privateMediaReleaseCandidateEnabled({...env,...override}),false);
});
test('explicit same-session legacy/protected only; unknown/revoked/changed token never falls back',async()=>{
 let token='a';const port={session:async()=>({user:{id:owner},access_token:token}),ownerAllowed:()=>true,mode:async()=> 'protected'};
 assert.equal(await resolveReleaseMode(port,owner),'protected');
 assert.equal(await resolveReleaseMode({...port,mode:async()=> 'legacy'},owner),'legacy');
 for(const mode of [false,null,{},'unavailable','unknown'])assert.equal(await resolveReleaseMode({...port,mode:async()=>mode},owner),'unavailable');
 assert.equal(await resolveReleaseMode({...port,mode:async()=>{token='b';return 'legacy';}},owner),'unavailable');
 assert.equal(await resolveReleaseMode({...port,ownerAllowed:()=>false},owner),'unavailable');
});
