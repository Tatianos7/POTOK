import {isStagingPersonalFactEnabledV25,undoFactV25} from '../services/stagingPersonalFactV25';
import { saveWithDiaryAddIntent } from '../utils/diaryAddIntent';
import LowGoalCaloriesWarning from '../components/LowGoalCaloriesWarning';
import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { X, Calendar, Plus, Coffee, UtensilsCrossed, Utensils, Apple, ChevronUp, ChevronDown, MoreVertical, Check, Heart, Copy, Trash2, StickyNote } from 'lucide-react';
import { DailyMeals, MealEntry, Food, UserCustomFood } from '../types';
import { diaryDayMetadataSyncEnabled, mealService, type MealSyncStatus } from '../services/mealService';
import { foodService, isSuspiciousAllZeroCatalogFood } from '../services/foodService';
import { ProductIdentity } from '../components/ProductLabelDetails';
import ProductSearch from '../components/ProductSearch';
import BarcodeScanner from '../components/BarcodeScanner';
import CameraBarcodeScanner from '../components/CameraBarcodeScanner';
import AddFoodToMealModal from '../components/AddFoodToMealModal';
import CreateCustomFoodModal from '../components/CreateCustomFoodModal';
import ScanConfirmBottomSheet from '../components/ScanConfirmBottomSheet';
import AddProductModal from '../components/AddProductModal';
import { BottomDockActions } from '../components/AppBottomDock';
import { FoodDiaryBottomActions } from '../components/NutritionBottomActions';
import RecipeAnalyzePicker from '../components/RecipeAnalyzePicker';
import RecipeAnalyzeResultSheet from '../components/RecipeAnalyzeResultSheet';
import EditMealEntryModal from '../components/EditMealEntryModal';
import FoodSourceBadge from '../components/FoodSourceBadge';
import InlineCalendar from '../components/InlineCalendar';
import CopyMealModal from '../components/CopyMealModal';
import ForwardDiaryQuantityEditor from '../components/ForwardDiaryQuantityEditor';
import DeleteMealConfirmModal from '../components/DeleteMealConfirmModal';
import MealNoteModal from '../components/MealNoteModal';
import SaveMealAsRecipeModal from '../components/SaveMealAsRecipeModal';
import { personalRecipeErrorMessage } from '../services/personalRecipeAttempts';
import { recipesService } from '../services/recipesService';
import { localAIFoodAnalyzer, LocalIngredient } from '../services/localAIFoodAnalyzer';
import { convertDisplayToGrams, FoodDisplayUnit, formatDisplayAmount } from '../utils/foodUnits';
import { uiRuntimeAdapter, type RuntimeStatus } from '../services/uiRuntimeAdapter';
import { coachRuntime, type CoachScreenContext } from '../services/coachRuntime';
import ScreenContainer from '../ui/components/ScreenContainer';
import Button from '../ui/components/Button';
import StateContainer from '../ui/components/StateContainer';
import { colors, spacing, typography } from '../ui/theme/tokens';
import NativeManualDiaryEditor, { formatNativeDiaryNumber } from '../components/NativeManualDiaryEditor';
import {
  nativeManualFoodStagingEnabled, nativeManualFoodStagingClient,
  nativeManualDiaryReadEnabled, readNativeManualDiaryDay,
  nativeManualFoodCopyStagingEnabled, nativeManualFoodStagingTransport,
} from '../services/nativeManualFoodStaging';
import {
  addForwardTotals, copyForward, editFreeDiaryForwardQuantity, freeDiaryForwardEnabled, freeDiaryForwardQuantityEnabled,
  readForwardDay, removeForwardEntry, type DiaryAmounts, type FreeDiaryForwardRow,
} from '../services/freeDiaryForwardCopyV1';
import { nativeManualLabelReuseEnabled } from '../services/nativeManualFoodLabelsV1';
import { useNativeManualDiaryPilot } from '../hooks/useNativeManualDiaryPilot';
import { capturedRecipeCopyTransport, recipeAnalyzerCaptureEnabled } from '../services/recipeAnalyzerCaptureV1';
import { copyMixedFoodDiaryV1, isCapturedRecipeCopyEntry, mixedGramKey, mixedFoodDiaryCopyStagingEnabled } from '../services/mixedFoodDiaryCopyV1';
import { copyNativeManualFoodDiaryV1, NativeManualCopyError } from '../services/nativeManualFoodCopyV1';
import { summarizeDiaryWithNativeRowsV1, type NativeManualDiaryRowV1 } from '../services/nativeManualFoodDiaryV1';
import { getLocalDayKey } from '../utils/dayKey';
import { resolveDiarySelectedDateFromState } from '../utils/foodDiaryNavigation';
import { diaryNutrients, diaryTargetBalance, formatDiaryNutrient } from '../utils/diaryNutrientDisplay';

const DIARY_SUPPLEMENT_TIMEOUT_MS = 12_000;

// Failed or incomplete reads must never be treated as an empty diary source.
async function readDiarySupplement<T>(read: () => Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve().then(read),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), DIARY_SUPPLEMENT_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const emptyTotals: DiaryAmounts = { calories: 0, protein: 0, fat: 0, carbs: 0 };
const defaultTargets: DiaryAmounts = { calories: 2000, protein: 100, fat: 70, carbs: 250 };

function DiaryNutrientSummary({ title, label, totals }: { title: string; label: string; totals: DiaryAmounts }) {
  return <div className="mb-6 w-full" aria-label={label}>
    <div className="flex flex-col min-[381px]:flex-row min-[381px]:items-center min-[381px]:justify-between">
      <h2 className="mb-2 text-sm font-medium uppercase text-gray-900 min-[381px]:mb-0 dark:text-white">{title}</h2>
      <div className="flex w-full justify-between gap-1 min-[381px]:w-auto min-[381px]:justify-end">
        {diaryNutrients.map(({ key, label: name, unit, digits }) => <div key={key} className="flex-1 text-center min-[381px]:flex-none">
          <p className="mb-1 text-xs leading-tight text-gray-600 dark:text-gray-400">{name}</p>
          <p className="text-sm font-semibold leading-tight text-gray-900 dark:text-white">{formatDiaryNutrient(totals[key], digits)}{unit}</p>
        </div>)}
      </div>
    </div>
  </div>;
}

type DiaryDayScope = { owner: string | undefined; day: string };
type DiarySupplement<T> = { scope: DiaryDayScope; rows: readonly T[]; ready: boolean };

function resolveSupplement<T>(previous: DiarySupplement<T> | null, scope: DiaryDayScope, rows: readonly T[] | null): DiarySupplement<T> {
  return { scope, rows: rows ?? (previous?.scope === scope ? previous.rows : []), ready: rows !== null };
}

// Unmount the previous account's draft, snapshot and pending dialogs before
// letting any of them render for a different account.
const FoodDiary = () => {
  const { user } = useAuth();
  return <FoodDiaryForAccount key={user?.id ?? 'signed-out'} />;
};

