import StagingMenuCalorieRangeV64 from './StagingMenuCalorieRangeV64';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import { X, Check } from 'lucide-react';
import { ACTIVITY_HINTS } from '../constants/activityHints';
import {isSpecialGoalV19,strengthSelectedV19,premiumGoalIssueTextV19,isCutIntensityV60,formatCutIntensityV60,type GoalScopeV19,type GoalPreviewV19,type PremiumGoalInputV19,type TrainingKindV19} from '../services/stagingPremiumGoalV19';
import BaseInput from './ui/BaseInput';
import { GOAL_LOSS_INTENSITIES, GOAL_TARGET_STEP, getGoalTargetRange, isGoalTargetStep, validateGoalInput, type GoalInputField } from '../utils/goalValidation';

interface CreateGoalModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCalculate: (data: GoalFormData) => void;
  initialForm?: GoalFormData;
  premiumScope?: GoalScopeV19|null;
  guided?: boolean;
  foodPreferences?: ReactNode;
  foodPreferencesUncommitted?: boolean;
  onPremiumPreview?: (data:PremiumGoalInputV19)=>Promise<GoalPreviewV19>;
  onPremiumSave?: (data:PremiumGoalInputV19,preview:GoalPreviewV19)=>Promise<void>;
}

export interface GoalFormData {
  gender: 'male' | 'female';
  age: string;
  weight: string;
  height: string;
  lifestyle: string;
  trainingPlace: 'none' | 'home' | 'gym';
  goal: string;
  targetWeight: string;
  intensity: string;
  trainingKind?:TrainingKindV19;
  bodyFat?:string;
}

function PremiumGoalSection({enabled,title,children}:{enabled:boolean;title:string;children:ReactNode}){return enabled?<section aria-label={title} className="rounded-2xl border p-3 space-y-3 scroll-mt-24"><h2 className="text-base font-semibold">{title}</h2>{children}</section>:<>{children}</>;}

