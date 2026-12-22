// Draft only; not under supabase/functions and not deployable by project default.
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { S3Client, GetObjectCommand } from 'npm:@aws-sdk/client-s3@3.1194.0';
import { createRecipeMediaHandler, createStagingRecipeMediaPorts } from './handler.mjs';
const origin=Deno.env.get('SUPABASE_URL')??'';
const serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'';
const anonKey=Deno.env.get('POTOK_S3_LEGACY_ANON_KEY')??'';
const allowed=new Set((Deno.env.get('POTOK_RECIPE_MEDIA_ALLOWED_ORIGINS')??'').split(',').map(x=>x.trim()).filter(Boolean));
if(!allowed.size||allowed.has('*')||allowed.has('null'))throw new Error('configure exact approved origins');
const userAuth=createClient(origin,anonKey,{auth:{persistSession:false,autoRefreshToken:false}}).auth;
const service=createClient(origin,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const handler=createRecipeMediaHandler(createStagingRecipeMediaPorts({origin,serviceKey,anonKey,userAuth,service,S3Client,GetObjectCommand}));
Deno.serve(async(req)=>{
 const requestOrigin=req.headers.get('origin');
 const cors=new Headers({'Cache-Control':'private, no-store, max-age=0','Vary':'Authorization, Origin'});
 if(requestOrigin){
  if(!allowed.has(requestOrigin))return new Response(null,{status:403,headers:cors});
  cors.set('Access-Control-Allow-Origin',requestOrigin);
  cors.set('Access-Control-Allow-Headers','authorization, apikey, content-type');
  cors.set('Access-Control-Allow-Methods','POST, OPTIONS');
  cors.set('Access-Control-Expose-Headers','etag, content-length, content-type');
 }
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 const result=await handler(req);
 cors.forEach((value,key)=>{if(!result.headers.has(key))result.headers.set(key,value)});
 return result;
});
