/**
 * Scoped Auth refresh-denial evidence parser. Not an account-deletion gate by
 * itself. Based on GoTrue's current error codes and legacy numeric code field.
 * Never returns raw body, message, token, or provider credentials.
 */
const denialCodes = new Set(['refresh_token_not_found', 'session_not_found', 'session_expired']);
const safeCode = /^[a-z][a-z0-9_]*$/;
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);

export function classifyRefreshDenial(status, body) {
  const unknown = reason => ({denied:false, reason});
  if (!Number.isInteger(status) || status !== 400) return unknown('unexpected_status');
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return unknown('invalid_body');
  const codes=[];
  for(const key of ['error_code','code','error']) {
    if(!own(body,key)) continue;
    const value=body[key];
    // Legacy GoTrue code is numeric HTTP status; never a semantic code.
    if(key==='code' && typeof value==='number') {
      if(!Number.isInteger(value) || value!==status) return unknown('conflicting_status');
      continue;
    }
    if(typeof value!=='string' || !safeCode.test(value)) return unknown('invalid_code');
    codes.push(value);
  }
  if(codes.length===0) return unknown('missing_code');
  if(codes.some(x=>x!==codes[0])) return unknown('conflicting_code');
  if(!denialCodes.has(codes[0])) return unknown('unrecognized_denial');
  return {denied:true, reason:codes[0]};
}

/** Accept only actual JSON HTTP responses. Transport/decoder failures remain
 * unknown. A denial of a single refresh token is not proof of global revocation.
 */
export async function inspectRefreshDenial(request) {
  try {
    const response=await request();
    if(!(response instanceof Response)) return {denied:false,reason:'invalid_response'};
    if(response.status!==400) return classifyRefreshDenial(response.status,null);
    if(!(response.headers.get('content-type')??'').toLowerCase().includes('application/json'))
      return {denied:false,reason:'invalid_content_type'};
    return classifyRefreshDenial(response.status,await response.json());
  } catch {
    return {denied:false,reason:'transport_or_decode_failure'};
  }
}

/** Additional trustworthy live readback is indispensable. The caller must
 * acquire these values from protected, owner-bound server queries and the
 * actual old JWT check, not from a browser or request payload.
 */
export function assessRefreshFence({accountId, expectedAccountId, refreshDenial, sessionCount, activeRefreshCount, oldJwtDenied, writeFenceActive, otherAccountUnchanged}) {
  const validId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  return validId.test(accountId??'') && accountId===expectedAccountId &&
    refreshDenial?.denied===true && denialCodes.has(refreshDenial.reason) &&
    sessionCount===0 && activeRefreshCount===0 && oldJwtDenied===true &&
    writeFenceActive===true && otherAccountUnchanged===true;
}
