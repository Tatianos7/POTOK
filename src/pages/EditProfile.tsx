import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { X } from 'lucide-react';
import { PROFILE_MAX_AGE, validateProfileFieldPatch } from '../utils/profileFieldValidation';
import { currentProfileDate, parseProfileBirthDate } from '../utils/profileBirthDate';
import type { ProfileDetailsPatch } from '../services/profileService';

const EditProfile = () => {
  const { user } = useAuth();
  return <EditProfileScreen key={user?.id ?? 'signed-out'} />;
};

const EditProfileScreen = () => {
  const { user, updateProfile } = useAuth();
  const { theme } = useTheme();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    firstName: user?.profile.firstName || '',
    lastName: user?.profile.lastName || '',
    middleName: user?.profile.middleName || '',
    birthDate: user?.profile.birthDate || '',
    age: user?.profile.birthDate ? calculateAge(user.profile.birthDate) : user?.profile.age?.toString() ?? '',
    exerciseVisualSex: (user?.profile.exerciseVisualSex ?? '') as string,
    goal: user?.profile.goal || '',
    email: user?.profile.email || '',
    phone: user?.profile.phone || user?.phone || '',
  });
  const [status, setStatus] = useState('');
  const editedFields = useRef(new Set<keyof typeof form>());
  const formOwner = useRef(user?.id);
  const saving = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [deleteRequestNotice, setDeleteRequestNotice] = useState('');
  const birthInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) {
      navigate('/login');
      return;
    }
    
    if (formOwner.current !== user.id) {
      editedFields.current.clear();
      formOwner.current = user.id;
    }
    if (editedFields.current.size) return;
    // Инициализируем форму с данными пользователя
    if (user.profile) {
      const initialAge = user.profile.birthDate ? calculateAge(user.profile.birthDate) : user.profile.age?.toString() ?? '';
      
      setForm({
        firstName: user.profile.firstName || '',
        lastName: user.profile.lastName || '',
        middleName: user.profile.middleName || '',
        birthDate: user.profile.birthDate || '',
        age: initialAge,
        exerciseVisualSex: user.profile.exerciseVisualSex ?? '',
        goal: user.profile.goal || '',
        email: user.profile.email || '',
        phone: user.profile.phone || user.phone || '',
      });
    }
  }, [user, navigate]);

  function calculateAge(birthDate: string) {
    const parsed = parseProfileBirthDate(birthDate);
    return parsed ? String(parsed.age) : '';
  }

  const handleChange =
    (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
      const value = e.target.value;
      editedFields.current.add(field);
      if (field === 'birthDate') editedFields.current.add('age');
      setForm((prev) => {
        if (field === 'birthDate') {
          const calculatedAge = calculateAge(value);
          return { ...prev, birthDate: value, age: calculatedAge };
        }
        return { ...prev, [field]: value };
      });
    };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || saving.current) return;
    saving.current = true;
    setStatus('');
    setError('');
    setIsSaving(true);
    try {
      const patch: ProfileDetailsPatch = {};
      for (const field of editedFields.current) {
        if (field === 'age') patch.age = form.age ? Number(form.age) : null;
        else if (field === 'exerciseVisualSex') {
          if (!['','female','male'].includes(form.exerciseVisualSex)) throw new Error('Выберите вариант иллюстраций.');
          patch.exerciseVisualSex = form.exerciseVisualSex === 'female' || form.exerciseVisualSex === 'male' ? form.exerciseVisualSex : null;
        }
        else patch[field] = form[field].trim() || null;
      }
      if (editedFields.current.has('firstName') && !form.firstName.trim()) throw new Error('Укажите имя.');
      if ('age' in patch && form.birthDate && patch.birthDate === undefined) {
        validateProfileFieldPatch({ ...patch, birthDate: form.birthDate });
      } else {
        validateProfileFieldPatch(patch);
      }
      const result = await updateProfile(patch);
      if (!mounted.current || formOwner.current !== user.id) return;
      if (result === 'pending') {
        setStatus('Изменения сохранены на устройстве, но ещё не синхронизированы. Можно повторить сохранение.');
      } else {
        navigate('/profile');
      }
    } catch (err) {
      if (mounted.current) setError(err instanceof Error ? err.message : 'Не удалось сохранить изменения');
    } finally {
      saving.current = false;
      if (mounted.current) setIsSaving(false);
    }
  };

  const handleBack = () => navigate('/profile');

  const fieldClasses = 'input-field rounded-[13px] bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-white placeholder:text-gray-500 dark:placeholder:text-gray-400';

  return (
    <div className="min-h-screen w-full overflow-x-hidden bg-white dark:bg-gray-900">
      <div className="mx-auto w-full max-w-[768px]">
        <header className="px-4 py-4 flex items-center justify-between border-b border-gray-200">
          <div className="flex-1"></div>
          <h1 className="text-lg font-semibold text-gray-900 flex-1 text-center uppercase">
            Редактировать профиль
          </h1>
          <div className="flex-1 flex justify-end">
            <button
              onClick={handleBack}
              className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
              aria-label="Закрыть"
            >
              <X className="w-6 h-6 text-gray-700" />
            </button>
          </div>
        </header>

        <main className="px-3 py-5 min-[376px]:px-4 min-[376px]:py-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div role="alert" className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
                {error}
              </div>
            )}
            {status && (
              <div role="status" className="bg-amber-50 border border-amber-200 text-amber-800 px-4 py-3 rounded-lg text-sm">
                {status}
              </div>
            )}

            <fieldset disabled={isSaving} className="space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="edit-firstName" className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">Имя</label>
                  <input id="edit-firstName"
                    type="text"
                    className={fieldClasses}
                    value={form.firstName}
                    onChange={handleChange('firstName')}
                  />
                </div>
                <div>
                  <label htmlFor="edit-lastName" className="block text-xs font-medium text-gray-600 mb-1">Фамилия</label>
                  <input id="edit-lastName"
                    type="text"
                    className={fieldClasses}
                    value={form.lastName}
                    onChange={handleChange('lastName')}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="edit-middleName" className="block text-xs font-medium text-gray-600 mb-1">Отчество</label>
                <input id="edit-middleName"
                  type="text"
                  className={fieldClasses}
                  value={form.middleName}
                  onChange={handleChange('middleName')}
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="edit-birthDate" className="block text-xs font-medium text-gray-600 mb-1">Дата рождения</label>
                  <div className="relative">
                    <input id="edit-birthDate"
                      type="date"
                      ref={birthInputRef}
                      className={`${fieldClasses} pr-12 w-full date-input`}
                      max={currentProfileDate()}
                      value={form.birthDate}
                      onChange={handleChange('birthDate')}
                    />
                    <button
                      type="button"
                      aria-label="Открыть календарь"
                      onClick={() => birthInputRef.current?.showPicker?.()}
                      className="absolute inset-y-0 right-3 flex items-center text-gray-500 dark:text-gray-100"
                    >
                      <svg
                        className="w-5 h-5"
                        fill="currentColor"
                        viewBox="0 0 20 20"
                        aria-hidden="true"
                      >
                        <path d="M6 2a1 1 0 0 0-1 1v1H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-1V3a1 1 0 1 0-2 0v1H7V3a1 1 0 0 0-1-1Zm9 6H5v7h10V8Z" />
                      </svg>
                    </button>
                  </div>
                </div>
                <div>
                  <label htmlFor="edit-age" className="block text-xs font-medium text-gray-600 mb-1">Лет</label>
                  <input id="edit-age"
                    type="number"
                    className={`${fieldClasses} text-center`}
                    value={form.age}
                    onChange={handleChange('age')}
                    min={0}
                    max={PROFILE_MAX_AGE}
                    step={1}
                    readOnly={Boolean(form.birthDate)}
                    aria-describedby={form.birthDate ? 'edit-age-help' : undefined}
                  />
                  {form.birthDate && <p id="edit-age-help" className="mt-1 text-xs text-gray-600 dark:text-gray-400">Рассчитывается по дате рождения.</p>}
                </div>
              </div>

              {user?.profile.exerciseVisualSex !== undefined && (
                <div>
                  <label htmlFor="edit-exerciseVisualSex" className="block text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">Пол для иллюстраций</label>
                  <select id="edit-exerciseVisualSex" className={fieldClasses} value={form.exerciseVisualSex}
                    onChange={handleChange('exerciseVisualSex')} aria-describedby="edit-visual-sex-help">
                    <option value="">Не указывать</option>
                    <option value="female">Женский</option>
                    <option value="male">Мужской</option>
                  </select>
                  <p id="edit-visual-sex-help" className="mt-1 text-xs text-gray-600 dark:text-gray-400">Меняет только изображение в карточках упражнений, не влияет на расчёт целей и питания.</p>
                </div>
              )}
              <div>
                <label htmlFor="edit-goal" className="block text-xs font-medium text-gray-600 mb-1">Цель в профиле</label>
                <select id="edit-goal"
                  className={fieldClasses}
                  aria-describedby="edit-goal-help"
                  value={form.goal}
                  onChange={handleChange('goal')}
                >
                  <option value="">Выберите цель</option>
                  <option value="Похудение">Похудение</option>
                  <option value="Поддержка">Поддержание формы</option>
                  <option value="Набор массы">Набор массы</option>
                </select>
                <p id="edit-goal-help" className="mt-1 text-xs text-gray-600 dark:text-gray-400">Не меняет цель и КБЖУ в разделе «Цели».</p>
              </div>

              <div>
                <label htmlFor="edit-email" className="block text-xs font-medium text-gray-600 mb-1">Контактный e-mail</label>
                <input id="edit-email"
                  type="email"
                  className={fieldClasses}
                  aria-describedby="edit-email-help"
                  value={form.email}
                  onChange={handleChange('email')}
                />
                <p id="edit-email-help" className="mt-1 text-xs text-gray-600 dark:text-gray-400">Не меняет почту, на которую приходит код входа.</p>
              </div>

              <div>
                <label htmlFor="edit-phone" className="block text-xs font-medium text-gray-600 mb-1">Телефон</label>
                <input id="edit-phone"
                  type="tel"
                  autoComplete="tel"
                  className={fieldClasses}
                  value={form.phone}
                  onChange={handleChange('phone')}
                  placeholder="+7 999 123-45-67"
                />
              </div>

              <div className="pt-4 space-y-3">
                <button
                  type="submit"
                  className={`w-full max-w-full min-[768px]:button-limited px-4 py-3 min-[376px]:px-6 rounded-[13px] font-semibold transition-colors disabled:opacity-60 ${
                    theme === 'dark'
                      ? 'bg-white text-black hover:bg-gray-100'
                      : 'bg-gray-900 text-white hover:bg-gray-800'
                  }`}
                  disabled={isSaving}
                >
                  {isSaving ? 'Сохранение...' : 'Подтвердить изменения'}
                </button>
                <button
                  type="button"
                  onClick={() => setDeleteRequestNotice('Чтобы запросить удаление аккаунта, откройте «Данные и права» в профиле. Отправка запроса не удаляет аккаунт автоматически.')}
                  className={`w-full max-w-full min-[768px]:button-limited px-4 py-3 min-[376px]:px-6 rounded-[13px] font-semibold transition-colors ${
                    theme === 'dark'
                      ? 'bg-transparent text-white border-2 border-gray-300 hover:bg-gray-800'
                      : 'bg-white border-2 border-gray-900 text-gray-900 hover:bg-gray-50'
                  }`}
                >
                  Запросить удаление аккаунта
                </button>
                {deleteRequestNotice && (
                  <p className="rounded-xl bg-gray-100 px-4 py-3 text-sm leading-5 text-gray-700 dark:bg-gray-800 dark:text-gray-200">
                    {deleteRequestNotice}
                  </p>
                )}
              </div>
            </fieldset>
          </form>
        </main>
      </div>
    </div>
  );
};

export default EditProfile;
