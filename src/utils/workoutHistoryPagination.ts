export const WORKOUT_HISTORY_PAGE_SIZE = 400;

// Keep IN lists comfortably below request URL limits even for multi-year histories.
export const WORKOUT_HISTORY_DAY_BATCH_SIZE = 90;

type PageError = { message?: string | null; details?: string | null; code?: string };
type PageResult<T> = { data: T[] | null; error: PageError | null };

export async function readWorkoutHistoryPages<T extends { id?: string | null }>(
  loadPage: (afterId: string | null) => PromiseLike<PageResult<T>>,
): Promise<PageResult<T>> {
  const rows: T[] = [];
  let afterId: string | null = null;
  for (;;) {
    const { data, error } = await loadPage(afterId);
    if (error) return { data: null, error };
    const page = data ?? [];
    // The client must never report a truncated or repeated page as a complete history.
    let lastId: string | null = afterId;
    for (const row of page) {
      if (!row.id || (lastId !== null && row.id <= lastId)) {
        throw new Error('Не удалось дочитать историю тренировок.');
      }
      lastId = row.id;
    }
    rows.push(...page);
    if (page.length < WORKOUT_HISTORY_PAGE_SIZE) return { data: rows, error: null };
    afterId = lastId;
  }
}

export async function readWorkoutHistoryEntryBatches<T extends { id?: string | null }>(
  dayIds: string[],
  loadPage: (dayIds: string[], afterId: string | null) => PromiseLike<PageResult<T>>,
): Promise<PageResult<T>> {
  const rows: T[] = [];
  for (let offset = 0; offset < dayIds.length; offset += WORKOUT_HISTORY_DAY_BATCH_SIZE) {
    const batch = dayIds.slice(offset, offset + WORKOUT_HISTORY_DAY_BATCH_SIZE);
    const result = await readWorkoutHistoryPages((afterId) => loadPage(batch, afterId));
    if (result.error) return { data: null, error: result.error };
    rows.push(...(result.data ?? []));
  }
  return { data: rows, error: null };
}
