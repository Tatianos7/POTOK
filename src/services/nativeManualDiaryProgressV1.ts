import { nativeManualDiaryCompatReaderEnabled, nativeManualFoodStagingEnabled, nativeManualDiaryReadTransport, nativeManualDiaryWebPilot } from './nativeManualFoodStaging';

const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
// Off until the separate additive read contract is approved and installed.
export const nativeProgressStagingEnabled = nativeManualFoodStagingEnabled &&
  env?.VITE_NATIVE_MANUAL_PROGRESS_STAGING === 'true';
export const nativeProgressReadEnabled = nativeProgressStagingEnabled || nativeManualDiaryCompatReaderEnabled || nativeManualDiaryWebPilot;

export type NativeProgressDay = Readonly<{
  date: string;
  entryCount: number;
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
}>;

function timestamp(day: string): number {
  const ms = Date.parse(day + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(ms) || day.startsWith('0000-') ||
      new Date(ms).toISOString().slice(0, 10) !== day) throw new Error('native_progress_invalid_day');
  return ms;
}
const msPerDay = 86400000;
export const addProgressAmounts = (left: number, right: number) => Math.round((left + right) * 1000) / 1000;

export async function collectNativeProgressDays(
  start: string, end: string, read: (from: string, to: string) => Promise<unknown>,
): Promise<NativeProgressDay[]> {
  const from = timestamp(start);
  const to = timestamp(end);
  if (from > to) throw new Error('native_progress_invalid_day');
  const output: NativeProgressDay[] = [];
  const seen = new Set<string>();
  for (let cursor = from; cursor <= to; cursor += 366 * msPerDay) {
    const startDay = new Date(cursor).toISOString().slice(0, 10);
    const endDay = new Date(Math.min(to, cursor + 365 * msPerDay)).toISOString().slice(0, 10);
    const rows = await read(startDay, endDay);
    if (!Array.isArray(rows)) throw new Error('native_progress_invalid_response');
    for (const row of rows) {
      if (!row || typeof row.date !== 'string' || row.date < startDay || row.date > endDay ||
          seen.has(row.date) || !Number.isSafeInteger(row.entry_count) || row.entry_count <= 0) {
        throw new Error('native_progress_invalid_response');
      }
      timestamp(row.date);
      const value = (key: string) => {
        const input = row[key];
        if (typeof input !== 'string' || !/^\d+(?:\.\d{1,3})?$/.test(input) ||
            !Number.isSafeInteger(Math.round(Number(input) * 1000))) throw new Error('native_progress_invalid_amount');
        return Number(input);
      };
      output.push({date:row.date,entryCount:row.entry_count,calories:value('calories'),
        protein:value('protein'),fat:value('fat'),carbs:value('carbs')});
      seen.add(row.date);
    }
  }
  return output;
}

export async function readNativeProgressDays(ownerId: string, start: string, end: string): Promise<NativeProgressDay[]> {
  if (!nativeProgressReadEnabled) return [];
  const transport = nativeManualDiaryReadTransport(ownerId);
  return collectNativeProgressDays(start, end, async (from, to) => {
    const { data, error } = await transport.rpc('read_native_manual_diary_progress_v1', { p_from: from, p_to: to });
    if (error) throw error;
    return data;
  });
}
