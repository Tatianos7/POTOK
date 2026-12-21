import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { supabase } from '../lib/supabaseClient';
import OtpCodeInput from '../components/OtpCodeInput';
import { acknowledgeLegacyPinAfterEmail, getPostLoginRoute } from '../services/pinLockService';
import { getAuthCallbackRedirectUrl } from '../utils/authRedirect';
import { supportCasesEnabled, supportLoginMailto, type SupportLoginAttempt } from '../services/supportCasesService';
import { useEmailOtpCooldown } from '../hooks/useEmailOtpCooldown';
import { EMAIL_OTP_DEFAULT_SECONDS, EMAIL_OTP_RATE_LIMIT_SECONDS } from '../utils/emailOtpCooldown';

const EMAIL_OTP_AWAITING_KEY = 'email_otp_awaiting_v1';
const isEmailOtpAwaiting = (value: string): boolean => {
  try { return sessionStorage.getItem(EMAIL_OTP_AWAITING_KEY) === value; } catch { return false; }
};
const persistEmailOtpAwaiting = (value: string | null) => {
  try {
    if (value) sessionStorage.setItem(EMAIL_OTP_AWAITING_KEY, value);
    else sessionStorage.removeItem(EMAIL_OTP_AWAITING_KEY);
  } catch { /* code entry remains available for the current view */ }
};

