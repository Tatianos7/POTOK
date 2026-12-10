import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useEmailOtpCooldown } from '../hooks/useEmailOtpCooldown';
import { EMAIL_OTP_DEFAULT_SECONDS, EMAIL_OTP_RATE_LIMIT_SECONDS } from '../utils/emailOtpCooldown';

const Register = () => {
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    middleName: '',
    contact: '',
    otpCode: '',
  });
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const { register, verifyOtp, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const { seconds, start: startCooldown } = useEmailOtpCooldown();
  const { setThemeExplicit } = useTheme();

  // Принудительно устанавливаем светлую тему для неавторизованных пользователей
  useEffect(() => {
    setThemeExplicit('light');
  }, [setThemeExplicit]);

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/');
    }
  }, [isAuthenticated, navigate]);

  const handleChange = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const value = e.target.value;
    setForm((prev) => ({ ...prev, [field]: value, ...(field === 'contact' ? { otpCode: '' } : {}) }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setStatus('');
    setIsLoading(true);

    const contactValue = form.contact.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactValue)) {
      setError('Введите корректный email.');
      setIsLoading(false);
      return;
    }
    if (!form.otpCode && seconds > 0) {
      setIsLoading(false);
      return;
    }

    try {
      if (!form.otpCode) {
        await register({
          firstName: form.firstName,
          lastName: form.lastName || undefined,
          middleName: form.middleName || undefined,
          contact: contactValue,
        });
        startCooldown(EMAIL_OTP_DEFAULT_SECONDS);
        setStatus('Мы отправили код на email. Введите код из письма.');
      } else {
        await verifyOtp({ identifier: contactValue, token: form.otpCode });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ошибка регистрации';
      if (!form.otpCode && /too many|rate limit/i.test(message)) startCooldown(EMAIL_OTP_RATE_LIMIT_SECONDS);
      setError(message);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 w-full min-w-[320px]">
      <div className="container-responsive w-full flex justify-center">
        <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-gray-900 mb-2">ПОТОК</h1>
          <p className="text-gray-600">Создайте новый аккаунт</p>
        </div>

          <form onSubmit={handleSubmit} className="bg-white rounded-xl shadow-md p-6 space-y-4">
          {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
              {error}
            </div>
          )}
          {status && (
            <div className="bg-green-50 border border-green-200 text-green-700 px-4 py-3 rounded-lg text-sm">
              {status}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4">
          <div>
              <label htmlFor="firstName" className="block text-sm font-medium text-gray-700 mb-1">
                Имя <span className="text-red-500">*</span>
            </label>
            <input
                id="firstName"
              type="text"
                value={form.firstName}
                onChange={handleChange('firstName')}
              required
                className="input-field text-gray-900"
                placeholder="Иван"
              />
            </div>

            <div>
              <label htmlFor="lastName" className="block text-sm font-medium text-gray-700 mb-1">
                Фамилия
              </label>
              <input
                id="lastName"
                type="text"
                value={form.lastName}
                onChange={handleChange('lastName')}
                className="input-field text-gray-900"
                placeholder="Иванов"
            />
          </div>

          <div>
              <label htmlFor="middleName" className="block text-sm font-medium text-gray-700 mb-1">
                Отчество
            </label>
            <input
                id="middleName"
                type="text"
                value={form.middleName}
                onChange={handleChange('middleName')}
                className="input-field text-gray-900"
                placeholder="Иванович"
            />
          </div>

          <div>
              <label htmlFor="contact" className="block text-sm font-medium text-gray-700 mb-1">
                Email <span className="text-red-500">*</span>
            </label>
            <input
                id="contact"
                type="email"
                autoComplete="email"
                value={form.contact}
                onChange={handleChange('contact')}
              required
                className="input-field text-gray-900"
                placeholder="your@email.com"
            />
          </div>

          {form.contact.trim().length > 0 && (
            <div>
              <label htmlFor="otpCode" className="block text-sm font-medium text-gray-700 mb-1">
                Код из письма
              </label>
              <input
                id="otpCode"
                type="text"
                value={form.otpCode}
                onChange={handleChange('otpCode')}
                className="input-field text-gray-900"
                placeholder="123456"
              />
            </div>
          )}
          </div>

          <button
            type="submit"
            disabled={isLoading || (!form.otpCode && seconds > 0)}
            className="btn-primary w-full min-[768px]:button-limited"
          >
            {isLoading ? 'Отправка...' : form.otpCode ? 'Подтвердить' : seconds > 0 ? `Повтор через ${seconds} с` : 'Получить код'}
          </button>

          <div className="text-center text-sm text-gray-600">
            Уже есть аккаунт?{' '}
            <Link to="/login" className="text-primary-600 font-semibold hover:underline">
              Войти
            </Link>
          </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export default Register;
