import { Capacitor } from '@capacitor/core';
import { supabase } from '../lib/supabaseClient';

export const FREE_EXPORT_SECTIONS = [
  'profile', 'goals', 'food_diary', 'native_food_diary', 'native_personal_labels',
  'future_diary', 'day_water_and_notes', 'food_entry_notes', 'personal_foods',
  'favorite_products', 'favorite_recipes', 'recipes', 'recipe_ingredients', 'recipe_notes',
  'workout_days', 'workout_entries', 'planned_workouts', 'workout_day_notes', 'workout_entry_notes',
  'personal_exercises', 'measurements', 'measurement_history', 'progress_photo_metadata',
  'exercise_media_metadata', 'habits', 'habit_history', 'support_cases', 'support_messages',
] as const;
type ExportSectionName = typeof FREE_EXPORT_SECTIONS[number];
type Row = Record<string, unknown>;
type Status = 'ready' | 'unavailable' | 'error' | 'limit';
type ExportSection = { status: Status; rows: Row[] };

/** A snapshot of supported synchronized Free records, not an all-data or backup dump. */
export type FreeDataExport = {
  version: 1;
  scope: 'supported_free_server_records';
  status: 'ready' | 'partial';
  generatedAt: string;
  exclusions: readonly string[];
  sections: Record<ExportSectionName, ExportSection>;
};

const exclusions = [
  'Сами файлы фото/видео, включая фотографии прогресса, аватар и фото рецептов: здесь только отдельные сведения о медиа.',
  'Неотправленные черновики, локальные записи устройства и несинхронизированные заметки.',
  'Удалённые и служебные записи, резервные копии, журналы провайдера, технические идентификаторы и данные безопасности.',
  'Данные Premium, юридические документы и иные данные вне поддерживаемых разделов Free.',
] as const;

const isRow = (x: unknown): x is Row => x !== null && typeof x === 'object' && !Array.isArray(x);
const forbidden = new Set([
  'access_token','refresh_token','accessToken','refreshToken','password','pin','pin_hash',
  'session_id','sessionId','owner_id','user_id','id_user','created_by_user_id','ownerId',
  'storage_path','thumb_path','file_path','avatar_url','signed_url','signedUrl','idempotency_key',
  'service_role','api_key','apikey','admin_provenance_id','premium_provenance_id','assignee_id','actor_id',
]);

function assertSafeFields(value: unknown): void {
  if (Array.isArray(value)) {
    value.forEach(assertSafeFields);
  } else if (isRow(value)) {
    for (const [k,v] of Object.entries(value)) {
      if (forbidden.has(k)) throw new Error('invalid_export_response');
      assertSafeFields(v);
    }
  } else if (value !== null && typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
    throw new Error('invalid_export_response');
  }
}

export function parseOwnFreeDataExport(data: unknown, owner: string): FreeDataExport {
  if (!isRow(data) || data.version !== 1 || data.ownerId !== owner ||
      typeof data.generatedAt !== 'string' || !Number.isFinite(Date.parse(data.generatedAt)) ||
      (data.status !== 'ready' && data.status !== 'partial') || !isRow(data.sections)) {
    throw new Error('invalid_export_response');
  }
  if (Object.keys(data.sections).length !== FREE_EXPORT_SECTIONS.length) throw new Error('invalid_export_response');
  const sections = {} as Record<ExportSectionName, ExportSection>;
  let partial = false;
  for (const key of FREE_EXPORT_SECTIONS) {
    const section = data.sections[key];
    if (!isRow(section) || !['ready','unavailable','error','limit'].includes(String(section.status)) ||
        !Array.isArray(section.rows) || section.rows.length > 5000 || !section.rows.every(isRow) ||
        (section.status !== 'ready' && section.rows.length !== 0)) throw new Error('invalid_export_response');
    assertSafeFields(section.rows);
    sections[key] = { status: section.status as Status, rows: section.rows };
    partial ||= section.status !== 'ready';
  }
  if ((data.status === 'partial') !== partial) throw new Error('invalid_export_response');
  // Do not download the transport's account UUID or any unrecognized top-level field.
  return { version: 1, scope: 'supported_free_server_records', status: partial ? 'partial' : 'ready',
    generatedAt: data.generatedAt, exclusions, sections };
}

type ExportTransport = {
  verifyOwner(): Promise<string | null>;
  currentOwner(): Promise<string | null>;
  observeOwnerChange(cb: (owner: string | null) => void): () => void;
  read(signal: AbortSignal): Promise<unknown>;
};

export async function collectOwnFreeData(owner: string, transport: ExportTransport, signal: AbortSignal): Promise<FreeDataExport> {
  let changed = false;
  const unsubscribe = transport.observeOwnerChange(next => { if (next !== owner) changed = true; });
  const assertCurrent = async () => {
    if (signal.aborted || changed || await transport.currentOwner() !== owner || changed || signal.aborted) {
      throw new Error('export_session_changed');
    }
  };
  try {
    await assertCurrent();
    if (await transport.verifyOwner() !== owner) throw new Error('export_session_changed');
    await assertCurrent();
    const response = await transport.read(signal);
    await assertCurrent();
    if (await transport.verifyOwner() !== owner) throw new Error('export_session_changed');
    await assertCurrent();
    return parseOwnFreeDataExport(response,owner);
  } finally { unsubscribe(); }
}

export function supportsFreeDataDownload(): boolean {
  // Native Capacitor WebView has no approved file-save integration. It must not
  // report success for a click that Android may discard. Mobile browser works.
  return !Capacitor.isNativePlatform() && typeof document !== 'undefined' &&
    typeof URL.createObjectURL === 'function' && 'download' in document.createElement('a');
}

export async function requestOwnFreeData(owner: string, signal: AbortSignal): Promise<FreeDataExport> {
  const client = supabase;
  if (!client) throw new Error('export_unavailable');
  return collectOwnFreeData(owner, {
    async verifyOwner() {
      const { data,error } = await client.auth.getUser();
      return error ? null : data.user?.id ?? null;
    },
    async currentOwner() {
      const { data,error } = await client.auth.getSession();
      return error ? null : data.session?.user.id ?? null;
    },
    observeOwnerChange(cb) {
      const { data } = client.auth.onAuthStateChange((_event, session) => cb(session?.user.id ?? null));
      return () => data.subscription.unsubscribe();
    },
    async read(signal) {
      const { data,error } = await client.rpc('export_own_free_data_v1', {}).abortSignal(signal);
      if (error) throw new Error('export_unavailable');
      return data;
    },
  },signal);
}

export function downloadOwnFreeData(data: FreeDataExport): void {
  if (!supportsFreeDataDownload()) throw new Error('export_download_unavailable');
  const text = JSON.stringify(data,null,2);
  if (new Blob([text]).size > 16000000) throw new Error('export_limit');
  const blob = new Blob([text],{type:'application/json;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `POTOK-Free-${data.status === 'partial' ? 'partial-' : ''}${data.generatedAt.slice(0,10)}.json`;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  try { a.click(); } finally {
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url),1000);
  }
}
