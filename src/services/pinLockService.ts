const LEGACY_PIN_KEY = 'pin_lock_v1';
const PIN_UNLOCKED_SESSION_KEY = 'pin_lock_unlocked_v2';
const pinKey = (ownerId: string) => `pin_lock_v2_${ownerId}`;
const offerKey = (ownerId: string) => `pin_offer_skipped_v2_${ownerId}`;
const legacyConfirmedKey = (ownerId: string) => `pin_legacy_confirmed_v2_${ownerId}`;

type StoredPin = { salt: string; hash: string; createdAt: string };
export type PinRequirement = 'none' | 'pin' | 'email';

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

const randomSalt = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
const hashPinWithSalt = async (pin: string, salt: string) =>
  toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${pin}${salt}`))));

const readStoredPin = (key: string): StoredPin | null => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPin> | null;
    return parsed && typeof parsed.salt === 'string' && parsed.salt
      && typeof parsed.hash === 'string' && /^[a-f0-9]{64}$/.test(parsed.hash)
      ? { salt: parsed.salt, hash: parsed.hash, createdAt: parsed.createdAt || '' }
      : null;
  } catch {
    return null;
  }
};

const samePin = (a: StoredPin | null, b: StoredPin) => a?.salt === b.salt && a.hash === b.hash;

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
  const hash = await hashPinWithSalt(pin, salt);
  if (!isCurrent()) throw new Error('account_changed');
  localStorage.setItem(pinKey(ownerId), JSON.stringify({ salt, hash, createdAt: new Date().toISOString() }));
  markPinOfferSkipped(ownerId);
  markPinSessionUnlocked(ownerId, salt);
};

export const unlockPinSession = async (ownerId: string, pin: string, isCurrent: () => boolean): Promise<boolean> => {
  const stored = readStoredPin(pinKey(ownerId));
  if (!stored || !/^\d{4}$/.test(pin)) return false;
  const hash = await hashPinWithSalt(pin, stored.salt);
  if (hash !== stored.hash || !isCurrent() || !samePin(readStoredPin(pinKey(ownerId)), stored)) return false;
  markPinSessionUnlocked(ownerId, stored.salt);
  return true;
};

export const clearPinLock = (ownerId: string) => {
  localStorage.removeItem(pinKey(ownerId));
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
