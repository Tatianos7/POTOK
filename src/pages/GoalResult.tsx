import StagingMenuCalorieRangeV64 from '../components/StagingMenuCalorieRangeV64';
import {isStagingPremiumGoalEnabledV19} from '../services/stagingPremiumGoalV19';
import {readPremiumGoalScopeV19} from '../services/stagingPremiumGoalClientV19';
import { useRef, useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { X } from 'lucide-react';
import { GoalFormData } from '../components/CreateGoalModal';
import { goalService, type GoalTrainingPlace } from '../services/goalService';
import { profileService } from '../services/profileService';
import { uiRuntimeAdapter } from '../services/uiRuntimeAdapter';
import { computeGoalPlan, formatGoalDuration, getAutomaticGoalPlanBlock, MIN_AUTOMATIC_GOAL_CALORIES } from '../utils/goalProjection';
import { aiRecommendationsService, type DayAnalysisContext } from '../services/aiRecommendationsService';
import { getLocalDayKey } from '../utils/dayKey';
import { GOAL_LOSS_INTENSITIES, validateGoalInput } from '../utils/goalValidation';

interface CalculatedResult {
  bmr: number;
  tdee: number;
  calories: number;
  proteins: number;
  fats: number;
  carbs: number;
  macrosAdjusted: boolean;
  monthsToGoal: number;
  daysToGoal: number;
  deficitPerDay?: number;
  surplusPerDay?: number;
  kgPerWeek?: number;
}

const normalizeGoal = (goal: string) => (goal === 'weight-loss' || goal === 'gain' ? goal : 'maintain');

const getEffectiveTargetWeight = (data: GoalFormData): number => {
  const weight = Number(data.weight);
  const targetWeight = Number(data.targetWeight);
  return normalizeGoal(data.goal) === 'maintain' || !Number.isFinite(targetWeight) ? weight : targetWeight;
};

const planForForm = (form: GoalFormData) => computeGoalPlan({
  gender: form.gender,
  age: Number(form.age),
  weight: Number(form.weight),
  height: Number(form.height),
  lifestyle: form.lifestyle,
  goal: normalizeGoal(form.goal),
  intensity: form.intensity,
  targetWeight: getEffectiveTargetWeight(form),
});

const GoalResult = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const guided=isStagingPremiumGoalEnabledV19();
  const ownerRef=useRef(user?.id);ownerRef.current=user?.id;
  const alive=useRef(true);useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const formData = useMemo<GoalFormData | null>(() => {
    if(guided&&location.state?.guidedOwnerId!==user?.id)return null;
    const data = location.state?.formData;
    return data ? { ...data, trainingPlace: data.trainingPlace ?? 'home' } : null;
  }, [location.state,guided,user?.id]);
  const validation = formData && validateGoalInput(formData);
  const validationError = validation && !validation.isValid
    ? (validation.errors.targetWeight ?? 'Проверьте данные цели и попробуйте рассчитать её снова.')
    : null;
  const result = useMemo<CalculatedResult | null>(() => {
    if (!formData || validationError) return null;
    const plan = planForForm(formData);
    return { ...plan, ...plan.timeline };
  }, [formData, validationError]);
  const [saveNotice, setSaveNotice] = useState<{ type: 'error'; text: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const saveInFlightRef = useRef(false);

  useEffect(() => {
    if (!user) navigate('/login');
    else if (!formData) navigate('/goal');
    setSaveNotice(null);
  }, [user, navigate, formData]);

  useEffect(() => {
    if (!user || !formData || !result || getAutomaticGoalPlanBlock(result, Number(formData.age))) return;
    void uiRuntimeAdapter.getDecisionSupport({
      decision_type: 'goal_change',
      emotional_state: 'neutral',
      trust_level: 50,
      history_pattern: `Оценка срока: ${formatGoalDuration(result.daysToGoal) ?? "нет прогноза"}.`,
      user_mode: 'Manual',
      screen: 'GoalResult',
      subscription_state: user.hasPremium ? 'Premium' : 'Free',
      safety_flags: [],
    });
  }, [user, formData, result]);

  // Маппинг образа жизни
  const getLifestyleLabel = (lifestyle: string): string => {
    const labels: Record<string, string> = {
      'sedentary': 'Сидячий и малоподвижный',
      'light': 'Легкая активность',
      'moderate': 'Средняя активность',
      'high': 'Высокая активность',
      'very-high': 'Очень высокая активность',
    };
    return labels[lifestyle] || lifestyle;
  };

  // Маппинг количества тренировок
  const getWorkoutsPerWeek = (lifestyle: string): string => {
    const workouts: Record<string, string> = {
      'sedentary': '0',
      'light': '1-3',
      'moderate': '2-3',
      'high': '4-5',
      'very-high': '6-7',
    };
    return workouts[lifestyle] || '-';
  };

  const getTrainingPlaceLabel = (trainingPlace: GoalTrainingPlace | string): string => {
    if (trainingPlace === 'none') return 'Без тренировок';
    if (trainingPlace === 'gym') return 'В зале';
    return 'Дома / на улице';
  };

  const handleSave = async () => {
    if (!user?.id || !formData || !result || !validateGoalInput(formData).isValid || getAutomaticGoalPlanBlock(result, Number(formData.age))) return;
    if (saveInFlightRef.current) return;
    const owner=user.id;
    saveInFlightRef.current = true;
    setIsSaving(true);
    setSaveNotice(null);
    try {
      const effectiveTargetWeight = getEffectiveTargetWeight(formData);

      const goalTypeMap: Record<string, string> = {
        'weight-loss': 'Похудение',
        'maintain': 'Поддержка формы',
        'gain': 'Набор массы',
      };

      const startDate = getLocalDayKey();
      const isMaintainGoal = normalizeGoal(formData.goal) === 'maintain';
      
      // Store the initial estimate using the same number of days as the preview.
      const durationDays = Math.ceil(result.daysToGoal);
      let endDate: string | null = null;
      if (!isMaintainGoal && Number.isFinite(durationDays) && durationDays > 0) {
        const endDateObj = new Date();
        endDateObj.setDate(endDateObj.getDate() + durationDays);
        endDate = getLocalDayKey(endDateObj);
      }

      if (import.meta.env.DEV) {
        console.debug('[goal:projection][save]', {
          weight: Number(formData.weight),
          targetWeight: effectiveTargetWeight,
          tdee: result.tdee,
          calories: result.calories,
          deficitPerDay: result.deficitPerDay ?? 0,
          surplusPerDay: result.surplusPerDay ?? 0,
          rateKgPerWeek: result.kgPerWeek ?? 0,
          daysToGoal: result.daysToGoal,
          monthsToGoal: result.monthsToGoal,
        });
      }

      const stageContext=isStagingPremiumGoalEnabledV19()&&(!guided||location.state?.guidedPremium===true)&&formData.trainingKind?{trainingKind:formData.trainingKind,bodyFat:formData.bodyFat?.trim()?Number(formData.bodyFat):null}:undefined;
      if(guided&&location.state?.guidedPremium===true&&!stageContext)throw Error('Не удалось подтвердить параметры Premium');
      if(stageContext)await readPremiumGoalScopeV19(user.id);
      if(!alive.current||ownerRef.current!==owner)return;
      const saveResult = await goalService.saveUserGoal(user.id, {
        calories: result.calories,
        protein: result.proteins,
        fat: result.fats,
        carbs: result.carbs,
        goal_type: goalTypeMap[formData.goal] || formData.goal,
        current_weight: Number(formData.weight),
        target_weight: effectiveTargetWeight,
        start_date: startDate,
        end_date: endDate,
        months_to_goal: isMaintainGoal ? 0 : result.monthsToGoal,
        bmr: Math.round(result.bmr),
        tdee: Math.round(result.tdee),
        training_place: formData.trainingPlace || 'home',
        gender: formData.gender,
        age: Number(formData.age),
        height: Number(formData.height),
        lifestyle: formData.lifestyle,
        intensity: formData.intensity,
      }, { confirmedOnly: true, ...(stageContext?{stagingPremiumContext:stageContext}:{}) });

      if (!saveResult.remoteSaved) {
        setSaveNotice({ type: 'error', text: 'Не удалось подтвердить сохранение. Повторите попытку. Дневник использует только сохранённую цель.' });
        return;
      }

      if(!alive.current||ownerRef.current!==owner)return;
      navigate(guided?'/goal/ready':'/goal',guided?{replace:true}:undefined);

      const today = getLocalDayKey();
      const context: DayAnalysisContext = {
        date: today,
        totals: { calories: 0, protein: 0, fat: 0, carbs: 0, weight: 0 },
        meals: { breakfast: 0, lunch: 0, dinner: 0, snack: 0 },
        goals: {
          calories: Math.round(result.calories),
          protein: result.proteins,
          fat: result.fats,
          carbs: result.carbs,
        },
      };
      void aiRecommendationsService
        .queueDayRecommendation(user.id, context, `goal-${user.id}-${today}`)
        .catch(() => {});

      void profileService.saveProfile(user.id, {
        age: Number(formData.age),
        height: Number(formData.height),
        goal: goalTypeMap[formData.goal] || formData.goal,
      }).catch(() => undefined);
    } catch (error) {
      setSaveNotice({ type: 'error', text: 'Не удалось сохранить цель.' });
    } finally {
      saveInFlightRef.current = false;
      setIsSaving(false);
    }
  };

  const handleClose = () => {
    navigate('/goal');
  };

  if (validationError) {
    return (
      <div
        className="flex flex-col bg-white dark:bg-gray-900 overflow-hidden"
        style={guided?{minHeight:'100dvh'}:{minWidth:'320px',maxHeight:'90dvh',height:'auto'}}
      >
        <div className="mx-auto w-full flex flex-col" style={guided?{maxWidth:560,minHeight:'100dvh'}:{maxWidth:480,maxHeight:'90dvh'}}>
          <header className="px-4 py-3 flex items-center justify-between">
            <div className="w-6" />
            <h1 className="text-sm font-semibold text-gray-900 dark:text-white uppercase tracking-wide">
              ВАШИ РЕЗУЛЬТАТЫ
            </h1>
            <button
              onClick={handleClose}
              className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
              aria-label="Закрыть"
            >
              <X className="w-5 h-5 text-gray-700 dark:text-gray-300" />
            </button>
          </header>
          <main className="px-5 pb-5">
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {validationError}
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="mt-4 w-full rounded-full border border-gray-900 dark:border-gray-300 py-3 text-sm font-semibold uppercase text-gray-900 dark:text-white hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors"
            >
              Вернуться к цели
            </button>
          </main>
        </div>
      </div>
    );
  }

  if (!formData || !result) {
    return (
      <div className="flex flex-col h-screen bg-white dark:bg-gray-900 overflow-hidden" style={{ minWidth: '360px' }}>
        <div className="max-w-[768px] mx-auto w-full flex flex-col h-full items-center justify-center">
          <p className="text-gray-500 dark:text-gray-400">Загрузка...</p>
        </div>
      </div>
    );
  }

  const planBlock = getAutomaticGoalPlanBlock(result, Number(formData.age));
  const canSave = planBlock === null;
  const durationLabel = canSave ? formatGoalDuration(result.daysToGoal) : null;
  const alternatives = !canSave && formData.goal === 'weight-loss'
    ? GOAL_LOSS_INTENSITIES.filter((intensity) => intensity !== formData.intensity && getAutomaticGoalPlanBlock(planForForm({ ...formData, intensity }), Number(formData.age)) === null)
    : [];
  const returnToInputs = () => navigate('/goal', { replace: true, state: { resumeGoalForm: formData, ...(guided?{guidedOwnerId:user?.id,guidedPremium:location.state?.guidedPremium===true}:{}) } });

  return (
    <div
      className="flex flex-col bg-white dark:bg-gray-900 overflow-hidden"
      style={guided?{minHeight:'100dvh'}:{minWidth:'320px',maxHeight:'90dvh',height:'auto'}}
    >
      <div className="mx-auto w-full flex flex-col" style={guided?{maxWidth:560,minHeight:'100dvh'}:{maxWidth:480,maxHeight:'90dvh'}}>
        <header className="px-4 py-3 flex items-center justify-between">
          <div className="w-6" />
          <h1 className="text-sm font-semibold text-gray-900 dark:text-white uppercase tracking-wide">
            ВАШИ РЕЗУЛЬТАТЫ
          </h1>
          <button
            onClick={handleClose}
            disabled={guided&&isSaving}
            className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
        </header>

        <main className="flex-1 overflow-y-auto min-h-0 px-5 pb-4">
          {guided&&<div className="mb-4"><p className="text-xs font-medium text-emerald-700">{location.state?.guidedPremium?'Шаг 2 из 3':'Шаг 2 из 2'}</p><h2 className="mt-1 text-lg font-semibold">Твой результат</h2><p className="mt-1 text-sm text-gray-600 dark:text-gray-300">Проверь расчёт и сохрани цель.</p></div>}
          <div className="space-y-3 text-sm text-gray-900 dark:text-white">
            <p>
              Ваш возраст: <span className="font-medium">{formData.age} лет</span>
            </p>
            <p>
              Ваш вес: <span className="font-medium">{formData.weight} кг</span>
            </p>
            {normalizeGoal(formData.goal) !== 'maintain' && formData.targetWeight && (
              <p>
                Ваша цель: <span className="font-medium">{formData.targetWeight} кг</span>
              </p>
            )}
            <p>
              Образ жизни: <span className="font-medium">{getLifestyleLabel(formData.lifestyle)}</span>
            </p>
            <p>
              Кол-во тренировок в неделю: <span className="font-medium">{getWorkoutsPerWeek(formData.lifestyle)}</span>
            </p>
            <p>
              Тренировки: <span className="font-medium">{getTrainingPlaceLabel(formData.trainingPlace)}</span>
            </p>
          </div>

          {durationLabel && (
            <p className="mt-4 text-sm text-gray-900 dark:text-white">
              Примерный срок: <span className="font-medium">{durationLabel}</span>, если текущий темп сохранится.
            </p>
          )}
          <div className="mt-4 space-y-2 text-sm text-gray-600 dark:text-gray-400">
            <p>
              BMR (базовый метаболизм):{' '}
              <span className="font-medium text-gray-900 dark:text-white">{Math.round(result.bmr)} ккал</span>
            </p>
            <p>
              TDEE (общий расход энергии):{' '}
              <span className="font-medium text-gray-900 dark:text-white">{Math.round(result.tdee)} ккал</span>
            </p>
          </div>

          {canSave && <>
            <div className="mt-4 text-sm text-gray-700 dark:text-gray-300">
              Ваш суточный калораж:
            </div>

            <div className="mt-2 grid grid-cols-2 min-[360px]:grid-cols-4 gap-2">
              <div className="flex flex-col items-center gap-1">
                <span className="text-[11px] text-gray-600 dark:text-gray-400">калории</span>
                <div className="w-full rounded-full border border-gray-300 dark:border-gray-600 px-3 py-1 text-center text-sm font-medium text-gray-900 dark:text-white">
                  {result.calories}
                </div>
              </div>
              <div className="flex flex-col items-center gap-1">
                <span className="text-[11px] text-gray-600 dark:text-gray-400">белки</span>
                <div className="w-full rounded-full border border-gray-300 dark:border-gray-600 px-3 py-1 text-center text-sm font-medium text-gray-900 dark:text-white">
                  {result.proteins}
                </div>
              </div>
              <div className="flex flex-col items-center gap-1">
                <span className="text-[11px] text-gray-600 dark:text-gray-400">жиры</span>
                <div className="w-full rounded-full border border-gray-300 dark:border-gray-600 px-3 py-1 text-center text-sm font-medium text-gray-900 dark:text-white">
                  {result.fats}
                </div>
              </div>
              <div className="flex flex-col items-center gap-1">
                <span className="text-[11px] text-gray-600 dark:text-gray-400">углеводы</span>
                <div className="w-full rounded-full border border-gray-300 dark:border-gray-600 px-3 py-1 text-center text-sm font-medium text-gray-900 dark:text-white">
                  {result.carbs}
                </div>
              </div>
            </div>
            <StagingMenuCalorieRangeV64 calories={result.calories} enabled={guided&&location.state?.guidedPremium===true}/>
            {result.macrosAdjusted && (
              <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">
                Соотношение БЖУ скорректировано с учётом возрастных диапазонов. Суточная калорийность не изменилась.
              </p>
            )}
          </>}

        </main>

        <div
          className="px-5 pt-2 pb-4 border-t border-gray-100 dark:border-gray-800"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)' }}
        >
          {canSave ? (
            <button type="button" onClick={handleSave} disabled={isSaving}
              className={guided?'min-h-12 w-full rounded-xl bg-emerald-700 py-3 text-sm font-semibold text-white disabled:opacity-50':'w-full rounded-full border border-gray-900 dark:border-gray-300 py-3 text-sm font-semibold uppercase text-gray-900 dark:text-white disabled:opacity-50'}>
              {isSaving ? 'Сохраняем…' : guided?'Сохранить и продолжить':'СОХРАНИТЬ'}
            </button>
          ) : (
            <div className="space-y-2 text-sm">
              <p role="alert" className="rounded-lg bg-amber-50 p-2 text-amber-900">
                {planBlock === 'below_minimum'
                  ? `Расчёт ниже ${MIN_AUTOMATIC_GOAL_CALORIES} ккал. Такой план нельзя выбрать автоматически.`
                  : 'Не удалось подобрать БЖУ в возрастных диапазонах для рассчитанной калорийности.'} Цель не изменена.
              </p>
              {alternatives.length > 0 ? (
                <p className="text-gray-700 dark:text-gray-300">Пересчитать с другой интенсивностью:</p>
              ) : (
                <p className="text-gray-700 dark:text-gray-300">
                  Не получилось подобрать подходящий план автоматически. Можно изменить параметры цели или вернуться в «Цели», не меняя сохранённую норму.
                </p>
              )}
              {alternatives.map((intensity) => (
                <button key={intensity} type="button" className="mr-2 rounded-lg border px-3 py-2"
                  onClick={() => navigate('/goal/result', { replace: true, state: { formData: { ...formData, intensity }, ...(guided?{guidedOwnerId:user?.id,guidedPremium:location.state?.guidedPremium===true}:{}) } })}>
                  Пересчитать с {intensity}%
                </button>
              ))}
              <button type="button" className="rounded-lg border px-3 py-2" onClick={returnToInputs}>Изменить параметры</button>
              {alternatives.length === 0 && (
                <button type="button" className="ml-2 rounded-lg border px-3 py-2" onClick={handleClose}>Вернуться в «Цели»</button>
              )}
            </div>
          )}
          {guided&&canSave&&<button type="button" disabled={isSaving} onClick={returnToInputs} className="min-h-11 mt-2 w-full text-sm text-emerald-700">Изменить параметры</button>}
          {saveNotice && (
            <p
              role="alert"
              className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            >
              {saveNotice.text}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default GoalResult;
