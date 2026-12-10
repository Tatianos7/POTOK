export const MEASUREMENT_HISTORY_PAGE_SIZE = 200;

export async function collectMeasurementHistory<A extends { id?: unknown }, E>(
  readPage: (cursor: string | null) => Promise<{ data: A[] | null; error: E | null }>,
): Promise<{ data: A[] | null; error: E | null }> {
  const rows: A[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (;;) {
    const { data, error } = await readPage(cursor);
    if (error) return { data: null, error };
    if (!Array.isArray(data)) throw new Error('measurement_history_unconfirmed');
    for (const row of data) {
      const id = typeof row.id === 'string' ? row.id : null;
      if (!id || seen.has(id)) throw new Error('measurement_history_invalid_cursor');
      seen.add(id);
      rows.push(row);
      cursor = id;
    }
    if (data.length < MEASUREMENT_HISTORY_PAGE_SIZE) return { data: rows, error: null };
  }
}
