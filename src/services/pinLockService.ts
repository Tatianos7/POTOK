import { canAccessPrivateDeviceCache } from './privateDeviceCache';
const LEGACY_PIN_KEY = 'pin_lock_v1';
const PIN_UNLOCKED_SESSION_KEY = 'pin_lock_unlocked_v2';
const pinKey = (ownerId: string) => `pin_lock_v2_${ownerId}`;
const offerKey = (ownerId: string) => `pin_offer_skipped_v2_${ownerId}`;
const legacyConfirmedKey = (ownerId: string) => `pin_legacy_confirmed_v2_${ownerId}`;
const attemptsKey = (ownerId: string) => `pin_attempts_v3_${ownerId}`;
const KDF_ITERATIONS = 600_000;
const FIRST_LOCK_AFTER = 5;
const MAX_LOCK_MS = 15 * 60 * 1000;
const checkingAccounts = new Set<string>();

type StoredPin = { salt: string; hash: string; createdAt: string; version?: 3 };
type PinAttempts = { salt: string; failed: number; blockedUntil: number };

export type PinRequirement = 'none' | 'pin' | 'email';

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

const randomSalt = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
const legacyHashPin = async (pin: string, salt: string) =>
  toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${pin}${salt}`))));

const derivePin = async (pin: string, salt: string) => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  return toHex(new Uint8Array(await crypto.subtle.deriveBits({
    name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: KDF_ITERATIONS, hash: 'SHA-256',
  }, key, 256)));
};

const readStoredPin = (key: string): StoredPin | null => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPin> | null;
    return parsed && typeof parsed.salt === 'string' && parsed.salt
      && typeof parsed.hash === 'string' && /^[a-f0-9]{64}$/.test(parsed.hash)
      && (parsed.version === undefined || parsed.version === 3)
      ? { salt: parsed.salt, hash: parsed.hash, version: parsed.version, createdAt: parsed.createdAt || '' }
      : null;
  } catch {
    return null;
  }
};

const samePin = (a: StoredPin | null, b: StoredPin) => a?.salt === b.salt && a.hash === b.hash && a.version === b.version;

export const isPinLockEnabled = (ownerId?: string | null): boolean =>
  Boolean(ownerId && readStoredPin(pinKey(ownerId)));

export function getPinRequirement(ownerId?: string | null): PinRequirement {
  if (!ownerId) return 'none';
  if (isPinLockEnabled(ownerId)) return 'pin';
  const legacy = readStoredPin(LEGACY_PIN_KEY);
  if (legacy && localStorage.getItem(legacyConfirmedKey(ownerId)) !== legacy.salt) return 'email';
  return 'none';
}

export const isPinSessionUnlocked = (ownerId?: string | null): boolean => {
  if (!ownerId) return false;
  const stored = readStoredPin(pinKey(ownerId));
  return Boolean(stored && sessionStorage.getItem(PIN_UNLOCKED_SESSION_KEY) === JSON.stringify([ownerId, stored.salt]));
};

const markPinSessionUnlocked = (ownerId: string, salt: string) => {
  sessionStorage.setItem(PIN_UNLOCKED_SESSION_KEY, JSON.stringify([ownerId, salt]));
};

export const clearPinSessionUnlocked = () => sessionStorage.removeItem(PIN_UNLOCKED_SESSION_KEY);

export const setupPinLock = async (ownerId: string, pin: string, isCurrent: () => boolean): Promise<void> => {
  if (!ownerId || !/^\d{4}$/.test(pin)) throw new Error('invalid_pin');
  const salt = randomSalt();
  const hash = await derivePin(pin, salt);
  if (!isCurrent() || !canAccessPrivateDeviceCache(ownerId)) throw new Error('account_changed');
  localStorage.setItem(pinKey(ownerId), JSON.stringify({ version: 3, salt, hash, createdAt: new Date().toISOString() }));
  localStorage.removeItem(attemptsKey(ownerId));
  markPinOfferSkipped(ownerId);
  markPinSessionUnlocked(ownerId, salt);
};

const readPinAttempts = (ownerId: string, stored: StoredPin): PinAttempts => {
  const raw = localStorage.getItem(attemptsKey(ownerId));
  if (raw) {
    try {
      const row = JSON.parse(raw) as Partial<PinAttempts>;
      if (row.salt === stored.salt && Number.isSafeInteger(row.failed) && row.failed! >= 0 &&
          Number.isFinite(row.blockedUntil) && row.blockedUntil! >= 0) {
        return { salt: stored.salt, failed: row.failed!, blockedUntil: row.blockedUntil! };
      }
    } catch { /* malformed records have no valid counter */ }
  }
  return { salt: stored.salt, failed: 0, blockedUntil: 0 };
};

export const getPinRetryAfterSeconds = (ownerId: string, now = Date.now()): number => {
  const stored = readStoredPin(pinKey(ownerId));
  if (!stored) return 0;
  return Math.max(0, Math.ceil((readPinAttempts(ownerId, stored).blockedUntil - now) / 1000));
};

async function checkPin(ownerId: string, pin: string, isCurrent: () => boolean): Promise<boolean> {
  const stored = readStoredPin(pinKey(ownerId));
  if (!stored || !/^\d{4}$/.test(pin) || !isCurrent() || !canAccessPrivateDeviceCache(ownerId)) return false;
  const now = Date.now();
  const previous = readPinAttempts(ownerId, stored);
  if (previous.blockedUntil > now) return false;
  // Charge the attempt before async hashing, so reload or closing the page cannot reset it.
  const failed = Math.min(previous.failed + 1, 100);
  const penalty = failed >= FIRST_LOCK_AFTER
    ? Math.min(MAX_LOCK_MS, 30_000 * 2 ** (failed - FIRST_LOCK_AFTER)) : 0;
  localStorage.setItem(attemptsKey(ownerId), JSON.stringify({
    salt: stored.salt, failed, blockedUntil: now + penalty,
  } satisfies PinAttempts));
  const hash = stored.version === 3 ? await derivePin(pin, stored.salt) : await legacyHashPin(pin, stored.salt);
  if (hash !== stored.hash || !isCurrent() || !canAccessPrivateDeviceCache(ownerId) || !samePin(readStoredPin(pinKey(ownerId)), stored)) return false;

  // Upgrade a valid owner-bound legacy PIN only after its successful verification.
  let currentSalt = stored.salt;
  if (stored.version !== 3) {
    currentSalt = randomSalt();
    const upgradedHash = await derivePin(pin, currentSalt);
    if (!isCurrent() || !canAccessPrivateDeviceCache(ownerId) || !samePin(readStoredPin(pinKey(ownerId)), stored)) return false;
    localStorage.setItem(pinKey(ownerId), JSON.stringify({
      version: 3, salt: currentSalt, hash: upgradedHash, createdAt: stored.createdAt,
    } satisfies StoredPin));
  }
  localStorage.removeItem(attemptsKey(ownerId));
  markPinSessionUnlocked(ownerId, currentSalt);
  return true;
}

export const unlockPinSession = async (ownerId: string, pin: string, isCurrent: () => boolean): Promise<boolean> => {
  if (checkingAccounts.has(ownerId)) return false;
  checkingAccounts.add(ownerId);
  try {
    // Web Locks serialize attempts across tabs where supported; persisted count remains
    // authoritative even across page reloads. This is a local UI lock, not encryption.
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (locks) return await locks.request(`potok-pin-check-${ownerId}`, () => checkPin(ownerId, pin, isCurrent));
    return await checkPin(ownerId, pin, isCurrent);
  } finally {
    checkingAccounts.delete(ownerId);
  }
};

export const clearPinLock = (ownerId: string) => {
  localStorage.removeItem(pinKey(ownerId));
  localStorage.removeItem(attemptsKey(ownerId));
  clearPinSessionUnlocked();
};

/** Only call after a fresh server-confirmed email OTP for this account.
 * An unowned legacy PIN is never accepted for or assigned to any account. */
export const acknowledgeLegacyPinAfterEmail = (verifiedOwnerId: string) => {
  const legacy = readStoredPin(LEGACY_PIN_KEY);
  if (verifiedOwnerId && legacy) localStorage.setItem(legacyConfirmedKey(verifiedOwnerId), legacy.salt);
};

export const beginPinEmailRecovery = (ownerId: string): ((verifiedUserId: string) => boolean) | null => {
  const requirement = getPinRequirement(ownerId);
  const key = requirement === 'email' ? LEGACY_PIN_KEY : pinKey(ownerId);
  const expected = readStoredPin(key);
  if (!ownerId || requirement === 'none' || !expected) return null;
  let completed = false;
  return (verifiedUserId) => {
    if (completed || verifiedUserId !== ownerId || getPinRequirement(ownerId) !== requirement ||
        !samePin(readStoredPin(key), expected)) return false;
    acknowledgeLegacyPinAfterEmail(verifiedUserId);
    clearPinLock(ownerId);
    localStorage.removeItem(offerKey(ownerId));
    completed = true;
    return true;
  };
};

export const isPinOfferSkipped = (ownerId?: string | null): boolean =>
  Boolean(ownerId && localStorage.getItem(offerKey(ownerId)) === 'true');
export const markPinOfferSkipped = (ownerId: string) => localStorage.setItem(offerKey(ownerId), 'true');

export const getPostLoginRoute = (ownerId?: string | null): '/pin/offer' | '/' =>
  ownerId && getPinRequirement(ownerId) === 'none' && !isPinOfferSkipped(ownerId) ? '/pin/offer' : '/';