const formatCooldown = (seconds: number): string =>
  `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

const isRateLimitError = (error: { status?: number; code?: string; message?: string }): boolean =>
  error.status === 429 || /over_.*rate_limit|429/.test(error.code ?? '') ||
  /too many|rate limit/i.test(error.message ?? '');

export interface PinEmailRecovery {
  email: string;
  complete: (verifiedUserId: string) => boolean;
  cancel: () => void;
}

const Login = ({ recovery }: { recovery?: PinEmailRecovery } = {}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, user, logoutWarning } = useAuth();
  const { setThemeExplicit } = useTheme();
  const [email, setEmail] = useState(recovery?.email ?? '');
  const [supportAttempt, setSupportAttempt] = useState<SupportLoginAttempt | null>(null);
  const [emailCode, setEmailCode] = useState('');
  const [emailStatus, setEmailStatus] = useState('');
  const [emailError, setEmailError] = useState('');
  const [emailIsSending, setEmailIsSending] = useState(false);
  const [emailIsVerifying, setEmailIsVerifying] = useState(false);
  const [codeSentTo, setCodeSentTo] = useState('');
  const { seconds: emailResendIn, start: startCooldown } = useEmailOtpCooldown();
  const mounted = useRef(false);
  const busy = useRef(false);

  const normalizedEmail = email.trim().toLowerCase();
  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail);
  const isEmailCodeValid = emailCode.length >= 1;
  const emailIsCodeStep = isEmailValid && (codeSentTo === normalizedEmail || isEmailOtpAwaiting(normalizedEmail));
  const sessionNotice = new URLSearchParams(location.search).get('reason') === 'session-expired';

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => { if (!recovery) setThemeExplicit('light'); }, [recovery, setThemeExplicit]);
  useEffect(() => {
    if (isAuthenticated && !recovery && !emailIsVerifying) navigate(getPostLoginRoute(user?.id), { replace: true });
  }, [isAuthenticated, navigate, recovery, emailIsVerifying, user?.id]);

  const handleSendEmailCode = async () => {
    if (busy.current || emailResendIn > 0) return;
    setEmailError('');
    setEmailStatus('');
    if (!isEmailValid) { setEmailError('Введите корректный email.'); return; }
    if (!supabase) { setEmailError('Сервис авторизации временно недоступен.'); return; }
    busy.current = true;
    setEmailIsSending(true);
    const attemptedAt = Date.now();
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: normalizedEmail,
        options: { shouldCreateUser: !recovery, emailRedirectTo: getAuthCallbackRedirectUrl() },
      });
      if (mounted.current) setSupportAttempt({ at: attemptedAt, status: error ? isRateLimitError(error) ? 'limited' : 'failed' : 'accepted' });
      if (error && !isRateLimitError(error)) {
        if (mounted.current) setEmailError('Не удалось отправить код. Попробуйте ещё раз.');
        return;
      }
      startCooldown(error ? EMAIL_OTP_RATE_LIMIT_SECONDS : EMAIL_OTP_DEFAULT_SECONDS);
      // A server rate-limit can mean a message is already on its way.
      persistEmailOtpAwaiting(normalizedEmail);
      if (!mounted.current) return;
      setCodeSentTo(normalizedEmail);
      setEmailStatus(error
        ? 'Если код уже пришёл, введите его ниже. Повторно запросить код можно после паузы.'
        : 'Мы отправили код на email. Введите код из письма.');
    } catch {
      if (mounted.current) {
        setSupportAttempt({ at: attemptedAt, status: 'failed' });
        setEmailError('Не удалось отправить код. Проверьте соединение и попробуйте снова.');
      }
    } finally {
      busy.current = false;
      if (mounted.current) setEmailIsSending(false);
    }
  };

  const handleVerifyEmailCode = async () => {
    if (busy.current || !supabase || !isEmailValid || !emailIsCodeStep || !isEmailCodeValid) return;
    busy.current = true;
    setEmailError('');
    setEmailStatus('');
    setEmailIsVerifying(true);
    try {
      const { data: verified, error } = await supabase.auth.verifyOtp({
        email: normalizedEmail,
        token: emailCode,
        type: 'email',
      });
      if (error || !verified.session) {
        if (mounted.current) setEmailError(error && /expired|invalid|otp_expired/i.test(`${error.code} ${error.message}`)
          ? 'Код неверный или истёк. Запросите новый код.'
          : 'Не удалось подтвердить код. Попробуйте ещё раз.');
        return;
      }
      if (recovery && (!mounted.current || !recovery.complete(verified.session.user.id))) {
        if (mounted.current) setEmailError('Не удалось восстановить PIN для этого аккаунта. Начните восстановление заново.');
        return;
      }
      if (!recovery) acknowledgeLegacyPinAfterEmail(verified.session.user.id);
      persistEmailOtpAwaiting(null);
      if (mounted.current) navigate(getPostLoginRoute(verified.session.user.id), { replace: true });
    } catch {
      if (mounted.current) setEmailError('Не удалось выполнить вход. Проверьте соединение и попробуйте снова.');
    } finally {
      busy.current = false;
      if (mounted.current) setEmailIsVerifying(false);
    }
  };

  const primary = 'w-full min-[768px]:button-limited bg-black text-white px-6 py-3 rounded-lg font-semibold hover:bg-gray-800 disabled:opacity-50 disabled:cursor-not-allowed';
  const secondary = 'w-full border border-gray-300 text-gray-800 px-6 py-3 rounded-lg font-semibold hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed';
  return (
    <div className="min-h-screen flex items-center justify-center bg-white w-full min-w-[320px]">
      <div className="container-responsive w-full flex justify-center">
        <div className="w-full max-w-md">
          <div className="text-center mb-8">
            <h1 className="text-3xl font-bold text-gray-900 mb-2">{recovery ? 'Восстановление PIN' : 'ПОТОК'}</h1>
            <p className="text-gray-600">{recovery ? 'Подтвердите аккаунт кодом из письма, чтобы настроить новый PIN.' : 'Вход в аккаунт'}</p>
          </div>
          <div className="bg-white rounded-xl p-6 space-y-4">
            {sessionNotice && !logoutWarning && !recovery && <p role="status" className="bg-yellow-50 text-yellow-800 px-4 py-3 rounded-lg text-sm">Сессия истекла. Войдите снова.</p>}
            {logoutWarning && !recovery && <p role="alert" className="bg-yellow-50 text-yellow-800 px-4 py-3 rounded-lg text-sm">При выходе на этом устройстве сервер не подтвердил завершение сессии. Возможные несинхронизированные данные могут остаться на устройстве. Для защиты аккаунта войдите с доверенного устройства и выполните выход со всех устройств.</p>}
            {emailError && <p role="alert" className="bg-red-50 text-red-700 px-4 py-3 rounded-lg text-sm">{emailError}</p>}
            {emailStatus && <p role="status" className="bg-green-50 text-green-700 px-4 py-3 rounded-lg text-sm">{emailStatus}</p>}
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">Email</label>
              <input id="email" type="email" autoComplete="email" value={email} readOnly={Boolean(recovery)}
                disabled={emailIsSending || emailIsVerifying}
                onChange={(e) => { setEmail(e.target.value); setSupportAttempt(null); setEmailCode(''); setEmailError(''); setEmailStatus(''); }}
                className="input-field" placeholder="you@example.com" />
            </div>
            {emailIsCodeStep && (
              <OtpCodeInput id="otpCodeEmail" value={emailCode} onChange={(value) => { setEmailCode(value); setEmailError(''); }}
                disabled={emailIsVerifying || emailIsSending} label="Код из письма" placeholder="Введите код" minLength={1} maxLength={12} />
            )}
            {emailIsCodeStep && <button type="button" className={primary} onClick={handleVerifyEmailCode}
              disabled={emailIsVerifying || emailIsSending || !isEmailCodeValid}>{emailIsVerifying ? 'Проверяем…' : recovery ? 'Подтвердить код' : 'Войти'}</button>}
            <button type="button" className={emailIsCodeStep ? secondary : primary} onClick={handleSendEmailCode}
              disabled={emailResendIn > 0 || emailIsSending || emailIsVerifying}>
              {emailIsSending ? 'Отправка...' : emailResendIn > 0
                ? `Получить код повторно через ${formatCooldown(emailResendIn)}`
                : emailIsCodeStep ? 'Получить код повторно' : 'Получить код'}
            </button>
            {supportCasesEnabled && !recovery && <a className="block min-h-11 pt-2 text-center text-sm text-gray-700 underline" href={supportLoginMailto(supportAttempt)}>Не приходит код? Написать в поддержку</a>}
            {recovery && <button type="button" className={secondary} disabled={emailIsVerifying || emailIsSending} onClick={recovery.cancel}>Назад к PIN</button>}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Login;
