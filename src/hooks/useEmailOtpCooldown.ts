import { useEffect, useState } from 'react';
import { EMAIL_OTP_COOLDOWN_KEY, readEmailOtpCooldownUntil, remainingEmailOtpSeconds } from '../utils/emailOtpCooldown';

export function useEmailOtpCooldown() {
  const [until, setUntil] = useState(readEmailOtpCooldownUntil);
  const [now, setNow] = useState(Date.now);
  const seconds = remainingEmailOtpSeconds(until, now);

  useEffect(() => {
    if (!seconds) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [seconds > 0]);

  const start = (duration: number) => {
    const time = Date.now();
    const next = Math.max(readEmailOtpCooldownUntil(), time + duration * 1000);
    try { sessionStorage.setItem(EMAIL_OTP_COOLDOWN_KEY, String(next)); } catch { /* current view still enforces the delay */ }
    setNow(time);
    setUntil(next);
  };
  return { seconds, start };
}
