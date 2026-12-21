import { canAccessPrivateDeviceCache } from './privateDeviceCache';
import type { CoachSettings, CoachVoiceSettings } from '../types/coachSettings';

export const DEFAULT_COACH_SETTINGS: CoachSettings = { coach_enabled: true, coach_mode: 'support' };
const DISABLED_COACH: CoachSettings = { coach_enabled: false, coach_mode: 'off' };
const DISABLED_VOICE: CoachVoiceSettings = { enabled: false, mode: 'off', style: 'calm', intensity: 'soft' };

let activeAccountId: string | null = null;
export function bindCoachPreferencesAccount(userId: string | null) {
  if (activeAccountId !== userId) confirmedInMemory.clear();
  activeAccountId = userId;
}

export function parseCoachSettings(value: unknown): CoachSettings | null {
  if (!value || typeof value !== 'object') return null;
  const { coach_enabled, coach_mode } = value as Partial<CoachSettings>;
  if (typeof coach_enabled !== 'boolean') return null;
  if (!coach_enabled || coach_mode === 'off') return { ...DISABLED_COACH };
  if (coach_mode === 'support' || coach_mode === 'on_request' || coach_mode === 'risk_only') {
    return { coach_enabled, coach_mode };
  }
  return null;
}

function readScoped(key: string, userId: string): unknown {
  try { return JSON.parse(localStorage.getItem(`${key}_${userId}`) ?? 'null'); }
  catch { return null; }
}

const confirmedKey = 'potok_coach_settings_confirmed_v1';
export function readConfirmedCoachSettings(userId: string): CoachSettings | null {
    if (!canAccessPrivateDeviceCache(userId)) return null;
  return confirmedInMemory.get(userId) ?? parseCoachSettings(readScoped(confirmedKey, userId));
}

const confirmedInMemory = new Map<string, CoachSettings>();
const writeRevisions = new Map<string, number>();
export function getCoachWriteRevision(userId: string): number {
  return writeRevisions.get(userId) ?? 0;
}
export function acknowledgeCoachWrite(userId: string, settings: CoachSettings) {
  writeRevisions.set(userId, getCoachWriteRevision(userId) + 1);
  cacheConfirmedCoachSettings(userId, settings);
}
export function cacheConfirmedCoachSettings(userId: string, settings: CoachSettings) {
    if (!canAccessPrivateDeviceCache(userId)) return;
  confirmedInMemory.set(userId, settings);
  try { localStorage.setItem(`${confirmedKey}_${userId}`, JSON.stringify(settings)); }
  catch { /* a successful server write remains confirmed without local storage */ }
}

export function getActiveCoachSettings(): CoachSettings {
  if (!activeAccountId) return DISABLED_COACH;
  return readConfirmedCoachSettings(activeAccountId) ?? DISABLED_COACH;
}

export function getActiveVoiceSettings(): CoachVoiceSettings {
  if (!activeAccountId) return DISABLED_VOICE;
  const value = readScoped('potok_voice_settings', activeAccountId) as Partial<CoachVoiceSettings> | null;
  if (!value || typeof value.enabled !== 'boolean' || !['off', 'risk_only', 'on_request', 'always'].includes(value.mode ?? '')
      || !['calm', 'supportive', 'motivational'].includes(value.style ?? '')
      || !['soft', 'neutral', 'leading'].includes(value.intensity ?? '')) return DISABLED_VOICE;
  return value as CoachVoiceSettings;
}
