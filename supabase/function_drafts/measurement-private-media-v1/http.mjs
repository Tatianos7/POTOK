/** Browser transport for the proved handler. Strict allowlist; never cookies,
 * redirects, query strings, public URLs or cacheable response bodies. */
const noStore={'Cache-Control':'private, no-store, max-age=0, must-revalidate','Pragma':'no-cache','Expires':'0','X-Content-Type-Options':'nosniff','Vary':'Origin, Authorization'};
const allowedHeaders=new Set(['authorization','apikey','content-type','x-client-info']);
export function measurementMediaHttp(handler,origins) {
 const allow=new Set(origins);
 if(!allow.size || [...allow].some(o=>{try {const u=new URL(o);return u.origin!==o || !(u.protocol==='https:' || o==='http://localhost');}catch{return true}}))throw Error('invalid_media_origins');
 return async req=>{
  const origin=req.headers.get('origin');
  if(origin&&!allow.has(origin))return new Response(null,{status:403,headers:noStore});
  const cors=origin?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':[...allowedHeaders].join(', ')}:{};
  const headers={...noStore,...cors};
  if(req.method==='OPTIONS'){
   const names=(req.headers.get('access-control-request-headers')||'').toLowerCase().split(',').map(s=>s.trim()).filter(Boolean);
   return new Response(null,{status:origin && req.headers.get('access-control-request-method')==='POST' && names.every(h=>allowedHeaders.has(h))?204:403,headers});
  }
  try{
   const r=await handler(req);
   const h=new Headers(r.headers);for(const [k,v] of Object.entries(headers))h.set(k,v);
   return new Response(r.body,{status:r.status,headers:h});
  }catch{return new Response(null,{status:503,headers});}
 };
}
