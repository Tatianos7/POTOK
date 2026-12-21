export type PhotoMutationMode = 'legacy' | 'retirement' | 'paused';
export type PhotoRolloutResponse = { data: unknown; error: { code?: string; message?: string } | null };
const RPC = 'measurement_photo_retirement_enabled_v1';

/** Only the deliberate pre-cutover absence of the capability is compatible with legacy writes.
 * A server failure, malformed reply, or paused capability never downgrades an activated client. */
export function resolvePhotoMutationMode(response: PhotoRolloutResponse, previouslyActivated: boolean): PhotoMutationMode {
  if (!response.error && response.data === true) return 'retirement';
  if (!response.error && response.data === false) return 'paused';
  const absent = (response.error?.code === 'PGRST202' || response.error?.code === '42883')
    && String(response.error.message ?? '').includes(RPC);
  return absent && !previouslyActivated ? 'legacy' : 'paused';
}
