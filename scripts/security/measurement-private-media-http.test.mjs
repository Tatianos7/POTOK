import test from 'node:test';
import assert from 'node:assert/strict';
import {measurementMediaHttp} from '../../supabase/function_drafts/measurement-private-media-v1/http.mjs';
test('exact browser CORS, private no-store on successful and denied results',async()=>{
 const origin='https://staging.example.invalid';let calls=0;
 const handler=measurementMediaHttp(async()=>{calls++;return new Response('ok',{headers:{'Cache-Control':'public'}})},[origin]);
 const pre=await handler(new Request('https://api.invalid',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization, apikey, content-type'}}));
 assert.equal(pre.status,204);assert.equal(pre.headers.get('access-control-allow-origin'),origin);assert.equal(calls,0);
 const denied=await handler(new Request('https://api.invalid',{method:'POST',headers:{Origin:origin+'.bad'}}));assert.equal(denied.status,403);assert.equal(denied.headers.get('access-control-allow-origin'),null);assert.equal(calls,0);
 const ok=await handler(new Request('https://api.invalid',{method:'POST',headers:{Origin:origin}}));assert.equal(ok.status,200);assert.match(ok.headers.get('cache-control'),/no-store/);assert.equal(ok.headers.get('access-control-allow-credentials'),null);assert.equal(calls,1);
 assert.throws(()=>measurementMediaHttp(()=>{},['*']),/invalid_media_origins/);
});
