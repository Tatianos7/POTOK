import ProfileDialog from '../ui/components/ProfileDialog';
import { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { X, Camera } from 'lucide-react';
import PrivacyPolicyModal from '../components/PrivacyPolicyModal';
import { PROFILE_MAX_AGE } from '../utils/profileFieldValidation';
import { parseProfileBirthDate } from '../utils/profileBirthDate';
import type { ProfileDetails } from '../types';
import { profileService } from '../services/profileService';
import type {
  CoachMode,
  CoachSettings,
} from '../types/coachSettings';
import { uiRuntimeAdapter, type RuntimeStatus } from '../services/uiRuntimeAdapter';
import { classifyTrustDecision } from '../services/trustSafetyService';
import Card from '../ui/components/Card';
import StateContainer from '../ui/components/StateContainer';
import TrustBanner from '../ui/components/TrustBanner';
import ScreenContainer from '../ui/components/ScreenContainer';
import Button from '../ui/components/Button';
import { colors, spacing, typography } from '../ui/theme/tokens';
import { supportCasesEnabled } from '../services/supportCasesService';
import { clearPinLock, isPinLockEnabled } from '../services/pinLockService';
import { supportsFreeDataDownload, supportsNativeFreeDataDownload, requestOwnFreeData, downloadOwnFreeData, exportNativeOwnFreeData } from '../services/freeDataExportService';

const PROFILE_GENERIC_TRUST_MESSAGE = 'Произошла ошибка. Мы постарались сохранить данные.';
const SUPPORT_EMAIL = 'potok_sup@mail.ru';
const SUPPORT_MAILTO = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('POTOK — обращение в поддержку')}`;
const ACCOUNT_DELETION_MAILTO = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Удаление аккаунта')}`;

const unavailableActionClass = 'rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-600 dark:border-gray-700 dark:text-gray-400';

const Profile = () => {
  const { user } = useAuth();
  return <ProfileScreen key={user?.id ?? 'signed-out'} />;
};

