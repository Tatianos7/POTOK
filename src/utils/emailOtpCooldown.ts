export const EMAIL_OTP_COOLDOWN_KEY = 'otp_cooldown_until_v1';
export const EMAIL_OTP_DEFAULT_SECONDS = 60;
export const EMAIL_OTP_RATE_LIMIT_SECONDS = 90;

export function readEmailOtpCooldownUntil(storage: Pick<Storage, 'getItem'> = sessionStorage): number {
  try {
    const value = Number(storage.getItem(EMAIL_OTP_COOLDOWN_KEY));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function remainingEmailOtpSeconds(until: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((until - now) / 1000));
}
