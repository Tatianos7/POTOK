import { canAccessPrivateDeviceCache } from '../services/privateDeviceCache';
import { mergeDiaryRecentFoods, parseRecentFoodCache, type RecentFood } from '../utils/recentDiaryFoods';
import { useMemo, useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Trash2, Check, Plus, Star } from 'lucide-react';
import ProductSearch from '../components/ProductSearch';
import BarcodeScanner from '../components/BarcodeScanner';
import CameraBarcodeScanner from '../components/CameraBarcodeScanner';
import AddFoodToMealModal from '../components/AddFoodToMealModal';
import { BottomDockActions } from '../components/AppBottomDock';
import { FoodSearchBottomActions } from '../components/NutritionBottomActions';
import FoodMultiAddCartSheet from '../components/FoodMultiAddCartSheet';
import { Food, MealEntry, UserCustomFood } from '../types';
import { useAuth } from '../context/AuthContext';
import { DiaryCreateServiceError } from '../services/diaryCreateService';
import { favoritesService, type FavoriteEntry } from '../services/favoritesService';
import { canonicalFoodResolver } from '../services/canonicalFoodResolver';
import { makeDiaryFavoriteCandidates, resolveFavoriteFoodForAdd, safeFavoriteWeight } from '../utils/favoritesFoodSelection';
import { normalizeFoodText } from '../utils/foodNormalizer';
import { mealService } from '../services/mealService';
import { foodService, isSuspiciousAllZeroCatalogFood } from '../services/foodService';
import { getFoodDisplayName } from '../utils/foodDisplayName';
import { getLocalDayKey } from '../utils/dayKey';
import { saveDiaryEntriesForReturnToDiary, saveDiaryEntryForReturnToDiary } from '../utils/diaryAddNavigation';
import {
  addFoodDiaryMultiAddDraft,
  buildMealEntryFromMultiAddDraft,
  FoodDiaryMultiAddDraft,
  getFoodDiaryMultiAddKey,
  getFoodDiaryMultiAddTotals,
  isFoodDiaryMultiAddBasketValid,
  removeFoodDiaryMultiAddDraft,
  updateFoodDiaryMultiAddDraft,
} from '../utils/foodDiaryMultiAdd';

interface LocationState {
  mealType?: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  selectedDate?: string;
  preselectName?: string;
}