const ProfileScreen = () => {
  const { user, authStatus } = useAuth();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isProfileLoadInFlightRef = useRef(false);
  const activeProfileRequestIdRef = useRef(0);
  const [avatarState, setAvatarState] = useState<{ owner: string; url: string | null } | null>(null);
  const [avatarStatus, setAvatarStatus] = useState<{ owner: string; status: 'saving' | 'error' } | null>(null);
  const avatarLoadGeneration = useRef(0);
  const avatarWrite = useRef<string | null>(null);
  const avatarOwner = useRef(user?.id);
  avatarOwner.current = user?.id;
  const avatar = avatarState?.owner === user?.id ? avatarState?.url : null;
  const visibleAvatarStatus = avatarStatus?.owner === user?.id ? avatarStatus?.status : null;
  const [isPrivacyPolicyOpen, setIsPrivacyPolicyOpen] = useState(false);
  const [isAccountDeletionRequestOpen, setIsAccountDeletionRequestOpen] = useState(false);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [trustMessage, setTrustMessage] = useState<string | null>(null);
  const [profile, setProfile] = useState<ProfileDetails | null>(null);
  const [coachState, setCoachState] = useState<Awaited<ReturnType<typeof profileService.getCoachSettingsState>> | null>(null);
  const [coachReadInProgress, setCoachReadInProgress] = useState(false);
  const [coachWriteError, setCoachWriteError] = useState(false);
  const [coachSaving, setCoachSaving] = useState(false);
  const coachWrite = useRef(false);
  const coachLoad = useRef(0);
  const coachLoadAbort = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const [pinEnabled, setPinEnabled] = useState(false);
  const [pinNotice, setPinNotice] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<'idle' | 'loading' | 'ready' | 'partial' | 'cancelled' | 'error'>('idle');
  const exportRequest = useRef<AbortController | null>(null);
  const [exportPhase,setExportPhase] = useState<'preparing' | 'selecting' | 'saving'>('preparing');

  const handleDataExport = async () => {
    const owner = user?.id;
    if (authStatus !== 'authenticated' || !owner || exportRequest.current || !supportsFreeDataDownload()) return;
    const controller = new AbortController();
    exportRequest.current = controller;
    setExportStatus('loading');
    setExportPhase('preparing');
    const native = supportsNativeFreeDataDownload();
    const stillCurrent = () => mounted.current && avatarOwner.current === owner && !controller.signal.aborted;
    const timeout = native ? undefined : window.setTimeout(() => controller.abort(),30000);
    try {
      if (native) {
        const status = await exportNativeOwnFreeData(owner,controller.signal,stillCurrent,phase => { if (stillCurrent()) setExportPhase(phase); });
        if (stillCurrent()) setExportStatus(status);
      } else {
        const data = await requestOwnFreeData(owner,controller.signal);
        if (!stillCurrent()) return;
        downloadOwnFreeData(data);
        setExportStatus(data.status === 'partial' ? 'partial' : 'ready');
      }
    } catch {
      if (mounted.current && avatarOwner.current === owner && exportRequest.current === controller) setExportStatus('error');
    } finally {
      if (timeout !== undefined) window.clearTimeout(timeout);
      if (exportRequest.current === controller) {
        exportRequest.current = null;
        if (mounted.current && avatarOwner.current === owner && controller.signal.aborted) setExportStatus('error');
      }
    }
  };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      activeProfileRequestIdRef.current += 1;
      isProfileLoadInFlightRef.current = false;
      coachLoad.current += 1;
      coachLoadAbort.current?.abort();
      exportRequest.current?.abort();
    };
  }, []);

  const loadProfileState = useCallback(async () => {
    if (authStatus !== 'authenticated' || !user?.id || isProfileLoadInFlightRef.current) return;
    const owner = user.id;
    const requestId = ++activeProfileRequestIdRef.current;
    isProfileLoadInFlightRef.current = true;
    const previous = profileService.getCachedProfile(owner);
    if (previous) setProfile(profileService.toProfileDetails(previous));
    setRuntimeStatus(previous ? 'active' : 'loading');
    setErrorMessage(null);
    setTrustMessage(null);
    try {
      const state = await uiRuntimeAdapter.getProfileState(owner);
      if (activeProfileRequestIdRef.current !== requestId) return;
      const fallback = profileService.getCachedProfile(owner) ?? previous;
      const resolved = state.profile ?? fallback;
      setProfile(resolved ? profileService.toProfileDetails(resolved) : null);
      setRuntimeStatus(resolved ? 'active' : 'error');
      const notice = profileService.consumeProfileNotice(owner);
      setErrorMessage(notice ?? (state.status === 'error' && resolved
        ? 'Не удалось обновить профиль. Показываем последние сохранённые данные.'
        : state.message ?? null));
      setTrustMessage(state.trust?.message ?? null);
    } catch (error) {
      if (activeProfileRequestIdRef.current !== requestId) return;
      setRuntimeStatus(previous ? 'active' : 'error');
      setErrorMessage(previous
        ? 'Не удалось обновить профиль. Показываем последние сохранённые данные.'
        : 'Не удалось загрузить профиль.');
      setTrustMessage(classifyTrustDecision(error).message);
    } finally {
      if (activeProfileRequestIdRef.current === requestId) isProfileLoadInFlightRef.current = false;
    }
  }, [authStatus, user?.id]);

  const loadCoachState = useCallback(async () => {
    if (authStatus !== 'authenticated' || !user?.id || coachWrite.current) return;
    const generation = ++coachLoad.current;
    setCoachReadInProgress(true);
    setCoachWriteError(false);
    coachLoadAbort.current?.abort();
    const controller = new AbortController();
    coachLoadAbort.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    try {
      const state = await Promise.race([
        profileService.getCoachSettingsState(user.id, controller.signal),
        new Promise<{ status: 'unavailable'; settings: null }>(resolve => {
          controller.signal.addEventListener('abort', () => resolve({ status: 'unavailable', settings: null }), { once: true });
        }),
      ]);
      if (coachLoad.current === generation) setCoachState(state);
    } finally {
      window.clearTimeout(timeout);
      if (coachLoad.current === generation) setCoachReadInProgress(false);
    }
  }, [authStatus, user?.id]);

  useEffect(() => {
    const owner = user?.id;
    const generation = ++avatarLoadGeneration.current;
    if (authStatus === 'authenticated' && owner) {
      void profileService.getAvatar(owner).then((url) => {
        if (avatarOwner.current === owner && avatarLoadGeneration.current === generation) setAvatarState({ owner, url });
      }).catch(() => undefined);
    }
    return () => { avatarLoadGeneration.current += 1; };
  }, [authStatus, user?.id]);

  useEffect(() => {
    loadProfileState();
  }, [loadProfileState]);

  useEffect(() => {
    exportRequest.current?.abort();
    exportRequest.current = null;
    setExportStatus('idle');
    setExportPhase('preparing');
  }, [user?.id]);

  useEffect(() => {
    setPinEnabled(isPinLockEnabled(user?.id));
  }, [user?.id]);

  const profileIsAvailable = profile !== null;
  useEffect(() => {
    if (profileIsAvailable) void loadCoachState();
  }, [loadCoachState, profileIsAvailable]);

  const handleAvatarClick = () => {
    if (visibleAvatarStatus !== 'saving') fileInputRef.current?.click();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const owner = user?.id;
    if (!file || !owner || avatarWrite.current) return;
    if (!file.type.startsWith('image/')) {
      setAvatarStatus({ owner, status: 'error' });
      return;
    }
    avatarWrite.current = owner;
    setAvatarStatus({ owner, status: 'saving' });
    try {
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Invalid image'));
        reader.onerror = reader.onabort = reject;
        reader.readAsDataURL(file);
      });
      if (avatarOwner.current !== owner) return;
      await profileService.saveAvatar(owner, url);
      if (avatarOwner.current !== owner) return;
      avatarLoadGeneration.current += 1;
      setAvatarState({ owner, url });
      setAvatarStatus(null);
    } catch {
      if (avatarOwner.current === owner) setAvatarStatus({ owner, status: 'error' });
    } finally {
      if (avatarWrite.current === owner) avatarWrite.current = null;
    }
  };

  const handleClose = () => {
    navigate('/');
  };

  const parsedBirthDate = profile?.birthDate ? parseProfileBirthDate(profile.birthDate) : null;
  const displayedBirthDate = parsedBirthDate && parsedBirthDate.age <= PROFILE_MAX_AGE && profile?.birthDate
    ? new Date(profile.birthDate).toLocaleDateString('ru-RU', { timeZone: 'UTC' }) : null;
  const ageCandidate = parsedBirthDate?.age ?? profile?.age;
  const displayedAge = typeof ageCandidate === 'number' && Number.isInteger(ageCandidate)
    && ageCandidate >= 0 && ageCandidate <= PROFILE_MAX_AGE ? ageCandidate : undefined;
  const visibleTrustMessage =
    trustMessage && trustMessage !== PROFILE_GENERIC_TRUST_MESSAGE ? trustMessage : null;

  const formatAge = (value?: number) => {
    if (value === undefined) return '';
    const lastDigit = value % 10;
    const lastTwoDigits = value % 100;
    if (lastTwoDigits >= 11 && lastTwoDigits <= 14) {
      return `${value} лет`;
    }
    if (lastDigit === 1) {
      return `${value} год`;
    }
    if (lastDigit >= 2 && lastDigit <= 4) {
      return `${value} года`;
    }
    return `${value} лет`;
  };

  const handleEdit = () => {
    navigate('/profile/edit');
  };

  const handlePrivacyPolicy = () => {
    setIsPrivacyPolicyOpen(true);
  };

  const handleCreatePin = () => {
    navigate('/pin/setup?from=profile');
  };

  const handleChangePin = () => {
    setPinNotice(null);
    navigate('/pin/setup?from=profile&mode=change');
  };

  const handleDisablePin = () => {
    if (!user?.id) return;
    clearPinLock(user.id);
    setPinEnabled(false);
    setPinNotice('PIN отключён');
    window.setTimeout(() => setPinNotice(null), 3000);
  };

  const coachEnabled = coachState?.settings?.coach_enabled ?? false;
  const coachMode = coachState?.settings?.coach_mode;
  const canEditCoach = coachState?.status === 'confirmed' && !coachReadInProgress && !coachSaving;
  const persistCoachSettings = async (settings: CoachSettings) => {
    if (!user?.id || coachWrite.current || !canEditCoach) return;
    coachWrite.current = true;
    setCoachSaving(true);
    setCoachWriteError(false);
    try {
      const confirmed = await profileService.saveCoachSettings(user.id, settings);
      if (mounted.current) setCoachState({ status: 'confirmed', settings: confirmed });
    } catch {
      if (mounted.current) setCoachWriteError(true);
    } finally {
      coachWrite.current = false;
      if (mounted.current) setCoachSaving(false);
    }
  };

  const handleCoachToggle = (enabled: boolean) => {
    const nextMode = enabled ? (coachMode && coachMode !== 'off' ? coachMode : 'support') : 'off';
    void persistCoachSettings({ coach_enabled: enabled, coach_mode: nextMode });
  };

  const handleCoachModeChange = (mode: CoachMode) => {
    void persistCoachSettings({ coach_enabled: mode !== 'off', coach_mode: mode });
  };

  return (
    <ScreenContainer>
        <header className="flex items-center justify-between" style={{ marginBottom: spacing.lg }}>
          <div style={{ width: 32 }} />
          <h1 style={{ ...typography.title, textTransform: 'uppercase', textAlign: 'center' }}>Профиль</h1>
          <Button variant="ghost" size="sm" onClick={handleClose} aria-label="Закрыть">
            <X className="w-5 h-5" style={{ color: colors.text.secondary }} />
          </Button>
        </header>

        <main className="py-4 tablet:py-6">
          <StateContainer
            status={runtimeStatus}
            message={runtimeStatus === 'empty' ? 'Профиль ещё не заполнен. Мы поможем начать.' : errorMessage || undefined}
            onRetry={loadProfileState}
          >
            <div className="space-y-4">
              {errorMessage && (
                <Card title="Профиль">
                  <p className="text-xs text-gray-600 dark:text-gray-400">{errorMessage}</p>
                  <button
                    onClick={loadProfileState}
                    className="mt-3 rounded-xl border border-gray-300 px-4 py-2 text-xs font-semibold uppercase text-gray-700 dark:border-gray-700 dark:text-gray-200"
                  >
                    Повторить
                  </button>
                </Card>
              )}
              <Card title="Мой профиль" action={<button onClick={handleEdit} className="text-xs text-gray-500">Редактировать</button>}>
                <div className="flex min-w-0 items-start gap-3 min-[376px]:gap-4">
                  <div className="relative">
                    <div
                      onClick={handleAvatarClick}
                      className="h-[72px] w-[72px] rounded-xl bg-gray-200 dark:bg-gray-800 flex items-center justify-center overflow-hidden cursor-pointer hover:opacity-80 transition-opacity min-[376px]:h-[90px] min-[376px]:w-[90px]"
                    >
                      {avatar ? (
                        <img src={avatar} alt="Avatar" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full bg-gray-300 dark:bg-gray-700 flex items-center justify-center">
                          <Camera className="w-8 h-8 text-gray-500 dark:text-gray-400" />
                        </div>
                      )}
                    </div>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                    <button
                      onClick={handleAvatarClick}
                      className="absolute -bottom-1 -right-1 w-6 h-6 bg-gray-900 dark:bg-white rounded-full flex items-center justify-center hover:opacity-90"
                      aria-label="Загрузить фото"
                      disabled={visibleAvatarStatus === 'saving'}
                    >
                      <Camera className="w-3 h-3 text-white dark:text-gray-900" />
                    </button>
                  </div>

                  <div className="min-w-0 flex-1">
                    {visibleAvatarStatus === 'saving' && <p role="status" className="mb-2 text-sm">Сохраняем аватар…</p>}
                    {visibleAvatarStatus === 'error' && <p role="alert" className="mb-2 text-sm text-red-700">Не удалось сохранить аватар. Выберите фото и попробуйте снова.</p>}
                    <h2 className="mb-2 break-words text-base font-semibold leading-tight text-gray-900 dark:text-white min-[376px]:text-lg">
                      {profile?.lastName && `${profile.lastName} `}
                      {profile?.firstName || user?.name || 'Пользователь'}
                      {profile?.middleName && ` ${profile.middleName}`}
                    </h2>
                    <div className="flex min-w-0 flex-wrap gap-1.5 text-xs text-gray-600 dark:text-gray-400 min-[376px]:gap-2">
                      {displayedBirthDate && (
                        <span className="max-w-full break-words rounded-full bg-gray-100 px-2.5 py-1 dark:bg-gray-800 min-[376px]:px-3">
                          {displayedBirthDate}
                        </span>
                      )}
                      {displayedAge !== undefined && (
                        <span className="max-w-full break-words rounded-full bg-gray-100 px-2.5 py-1 dark:bg-gray-800 min-[376px]:px-3">
                          {formatAge(displayedAge)}
                        </span>
                      )}
                      {profile?.exerciseVisualSex && (
                        <span className="max-w-full break-words rounded-full bg-gray-100 px-2.5 py-1 dark:bg-gray-800 min-[376px]:px-3">
                          Иллюстрации: {profile.exerciseVisualSex === 'female' ? 'женские' : 'мужские'}
                        </span>
                      )}
                      {profile?.height && (
                        <span className="max-w-full break-words rounded-full bg-gray-100 px-2.5 py-1 dark:bg-gray-800 min-[376px]:px-3">
                          {profile.height} см
                        </span>
                      )}
                      {profile?.goal && (
                        <span className="max-w-full break-words rounded-full bg-gray-100 px-2.5 py-1 dark:bg-gray-800 min-[376px]:px-3">
                          Цель в профиле: {profile.goal}
                        </span>
                      )}
                    </div>
                    <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">
                      Эти данные помогают делать рекомендации точнее и безопаснее.
                    </p>
                  </div>
                </div>
              </Card>

            </div>
          </StateContainer>

          <div className="mt-4 space-y-4">
              <Card title="Подписка">
                <div className="text-xs text-gray-700 dark:text-gray-300">
                  Тариф: FREE
                </div>
                <p className="mt-3 text-xs leading-5 text-gray-600 dark:text-gray-400">
                  Монетизация находится в разработке.
                </p>
                <p className="mt-2 text-xs leading-5 text-gray-600 dark:text-gray-400">
                  Подписки появятся в одном из будущих обновлений POTOK.
                </p>
              </Card>

              <Card title="PIN-код">
                <p className="text-xs text-gray-600 dark:text-gray-400">
                  Локальная защита входа на этом устройстве.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {!pinEnabled ? (
                    <button
                      onClick={handleCreatePin}
                      className="rounded-xl bg-gray-900 text-white px-4 py-2 text-xs font-semibold uppercase dark:bg-white dark:text-gray-900"
                    >
                      Создать PIN
                    </button>
                  ) : (
                    <>
                      <button
                        onClick={handleChangePin}
                        className="rounded-xl border border-gray-300 px-4 py-2 text-xs font-semibold uppercase text-gray-700 dark:border-gray-700 dark:text-gray-200"
                      >
                        Сменить PIN
                      </button>
                      <button
                        onClick={handleDisablePin}
                        className="rounded-xl border border-red-300 px-4 py-2 text-xs font-semibold uppercase text-red-700 dark:border-red-700 dark:text-red-300"
                      >
                        Отключить PIN
                      </button>
                    </>
                  )}
                </div>
                {pinNotice && (
                  <p className="mt-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-700 dark:border-green-800 dark:bg-green-900/20 dark:text-green-300">
                    {pinNotice}
                  </p>
                )}
              </Card>

              {profileIsAvailable && <Card title="Настройки коуча">
                <p className="text-xs text-gray-600 dark:text-gray-400">
                  Коуч помогает поддерживать мотивацию и показывать полезные подсказки в приложении.
                </p>
                {(coachState === null || coachReadInProgress) && <p role="status" className="mt-2 text-xs">Загружаем настройки коуча…</p>}
                {coachState?.status === 'unavailable' && !coachReadInProgress && (
                  <div className="mt-2">
                    <p role="alert" className="text-xs text-gray-600 dark:text-gray-400">
                      Не удалось загрузить настройки коуча.{coachState.settings ? ' Показываем последний подтверждённый выбор.' : ''}
                    </p>
                    <Button variant="outline" size="sm" onClick={loadCoachState}>Обновить настройки коуча</Button>
                  </div>
                )}
                {coachSaving && <p role="status" className="mt-2 text-xs">Сохраняем настройки коуча…</p>}
                {coachWriteError && (
                  <div className="mt-2">
                    <p role="alert" className="text-xs text-red-700 dark:text-red-300">Не удалось подтвердить настройки коуча. Повторите выбор или обновите настройки.</p>
                    <Button variant="outline" size="sm" onClick={loadCoachState}>Обновить настройки коуча</Button>
                  </div>
                )}
                {coachState?.settings && <>
                <div className="mt-3 flex items-center justify-between rounded-xl border border-gray-200 px-3 py-2 text-xs text-gray-700 dark:border-gray-700 dark:text-gray-300">
                  <span>Коуч включён</span>
                  <button
                    type="button"
                    onClick={() => handleCoachToggle(!coachEnabled)}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-60 ${
                      coachEnabled ? 'bg-gray-900 dark:bg-white' : 'bg-gray-300 dark:bg-gray-700'
                    }`}
                    aria-pressed={coachEnabled}
                    aria-label="Коуч включён"
                    disabled={!canEditCoach}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-white dark:bg-gray-900 transition-transform ${
                        coachEnabled ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  {[
                    { id: 'support', label: 'Поддержка' },
                    { id: 'on_request', label: 'Только по запросу' },
                    { id: 'risk_only', label: 'Только при риске' },
                    { id: 'off', label: 'Выключен' },
                  ].map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => handleCoachModeChange(option.id as CoachMode)}
                      disabled={!canEditCoach}
                      aria-pressed={coachMode === option.id}
                      className={`rounded-xl border px-3 py-2 font-semibold uppercase transition-colors disabled:opacity-60 ${
                        coachMode === option.id
                          ? 'border-gray-900 bg-gray-900 text-white dark:border-white dark:bg-white dark:text-gray-900'
                          : 'border-gray-300 text-gray-700 dark:border-gray-700 dark:text-gray-200'
                      }`}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
                </>}
              </Card>}

              <Card title="Данные и права">
                <p className="text-xs text-gray-600 dark:text-gray-400">
                  Политика конфиденциальности и запросы по вашему аккаунту.
                </p>
                <div className="mt-3 flex flex-col gap-2">
                  <button
                    onClick={() => setIsAccountDeletionRequestOpen(true)}
                    className="rounded-xl border border-red-300 py-2 text-xs font-semibold uppercase text-red-600"
                  >
                    Запросить удаление аккаунта через поддержку
                  </button>
                  <button
                    onClick={handlePrivacyPolicy}
                    className="rounded-xl border border-gray-300 py-2 text-xs font-semibold uppercase text-gray-700 dark:border-gray-700 dark:text-gray-200"
                  >
                    Политика конфиденциальности
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDataExport()}
                    disabled={exportStatus === 'loading' || !supportsFreeDataDownload() || authStatus !== 'authenticated'}
                    className="rounded-xl border border-gray-300 py-2 text-xs font-semibold uppercase text-gray-700 dark:border-gray-700 dark:text-gray-200 disabled:opacity-60"
                  >
                    {exportStatus === 'loading' ? (exportPhase === 'selecting' ? 'Выберите место сохранения…' : exportPhase === 'saving' ? 'Сохраняем файл…' : 'Готовим файл…') : 'Экспорт данных Free (JSON)'}
                  </button>
                  <p className="text-xs text-gray-600 dark:text-gray-400">
                    Сохранённые на сервере записи поддерживаемых разделов Free. Самих фото и видео, черновиков устройства, служебных и удалённых записей в файле нет. Для остальных данных обратитесь в поддержку.
                  </p>
                  {!supportsFreeDataDownload() && <p className="text-xs text-gray-600 dark:text-gray-400">
                    Для скачивания откройте POTOK в обычном браузере и войдите в свой аккаунт.
                  </p>}
                  {exportStatus !== 'idle' && exportStatus !== 'loading' && <p role="status" className="text-xs text-gray-600 dark:text-gray-400">
                    {exportStatus === 'ready' && (supportsNativeFreeDataDownload() ? 'Файл сохранён в выбранном месте. Храните его в безопасности.' : 'Файл сформирован. Проверьте загрузки браузера. Храните его в безопасном месте.')}
                    {exportStatus === 'partial' && 'Файл сформирован частично: не все разделы удалось получить. В файле указаны их статусы. Для остальных данных обратитесь в поддержку.'}
                    {exportStatus === 'cancelled' && 'Сохранение отменено. Данные не выгружены.'}
                    {exportStatus === 'error' && (supportsNativeFreeDataDownload() ? (exportPhase === 'preparing' ? 'Не удалось подготовить выгрузку. Новый файл не создан. Попробуйте снова при стабильном соединении.' : 'Сохранение не подтверждено. В выбранном месте мог остаться пустой или неполный файл. Попробуйте снова.') : 'Не удалось подготовить выгрузку. Попробуйте снова при стабильном соединении или обратитесь в поддержку.')}
                  </p>}
                  {['Оферта и условия', 'Юридические согласия (РФ)'].map(label => (
                    <p key={label} className={unavailableActionClass}>{label}: недоступно в приложении</p>
                  ))}
                </div>
              </Card>

              <Card title="Безопасность">
                <p className="text-xs text-gray-600 dark:text-gray-400">Вход в POTOK по коду из письма. PIN защищает вход на этом устройстве.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {['Активные сессии', 'Устройства'].map(label => (
                    <p key={label} className={unavailableActionClass}>{label}: недоступно в приложении</p>
                  ))}
                </div>
              </Card>

              <Card title="Поддержка">
                {supportCasesEnabled && <button type="button" onClick={() => navigate('/support')}
                  className="mb-3 block min-h-11 w-full rounded-xl bg-teal-800 px-3 text-center text-sm font-semibold text-white">
                  Мои обращения
                </button>}
                <p className="text-xs text-gray-600 dark:text-gray-400">
                  Если у вас возник вопрос, ошибка или предложение по улучшению POTOK, напишите нам на:
                </p>
                <p className="mt-3 text-sm font-semibold text-gray-900 dark:text-white">
                  {SUPPORT_EMAIL}
                </p>
                <a
                  href={SUPPORT_MAILTO}
                  className="mt-3 block w-full rounded-xl border border-gray-300 py-2 text-center text-xs font-semibold uppercase text-gray-700 dark:border-gray-700 dark:text-gray-200"
                >
                  Написать письмо
                </a>
              </Card>

              {visibleTrustMessage && (
                <TrustBanner tone="safety">
                  {visibleTrustMessage}
                </TrustBanner>
              )}
          </div>
        </main>
      {/* Privacy Policy Modal */}
      <PrivacyPolicyModal
        isOpen={isPrivacyPolicyOpen}
        onClose={() => setIsPrivacyPolicyOpen(false)}
      />

      {isAccountDeletionRequestOpen && (
        <ProfileDialog titleId="profile-deletion-title" onClose={() => setIsAccountDeletionRequestOpen(false)}
          className="max-w-sm rounded-2xl bg-white shadow-xl dark:bg-gray-900">
          <div className="max-h-[90dvh] overflow-y-auto p-6">
            <h2 id="profile-deletion-title" className="text-base font-semibold text-gray-900 dark:text-white">
              Запрос на удаление аккаунта
            </h2>
            <p className="mt-3 text-sm leading-6 text-gray-600 dark:text-gray-300">
              Для удаления аккаунта отправьте письмо на:
            </p>
            <p className="mt-3 text-sm font-semibold text-gray-900 dark:text-white">
              {SUPPORT_EMAIL}
            </p>
            <p className="mt-3 text-sm leading-6 text-gray-600 dark:text-gray-300">
              Используйте email, на который зарегистрирован аккаунт POTOK.
            </p>
            <p className="mt-3 text-sm leading-6 text-gray-600 dark:text-gray-300">
              Отправка запроса не удаляет аккаунт автоматически. Поддержка проверит запрос и сообщит о дальнейших действиях.
              Не отправляйте пароль, PIN, код из письма или фотографии.
            </p>
            <p className="mt-3 text-sm leading-6 text-gray-600 dark:text-gray-300">
              В теме письма укажите:
            </p>
            <p className="mt-2 rounded-xl bg-gray-100 px-3 py-2 text-sm font-semibold text-gray-900 dark:bg-gray-800 dark:text-white">
              Удаление аккаунта
            </p>
            <div className="mt-6 flex gap-3">
              <button
                type="button"
                data-dialog-initial-focus
                onClick={() => setIsAccountDeletionRequestOpen(false)}
                className="flex-1 rounded-xl border border-gray-300 px-4 py-3 text-sm font-semibold uppercase text-gray-700 dark:border-gray-700 dark:text-gray-200"
              >
                Отмена
              </button>
              <a
                href={ACCOUNT_DELETION_MAILTO}
                className="flex-1 rounded-xl bg-gray-900 px-4 py-3 text-center text-sm font-semibold uppercase text-white dark:bg-white dark:text-gray-900"
              >
                Написать письмо
              </a>
            </div>
          </div>
        </ProfileDialog>
      )}
    </ScreenContainer>
  );
};

export default Profile;
