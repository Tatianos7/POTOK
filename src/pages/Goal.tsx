import { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { X } from 'lucide-react';
import CreateGoalModal, { GoalFormData } from '../components/CreateGoalModal';
import EditGoalModal from '../components/EditGoalModal';
import LowGoalCaloriesWarning from '../components/LowGoalCaloriesWarning';
import { goalService, normalizeGoalTrainingPlace, type GoalTrainingPlace } from '../services/goalService';
import AiAdviceBlock from '../components/AiAdviceBlock';
import { uiRuntimeAdapter, type RuntimeStatus } from '../services/uiRuntimeAdapter';
import { calculateBMR, calculateGoalTimeline, formatGoalDuration, getActivityFactor, isGoalEnergyConsistent, type GoalEditValues } from '../utils/goalProjection';
import { latestRecordedWeight, normalizeGoalMode, weightLeftToGoal } from '../utils/goalWeight';

import {isStagingPremiumGoalEnabledV19,specializedGoalFromLabelV19,type GoalScopeV19,type GoalPreviewV19,type PremiumGoalInputV19} from '../services/stagingPremiumGoalV19';
import {readPremiumGoalScopeV19,previewPremiumGoalV19,savePremiumGoalV19,savePremiumManualV19} from '../services/stagingPremiumGoalClientV19';
import { isStagingGoalPreferencesEnabledV18 } from '../services/stagingGoalPreferencesV18';
import { clearGoalEditDraft, readGoalEditDraft, storeGoalEditDraft, type GoalEditDraft } from '../utils/goalEditDraft';

const StagingGoalFoodPreferencesV18 = lazy(() => import('../components/StagingGoalFoodPreferencesV18'));

const readCachedGoal = (owner: string): Partial<GoalData> & { protein?: string; fat?: string } => {
  try {
    return JSON.parse(localStorage.getItem(`goal_${owner}`) ?? '{}') ?? {};
  } catch {
    return {};
  }
};

const SHOW_GOAL_PDF_RECOMMENDATIONS = false;

const getTrainingPlaceLabel = (trainingPlace?: GoalTrainingPlace): string => {
  if (trainingPlace === 'none') return 'Без тренировок';
  if (trainingPlace === 'gym') return 'В зале';
  return 'Дома / на улице';
};

const computeDerivedGoal = (goal: GoalData) => {
  const currentWeight = Number(goal.currentWeight);
  const targetWeight = Number(goal.targetWeight);
  const tdee = Number(goal.tdee);
  const calories = Number(goal.calories);
  const goalMode = normalizeGoalMode(goal.goalType);
  const timeline = calculateGoalTimeline({
    goal: goalMode,
    currentWeight,
    targetWeight,
    tdee,
    calories,
  });

  return {
    isGain: goalMode === 'gain',
    isLoss: goalMode === 'weight-loss',
    surplusPerDay: timeline.surplusPerDay,
    deficitPerDay: timeline.deficitPerDay,
    kgPerWeek: timeline.kgPerWeek,
    monthsToGoal: timeline.monthsToGoal,
    daysToGoal: timeline.daysToGoal,
  };
};

interface GoalData {
  goalType: string;
  currentWeight?: string;
  targetWeight: string;
  startDate: string;
  endDate?: string;
  trainingPlace?: GoalTrainingPlace;
  monthsToGoal?: number;
  bmr?: number;
  tdee?: number;
  gender?: 'male' | 'female';
  age?: number;
  height?: number;
  lifestyle?: string;
  intensity?: string;
  calories: string;
  proteins: string;
  fats: string;
  carbs: string;
}

const EMPTY_GOAL_DATA: GoalData = {
  goalType: '',
  targetWeight: '',
  startDate: '',
  trainingPlace: 'home',
  calories: '',
  proteins: '',
  fats: '',
  carbs: '',
};

const Goal = () => {
  const { user, authStatus } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const resumedForm = location.state?.resumeGoalForm as GoalFormData | undefined;
  const [isCreateGoalModalOpen, setIsCreateGoalModalOpen] = useState(Boolean(resumedForm));
  const [measurementsStatus, setMeasurementsStatus] = useState<'loading' | 'available' | 'unavailable'>('loading');
  const [editDraft, setEditDraft] = useState<GoalEditDraft | null>(null);
  const [editInitialValues, setEditInitialValues] = useState<GoalEditValues>(EMPTY_GOAL_DATA);
  const [savingMacros, setSavingMacros] = useState(false);
  const saveInFlight = useRef(false);
  const ownerRef = useRef(user?.id);
  ownerRef.current = user?.id;
  const [isEditGoalModalOpen, setIsEditGoalModalOpen] = useState(false);
  const [premiumScope,setPremiumScope]=useState<GoalScopeV19|null>(null);
  const [goalData, setGoalData] = useState<GoalData>(EMPTY_GOAL_DATA);
  const [recordedWeight, setRecordedWeight] = useState<number | null>(null);
  const loadRequestIdRef = useRef(0);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus>('loading');
  const [runtimeMessage, setRuntimeMessage] = useState<string | null>(null);
  const [trustMessage, setTrustMessage] = useState<string | null>(null);
  const [isWhyOpen, setIsWhyOpen] = useState(false);
  const [saveNotice, setSaveNotice] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);

  const loadGoalState = useCallback(async () => {
    if (!user?.id) return;
    const requestId = ++loadRequestIdRef.current;
    setRuntimeStatus('loading');
    setRuntimeMessage(null);
    setTrustMessage(null);
    setMeasurementsStatus('loading');
    try {
      const [state, history] = await Promise.all([
        uiRuntimeAdapter.getGoalState(user.id),
        uiRuntimeAdapter.getGoalMeasurementHistory(user.id).catch(() => null),
      ]);
      if (requestId !== loadRequestIdRef.current) return;
      const source = state.status === 'active' ? state.goal : null;
      const cached = ['offline', 'error', 'recovery'].includes(state.status) ? readCachedGoal(user.id) : {};
      const startDate = source?.start_date ?? cached.startDate ?? '';
      setRecordedWeight(history ? latestRecordedWeight(history, startDate) : null);
      setMeasurementsStatus(history ? 'available' : 'unavailable');
      setRuntimeStatus(state.status);
      setRuntimeMessage(state.message || null);
      setTrustMessage(state.trust?.message ?? null);
      const next: GoalData = {
        goalType: source?.goal_type ?? cached.goalType ?? '',
        currentWeight: source?.current_weight?.toString() ?? cached.currentWeight,
        targetWeight: source?.target_weight?.toString() ?? cached.targetWeight ?? '',
        startDate,
        endDate: source?.end_date ?? cached.endDate ?? '',
        trainingPlace: normalizeGoalTrainingPlace(source?.training_place ?? cached.trainingPlace),
        bmr: source?.bmr ?? cached.bmr,
        tdee: source?.tdee ?? cached.tdee,
        gender: source?.gender ?? cached.gender,
        age: source?.age ?? cached.age,
        height: source?.height ?? cached.height,
        lifestyle: source?.lifestyle ?? cached.lifestyle,
        intensity: source?.intensity ?? cached.intensity,
        monthsToGoal: source?.months_to_goal ?? cached.monthsToGoal,
        calories: source?.calories?.toString() ?? cached.calories ?? '',
        proteins: source?.protein?.toString() ?? cached.proteins ?? cached.protein ?? '',
        fats: source?.fat?.toString() ?? cached.fats ?? cached.fat ?? '',
        carbs: source?.carbs?.toString() ?? cached.carbs ?? '',
      };
      setGoalData(next);
      if (state.status === 'active' || state.status === 'empty') {
        try {
          if (source) localStorage.setItem(`goal_${user.id}`, JSON.stringify(next));
          else localStorage.removeItem(`goal_${user.id}`);
        } catch { /* The confirmed server read is still usable. */ }
      }
    } catch (error) {
      if (requestId !== loadRequestIdRef.current) return;
      setMeasurementsStatus('unavailable');
      setRuntimeStatus('error');
      setRuntimeMessage('Не удалось загрузить цель.');
      setTrustMessage('Проверьте соединение и попробуйте снова.');
    }
  }, [user?.id]);

  const specialGoal=isStagingPremiumGoalEnabledV19()?specializedGoalFromLabelV19(goalData.goalType):null;
  useEffect(()=>{let active=true;setPremiumScope(null);if(isStagingPremiumGoalEnabledV19()&&authStatus==='authenticated'&&user?.id)void readPremiumGoalScopeV19(user.id).then(s=>{if(active)setPremiumScope(s);}).catch(()=>{});return()=>{active=false;};},[user?.id,authStatus,goalData.goalType,goalData.calories,goalData.proteins,goalData.fats,goalData.carbs]);
  const premiumInitial:GoalFormData|undefined=premiumScope?{gender:goalData.gender??'female',age:goalData.age?.toString()??'',weight:recordedWeight?.toString()??goalData.currentWeight??'',height:goalData.height?.toString()??'',lifestyle:goalData.lifestyle??'',trainingPlace:goalData.trainingPlace??'home',goal:specialGoal??(goalData.goalType?normalizeGoalMode(goalData.goalType):''),targetWeight:goalData.targetWeight??'',intensity:goalData.intensity??'10',trainingKind:premiumScope.trainingKind??(goalData.trainingPlace==='none'?'none':undefined),bodyFat:premiumScope.bodyFat?.toString()??''}:undefined;
  const hasGoal = Number(goalData.calories) > 0;
  const startWeight = Number(goalData.currentWeight);
  const currentWeight = measurementsStatus === 'available' && recordedWeight !== null ? recordedWeight : NaN;
  const projectionWeight = Number.isFinite(currentWeight) ? currentWeight : measurementsStatus === 'available' ? startWeight : NaN;
  const canRecalculateExpenditure = recordedWeight !== null &&
    (goalData.gender === 'male' || goalData.gender === 'female') &&
    Number.isFinite(goalData.age) && Number(goalData.age) > 0 &&
    Number.isFinite(goalData.height) && Number(goalData.height) > 0 &&
    Boolean(goalData.lifestyle);
  const estimatedBmr = canRecalculateExpenditure
    ? calculateBMR(goalData.gender!, currentWeight, Number(goalData.height), Number(goalData.age))
    : null;
  const bmrValue = estimatedBmr !== null ? Math.round(estimatedBmr) : Number(goalData.bmr);
  const tdeeValue = estimatedBmr !== null
    ? Math.round(estimatedBmr * getActivityFactor(goalData.lifestyle!))
    : Number(goalData.tdee);
  const caloriesValue = Number(goalData.calories);
  const derived = useMemo(
    () => computeDerivedGoal({ ...goalData, currentWeight: String(projectionWeight), tdee: tdeeValue }),
    [goalData, projectionWeight, tdeeValue],
  );
  const durationLabel = formatGoalDuration(derived.daysToGoal);
  const kgPerWeekValue = derived.kgPerWeek;
  const isGainGoal = derived.isGain;
  const isMaintainGoal = normalizeGoalMode(goalData.goalType) === 'maintain';
  const showWhyBlock = measurementsStatus === 'available' &&
    Number.isFinite(bmrValue) &&
    Number.isFinite(tdeeValue) &&
    Number.isFinite(caloriesValue) &&
    bmrValue > 0 &&
    tdeeValue > 0 &&
    caloriesValue > 0;

  useEffect(() => {
    if (authStatus === 'unauthenticated') {
      navigate('/login');
      return;
    }
    if (authStatus !== 'authenticated' || !user?.id) return;
    setGoalData(EMPTY_GOAL_DATA);
    setRecordedWeight(null);
    setEditDraft(readGoalEditDraft(user.id));
    setIsEditGoalModalOpen(false);
    setEditInitialValues(EMPTY_GOAL_DATA);
    setSaveNotice(null);
    setSavingMacros(false);
    saveInFlight.current = false;
    void loadGoalState();
    return () => { loadRequestIdRef.current += 1; };
  }, [authStatus, user?.id, navigate, loadGoalState]);

  useEffect(() => {
    if (!user?.id) return;
    const onMeasurementsSaved = (event: Event) => {
      if ((event as CustomEvent<{ userId?: string }>).detail?.userId === user.id) void loadGoalState();
    };
    window.addEventListener('potok:measurements:saved', onMeasurementsSaved);
    return () => window.removeEventListener('potok:measurements:saved', onMeasurementsSaved);
  }, [user?.id, loadGoalState]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    console.debug('[goal:projection][goal-screen]', {
      weight: Number(goalData.currentWeight),
      targetWeight: Number(goalData.targetWeight),
      tdee: Number(goalData.tdee),
      calories: Number(goalData.calories),
      deficitPerDay: derived.deficitPerDay,
      surplusPerDay: derived.surplusPerDay,
      rateKgPerWeek: derived.kgPerWeek,
      daysToGoal: derived.daysToGoal,
      monthsToGoal: derived.monthsToGoal,
    });
  }, [goalData, derived]);

  const handleSetGoal = () => {
    setIsCreateGoalModalOpen(true);
  };

  const handleCalculate = (formData: GoalFormData) => {
    // Перенаправляем на страницу результатов с данными формы
    setIsCreateGoalModalOpen(false);
    navigate('/goal/result', { state: { formData } });
  };

  const handleEditGoal = () => {
    if (!hasGoal || !user?.id || savingMacros) return;
    const draft = readGoalEditDraft(user.id);
    setEditDraft(draft);
    setEditInitialValues(draft?.values ?? {
      calories: goalData.calories, proteins: goalData.proteins, fats: goalData.fats, carbs: goalData.carbs,
    });
    setIsEditGoalModalOpen(true);
  };

  const discardDraft = () => {
    if (!user?.id || !editDraft || savingMacros) return;
    clearGoalEditDraft(user.id, editDraft.attempt);
    setEditDraft(readGoalEditDraft(user.id));
    setSaveNotice(null);
  };

  const handleSaveEdit = async (data: GoalEditValues) => {
    const owner = user?.id;
    if (!owner || saveInFlight.current) throw new Error('Сохранение уже выполняется.');
    if (!isGoalEnergyConsistent(+data.calories, +data.proteins, +data.fats, +data.carbs)) {
      throw new Error('Калории и БЖУ не совпадают. Проверьте значения.');
    }
    saveInFlight.current = true;
    setSavingMacros(true);
    setSaveNotice(null);
    const attempt = storeGoalEditDraft(owner, data);
    if (attempt) setEditDraft({ attempt, values: data });
    try {
      const result = specialGoal
        ? await (async()=>{if(!premiumScope||premiumScope.goal!==specialGoal)throw Error('Обновите цель перед сохранением.');await savePremiumManualV19(owner,premiumScope,[+data.calories,+data.proteins,+data.fats,+data.carbs]);const scope=await readPremiumGoalScopeV19(owner);if(ownerRef.current===owner)setPremiumScope(scope);return {remoteSaved:true};})()
        : await goalService.saveUserGoal(owner, {
        calories: +data.calories, protein: +data.proteins, fat: +data.fats, carbs: +data.carbs,
      }, { confirmedOnly: true, macrosOnly: true });
      if (!result.remoteSaved) {
        throw new Error(attempt
          ? 'Сохранение не подтверждено. Черновик остался на этом устройстве. Попробуйте ещё раз.'
          : 'Сохранение не подтверждено. Черновик нельзя записать на этом устройстве. Повторите, не закрывая форму.');
      }
      if (attempt) clearGoalEditDraft(owner, attempt);
      if (ownerRef.current !== owner) return;
      setEditDraft(readGoalEditDraft(owner));
      setGoalData((previous) => ({ ...previous, ...data }));
      setSaveNotice({ type: 'success', text: 'Цель сохранена.' });
      void loadGoalState();
    } finally {
      if (ownerRef.current === owner) {
        saveInFlight.current = false;
        setSavingMacros(false);
      }
    }
  };

  const handleClose = () => {
    navigate('/');
  };

  // Расчет разницы в весе до цели
  const calculateWeightDifference = (): string => {
    if (!Number.isFinite(projectionWeight) || projectionWeight <= 0 || !goalData.targetWeight) return '-';
    
    const current = projectionWeight;
    const target = parseFloat(goalData.targetWeight);
    
    if (isNaN(current) || isNaN(target)) return '-';
    
    const difference = weightLeftToGoal(normalizeGoalMode(goalData.goalType), current, target);
    if (difference === null) return '-';
    
    // Округляем до одного знака после запятой
    return difference.toFixed(1);
  };

  const weightDifference = calculateWeightDifference();
  const targetReached = weightLeftToGoal(normalizeGoalMode(goalData.goalType), projectionWeight, Number(goalData.targetWeight)) === 0;
  const remainingLabel = !hasGoal ? '—'
    : isMaintainGoal ? 'Цель активна'
    : measurementsStatus !== 'available' ? 'Нет прогноза'
    : targetReached ? 'Цель достигнута'
    : durationLabel ? `около ${durationLabel}` : 'Нет прогноза';

  // Форматирование даты из YYYY-MM-DD в DD.MM.YYYY
  const formatDate = (dateString: string): string => {
    if (!dateString) return '-';
    
    try {
      const [year, month, day] = dateString.split('-');
      if (year && month && day) {
        return `${day}.${month}.${year}`;
      }
      return dateString;
    } catch (error) {
      return dateString;
    }
  };

  const fieldClasses = 'w-full max-w-full px-2 min-[376px]:px-4 py-2 min-[376px]:py-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder:text-gray-500 dark:placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-500';

  return (
    <div className="flex flex-col h-screen bg-white dark:bg-gray-900 overflow-hidden w-full min-w-[320px] max-w-full">
      <div className="max-w-[768px] mx-auto w-full flex flex-col h-full max-w-full overflow-hidden">
        {/* Header */}
        <header className="px-2 min-[376px]:px-4 py-3 min-[376px]:py-4 flex items-center justify-between border-b border-gray-200 dark:border-gray-700 flex-shrink-0 w-full max-w-full overflow-hidden">
          <div className="flex-1"></div>
          <h1 className="text-base min-[376px]:text-lg font-semibold text-gray-900 dark:text-white flex-1 text-center uppercase break-words overflow-wrap-anywhere">
            ТВОЯ ЦЕЛЬ
          </h1>
          <div className="flex-1 flex justify-end">
            <button
              onClick={handleClose}
              className="p-1.5 min-[376px]:p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors flex-shrink-0"
              aria-label="Закрыть"
            >
              <X className="w-5 h-5 min-[376px]:w-6 min-[376px]:h-6 text-gray-700 dark:text-gray-300" />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto min-h-0 px-2 min-[376px]:px-4 py-4 min-[376px]:py-6 w-full max-w-full overflow-hidden">
          {runtimeStatus === 'loading' && (
            <div className="mb-4 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700">
              Загрузка цели...
            </div>
          )}
          {runtimeStatus === 'offline' && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Работаем офлайн. Данные могут быть неактуальны.
              <button
                onClick={() => {
                  uiRuntimeAdapter.revalidate().finally(loadGoalState);
                }}
                className="ml-3 rounded-lg border border-amber-300 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
              >
                Обновить
              </button>
            </div>
          )}
          {runtimeStatus === 'recovery' && (
            <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-800">
              Идёт восстановление данных. Продолжаем безопасно.
            </div>
          )}
          {runtimeStatus === 'error' && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
              <div className="flex flex-col gap-2">
                <span>{runtimeMessage || 'Не удалось загрузить данные.'}</span>
                {trustMessage && <span className="text-xs text-red-700">{trustMessage}</span>}
                <button
                  onClick={() => {
                    uiRuntimeAdapter.recover().finally(loadGoalState);
                  }}
                  className="w-fit rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100"
                >
                  Повторить
                </button>
              </div>
            </div>
          )}
          {runtimeStatus === 'empty' && (
            <div className="mb-4 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700">
              Цель ещё не задана. Начните с расчёта.
            </div>
          )}
          {hasGoal && measurementsStatus === 'unavailable' && (
            <div role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Не удалось обновить вес из замеров. Прогноз временно недоступен.
              <button type="button" className="ml-2 underline" onClick={() => void loadGoalState()}>Повторить загрузку замеров</button>
            </div>
          )}
          {hasGoal && <>
          {/* Goal Summary Section */}
          <div className="space-y-3 min-[376px]:space-y-4 mb-4 min-[376px]:mb-6 w-full max-w-full overflow-hidden">
            <div className="flex items-center justify-between gap-2 w-full max-w-full overflow-hidden">
              <p className="text-xs min-[376px]:text-sm text-gray-600 dark:text-gray-400 flex-shrink-0">Цель:</p>
              <p className="text-sm min-[376px]:text-base font-medium text-gray-900 dark:text-white whitespace-nowrap flex-shrink-0">
                {goalData.goalType || '-'}
              </p>
            </div>
            <div className="grid grid-cols-1 min-[376px]:grid-cols-2 gap-3 min-[376px]:gap-4 w-full max-w-full">
              <div className="flex items-center justify-between gap-2 w-full max-w-full overflow-hidden">
                <p className="text-xs min-[376px]:text-sm text-gray-600 dark:text-gray-400 flex-shrink-0">{Number.isFinite(currentWeight) ? 'Текущий вес:' : 'Стартовый вес:'}</p>
                <p className="text-sm min-[376px]:text-base font-medium text-gray-900 dark:text-white whitespace-nowrap flex-shrink-0">
                  {projectionWeight > 0 ? `${projectionWeight} кг` : startWeight > 0 ? `${startWeight} кг` : '-'}
                </p>
              </div>
              {!specialGoal&&<><div className="flex items-center justify-between gap-2 w-full max-w-full overflow-hidden">
                <p className="text-xs min-[376px]:text-sm text-gray-600 dark:text-gray-400 flex-shrink-0">Целевой вес:</p>
                <p className="text-sm min-[376px]:text-base font-medium text-gray-900 dark:text-white whitespace-nowrap flex-shrink-0">
                  {goalData.targetWeight || '-'}
                </p>
              </div>
              <div className="flex items-center justify-between gap-2 w-full max-w-full overflow-hidden">
                <p className="text-xs min-[376px]:text-sm text-gray-600 dark:text-gray-400 flex-shrink-0">{isMaintainGoal ? 'Отклонение:' : 'До цели:'}</p>
                <p className="text-sm min-[376px]:text-base font-medium text-gray-900 dark:text-white whitespace-nowrap flex-shrink-0">
                  {weightDifference !== '-' ? `${weightDifference} кг` : '-'}
                </p>
              </div></>}
            </div>
            <div className="flex items-center justify-between gap-2 w-full max-w-full overflow-hidden">
              <p className="text-xs min-[376px]:text-sm text-gray-600 dark:text-gray-400 flex-shrink-0">Тренировки:</p>
              <p className="text-sm min-[376px]:text-base font-medium text-gray-900 dark:text-white whitespace-nowrap flex-shrink-0">
                {getTrainingPlaceLabel(goalData.trainingPlace)}
              </p>
            </div>
            <div className="grid grid-cols-1 min-[376px]:grid-cols-2 gap-3 min-[376px]:gap-4 w-full max-w-full">
              <div className="flex items-center justify-between gap-2 w-full max-w-full overflow-hidden">
                <p className="text-xs min-[376px]:text-sm text-gray-600 dark:text-gray-400 flex-shrink-0">Начало:</p>
                <p className="text-sm min-[376px]:text-base font-medium text-gray-900 dark:text-white whitespace-nowrap flex-shrink-0">
                  {formatDate(goalData.startDate)}
                </p>
              </div>
              {!specialGoal&&<div className="flex items-center justify-between gap-2 w-full max-w-full overflow-hidden">
                <p className="text-xs min-[376px]:text-sm text-gray-600 dark:text-gray-400 flex-shrink-0">Осталось:</p>
                <p className="text-sm min-[376px]:text-base font-medium text-gray-900 dark:text-white whitespace-nowrap flex-shrink-0">
                  {remainingLabel}
                </p>
              </div>}
            </div>
          </div>

          {/* Daily Calorie and Macronutrient Section */}
          <div className="mb-4 min-[376px]:mb-6 w-full max-w-full overflow-hidden">
            <h2 className="text-xs min-[376px]:text-sm text-gray-600 dark:text-gray-400 mb-3 min-[376px]:mb-4 break-words overflow-wrap-anywhere">
              Ваши суточные КБЖУ:
            </h2>
            <div className="grid grid-cols-2 gap-2 min-[376px]:gap-4 w-full max-w-full">
              <div className="w-full max-w-full overflow-hidden">
                <label className="block text-[10px] min-[376px]:text-xs font-medium text-gray-600 dark:text-gray-400 mb-1 break-words overflow-wrap-anywhere">
                  калории
                </label>
                <div className={`${fieldClasses} ${!goalData.calories ? 'text-gray-400' : ''} text-xs min-[376px]:text-sm w-full max-w-full`} style={{ boxSizing: 'border-box' }}>
                  {goalData.calories || '-'}
                </div>
              </div>
              <div className="w-full max-w-full overflow-hidden">
                <label className="block text-[10px] min-[376px]:text-xs font-medium text-gray-600 dark:text-gray-400 mb-1 break-words overflow-wrap-anywhere">
                  белки
                </label>
                <div className={`${fieldClasses} ${!goalData.proteins ? 'text-gray-400' : ''} text-xs min-[376px]:text-sm w-full max-w-full`} style={{ boxSizing: 'border-box' }}>
                  {goalData.proteins || '-'}
                </div>
              </div>
              <div className="w-full max-w-full overflow-hidden">
                <label className="block text-[10px] min-[376px]:text-xs font-medium text-gray-600 dark:text-gray-400 mb-1 break-words overflow-wrap-anywhere">
                  жиры
                </label>
                <div className={`${fieldClasses} ${!goalData.fats ? 'text-gray-400' : ''} text-xs min-[376px]:text-sm w-full max-w-full`} style={{ boxSizing: 'border-box' }}>
                  {goalData.fats || '-'}
                </div>
              </div>
              <div className="w-full max-w-full overflow-hidden">
                <label className="block text-[10px] min-[376px]:text-xs font-medium text-gray-600 dark:text-gray-400 mb-1 break-words overflow-wrap-anywhere">
                  углеводы
                </label>
                <div className={`${fieldClasses} ${!goalData.carbs ? 'text-gray-400' : ''} text-xs min-[376px]:text-sm w-full max-w-full`} style={{ boxSizing: 'border-box' }}>
                  {goalData.carbs || '-'}
                </div>
              </div>
            </div>
          </div>
          <LowGoalCaloriesWarning calories={caloriesValue} />
          {showWhyBlock && (
            <div className="mb-4 w-full max-w-full">
              <button
                type="button"
                onClick={() => setIsWhyOpen((prev) => !prev)}
                className="w-full rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-left text-sm font-semibold text-gray-800 hover:bg-green-100 focus:outline-none focus:ring-2 focus:ring-green-200 transition-colors"
              >
                Почему так?
              </button>
              {isWhyOpen && (
                <div className="mt-3 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-xs text-gray-700">
                  <p>Ваши текущие КБЖУ: {goalData.proteins} г белка, {goalData.fats} г жиров и {goalData.carbs} г углеводов. Калории соответствуют этим значениям.</p>
                  <p>Расход энергии ниже — расчётная оценка с учётом активности{canRecalculateExpenditure ? ' и последнего записанного веса' : ''}. После записи нового веса сохранённые КБЖУ сами не меняются.</p>
                  {specialGoal ? <p>Цель оценивается по составу тела и тренировочному прогрессу, а не только по весу. Расход около {Math.round(tdeeValue)} ккал. Сохранённые КБЖУ не меняются сами.</p> : isMaintainGoal ? (
                    <>
                      <p>Ваш базовый обмен — около {Math.round(bmrValue)} ккал, расход с учётом активности — около {Math.round(tdeeValue)} ккал в день.</p>
                      <p>Для поддержания веса ориентир — примерно {Math.round(tdeeValue)} ккал в день. Сейчас вы выбрали {Math.round(caloriesValue)} ккал в день ({caloriesValue >= tdeeValue ? '+' : '−'}{Math.abs(Math.round(caloriesValue - tdeeValue))} ккал к расчётному расходу).</p>
                      <p>У поддержки веса нет даты достижения: цель действует постоянно. Реальный вес можно отслеживать в «Замерах».</p>
                    </>
                  ) : isGainGoal ? (
                    caloriesValue > tdeeValue ? (
                      <>
                        <p>Ваш базовый обмен — {Math.round(bmrValue)} ккал.</p>
                        <p>С учётом активности вы тратите примерно {Math.round(tdeeValue)} ккал в день.</p>
                        <p>
                          При выбранном калораже разница с расчётным расходом составляет +{Math.round(caloriesValue - tdeeValue)} ккал/день →{' '}
                          {Math.round(caloriesValue)} ккал/день.
                        </p>
                        <p>
                          Оценка темпа: около {Number.isFinite(kgPerWeekValue) ? kgPerWeekValue.toFixed(2) : '0.00'} кг/нед.
                        </p>
                        {durationLabel && (
                          <p>Примерный срок: {durationLabel}, если текущий темп сохранится.</p>
                        )}
                      </>
                    ) : (
                      <>
                        <p>Сейчас калораж не даёт профицит относительно вашего расхода.</p>
                        <p>Чтобы набирать массу, нужно быть в плюсе: хотя бы +150–300 ккал/день.</p>
                        <p>При выбранных калориях срок достижения цели оценить нельзя. Если хотите набирать массу, можно изменить калории.</p>
                      </>
                    )
                  ) : (
                    <>
                      <p>Ваш базовый обмен — около {Math.round(bmrValue)} ккал.</p>
                      <p>Расход с учётом активности — около {Math.round(tdeeValue)} ккал.</p>
                      {caloriesValue < tdeeValue ? (
                        <>
                          <p>
                            При выбранном калораже разница с расчётным расходом составляет {Math.round(tdeeValue - caloriesValue)} ккал/день →{' '}
                            {Math.round(caloriesValue)} ккал/день.
                          </p>
                          {caloriesValue < bmrValue ? (
                            <>
                              <p className="text-red-600">
                                Обратите внимание: калории ниже вашего базового обмена.
                              </p>
                              <p className="text-red-600">
                                Мы не рекомендуем выходить на калории ниже вашего обмена — это может навредить здоровью.
                              </p>
                              <p className="text-red-600">
                                При плохом самочувствии обратитесь к врачу.
                              </p>
                            </>
                          ) : (
                            <p>
                              Оценка темпа: около {Number.isFinite(kgPerWeekValue) ? kgPerWeekValue.toFixed(2) : '0.00'} кг/нед.
                            </p>
                          )}
                          {durationLabel && (
                            <p>Примерный срок: {durationLabel}, если текущий темп сохранится.</p>
                          )}
                        </>
                      ) : (
                        <>
                          <p>Сейчас калораж не даёт дефицит относительно вашего расхода.</p>
                          <p>Чтобы снижать вес, нужен минус: хотя бы 150–300 ккал/день.</p>
                          <p>При выбранных калориях срок достижения цели оценить нельзя. Если хотите снижать вес, можно изменить калории.</p>
                        </>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          </>}

          {isStagingGoalPreferencesEnabledV18() && authStatus === 'authenticated' && user?.id && <Suspense fallback={null}><StagingGoalFoodPreferencesV18 key={user.id} accountId={user.id}/></Suspense>}

          {/* AI Advice Block */}
          {SHOW_GOAL_PDF_RECOMMENDATIONS && <AiAdviceBlock />}

          {/* Action Buttons */}
          <div className="pt-4 min-[376px]:pt-6 pb-4 min-[376px]:pb-6 w-full max-w-full overflow-hidden">
            {editDraft && (
              <div className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                Есть черновик КБЖУ. Он не меняет норму, пока сохранение не подтверждено.
                <div className="mt-2 flex gap-3">
                  {hasGoal && <button type="button" className="underline" disabled={savingMacros} onClick={handleEditGoal}>Открыть черновик</button>}
                  <button type="button" className="underline" disabled={savingMacros} onClick={discardDraft}>Удалить черновик</button>
                </div>
              </div>
            )}
            {saveNotice && (
              <div
                className={`mb-3 rounded-lg px-3 py-2 text-xs ${
                  saveNotice.type === 'success'
                    ? 'border border-green-200 bg-green-50 text-green-700'
                    : saveNotice.type === 'warning'
                      ? 'border border-amber-200 bg-amber-50 text-amber-800'
                      : 'border border-red-200 bg-red-50 text-red-700'
                }`}
              >
                {saveNotice.text}
              </div>
            )}
            {(runtimeStatus === 'active' || runtimeStatus === 'empty') && <button
              onClick={handleSetGoal}
              style={{ height: '40px', minHeight: '40px', maxHeight: '40px', boxSizing: 'border-box' }}
              className="w-full max-w-full min-[768px]:button-limited px-2 min-[376px]:px-2.5 flex items-center justify-center rounded-xl font-semibold text-xs min-[376px]:text-base uppercase bg-gray-900 text-white dark:bg-white dark:text-gray-900 hover:bg-gray-800 dark:hover:bg-gray-100 transition-colors mb-2 min-[376px]:mb-3"
            >
              {hasGoal ? 'ИЗМЕНИТЬ ЦЕЛЬ' : 'ЗАДАТЬ ЦЕЛЬ'}
            </button>}
            {hasGoal && <button
              onClick={handleEditGoal}
              style={{ height: '40px', minHeight: '40px', maxHeight: '40px', boxSizing: 'border-box' }}
              className="w-full max-w-full min-[768px]:button-limited px-2 min-[376px]:px-2.5 flex items-center justify-center rounded-xl font-semibold text-xs min-[376px]:text-base uppercase bg-white dark:bg-gray-800 border-2 border-gray-900 dark:border-gray-300 text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors mb-2 min-[376px]:mb-3 break-words overflow-wrap-anywhere"
            >
              НАСТРОИТЬ КБЖУ
            </button>}
          </div>
        </main>
      </div>

      {/* Create Goal Modal */}
      <CreateGoalModal
        isOpen={isCreateGoalModalOpen}
        onClose={() => setIsCreateGoalModalOpen(false)}
        onCalculate={handleCalculate}
        initialForm={resumedForm??premiumInitial}
        premiumScope={premiumScope}
        onPremiumPreview={user?.id?input=>previewPremiumGoalV19(user.id,input):undefined}
        onPremiumSave={user?.id&&premiumScope?async(input:PremiumGoalInputV19,preview:GoalPreviewV19)=>{const owner=user.id;await savePremiumGoalV19(owner,premiumScope,input,preview);if(ownerRef.current!==owner)return;setIsCreateGoalModalOpen(false);setSaveNotice({type:'success',text:'Цель сохранена.'});await loadGoalState();const scope=await readPremiumGoalScopeV19(owner);if(ownerRef.current===owner)setPremiumScope(scope);}:undefined}
      />

      {/* Edit Goal Modal */}
      <EditGoalModal
        isOpen={isEditGoalModalOpen}
        onClose={() => setIsEditGoalModalOpen(false)}
        onSave={handleSaveEdit}
        initialData={editInitialValues}
        bmr={Number.isFinite(bmrValue) ? bmrValue : null}
        weight={Number.isFinite(projectionWeight) && projectionWeight > 0 ? projectionWeight : startWeight || null}
      />
    </div>
  );
};

export default Goal;
