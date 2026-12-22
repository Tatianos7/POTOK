import { Capacitor } from '@capacitor/core';
import { supabase } from '../lib/supabaseClient';
import { androidFreeParityEnabled, supportReleaseAccess } from './androidFreeParity';

const releaseAccess = supportReleaseAccess({ web: import.meta.env?.VITE_POTOK_SUPPORT_CASES,
  native: Capacitor.isNativePlatform(), androidParity: androidFreeParityEnabled });
export const supportCasesEnabled = releaseAccess.personal;
export const supportStaffEnabled = releaseAccess.staff;
export const supportEmail = 'potok_sup@mail.ru';
export const supportMailto = `mailto:${supportEmail}?subject=${encodeURIComponent('POTOK — обращение в поддержку')}`;
export type SupportLoginAttempt = { at: number; status: 'accepted' | 'limited' | 'failed' };
export function supportLoginMailto(attempt: SupportLoginAttempt | null) {
  if (!attempt) return supportMailto;
  const time = new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Moscow',
  }).format(attempt.at);
  const known = {
    accepted: 'Сервис принял запрос. Доставка письма не подтверждена.',
    limited: 'Сервис просит подождать перед повторным запросом.',
    failed: 'Приложение не смогло подтвердить отправку запроса.',
  };
  return supportMailto + '&body=' + encodeURIComponent(
    `Проблема со входом в POTOK.\nЗапрос кода: ${time} МСК.\n${known[attempt.status]}\n\nОпишите, что произошло (код из письма не указывайте):\n`,
  );
}
export const supportCategories = {
  login: 'Вход в аккаунт', barcode: 'Штрихкод', app: 'Сбой приложения', other: 'Другой вопрос',
} as const;
export type SupportCategory = keyof typeof supportCategories;
export const supportStatuses = {
  new: 'Новое', in_progress: 'В работе', waiting_user: 'Ждём ответа', closed: 'Закрыто',
} as const;
export type SupportStatus = keyof typeof supportStatuses;
export type SupportFilter = 'all' | SupportStatus;
export const barcodeStates = {
  not_read: 'Камера не прочитала штрихкод',
  not_found: 'Код прочитан, продукт не найден',
  submitted: 'Заявка на продукт уже отправлена',
} as const;
export type SupportDiagnostics = { barcodeState?: keyof typeof barcodeStates; appVersion?: string; errorCode?: string };
export type SupportCase = {
  id: string; category: SupportCategory; subject: string; status: SupportStatus;
  createdAt: string; updatedAt: string; assigneeCode: string | null;
};
export type SupportMessage = { id: string; author: 'user' | 'support'; text: string; at: string };
export type SupportEvent = {
  action: 'created' | 'replied' | 'assigned' | 'status_changed';
  at: string; actorCode: string | null; status: SupportStatus | null;
};
export type SupportPage = { items: SupportCase[]; hasMore: boolean };
export type SupportThread = {
  ticket: SupportCase; messages: SupportMessage[];
  diagnostics: SupportDiagnostics; events: SupportEvent[]; nextBefore: string | null;
};
type JsonRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is JsonRecord => Boolean(value && typeof value === 'object' && !Array.isArray(value));
export const isSupportId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const isText = (value: unknown): value is string => typeof value === 'string';
const isVersion = (value: unknown) => isText(value) && /^[0-9]{1,4}(\.[0-9]{1,4}){1,3}$/.test(value);
const isErrorCode = (value: unknown) => isText(value) && /^[A-Z][A-Z_]{1,30}(_[0-9]{1,4})?$/.test(value);
const date = (value: unknown) => isText(value) && Number.isFinite(Date.parse(value));
const isEnum = (options: object, value: unknown): value is string => isText(value) && Object.prototype.hasOwnProperty.call(options, value);
const isCase = (value: unknown): value is SupportCase => isRecord(value) && isSupportId(value.id) &&
  isEnum(supportCategories, value.category) && isText(value.subject) && isEnum(supportStatuses, value.status) &&
  date(value.createdAt) && date(value.updatedAt) && (value.assigneeCode === null || isText(value.assigneeCode));
