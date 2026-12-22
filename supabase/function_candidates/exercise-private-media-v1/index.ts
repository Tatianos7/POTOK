// NOT deployed: separate candidate directory intentionally excluded from
// supabase/functions. Promote only after a real scoped hosted Range probe and
// approval. The service key stays in the server process.
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import { S3Client, GetObjectCommand } from 'npm:@aws-sdk/client-s3@3.1194.0';
import { createExerciseMediaCandidate,createStagingExerciseMediaPorts,createExerciseMediaCorsHandler } from '../../../scripts/security/exercise-private-media-candidate.mjs';
const origin=Deno.env.get('SUPABASE_URL')??'';
const serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'';
// Default modern publishable key is not accepted by S3 session auth; use
// explicit, already existing public legacy anon JWT (not a service key).
const anonKey=Deno.env.get('POTOK_S3_LEGACY_ANON_JWT')??'';
const origins=(Deno.env.get('POTOK_EXERCISE_PRIVATE_MEDIA_ORIGINS')??'').split(',').map(x=>x.trim()).filter(Boolean);
const clientOptions={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
if(origin!=='https://ozidryfvhkcbtpnulakq.supabase.co'||!serviceKey||!anonKey||anonKey===serviceKey||!origins.length)throw Error('private_media_stage_configuration');
const userAuth=createClient(origin,anonKey,clientOptions).auth;
const service=createClient(origin,serviceKey,clientOptions);
const handler=createExerciseMediaCandidate(createStagingExerciseMediaPorts({origin,serviceKey,anonKey,userAuth,service,S3Client,GetObjectCommand}));
Deno.serve(createExerciseMediaCorsHandler(handler,origins));
