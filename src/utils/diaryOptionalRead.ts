/** A failed/slow nonessential read may not hide confirmed food diary records. */
export async function readDiaryOptional<T>(
  read: () => Promise<T>,
  waitMs: number,
): Promise<{ available: true; value: T } | { available: false }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(read).then(value => ({ available: true, value }) as const),
      new Promise<{available: false}>(resolve => {
        timer = setTimeout(() => resolve({ available: false }), waitMs);
      }),
    ]);
  } catch {
    return { available: false };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export const DIARY_OPTIONAL_WAIT_MS = 2_500;
