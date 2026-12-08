import type { DailyMeals } from '../types';

export const metadataFields = ['water', 'breakfast', 'lunch', 'dinner', 'snack'] as const;
export type MetadataField = typeof metadataFields[number];
export type MetadataValue = number | string | null;
export type MetadataCell = { value: MetadataValue; revision: number };
export type DayMetadata = Partial<Record<MetadataField, MetadataCell>>;

export function parseMetadataCell(field: MetadataField, data: unknown): MetadataCell {
  if (!data || typeof data !== 'object') throw new Error('diary_metadata_invalid_response');
  const { value, revision } = data as Partial<MetadataCell>;
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision <= 0 ||
      (field === 'water'
        ? typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0
        : value !== null && (typeof value !== 'string' || value.length === 0))) {
    throw new Error('diary_metadata_invalid_response');
  }
  return { value: value as MetadataValue, revision };
}

export function parseDayMetadata(data: unknown): DayMetadata {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('diary_metadata_invalid_response');
  const cells: DayMetadata = {};
  for (const field of metadataFields) {
    if (Object.prototype.hasOwnProperty.call(data, field)) cells[field] = parseMetadataCell(field, (data as Record<string, unknown>)[field]);
  }
  return cells;
}

export function applyDayMetadata(day: DailyMeals, cells: DayMetadata): void {
  for (const field of metadataFields) {
    const cell = cells[field];
    if (!cell) continue;
    if (field === 'water') day.water = cell.value as number;
    else day.notes = { ...day.notes, [field]: cell.value as string | null };
  }
}

export function legacyMetadata(day: DailyMeals | null): Partial<Record<MetadataField, MetadataValue>> {
  if (!day) return {};
  const legacy: Partial<Record<MetadataField, MetadataValue>> = {};
  for (const field of metadataFields) {
    if (field === 'water') {
      if (Number.isSafeInteger(day.water) && day.water > 0 && day.water <= 999999999) legacy.water = day.water;
    } else {
      const note = day.notes?.[field]?.trim();
      if (note && note.length <= 10000) legacy[field] = note;
    }
  }
  return legacy;
}