const FoodDiaryForAccount = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const pilot = useNativeManualDiaryPilot(user?.id);
  const nativeWriteEnabled = nativeManualFoodStagingEnabled || pilot;
  const nativeCopyEnabled = nativeManualFoodCopyStagingEnabled || pilot;
  const mixedCopyEnabled = mixedFoodDiaryCopyStagingEnabled || pilot;
  // Получаем сегодняшнюю дату в локальном времени (не UTC)
  const getTodayDate = () => getLocalDayKey();
  const undoPlanFactPending=useRef(false);
  const [selectedDate, setSelectedDate] = useState(() =>
    resolveDiarySelectedDateFromState(location.state, getTodayDate())
  );
  const [dailyMeals, setDailyMeals] = useState<DailyMeals | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [retryScope, setRetryScope] = useState<DiaryDayScope | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [goalRead, setGoalRead] = useState<{
    scope: DiaryDayScope; unavailable: boolean; targets: DiaryAmounts | null;
  } | null>(null);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus>('loading');
  const [syncStatus, setSyncStatus] = useState<MealSyncStatus>('synced');
  const [nativeDay, setNativeDay] = useState<DiarySupplement<NativeManualDiaryRowV1> | null>(null);
  const [forwardDay, setForwardDay] = useState<DiarySupplement<FreeDiaryForwardRow> | null>(null);
  const [confirmedBaseDay, setConfirmedBaseDay] = useState<{ scope: DiaryDayScope; meals: DailyMeals } | null>(null);
  const confirmedBaseDayRef = useRef(confirmedBaseDay);
  confirmedBaseDayRef.current = confirmedBaseDay;
  const removingForward=useRef(false);
  const [editingForward, setEditingForward] = useState<{ scope: DiaryDayScope; row: FreeDiaryForwardRow } | null>(null);
  const waterWriteInFlight = useRef(false);
  const [nativeEditing, setNativeEditing] = useState<NativeManualDiaryRowV1 | null>(null);
  const diaryScope = useMemo(() => ({ owner: user?.id, day: selectedDate }), [user?.id, selectedDate]);
  const isRetrying = retryScope === diaryScope;
  const activeNativeScope = useRef(diaryScope);
  activeNativeScope.current = diaryScope;
  useEffect(() => { setNativeEditing(null); setEditingForward(null); }, [user?.id, selectedDate]);

  
  // Modal states
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [isBarcodeModalOpen, setIsBarcodeModalOpen] = useState(false);
  const [scannedBarcode, setScannedBarcode] = useState<string>();
  const [isCameraModalOpen, setIsCameraModalOpen] = useState(false);
  useEffect(() => { setScannedBarcode(undefined); setIsBarcodeModalOpen(false); setIsCameraModalOpen(false); }, [user?.id, selectedDate]);
  const [isAddFoodModalOpen, setIsAddFoodModalOpen] = useState(false);
  const [isCreateCustomFoodModalOpen, setIsCreateCustomFoodModalOpen] = useState(false);
  const [isConfirmScannedFoodModalOpen, setIsConfirmScannedFoodModalOpen] = useState(false);
  const [showAddProductModal, setShowAddProductModal] = useState(false);
  const [showRecipePicker, setShowRecipePicker] = useState(false);
  const [analyzedIngredients, setAnalyzedIngredients] = useState<LocalIngredient[]>([]);
  const [isRecipeResultOpen, setIsRecipeResultOpen] = useState(false);
  const [selectedFood, setSelectedFood] = useState<Food | null>(null);
  const [scannedFood, setScannedFood] = useState<Food | null>(null);
  const [selectedMealType, setSelectedMealType] = useState<'breakfast' | 'lunch' | 'dinner' | 'snack' | null>(null);
  const [myProducts, setMyProducts] = useState<Food[]>([]);
  const [myProductsStatus, setMyProductsStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [myProductsError, setMyProductsError] = useState<string | null>(null);
  
  // State для раскрытия/сворачивания приёмов пищи
  const [expandedMeals, setExpandedMeals] = useState<Record<string, boolean>>({
    breakfast: false,
    lunch: false,
    dinner: false,
    snack: false,
  });
  
  // State для отметки "съедено" для каждого продукта
  const [eatenEntries, setEatenEntries] = useState<Record<string, boolean>>({});

  
  // State для редактирования записи продукта
  const [editingEntry, setEditingEntry] = useState<MealEntry | null>(null);
  const [isEditEntryModalOpen, setIsEditEntryModalOpen] = useState(false);
  
  // State для копирования приёма пищи
  const [copyingMeal, setCopyingMeal] = useState<{
    date: string;
    type: 'breakfast' | 'lunch' | 'dinner' | 'snack';
    entries: MealEntry[];
    nativeEntries: readonly NativeManualDiaryRowV1[];
    forwardEntries: readonly FreeDiaryForwardRow[];
    owner: string;
  } | null>(null);
  
  // State для подтверждения удаления приёма пищи
  const [mealToClear, setMealToClear] = useState<{
    scope: typeof diaryScope;
    mealType: NonNullable<typeof selectedMealType>;
    entryIds: string[];
  } | null>(null);

  useEffect(() => {
    setMealToClear(null);
    setIsEditEntryModalOpen(false);
    setEditingEntry(null);
    setIsConfirmScannedFoodModalOpen(false);
    setScannedFood(null);
    setIsAddFoodModalOpen(false);
  }, [diaryScope]);

  // State для заметки приёма пищи
  const [isNoteModalOpen, setIsNoteModalOpen] = useState(false);
  const [noteMealType, setNoteMealType] = useState<'breakfast' | 'lunch' | 'dinner' | 'snack' | null>(null);
  
  // State для сохранения рецепта из приёма пищи
  const [isSaveRecipeModalOpen, setIsSaveRecipeModalOpen] = useState(false);
  const [savingMealType, setSavingMealType] = useState<'breakfast' | 'lunch' | 'dinner' | 'snack' | null>(null);
  useEffect(() => {
    setCopyingMeal(null);
    setNoteMealType(null);
    setIsNoteModalOpen(false);
    setSavingMealType(null);
    setIsSaveRecipeModalOpen(false);
  }, [diaryScope]);
  
  // State для встроенного календаря
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const calendarRef = useRef<HTMLDivElement>(null);
  const overEventKeys = useRef<Set<string>>(new Set());
  const requestIdRef = useRef(0);
  const FOOD_DIARY_SYNC_STORAGE_KEY = 'potok_food_diary_changed';
  
  // Закрытие календаря при клике вне его
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (calendarRef.current && !calendarRef.current.contains(event.target as Node)) {
        // Проверяем, что клик не по кнопке открытия календаря
        const button = (event.target as HTMLElement).closest('button');
        if (button && button.querySelector('svg[class*="lucide-calendar"]')) {
          return; // Не закрываем, если клик по кнопке календаря
        }
        setIsCalendarOpen(false);
      }
    };

    if (isCalendarOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isCalendarOpen]);
  
  // Переключение состояния раскрытия приёма пищи
  const toggleMealExpanded = (mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack') => {
    setExpandedMeals((prev) => ({
      ...prev,
      [mealType]: !prev[mealType],
    }));
  };
  
  // Переключение состояния "съедено" для продукта
  const toggleEntryEaten = (entryId: string) => {
    setEatenEntries((prev) => ({
      ...prev,
      [entryId]: !prev[entryId],
    }));
  };

  // Утилита для добавления дней к дате в формате YYYY-MM-DD (без использования Date)
  const addDaysToString = (dateStr: string, days: number): string => {
    const [year, month, day] = dateStr.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    date.setDate(date.getDate() + days);
    return getLocalDayKey(date);
  };

  // Утилита для получения дня недели из строки YYYY-MM-DD
  const getWeekdayFromString = (dateStr: string): string => {
    const [year, month, day] = dateStr.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    return ['В', 'П', 'В', 'С', 'Ч', 'П', 'С'][date.getDay()];
  };

  // Быстрый календарь всегда строится от сегодняшней даты (7 дней вперёд)
  const dates = useMemo(() => {
    const datesList = [];
    const today = getTodayDate();
    
    for (let i = 0; i < 7; i++) {
      const dateStr = addDaysToString(today, i);
      const [, , day] = dateStr.split('-').map(Number);
      
      datesList.push({
        date: dateStr,
        day: day,
        weekday: getWeekdayFromString(dateStr),
      });
    }
    return datesList;
  }, []); // Календарь не зависит от selectedDate, всегда показывает текущую неделю
  
  // Синхронизация с navigation state, если экран открыт с выбранной датой
  useEffect(() => {
    const nextDate = resolveDiarySelectedDateFromState(location.state, getTodayDate());
    setSelectedDate((prev) => (prev === nextDate ? prev : nextDate));

    const navigationState = location.state as
      | { mealType?: 'breakfast' | 'lunch' | 'dinner' | 'snack' }
      | undefined;
    if (navigationState?.mealType) {
      setExpandedMeals((prev) => ({
        ...prev,
        [navigationState.mealType as string]: true,
      }));
    }
  }, [location.state]);

  const meals = [
    { id: 'breakfast', name: 'ЗАВТРАК', icon: Coffee },
    { id: 'lunch', name: 'ОБЕД', icon: UtensilsCrossed },
    { id: 'dinner', name: 'УЖИН', icon: Utensils },
    { id: 'snack', name: 'ПЕРЕКУС', icon: Apple },
  ];

  const reloadMeals = useCallback(async (options?: { silent?: boolean }) => {
    if (!user?.id) return;
    const requestId = ++requestIdRef.current;
    const silent = options?.silent === true;

    if (!silent) {
      setIsLoading(true);
      setErrorMessage(null);
    }

    try {
      const owner = user.id;
      const hasSupplement = nativeManualDiaryReadEnabled || freeDiaryForwardEnabled;
      const [state, nativeRows, futureRows] = await Promise.all([
        uiRuntimeAdapter.getFoodDiaryState(owner, selectedDate, { fresh: hasSupplement || diaryDayMetadataSyncEnabled || isStagingPersonalFactEnabledV25() }),
        nativeManualDiaryReadEnabled
          ? readDiarySupplement(() => readNativeManualDiaryDay(owner, selectedDate))
          : Promise.resolve([]),
        freeDiaryForwardEnabled ? readDiarySupplement(() => readForwardDay(owner, selectedDate)) : Promise.resolve([]),
      ]);
      if (requestId !== requestIdRef.current || activeNativeScope.current !== diaryScope) return;
      if (nativeManualDiaryReadEnabled) setNativeDay(previous => resolveSupplement(previous, diaryScope, nativeRows));
      if (freeDiaryForwardEnabled) setForwardDay(previous => resolveSupplement(previous, diaryScope, futureRows));
      setRuntimeStatus(state.status);
      setSyncStatus(state.syncStatus ?? 'synced');
      const baseConfirmed = state.status !== 'error' && state.status !== 'offline' && state.meals?.date === selectedDate;
      if (baseConfirmed && state.meals) setConfirmedBaseDay({ scope: diaryScope, meals: state.meals });
      // A failed base read must not replace good rows for the same scope or
      // let local/cached rows masquerade as confirmed in a partial response.
      if (baseConfirmed || !hasSupplement) {
        setDailyMeals(state.meals ?? { date: selectedDate, breakfast: [], lunch: [], dinner: [], snack: [], water: 0 });
      } else {
        setDailyMeals(confirmedBaseDayRef.current?.scope === diaryScope ? confirmedBaseDayRef.current.meals : null);
      }
      const goal = state.goal;
      setGoalRead(baseConfirmed ? {
        scope: diaryScope,
        unavailable: state.goalUnavailable === true,
        targets: goal ? { calories: goal.calories, protein: goal.protein, fat: goal.fat, carbs: goal.carbs } : null,
      } : null);
      if (state.status === 'error' && !(nativeManualDiaryReadEnabled || freeDiaryForwardEnabled)) {
        setErrorMessage(state.message || 'Не удалось загрузить дневник. Проверьте соединение и попробуйте снова.');
      }
    } catch (error) {
      if (requestId !== requestIdRef.current || activeNativeScope.current !== diaryScope) return;
      console.error('[FoodDiary] Error loading meals:', error);
      setRuntimeStatus('error');
      setSyncStatus('failed');
      if (nativeManualDiaryReadEnabled) setNativeDay(previous => resolveSupplement(previous, diaryScope, null));
      if (freeDiaryForwardEnabled) setForwardDay(previous => resolveSupplement(previous, diaryScope, null));
      if (!(nativeManualDiaryReadEnabled || freeDiaryForwardEnabled)) {
        setErrorMessage('Не удалось загрузить дневник. Проверьте соединение и попробуйте снова.');
        setDailyMeals(null);
      }
    } finally {
      if (requestId === requestIdRef.current && activeNativeScope.current === diaryScope) setIsLoading(false);
    }
  }, [selectedDate, user?.id, diaryScope]);

  const retryDiary = async () => {
    if (isRetrying) return;
    setRetryScope(diaryScope);
    setErrorMessage(null);
    try {
      await reloadMeals({ silent: true });
    } finally {
      setRetryScope(previous => previous === diaryScope ? null : previous);
    }
  };

  // Load meals for selected date (приоритет localStorage для мгновенного отображения)
  useEffect(() => {
    reloadMeals();
  }, [reloadMeals]);

  // Goal targets handled by uiRuntimeAdapter in reloadMeals

  // Обработчик синхронизации данных с Supabase
  useEffect(() => {
    if (!user?.id) return;

    const handleMealsSynced = (event: CustomEvent) => {
      const { userId, date, meals } = event.detail;
      if (userId === user.id && date === selectedDate && meals?.date === selectedDate &&
          activeNativeScope.current === diaryScope) {
        void reloadMeals({ silent: true });
      }
    };

    window.addEventListener('meals-synced', handleMealsSynced as EventListener);

    return () => {
      window.removeEventListener('meals-synced', handleMealsSynced as EventListener);
    };
  }, [selectedDate, user?.id, diaryScope, reloadMeals]);

  useEffect(() => {
    if (!user?.id) return;

    const handleDiaryChanged = (payload: unknown) => {
      if (!payload || typeof payload !== 'object') return;
      const message = payload as { type?: string; userId?: string; date?: string };
      if (message.type !== 'food_diary_changed') return;
      if (message.userId !== user.id) return;
      if (message.date !== selectedDate) return;
      void reloadMeals({ silent: true });
    };

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel('potok');
      channel.onmessage = (event) => handleDiaryChanged(event.data);
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== FOOD_DIARY_SYNC_STORAGE_KEY || !event.newValue) return;
      try {
        const parsed = JSON.parse(event.newValue);
        handleDiaryChanged(parsed);
      } catch {
        // ignore invalid payload
      }
    };
    window.addEventListener('storage', onStorage);

    return () => {
      window.removeEventListener('storage', onStorage);
      if (channel) {
        channel.close();
      }
    };
  }, [selectedDate, user?.id, reloadMeals]);

  // Calculate totals
  const scopedNativeDay = nativeDay?.scope === diaryScope ? nativeDay : null;
  const nativeRows = scopedNativeDay?.rows ?? [];
  const scopedForwardDay = forwardDay?.scope === diaryScope ? forwardDay : null;
  const forwardRows = scopedForwardDay?.rows ?? [];
  // Partial view never uses the working copy that can contain optimistic edits.
  const confirmedBaseMeals = confirmedBaseDay?.scope === diaryScope ? confirmedBaseDay.meals : null;
  const partialMealData = Boolean(confirmedBaseMeals &&
    meals.some(meal => confirmedBaseMeals[meal.id as 'breakfast' | 'lunch' | 'dinner' | 'snack'].length)) ||
    nativeRows.length > 0 || forwardRows.length > 0;
  const baseDayReady = Boolean(confirmedBaseMeals) && runtimeStatus !== 'error' && runtimeStatus !== 'offline';
  const sourcesReady = (!freeDiaryForwardEnabled || (scopedForwardDay?.ready === true && baseDayReady)) &&
    (!nativeManualDiaryReadEnabled || (scopedNativeDay?.ready === true && baseDayReady));
  let mixedTotals: ReturnType<typeof summarizeDiaryWithNativeRowsV1> | null = null;
  let summaryReady = sourcesReady;
  if (sourcesReady && nativeRows.length && dailyMeals) {
    try { mixedTotals = summarizeDiaryWithNativeRowsV1(dailyMeals, nativeRows); }
    catch { summaryReady = false; }
  }
  const allowWholeMealActions = summaryReady && !isLoading && !isRetrying;
  const wholeMealScope = useRef<DiaryDayScope | null>(null);
  wholeMealScope.current = allowWholeMealActions ? diaryScope : null;
  const dayTotals = mixedTotals?.total ?? (dailyMeals?.date === selectedDate ? mealService.calculateDayTotals(dailyMeals) : emptyTotals);
  const planTotals = addForwardTotals(emptyTotals, forwardRows);
  const waterGlasses = dailyMeals?.date === selectedDate ? dailyMeals.water || 0 : 0;
  const isFutureDay = selectedDate > getTodayDate();
  const hasActualRows = nativeRows.length > 0 || Boolean(dailyMeals?.date === selectedDate &&
    meals.some(meal => dailyMeals[meal.id as 'breakfast' | 'lunch' | 'dinner' | 'snack'].length));
  const closeForwardEditor = () => {
    setEditingForward(null);
    void reloadMeals({ silent: true });
  };
  const submitForwardEdit = async ({ amount, operationId }: { amount: string; operationId: string }) => {
    const owner = user?.id;
    const selected = editingForward;
    if (!owner || !isFutureDay || !selected || selected.scope !== wholeMealScope.current) {
      throw Object.assign(new Error('diary_scope_changed'), { code: 'P0002' });
    }
    await editFreeDiaryForwardQuantity(owner, {
      id: selected.row.id, day: selected.scope.day, meal: selected.row.meal,
      expectedRevision: selected.row.revision, amount, operationId,
    });
    if (activeNativeScope.current !== selected.scope) return;
    closeForwardEditor();
  };
  const removeCopy=async(row:FreeDiaryForwardRow)=>{
    const owner=user?.id;
    const day=selectedDate;
    if (!owner || removingForward.current || !window.confirm(`Удалить «${row.name}» только из этого дня?`)) return;
    removingForward.current=true;
    try {
      await removeForwardEntry(owner,row.id);
      if (activeNativeScope.current.owner===owner && activeNativeScope.current.day===day) await reloadMeals({silent:true});
    } catch {
      if (activeNativeScope.current.owner===owner && activeNativeScope.current.day===day) setErrorMessage('Не удалось подтвердить удаление. Обновите день и попробуйте ещё раз.');
    } finally { removingForward.current=false; }
  };
  const closeNative = () => { setNativeEditing(null); void reloadMeals({ silent: true }); };
  const submitNative = async (row: NativeManualDiaryRowV1, amount: string | null) => {
    const owner = user?.id;
    if (!owner || row.snapshot.ownerId !== owner || row.date !== selectedDate || !nativeWriteEnabled) return;
    const client = nativeManualFoodStagingClient(owner, pilot);
    if (amount === null) await client.remove(row); else await client.changeAmount(row, amount);
    if (activeNativeScope.current.owner === owner && activeNativeScope.current.day === row.date) {
      setNativeEditing(null);
      await reloadMeals();
    }
  };
  
  const scopedGoal = goalRead?.scope === diaryScope ? goalRead : null;
  const goalUnavailable = scopedGoal?.unavailable === true;
  const goalReady = scopedGoal !== null && !goalUnavailable;
  // Preserve a locally saved goal when the server explicitly confirms there
  // is no server goal. A failed read is not confirmation of absence.
  const localGoal = useMemo((): DiaryAmounts | null => {
    if (!goalReady || scopedGoal?.targets || !user?.id) return null;
    try {
      const stored = localStorage.getItem(`goal_${user.id}`);
      if (!stored) return null;
      const parsed = JSON.parse(stored);
      const values = [parsed.calories, parsed.proteins ?? parsed.protein, parsed.fats ?? parsed.fat, parsed.carbs];
      if (!values.every(value => (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) &&
          Number.isFinite(Number(value)) && Number(value) >= 0)) return null;
      const [calories, protein, fat, carbs] = values.map(Number);
      return { calories, protein, fat, carbs };
    } catch { return null; }
  }, [goalReady, scopedGoal, user?.id]);
  const targetAmounts = scopedGoal?.targets ?? localGoal ?? defaultTargets;
  const balance = diaryTargetBalance(dayTotals, targetAmounts);
  // Keep the existing coach event thresholds; the more precise UI remainder
  // is not a change to when coaching events fire.
  const legacyMacroAmount = (value: number) => Math.round(value * 10) / 10;
  const overCalories = Math.max(0, Math.round(Math.round(dayTotals.calories) - targetAmounts.calories));
  const overProtein = Math.max(0, legacyMacroAmount(legacyMacroAmount(dayTotals.protein) - targetAmounts.protein));
  const overFat = Math.max(0, legacyMacroAmount(legacyMacroAmount(dayTotals.fat) - targetAmounts.fat));
  const overCarbs = Math.max(0, Math.round(legacyMacroAmount(dayTotals.carbs) - targetAmounts.carbs));
  useEffect(() => {
    if (!user?.id || !goalReady || !summaryReady || isFutureDay) return;
    const emitOverTarget = (type: string, value: number) => {
      if (value <= 0) return;
      const key = `${selectedDate}:${type}:${value}`;
      if (overEventKeys.current.has(key)) return;
      overEventKeys.current.add(key);
      void coachRuntime.handleUserEvent(
        {
          type,
          timestamp: new Date().toISOString(),
          payload: {
            date: selectedDate,
            over_value: value,
            source: 'ui',
          },
          confidence: 0.55,
          safetyClass: 'normal',
          trustImpact: 0,
        },
        buildCoachContext()
      );
    };

    emitOverTarget('CalorieOverTarget', overCalories);
    emitOverTarget('ProteinOverTarget', overProtein);
    emitOverTarget('FatOverTarget', overFat);
    emitOverTarget('CarbOverTarget', overCarbs);
  }, [goalReady, overCalories, overCarbs, overFat, overProtein, selectedDate, user?.id, summaryReady, isFutureDay]);

  const reportError = (message: string, error?: unknown) => {
    console.error('[FoodDiary]', message, error);
    setSuccessMessage(null);
    setErrorMessage(message);
  };

  const buildCoachContext = (): CoachScreenContext => ({
    screen: 'Today',
    userMode: 'Manual',
    subscriptionState: user?.hasPremium ? 'Premium' : 'Free',
    trustLevel: undefined,
    safetyFlags: [],
  });

  const emitMealLogged = (payload: Record<string, unknown>) => {
    if (!user?.id) return;
    void coachRuntime.handleUserEvent(
      {
        type: 'MealLogged',
        timestamp: new Date().toISOString(),
        payload: { ...payload, source: 'ui' },
        confidence: 0.6,
        safetyClass: 'normal',
        trustImpact: 0,
      },
      buildCoachContext()
    );
  };

  const handleMealClick = (mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack') => {
    setSelectedMealType(mealType);
    navigate('/nutrition/search', { state: { mealType, selectedDate } });
  };

  const loadMyProducts = useCallback(async () => {
    if (!user?.id) {
      setMyProducts([]);
      setMyProductsStatus('error');
      setMyProductsError('Войдите, чтобы увидеть свои продукты');
      return;
    }

    setMyProductsStatus('loading');
    setMyProductsError(null);
    try {
      const foods = await foodService.getUserFoods(user.id);
      setMyProducts(foods);
      setMyProductsStatus('ready');
    } catch (error) {
      console.error('[FoodDiary] Failed to load my products:', error);
      setMyProducts([]);
      setMyProductsStatus('error');
      setMyProductsError('Не удалось загрузить мои продукты');
    }
  }, [user?.id]);

  const handleMyProductSelect = async (
    food: Food,
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack'
  ) => {
    const hydrated = await foodService.hydrateFoodForDiarySelection(food, user?.id);
    if (isSuspiciousAllZeroCatalogFood(hydrated)) {
      alert('Этот продукт временно скрыт: в каталоге повреждены КБЖУ. Выберите другой продукт.');
      return;
    }

    setSelectedMealType(mealType);
    setSelectedFood(hydrated);
    setShowAddProductModal(false);
    setIsAddFoodModalOpen(true);
  };

  const handleFoodSelect = async (food: Food) => {
    const hydrated = await foodService.hydrateFoodForDiarySelection(food, user?.id);
    if (isSuspiciousAllZeroCatalogFood(hydrated)) {
      alert('Этот продукт временно скрыт: в каталоге повреждены КБЖУ. Выберите другой продукт.');
      return;
    }
    setSelectedFood(hydrated);
    setIsSearchModalOpen(false);
    setIsBarcodeModalOpen(false);
    setIsAddFoodModalOpen(true);
  };

  const handleBarcodeFoodSelect = (food: Food) => {
    if (!user?.id || activeNativeScope.current !== diaryScope) return;
    if (isSuspiciousAllZeroCatalogFood(food)) {
      alert('Этот продукт временно скрыт: в каталоге повреждены КБЖУ. Выберите другой продукт.');
      return;
    }
    setScannedFood(food);
    setIsBarcodeModalOpen(false);
    setIsConfirmScannedFoodModalOpen(true);
  };

  const handleCameraScan = (barcode: string) => {
    if (!user?.id || activeNativeScope.current !== diaryScope) return;
    setScannedBarcode(barcode);
    setIsCameraModalOpen(false);
    setIsBarcodeModalOpen(true);
  };

  const handleConfirmScannedFood = async (
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack',
    amount: number,
    unit: FoodDisplayUnit
  ) => {
    if (!user?.id || !scannedFood || dailyMeals?.date !== diaryScope.day) {
      throw new Error('diary_scope_changed');
    }

    // Пересчитываем калории и БЖУ на основе веса
    const grams = convertDisplayToGrams(amount, unit, scannedFood.name);
    const k = grams / 100;
    const entry: MealEntry = {
      id: `meal_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      foodId: scannedFood.id,
      food: scannedFood,
      weight: grams,
      calories: scannedFood.calories * k,
      protein: scannedFood.protein * k,
      fat: scannedFood.fat * k,
      carbs: scannedFood.carbs * k,
      baseUnit: 'г',
      displayUnit: unit,
      displayAmount: amount,
    };

    await saveConfirmedFood(user.id, mealType, entry);
    if (activeNativeScope.current === diaryScope) handleRejectScannedFood();
  };

  const handleRejectScannedFood = () => {
    setIsConfirmScannedFoodModalOpen(false);
    setScannedFood(null);
  };

  const saveConfirmedFood = async (
    owner: string,
    mealType: NonNullable<typeof selectedMealType>,
    entry: MealEntry
  ) => {
    const day = diaryScope.day;
    const saved = await saveWithDiaryAddIntent({
      owner, day, meal: mealType, foodId: entry.canonicalFoodId || entry.foodId,
      unit: entry.displayUnit ?? 'г', amount: entry.displayAmount ?? entry.weight,
    }, idempotencyKey => mealService.addMealEntry(owner, day, mealType, normalizeEntry({ ...entry, idempotencyKey })));
    if (activeNativeScope.current !== diaryScope) return;

    setDailyMeals(prev => {
      if (!prev || prev.date !== diaryScope.day) return prev;
      const list = [...prev[mealType]];
      const index = list.findIndex(item =>
        item.id === saved.id || (saved.idempotencyKey && item.idempotencyKey === saved.idempotencyKey)
      );
      if (index >= 0) list[index] = saved;
      else list.push(saved);
      return { ...prev, [mealType]: list };
    });
    setExpandedMeals(prev => ({ ...prev, [mealType]: true }));
    setErrorMessage(null);
    setSuccessMessage('Добавлено в дневник');
  };

  const handleAddFood = async (entry: MealEntry) => {
    if (!user?.id || !selectedMealType || dailyMeals?.date !== diaryScope.day) {
      throw new Error('diary_scope_changed');
    }
    await saveConfirmedFood(user.id, selectedMealType, entry);
    if (activeNativeScope.current === diaryScope) setSelectedMealType(null);
  };

  const handleWaterChange = async (water: number) => {
    if (!user?.id || dailyMeals?.date !== diaryScope.day || waterWriteInFlight.current) return;
    const scope = diaryScope;
    waterWriteInFlight.current = true;
    try {
      await mealService.updateWater(user.id, scope.day, water);
      if (activeNativeScope.current !== scope) return;
      setDailyMeals(previous => previous?.date === scope.day ? { ...previous, water } : previous);
      setErrorMessage(null);
    } catch {
      if (activeNativeScope.current === scope) setErrorMessage('Не удалось подтвердить сохранение воды. Обновите дневник и попробуйте ещё раз.');
    } finally {
      waterWriteInFlight.current = false;
    }
  };

  const handleCreateCustomFood = (food: UserCustomFood) => {
    handleFoodSelect(food);
  };

  const handleEntryClick = (entry: MealEntry, mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack') => {
    if(entry.planFactEventId)return;
    setEditingEntry(entry);
    setSelectedMealType(mealType);
    setIsEditEntryModalOpen(true);
  };

  const buildIdempotencyKey = (mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack', foodId: string) => {
    return `${selectedDate}:${mealType}:${foodId}`;
  };

  const resolveCanonicalFoodId = (entry: MealEntry): string | null => {
    const isValidUUID = (value?: string | null): boolean =>
      Boolean(value) && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value));

    if (isValidUUID(entry.canonicalFoodId)) return entry.canonicalFoodId ?? null;
    if (isValidUUID(entry.food?.canonical_food_id ?? null)) return entry.food?.canonical_food_id ?? null;
    if (isValidUUID(entry.foodId)) return entry.foodId;
    if (isValidUUID(entry.food?.id ?? null)) return entry.food?.id ?? null;
    return null;
  };

  // Нормализация числовых полей записи, чтобы вес/КБЖУ сразу были числами
  const normalizeEntry = (entry: MealEntry): MealEntry => ({
    ...entry,
    weight: Number(entry.weight) || 0,
    calories: Number(entry.calories) || 0,
    protein: Number(entry.protein) || 0,
    fat: Number(entry.fat) || 0,
    carbs: Number(entry.carbs) || 0,
    note: entry.note || null, // Сохраняем заметку
    baseUnit: entry.baseUnit || 'г',
    displayUnit: entry.displayUnit || 'г',
    displayAmount: Number(entry.displayAmount ?? entry.weight) || 0,
    idempotencyKey: entry.idempotencyKey,
    canonicalFoodId: resolveCanonicalFoodId(entry),
  });

  const handleUpdateEntry = async (mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack', updatedEntry: MealEntry) => {
    if (!user?.id || !dailyMeals) return;
    const normalizedEntry = normalizeEntry({
      ...updatedEntry,
      idempotencyKey: updatedEntry.idempotencyKey || buildIdempotencyKey(mealType, updatedEntry.foodId),
    });

    // Оптимистичное обновление - сразу обновляем UI
    setDailyMeals((prev) => {
      if (!prev) return prev;
      const updated = { ...prev };
      const index = updated[mealType].findIndex((e) => e.id === updatedEntry.id);
      if (index !== -1) {
        updated[mealType] = [...updated[mealType]];
        updated[mealType][index] = normalizedEntry;
      }
      return updated;
    });
    
    try {
      await mealService.updateMealEntry(user.id, selectedDate, mealType, updatedEntry.id, normalizedEntry);
      setIsEditEntryModalOpen(false);
      setEditingEntry(null);
      setSelectedMealType(null);
    } catch (error) {
      reportError('Не удалось обновить продукт. Проверьте соединение и попробуйте снова.', error);
      const meals = await mealService.getFoodDiaryByDate(user.id, selectedDate);
      setDailyMeals(meals);
      throw error;
    }
  };

  const removeConfirmedRows = (mealType: NonNullable<typeof selectedMealType>, entryIds: readonly string[]) => {
    if (activeNativeScope.current !== diaryScope) return;

    const ids = new Set(entryIds);
    setDailyMeals(prev => prev?.date === diaryScope.day
      ? { ...prev, [mealType]: prev[mealType].filter(entry => !ids.has(entry.id)) }
      : prev);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const handleDeleteEntry = async () => {
    if (!user?.id || !selectedMealType || !editingEntry || dailyMeals?.date !== diaryScope.day) {
      throw new Error('diary_scope_changed');
    }
    const { id } = editingEntry;
    await mealService.removeMealEntry(user.id, diaryScope.day, selectedMealType, id);
    removeConfirmedRows(selectedMealType, [id]);
  };

  const handleDeleteMealClick = (mealType: NonNullable<typeof selectedMealType>) => {
    if (!user?.id || dailyMeals?.date !== diaryScope.day || !dailyMeals[mealType].length) return;
    setMealToClear({ scope: diaryScope, mealType, entryIds: dailyMeals[mealType].map(entry => entry.id) });
  };

  const handleClearMeal = async () => {
    if (!user?.id || !mealToClear || mealToClear.scope !== diaryScope || wholeMealScope.current !== diaryScope) {
      throw new Error('diary_scope_changed');
    }

    const { mealType, entryIds } = mealToClear;
    const owner = user.id;
    const day = diaryScope.day;
    const [nativeRows, plannedRows] = await Promise.all([
      nativeManualDiaryReadEnabled ? readNativeManualDiaryDay(owner, day) : [],
      freeDiaryForwardEnabled ? readForwardDay(owner, day) : [],
    ]).catch(() => {
      throw new Error('Не удалось проверить состав приёма. Ничего не удалено.');
    });
    if (activeNativeScope.current !== diaryScope || wholeMealScope.current !== diaryScope) throw new Error('diary_scope_changed');
    if (nativeRows.some(row => row.mealType === mealType) || plannedRows.some(row => row.meal === mealType)) {
      throw new Error('В приёме есть записи в мл, порциях или из плана. Удалите нужные записи по отдельности.');
    }

    try {
      await mealService.clearMealType(owner, day, mealType, entryIds);
    } catch (error) {
      console.error('[FoodDiary] Failed to clear meal:', error);
      throw new Error('Не удалось подтвердить удаление. Проверьте соединение и попробуйте снова.');
    }
    removeConfirmedRows(mealType, entryIds);
  };

  const handleNoteClick = (mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack') => {
    // Открываем модальное окно заметки
    setNoteMealType(mealType);
    setIsNoteModalOpen(true);
  };

  const writeMealNote = async (mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack', note: string) => {
    const scope = diaryScope;
    if (!user?.id || dailyMeals?.date !== scope.day) throw new Error('diary_scope_changed');
    await mealService.saveMealNote(user.id, scope.day, mealType, note);
    if (activeNativeScope.current !== scope) return;
    setErrorMessage(null);
    setDailyMeals(previous => previous?.date === scope.day ? {
      ...previous,
      notes: {
        ...(previous.notes ?? { breakfast: null, lunch: null, dinner: null, snack: null }),
        [mealType]: note.trim() || null,
      },
    } : previous);
  };

  const handleSaveNote = async (note: string) => {
    if (!noteMealType) throw new Error('diary_scope_changed');
    await writeMealNote(noteMealType, note);
  };

  const handleDeleteNote = async (mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack') => {
    const scope = diaryScope;
    try {
      await writeMealNote(mealType, '');
    } catch {
      if (activeNativeScope.current === scope) setErrorMessage('Не удалось подтвердить удаление заметки. Обновите дневник и попробуйте ещё раз.');
    }
  };

  const mixedMealRecipeEnabled = import.meta.env.VITE_MIXED_MEAL_RECIPE === 'true' && nativeWriteEnabled && !isFutureDay;

  const handleSaveAsRecipeClick = (mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack') => {
    if (wholeMealScope.current !== diaryScope) return;
    setSavingMealType(mealType);
    setIsSaveRecipeModalOpen(true);
  };

  const handleSaveRecipe = async (name: string, note?: string) => {
    if (!user?.id || !savingMealType || dailyMeals?.date !== diaryScope.day || wholeMealScope.current !== diaryScope) {
      throw new Error('recipe_meal_changed');
    }
    const mealEntries = dailyMeals[savingMealType];
    const nativeEntries = nativeRows.filter(row => row.mealType === savingMealType);
    const planned = forwardRows.some(row => row.meal === savingMealType);
    if (nativeEntries.length) {
      if (!mixedMealRecipeEnabled) throw new Error('recipe_meal_changed');
      await recipesService.createMixedRecipeFromMeal({ name, note, userId: user.id,
        day: diaryScope.day, mealType: savingMealType, gramRows: mealEntries, nativeRows: nativeEntries });
    } else {
      if (!mealEntries.length || planned) throw new Error('recipe_meal_changed');
      await recipesService.createRecipeFromMeal({ name, note, mealEntries, userId: user.id });
    }
    if (activeNativeScope.current !== diaryScope) return;
    setIsSaveRecipeModalOpen(false);
    setSavingMealType(null);
    alert(`Рецепт "${name}" сохранён в "Мои рецепты"`);
  };

  const formatSelectedDate = () => {
    // Используем selectedDate напрямую (это уже строка YYYY-MM-DD)
    const dateStr = selectedDate;
    
    // Получаем сегодняшнюю дату в локальном времени
    const today = new Date();
    const todayStr = getLocalDayKey(today);
    
    // Получаем вчерашнюю дату в локальном времени
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const yesterdayStr = getLocalDayKey(yesterday);
    
    // Получаем завтрашнюю дату в локальном времени
    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    const tomorrowStr = getLocalDayKey(tomorrow);

    // Парсим выбранную дату для форматирования (используем значения напрямую из строки)
    const [year, month, day] = dateStr.split('-').map(Number);
    
    // Используем значения напрямую из строки, чтобы избежать проблем с часовыми поясами
    const months = [
      'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
      'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'
    ];

    const base = `${day} ${months[month - 1]} ${year}`;
    
    // Сравниваем строки дат напрямую
    if (dateStr === todayStr) return `Сегодня, ${base}`;
    if (dateStr === yesterdayStr) return `Вчера, ${base}`;
    if (dateStr === tomorrowStr) return `Завтра, ${base}`;
    
    // Для дат далеко в прошлом или будущем просто показываем дату
    return base;
  };

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // Компонент блока приёма пищи с локальным меню
  async function undoPlanMeal(entry:MealEntry,mealType:'breakfast'|'lunch'|'dinner'|'snack'){
    if(!user?.id||!entry.planFactEventId||!isStagingPersonalFactEnabledV25()||undoPlanFactPending.current)return;
    const owner=user.id,day=selectedDate,scope=diaryScope;
    undoPlanFactPending.current=true;
    try{await undoFactV25(owner,entry.planFactEventId,day,mealType,crypto.randomUUID());if(activeNativeScope.current===scope){await reloadMeals();setSuccessMessage('Приём пищи из меню отменён.');}}
    catch{if(activeNativeScope.current===scope){setErrorMessage('Отмена не подтверждена. Обнови дневник и проверь запись.');await reloadMeals();}}
    finally{undoPlanFactPending.current=false;}
  }
  const MealBlock: React.FC<{
    meal: (typeof meals)[number];
    mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
    mealEntries: MealEntry[];
    nativeEntries: readonly NativeManualDiaryRowV1[];
    forwardEntries: readonly FreeDiaryForwardRow[];
    mealTotals: { calories: number; protein: number; fat: number; carbs: number } | null;
    isExpanded: boolean;
    toggleMealExpanded: (type: 'breakfast' | 'lunch' | 'dinner' | 'snack') => void;
    onCopyMeal: (mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack') => void;
    onDeleteMeal: (mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack') => void;
    onNoteClick: (mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack') => void;
    onDeleteNote?: (mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack') => void;
    onSaveAsRecipe: (mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack') => void;
    mealNote: string | null | undefined;
  }> = ({ meal, mealType, mealEntries, nativeEntries, forwardEntries, mealTotals, isExpanded, toggleMealExpanded, onCopyMeal, onDeleteMeal, onNoteClick, onDeleteNote, onSaveAsRecipe, mealNote }) => {
    const [menuOpen, setMenuOpen] = useState(false);
    const menuRef = useRef<HTMLDivElement | null>(null);
    const menuButtonRef = useRef<HTMLButtonElement | null>(null);
    const [noteMenuOpen, setNoteMenuOpen] = useState(false);
    const noteMenuRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
      if (!menuOpen) return;
      const handleClickOutside = (event: MouseEvent) => {
        const node = event.target as Node;
        if (!menuRef.current?.contains(node) && !menuButtonRef.current?.contains(node)) setMenuOpen(false);
      };
      const handleEscape = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
          setMenuOpen(false);
          menuButtonRef.current?.focus();
        }
      };
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleEscape);
      return () => {
        document.removeEventListener('mousedown', handleClickOutside);
        document.removeEventListener('keydown', handleEscape);
      };
    }, [menuOpen]);

    // Закрытие меню заметки по клику вне
    useEffect(() => {
      const handleClickOutside = (event: MouseEvent) => {
        if (noteMenuRef.current && !noteMenuRef.current.contains(event.target as Node)) {
          setNoteMenuOpen(false);
        }
      };
      if (noteMenuOpen) {
        document.addEventListener('mousedown', handleClickOutside);
      }
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [noteMenuOpen]);

    const hasEntries = mealEntries.length > 0 || nativeEntries.length > 0 || forwardEntries.length > 0;
    const hasNative = nativeEntries.length > 0;
    const hasActual = mealEntries.length > 0 || hasNative;
    const plannedTotals = addForwardTotals(emptyTotals, forwardEntries);
    const mixed = hasNative && mealEntries.length > 0;
    const projected=mealEntries.find(entry=>entry.planFactEventId);
    const canCopyMeal = !projected && allowWholeMealActions && hasEntries && (mixed ? mixedCopyEnabled : !hasNative || nativeCopyEnabled);
    const canSaveAsRecipe = !projected && hasActual && (hasNative ? mixedMealRecipeEnabled : !forwardEntries.length);
    return (
      <div className="border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 overflow-visible">
        <div className="relative flex items-center py-3 border-b border-gray-200 dark:border-gray-700">
          <div className="flex-shrink-0 w-10 h-10 flex items-center justify-center mr-3">
            <meal.icon className="w-6 h-6 text-gray-700 dark:text-gray-300" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white uppercase">
                {meal.name}
              </h3>
              {hasActual && mealTotals && (
                <span className="text-xs text-gray-600 dark:text-gray-400 ml-2">
                  {Math.round(mealTotals.calories)}
                </span>
              )}
            </div>

            {hasActual && mealTotals && (
              <div className="flex items-center gap-3 text-xs text-gray-600 dark:text-gray-400">
                <span>{mealTotals.protein.toFixed(2).replace('.', ',')}</span>
                <span>{mealTotals.fat.toFixed(2).replace('.', ',')}</span>
                <span>{mealTotals.carbs.toFixed(0)}</span>
              </div>
            )}
            
            {summaryReady && forwardEntries.length > 0 && <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">План: {formatNativeDiaryNumber(String(plannedTotals.calories))} ккал</p>}
            {summaryReady && hasNative && (!canSaveAsRecipe || !canCopyMeal) && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              {canSaveAsRecipe ? 'Копирование такого приёма пока недоступно.' : mixed
                ? (canCopyMeal ? 'Смешанный приём пока нельзя сохранить как рецепт.' : 'Смешанный приём в граммах, мл или порциях пока нельзя копировать или сохранить как рецепт.')
                : canCopyMeal
                  ? 'Приём в мл или порциях пока нельзя сохранить как рецепт.'
                  : 'Копирование и сохранение такого приёма как рецепта пока недоступны.'}
            </p>}
            {/* Отображение заметки (всегда видна, даже если блок свёрнут) */}
            {mealNote && (
              <div className="mt-2 relative">
                <div
                  onClick={() => setNoteMenuOpen((v) => !v)}
                  className="flex items-start gap-2 cursor-pointer hover:opacity-70 transition-opacity"
                >
                  <StickyNote className="w-4 h-4 text-gray-500 dark:text-gray-400 mt-0.5 flex-shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs text-gray-600 dark:text-gray-400 line-clamp-2">{mealNote}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">{diaryDayMetadataSyncEnabled ? 'Синхронизируется с аккаунтом' : 'Только на этом устройстве'}</p>
                  </div>
                </div>
                
                {/* Меню заметки */}
                {noteMenuOpen && (
                  <div
                    ref={noteMenuRef}
                    className="absolute top-full left-0 mt-2 z-50"
                  >
                    <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg shadow-lg p-2 min-w-[120px]">
                      <button
                        onClick={() => {
                          setNoteMenuOpen(false);
                          onNoteClick(mealType);
                        }}
                        className="w-full px-3 py-2 text-left text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded transition-colors"
                      >
                        Изменить
                      </button>
                      <button
                        onClick={() => {
                          setNoteMenuOpen(false);
                          onDeleteNote?.(mealType);
                        }}
                        className="w-full px-3 py-2 text-left text-sm text-red-600 dark:text-red-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded transition-colors"
                      >
                        Удалить
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 ml-3">
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded transition-colors"
              aria-expanded={menuOpen}
              disabled={!allowWholeMealActions}
              title={!allowWholeMealActions ? 'Доступно после полной загрузки приёма' : undefined}
              aria-label={`Меню приёма пищи: ${meal.name.toLowerCase()}`}
            >
              <MoreVertical className="w-5 h-5 text-gray-600 dark:text-gray-400" />
            </button>
            {summaryReady && hasEntries && (
              <button
                onClick={() => toggleMealExpanded(mealType)}
                className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded transition-colors"
                aria-label={isExpanded ? 'Свернуть' : 'Развернуть'}
              >
                {isExpanded ? (
                  <ChevronDown className="w-5 h-5 text-gray-600 dark:text-gray-400 transition-transform" />
                ) : (
                  <ChevronUp className="w-5 h-5 text-gray-600 dark:text-gray-400 transition-transform" />
                )}
              </button>
            )}
            <button
              onClick={() => handleMealClick(mealType)}
              className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded transition-colors"
              aria-label="Добавить продукт"
            >
              <Plus className="w-5 h-5 text-gray-600 dark:text-gray-400" />
            </button>
          </div>

          {menuOpen && allowWholeMealActions && (
            <div
              ref={menuRef}
              className="absolute right-0 top-full z-40 mt-1 flex w-52 max-w-full flex-col rounded-xl border border-gray-200 bg-white p-1 shadow-lg dark:border-gray-700 dark:bg-gray-800"
            >
              {canCopyMeal && (
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onCopyMeal(mealType); }}
                  aria-label={`Копировать: ${meal.name.toLowerCase()}`}
                  className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-left text-sm text-green-700 hover:bg-green-50 dark:text-green-400 dark:hover:bg-green-900/30"
                >
                  <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Копировать
                </button>
              )}
              {canSaveAsRecipe && <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onSaveAsRecipe(mealType); }}
                  className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-left text-sm text-gray-800 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  <Heart className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Сохранить как рецепт
                </button>}
              {projected&&isStagingPersonalFactEnabledV25()&&<button type="button" onClick={()=>{setMenuOpen(false);void undoPlanMeal(projected,mealType);}} className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-left text-sm text-gray-800 hover:bg-gray-100 dark:text-gray-200"><Trash2 className="h-4 w-4"/>Отменить приём из меню</button>}
              {!projected && !hasNative && !forwardEntries.length && <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onDeleteMeal(mealType); }}
                  className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-left text-sm text-gray-800 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700"
                >
                  <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Удалить
                </button>}
              <button
                type="button"
                onClick={() => { setMenuOpen(false); onNoteClick(mealType); }}
                className="flex min-h-11 items-center gap-2 rounded-lg px-3 text-left text-sm text-gray-800 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-700"
              >
                <StickyNote className="h-4 w-4 shrink-0" aria-hidden="true" />
                Заметка
              </button>
            </div>
          )}
        </div>

        {hasEntries && (
          <div
            className={`overflow-hidden transition-all duration-300 ease-in-out ${
              !summaryReady ? 'opacity-100' : isExpanded ? 'max-h-[1000px] opacity-100' : 'max-h-0 opacity-0'
            }`}
          >
            <div className="space-y-2">
              {forwardEntries.map(row=><div key={row.id} className="flex items-center justify-between gap-2 border-b border-gray-100 p-3 dark:border-gray-700">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{row.name} <span className="text-xs font-normal text-gray-500 dark:text-gray-400">· План</span></p>
                  <p className="text-xs text-gray-600 dark:text-gray-400">{formatNativeDiaryNumber(String(row.amount))} {row.unit} · {formatNativeDiaryNumber(String(row.calories))} ккал</p>
                  <p className="text-xs text-gray-600 dark:text-gray-400">Б: {formatNativeDiaryNumber(String(row.protein))} · Ж: {formatNativeDiaryNumber(String(row.fat))} · У: {formatNativeDiaryNumber(String(row.carbs))}</p>
                </div>
                {allowWholeMealActions && freeDiaryForwardQuantityEnabled && isFutureDay &&
                  <button type="button" className="min-h-11 shrink-0 rounded px-2 text-xs underline"
                    aria-label={`Изменить в плане: ${row.name}`}
                    onClick={() => setEditingForward({ scope: diaryScope, row })}>Изменить</button>}
                {summaryReady && <button type="button" className="shrink-0 rounded p-2" onClick={()=>void removeCopy(row)} aria-label={`Удалить: ${row.name}`}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>}
              </div>)}
              {nativeEntries.map((row) => {
                const canEdit = summaryReady && nativeWriteEnabled;
                const NativeRow = canEdit ? 'button' : 'div';
                return <NativeRow key={'native-' + row.id}
                  {...(canEdit
                    ? { type: 'button' as const, onClick: () => setNativeEditing(row), 'aria-label': `Изменить: ${row.name}` }
                    : {})}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm dark:text-white">
                  <span className="min-w-0">
                    <ProductIdentity name={row.name} brand={row.brand} showBarcode={false} nameClassName="text-sm font-medium" />
                    <span className="text-xs text-gray-600 dark:text-gray-300">
                      {formatNativeDiaryNumber(row.snapshot.amount)} {row.snapshot.unit === 'ml' ? 'мл' : 'порц.'}
                    </span>
                  </span>
                  <span className="shrink-0">{formatNativeDiaryNumber(row.snapshot.totals.calories)} ккал</span>
                </NativeRow>;
              })}
              {mealEntries.map((entry) => {
                const isEaten = !!entry.planFactEventId || eatenEntries[entry.id] || false;
                return (
                  <div
                    key={entry.id}
                    className="flex items-start gap-2 mobile-lg:gap-3 hover:bg-gray-50 dark:hover:bg-gray-900/50 rounded transition-colors w-full max-w-full overflow-hidden"
                    style={{ padding: '12px' }}
                  >
                    <div 
                      className="flex-1 min-w-0 max-w-full cursor-pointer overflow-hidden"
                      onClick={summaryReady&&!entry.planFactEventId ? () => handleEntryClick(entry, mealType) : undefined}
                    >
                      <ProductIdentity name={entry.food.name} brand={entry.food.brand} showBarcode={false} nameClassName="text-sm font-medium" />
                      <div className="flex flex-wrap items-center gap-1.5 mb-0.5 max-w-full">
                        {entry.planFactEventId?<span className="text-xs text-emerald-700">Из меню</span>:<FoodSourceBadge food={entry.food} className="flex-shrink-0" />}
                        <span className="text-xs text-gray-500 dark:text-gray-400 break-words">
                          {formatDisplayAmount(entry.displayAmount, entry.displayUnit) || `${Math.round(Number(entry.weight) || 0)} г`}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 mobile-lg:gap-2 text-xs text-gray-500 dark:text-gray-400 flex-wrap">
                        <span className="shrink-0">{entry.protein.toFixed(2).replace('.', ',')}</span>
                        <span className="shrink-0">{entry.fat.toFixed(2).replace('.', ',')}</span>
                        <span className="shrink-0">{entry.carbs.toFixed(0)}</span>
                      </div>
                      {/* Отображение заметки под продуктом */}
                      {entry.note && (
                        <p className="text-xs text-gray-600 dark:text-gray-400 mt-1 italic line-clamp-2">
                          {entry.note}
                        </p>
                      )}
                    </div>

                    <button
                      disabled={!summaryReady||!!entry.planFactEventId}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleEntryEaten(entry.id);
                      }}
                      className={`flex-shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                        isEaten
                          ? 'border-green-500 bg-green-500'
                          : 'border-gray-300 dark:border-gray-600'
                      }`}
                      aria-label={isEaten ? 'Отметить как не съедено' : 'Отметить как съедено'}
                    >
                      {isEaten && <Check className="w-3 h-3 text-white" />}
                    </button>

                    <div className="flex-shrink-0 text-sm font-medium text-gray-900 dark:text-white w-10 mobile-lg:w-12 text-right">
                      {Math.round(entry.calories)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  const statusMessage =
    runtimeStatus === 'empty' && nativeRows.length === 0
      ? 'Пока нет данных для выбранной даты. Добавьте продукты.'
      : errorMessage || undefined;
  const favoriteUnconfirmed = Boolean(user?.id &&
    (location.state as { favoriteUnconfirmedFor?: string } | null)?.favoriteUnconfirmedFor === user.id);
  const catalogOfferSubmitted = Boolean(user?.id &&
    (location.state as { catalogOfferSubmittedFor?: string } | null)?.catalogOfferSubmittedFor === user.id);
  const personalProductSaved = Boolean(user?.id &&
    (location.state as { personalProductSavedFor?: string } | null)?.personalProductSavedFor === user.id);
  const containerStatus = runtimeStatus === 'loading' ? 'loading' : 'active';

  return (
    <>
    <ScreenContainer backgroundColor="#FFFFFF">
        {personalProductSaved && <p role="status" className="mb-3 text-sm">Продукт сохранён в «Мои продукты», в дневник не добавлен.</p>}
        {catalogOfferSubmitted && <p role="status" className="mb-3 text-sm">Продукт отправлен на проверку.</p>}
        {favoriteUnconfirmed && (
          <p role="status" className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            {personalProductSaved ? 'Продукт сохранён в «Мои продукты».' : 'Продукт записан в дневник.'} Добавление в избранное не подтверждено: его можно повторить через поиск.
          </p>
        )}
        <header style={{ marginBottom: spacing.lg }}>
          <div className="flex items-center justify-between" style={{ marginBottom: spacing.sm }}>
            <div style={{ width: 32 }} />
            <h1 style={{ ...typography.title, textTransform: 'uppercase', textAlign: 'center' }}>
              Дневник питания
            </h1>
            <Button variant="ghost" size="sm" onClick={() => navigate('/')} aria-label="Закрыть">
              <X className="w-5 h-5" style={{ color: colors.text.secondary }} />
            </Button>
          </div>
          
          {/* Month */}
          <div className="flex items-start justify-between gap-2">
            <div className="relative flex min-w-0 flex-1 flex-col" style={{ gap: spacing.xs }}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsCalendarOpen(!isCalendarOpen)}
                style={{ justifyContent: 'flex-start', paddingLeft: 0 }}
              >
                <Calendar className="w-4 h-4" style={{ color: colors.text.secondary, marginRight: 6 }} />
                <span style={typography.body}>{formatSelectedDate()}</span>
              </Button>
              
              {/* Календарь поверх контента */}
              <div
                ref={calendarRef}
                className={`absolute top-full left-0 right-0 mt-2 z-50 transition-all duration-300 ease-in-out ${
                  isCalendarOpen 
                    ? 'opacity-100 translate-y-0 pointer-events-auto' 
                    : 'opacity-0 -translate-y-2 pointer-events-none'
                }`}
              >
                {isCalendarOpen && (
                  <InlineCalendar
                    selectedDate={selectedDate}
                    maxDate={freeDiaryForwardEnabled ? "9999-12-31" : undefined}
                    onDateSelect={(date) => {
                      setSelectedDate(date);
                      setIsCalendarOpen(false);
                    }}
                    onClose={() => setIsCalendarOpen(false)}
                  />
                )}
              </div>
            </div>
          </div>
        </header>

        <StateContainer
          status={containerStatus}
          message={statusMessage}
          onRetry={() => {
            if (runtimeStatus === 'offline') {
              uiRuntimeAdapter.revalidate().finally(reloadMeals);
            } else {
              uiRuntimeAdapter.recover().finally(reloadMeals);
            }
          }}
        >
          {runtimeStatus === 'offline' && !errorMessage && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Работаем офлайн. Данные могут быть неактуальны.
              <button
                onClick={() => {
                  uiRuntimeAdapter.revalidate().finally(reloadMeals);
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
          {syncStatus === 'local_only' && (
            <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Изменения сохранены локально. Синхронизация будет выполнена при подключении к интернету.
            </div>
          )}
          {syncStatus === 'failed' && !errorMessage && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
              Не удалось синхронизировать изменения. Они могут быть сохранены только на этом устройстве.
            </div>
          )}
          {errorMessage && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
              <div className="flex flex-col gap-2 mobile-lg:flex-row mobile-lg:items-center mobile-lg:justify-between">
                <span>{errorMessage}</span>
                <button
                  onClick={() => {
                    uiRuntimeAdapter.recover().finally(reloadMeals);
                  }}
                  className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 dark:border-red-700 dark:text-red-200 dark:hover:bg-red-900/50"
                >
                  Повторить
                </button>
              </div>
            </div>
          )}
          {successMessage && !errorMessage && (
            <div className="mb-4 rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
              {successMessage}
            </div>
          )}
          {runtimeStatus === 'empty' && !isLoading && summaryReady && nativeRows.length === 0 && forwardRows.length===0 && (
            <div className="mb-4 rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-700">
              День пока пустой. Добавьте продукты, чтобы начать.
            </div>
          )}
          {/* Loading indicator */}
          {isLoading && (
            <div className="flex items-center justify-center py-8">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-500"></div>
              <span className="ml-3 text-sm text-gray-600 dark:text-gray-400">Загрузка дневника...</span>
            </div>
          )}
          
          {/* Date Selection Bar */}
          {!isLoading && (
          <div className="grid grid-cols-7 gap-1 mb-6 w-full">
            {dates.map((date) => (
              <button
                key={date.date}
                onClick={() => setSelectedDate(date.date)}
                className={`flex flex-col items-center justify-center h-[54px] w-full rounded-full transition-colors ${
                  selectedDate === date.date
                    ? 'bg-green-500 text-white'
                    : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300'
                }`}
              >
                <span className="text-[13px] font-semibold leading-tight">{date.day}</span>
                <span className={`text-[11px] leading-tight ${selectedDate === date.date ? 'text-white' : 'text-gray-500 dark:text-gray-400'}`}>
                  {date.weekday}
                </span>
              </button>
            ))}
          </div>
          )}

          {(nativeManualDiaryReadEnabled || freeDiaryForwardEnabled) && !isLoading && !summaryReady && (
            <p className="mb-4 text-sm" role="status">
              Полные итоги временно недоступны.
              {partialMealData && ' Показываем доступные записи.'}
              <button type="button" disabled={isRetrying} className="ml-2 underline" onClick={() => void retryDiary()}>Повторить</button>
            </p>
          )}
          {!isLoading && (dailyMeals?.entryNotesUnavailable || dailyMeals?.dayMetadataUnavailable || goalUnavailable) && (
            <p className="mb-4 text-sm" role="status">
              {dailyMeals?.entryNotesUnavailable && 'Не удалось обновить заметки к продуктам. '}
              {goalUnavailable && 'Не удалось обновить дневную норму. '}
              {dailyMeals?.dayMetadataUnavailable && 'Не удалось синхронизировать воду и заметки к приёмам пищи. '}
              <button type="button" disabled={isRetrying} className="ml-1 underline" onClick={() => void retryDiary()}>Повторить</button>
            </p>
          )}
          {!isLoading && summaryReady && <>
            {(!freeDiaryForwardEnabled || !isFutureDay || hasActualRows) &&
              <DiaryNutrientSummary title="Употреблено" label="Итого за день" totals={dayTotals} />}
            {((freeDiaryForwardEnabled && isFutureDay) || forwardRows.length > 0) &&
              <DiaryNutrientSummary title="Запланировано" label="Итого по плану" totals={planTotals} />}
          </>}

          {/* Meal Entry Sections */}
          {!isLoading && (summaryReady || partialMealData) && (
          <div className="space-y-3 mb-6">
            {meals.map((meal) => {
              const mealType = meal.id as 'breakfast' | 'lunch' | 'dinner' | 'snack';
              const visibleBase = summaryReady && dailyMeals?.date === selectedDate ? dailyMeals : confirmedBaseMeals;
              const mealEntries = visibleBase?.[mealType] || [];
              const nativeEntries = nativeRows.filter((row) => row.mealType === mealType);
              const forwardEntries=forwardRows.filter(row=>row.meal===mealType);
              const mealTotals = summaryReady ? mixedTotals?.meals[mealType] ?? mealService.calculateMealTotals(mealEntries) : null;
              if (!summaryReady && !mealEntries.length && !nativeEntries.length && !forwardEntries.length) return null;
              const isExpanded = !summaryReady || expandedMeals[mealType];

              return (
                <MealBlock
                  key={meal.id}
                  meal={meal}
                  mealType={mealType}
                  mealEntries={mealEntries}
                  nativeEntries={nativeEntries}
                  forwardEntries={forwardEntries}
                  mealTotals={mealTotals}
                  isExpanded={isExpanded}
                  toggleMealExpanded={toggleMealExpanded}
                  onCopyMeal={(type) => {
                    if (user?.id && wholeMealScope.current === diaryScope) setCopyingMeal({
                      date: selectedDate, type, entries: mealEntries, nativeEntries, forwardEntries, owner: user.id,
                    });
                  }}
                  onDeleteMeal={handleDeleteMealClick}
                  onNoteClick={handleNoteClick}
                  onDeleteNote={handleDeleteNote}
                  onSaveAsRecipe={handleSaveAsRecipeClick}
                  mealNote={summaryReady ? visibleBase?.notes?.[mealType] : null}
                />
              );
            })}
          </div>
          )}

          {/* Remaining Nutrients Summary */}
          {!isLoading && summaryReady && goalReady && (
            <div className="mb-6 rounded-lg bg-white dark:bg-gray-900 w-full" aria-label="Осталось по дневной норме">
              <div className="flex flex-col min-[381px]:flex-row min-[381px]:items-center min-[381px]:justify-between">
                <div className="mb-2 min-[381px]:mb-0">
                  <h2 className="text-sm font-medium uppercase text-gray-900 dark:text-white">ОСТАЛОСЬ</h2>
                  {!scopedGoal?.targets && <p className="text-xs text-gray-600 dark:text-gray-400">
                    {localGoal ? 'Цель на этом устройстве' : 'Общий ориентир, личная цель не задана'}
                  </p>}
                </div>
                <div className="flex justify-between gap-1">
                  {diaryNutrients.map(({ key, label, unit, digits }) => {
                    const { remaining, over } = balance[key];
                    return <div className="flex-1 px-1 text-center min-[381px]:flex-none" key={key}>
                      <p className="mb-1 text-xs text-gray-600 dark:text-gray-400">{label}</p>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white">
                        {formatDiaryNutrient(remaining, digits)}{unit}
                      </p>
                      {over > 0 && <p className="mt-0.5 text-xs text-red-600 dark:text-red-400">
                        <span className="sr-only">Сверх нормы: </span>+{formatDiaryNutrient(over, digits)}{unit}
                      </p>}
                    </div>;
                  })}
                </div>
              </div>
            </div>
          )}

          {!isLoading && goalReady && <LowGoalCaloriesWarning calories={(scopedGoal?.targets ?? localGoal)?.calories} />}

          {/* Water Intake Tracker */}
          {!isLoading && (
          <div className="mb-6">
            <div className="flex flex-col min-[381px]:flex-row min-[381px]:items-center min-[381px]:gap-4 mb-3">
              <div className="mb-3 min-[381px]:mb-0">
                <h2 className="text-sm font-medium text-gray-900 dark:text-white uppercase mb-1">
                  ВОДА
                </h2>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {waterGlasses} ст. · {(waterGlasses * 0.3).toFixed(1)} л
                </p>
                <p className="text-xs text-gray-500">{diaryDayMetadataSyncEnabled ? 'Синхронизируется с аккаунтом' : 'Только на этом устройстве'}</p>
                {waterGlasses > 0 && <button type="button" className="min-h-9 text-xs underline text-gray-700 dark:text-gray-300"
                  onClick={() => void handleWaterChange(0)} aria-label="Сбросить воду до нуля">Сбросить</button>}
              </div>
              <div role="group" aria-label="Количество стаканов воды" className="flex max-[400px]:justify-between min-[401px]:justify-end min-[401px]:gap-1 w-full max-[400px]:w-full min-[401px]:w-full">
                {Array.from({ length: 10 }).map((_, index) => (
                  <button
                    key={index}
                    type="button"
                    aria-label={`Стаканов: ${index + 1}`}
                    aria-pressed={waterGlasses === index + 1}
                    disabled={dailyMeals?.date !== selectedDate}
                    onClick={() => void handleWaterChange(index + 1)}
                    className={`w-6 h-8 border-2 rounded-b-full transition-colors flex-shrink-0 ${
                      index < waterGlasses
                        ? 'border-blue-500 bg-blue-500'
                        : 'border-gray-300 dark:border-gray-600'
                    }`}
                  ></button>
                ))}
              </div>
            </div>
          </div>
          )}
          
        </StateContainer>
      </ScreenContainer>

      <BottomDockActions>
        <FoodDiaryBottomActions
          onBarcode={() => {setScannedBarcode(undefined);setIsBarcodeModalOpen(true);}}
          onAdd={() => setShowAddProductModal(true)}
          onProgress={() => navigate('/progress/nutrition')}
        />
      </BottomDockActions>

      {/* Modals */}
      {isSearchModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-4"
          onClick={() => setIsSearchModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-gray-800 rounded-xl shadow-xl max-w-md w-full max-h-[80vh] overflow-y-auto p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <ProductSearch
              onSelect={(food) => {
                handleFoodSelect(food);
              }}
              userId={user.id}
            />
          </div>
        </div>
      )}

      {isBarcodeModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50 p-4"
          onClick={() => setIsBarcodeModalOpen(false)}
        >
          <div
            className="bg-white dark:bg-gray-800 rounded-xl shadow-xl max-w-md w-full max-h-[80vh] overflow-y-auto p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <BarcodeScanner
              key={`${user.id}:${selectedDate}`}
              scannedBarcode={scannedBarcode}
              nativeContext={{day:selectedDate, initialMeal:selectedMealType ?? 'lunch', onSaved: mealType => {
                if (activeNativeScope.current !== diaryScope) return;
                setIsBarcodeModalOpen(false);
                setExpandedMeals(previous => ({...previous,[mealType]:true}));
                void reloadMeals({silent:true});
              }}}
              onUnknownBarcode={(barcode,resumeMeal) => { if(activeNativeScope.current !== diaryScope) return; setIsBarcodeModalOpen(false); navigate("/nutrition/create-custom-product",{state:{selectedDate,mealType:resumeMeal ?? selectedMealType ?? "lunch",barcode,barcodeOwner:user.id}}); }}
              onSelect={handleBarcodeFoodSelect}
              userId={user.id}
              onClose={() => setIsBarcodeModalOpen(false)}
              onOpenCamera={() => {
                setIsBarcodeModalOpen(false);
                setIsCameraModalOpen(true);
              }}
            />
          </div>
        </div>
      )}

      {isCameraModalOpen && (
        <CameraBarcodeScanner
          key={`camera:${user.id}:${selectedDate}`}
          onScan={handleCameraScan}
          onClose={() => {setIsCameraModalOpen(false);setIsBarcodeModalOpen(true);}}
        />
      )}

      <ScanConfirmBottomSheet
        key={`confirm:${user.id}:${selectedDate}`}
        food={scannedFood}
        isOpen={isConfirmScannedFoodModalOpen}
        onConfirm={handleConfirmScannedFood}
        onReject={handleRejectScannedFood}
      />

      <AddFoodToMealModal
        food={selectedFood}
        isOpen={isAddFoodModalOpen}
        onClose={() => {
          if (activeNativeScope.current !== diaryScope) return;
          setIsAddFoodModalOpen(false);
          setSelectedFood(null);
        }}
        onAdd={handleAddFood}
      />

      <CreateCustomFoodModal
        isOpen={isCreateCustomFoodModalOpen}
        onClose={() => setIsCreateCustomFoodModalOpen(false)}
        onCreated={handleCreateCustomFood}
        userId={user.id}
      />

      {showAddProductModal && (
        <AddProductModal
          onClose={() => setShowAddProductModal(false)}
          onFindProduct={() => {
            setShowAddProductModal(false);
            navigate('/nutrition/search', { state: { selectedDate } });
          }}
          onMyProducts={loadMyProducts}
          myProducts={myProducts}
          myProductsStatus={myProductsStatus}
          myProductsError={myProductsError}
          nativeLabels={nativeManualLabelReuseEnabled && nativeWriteEnabled && !isFutureDay ? {
            owner: user.id, day: selectedDate, pilot, onSaved: (mealType) => {
              if (activeNativeScope.current !== diaryScope) return;
              setShowAddProductModal(false);
              setExpandedMeals(previous => ({ ...previous, [mealType]: true }));
              void reloadMeals({ silent: true });
            },
          } : undefined}
          onSelectMyProduct={handleMyProductSelect}
          onProductInput={() => {
            setShowAddProductModal(false);
            navigate('/nutrition/create-custom-product', { state: { selectedDate } });
          }}
          onRecipeAnalyzer={() => {
            setShowAddProductModal(false);
            navigate('/nutrition/recipe-analyzer');
          }}
        />
      )}

      {showRecipePicker && (
        <RecipeAnalyzePicker
          onClose={() => setShowRecipePicker(false)}
          onSelectFile={async (file) => {
            setShowRecipePicker(false);
            try {
              const result = await localAIFoodAnalyzer.analyzeImageLocal(file);
              setAnalyzedIngredients(result.ingredients || []);
              setIsRecipeResultOpen(true); // покажем лист даже с пустым списком, чтобы видеть сообщение
            } catch (error) {
              console.error(error);
              alert('Не удалось определить ингредиенты. Попробуйте другое фото.');
            }
          }}
        />
      )}

      {isRecipeResultOpen && (
        <RecipeAnalyzeResultSheet
          isOpen={isRecipeResultOpen}
          ingredients={analyzedIngredients}
          onChange={(ings) => setAnalyzedIngredients(ings)}
          onReject={() => {
            setIsRecipeResultOpen(false);
            setAnalyzedIngredients([]);
          }}
          onConfirm={(ings) => {
            if (!user?.id || !selectedMealType || !dailyMeals) {
              setIsRecipeResultOpen(false);
              return;
            }
            
            const mealTypeToExpand = selectedMealType;
            
            // Создаем все записи
            const entries: MealEntry[] = ings.map((ing) => {
              const food = localAIFoodAnalyzer.toFood(ing);
              const grams = ing.grams ?? 100;
              const k = grams / 100;
              return {
                id: `meal_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
                foodId: food.id,
                food,
                weight: grams,
                calories: food.calories * k,
                protein: food.protein * k,
                fat: food.fat * k,
                carbs: food.carbs * k,
                baseUnit: 'г',
                displayUnit: 'г',
                displayAmount: grams,
                idempotencyKey: buildIdempotencyKey(selectedMealType, food.id),
              };
            });

            // Оптимистичное обновление - сразу обновляем UI
            setDailyMeals((prev) => {
              if (!prev) return prev;
              const updated = { ...prev };
              const list = [...updated[selectedMealType]];
              entries.forEach((entry) => {
                const existingIndex = list.findIndex(
                  (item) => item.idempotencyKey && item.idempotencyKey === entry.idempotencyKey
                );
                if (existingIndex >= 0) {
                  list[existingIndex] = entry;
                } else {
                  list.push(entry);
                }
              });
              updated[selectedMealType] = list;
              return updated;
            });
            
            // СРАЗУ разворачиваем блок приёма пищи синхронно
            setExpandedMeals((prev) => ({
              ...prev,
              [mealTypeToExpand]: true,
            }));

            const aggregated = entries.reduce(
              (acc, item) => ({
                calories: acc.calories + item.calories,
                protein: acc.protein + item.protein,
              }),
              { calories: 0, protein: 0 }
            );
            emitMealLogged({
              date: selectedDate,
              meal_type: selectedMealType,
              calories: aggregated.calories,
              protein: aggregated.protein,
              food_count: entries.length,
            });
            
            setIsRecipeResultOpen(false);
            setAnalyzedIngredients([]);

            // Сохраняем в фоне
            Promise.all(
              entries.map((entry) => mealService.addMealEntry(user.id, selectedDate, selectedMealType, entry))
            ).catch((error) => {
              reportError('Не удалось сохранить рецепт. Проверьте соединение и попробуйте снова.', error);
              // В случае ошибки откатываем изменение
              mealService.getFoodDiaryByDate(user.id, selectedDate).then((meals) => {
                setDailyMeals(meals);
              });
            });
          }}
        />
      )}

      {freeDiaryForwardQuantityEnabled && isFutureDay && editingForward?.scope === diaryScope &&
        <ForwardDiaryQuantityEditor key={editingForward.row.id} row={editingForward.row}
          onSave={submitForwardEdit} onClose={closeForwardEditor} />}
      {nativeWriteEnabled && nativeEditing && nativeEditing.snapshot.ownerId === user.id && nativeEditing.date === selectedDate && (
        <NativeManualDiaryEditor key={nativeEditing.id} row={nativeEditing}
          onChange={(amount) => submitNative(nativeEditing, amount)}
          onDelete={() => submitNative(nativeEditing, null)} onClose={closeNative} />
      )}
      <EditMealEntryModal
        entry={editingEntry}
        mealType={selectedMealType}
        date={selectedDate}
        isOpen={isEditEntryModalOpen}
        source="meal"
        onClose={() => {
          if (activeNativeScope.current !== diaryScope) return;
          setIsEditEntryModalOpen(false);
          setEditingEntry(null);
          setSelectedMealType(null);
        }}
        onSave={handleUpdateEntry}
        onDelete={handleDeleteEntry}
      />

      {allowWholeMealActions && copyingMeal && copyingMeal.owner === user.id && copyingMeal.date === selectedDate && (
        <CopyMealModal
          onClose={() => setCopyingMeal(null)}
          sourceDate={copyingMeal.date}
          sourceMealType={copyingMeal.type}
          entries={copyingMeal.entries}
          nativeEntries={copyingMeal.nativeEntries}
          allowMixed={mixedCopyEnabled}
          forwardEntries={copyingMeal.forwardEntries}
          onForwardCopy={freeDiaryForwardEnabled ? async (targets,meal,keys)=>{
            if (wholeMealScope.current !== diaryScope) throw new Error('diary_scope_changed');
            const owner=user.id;
            await copyForward(owner,copyingMeal.date,copyingMeal.type,targets,meal,keys);
            if (activeNativeScope.current.owner!==owner || activeNativeScope.current.day!==copyingMeal.date) return;
            setSuccessMessage(targets.length===1 ? 'Приём пищи скопирован' : `Приём пищи скопирован на ${targets.length} выбранных дат`);
            navigate('/nutrition',{replace:true,state:{selectedDate:targets[0],mealType:meal}});
          } : undefined}
          onCopy={async (targetDate, targetMealType, selectedEntryIds) => {
            if (wholeMealScope.current !== diaryScope) throw new Error('diary_scope_changed');
            const owner = user.id;
            const hasMixedRows = copyingMeal.nativeEntries.length > 0 && copyingMeal.entries.length > 0;
            const hasCapturedRecipe = recipeAnalyzerCaptureEnabled && !copyingMeal.nativeEntries.length &&
              copyingMeal.entries.some(entry => selectedEntryIds.includes(entry.id) && isCapturedRecipeCopyEntry(entry));
            if (hasMixedRows || hasCapturedRecipe) {
              if (hasMixedRows && !mixedCopyEnabled) throw new NativeManualCopyError('mixed_source');
              const transport = hasMixedRows ? nativeManualFoodStagingTransport(owner, pilot) : capturedRecipeCopyTransport(owner);
              await copyMixedFoodDiaryV1(transport, owner, {
                sourceDate: copyingMeal.date, sourceMeal: copyingMeal.type, targetDate, targetMeal: targetMealType,
                gramEntries: copyingMeal.entries, nativeEntries: copyingMeal.nativeEntries,
                selectedKeys: hasMixedRows ? selectedEntryIds : selectedEntryIds.map(mixedGramKey),
              });
              // The RPC has committed both ledgers. Replace a possibly stale
              // destination cache with a complete server snapshot before showing it.
              await mealService.getFoodDiaryByDate(owner, targetDate, { strict: true });
            } else if (copyingMeal.nativeEntries.length) {
              if (!nativeCopyEnabled) throw new NativeManualCopyError('invalid');
              const ids = new Set(selectedEntryIds);
              const rows = copyingMeal.nativeEntries.filter((row) => ids.has(row.id));
              if (rows.length !== ids.size) throw new NativeManualCopyError('source_changed');
              await copyNativeManualFoodDiaryV1(nativeManualFoodStagingTransport(owner, pilot), owner, {
                sourceDate: copyingMeal.date, sourceMealType: copyingMeal.type, targetDate, targetMealType, rows,
              });
            } else {
              if (nativeManualDiaryReadEnabled) {
                // A native row may have been added on another device after the
                // source modal opened. Never copy a cached gram-only subset.
                const freshNativeRows = await readNativeManualDiaryDay(owner, copyingMeal.date);
                if (freshNativeRows.some((row) => row.mealType === copyingMeal.type)) throw new NativeManualCopyError('mixed_source');
              }
              await mealService.copyMeal(
                owner, copyingMeal.date, copyingMeal.type, targetDate, targetMealType, selectedEntryIds,
              );
            }
            if (activeNativeScope.current.owner !== owner || activeNativeScope.current.day !== copyingMeal.date) return;
            setSuccessMessage('Приём пищи скопирован');
            setExpandedMeals((previous) => ({ ...previous, [targetMealType]: true }));
            if (targetDate === selectedDate) {
              await reloadMeals({ silent: true });
            } else {
              navigate('/nutrition', { replace: true, state: { selectedDate: targetDate, mealType: targetMealType } });
            }
          }}
        />
      )}

      {/* Модальное окно подтверждения удаления приёма пищи */}
      {allowWholeMealActions && mealToClear?.scope === diaryScope && (
        <DeleteMealConfirmModal
          isOpen
          onClose={() => {
            if (activeNativeScope.current === diaryScope) setMealToClear(null);
          }}
          onConfirm={handleClearMeal}
        />
      )}

      {/* Модальное окно заметки приёма пищи */}
      {noteMealType && (
        <MealNoteModal
          isOpen={isNoteModalOpen}
          onClose={() => {
            setIsNoteModalOpen(false);
            setNoteMealType(null);
          }}
          onSave={handleSaveNote}
          initialNote={dailyMeals?.notes?.[noteMealType] || null}
        />
      )}

      {/* Модальное окно сохранения рецепта из приёма пищи */}
      {allowWholeMealActions && savingMealType && (
        <SaveMealAsRecipeModal
          isOpen={isSaveRecipeModalOpen}
          onClose={() => {
            setIsSaveRecipeModalOpen(false);
            setSavingMealType(null);
          }}
          onSave={handleSaveRecipe}
          errorMessage={personalRecipeErrorMessage}
        />
      )}

    </>
  );
};

export default FoodDiary;
