type BarcodeRow = {
  barcode?: string | null;
  source?: string | null;
  created_by_user_id?: string | null;
};

type BarcodeReader<T extends BarcodeRow> = {
  sessionUserId: () => Promise<string>;
  findOwned: (barcode: string, owner: string) => Promise<T[]>;
  findShared: (barcode: string) => Promise<T[]>;
};

// Keep author recovery and publication as two distinct paths. Never substitute
// another owner's card or pick a random match if a barcode is ambiguous.
export async function resolveExactBarcode<T extends BarcodeRow>(
  barcode: string,
  expectedOwner: string | undefined,
  db: BarcodeReader<T>,
): Promise<T | null> {
  if (expectedOwner) {
    const owner = await db.sessionUserId();
    if (owner !== expectedOwner) throw new Error('barcode_session_changed');
    const owned = (await db.findOwned(barcode, owner)).filter(row =>
      row.barcode === barcode && row.source === 'user' && row.created_by_user_id === owner);
    if (owned.length > 1) throw new Error('barcode_ambiguous');
    if (owned.length === 1) return owned[0];
  }
  const shared = (await db.findShared(barcode)).filter(row =>
    row.barcode === barcode && !row.created_by_user_id &&
    (row.source === 'core' || row.source === 'brand'));
  if (shared.length > 1) throw new Error('barcode_ambiguous');
  return shared[0] ?? null;
}
