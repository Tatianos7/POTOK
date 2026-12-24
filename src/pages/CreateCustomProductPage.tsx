import { validProductBarcode } from '../utils/productBarcode';
import { canAccessPrivateDeviceCache } from '../services/privateDeviceCache';
import CatalogProductOffer from '../components/CatalogProductOffer';
import { rememberCatalogProductOffer } from '../services/catalogProductOffer';
import { lazy, Suspense, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { useNativeManualDiaryAccess } from '../hooks/useNativeManualDiaryPilot';
import { useAuth } from '../context/AuthContext';
import { foodService } from '../services/foodService';
import { mealService } from '../services/mealService';
import { favoritesService } from '../services/favoritesService';
import type { DiaryMealType } from '../services/diaryCreateService';
import { getFoodDisplayName } from '../utils/foodDisplayName';
import { getInvalidFoodMacroMessage, getInvalidFoodMacroReason } from '../utils/foodNormalizer';
import { nativeBarcodeV2Enabled, nativeManualFoodStagingClient, nativeManualFoodStagingEnabled, nativeManualLabelOnlyEnabled } from '../services/nativeManualFoodStaging';
import { validateNativeManualLabelV2, type SaveNativeManualDiaryV1, type SaveNativeManualLabelV2 } from '../services/nativeManualFoodDiaryV1';
import { createNativeManualFoodSnapshotV1 } from '../utils/nativeManualFoodSnapshotV1';
import { getLocalDayKey } from '../utils/dayKey';
import { resolveDiarySelectedDateFromState } from '../utils/foodDiaryNavigation';
import { parseManualPortionGrams, saveManualFoodDiaryPortion, saveManualFoodPersonalProduct, type ManualFoodDiarySubmission, type ManualFoodPersonalSubmission, type ManualFoodCreateData } from '../utils/manualFoodFlow';
import { clearManualFoodPending, getManualFoodStorage, readManualFoodPending, writeManualFoodPending } from '../utils/manualFoodPending';
import { BottomDockActions } from '../components/AppBottomDock';
import { ProductEditorBottomActions } from '../components/NutritionBottomActions';

// OCR remains a local-only, explicitly released feature on matching targets.
import { nutritionLabelPhotoEnabled } from '../services/androidFreeParity';
const NutritionLabelPhoto = nutritionLabelPhotoEnabled
  ? lazy(() => import('../components/NutritionLabelPhoto')) : null;

export const buildCustomProductCreateData = ({
  name, brandName, calories, protein, fat, carbs, barcode,
}: { name: string; brandName: string; calories: number; protein: number; fat: number; carbs: number; barcode?: string | null }): ManualFoodCreateData => ({
  name: name.trim(), brand: brandName.trim() || null, calories, protein, fat, carbs,
  barcode: validProductBarcode(barcode), photo: null, category: undefined, unit: 'g', fiber: null,
});

const parseMacro = (raw: string): number => {
  const clean = raw.trim().replace(',', '.');
  // The existing catalog stores nutrients to two decimals. Do not truncate silently.
  return /^-?\d+(?:\.\d{1,2})?$/.test(clean) ? Number(clean) : NaN;
};

const isDiarySubmission = (submission: ManualFoodPersonalSubmission): submission is ManualFoodDiarySubmission =>
  'grams' in submission && typeof submission.grams === 'number';

const CreateCustomProductPage = ({ variant = 'custom' }: { variant?: 'custom' | 'brand' }) => {
  const { user } = useAuth();
  const location = useLocation();
  const currentUserId = useRef(user?.id);
  currentUserId.current = user?.id;
  const selectedDate = resolveDiarySelectedDateFromState(location.state, getLocalDayKey());
  const requestedMeal = (location.state as { mealType?: DiaryMealType } | null)?.mealType;
  const initialMeal = requestedMeal === 'breakfast' || requestedMeal === 'dinner' || requestedMeal === 'snack' ? requestedMeal : 'lunch';
  const barcodeState = location.state as {barcode?: unknown; barcodeOwner?: string} | null;
  const barcode = user?.id && barcodeState?.barcodeOwner === user.id ? validProductBarcode(barcodeState.barcode) : null;
  return <CreateCustomProductForm key={JSON.stringify([user?.id, variant, selectedDate, initialMeal, barcode])}
    barcode={barcode}
    owner={user?.id} currentUserId={currentUserId} variant={variant} selectedDate={selectedDate} initialMeal={initialMeal} />;
};

const CreateCustomProductForm = ({ owner, currentUserId, variant, selectedDate, initialMeal, barcode }: {
  owner?: string; currentUserId: MutableRefObject<string | undefined>; variant: 'custom' | 'brand'; selectedDate: string; initialMeal: DiaryMealType; barcode: string | null;
}) => {
  const navigate = useNavigate();
  const access = useNativeManualDiaryAccess(owner);
  const pilot = access.status === 'allowed';
  const nativeWriteEnabled = nativeManualFoodStagingEnabled || pilot;
  const storage = getManualFoodStorage();
  const scope = owner ? { owner, variant, date: selectedDate, initialMeal, barcode } : undefined;
  const [restored] = useState(() => scope && storage ? readManualFoodPending(storage, scope) : null);
  const restoredGrams = restored?.kind === 'grams' ? restored : null;
  const restoredNative = restored?.kind === 'native' ? restored : null;
  const restoredPersonalGrams = restored?.kind === 'grams_personal' ? restored : null;
  const restoredPersonalNative = restored?.kind === 'native_personal' ? restored : null;
  const restoredGramData = (restoredGrams ?? restoredPersonalGrams)?.input.foodData;
  const restoredNativeData = (restoredNative ?? restoredPersonalNative)?.input;
  const restoredMacros = restoredGramData ?? restoredNativeData?.perBasis;
  const [destination, setDestination] = useState<'personal' | 'diary'>(restoredPersonalGrams || restoredPersonalNative ? 'personal' : 'diary');
  const personalOnly = destination === 'personal';
  const [name, setName] = useState(restoredGramData?.name ?? restoredNativeData?.name ?? '');
  const [brandName, setBrandName] = useState(restoredGramData?.brand ?? restoredNativeData?.brand ?? '');
  const [protein, setProtein] = useState(String(restoredMacros?.protein ?? ''));
  const [fat, setFat] = useState(String(restoredMacros?.fat ?? ''));
  const [carbs, setCarbs] = useState(String(restoredMacros?.carbs ?? ''));
  const [calories, setCalories] = useState(String(restoredMacros?.calories ?? ''));
  const [weight, setWeight] = useState(String(restoredGrams?.input.grams ?? '100'));
  const editedMacros = useRef(new Set<'calories' | 'protein' | 'fat' | 'carbs'>());
  const [basis, setBasis] = useState<'grams' | 'PER_100_ML' | 'PER_PORTION'>(restoredNativeData?.basis ?? 'grams');
  const [nativeAmount, setNativeAmount] = useState(restoredNative?.input.quantity.amount ?? '');
  const native = basis !== 'grams';
  const unit = basis === 'PER_100_ML' ? 'ml' : 'portion';
  const portionLabel = native ? (unit === 'ml' ? 'Объём для дневника (мл)' : 'Количество порций для дневника') : 'Порция для дневника (г)';
  const [category, setCategory] = useState<DiaryMealType>(restored?.input.mealType ?? initialMeal);
  const [addToFavorites, setAddToFavorites] = useState((restoredGrams ?? restoredPersonalGrams)?.favorite ?? false);
  const [isSaving, setIsSaving] = useState(false);
  type FinishState = { selectedDate: string; mealType: DiaryMealType; favoriteUnconfirmedFor?: string; personalOnly?: boolean };
  const [saved, setSaved] = useState<(FinishState & { offerKey: string }) | null>(null);
  const finish = (state: FinishState, submitted = false) => {
    if (!mounted.current || !owner || currentUserId.current !== owner) return;
    navigate('/nutrition', { replace: true, state: { selectedDate: state.selectedDate, mealType: state.mealType,
      ...(state.favoriteUnconfirmedFor ? { favoriteUnconfirmedFor: state.favoriteUnconfirmedFor } : {}),
      ...(state.personalOnly ? { personalProductSavedFor: owner } : {}),
      ...(submitted ? { catalogOfferSubmittedFor: owner } : {}),
    } });
  };
  const completeSave = (offerKey: string | undefined, state: FinishState) => {
    if (offerKey) setSaved({ ...state, offerKey });
    else finish(state);
  };
  const [locked, setLocked] = useState(Boolean(restored));
  const [error, setError] = useState<string | null>(restored ?
    'Сохранение не было подтверждено. Нажмите «Сохранить», чтобы закончить без дубля.' : null);
  const inFlight = useRef(false);
  const request = useRef<ManualFoodDiarySubmission | null>(restoredGrams?.input ?? null);
  const nativeRequest = useRef<{ ownerId: string; input: SaveNativeManualDiaryV1 } | null>(
    restoredNative ? { ownerId: restoredNative.owner, input: restoredNative.input } : null,
  );
  const personalGramRequest = useRef<ManualFoodPersonalSubmission | null>(restoredPersonalGrams?.input ?? null);
  const personalNativeRequest = useRef<({ ownerId: string; input: SaveNativeManualLabelV2 & Pick<SaveNativeManualDiaryV1, 'date' | 'mealType'> }) | null>(
    restoredPersonalNative ? { ownerId: restoredPersonalNative.owner, input: restoredPersonalNative.input } : null,
  );
  const clearPending = (id: string) => { if (storage && scope) clearManualFoodPending(storage, scope, id); };
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const handleSave = async () => {
    const userId = owner;
    if (!userId || currentUserId.current !== userId || inFlight.current || saved) return;
    if (request.current && request.current.userId !== userId) {
      setError('Аккаунт изменился. Откройте форму заново.');
      return;
    }
    if (native && barcode && !nativeBarcodeV2Enabled) { setError('Штрих-код пока можно сохранить только с фактическими КБЖУ на 100 г. Не переводите значения из мл или порций без точных данных.'); return; }
    if (native && !nativeWriteEnabled) {
      setError('Не удалось подтвердить доступ к записи в мл и порциях. Проверьте соединение и попробуйте ещё раз.');
      return;
    }
    if (native && personalOnly && !nativeManualLabelOnlyEnabled) {
      setError('Сохранение только в мои продукты для мл и порций пока недоступно. Запись в дневник не создана.');
      return;
    }
    if (native) {
      if (nativeRequest.current && nativeRequest.current.ownerId !== userId) {
        setError('Аккаунт изменился. Откройте форму заново.');
        return;
      }
      if (!name.trim() || Array.from(name.trim()).length > 200 || Array.from(brandName.trim()).length > 120) {
        setError('Укажите название до 200 символов и марку до 120 символов.');
        return;
      }
      if (!personalOnly && selectedDate > getLocalDayKey()) {
        setError('Миллилитры и порции можно записывать только за сегодня или прошедший день.');
        return;
      }
      const rawDecimal = (value: string) => value.trim().replace(',', '.');
      const perBasis = { calories: rawDecimal(calories), protein: rawDecimal(protein), fat: rawDecimal(fat), carbs: rawDecimal(carbs), fiber: null };
      if (personalOnly) {
        const pending = personalNativeRequest.current ?? { ownerId: userId, input: {
          foodId: crypto.randomUUID(), date: selectedDate, mealType: category,
          name, brand: brandName, perBasis, basis, ...(barcode ? { barcode } : {}),
        } };
        if (pending.ownerId !== userId) { setError('Аккаунт изменился. Откройте форму заново.'); return; }
        if (!validateNativeManualLabelV2(pending.input, userId)) {
          setError('Заполните все значения КБЖУ. Допустимо до трёх знаков после запятой.');
          return;
        }
        inFlight.current = true;
        personalNativeRequest.current = pending;
        if (storage && scope) writeManualFoodPending(storage, scope, { kind: 'native_personal', owner: userId, input: pending.input });
        setLocked(true); setIsSaving(true); setError(null);
        try {
          await nativeManualFoodStagingClient(userId, pilot).saveLabel(pending.input);
          clearPending(pending.input.foodId);
          if (mounted.current && currentUserId.current === userId) {
            const catalogOfferKey = rememberCatalogProductOffer(userId, {
              name: pending.input.name, brand: pending.input.brand, basis: pending.input.basis,
              barcode: pending.input.barcode, ...pending.input.perBasis,
            });
            completeSave(catalogOfferKey, { selectedDate: pending.input.date, mealType: pending.input.mealType, personalOnly: true });
          }
        } catch (failure) {
          const code = (failure as { code?: string } | null)?.code;
          if (code === '22023' || code === '23505') {
            clearPending(pending.input.foodId); personalNativeRequest.current = null; setLocked(false);
          }
          setError(code === '22023' ? 'Проверьте КБЖУ и название продукта.'
            : code === '23505' ? 'Этот штрих-код или продукт уже сохранён с другими данными. Найдите его в своих продуктах.'
            : 'Не удалось подтвердить сохранение. Нажмите «Сохранить» ещё раз, чтобы повторить без дубля.');
        } finally { inFlight.current = false; setIsSaving(false); }
        return;
      }
      const quantity: SaveNativeManualDiaryV1['quantity'] = { unit, amount: nativeAmount };
      const pending = nativeRequest.current ?? {
        ownerId: userId,
        input: { foodId: crypto.randomUUID(), entryId: crypto.randomUUID(), date: selectedDate,
          mealType: category, name, brand: brandName, perBasis, quantity, basis, ...(barcode ? {barcode} : {}) },
      };
      if (!createNativeManualFoodSnapshotV1({
        basis, foodId: pending.input.foodId, ownerId: userId, perBasis,
      }, quantity)) {
        setError('Заполните все значения КБЖУ и укажите количество больше нуля. Допустимо до трёх знаков после запятой.');
        return;
      }
      inFlight.current = true;
      nativeRequest.current = pending;
      if (storage && scope) writeManualFoodPending(storage, scope, { kind: 'native', owner: userId, input: pending.input });
      setLocked(true);
      setIsSaving(true);
      setError(null);
      try {
        await nativeManualFoodStagingClient(userId, pilot).save(pending.input);
        clearPending(pending.input.entryId);
        if (mounted.current && currentUserId.current === userId) {
          const catalogOfferKey = rememberCatalogProductOffer(userId, {
            name: pending.input.name, brand: pending.input.brand, basis: pending.input.basis, barcode: pending.input.barcode, ...pending.input.perBasis,
          });
          completeSave(catalogOfferKey, { selectedDate: pending.input.date, mealType: pending.input.mealType });
        }
      } catch (failure) {
        const code = (failure as { code?: string } | null)?.code;
        if (code === '22023') {
          clearPending(pending.input.entryId);
          nativeRequest.current = null;
          setLocked(false);
        }
        setError(code === '22023' ? 'База не приняла дату или количество. Проверьте ввод.'
          : 'Не удалось подтвердить сохранение. Нажмите «Сохранить» ещё раз, чтобы повторить без дубля.');
      } finally {
        inFlight.current = false;
        setIsSaving(false);
      }
      return;
    }
    const mealWeight = parseManualPortionGrams(weight);
    const raw = { calories, protein, fat, carbs };
    const macros = { calories: parseMacro(calories), protein: parseMacro(protein), fat: parseMacro(fat), carbs: parseMacro(carbs) };
    const invalidReason = getInvalidFoodMacroReason(macros, raw);
    if (!name.trim() || Array.from(name.trim()).length > 200 || Array.from(brandName.trim()).length > 120) {
      setError('Укажите название до 200 символов и марку до 120 символов.');
      return;
    }
    if (invalidReason) {
      setError(getInvalidFoodMacroMessage(invalidReason).replace('100 г/мл', '100 г'));
      return;
    }
    if (Object.values(macros).some((number) => number > 999999.99)) {
      setError('Проверьте значения КБЖУ.'); return;
    }
    if (!personalOnly && mealWeight === null) { setError('Введите вес порции в граммах: больше нуля, до двух знаков после запятой.'); return; }

    inFlight.current = true;
    setIsSaving(true);
    setError(null);
    const base = {
      requestId: globalThis.crypto.randomUUID(), userId, date: selectedDate, mealType: category,
      foodData: buildCustomProductCreateData({ name, brandName, ...macros, barcode }),
    };
    const submission = personalOnly
      ? personalGramRequest.current ?? base
      : request.current ?? { ...base, grams: mealWeight! };
    if (submission.userId !== userId) {
      inFlight.current = false; setIsSaving(false); setError('Аккаунт изменился. Откройте форму заново.');
      return;
    }
    const create = (owner: string, data: ManualFoodCreateData, requestId: string) => {
      if (currentUserId.current !== owner) throw new Error('manual_food_scope_mismatch');
      return variant === 'brand' ? foodService.createManualBrandedFood(owner, data, requestId)
        : foodService.createCustomFood(owner, data, requestId);
    };
    if (isDiarySubmission(submission)) {
      request.current = submission;
      if (storage && scope) writeManualFoodPending(storage, scope, { kind: 'grams', input: submission, favorite: addToFavorites });
    } else {
      personalGramRequest.current = submission;
      if (storage && scope) writeManualFoodPending(storage, scope, { kind: 'grams_personal', input: submission, favorite: addToFavorites });
    }
    setLocked(true);
    try {
      const food = isDiarySubmission(submission)
        ? await saveManualFoodDiaryPortion(submission, {
          create,
          add: (owner, date, mealType, entry) => {
            if (currentUserId.current !== owner) throw new Error('manual_food_scope_mismatch');
            return mealService.addMealEntry(owner, date, mealType, entry);
          },
        }) : await saveManualFoodPersonalProduct(submission, { create });
      clearPending(submission.requestId);
      if (!mounted.current || currentUserId.current !== submission.userId) return;
      let favoriteSaveFailed = false;
      if (addToFavorites) {
        try {
          await favoritesService.addToFavorites(userId, food);
        } catch {
          favoriteSaveFailed = true;
        }
      }
      if (isDiarySubmission(submission)) try {
        // Keep the just-used weight in recent history, independently of favorites.
        const key = `recent_food_searches_${userId}`;
        const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
        const history: unknown[] = Array.isArray(value) ? value : [];
        if (canAccessPrivateDeviceCache(userId)) localStorage.setItem(key, JSON.stringify([
          { foodId: food.id, foodName: getFoodDisplayName(food), weight: submission.grams, lastUsedAt: new Date().toISOString() },
          ...history.filter((row) => !(row && typeof row === 'object' && 'foodId' in row && row.foodId === food.id)),
        ]));
      } catch { /* Optional history must not change the result of either write. */ }
      if (!mounted.current || currentUserId.current !== submission.userId) return;
      const catalogOfferKey = rememberCatalogProductOffer(userId, { ...submission.foodData, basis: 'grams' });
      completeSave(catalogOfferKey, {
        selectedDate: submission.date, mealType: submission.mealType, personalOnly,
        ...(favoriteSaveFailed ? { favoriteUnconfirmedFor: submission.userId } : {}),
      });
    } catch (failure) {
      console.warn('[CreateCustomProductPage] Manual product save failed', failure);
      if (failure instanceof Error && failure.message === 'manual_food_name_conflict') {
        clearPending(submission.requestId);
        request.current = null;
        personalGramRequest.current = null;
        setLocked(false);
        setError('Такой продукт уже есть. Найдите его через поиск или укажите другое название.');
      } else {
        setError('Не удалось подтвердить сохранение. Проверьте соединение и нажмите «Сохранить» ещё раз, чтобы продолжить без дубликата.');
      }
    } finally {
      inFlight.current = false;
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900">
      {saved && owner && <CatalogProductOffer owner={owner} offerKey={saved.offerKey} savedOnly={saved.personalOnly}
        onFinish={(submitted) => finish(saved, submitted)} />}
      {/* Header */}
      <header className="px-2 sm:px-4 md:px-6 lg:px-8 pt-4 pb-3 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center justify-between">
          <h1 className="text-sm font-semibold text-gray-900 dark:text-white uppercase flex-1 text-center">
            ДОБАВИТЬ ПРОДУКТ
          </h1>
          <button
            onClick={() => navigate(-1)}
            className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors"
            disabled={isSaving}
            aria-label="Закрыть"
          >
            <X className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
        </div>
      </header>

      {/* Form */}
      <main data-keyboard-clear-dock className="px-2 sm:px-4 md:px-6 lg:px-8 py-6">
          {access.status === 'checking' && <p role="status" className="mb-3 text-xs text-gray-500">
            Проверяем доступ к мл и порциям…
          </p>}
          {access.status === 'unavailable' && <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
            <span>Не удалось проверить доступ к мл и порциям.</span>
            <button type="button" onClick={access.retry} className="min-h-11 font-medium underline">Повторить проверку</button>
          </div>}
       <fieldset disabled={locked || isSaving} className="min-w-0 space-y-6">
        {/* Название продукта */}
        <div>
          <label htmlFor="manual-name" className="block text-sm font-medium text-gray-900 dark:text-white mb-2">
            Название продукта
          </label>
          <input
            type="text"
            id="manual-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Введите название продукта"
            className="w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900 dark:focus:ring-gray-100"
          />
        </div>

        {/* Марка / бренд */}
        <div>
          <label htmlFor="manual-brand" className="block text-sm font-medium text-gray-900 dark:text-white mb-2">
            Марка / бренд <span className="text-gray-500 dark:text-gray-400">(необязательно)</span>
          </label>
          <input
            type="text"
            id="manual-brand"
            value={brandName}
            onChange={(e) => setBrandName(e.target.value)}
            placeholder="Например: Домашний, Простоквашино"
            className="w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900 dark:focus:ring-gray-100"
          />
        </div>

        {barcode && <div className="rounded-lg border p-3 text-sm"><p>Штрих-код: <strong>{barcode}</strong></p><p>Сохранится в ваших продуктах. {!nativeBarcodeV2Enabled && 'Для штрих-кода пока доступны КБЖУ на 100 г; значения на 100 мл и порцию не пересчитывайте без точных данных.'}</p></div>}
        {NutritionLabelPhoto && owner && !locked && <Suspense fallback={null}>
          <NutritionLabelPhoto preferred={false} supportsNativeBasis={nativeWriteEnabled && (!barcode || nativeBarcodeV2Enabled)}
            onApply={({ basis: next, fields }) => {
              if (next !== 'grams' && (!nativeWriteEnabled || (!!barcode && !nativeBarcodeV2Enabled))) return;
              if (next !== basis) { editedMacros.current.clear(); setBasis(next); setNativeAmount(''); }
              setCalories(fields.calories ?? (next === basis && editedMacros.current.has('calories') ? calories : ''));
              setProtein(fields.protein ?? (next === basis && editedMacros.current.has('protein') ? protein : ''));
              setFat(fields.fat ?? (next === basis && editedMacros.current.has('fat') ? fat : ''));
              setCarbs(fields.carbs ?? (next === basis && editedMacros.current.has('carbs') ? carbs : ''));
              for (const field of ['calories', 'protein', 'fat', 'carbs'] as const) {
                if (fields[field] !== undefined) editedMacros.current.delete(field);
              }
              setError(null);
            }} />
        </Suspense>}
        {/* Пищевая ценность */}
        <div>
          <label className="block text-sm font-medium text-gray-900 dark:text-white mb-3">
            Пищевая ценность
          </label>

          {((!barcode || nativeBarcodeV2Enabled || native) && (nativeWriteEnabled || native)) ? (
            <fieldset className="mb-4 min-w-0">
              <legend className="mb-2 text-sm font-medium">На что указаны КБЖУ на этикетке?</legend>
              <div className="grid grid-cols-3 gap-2">
                {([['grams', 'На 100 г'], ['PER_100_ML', 'На 100 мл'], ['PER_PORTION', 'На 1 порцию']] as const).map(([value, label]) => (
                  <label key={value} className="cursor-pointer">
                    <input type="radio" name="manual-food-basis" value={value}
                      className="peer sr-only" checked={basis === value} onChange={() => {
                        editedMacros.current.clear(); setBasis(value); setNativeAmount(''); setError(null);
                        setCalories(''); setProtein(''); setFat(''); setCarbs('');
                      }} />
                    <span className="flex min-h-11 items-center justify-center rounded-xl border border-gray-300 p-2 text-center text-sm peer-checked:border-green-700 peer-checked:bg-green-50 peer-checked:font-semibold peer-focus-visible:ring-2 peer-focus-visible:ring-green-700 dark:border-gray-700 dark:peer-checked:border-green-500 dark:peer-checked:bg-green-950">
                      {label}
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : <>
            <p className="mb-1 text-sm font-medium">КБЖУ на 100 г</p>
            <p className="mb-4 text-xs text-gray-500 dark:text-gray-400">
              Если на упаковке значения только на 100 мл или на порцию, не вводите их как значения на 100 г.
            </p>
          </>}
          {/* Поля БЖУ */}
          <div className="grid grid-cols-2 gap-3 min-[380px]:grid-cols-4">
            <div>
              <label className="block text-xs text-gray-600 dark:text-gray-400 mb-1" htmlFor="manual-protein">белки</label>
              <input
                type="text"
                inputMode="decimal"
                id="manual-protein"
                value={protein}
                onChange={(e) => { editedMacros.current.add('protein'); setProtein(e.target.value); }}
                placeholder="—"
                required
                className="w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900 dark:focus:ring-gray-100"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-600 dark:text-gray-400 mb-1" htmlFor="manual-fat">жиры</label>
              <input
                type="text"
                inputMode="decimal"
                id="manual-fat"
                value={fat}
                onChange={(e) => { editedMacros.current.add('fat'); setFat(e.target.value); }}
                placeholder="—"
                required
                className="w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900 dark:focus:ring-gray-100"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-600 dark:text-gray-400 mb-1" htmlFor="manual-carbs">углеводы</label>
              <input
                type="text"
                inputMode="decimal"
                id="manual-carbs"
                value={carbs}
                onChange={(e) => { editedMacros.current.add('carbs'); setCarbs(e.target.value); }}
                placeholder="—"
                required
                className="w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900 dark:focus:ring-gray-100"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-600 dark:text-gray-400 mb-1" htmlFor="manual-calories">калории</label>
              <input
                type="text"
                inputMode="decimal"
                id="manual-calories"
                value={calories}
                onChange={(e) => { editedMacros.current.add('calories'); setCalories(e.target.value); }}
                placeholder="—"
                required
                className="w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900 dark:focus:ring-gray-100"
              />
            </div>
          </div>
          <p className="text-[10px] text-gray-500 dark:text-gray-400 mt-1">
            1 кал = 4,184 кДж
          </p>
        </div>

        <fieldset className="min-w-0">
          <legend className="mb-2 text-sm font-medium">Куда сохранить продукт?</legend>
          <div className="grid gap-2">
            {([['personal', 'Сохранить в мои продукты'], ['diary', 'Сохранить и добавить в дневник']] as const).map(([value, label]) => (
              <label key={value} className="cursor-pointer">
                <input type="radio" name="manual-save-destination" value={value}
                  checked={destination === value} onChange={() => { setDestination(value); setError(null); }}
                  className="peer sr-only" />
                <span className="flex min-h-11 items-center rounded-xl border border-gray-300 p-3 text-sm peer-checked:border-green-700 peer-checked:bg-green-50 peer-checked:font-semibold peer-focus-visible:ring-2 peer-focus-visible:ring-green-700 dark:border-gray-700 dark:peer-checked:border-green-500 dark:peer-checked:bg-green-950">
                  {label}
                </span>
              </label>
            ))}
          </div>
          {native && personalOnly && !nativeManualLabelOnlyEnabled && <p role="status" className="mt-2 text-xs text-gray-500">Для мл и порций сохранение без дневника ещё недоступно в этой версии.</p>}
          {personalOnly && <p className="mt-2 text-xs text-gray-500">В приём пищи ничего добавлено не будет. Продукт можно использовать позже.</p>}
        </fieldset>

        {/* Вес продукта и приём пищи нужны только при записи в дневник. */}
        {!personalOnly && <>
        <div>
          <label htmlFor="manual-portion" className="block text-sm font-medium text-gray-900 dark:text-white mb-2">
            {portionLabel}
          </label>
          <input
            type="text"
            id="manual-portion"
            aria-label={portionLabel}
            inputMode="decimal"
            value={native ? nativeAmount : weight}
            onChange={(e) => native ? setNativeAmount(e.target.value) : setWeight(e.target.value)}
            placeholder={native && unit === 'portion' ? 'Например, 0,5' : '100'}
            required
            className="w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900 dark:focus:ring-gray-100"
          />
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
            {native ? 'Укажи, сколько добавить в дневник. КБЖУ пересчитаются автоматически, без перевода в граммы.'
              : 'Сколько вы хотите записать в выбранный приём пищи.'}
          </p>
        </div>

        {/* Выбор приёма пищи */}
        <div>
          <label className="block text-sm font-medium text-gray-900 dark:text-white mb-3">
            Приём пищи
          </label>
          <div className="grid grid-cols-4 gap-3 mt-[25px]">
            <label className="flex flex-col items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="category"
                value="breakfast"
                checked={category === 'breakfast'}
                onChange={() => setCategory('breakfast')}
                className="w-4 h-4 text-green-600 focus:ring-green-500 accent-green-600"
              />
              <span className="text-sm text-gray-700 dark:text-gray-300">Завтрак</span>
            </label>
            <label className="flex flex-col items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="category"
                value="lunch"
                checked={category === 'lunch'}
                onChange={() => setCategory('lunch')}
                className="w-4 h-4 text-green-600 focus:ring-green-500 accent-green-600"
              />
              <span className="text-sm text-gray-700 dark:text-gray-300">Обед</span>
            </label>
            <label className="flex flex-col items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="category"
                value="dinner"
                checked={category === 'dinner'}
                onChange={() => setCategory('dinner')}
                className="w-4 h-4 text-green-600 focus:ring-green-500 accent-green-600"
              />
              <span className="text-sm text-gray-700 dark:text-gray-300">Ужин</span>
            </label>
            <label className="flex flex-col items-center gap-2 cursor-pointer">
              <input
                type="radio"
                name="category"
                value="snack"
                checked={category === 'snack'}
                onChange={() => setCategory('snack')}
                className="w-4 h-4 text-green-600 focus:ring-green-500 accent-green-600"
              />
              <span className="text-sm text-gray-700 dark:text-gray-300">Перекус</span>
            </label>
          </div>
        </div>
        </>}
       </fieldset>
       {error && <p role="alert" className="mt-4 text-sm text-red-600 dark:text-red-400">{error}</p>}
      </main>

      {/* Footer Buttons */}
      <BottomDockActions>
        <ProductEditorBottomActions
          variant={variant}
          showFavorites={!native}
          addToFavorites={addToFavorites}
          onFavoritesChange={(value) => { if (!locked) setAddToFavorites(value); }}
          onSave={handleSave}
          isSaving={isSaving}
          saveDescription={personalOnly ? 'Только в «Мои продукты», без записи в дневник' : 'Сохранить и добавить в выбранный приём пищи'}
          canSave={Boolean(name.trim()) && !(native && personalOnly && !nativeManualLabelOnlyEnabled) && !saved}
        />
      </BottomDockActions>
    </div>
  );
};

export default CreateCustomProductPage;
