import { canAccessPrivateDeviceCache } from '../services/privateDeviceCache';
import { findManualBarcodePending, getManualFoodStorage } from '../utils/manualFoodPending';
import NativeLabelReusePicker from './NativeLabelReusePicker';
import { lookupNativeBarcodeV2 } from '../services/nativeBarcodeV2';
import { nativeBarcodeV2Enabled, nativeManualFoodStagingEnabled, nativeManualFoodStagingTransport } from '../services/nativeManualFoodStaging';
import { useNativeManualDiaryAccess } from '../hooks/useNativeManualDiaryPilot';
import type { NativeManualFoodLabelV1 } from '../services/nativeManualFoodLabelsV1';
import type { NativeManualDiaryRowV1 } from '../services/nativeManualFoodDiaryV1';
import { getLocalDayKey } from '../utils/dayKey';
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Capacitor } from '@capacitor/core';
import { captureNativeStillPhoto } from '../services/nativeStillCamera';
import { validProductBarcode } from '../utils/productBarcode';
import { Food } from '../types';
import { foodService } from '../services/foodService';
import ProductCard from './ProductCard';
import { NativeProductDetails } from './ProductLabelDetails';
import { ScanLine, Loader2, X, Camera } from 'lucide-react';

interface BarcodeScannerProps {
  onSelect: (food: Food) => void;
  userId?: string;
  scannedBarcode?: string;
  onClose?: () => void;
  onOpenCamera?: () => void;
  onUnknownBarcode?: (barcode: string, resumeMeal?: NativeManualDiaryRowV1['mealType']) => void;
  nativeContext?: { day: string; initialMeal: NativeManualDiaryRowV1['mealType']; onSaved: (meal: NativeManualDiaryRowV1['mealType']) => void };

}

