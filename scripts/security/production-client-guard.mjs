/** Build-time fail-closed guard: only a public browser key for the exact Production backend. */
const expectedRef='dtsdnhbcwpbfrhcazqkb';
export function validateProductionClientEnv(env){
 const invalid=()=>{throw Error('POTOK_PRODUCTION_CLIENT_CONFIG_INVALID')};
 if(!env||env.VITE_SUPABASE_URL!==`https://${expectedRef}.supabase.co`)invalid();
 const key=env.VITE_SUPABASE_ANON_KEY;
 if(typeof key!=='string'||key.length<20||key.trim()!==key||/[\s]/.test(key))invalid();
 if(/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))return true;
 if(!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(key))invalid();
 let payload;
 try{payload=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString('utf8'));}catch{invalid();}
 if(!payload||payload.role!=='anon'||payload.ref!==expectedRef)invalid();
 return true;
}
if(process.argv[1]&&import.meta.url==='file://'+process.argv[1]){
 validateProductionClientEnv(process.env);
 process.stdout.write('PRODUCTION_CLIENT_CONFIG_OK: public key type and backend (no credentials printed)\n');
}
