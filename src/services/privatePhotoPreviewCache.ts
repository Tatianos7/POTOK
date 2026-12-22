/** Session-bound preview URLs. Neither access credentials nor signed URLs are exposed to the image element. */
export class PrivatePhotoPreviewCache {
  private owner: string | null = null;
  private generation = 0;
  private entries = new Map<string, { path: string; url: string }>();

  constructor(private readonly create = (blob: Blob) => URL.createObjectURL(blob),
    private readonly revoke = (url: string) => URL.revokeObjectURL(url)) {}

  bind(owner: string | null) {
    if (owner === this.owner) return;
    this.generation++;
    for (const entry of this.entries.values()) this.revoke(entry.url);
    this.entries.clear();
    this.owner = owner;
  }

  isBound(owner: string) { return this.owner === owner; }

  async read(owner: string, path: string, revision: string, load: () => Promise<Blob | null>, reauthorize = false): Promise<string | null> {
    if (!this.isBound(owner) || !path.startsWith(`user/${owner}/measurements/`)) return null;
    const generation = this.generation;
    const key = JSON.stringify([path, revision]);
    const existing = this.entries.get(key);
    if (existing && !reauthorize) return existing.url;
    const blob = await load();
    if (!this.isBound(owner) || generation !== this.generation) return null;
    if (!blob) {
      // A protected request was denied. Do not retain a stale preview.
      if (reauthorize) {
        const denied = this.entries.get(key);
        if (denied) { this.revoke(denied.url); this.entries.delete(key); }
      }
      return null;
    }
    const concurrent = this.entries.get(key);
    if (concurrent) return concurrent.url;
    const url = this.create(blob);
    this.entries.set(key, { path, url });
    return url;
  }

  retire(owner: string, paths: readonly string[]) {
    if (!this.isBound(owner)) return;
    // Invalidate pending reads as well, so a response racing with deletion cannot resurrect a preview.
    this.generation++;
    const retired = new Set(paths);
    for (const [key, entry] of this.entries) if (retired.has(entry.path)) {
      this.revoke(entry.url);
      this.entries.delete(key);
    }
  }
}
