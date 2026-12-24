import test from 'node:test';
import assert from 'node:assert/strict';
import {validateProductionClientEnv} from './production-client-guard.mjs';
const url='https://dtsdnhbcwpbfrhcazqkb.supabase.co';
const jwt=payload=>'e30.'+Buffer.from(JSON.stringify(payload)).toString('base64url')+'.fixture';
const env=key=>({VITE_SUPABASE_URL:url,VITE_SUPABASE_ANON_KEY:key});
test('Production build accepts only public key types for the expected backend',()=>{
 assert.equal(validateProductionClientEnv(env('sb_publishable_fixture_key_only')),true);
 assert.equal(validateProductionClientEnv(env(jwt({role:'anon',ref:'dtsdnhbcwpbfrhcazqkb'}))),true);
 for(const key of ['sb_secret_fixture_key_only',jwt({role:'service_role',ref:'dtsdnhbcwpbfrhcazqkb'}),jwt({role:'anon',ref:'ozidryfvhkcbtpnulakq'}),''])assert.throws(()=>validateProductionClientEnv(env(key)),/POTOK_PRODUCTION_CLIENT_CONFIG_INVALID/);
 assert.throws(()=>validateProductionClientEnv({...env('sb_publishable_fixture_key_only'),VITE_SUPABASE_URL:'https://ozidryfvhkcbtpnulakq.supabase.co'}),/POTOK_PRODUCTION_CLIENT_CONFIG_INVALID/);
});