const counter = (value: unknown): value is string => isText(value) && /^[1-9][0-9]{0,18}$/.test(value);
const isMessage = (v: unknown): v is SupportMessage => isRecord(v) && counter(v.id) &&
  (v.author === 'user' || v.author === 'support') && isText(v.text) && date(v.at);
const isEvent = (v: unknown): v is SupportEvent => isRecord(v) && isText(v.action) &&
  ['created', 'replied', 'assigned', 'status_changed'].includes(v.action) && date(v.at) &&
  (v.actorCode === null || isText(v.actorCode)) && (v.status === null || isEnum(supportStatuses, v.status));

export function makeSupportDiagnostics(category: SupportCategory, input: SupportDiagnostics): SupportDiagnostics {
  const clean: SupportDiagnostics = {};
  if (category === 'barcode' && isEnum(barcodeStates, input.barcodeState)) clean.barcodeState = input.barcodeState;
  if (category === 'app') {
    if (isVersion(input.appVersion)) clean.appVersion = input.appVersion;
    if (isErrorCode(input.errorCode)) clean.errorCode = input.errorCode;
  }
  return clean;
}

export class SupportRequestError extends Error {
  constructor(public readonly code: string) { super('Не удалось выполнить действие поддержки'); }
}
async function rpc(name: string, args: JsonRecord, signal?: AbortSignal): Promise<unknown> {
  if (!supportCasesEnabled || !supabase) throw new SupportRequestError('unavailable');
  const controller = signal ? null : new AbortController();
  const timeout = controller ? setTimeout(() => controller.abort(), 12000) : undefined;
  try {
    const { data, error } = await supabase.rpc(name, args).abortSignal(signal ?? controller!.signal);
    if (error) throw new SupportRequestError(error.code || 'unavailable');
    return data;
  } finally { clearTimeout(timeout); }
}
const invalid = () => new SupportRequestError('invalid_response');

export const supportCases = {
  async canStaff(signal?: AbortSignal) {
    if (!supportStaffEnabled) return false;
    return await rpc('support_can_staff_v1', {}, signal) === true;
  },
  async list(staff: boolean, status: SupportFilter, page: number, signal?: AbortSignal): Promise<SupportPage> {
    if (staff && !supportStaffEnabled) throw new SupportRequestError('unavailable');
    const data = await rpc('support_list_cases_v1', { p_staff: staff, p_status: status, p_page: page }, signal);
    if (!isRecord(data) || !Array.isArray(data.items) || !data.items.every(isCase) || typeof data.hasMore !== 'boolean') throw invalid();
    return { items: data.items, hasMore: data.hasMore };
  },
  async get(id: string, staff: boolean, before: string | null, signal?: AbortSignal): Promise<SupportThread> {
    if (staff && !supportStaffEnabled) throw new SupportRequestError('unavailable');
    const data = await rpc('support_get_case_v1', { p_case_id: id, p_staff: staff, p_before: before }, signal);
    if (!isRecord(data) || !isCase(data.ticket) || data.ticket.id !== id || !Array.isArray(data.messages) ||
      !data.messages.every(isMessage) || !Array.isArray(data.events) || !data.events.every(isEvent) ||
      !isRecord(data.diagnostics) || (data.nextBefore !== null && !counter(data.nextBefore))) throw invalid();
    return {
      ticket: data.ticket, messages: data.messages, diagnostics: makeSupportDiagnostics(data.ticket.category, data.diagnostics),
      events: staff ? data.events : [], nextBefore: data.nextBefore,
    };
  },
  async create(category: SupportCategory, subject: string, message: string, diagnostics: SupportDiagnostics) {
    const data = await rpc('support_create_case_v1', {
      p_category: category, p_subject: subject.trim(), p_message: message.trim(),
      p_diagnostics: makeSupportDiagnostics(category, diagnostics),
    });
    if (!isSupportId(data)) throw invalid();
    return data;
  },
  async reply(id: string, staff: boolean, message: string) {
    if (staff && !supportStaffEnabled) throw new SupportRequestError('unavailable');
    await rpc('support_reply_v1', { p_case_id: id, p_staff: staff, p_message: message.trim() });
  },
  async setStatus(id: string, status: SupportStatus) {
    if (!supportStaffEnabled) throw new SupportRequestError('unavailable');
    await rpc('support_set_status_v1', { p_case_id: id, p_status: status });
  },
};
