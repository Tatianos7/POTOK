/** Candidate for a future dual-mode client. Not wired to app runtime.
 * Never use local flags, cached membership or a version string as permission.
 * A missing/revoked RPC or changed session gives unavailable, never legacy.
 * Old clients still need a separately verified update path before enrollment.
 */
export async function resolvePrivateMediaReleaseMode(client,owner){
 if(!client||!owner)return 'unavailable';
 try{
  const before=await client.auth.getSession(),session=before.data?.session;
  if(before.error||!session?.access_token||session.user?.id!==owner)return 'unavailable';
  const state=await client.rpc('private_media_release_mode_v1');
  if(state.error||!['legacy','protected'].includes(state.data))return 'unavailable';
  const after=await client.auth.getSession(),current=after.data?.session;
  if(after.error||current?.user?.id!==owner||current?.access_token!==session.access_token)return 'unavailable';
  return state.data;
 }catch{return 'unavailable';}
}
