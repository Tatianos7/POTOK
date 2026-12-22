import { supabase } from '../lib/supabaseClient';
import { canAccessPrivateDeviceCache } from './privateDeviceCache';
import { ExercisePrivateMediaCandidate } from './exercisePrivateMediaCandidate';
import { privateMediaStagePreviewAllowed } from './privateMediaStageEnrollment';
import {PRIVATE_MEDIA_RELEASE_CANDIDATE,getPrivateMediaReleaseMode} from './privateMediaReleaseRuntime';

// Only an explicitly opted-in staging preview against the test project.
// Never activates in the normal production web or mobile builds.
type Env = Record<string, string | undefined>;
const env: Env = import.meta.env ?? {};
export function isExercisePrivateMediaPreview(e: Env): boolean {
  return e.MODE === 'staging-preview' && e.VITE_POTOK_STAGING_PREVIEW === 'true'
    && e.VITE_POTOK_EXERCISE_PRIVATE_MEDIA_V1 === 'true'
    && e.VITE_SUPABASE_URL === 'https://ozidryfvhkcbtpnulakq.supabase.co';
}
export const EXERCISE_PRIVATE_MEDIA_PREVIEW = isExercisePrivateMediaPreview(env);

// The preview is exclusively for enrolled synthetic users; a failed check
// cannot fall back to legacy signed URLs or reveal an apparently empty album.
export async function exercisePrivateMediaPreviewAllowed(owner: string): Promise<boolean> {
  if(PRIVATE_MEDIA_RELEASE_CANDIDATE)return await getPrivateMediaReleaseMode(owner)==='protected';
  if (!EXERCISE_PRIVATE_MEDIA_PREVIEW || !supabase || !canAccessPrivateDeviceCache(owner)) return false;
  return await privateMediaStagePreviewAllowed(supabase, owner) && canAccessPrivateDeviceCache(owner);
}

export interface ExercisePrivateMediaSelection { owner: string; mediaId: string; }
export interface ExerciseMediaViewerHandle { promise: Promise<string>; release: () => void; }
const active = new Set<ExercisePrivateMediaCandidate>();
export function clearExercisePrivateMediaViewers(): void {
  for (const loader of active) loader.clear();
  active.clear();
}
export function openExercisePrivateMediaViewer(selection: ExercisePrivateMediaSelection, kind: 'image' | 'video'): ExerciseMediaViewerHandle {
  if ((!EXERCISE_PRIVATE_MEDIA_PREVIEW && !PRIVATE_MEDIA_RELEASE_CANDIDATE) || !supabase || !env.VITE_SUPABASE_ANON_KEY) {
    return {promise:Promise.reject(Error('private_media_unavailable')),release:()=>{}};
  }
  const client=supabase;
  const loader=new ExercisePrivateMediaCandidate({
    origin:env.VITE_SUPABASE_URL!,
    publicKey:env.VITE_SUPABASE_ANON_KEY,
    getSession:async()=>{
      if (!await exercisePrivateMediaPreviewAllowed(selection.owner))return null;
      const {data,error}=await client.auth.getSession();
      const session=data.session;
      if(error||!session?.access_token||session.user.id!==selection.owner||!canAccessPrivateDeviceCache(selection.owner))return null;
      try {
        // Only forwards the token; the server verifies its signature and session.
        const payload=session.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
        const claims=JSON.parse(atob(payload.padEnd(Math.ceil(payload.length/4)*4,'=')));
        if(typeof claims.session_id!=='string')return null;
        return {owner:session.user.id,sessionId:claims.session_id,accessToken:session.access_token};
      } catch {return null}
    },
  });
  active.add(loader);
  const release=()=>{loader.clear();active.delete(loader)};
  const promise=loader.open(selection.owner,selection.mediaId,kind).catch(error=>{release();throw error});
  return {promise,release};
}
