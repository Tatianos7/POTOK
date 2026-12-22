// Reviewed Staging candidate. Deploy manually only after explicit approval.
import {createClient} from 'npm:@supabase/supabase-js@2.88.0';
import {S3Client,GetObjectCommand} from 'npm:@aws-sdk/client-s3@3.1194.0';
import {createMeasurementMediaCandidate} from './gateway.mjs';
import {createStagingMeasurementS3Ports} from './s3.mjs';
import {measurementMediaHttp} from './http.mjs';

const env=(key:string)=>Deno.env.get(key)??'';
const origin=env('SUPABASE_URL');
const anonKey=env('POTOK_S3_LEGACY_ANON_KEY');
const serviceKey=env('SUPABASE_SERVICE_ROLE_KEY');
const auth={persistSession:false,autoRefreshToken:false,detectSessionInUrl:false};
let handler:(req:Request)=>Promise<Response>;
try {
 if(origin!=='https://ozidryfvhkcbtpnulakq.supabase.co'||env('POTOK_MEASUREMENT_MEDIA_STAGE_ENABLED')!=='true')throw Error('stage_only');
 const userAuth=createClient(origin,anonKey,{auth}).auth;
 const service=createClient(origin,serviceKey,{auth});
 const ports=createStagingMeasurementS3Ports({origin,serviceKey,anonKey,userAuth,service,S3Client,GetObjectCommand});
 handler=measurementMediaHttp(createMeasurementMediaCandidate(ports),env('POTOK_MEASUREMENT_MEDIA_ALLOWED_ORIGINS').split(',').map(s=>s.trim()).filter(Boolean));
} catch {
 handler=async()=>new Response(null,{status:503,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
}
Deno.serve(handler);