const CreateGoalModal = ({ isOpen, onClose, onCalculate, initialForm,premiumScope,guided=false,foodPreferences,foodPreferencesUncommitted=false,onPremiumPreview,onPremiumSave }: CreateGoalModalProps) => {
  const [openLifestyleHint, setOpenLifestyleHint] = useState<string | null>(null);
  const [hintPosition, setHintPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const lifestyleHintRef = useRef<HTMLDivElement | null>(null);
  const modalBodyRef = useRef<HTMLDivElement | null>(null);
  const [formData, setFormData] = useState<GoalFormData>(initialForm ?? {
    gender: 'female',
    age: '',
    weight: '',
    height: '',
    lifestyle: '',
    trainingPlace: 'home',
    goal: '',
    targetWeight: '55',
    intensity: '10',
  });
  const [premiumPreview,setPremiumPreview]=useState<{input:PremiumGoalInputV19;preview:GoalPreviewV19}|null>(null);
  const [premiumBusy,setPremiumBusy]=useState(false),[premiumNotice,setPremiumNotice]=useState('');
  const premiumFence=useRef(0);
  const offeredCut=!!premiumPreview&&premiumPreview.input.goal==='cut'&&premiumPreview.preview.intensity<premiumPreview.input.intensity;
  const savedCut=initialForm?.goal==='cut'&&isCutIntensityV60(Number(initialForm.intensity))&&!['10','15'].includes(initialForm.intensity)?initialForm.intensity:null;
  const cutOfferNotice=offeredCut&&premiumPreview?`Дефицит ${formatCutIntensityV60(premiumPreview.input.intensity)}% не помещается в ограничения КБЖУ. Предлагаем меньший — ${formatCutIntensityV60(premiumPreview.preview.intensity)}%. Сохраните цель, только если согласны.`:null;
  const special=isSpecialGoalV19(formData.goal);
  const recompAvailable=formData.trainingPlace!=='none'&&strengthSelectedV19(formData.trainingKind??'none');
  const clearPremiumPreview=()=>{++premiumFence.current;setPremiumPreview(null);setPremiumBusy(false);setPremiumNotice('');};
  useEffect(()=>{if(isOpen&&(premiumScope||guided)&&initialForm){setFormData(initialForm);}clearPremiumPreview();},[isOpen,premiumScope?.revision,guided]);
  useEffect(()=>{if(!premiumScope&&special){clearPremiumPreview();}},[premiumScope,special]);
  const [validationErrors, setValidationErrors] = useState<Partial<Record<GoalInputField, string>>>({});

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
      setOpenLifestyleHint(null);
      setHintPosition(null);
      setValidationErrors({});
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  useEffect(() => {
    if (!openLifestyleHint) return;
    const modalBodyNode = modalBodyRef.current;

    const updateHintPosition = () => {
      const trigger = document.querySelector<HTMLElement>(`[data-lifestyle-hint-trigger="${openLifestyleHint}"]`);
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const width = Math.min(320, Math.max(240, viewportWidth - 24));
      const approxHeight = 170;
      const left = Math.max(12, Math.min(rect.right - width, viewportWidth - width - 12));
      const shouldPlaceAbove = rect.bottom + 8 + approxHeight > viewportHeight - 12;
      const top = shouldPlaceAbove
        ? Math.max(12, rect.top - approxHeight - 8)
        : Math.min(rect.bottom + 8, viewportHeight - 12);
      setHintPosition({ top, left, width });
    };

    updateHintPosition();

    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      const isTrigger = target instanceof HTMLElement && Boolean(target.closest('[data-lifestyle-hint-trigger]'));
      if (isTrigger) return;
      if (lifestyleHintRef.current && target && !lifestyleHintRef.current.contains(target)) {
        setOpenLifestyleHint(null);
        setHintPosition(null);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenLifestyleHint(null);
        setHintPosition(null);
      }
    };

    const onScrollOrResize = () => {
      updateHintPosition();
    };

    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    modalBodyNode?.addEventListener('scroll', onScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      modalBodyNode?.removeEventListener('scroll', onScrollOrResize);
    };
  }, [openLifestyleHint]);

  useEffect(()=>{if(guided&&premiumPreview)modalBodyRef.current?.scrollTo({top:0});},[guided,premiumPreview]);
  if (!isOpen) return null;

  const changeMode = formData.goal === 'weight-loss' || formData.goal === 'gain' ? formData.goal : null;
  const weight = Number(formData.weight);
  const height = Number(formData.height);
  const lossUnavailable = getGoalTargetRange('weight-loss', weight, height)?.unavailable;
  const range = changeMode ? getGoalTargetRange(changeMode, weight, height) : null;
  const rawTarget = Number(formData.targetWeight);
  const target = range && !range.unavailable
    ? (rawTarget >= range.min && rawTarget <= range.max && isGoalTargetStep(rawTarget)
      ? rawTarget
      : Math.min(range.max, Math.max(range.min, Math.round((weight + (changeMode === 'gain' ? 5 : -5)) * 10) / 10)))
    : null;
  const targetProgress = range && target !== null && range.max > range.min
    ? (target - range.min) / (range.max - range.min) : 1;
  const targetProgressClamped = Math.min(0.98, Math.max(0.02, targetProgress));

  const handleChange = (field: keyof GoalFormData) => (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    if (field in validationErrors || ((field === 'weight' || field === 'height' || field === 'goal') && validationErrors.targetWeight)) {
      setValidationErrors((prev) => {
        const next = { ...prev };
        delete next[field as GoalInputField];
        if (field === 'weight' || field === 'height' || field === 'goal') {
          delete next.targetWeight;
        }
        return next;
      });
    }
    if(premiumScope&&(field==='trainingKind'||field==='trainingPlace'))setValidationErrors(errors=>({...errors,goal:undefined}));
    clearPremiumPreview();
    setFormData((prev) => {
      const next={...prev,[field]:e.target.value};
      if(field==='trainingPlace'&&premiumScope)next.trainingKind=e.target.value==='none'?'none':undefined;
      if(field==='goal'&&isSpecialGoalV19(e.target.value))next.intensity=e.target.value==='cut'?'10':'0';
      if(premiumScope&&field==='goal'&&e.target.value==='weight-loss'&&!GOAL_LOSS_INTENSITIES.some(v=>v===prev.intensity))next.intensity='10';
      return next;
    });
  };

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (validationErrors.targetWeight) {
      setValidationErrors((prev) => {
        const next = { ...prev };
        delete next.targetWeight;
        return next;
      });
    }
    setFormData((prev) => ({
      ...prev,
      targetWeight: e.target.value,
    }));
  };


  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(premiumBusy||!!premiumScope&&foodPreferencesUncommitted)return;
    if(special){
      if(!premiumScope||!onPremiumPreview||!onPremiumSave||!isSpecialGoalV19(formData.goal)||formData.goal==='recomposition'&&!recompAvailable)return;
      if(!formData.trainingKind||!formData.age.trim()||!formData.weight.trim()||!formData.height.trim()){
       setPremiumNotice('Заполните возраст, рост, вес и тип тренировок.');return;
      }
      const input:PremiumGoalInputV19={goal:formData.goal,gender:formData.gender,age:Number(formData.age),weight:Number(formData.weight),height:Number(formData.height),lifestyle:formData.lifestyle,trainingPlace:formData.trainingPlace,trainingKind:formData.trainingKind,intensity:Number(formData.intensity),bodyFat:formData.bodyFat?.trim()?Number(formData.bodyFat):null};
      const token=++premiumFence.current;setPremiumBusy(true);setPremiumNotice('');
      try{if(premiumPreview&&JSON.stringify(premiumPreview.input)===JSON.stringify(input)){await onPremiumSave({...input,intensity:premiumPreview.preview.intensity},premiumPreview.preview);}
      else{const preview=await onPremiumPreview(input);if(token===premiumFence.current)setPremiumPreview({input,preview});}}
      catch(err){if(token===premiumFence.current){setPremiumPreview(null);setPremiumNotice(premiumGoalIssueTextV19(err));}}
      finally{if(token===premiumFence.current)setPremiumBusy(false);}return;
    }
    if(premiumScope&&(!formData.trainingKind||formData.trainingPlace==='none'&&formData.trainingKind!=='none'||formData.trainingPlace!=='none'&&formData.trainingKind==='none')){
      setValidationErrors(prev=>({...prev,goal:'Укажите тип тренировок.'}));return;
    }
    const submitted = target === null ? formData : { ...formData, targetWeight: String(target) };
    const validation = validateGoalInput(submitted);
    if (!validation.isValid) {
      setValidationErrors(validation.errors);
      return;
    }
    setValidationErrors({});
    onCalculate(submitted);
  };

  return (
    <div className={premiumScope||guided
      ? "fixed inset-0 z-[70] flex items-center justify-center md:bg-black/50 md:p-4"
      : "fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-2 min-[376px]:p-4"}>
      <div ref={modalBodyRef}
        role={premiumScope||guided?'dialog':undefined} aria-modal={premiumScope||guided?true:undefined} aria-labelledby={premiumScope||guided?'premium-goal-form-title':undefined}
        data-goal-form-layout={premiumScope||guided?'responsive-fullscreen':undefined}
        className={premiumScope||guided
          ? "bg-white dark:bg-gray-900 w-full h-full max-h-[100dvh] overflow-y-auto overflow-x-hidden overscroll-contain md:h-auto md:rounded-xl md:max-w-md md:max-h-[90vh]"
          : "bg-white dark:bg-gray-900 rounded-xl w-full max-w-[calc(100vw-16px)] min-[376px]:max-w-md max-h-[90vh] overflow-y-auto"}>
        {/* Header */}
        <header className={`flex items-center justify-between border-b border-gray-200 dark:border-gray-700 sticky top-0 bg-white dark:bg-gray-900 z-10 w-full max-w-full overflow-hidden ${premiumScope||guided?'px-4 pt-[max(12px,env(safe-area-inset-top))] pb-3 md:py-4':'px-2 min-[376px]:px-4 py-3 min-[376px]:py-4'}`}>
          <div className="flex-1"></div>
          <h1 id={premiumScope||guided?'premium-goal-form-title':undefined} className="text-base min-[376px]:text-lg font-semibold text-gray-900 dark:text-white flex-1 text-center uppercase whitespace-nowrap">
            {guided&&premiumPreview?'ТВОЙ РЕЗУЛЬТАТ':'ЗАДАЙ ЦЕЛЬ'}
          </h1>
          <div className="flex-1 flex justify-end">
            <button
              onClick={onClose}
              className={`hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors flex-shrink-0 ${premiumScope||guided?'flex h-11 w-11 items-center justify-center':'p-1.5 min-[376px]:p-2'}`}
              aria-label="Закрыть"
              disabled={premiumBusy||!!premiumScope&&foodPreferencesUncommitted}
            >
              <X className="w-5 h-5 min-[376px]:w-6 min-[376px]:h-6 text-gray-700 dark:text-gray-300" />
            </button>
          </div>
        </header>

        <form onSubmit={handleSubmit} className={`space-y-4 min-[376px]:space-y-6 w-full max-w-full overflow-hidden ${premiumScope||guided?'px-4 pt-4 pb-[calc(16px+env(safe-area-inset-bottom,0px))] min-[376px]:pt-6 md:py-6':'px-2 min-[376px]:px-4 py-4 min-[376px]:py-6'}`}>
          <fieldset disabled={premiumBusy} className="space-y-4 min-[376px]:space-y-6 min-w-0 border-0 p-0">
          {guided&&<p className="text-xs font-medium text-emerald-700">{premiumScope?(premiumPreview?'Шаг 2 из 3':'Шаг 1 из 3'):'Шаг 1 из 2'}</p>}
          {guided&&premiumPreview?<section aria-label="Результат расчёта" className="space-y-4">
            <h2 className="text-lg font-semibold">{formData.goal==='cut'?'Сушка':'Рекомпозиция тела'}</h2>
            <p className="text-sm text-gray-600 dark:text-gray-300">Ваша расчётная суточная норма. Сохраните цель и переходите к меню.</p>
            {cutOfferNotice&&<p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{cutOfferNotice}</p>}
            <div className="grid grid-cols-2 gap-3">
              {([['Калории',premiumPreview.preview.calories,'ккал'],['Белки',premiumPreview.preview.protein,'г'],['Жиры',premiumPreview.preview.fat,'г'],['Углеводы',premiumPreview.preview.carbs,'г']] as const).map(([label,value,unit])=><div key={label} className="rounded-xl border p-3"><p className="text-xs text-gray-500">{label}</p><p className="font-semibold">{value} {unit}</p></div>)}
            </div>
            <StagingMenuCalorieRangeV64 calories={premiumPreview.preview.calories} enabled={!!premiumScope}/>
            <p className="text-xs text-gray-600 dark:text-gray-300">Тестовый расчёт для взрослых; не медицинская рекомендация. Цель не изменится до подтверждения.</p>
            <button type="button" className="min-h-11 text-sm text-emerald-700 underline" onClick={()=>clearPremiumPreview()}>Изменить параметры</button>
          </section>:<>
          {/* Gender Selection */}
          <div className="w-full max-w-full overflow-hidden">
            <label className="block text-xs min-[376px]:text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 min-[376px]:mb-3">
              Пол:
            </label>
            <div className="flex gap-3 min-[376px]:gap-4">
              <label className="flex items-center gap-1.5 min-[376px]:gap-2 cursor-pointer flex-shrink-0">
                <input
                  type="radio"
                  name="gender"
                  value="male"
                  checked={formData.gender === 'male'}
                  onChange={handleChange('gender')}
                  className="sr-only"
                />
                <div className={`w-4 h-4 min-[376px]:w-5 min-[376px]:h-5 rounded-full border-2 flex items-center justify-center transition-colors flex-shrink-0 ${
                  formData.gender === 'male'
                    ? 'border-green-500 bg-green-500'
                    : 'border-gray-300 dark:border-gray-600'
                }`}>
                  {formData.gender === 'male' && (
                    <Check className="w-2.5 h-2.5 min-[376px]:w-3 min-[376px]:h-3 text-white" strokeWidth={3} />
                  )}
                </div>
                <span className="text-xs min-[376px]:text-sm text-gray-900 dark:text-white whitespace-nowrap">Мужчина</span>
              </label>
              <label className="flex items-center gap-1.5 min-[376px]:gap-2 cursor-pointer flex-shrink-0">
                <input
                  type="radio"
                  name="gender"
                  value="female"
                  checked={formData.gender === 'female'}
                  onChange={handleChange('gender')}
                  className="sr-only"
                />
                <div className={`w-4 h-4 min-[376px]:w-5 min-[376px]:h-5 rounded-full border-2 flex items-center justify-center transition-colors flex-shrink-0 ${
                  formData.gender === 'female'
                    ? 'border-green-500 bg-green-500'
                    : 'border-gray-300 dark:border-gray-600'
                }`}>
                  {formData.gender === 'female' && (
                    <Check className="w-2.5 h-2.5 min-[376px]:w-3 min-[376px]:h-3 text-white" strokeWidth={3} />
                  )}
                </div>
                <span className="text-xs min-[376px]:text-sm text-gray-900 dark:text-white whitespace-nowrap">Женщина</span>
              </label>
            </div>
          </div>

          {/* Personal Data */}
          <div className="flex flex-row gap-2 min-[376px]:gap-4 w-full max-w-full overflow-hidden">
            <div className="flex-1 min-w-0 w-full max-w-full overflow-hidden">
              <label className="block text-[10px] min-[376px]:text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                Возраст
              </label>
              <BaseInput
                type="number"
                value={formData.age}
                onChange={handleChange('age')}
                className="w-full max-w-full px-1.5 min-[376px]:px-3 py-1.5 min-[376px]:py-2 text-xs min-[376px]:text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
                placeholder="0"
              />
              {validationErrors.age && (
                <p className="mt-1 text-[10px] min-[376px]:text-xs text-red-600">
                  {validationErrors.age}
                </p>
              )}
            </div>
            <div className="flex-1 min-w-0 w-full max-w-full overflow-hidden">
              <label className="block text-[10px] min-[376px]:text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                Вес, кг
              </label>
              <BaseInput
                type="number"
                value={formData.weight}
                onChange={handleChange('weight')}
                className="w-full max-w-full px-1.5 min-[376px]:px-3 py-1.5 min-[376px]:py-2 text-xs min-[376px]:text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
                placeholder="0"
              />
              {validationErrors.weight && (
                <p className="mt-1 text-[10px] min-[376px]:text-xs text-red-600">
                  {validationErrors.weight}
                </p>
              )}
            </div>
            <div className="flex-1 min-w-0 w-full max-w-full overflow-hidden">
              <label className="block text-[10px] min-[376px]:text-xs font-medium text-gray-600 dark:text-gray-400 mb-1">
                Рост, см
              </label>
              <BaseInput
                type="number"
                value={formData.height}
                onChange={handleChange('height')}
                className="w-full max-w-full px-1.5 min-[376px]:px-3 py-1.5 min-[376px]:py-2 text-xs min-[376px]:text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
                placeholder="0"
              />
              {validationErrors.height && (
                <p className="mt-1 text-[10px] min-[376px]:text-xs text-red-600">
                  {validationErrors.height}
                </p>
              )}
            </div>
          </div>

          {/* Lifestyle */}
          <PremiumGoalSection enabled={!!premiumScope} title="Образ жизни">
          <div className="w-full max-w-full overflow-hidden">
            <label className="block text-xs min-[376px]:text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 min-[376px]:mb-3">
              {premiumScope?'Повседневная активность:':'Образ жизни:'}
            </label>
            <div className="space-y-2 min-[376px]:space-y-2">
              {ACTIVITY_HINTS.map((option) => {
                const isChecked = formData.lifestyle === option.value;
                return (
                  <label key={option.value} className="flex items-start gap-2 cursor-pointer w-full max-w-full overflow-visible">
                    <input
                      type="radio"
                      name="lifestyle"
                      value={option.value}
                      checked={isChecked}
                      onChange={handleChange('lifestyle')}
                      className="sr-only"
                    />
                    <div className={`w-4 h-4 min-[376px]:w-5 min-[376px]:h-5 rounded-full border-2 flex items-center justify-center transition-colors flex-shrink-0 mt-0.5 ${
                      isChecked
                        ? 'border-green-500 bg-green-500'
                        : 'border-gray-300 dark:border-gray-600'
                    }`}>
                      {isChecked && (
                        <Check className="w-2.5 h-2.5 min-[376px]:w-3 min-[376px]:h-3 text-white" strokeWidth={3} />
                      )}
                    </div>
                    <div className="flex-1 min-w-0 overflow-visible relative">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs min-[376px]:text-sm font-medium text-gray-900 dark:text-white break-words overflow-wrap-anywhere">
                          {option.label}
                        </div>
                        <button
                          type="button"
                          aria-label={`Что значит: ${option.label}`}
                          data-lifestyle-hint-trigger={option.value}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const trigger = e.currentTarget;
                            setOpenLifestyleHint((prev) => {
                              if (prev === option.value) {
                                setHintPosition(null);
                                return null;
                              }
                              const rect = trigger.getBoundingClientRect();
                              const viewportWidth = window.innerWidth;
                              const viewportHeight = window.innerHeight;
                              const width = Math.min(320, Math.max(240, viewportWidth - 24));
                              const approxHeight = 170;
                              const left = Math.max(12, Math.min(rect.right - width, viewportWidth - width - 12));
                              const shouldPlaceAbove = rect.bottom + 8 + approxHeight > viewportHeight - 12;
                              const top = shouldPlaceAbove
                                ? Math.max(12, rect.top - approxHeight - 8)
                                : Math.min(rect.bottom + 8, viewportHeight - 12);
                              setHintPosition({ top, left, width });
                              return option.value;
                            });
                          }}
                          className="flex-shrink-0 mt-0.5 inline-flex h-4 w-4 min-[376px]:h-5 min-[376px]:w-5 items-center justify-center rounded-full border border-gray-300 dark:border-gray-500 text-[10px] min-[376px]:text-xs font-semibold text-gray-500 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
                        >
                          !
                        </button>
                      </div>
                      {option.desc && (
                        <div className="text-[10px] min-[376px]:text-xs text-gray-600 dark:text-gray-400 mt-0.5 min-[376px]:mt-1 break-words overflow-wrap-anywhere">
                          {option.desc}
                        </div>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>
            {validationErrors.lifestyle && (
              <p className="mt-2 text-[11px] min-[376px]:text-xs text-red-600">
                {validationErrors.lifestyle}
              </p>
            )}
          </div>
          {openLifestyleHint && hintPosition && (
            <div
              ref={lifestyleHintRef}
              role="dialog"
              aria-live="polite"
              className="fixed z-[70] rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 px-3 py-2 shadow-lg text-[11px] min-[376px]:text-xs leading-5 text-gray-700 dark:text-gray-200"
              style={{ top: hintPosition.top, left: hintPosition.left, width: hintPosition.width }}
            >
              {ACTIVITY_HINTS.find((item) => item.value === openLifestyleHint)?.hint}
            </div>
          )}

          </PremiumGoalSection>
          {/* Training */}
          <PremiumGoalSection enabled={!!premiumScope} title="Тренировки">
          <div className="w-full max-w-full overflow-hidden">
            <label className="block text-xs min-[376px]:text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 min-[376px]:mb-3">
              {premiumScope?'Где тренируешься:':'Тренировки:'}
            </label>
            <div className="flex flex-wrap gap-3 min-[376px]:gap-4">
              {[
                { value: 'none', label: 'Без тренировок' },
                { value: 'home', label: 'Дома / на улице' },
                { value: 'gym', label: 'В зале' },
              ].map((option) => {
                const isChecked = formData.trainingPlace === option.value;
                return (
                  <label key={option.value} className="flex items-center gap-1.5 min-[376px]:gap-2 cursor-pointer flex-shrink-0">
                    <input
                      type="radio"
                      name="trainingPlace"
                      value={option.value}
                      checked={isChecked}
                      onChange={handleChange('trainingPlace')}
                      className="sr-only"
                    />
                    <div className={`w-4 h-4 min-[376px]:w-5 min-[376px]:h-5 rounded-full border-2 flex items-center justify-center transition-colors flex-shrink-0 ${
                      isChecked
                        ? 'border-green-500 bg-green-500'
                        : 'border-gray-300 dark:border-gray-600'
                    }`}>
                      {isChecked && (
                        <Check className="w-2.5 h-2.5 min-[376px]:w-3 min-[376px]:h-3 text-white" strokeWidth={3} />
                      )}
                    </div>
                    <span className="text-xs min-[376px]:text-sm font-medium text-gray-900 dark:text-white break-words overflow-wrap-anywhere">
                      {option.label}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {premiumScope&&formData.trainingPlace!=='none'&&(
            <div id="premium-training-kind" role="group" aria-labelledby="premium-training-label" className="space-y-2">
              <p id="premium-training-label" className="text-xs min-[376px]:text-sm font-medium text-gray-700 dark:text-gray-300">Тип тренировок:</p>
              <div className="flex flex-wrap gap-3 min-[376px]:gap-4">
                {([{value:'strength',label:'Силовые'},{value:'cardio',label:'Кардио'},{value:'mixed',label:'Силовые и кардио'}] as const).map(option=>{
                  const checked=formData.trainingKind===option.value;
                  return <label key={option.value} className="flex min-h-8 items-center gap-1.5 min-[376px]:gap-2 cursor-pointer flex-shrink-0">
                    <input type="radio" name="trainingKind" value={option.value} checked={checked} onChange={handleChange('trainingKind')} className="peer sr-only"/>
                    <span aria-hidden="true" className={`w-4 h-4 min-[376px]:w-5 min-[376px]:h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 peer-focus-visible:ring-2 peer-focus-visible:ring-green-600 peer-focus-visible:ring-offset-2 ${checked?'border-green-500 bg-green-500':'border-gray-300 dark:border-gray-600'}`}>
                      {checked&&<Check className="w-2.5 h-2.5 min-[376px]:w-3 min-[376px]:h-3 text-white" strokeWidth={3}/>}
                    </span>
                    <span className="text-xs min-[376px]:text-sm font-medium text-gray-900 dark:text-white">{option.label}</span>
                  </label>;
                })}
              </div>
              <p className="text-xs text-stone-600 dark:text-gray-400">Уровень активности уже учитывает нагрузку.</p>
            </div>
          )}
          </PremiumGoalSection>
          {/* Goal */}
          <PremiumGoalSection enabled={!!premiumScope} title="Цель">
          <div className="w-full max-w-full overflow-hidden">
            <label className="block text-xs min-[376px]:text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 min-[376px]:mb-3">
              Цель:
            </label>
            <div className="flex flex-wrap gap-3 min-[376px]:gap-4">
              {[
                { value: 'weight-loss', label: 'Похудение' },
                { value: 'maintain', label: 'Поддержка формы' },
                { value: 'gain', label: 'Набор' },
                ...(premiumScope?[{value:'cut',label:'Сушка'},{value:'recomposition',label:'Рекомпозиция тела'}]:[]),
              ].map((option) => {
                const isChecked = formData.goal === option.value;
                const unavailableRecomp=option.value==='recomposition'&&!recompAvailable;
                return (
                  <label key={option.value} className={`flex items-center gap-1.5 min-[376px]:gap-2 flex-shrink-0 ${unavailableRecomp?'cursor-not-allowed text-gray-500 dark:text-gray-400':'cursor-pointer'}`}>
                    <input
                      type="radio"
                      name="goal"
                      value={option.value}
                      disabled={premiumBusy||unavailableRecomp||option.value === 'weight-loss' && Boolean(lossUnavailable)}
                      aria-describedby={unavailableRecomp?'goal-recomposition-unavailable':option.value === 'weight-loss' && lossUnavailable && changeMode !== 'weight-loss' ? 'goal-loss-unavailable' : undefined}
                      checked={isChecked}
                      onChange={handleChange('goal')}
                      className="sr-only"
                    />
                    <div className={`w-4 h-4 min-[376px]:w-5 min-[376px]:h-5 rounded-full border-2 flex items-center justify-center transition-colors flex-shrink-0 ${
                      unavailableRecomp ? (isChecked?'border-gray-500 bg-gray-500':'border-gray-400 bg-gray-100 dark:border-gray-500 dark:bg-gray-800') : isChecked
                        ? 'border-green-500 bg-green-500'
                        : 'border-gray-300 dark:border-gray-600'
                    }`}>
                      {isChecked && (
                        <Check className="w-2.5 h-2.5 min-[376px]:w-3 min-[376px]:h-3 text-white" strokeWidth={3} />
                      )}
                    </div>
                    <span className={`text-xs min-[376px]:text-sm font-medium break-words overflow-wrap-anywhere ${unavailableRecomp?'text-gray-500 dark:text-gray-400':'text-gray-900 dark:text-white'}`}>
                      {option.value === 'maintain' ? (
                        <>
                          Поддержка<br />формы
                        </>
                      ) : (
                        option.label
                      )}
                    </span>
                  </label>
                );
              })}
            </div>
            {premiumScope&&!recompAvailable&&<p id="goal-recomposition-unavailable" className="mt-2 text-xs text-gray-600 dark:text-gray-400">Рекомпозиция доступна при силовых тренировках. {formData.goal==='recomposition'&&'Выберите силовые или другую цель.'}</p>}
            {lossUnavailable && changeMode !== 'weight-loss' && (
              <p id="goal-loss-unavailable" className="mt-2 text-xs text-gray-700 dark:text-gray-300">{lossUnavailable}</p>
            )}
            {validationErrors.goal && (
              <p className="mt-2 text-[11px] min-[376px]:text-xs text-red-600">
                {validationErrors.goal}
              </p>
            )}
          </div>

          {changeMode && (
            <div className="w-full max-w-full overflow-hidden">
              {range?.unavailable ? (
                <p role="status" className="text-xs text-gray-700 dark:text-gray-300">{range.unavailable}</p>
              ) : range && target !== null ? (
                <>
                  <label htmlFor="goal-target-weight" className="block text-xs min-[376px]:text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                    {changeMode === 'weight-loss' ? 'Похудеть до, кг' : 'Набрать до, кг'}
                  </label>
                  <div className="relative h-5 mb-1">
                    <output htmlFor="goal-target-weight" className="absolute text-sm font-medium text-gray-900 dark:text-white"
                      style={{ left: `${targetProgressClamped * 100}%`, transform: 'translateX(-50%)' }}>
                      {target.toLocaleString('ru-RU')}
                    </output>
                  </div>
                  <input id="goal-target-weight" type="range"
                    min={range.min} max={range.max} step={GOAL_TARGET_STEP} value={target} onChange={handleSliderChange}
                    aria-describedby="goal-target-minimum"
                    className="weight-slider w-full h-2 bg-gray-200 dark:bg-gray-700 rounded-lg appearance-none cursor-pointer"
                    style={{
                      background: `linear-gradient(to right, #10b981 0%, #10b981 ${targetProgress * 100}%, #e5e7eb ${targetProgress * 100}%, #e5e7eb 100%)`,
                    }}
                  />
                  <p id="goal-target-minimum" className="mt-2 text-xs text-gray-600 dark:text-gray-400">
                    Минимум в калькуляторе для вашего роста: {range.bmiFloor.toLocaleString('ru-RU')} кг. Это ограничение, а не рекомендуемый вес.
                  </p>
                <style>{`
                  .weight-slider::-webkit-slider-thumb {
                    -webkit-appearance: none !important;
                    appearance: none !important;
                    width: 20px !important;
                    height: 20px !important;
                    border-radius: 50% !important;
                    background: #10b981 !important;
                    cursor: pointer !important;
                    border: 2px solid #10b981 !important;
                    box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.3) !important;
                  }
                  .weight-slider::-webkit-slider-thumb:hover {
                    box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.2) !important;
                  }
                  .weight-slider::-moz-range-thumb {
                    width: 20px !important;
                    height: 20px !important;
                    border-radius: 50% !important;
                    background: #10b981 !important;
                    cursor: pointer !important;
                    border: 2px solid #10b981 !important;
                    box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.3) !important;
                    -moz-appearance: none !important;
                  }
                  .weight-slider::-moz-range-thumb:hover {
                    box-shadow: 0 0 0 4px rgba(16, 185, 129, 0.2) !important;
                  }
                  .weight-slider::-ms-thumb {
                    width: 20px !important;
                    height: 20px !important;
                    border-radius: 50% !important;
                    background: #10b981 !important;
                    cursor: pointer !important;
                    border: 2px solid #10b981 !important;
                  }
                  .weight-slider::-ms-track {
                    background: transparent;
                    border-color: transparent;
                    color: transparent;
                  }
                `}</style>
                </>
              ) : (
                <p className="text-xs text-gray-600 dark:text-gray-400">Укажите рост и текущий вес, чтобы выбрать целевой вес.</p>
              )}
              {validationErrors.targetWeight && !range?.unavailable && (
                <p role="alert" className="mt-2 text-xs text-red-600">{validationErrors.targetWeight}</p>
              )}
            </div>
          )}

          {/* Intensity (only if weight loss is selected) */}
          {formData.goal === 'weight-loss' && !range?.unavailable && (
            <div className="w-full max-w-full overflow-hidden" style={{ marginTop: '20px' }}>
              <label className="block text-xs min-[376px]:text-sm font-medium text-gray-700 dark:text-gray-300 mb-2 min-[376px]:mb-3">
                Интенсивность похудения:
              </label>
              <div className="flex gap-3 min-[376px]:gap-4">
                {GOAL_LOSS_INTENSITIES.map((value) => {
                  const isChecked = formData.intensity === value;
                  return (
                    <label key={value} className="flex items-center gap-1.5 min-[376px]:gap-2 cursor-pointer flex-shrink-0">
                      <input
                        type="radio"
                        name="intensity"
                        value={value}
                        checked={isChecked}
                        onChange={handleChange('intensity')}
                        className="sr-only"
                      />
                      <div className={`w-4 h-4 min-[376px]:w-5 min-[376px]:h-5 rounded-full border-2 flex items-center justify-center transition-colors flex-shrink-0 ${
                        isChecked
                          ? 'border-green-500 bg-green-500'
                          : 'border-gray-300 dark:border-gray-600'
                      }`}>
                        {isChecked && (
                          <Check className="w-2.5 h-2.5 min-[376px]:w-3 min-[376px]:h-3 text-white" strokeWidth={3} />
                        )}
                      </div>
                      <span className="text-xs min-[376px]:text-sm font-medium text-gray-900 dark:text-white whitespace-nowrap">{value}%</span>
                    </label>
                  );
                })}
              </div>
              {premiumScope&&<p className="mt-2 text-xs text-stone-600 dark:text-gray-400">На выбранный процент меньше расчётной суточной нормы калорий.</p>}
            </div>
          )}

          {special&&premiumScope&&<div className="space-y-3">
            <p className="text-xs text-stone-600">{formData.goal==='cut'?'Снижение жировой массы без экстремальных ограничений.':'Снижение жировой массы с сохранением или развитием мышц. Не привязано к целевому весу.'}</p>
            <fieldset className="min-w-0 space-y-1" aria-describedby="premium-nutrition-mode-hint">
              <legend className="text-xs min-[376px]:text-sm font-medium text-gray-700 dark:text-gray-300">
                {formData.goal==='cut'?'Интенсивность сушки:':'Режим питания:'}
              </legend>
              <div className="flex flex-wrap gap-x-4">
                {(formData.goal==='cut'
                  ? [{value:'10',label:'Дефицит 10%'},{value:'15',label:'Дефицит 15%'},...(savedCut?[{value:savedCut,label:`Текущий дефицит ${formatCutIntensityV60(Number(savedCut))}%`}]:[])]
                  : [{value:'0',label:'Поддержание (0%)'},{value:'5',label:'Дефицит 5%'}]
                ).map(option=>{
                  const checked=formData.intensity===option.value;
                  return <label key={option.value} className="flex min-h-11 items-center gap-1.5 min-[376px]:gap-2 cursor-pointer">
                    <input type="radio" name="intensity" value={option.value} checked={checked} disabled={premiumBusy} onChange={handleChange('intensity')} className="peer sr-only"/>
                    <span aria-hidden="true" className={`w-4 h-4 min-[376px]:w-5 min-[376px]:h-5 rounded-full border-2 flex items-center justify-center flex-shrink-0 peer-focus-visible:ring-2 peer-focus-visible:ring-green-600 peer-focus-visible:ring-offset-2 ${checked?'border-green-500 bg-green-500':'border-gray-300 dark:border-gray-600'}`}>
                      {checked&&<Check className="w-2.5 h-2.5 min-[376px]:w-3 min-[376px]:h-3 text-white" strokeWidth={3}/>}
                    </span>
                    <span className="text-xs min-[376px]:text-sm font-medium text-gray-900 dark:text-white">{option.label}</span>
                  </label>;
                })}
              </div>
              <p id="premium-nutrition-mode-hint" className="text-xs text-stone-600 dark:text-gray-400">
                {formData.goal==='cut'
                  ? 'На 10% или 15% меньше расчётной суточной нормы калорий. Если выбранный дефицит не подходит по КБЖУ, будет предложен меньший.'
                  : 'Поддержание — без дефицита калорий. Дефицит 5% — немного меньше расчётной суточной нормы.'}
              </p>
            </fieldset>

            <p className="text-xs text-stone-600">Тестовый расчёт для взрослых; не медицинская рекомендация. При беременности, кормлении, заболеваниях, нарушениях пищевого поведения или высокой спортивной нагрузке необходима индивидуальная консультация. КБЖУ одинаковы во все дни.</p>
            {premiumPreview&&<div role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-gray-900"><strong>Предварительный расчёт</strong>{cutOfferNotice&&<p className="mt-1 text-amber-900">{cutOfferNotice}</p>}<p>{premiumPreview.preview.calories} ккал · Б {premiumPreview.preview.protein} · Ж {premiumPreview.preview.fat} · У {premiumPreview.preview.carbs} г</p><StagingMenuCalorieRangeV64 calories={premiumPreview.preview.calories}/><p>Цель изменится только после подтверждения.</p></div>}
            {premiumNotice&&<p role="alert" className="text-sm text-red-600">{premiumNotice}</p>}
          </div>}
          {premiumScope&&<details className="text-xs min-[376px]:text-sm text-gray-600 dark:text-gray-400">
            <summary className="cursor-pointer py-2 font-medium">Дополнительные сведения</summary>
            <label className="block mt-2">Процент жира (необязательно)
              <input type="number" step="0.1" min="0.1" max="99.9" value={formData.bodyFat??''} disabled={premiumBusy} onChange={handleChange('bodyFat')} onInvalid={event=>{const details=event.currentTarget.closest('details');if(details)details.open=true;}} className="mt-1 w-full rounded-xl border p-3 dark:bg-gray-800"/>
            </label>
            <p className="mt-1 text-xs">Можно оставить пустым. Сейчас не влияет на расчёт КБЖУ.</p>
          </details>}
          </PremiumGoalSection>
          {premiumScope&&<PremiumGoalSection enabled title="Питание">
            {foodPreferences?<div onKeyDown={event=>{if(event.key==='Enter'&&event.target instanceof HTMLInputElement){event.preventDefault();}}}>{foodPreferences}</div>:<p className="text-sm text-gray-600 dark:text-gray-400">Настройки питания появятся после подтверждения доступа.</p>}
            {foodPreferencesUncommitted&&<p role="status" className="text-xs text-stone-600">Сохраните или отмените изменения в питании перед расчётом цели.</p>}
          </PremiumGoalSection>}
          </>}
          {/* Calculate Button */}
          <button
            type="submit"
            disabled={premiumBusy||!!premiumScope&&foodPreferencesUncommitted||Boolean(range?.unavailable)||special&&(!premiumScope||formData.goal==='recomposition'&&!recompAvailable)}
            className="disabled:opacity-50 w-full max-w-full py-3 min-[376px]:py-4 rounded-xl font-semibold text-xs min-[376px]:text-base uppercase bg-gray-900 text-white dark:bg-white dark:text-gray-900 hover:bg-gray-800 dark:hover:bg-gray-100 transition-colors"
            style={{ boxSizing: 'border-box' }}
          >
            {premiumBusy?'Проверяем…':special&&premiumPreview?(offeredCut?`ПРИНЯТЬ ${formatCutIntensityV60(premiumPreview.preview.intensity)}% И СОХРАНИТЬ`:guided?'СОХРАНИТЬ И ПРОДОЛЖИТЬ':'СОХРАНИТЬ ЦЕЛЬ'):'РАССЧИТАТЬ'}
          </button>
          </fieldset>
        </form>
      </div>
    </div>
  );
};

export default CreateGoalModal;