const FoodSearch = ({ initialTab = 'search' }: { initialTab?: 'search' | 'favorites' }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const state = location.state as LocationState | undefined;

  const [query, setQuery] = useState(initialTab === 'favorites' ? state?.preselectName ?? '' : '');
  const [recentState, setRecentState] = useState<{ owner: string; rows: RecentFood[] } | null>(null);
  const recent = recentState && user?.id && recentState.owner === user.id && canAccessPrivateDeviceCache(user.id)
    ? recentState.rows : [];
  const [recentLoadingOwner, setRecentLoadingOwner] = useState<string | null>(null);
  const [isBarcodeModalOpen, setIsBarcodeModalOpen] = useState(false);
  const [isBarcodeCameraOpen, setIsBarcodeCameraOpen] = useState(false);
  const [scannedBarcode, setScannedBarcode] = useState<string>();
  const acceptCameraBarcode = useCallback((barcode: string) => {
    setScannedBarcode(barcode);
    setIsBarcodeCameraOpen(false);
    setIsBarcodeModalOpen(true);
  }, []);
  const [selectedFood, setSelectedFood] = useState<Food | null>(null);
  const [isAddFoodModalOpen, setIsAddFoodModalOpen] = useState(false);
  const [defaultWeight, setDefaultWeight] = useState<number | undefined>(undefined);
  const [selectedMealType] = useState<LocationState['mealType']>(state?.mealType || 'breakfast');
  const [activeTab, setActiveTab] = useState<'search' | 'favorites'>(initialTab);
  const [favoriteState, setFavoriteState] = useState<{ owner: string; entries: FavoriteEntry[] } | null>(null);
  const [favoriteLoadErrorOwner, setFavoriteLoadErrorOwner] = useState<string | null>(null);
  const favoriteLoadError = Boolean(user?.id && favoriteLoadErrorOwner === user.id);
  const [favoriteMutation, setFavoriteMutation] = useState<{ owner: string; busy: boolean; message?: string; error?: boolean } | null>(null);
  const favoriteInFlight = useRef(new Set<string>());
  const favoriteReadVersion = useRef(0);
  const [favoriteReload, setFavoriteReload] = useState(0);
  const [selectionError, setSelectionError] = useState<string | null>(null);
  const [pendingRows, setPendingRows] = useState<Set<string>>(new Set());
  const pendingRef = useRef(new Set<string>());
  const [resolvedKeys, setResolvedKeys] = useState<Record<string, string>>({});
  const currentUserId = useRef(user?.id);
  currentUserId.current = user?.id;
  const [multiAddDrafts, setMultiAddDrafts] = useState<FoodDiaryMultiAddDraft[]>([]);
  const [highlightedDraftKey, setHighlightedDraftKey] = useState<string | null>(null);
  const [multiAddError, setMultiAddError] = useState<string | null>(null);
  const [isBatchSaving, setIsBatchSaving] = useState(false);
  const batchSaveInFlight = useRef(false);
  const [isCartSheetOpen, setIsCartSheetOpen] = useState(false);
  const highlightTimeoutRef = useRef<number | null>(null);
  const searchOverlayRef = useRef<HTMLDivElement>(null);
  const selectedDate = useMemo(
    () => state?.selectedDate || getLocalDayKey(),
    [state?.selectedDate]
  );

  const currentBarcodeScope = useRef({owner:user?.id,day:selectedDate});
  currentBarcodeScope.current={owner:user?.id,day:selectedDate};
  const multiAddTotals = useMemo(
    () => getFoodDiaryMultiAddTotals(multiAddDrafts),
    [multiAddDrafts]
  );
  const canSaveMultiAdd =
    !isBatchSaving && pendingRows.size === 0 && isFoodDiaryMultiAddBasketValid(multiAddDrafts);
  const selectedDraftKeys = useMemo(
    () => new Set(multiAddDrafts.map((draft) => draft.key)),
    [multiAddDrafts]
  );

  useEffect(() => {
    return () => {
      if (highlightTimeoutRef.current !== null) {
        window.clearTimeout(highlightTimeoutRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setIsBarcodeModalOpen(false);
    setIsBarcodeCameraOpen(false);
    setScannedBarcode(undefined);
    pendingRef.current = new Set();
    setPendingRows(new Set());
    setResolvedKeys({});
    setMultiAddDrafts([]);
    setIsCartSheetOpen(false);
    setSelectedFood(null);
    setIsAddFoodModalOpen(false);
    setDefaultWeight(undefined);
    setSelectionError(null);
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    const owner = user.id;
    const version = favoriteReadVersion.current;
    setFavoriteLoadErrorOwner(null);
    favoritesService.getFavorites(owner).then((entries) => {
      if (!cancelled && version === favoriteReadVersion.current) setFavoriteState({ owner, entries });
    }).catch(() => { if (!cancelled && version === favoriteReadVersion.current) setFavoriteLoadErrorOwner(owner); });
    return () => { cancelled = true; };
  }, [user?.id, favoriteReload]);

  useEffect(() => {
    if (activeTab !== 'search' || !query.trim()) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (!searchOverlayRef.current?.contains(event.target as Node)) {
        setQuery('');
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [activeTab, query]);

  /**
   * Единый обработчик для открытия модального окна добавления продукта
   * Используется для:
   * - результатов поиска
   * - часто используемых продуктов
   * - продуктов из сканера штрих-кода
   * 
   * ВАЖНО: НЕ проверяет избранное, НЕ перенаправляет на другие страницы
   */
  const openAddProductSheet = (food: Food | UserCustomFood) => {
    setSelectedFood(food as Food);
    setIsAddFoodModalOpen(true);
  };

  const highlightDraft = (key: string) => {
    setHighlightedDraftKey(key);
    if (highlightTimeoutRef.current !== null) {
      window.clearTimeout(highlightTimeoutRef.current);
    }
    highlightTimeoutRef.current = window.setTimeout(() => {
      setHighlightedDraftKey(null);
      highlightTimeoutRef.current = null;
    }, 1200);
  };

  const addFoodToMultiAddBasket = (food: Food, weight = 100) => {
    setMultiAddError(null);
    setMultiAddDrafts((current) => {
      const result = addFoodDiaryMultiAddDraft(current, food, weight);
      if (result.duplicateKey) {
        highlightDraft(result.duplicateKey);
      } else {
        highlightDraft(result.drafts[result.drafts.length - 1].key);
      }
      return result.drafts;
    });
  };

  /**
   * Обработчик выбора продукта из результатов поиска
   * Использует единый обработчик для всех продуктов
   */
  const handleSelect = async (food: Food | UserCustomFood) => {
    const hydrated = await foodService.hydrateFoodForDiarySelection(food as Food, user?.id);
    if (isSuspiciousAllZeroCatalogFood(hydrated)) {
      alert('Этот продукт временно скрыт: в каталоге повреждены КБЖУ. Выберите другой продукт.');
      return;
    }
    openAddProductSheet(hydrated);
    setQuery('');
    // Не добавляем в recent здесь, т.к. граммы еще не известны
    // Добавим в handleAdd после добавления продукта с граммами
  };

  // Обработчик изменения поля поиска
  // ВАЖНО: НЕ меняем активную вкладку автоматически
  // Поиск в "Избранном" работает независимо от поиска в "Часто вводимых продуктах"
  const handleQueryChange = (value: string) => {
    setQuery(value);
    // НЕ переключаем вкладку автоматически - пользователь должен оставаться там, где он был
  };

  const candidateKey = (row: RecentFood) => row.foodId || normalizeFoodText(row.foodName);

  const handleSavedFoodSelection = async (row: RecentFood, action: 'basket' | 'details') => {
    const owner = user?.id;
    const key = candidateKey(row);
    const pending = pendingRef.current;
    if (!owner || !key || pending.has(key) || batchSaveInFlight.current) return;
    pending.add(key);
    setPendingRows(new Set(pending));
    setSelectionError(null);
    try {
      const result = await resolveFavoriteFoodForAdd(row, owner, {
        getFoodByIdFresh: (id, uid) => foodService.getFoodByIdFresh(id, uid),
        resolveExact: (name, uid) => canonicalFoodResolver.resolve(name, uid),
        isSuspiciousFood: isSuspiciousAllZeroCatalogFood,
      });
      if (currentUserId.current !== owner || pendingRef.current !== pending || batchSaveInFlight.current) return;
      if (result.kind === 'not_found') {
        setSelectionError(`Не удалось точно найти «${row.foodName}». Выберите нужный продукт через поиск.`);
        return;
      }
      if (result.kind === 'blocked_suspicious_zero') {
        setSelectionError(`«${row.foodName}» временно недоступен: проверьте другой продукт.`);
        return;
      }
      const weight = safeFavoriteWeight(row.weight);
      setResolvedKeys((keys) => ({ ...keys, [key]: getFoodDiaryMultiAddKey(result.food) }));
      if (action === 'basket') {
        addFoodToMultiAddBasket(result.food, weight);
      } else {
        openAddProductSheet(result.food);
        setDefaultWeight(weight);
      }
    } catch (error) {
      console.warn('[FoodSearch] Failed to load saved food', error);
      if (currentUserId.current === owner && pendingRef.current === pending) {
        setSelectionError('Не удалось загрузить продукт. Проверьте соединение и повторите.');
      }
    } finally {
      pending.delete(key);
      if (currentUserId.current === owner && pendingRef.current === pending) setPendingRows(new Set(pending));
    }
  };

  const handleAdd = async (entry: MealEntry) => {
    if (!user?.id || !selectedMealType) return;
    const isValidUUID = (value?: string | null): boolean =>
      Boolean(value) && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value));

    const canonicalFoodId =
      (isValidUUID(entry.canonicalFoodId) ? entry.canonicalFoodId : null) ||
      (isValidUUID(entry.food?.canonical_food_id ?? null) ? entry.food?.canonical_food_id ?? null : null) ||
      (isValidUUID(entry.foodId) ? entry.foodId : null) ||
      (isValidUUID(entry.food?.id ?? null) ? entry.food.id : null);

    const normalizedEntry: MealEntry = {
      ...entry,
      canonicalFoodId,
    };

    if (!canonicalFoodId) {
      console.warn('[FoodSearch] Cannot save diary entry without resolved canonical food id');
      return;
    }

    let diaryNavigationState: { selectedDate: string };
    try {
      diaryNavigationState = await saveDiaryEntryForReturnToDiary({
        addMealEntry: (userId, date, mealType, mealEntry) =>
          mealService.addMealEntry(userId, date, mealType, mealEntry),
        userId: user.id,
        selectedDate,
        mealType: selectedMealType,
        entry: normalizedEntry,
      });
    } catch (error) {
      console.error('[FoodSearch] Failed to save diary entry:', error);
      alert('Не удалось сохранить продукт. Проверьте соединение и попробуйте снова.');
      return;
    }

    // Сохраняем продукт в часто используемые с граммами и текущей датой использования
    // Используем getFoodDisplayName для отображения названия с маркой, если есть
    addRecent({
      foodId: canonicalFoodId,
      foodName: getFoodDisplayName(entry.food),
      weight: entry.weight,
      lastUsedAt: new Date().toISOString(),
    });
    
    setIsAddFoodModalOpen(false);
    setSelectedFood(null);

    setDefaultWeight(undefined);
    navigate('/nutrition', { state: diaryNavigationState });
  };

  const handleMultiAddDraftChange = (
    key: string,
    patch: Partial<Pick<FoodDiaryMultiAddDraft, 'quantity' | 'unit'>>
  ) => {
    setMultiAddError(null);
    setMultiAddDrafts((current) => updateFoodDiaryMultiAddDraft(current, key, patch));
  };

  const handleRemoveMultiAddDraft = (key: string) => {
    setMultiAddError(null);
    setMultiAddDrafts((current) => {
      const next = removeFoodDiaryMultiAddDraft(current, key);
      if (next.length === 0) {
        setIsCartSheetOpen(false);
      }
      return next;
    });
  };

  const handleClearMultiAdd = () => {
    setMultiAddDrafts([]);
    setMultiAddError(null);
    setIsCartSheetOpen(false);
  };

  const handleSaveMultiAdd = async () => {
    if (!user?.id || !selectedMealType || batchSaveInFlight.current || pendingRef.current.size > 0) return;

    if (!isFoodDiaryMultiAddBasketValid(multiAddDrafts)) {
      setMultiAddError('Проверьте вес каждого продукта перед сохранением.');
      return;
    }

    let entries: MealEntry[];
    try {
      entries = multiAddDrafts.map((draft) => buildMealEntryFromMultiAddDraft(draft));
    } catch (error) {
      console.error('[FoodSearch] Failed to build multi-add entries:', error);
      setMultiAddError('Проверьте выбранные продукты и вес.');
      return;
    }

    batchSaveInFlight.current = true;
    setIsBatchSaving(true);
    setMultiAddError(null);
    try {
      const diaryNavigationState = await saveDiaryEntriesForReturnToDiary({
        addMealEntries: (userId, date, mealType, basket) =>
          mealService.addMealEntries(userId, date, mealType, basket),
        userId: user.id,
        selectedDate,
        mealType: selectedMealType,
        entries,
      });

      entries.forEach((entry) => {
        addRecent({
          foodId: entry.canonicalFoodId || entry.foodId,
          foodName: getFoodDisplayName(entry.food),
          weight: entry.weight,
          lastUsedAt: new Date().toISOString(),
        });
      });

      setMultiAddDrafts([]);
      setIsCartSheetOpen(false);
      navigate('/nutrition', { state: diaryNavigationState });
    } catch (error) {
      console.error('[FoodSearch] Failed to save multi-add basket:', error);
      setMultiAddError(
        error instanceof DiaryCreateServiceError && error.code === 'idempotency_conflict_payload_mismatch'
          ? 'В дневнике уже есть этот продукт с другой порцией. Уберите его из корзины или измените порцию в дневнике.'
          : 'Не удалось подтвердить сохранение корзины. Проверьте соединение и попробуйте ещё раз.'
      );
    } finally {
      batchSaveInFlight.current = false;
      setIsBatchSaving(false);
    }
  };

  const handleBasketAddFromSearch = async (food: Food | UserCustomFood, weight = 100) => {
    const hydrated = await foodService.hydrateFoodForDiarySelection(food as Food, user?.id);
    if (isSuspiciousAllZeroCatalogFood(hydrated)) {
      alert('Этот продукт временно скрыт: в каталоге повреждены КБЖУ. Выберите другой продукт.');
      return;
    }

    addFoodToMultiAddBasket(hydrated, weight);
    setQuery('');
  };

  const isFoodInMultiAddBasket = (food: Food): boolean =>
    selectedDraftKeys.has(getFoodDiaryMultiAddKey(food));

  const handleVoice = () => {
    if (user?.hasPremium) {
      alert('Голосовой ввод: пока заглушка. Скоро добавим распознавание речи.');
    } else {
      alert('Голосовой поиск доступен в премиум. Оформите подписку, чтобы использовать.');
    }
  };

  const title = useMemo(() => {
    switch (selectedMealType) {
      case 'breakfast':
        return 'ЗАВТРАК';
      case 'lunch':
        return 'ОБЕД';
      case 'dinner':
        return 'УЖИН';
      case 'snack':
      default:
        return 'ПЕРЕКУС';
    }
  }, [selectedMealType]);

  useEffect(() => {
    const owner = user?.id;
    let cancelled = false;
    if (!owner || !canAccessPrivateDeviceCache(owner)) return;
    const key = `recent_food_searches_${owner}`;
    const seedKey = `${key}_diary_seed_v1`; // Private-device cache prefix ensures logout cleanup.
    const readCache = () => {
      try { return parseRecentFoodCache(localStorage.getItem(key)); } catch { return undefined; }
    };
    const cache = readCache();
    let seeded = false;
    try { seeded = localStorage.getItem(seedKey) === '1'; } catch { /* Optional cache. */ }
    if (cache !== undefined) setRecentState({ owner, rows: cache });
    else setRecentState(null);
    if (cache?.length === 0 || (seeded && cache !== undefined)) {
      setRecentLoadingOwner(null);
      return;
    }
    setRecentLoadingOwner(owner);
    mealService.getRecentConfirmedFoods(owner).then(rows => {
      if (cancelled || currentUserId.current !== owner || !canAccessPrivateDeviceCache(owner)) return;
      setRecentState(current => {
        if (cancelled || currentUserId.current !== owner || !canAccessPrivateDeviceCache(owner)) return current;
        // A save/removal while reading wins over the fallback. Never resurrect a cleared list.
        let alreadySeeded = false;
        try { alreadySeeded = localStorage.getItem(seedKey) === '1'; } catch { /* Optional cache. */ }
        const latest = readCache() ?? (current?.owner === owner ? current.rows : cache);
        const merged = alreadySeeded && latest !== undefined ? latest : mergeDiaryRecentFoods(latest, rows);
        try {
          if (merged.length || latest !== undefined) localStorage.setItem(key, JSON.stringify(merged));
          localStorage.setItem(seedKey, '1');
        } catch { /* Optional cache. */ }
        return { owner, rows: merged };
      });
    }).catch(() => { /* An optional read must never prevent adding food. */ })
      .finally(() => {
        if (!cancelled && currentUserId.current === owner) setRecentLoadingOwner(null);
      });
    return () => { cancelled = true; };
  }, [user?.id]);

  const addRecent = (recentFood: RecentFood) => {
    if (!user?.id || !recentFood.foodName || currentUserId.current !== user.id || !canAccessPrivateDeviceCache(user.id)) return;
    
    // Используем функциональное обновление состояния, чтобы всегда работать с актуальными данными
    const owner = user.id;
    setRecentState(current => {
      if (currentUserId.current !== owner || !canAccessPrivateDeviceCache(owner)) return current;
      const currentRecent = current?.owner === owner ? current.rows : [];
      const normalizedNewName = recentFood.foodName.toLowerCase().trim();
      
      // Удаляем все старые записи с тем же продуктом:
      // 1. По foodId (если у нового продукта есть foodId)
      // 2. По имени (нормализованному) - всегда проверяем, чтобы удалить дубликаты даже если foodId разный
      const filtered = currentRecent.filter((r) => {
        const normalizedOldName = r.foodName.toLowerCase().trim();
        
        // Если у нового продукта есть foodId - удаляем по foodId ИЛИ по имени
        if (recentFood.foodId && recentFood.foodId.trim()) {
          // Удаляем если совпадает foodId ИЛИ имя
          if (r.foodId && r.foodId.trim()) {
            // У обоих есть foodId - сравниваем по foodId
            return r.foodId !== recentFood.foodId;
          } else {
            // У старого нет foodId - сравниваем по имени
            return normalizedOldName !== normalizedNewName;
          }
        } else {
          // У нового продукта нет foodId - удаляем только по имени
          return normalizedOldName !== normalizedNewName;
        }
      });
      
      // Добавляем новую запись с текущей датой использования в начало (без ограничения количества)
      const updated = [
        {
          ...recentFood,
          lastUsedAt: new Date().toISOString(),
        },
        ...filtered,
      ];
      
      // Сохраняем в localStorage
      try {
        if (canAccessPrivateDeviceCache(user.id)) localStorage.setItem(`recent_food_searches_${user.id}`, JSON.stringify(updated));
      } catch {
        // Recent searches are optional; storage failure must not invalidate a saved diary entry.
      }
      
      return { owner, rows: updated };
    });
  };

  // Удаление продукта из локального списка недавних
  const removeRecent = (foodId: string, foodName?: string) => {
    if (!user?.id) return;
    
    const owner = user.id;
    setRecentState(current => {
      if (currentUserId.current !== owner || !canAccessPrivateDeviceCache(owner)) return current;
      const currentRecent = current?.owner === owner ? current.rows : [];
      const filtered = currentRecent.filter((rf) => {
        // Если передан foodId и он не пустой - удаляем по foodId
        if (foodId && foodId.trim()) {
          return rf.foodId !== foodId;
        }
        // Если foodId пустой, но передан foodName - удаляем по имени
        if (foodName) {
          return rf.foodName.toLowerCase().trim() !== foodName.toLowerCase().trim();
        }
        // Если ничего не передано - не удаляем
        return true;
      });
      try {
        if (canAccessPrivateDeviceCache(owner)) {
          const key = `recent_food_searches_${owner}`;
          localStorage.setItem(key, JSON.stringify(filtered));
          localStorage.setItem(`${key}_diary_seed_v1`, '1');
        }
      } catch { /* Optional history. */ }
      return { owner, rows: filtered };
    });
  };

  const favoriteEntries = favoriteState?.owner === user?.id ? favoriteState?.entries : undefined;
  const favoriteBusy = favoriteMutation?.owner === user?.id && favoriteMutation?.busy === true;
  const changeFavorite = async (target: { food: Food } | { entry: FavoriteEntry }, name: string) => {
    const owner = user?.id;
    if (!owner || favoriteInFlight.current.has(owner)) return;
    favoriteInFlight.current.add(owner);
    setFavoriteMutation({ owner, busy: true });
    const removing = 'entry' in target;
    try {
      const confirmed = 'food' in target ? await favoritesService.addToFavorites(owner, target.food)
        : (await favoritesService.removeFromFavorites(owner, target.entry), null);
      if (currentUserId.current !== owner) return;
      favoriteReadVersion.current += 1;
      setFavoriteState(prev => {
        if (prev?.owner !== owner) return prev;
        return { owner, entries: confirmed
          ? [confirmed, ...prev.entries.filter(entry => entry.rowId !== confirmed.rowId)]
          : prev.entries.filter(entry => !('entry' in target) || entry.rowId !== target.entry.rowId) };
      });
      setFavoriteReload(n => n + 1);
      setFavoriteMutation({ owner, busy: false, message: removing
        ? `Убрано из избранного: ${name}` : `В избранном: ${name}` });
    } catch {
      if (currentUserId.current !== owner) return;
      setFavoriteMutation({ owner, busy: false, error: true, message: removing ? 'Не удалось подтвердить удаление из избранного. Попробуй ещё раз.'
          : 'Не удалось подтвердить добавление в избранное. Попробуй ещё раз.' });
    } finally {
      favoriteInFlight.current.delete(owner);
    }
  };

  const renderFavoriteAction = (food: Food) => {
    const canonical = food.canonical_food_id || food.id;
    const saved = favoriteEntries?.find(entry => entry.canonicalFoodId === canonical);
    const name = getFoodDisplayName(food);
    return <button type="button"
      aria-label={`${saved ? 'Убрать из избранного' : 'В избранное'}: ${name}`}
      aria-pressed={Boolean(saved)} disabled={!favoriteEntries || favoriteBusy}
      onClick={() => void changeFavorite(saved ? { entry: saved } : { food }, name)}
      className="grid w-10 shrink-0 place-items-center rounded-lg text-amber-700 dark:text-amber-300 disabled:opacity-40">
      <Star className={`w-5 h-5 ${saved ? 'fill-current' : ''}`} />
    </button>;
  };
  const favoriteFeedback = favoriteMutation?.owner === user?.id && favoriteMutation?.message
    ? <p role={favoriteMutation.error ? 'alert' : 'status'} className="text-sm text-gray-700 dark:text-gray-200">{favoriteMutation.message}</p>
    : null;
  const favoriteRetry = favoriteLoadError && (
    <div role="alert" className="text-sm">Не удалось загрузить избранное.{' '}
      <button type="button" className="underline min-h-10" onClick={() => setFavoriteReload(n => n + 1)}>Повторить</button>
    </div>
  );
  const filteredFavorites = useMemo(() => {
    const filter = normalizeFoodText(query);
    return makeDiaryFavoriteCandidates(favoriteEntries ?? [], recent, (id) => foodService.getFoodById(id, user?.id))
      .filter((row) => !filter || normalizeFoodText(row.foodName).includes(filter));
  }, [favoriteEntries, recent, query, user?.id]);


  return (
    <div className="min-h-screen bg-white w-full min-w-[320px]">
      <div className="container-responsive">
        {/* Header */}
        <header className="pt-4 pb-3 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center justify-between mb-1">
          <button
            aria-label={activeTab === 'favorites' && initialTab !== 'favorites' ? 'Вернуться к поиску' : 'Назад'}
            onClick={() => {
              if (activeTab === 'favorites' && initialTab === 'favorites') {
                navigate(-1);
              } else if (activeTab === 'favorites') {
                setActiveTab('search');
                setQuery('');
              } else if (query.trim()) {
                setQuery('');
              } else {
                navigate(-1);
              }
            }}
            className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800"
          >
            <ArrowLeft className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
          <div className="text-center flex-1">
            <h1 className="text-sm font-semibold text-gray-900 dark:text-white uppercase">
              {activeTab === 'favorites' ? 'ИЗБРАННОЕ' : title}
            </h1>
            <p className="text-xs text-gray-500 dark:text-gray-400">{selectedDate}</p>
          </div>
          <div className="w-10" />
        </div>

        {/* Tabs */}
        <div className="flex justify-center text-[11px] uppercase text-gray-600 dark:text-gray-300 gap-4 mt-4">
          <button
            className="pb-2 border-b-2 border-transparent"
            onClick={() => navigate('/nutrition/recipe-analyzer', { state: { mealType: selectedMealType, selectedDate } })}
          >
            Анализатор рецептов
          </button>
          <button
            className="pb-2 border-b-2 border-transparent"
            onClick={() => navigate('/nutrition/recipes', { state: { mealType: selectedMealType, selectedDate } })}
          >
            Рецепты
          </button>
          <button
            className={`pb-2 border-b-2 ${
              activeTab === 'favorites'
                ? 'border-gray-800 dark:border-gray-200 text-gray-800 dark:text-gray-200 font-semibold'
                : 'border-transparent'
            }`}
            onClick={() => {
              setSelectionError(null);
              setActiveTab('favorites');
              setQuery('');
            }}
          >
            Избранное
          </button>
        </div>
      </header>

        {/* Search results with custom bar + recent */}
        <main className="py-4 space-y-4">
        <div ref={searchOverlayRef} className="relative z-30">
          <div
            className="flex items-center bg-white dark:bg-gray-900 pl-3 pr-0 w-full"
            style={{ border: '1px solid #c9d0d9', borderRadius: '10px', height: '50px' }}
          >
            <span className="text-gray-500">🔍</span>
            <input
              type="text"
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              placeholder={activeTab === 'favorites' ? 'Поиск избранного' : 'Поиск еды'}
              className="flex-1 bg-transparent outline-none text-base text-gray-900 dark:text-white ml-2"
              style={{ height: '100%' }}
            />
            <button
              onClick={() => setQuery(query.trim())}
              className="flex items-center justify-center"
              style={{
                height: '100%',
                width: '50px',
                borderRadius: '10px',
                border: '1px solid #c9d0d9',
                marginLeft: 'auto',
                marginRight: 0,
              }}
            >
              <ArrowRight className="w-4 h-4 text-gray-700 dark:text-gray-300" />
            </button>
          </div>

          {activeTab === 'search' && query.trim().length > 0 && (
            <ProductSearch
              onSelect={handleSelect}
              onAddToBasket={(food) => handleBasketAddFromSearch(food)}
              isInBasket={isFoodInMultiAddBasket}
              renderFavoriteAction={renderFavoriteAction}
              actionFeedback={<>{favoriteFeedback}{favoriteRetry}</>}
              userId={user?.id || ''}
              value={query}
              onChangeQuery={(q) => handleQueryChange(q)}
              hideInput
              variant="overlay"
            />
          )}
        </div>

        {(activeTab === 'favorites' || !query.trim()) && favoriteFeedback}
        {activeTab === 'search' && !query.trim() && favoriteRetry}
        {selectionError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{selectionError}</p>}
        {activeTab === 'favorites' ? (
          <div className="divide-y divide-gray-200 dark:divide-gray-800 mt-3 rounded-xl overflow-hidden border border-gray-200 dark:border-gray-800">
            {filteredFavorites.map((row) => {
              const key = candidateKey(row);
              const isAdded = selectedDraftKeys.has(resolvedKeys[key] ?? key);
              const pending = pendingRows.has(key);
              return (
                <div key={row.favorite?.rowId ?? key} className="flex items-center gap-2 px-3 py-2">
                  <button type="button" onClick={() => handleSavedFoodSelection(row, 'details')}
                    disabled={pending || isBatchSaving} className="flex-1 min-w-0 text-left py-2">
                    <div className="text-sm font-semibold text-gray-900 dark:text-white break-words" style={{overflowWrap:'anywhere'}}>{row.foodName}</div>
                    <div className="text-xs text-green-700 dark:text-green-400">{row.weight} г</div>
                  </button>
                  <button type="button" onClick={() => handleSavedFoodSelection(row, 'basket')}
                    disabled={isAdded || pending || isBatchSaving} aria-busy={pending}
                    aria-label={`${isAdded ? 'В корзине' : 'В корзину'}: ${row.foodName}`}
                    className={`w-10 h-10 shrink-0 rounded-lg grid place-items-center ${isAdded ? 'bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-400' : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-100'}`}>
                    {pending ? <span aria-hidden="true">…</span> : isAdded ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                  </button>
                  {row.favorite?.rowId && <button type="button"
                    aria-label={`Убрать из избранного: ${row.foodName}`} disabled={favoriteBusy}
                    onClick={() => row.favorite && void changeFavorite({ entry: row.favorite }, row.foodName)}
                    className="grid w-10 h-10 shrink-0 place-items-center rounded-lg text-amber-700 dark:text-amber-300 disabled:opacity-40">
                    <Star className="w-5 h-5 fill-current" />
                  </button>}
                </div>
              );
            })}
            {favoriteLoadError ? (
              <div className="p-3 text-center">{favoriteRetry}</div>
            ) : !favoriteEntries ? (
              <p role="status" className="p-3 text-center text-sm">Загружаем избранное…</p>
            ) : filteredFavorites.length === 0 && (
              <div className="p-3 text-center text-sm text-gray-500 dark:text-gray-400">
                {query.trim() ? 'Ничего не найдено' : 'Нет избранных продуктов. Часто используемые продукты доступны на экране поиска.'}
              </div>
            )}
          </div>
        ) : (
          // Режим поиска
          (() => {
            const hasQuery = query.trim().length > 0;
            
            // Если поле поиска ПУСТОЕ - показываем ТОЛЬКО часто используемые продукты
            // ProductSearch НЕ рендерится вообще
            if (!hasQuery) {
              // Рендерим часто используемые продукты только если они есть
              if (recent.length > 0) {
                return (
                  <div className="space-y-2">
                    <div className="text-xs text-gray-500 dark:text-gray-400 mb-1">{recent.some(item => item.origin === 'diary') ? 'Недавно добавляли' : 'Часто используемые продукты'}</div>
                    {recent.map((item, index) => {
                      const food = item.foodId ? foodService.getFoodById(item.foodId, user?.id) : null;
                      const isAdded = selectedDraftKeys.has(resolvedKeys[candidateKey(item)] ?? (food ? getFoodDiaryMultiAddKey(food) : item.foodId));

                      return (
                        <div
                          key={item.foodId || `${item.foodName}_${index}`}
                          className="w-full flex items-center gap-2 py-1"
                        >
                          <button
                            onClick={() => handleSavedFoodSelection(item, 'details')}
                            className="flex-1 min-w-0 flex items-start text-left py-2 px-2 hover:bg-gray-50 dark:hover:bg-gray-800 rounded-lg transition-colors"
                          >
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-1">
                                <ArrowRight className="w-4 h-4 text-gray-500 flex-shrink-0" />
                                <span className="text-sm font-medium text-gray-800 dark:text-gray-200 min-w-0 break-words" style={{overflowWrap:'anywhere'}}>
                                  {item.foodName}
                                </span>
                              </div>
                              <span className="text-xs text-gray-500 dark:text-gray-400 ml-6">
                                {Math.round(item.weight)} г
                              </span>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSavedFoodSelection(item, 'basket')}
                            disabled={isAdded || isBatchSaving || pendingRows.has(candidateKey(item))}
                            className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors disabled:opacity-80 ${
                              isAdded
                                ? 'bg-green-50 text-green-600 dark:bg-green-900/20 dark:text-green-400'
                                : 'bg-gray-100 text-gray-700 hover:bg-green-50 hover:text-green-600 dark:bg-gray-700 dark:text-gray-200 dark:hover:bg-green-900/20 dark:hover:text-green-400'
                            }`}
                            title={isAdded ? 'Добавлено' : 'Добавить'}
                            aria-label={isAdded ? 'Продукт добавлен' : 'Добавить продукт'}
                          >
                            {isAdded ? <Check className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                          </button>
                          <button type="button" onClick={() => removeRecent(item.foodId, item.foodName)}
                            aria-label={`Убрать из недавних: ${item.foodName}`}
                            className="p-2 text-gray-500 hover:text-red-500">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                );
              }
              return <p role="status" className="p-3 text-center text-sm text-gray-500 dark:text-gray-400">
                {recentLoadingOwner === user?.id ? 'Загружаем недавние продукты…' : 'Недавние продукты появятся после добавления в дневник.'}
              </p>;
            }
            
            // Если пользователь начал ввод, результаты уже показаны overlay под поиском.
            return null;
          })()
        )}
      </main>
      </div>

      {/* Bottom bar */}
      <BottomDockActions>
        <FoodSearchBottomActions
          onBarcode={() => { setScannedBarcode(undefined); setIsBarcodeModalOpen(true); }}
          onCart={() => setIsCartSheetOpen(true)}
          onVoice={handleVoice}
          count={multiAddDrafts.length}
          totals={multiAddTotals}
        />
      </BottomDockActions>

      <FoodMultiAddCartSheet
        isOpen={isCartSheetOpen}
        drafts={multiAddDrafts}
        totals={multiAddTotals}
        highlightedKey={highlightedDraftKey}
        error={multiAddError}
        isSaving={isBatchSaving}
        canSave={canSaveMultiAdd}
        onClose={() => setIsCartSheetOpen(false)}
        onAddMore={() => setIsCartSheetOpen(false)}
        onClear={handleClearMultiAdd}
        onSave={handleSaveMultiAdd}
        onRemove={handleRemoveMultiAddDraft}
        onChange={handleMultiAddDraftChange}
      />

      {/* Barcode modal */}
      {isBarcodeModalOpen && user && (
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
              nativeContext={{day:selectedDate,initialMeal:selectedMealType ?? 'breakfast',onSaved:mealType=>{
                if(currentBarcodeScope.current.owner !== user.id || currentBarcodeScope.current.day !== selectedDate) return;
                setIsBarcodeModalOpen(false);
                navigate('/nutrition',{state:{selectedDate,mealType}});
              }}}
              onUnknownBarcode={(barcode,resumeMeal) => { setIsBarcodeModalOpen(false); navigate('/nutrition/create-custom-product',{state:{selectedDate,mealType:resumeMeal ?? selectedMealType,barcode,barcodeOwner:user.id}}); }}
              onSelect={(food) => {
                handleSelect(food);
                setIsBarcodeModalOpen(false);
              }}
              userId={user.id}
              onClose={() => setIsBarcodeModalOpen(false)}
              onOpenCamera={() => { setIsBarcodeModalOpen(false); setIsBarcodeCameraOpen(true); }}
            />
          </div>
        </div>
      )}

      {isBarcodeCameraOpen && user && (
        <CameraBarcodeScanner key={`${user.id}:${selectedDate}`} onScan={acceptCameraBarcode} onClose={() => {
          setScannedBarcode(undefined);
          setIsBarcodeCameraOpen(false);
          setIsBarcodeModalOpen(true);
        }} />
      )}

      {/* Add food modal */}
      <AddFoodToMealModal
        food={selectedFood}
        isOpen={isAddFoodModalOpen}
        onClose={() => {
          setIsAddFoodModalOpen(false);
          setSelectedFood(null);

          setDefaultWeight(undefined);
        }}
        onAdd={handleAdd}
        defaultWeight={defaultWeight}
      />
    </div>
  );
};

export default FoodSearch;
