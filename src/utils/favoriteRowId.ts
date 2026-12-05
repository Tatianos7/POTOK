// Production only guarantees the primary key, not uniqueness by product name.
export async function makeFavoriteRowId(owner: string, canonical: string): Promise<string> {
  const key = new TextEncoder().encode(`potok:favorite:v1:${owner.toLowerCase()}:${canonical.toLowerCase()}`);
  const bytes = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', key)).subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 128; // UUIDv8 (application-defined hash)
  bytes[8] = (bytes[8] & 63) | 128;
  const h = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
}
