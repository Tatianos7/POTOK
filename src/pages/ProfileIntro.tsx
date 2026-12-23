import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { parseProfileBirthDate } from '../utils/profileBirthDate';
import { PROFILE_MAX_AGE, validateProfileFieldPatch } from '../utils/profileFieldValidation';
import type { ExerciseVisualSex } from '../types';

export default function ProfileIntro({ onDefer }: { onDefer: () => void }) {
  const { user, completeProfileIntro } = useAuth();
  const navigate = useNavigate();
  const existingDate = user?.profile.birthDate;
  const derivedAge = existingDate ? parseProfileBirthDate(existingDate)?.age : undefined;
  const [name, setName] = useState(user?.profile.firstName ?? '');
  const [age, setAge] = useState(String(derivedAge ?? user?.profile.age ?? ''));
  const [sex, setSex] = useState<ExerciseVisualSex | ''>(user?.profile.exerciseVisualSex ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const mounted = useRef(false), locked = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const complete = async (skip: boolean) => {
    if (!user || locked.current) return;
    locked.current = true; setBusy(true); setError('');
    try {
      if (skip) await completeProfileIntro(null);
      else {
        const firstName = name.trim();
        if (!firstName || firstName.length > 80) throw new Error('Введите имя длиной от 1 до 80 символов.');
        if (!/^\d{1,3}$/.test(age.trim())) throw new Error('Введите возраст целым числом.');
        const years = Number(age);
        validateProfileFieldPatch({ age: years, birthDate: existingDate, exerciseVisualSex: sex || null });
        await completeProfileIntro({ firstName, age: existingDate ? undefined : years, exerciseVisualSex: sex || null });
      }
      if (mounted.current) navigate('/', { replace: true });
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : 'Не удалось сохранить анкету. Повторите попытку.');
    } finally { locked.current = false; if (mounted.current) setBusy(false); }
  };
  return <main className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900 p-4">
    <section className="w-full max-w-md rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-5 space-y-4">
      <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Расскажите о себе</h1>
      <p className="text-sm text-gray-600 dark:text-gray-300">Заполните мини-анкету. Эти данные можно изменить в профиле в любое время.</p>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void complete(false); }}>
        {error && <p role="alert" className="rounded-lg bg-red-50 text-red-700 p-3 text-sm">{error}</p>}
        <fieldset disabled={busy} className="space-y-4">
          <div>
            <label htmlFor="intro-name" className="block text-sm font-medium mb-1">Имя</label>
            <input id="intro-name" className="input-field" type="text" autoComplete="given-name" maxLength={80}
              value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label htmlFor="intro-age" className="block text-sm font-medium mb-1">Возраст</label>
            <input id="intro-age" className="input-field" type="number" inputMode="numeric" min={0} max={PROFILE_MAX_AGE} step={1}
              value={age} readOnly={Boolean(existingDate)} onChange={(e) => setAge(e.target.value)} />
            {existingDate && <p className="text-xs text-gray-600 dark:text-gray-300">Рассчитывается по дате рождения.</p>}
          </div>
          <div>
            <label htmlFor="intro-sex" className="block text-sm font-medium mb-1">Пол для иллюстраций</label>
            <select id="intro-sex" className="input-field" value={sex} onChange={(e) => {
              const value = e.target.value; setSex(value === 'female' || value === 'male' ? value : '');
            }} aria-describedby="intro-sex-help">
              <option value="">Не указывать</option>
              <option value="female">Женский</option>
              <option value="male">Мужской</option>
            </select>
            <p id="intro-sex-help" className="text-xs text-gray-600 dark:text-gray-300 mt-1">Выбор влияет только на картинки упражнений. Цели и расчёт питания не изменятся.</p>
          </div>
          <button type="submit" className="w-full min-h-11 rounded-lg bg-black text-white font-semibold disabled:opacity-50">{busy ? 'Сохранение…' : 'Сохранить и продолжить'}</button>
          <button type="button" className="w-full min-h-11 rounded-lg border border-gray-300 dark:border-gray-500 font-semibold disabled:opacity-50" onClick={() => void complete(true)}>Пропустить</button>
        </fieldset>
        {error && !busy && <button type="button" className="w-full min-h-11 text-sm underline" onClick={() => { onDefer(); navigate('/', { replace: true }); }}>Продолжить сейчас без сохранения</button>}
      </form>
    </section>
  </main>;
}
