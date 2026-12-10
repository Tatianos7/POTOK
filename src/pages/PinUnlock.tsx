import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import OtpCodeInput from '../components/OtpCodeInput';
import { useAuth } from '../context/AuthContext';
import Login, { type PinEmailRecovery } from './Login';
import {
  beginPinEmailRecovery,
  isPinLockEnabled,
  isPinSessionUnlocked,
  markPinSessionUnlocked,
  verifyPinLock,
} from '../services/pinLockService';

const PinUnlock = () => {
  const navigate = useNavigate();
  const { authStatus, user, logout } = useAuth();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const [recovery, setRecovery] = useState<PinEmailRecovery | null>(null);
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    if (authStatus === 'unauthenticated') {
      navigate('/auth?reason=session-expired', { replace: true });
      return;
    }
    if (authStatus === 'authenticated' && (!isPinLockEnabled() || isPinSessionUnlocked())) {
      navigate('/', { replace: true });
    }
  }, [authStatus, navigate]);

  const handleUnlock = async () => {
    setError('');
    if (!/^\d{4}$/.test(pin)) {
      setError('Введите PIN из 4 цифр.');
      return;
    }
    setIsChecking(true);
    try {
      const ok = await verifyPinLock(pin);
      if (!ok) {
        setError('Неверный PIN.');
        return;
      }
      markPinSessionUnlocked();
      navigate('/', { replace: true });
    } catch {
      setError('Не удалось проверить PIN. Попробуйте снова.');
    } finally {
      setIsChecking(false);
    }
  };

  const handleOtherSignIn = () => {
    setError('');
    if (authStatus !== 'authenticated' || !user?.email) {
      setError('Не найден email для восстановления этого аккаунта. Обратитесь в поддержку.');
      return;
    }
    const finish = beginPinEmailRecovery(user.id);
    if (!finish) return;
    setRecovery({ email: user.email, complete: finish, cancel: () => setRecovery(null) });
  };

  const handleSignOut = async () => {
    if (isSigningOut) return;
    setIsSigningOut(true);
    setError('');
    try {
      await logout();
      navigate('/auth', { replace: true });
    } catch {
      setError('Не удалось выйти. Проверьте соединение и повторите.');
    } finally {
      setIsSigningOut(false);
    }
  };

  if (recovery) return <Login recovery={recovery} />;

  return (
    <div className="min-h-screen flex items-center justify-center bg-white px-4">
      <div className="w-full max-w-md rounded-xl border border-gray-200 p-6 space-y-4">
        <h1 className="text-xl font-semibold text-gray-900">Введите PIN</h1>
        <p className="text-sm text-gray-600">Введите локальный PIN для доступа к приложению.</p>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
            {error}
          </div>
        )}

        <OtpCodeInput
          id="pinUnlock"
          value={pin}
          onChange={setPin}
          disabled={isChecking}
          label="PIN"
          placeholder="Введите 4 цифры"
          minLength={4}
          maxLength={4}
        />

        <div className="space-y-3">
          <button
            type="button"
            onClick={handleUnlock}
            disabled={isChecking}
            className="w-full bg-black text-white px-6 py-3 rounded-lg font-semibold hover:bg-gray-800 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isChecking ? 'Проверяем...' : 'Разблокировать'}
          </button>
          <button
            type="button"
            onClick={handleOtherSignIn}
            className="w-full border border-gray-300 text-gray-800 px-6 py-3 rounded-lg font-semibold hover:bg-gray-50 transition-colors"
          >
            Восстановить через email
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={isSigningOut}
            className="w-full border border-red-300 text-red-700 px-6 py-3 rounded-lg font-semibold hover:bg-red-50 transition-colors"
          >
            Выйти из аккаунта
          </button>
          <p className="text-center text-xs leading-5 text-gray-500">
            Забыли PIN? Подтвердите аккаунт кодом из письма.
          </p>
        </div>
      </div>
    </div>
  );
};

export default PinUnlock;