const BarcodeScanner = ({ onSelect, userId, scannedBarcode, onClose, onOpenCamera, onUnknownBarcode, nativeContext }: BarcodeScannerProps) => {
  const [barcode, setBarcode] = useState(scannedBarcode ?? '');
  const [isLoading, setIsLoading] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const photoRequest = useRef<object | null>(null);
  const nativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  useEffect(() => () => { photoRequest.current = null; }, [userId,nativeContext?.day]);
  const [foundFood, setFoundFood] = useState<Food | null>(null);
  const [missingBarcode, setMissingBarcode] = useState<string | null>(null);
  const [resumeMeal,setResumeMeal] = useState<NativeManualDiaryRowV1['mealType'] | null>(null);
  const [foundNative, setFoundNative] = useState<{barcode: string; label: NativeManualFoodLabelV1} | null>(null);
  const [nativeMeal, setNativeMeal] = useState(nativeContext?.initialMeal ?? 'lunch');
  const [choosingAmount, setChoosingAmount] = useState(false);
  const access = useNativeManualDiaryAccess(nativeBarcodeV2Enabled ? userId : undefined);
  const pilot = access.status === 'allowed';
  const [error, setError] = useState<string | null>(null);

  const lookupVersion = useRef(0);
  const addUnknownRef = useRef(onUnknownBarcode);
  addUnknownRef.current = onUnknownBarcode;
  const handleScan = useCallback(async (value: string, addIfMissing = false) => {
    const version = ++lookupVersion.current;
    setMissingBarcode(null);
    setResumeMeal(null);
    setFoundNative(null);
    setChoosingAmount(false);
    if (!value.trim()) {
      setError('Введите штрих-код');
      return;
    }

    setIsLoading(true);
    setError(null);
    setFoundFood(null);

    try {
      const validCode = validProductBarcode(value);
      const storage = getManualFoodStorage();
      if (validCode && storage && userId && nativeContext && canAccessPrivateDeviceCache(userId)) {
        const scope = findManualBarcodePending(storage,userId,nativeContext.day,validCode);
        if (scope) {
          if (addIfMissing && addUnknownRef.current) {
            addUnknownRef.current(validCode, scope.initialMeal as NativeManualDiaryRowV1['mealType']);
            return;
          }
          setResumeMeal(scope.initialMeal as NativeManualDiaryRowV1['mealType']);
          setMissingBarcode(validCode);
          setError('Есть незавершённое сохранение этого продукта. Завершите его без дубля.');
          return;
        }
      }
      if (nativeBarcodeV2Enabled && validCode) {
        if (!userId || !(nativeManualFoodStagingEnabled || pilot) || !nativeContext)
          throw new Error('native_barcode_access_unavailable');
        const label = await lookupNativeBarcodeV2(nativeManualFoodStagingTransport(userId, pilot), validCode);
        if (version !== lookupVersion.current) return;
        if (label) { setFoundNative({barcode: validCode, label}); return; }
      }
      const food = await foodService.findByBarcode(value.trim(), userId);
      if (version !== lookupVersion.current) return;
      
      if (food) {
        setFoundFood(food);
      } else {
        if (addIfMissing && validCode && addUnknownRef.current) {
          addUnknownRef.current(validCode);
          return;
        }
        setError('Продукт не найден');
        setMissingBarcode(validCode);
      }
    } catch (err) {
      if (version !== lookupVersion.current) return;
      setError(err instanceof Error && err.message === 'barcode_ambiguous'
        ? 'Этому штрихкоду соответствуют несколько карточек. Найдите продукт по названию.'
        : 'Не удалось проверить штрихкод. Попробуйте ещё раз.');
    } finally {
      if (version === lookupVersion.current) setIsLoading(false);
    }
  }, [userId, pilot, access.status, nativeContext?.day]);

  useEffect(() => {
    if (scannedBarcode) { setBarcode(scannedBarcode); if (!nativeBarcodeV2Enabled || access.status !== 'checking') void handleScan(scannedBarcode); }
    return () => { lookupVersion.current += 1; };
  }, [handleScan, scannedBarcode, access.status]);


  const readPhoto = async (capture: () => Promise<File | null>) => {
    if (photoRequest.current || isLoading || foundNative) return;
    const pending = {};
    photoRequest.current = pending;
    setPhotoBusy(true);
    setError(null);
    try {
      const file = await capture();
      if (photoRequest.current !== pending || !file) return;
      lookupVersion.current += 1;
      setFoundFood(null);
      setMissingBarcode(null);
      setResumeMeal(null);
      const { decodeBarcodePhoto } = await import('../services/barcodePhoto');
      const code = await decodeBarcodePhoto(file);
      if (photoRequest.current !== pending) return;
      setBarcode(code);
      await handleScan(code);
    } catch (issue) {
      if (photoRequest.current !== pending) return;
      const code = (issue as {code?:string;message?:string}|null)?.code;
      setError(code === 'CAMERA_DENIED' ? 'Разрешите ПОТОКУ доступ к камере в настройках Android.'
        : 'Не удалось прочитать штрихкод с фото. Снимите его целиком или введите цифры вручную.');
    } finally {
      if (photoRequest.current === pending) { photoRequest.current = null; setPhotoBusy(false); }
    }
  };

  const takeBarcodePhoto = () => {
    if (nativeAndroid) void readPhoto(captureNativeStillPhoto);
    else photoInput.current?.click();
  };

  const onBarcodePhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file) void readPhoto(async () => file);
  };

  const handleSelect = () => {
    if (foundFood) {
      onSelect(foundFood);
      setBarcode('');
      setFoundFood(null);
      setError(null);
    }
  };

  return (
    <div className="w-full">
      {onClose && (
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">
            Сканирование штрих-кода
          </h3>
          <button
            onClick={onClose}
            aria-label="Закрыть сканер"
            className="p-2 hover:bg-gray-100 dark:hover:bg-gray-800 rounded-lg transition-colors"
          >
            <X className="w-5 h-5 text-gray-700 dark:text-gray-300" />
          </button>
        </div>
      )}

      {/* Barcode Input */}
      <div className="mb-4">
        <div className="flex items-center gap-2">
          <div className="flex-1 min-w-0 relative">
            <ScanLine className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-gray-400" />
            <input
              type="text"
              inputMode="numeric"
              aria-label="Штрих-код"
              value={barcode}
              disabled={!!foundNative || photoBusy}
              onChange={(e) => {
                lookupVersion.current += 1;
                setIsLoading(false);
                setBarcode(e.target.value);
                setMissingBarcode(null);
                setResumeMeal(null);
                setError(null);
                setFoundFood(null);
              }}
              onKeyPress={(e) => {
                if (e.key === 'Enter') {
                  void handleScan(barcode);
                }
              }}
              placeholder="Введите штрих-код"
              className="w-full pl-10 pr-4 py-3 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder:text-gray-500 dark:placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-green-500"
            />
          </div>
          <button
            onClick={() => void handleScan(barcode)}
            disabled={photoBusy || isLoading || !barcode.trim() || !!foundNative || (nativeBarcodeV2Enabled && access.status === "checking")}
            className="px-4 py-3 rounded-lg bg-gray-900 dark:bg-white text-white dark:text-gray-900 font-semibold hover:bg-gray-800 dark:hover:bg-gray-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
          >
            {isLoading ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Поиск...</span>
              </>
            ) : (
              <>
                <ScanLine className="w-5 h-5" />
                <span>Найти</span>
              </>
            )}
          </button>
        </div>
        
        {/* Camera Button */}
        {onOpenCamera && (
          <div className="mt-3">
            <button
              onClick={onOpenCamera}
              disabled={!!foundNative}
              className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-lg border-2 border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white font-semibold hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
            >
              <Camera className="w-5 h-5" />
              <span>Сканировать через камеру</span>
            </button>
            {!nativeAndroid && <input ref={photoInput} hidden type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={onBarcodePhoto} />}
            <button type="button" onClick={takeBarcodePhoto} disabled={photoBusy || isLoading || !!foundNative || (nativeBarcodeV2Enabled && access.status === 'checking')}
              className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-gray-300 px-3 py-2 font-semibold dark:border-gray-600 disabled:opacity-50">
              <Camera size={18} aria-hidden />{photoBusy ? 'Читаем штрихкод…' : 'Сфотографировать штрих-код'}
            </button>
          </div>
        )}
        {onUnknownBarcode && !foundFood && !foundNative && (
          <div className="mt-3">
            <button type="button" className="min-h-11 w-full rounded-lg bg-green-700 px-3 py-2 font-semibold text-white disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={photoBusy || isLoading || !validProductBarcode(barcode) || (nativeBarcodeV2Enabled && access.status === 'checking')}
              onClick={() => {
                const code = validProductBarcode(barcode);
                if (!code) return;
                if (missingBarcode === code) onUnknownBarcode(code, resumeMeal ?? undefined);
                else void handleScan(code, true);
              }}>
              {resumeMeal ? 'Завершить сохранение' : 'Добавить свой продукт'}
            </button>
            <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
              {validProductBarcode(barcode) ? 'Если продукта нет в базе, откроется форма КБЖУ.' : 'Введите или отсканируйте штрихкод, чтобы добавить свой продукт.'}
            </p>
          </div>
        )}
      </div>

      {/* Error */}
      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800">
          <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
          {error === 'Продукт не найден' && !missingBarcode && <p className="mt-2 text-xs">Проверьте все цифры штрих-кода перед добавлением продукта.</p>}
        </div>
      )}

      {/* Found Product */}
      {foundFood && (
        <div className="space-y-3">
          <ProductCard food={foundFood} onClick={handleSelect} />
          <button
            onClick={handleSelect}
            className="w-full py-3 rounded-lg bg-green-500 text-white font-semibold hover:bg-green-600 transition-colors"
          >
            Добавить продукт
          </button>
        </div>
      )}

      {foundNative && nativeContext && userId && (
        <div className="space-y-3">
          {!choosingAmount && <>
            <div className="rounded-lg border border-gray-200 p-3 dark:border-gray-700">
              <NativeProductDetails label={foundNative.label} barcode={foundNative.barcode} />
              <p className="mt-1 text-xs text-green-700 dark:text-green-300">Ваш продукт</p>
            </div>
            {nativeContext.day > getLocalDayKey() ? <p role="alert">Продукт в мл и порциях можно добавить только сегодня или за прошедший день.</p> : <>
              <label className="block text-sm">Приём пищи
                <select className="block w-full rounded-lg border p-2" value={nativeMeal} onChange={event => setNativeMeal(event.target.value as NativeManualDiaryRowV1['mealType'])}>
                  <option value="breakfast">Завтрак</option><option value="lunch">Обед</option><option value="dinner">Ужин</option><option value="snack">Перекус</option>
                </select>
              </label>
              <button type="button" className="w-full rounded-lg bg-green-700 p-3 text-white" onClick={() => setChoosingAmount(true)}>Указать количество</button>
            </>}
            <button type="button" onClick={() => setFoundNative(null)}>Другой штрих-код</button>
          </>}
          {choosingAmount && <NativeLabelReusePicker key={`${userId}:${nativeContext.day}:${foundNative.barcode}`} owner={userId} day={nativeContext.day}
            pilot={pilot} meal={nativeMeal} requireMeal={() => {}} onSaved={nativeContext.onSaved}
            initialLabel={foundNative.label} barcode={foundNative.barcode} onCancel={() => setChoosingAmount(false)} />}
        </div>
      )}

      {/* Info */}
      {!foundNative && !foundFood && !error && !isLoading && !photoBusy && (
        <div className="text-center py-8 text-gray-500 dark:text-gray-400">
          <ScanLine className="w-12 h-12 mx-auto mb-3 text-gray-400" />
          <p className="text-sm">Введите штрих-код продукта</p>
          <p className="text-xs mt-2">POTOK проверит ваши продукты и общий каталог</p>
        </div>
      )}
    </div>
  );
};

export default BarcodeScanner;

