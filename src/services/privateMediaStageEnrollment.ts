/** Protected preview is opt-in. Never infer enrollment from a local flag,
 * stale session, previous account, RPC error, or unavailable network. */
type Session = { user: { id: string }; access_token: string };
type Client = {
  auth: { getSession(): PromiseLike<{data: {session: Session | null}; error: unknown}> };
  rpc(name: 'private_media_stage_preview_allowed_v1'): PromiseLike<{data: unknown; error: unknown}>;
};
export async function privateMediaStagePreviewAllowed(client: Client | null | undefined, owner: string): Promise<boolean> {
  if (!client || !owner) return false;
  try {
    const before = await client.auth.getSession();
    const session = before.data.session;
    if (before.error || !session || session.user.id !== owner || !session.access_token) return false;
    const permission = await client.rpc('private_media_stage_preview_allowed_v1');
    if (permission.error || permission.data !== true) return false;
    const after = await client.auth.getSession();
    return !after.error && after.data.session?.user.id === owner && after.data.session.access_token === session.access_token;
  } catch { return false; }
}
