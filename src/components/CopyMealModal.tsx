import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import { MealEntry } from '../types';
import { getFoodDisplayName } from '../utils/foodDisplayName';
import { getLocalDayKey } from '../utils/dayKey';
import { formatDisplayAmount } from '../utils/foodUnits';
import { DiaryCreateServiceError, type DiaryMealType } from '../services/diaryCreateService';
import { MixedCopyError, mixedGramKey, mixedNativeKey } from '../services/mixedFoodDiaryCopyV1';
import { NativeManualCopyError } from '../services/nativeManualFoodCopyV1';
import type { NativeManualDiaryRowV1 } from '../services/nativeManualFoodDiaryV1';
import { ForwardError, freeDiaryMaxCopyDays, isFreeDiaryDate, type FreeDiaryForwardRow } from '../services/freeDiaryForwardCopyV1';
import { formatNativeDiaryNumber } from './NativeManualDiaryEditor';

interface CopyMealModalProps {
  onClose: () => void;
  onCopy: (targetDate: string, targetMealType: DiaryMealType, selectedEntryIds: string[]) => Promise<void>;
  sourceDate: string;
  sourceMealType: DiaryMealType;
  entries: MealEntry[];
  nativeEntries?: readonly NativeManualDiaryRowV1[];
  allowMixed?: boolean;
  forwardEntries?: readonly FreeDiaryForwardRow[];
  onForwardCopy?: (days:string[], meal:DiaryMealType, keys:string[])=>Promise<void>;
}

const mealTypeNames: Record<'breakfast' | 'lunch' | 'dinner' | 'snack', string> = {
  breakfast: 'Завтрак',
  lunch: 'Обед',
  dinner: 'Ужин',
  snack: 'Перекус',
};

const copyErrorText = (error: unknown): string => {
  if (error instanceof ForwardError) {
    if (error.code === 'P0002') return 'Исходный приём изменился. Откройте копирование заново.';
    if (error.code === '23505') return 'На одной из дат копия уже была изменена или удалена. Остальные даты не изменены.';
    if (error.code === '42501') return 'Копирование выбранных продуктов сейчас недоступно.';
    if (error.code === '22023') return 'Проверьте выбранные даты и продукты. Ничего не скопировано.';
  }
  if (error instanceof MixedCopyError) {
    switch (error.code) {
      case 'source_changed': return 'Исходные записи изменились. Обновите дневник и откройте копирование заново.';
      case 'unsupported_source': return 'В выбранных есть запись, которую нельзя перенести с подтверждёнными КБЖУ. Ничего не скопировано. Снимите отметку с этой записи или вернитесь в дневник.';
      case 'destination_conflict': return 'В выбранном приёме уже есть отличающаяся запись. Ничего не перезаписано.';
      case 'invalid': return 'Проверьте выбранные продукты и дату. Приём можно перенести только на сегодня или прошлый день.';
      default: break;
    }
  }
  if (error instanceof NativeManualCopyError) {
    switch (error.code) {
      case 'mixed_source': return 'Этот приём уже содержит и записи в граммах, и записи в мл или порциях. Закройте окно и обновите дневник.';
      case 'source_changed': return 'Исходный приём пищи изменился. Откройте копирование заново.';
      case 'destination_conflict': return 'В выбранном приёме такая копия уже была изменена или удалена. Ничего не перезаписано.';
      case 'invalid': return 'Проверьте выбранные продукты и дату. В мл и порциях можно копировать только в дневник за сегодня или прошлый день.';
      default: break;
    }
  }
  if (error instanceof DiaryCreateServiceError) {
    switch (error.code) {
      case 'copy_source_changed': return 'Исходный приём пищи изменился. Откройте копирование заново.';
      case 'copy_plan_unavailable': return 'Копирование на будущую дату недоступно в этой версии. Можно выбрать сегодня.';
      case 'idempotency_conflict_payload_mismatch':
        return 'В выбранном приёме уже есть продукт с другой порцией или КБЖУ. Ничего не перезаписано.';
      case 'resolver_not_resolved':
      case 'canonical_food_not_found':
      case 'canonical_food_not_root':
      case 'canonical_food_not_visible':
        return 'Один из выбранных продуктов больше не связан с каталогом. Снимите его отметку, чтобы скопировать остальные.';
      default: break;
    }
  }
  return 'Не удалось подтвердить копирование. Проверьте соединение и попробуйте ещё раз.';
};

const CopyMealModal = ({ onClose, onCopy, sourceDate, sourceMealType, entries, nativeEntries, allowMixed = false, forwardEntries = [], onForwardCopy }: CopyMealModalProps) => {
  const today = new Date();
  const todayStr = getLocalDayKey(today);
  const copyNative = !!nativeEntries?.length;
  const mixed = copyNative && entries.length > 0;
  const limitDate = new Date(today);
  limitDate.setDate(limitDate.getDate() - 14);
  const minDateStr = copyNative ? getLocalDayKey(limitDate) : todayStr;
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate()+1);
  const minForward = getLocalDayKey(tomorrow);
  const nativeRows = (nativeEntries ?? []).map((row) => ({
    id: mixed ? mixedNativeKey(row.id) : row.id,
    forwardKey: `n:${row.id}`,
    name: [row.name, row.brand].filter(Boolean).join(' · '),
    amount: formatNativeDiaryNumber(row.snapshot.amount) + (row.snapshot.unit === 'ml' ? ' мл' : ' порц.'),
    calories: formatNativeDiaryNumber(row.snapshot.totals.calories),
    protein: formatNativeDiaryNumber(row.snapshot.totals.protein),
    fat: formatNativeDiaryNumber(row.snapshot.totals.fat),
    carbs: formatNativeDiaryNumber(row.snapshot.totals.carbs),
    note: null,
  }));
  const gramRows = entries.map((entry) => ({
    id: mixed ? mixedGramKey(entry.id) : entry.id,
    forwardKey: `g:${entry.id}`,
    name: getFoodDisplayName(entry.food),
    amount: formatDisplayAmount(entry.displayAmount, entry.displayUnit) || `${entry.weight} г`,
    calories: String(Math.round(entry.calories)),
    protein: entry.protein.toFixed(1), fat: entry.fat.toFixed(1), carbs: entry.carbs.toFixed(1),
    note: entry.note,
  }));
  const futureRows=forwardEntries.map(row=>({id:`f:${row.id}`,forwardKey:`f:${row.id}`,name:row.name,
    amount:`${formatNativeDiaryNumber(String(row.amount))} ${row.unit}`,calories:String(row.calories),
    protein:String(row.protein),fat:String(row.fat),carbs:String(row.carbs),note:null}));
  const [forward,setForward]=useState(futureRows.length>0);
  const [futureDate,setFutureDate]=useState(minForward);
  const [days,setDays]=useState<string[]>([]);
  const rows=forward ? [...gramRows,...nativeRows,...futureRows] : [...gramRows,...nativeRows];
  const [selectedDate, setSelectedDate] = useState(todayStr);
  const [selectedMealType, setSelectedMealType] = useState<DiaryMealType>(sourceMealType);
  const [copyAll, setCopyAll] = useState(true);
  const [selectedEntryIds, setSelectedEntryIds] = useState(() => new Set(rows.map((entry) => entry.id)));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const sameMeal = !forward && sourceDate === selectedDate && sourceMealType === selectedMealType;
  const validDay = (day:string) => isFreeDiaryDate(day) && day>=minForward &&
    (day!==sourceDate || selectedMealType!==sourceMealType);
  const targets=days.length?days.slice().sort():validDay(futureDate)?[futureDate]:[];
  const selection=rows.filter(row=>copyAll || selectedEntryIds.has(row.id));
  const canCopy=selection.length>0 && (forward ? !!onForwardCopy && targets.length>0 && targets.every(validDay) : (!mixed || allowMixed) && !sameMeal);

  const handleCopy = async () => {
    if (inFlight.current || !canCopy) return;
    inFlight.current = true;
    setIsSaving(true);
    setError(null);
    try {
      if (forward && onForwardCopy) await onForwardCopy(targets,selectedMealType,selection.map(row=>row.forwardKey));
      else await onCopy(selectedDate,selectedMealType,selection.map(row=>row.id));
      onClose();
    } catch (failure) {
      console.error('[CopyMealModal] Copy failed:', failure);
      setError(copyErrorText(failure));
    } finally {
      inFlight.current = false;
      setIsSaving(false);
    }
  };

  const handleToggleEntry = (entryId: string) => {
    setError(null);
    setSelectedEntryIds((previous) => {
      const next = new Set(previous);
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      return next;
    });
  };

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newDate = e.target.value;
    if (isFreeDiaryDate(newDate) && newDate >= minDateStr && newDate <= todayStr) {
      setError(null);
      setSelectedDate(newDate);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-end justify-center z-50">
      <div role="dialog" aria-modal="true" aria-labelledby="copy-meal-title" className="bg-white dark:bg-gray-800 rounded-t-2xl w-full max-w-md max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-gray-200 dark:border-gray-700">
          <h2 id="copy-meal-title" className="text-lg font-semibold text-gray-900 dark:text-white">
            Копировать приём пищи
          </h2>
          <button
            onClick={onClose}
            disabled={isSaving}
            className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5 text-gray-600 dark:text-gray-400" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-6">
          {onForwardCopy && <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={forward} disabled={isSaving || futureRows.length>0}
              onChange={event=>{setError(null);setForward(event.target.checked);}} />На будущие даты
          </label>}
          {forward ? <div className="space-y-2">
            <label htmlFor="copy-future-date" className="block text-sm font-medium">Выберите будущую дату</label>
            <div className="flex flex-wrap gap-2">
              <input id="copy-future-date" type="date" min={minForward} max="9999-12-31" value={futureDate}
                disabled={isSaving} onChange={e=>{setError(null);setFutureDate(e.target.value);}}
                className="min-w-0 flex-1 rounded-lg border p-2 dark:bg-gray-700" />
              <button type="button" className="rounded-lg border px-2 text-sm disabled:opacity-50"
                disabled={isSaving || !validDay(futureDate) || days.includes(futureDate) || days.length>=freeDiaryMaxCopyDays}
                onClick={()=>setDays(previous=>[...previous,futureDate])}>Добавить дату</button>
            </div>
            {days.length>0 && <ul aria-label="Выбранные даты" className="flex flex-wrap gap-2">
              {days.slice().sort().map(day=><li key={day}><button type="button" disabled={isSaving}
                aria-label={`Убрать дату ${day}`} className="rounded-lg border px-2 py-1 text-sm"
                onClick={()=>setDays(previous=>previous.filter(value=>value!==day))}>{day.split('-').reverse().join('.')} ×</button></li>)}
            </ul>}
            <p className="text-xs text-gray-500 dark:text-gray-400">Можно выбрать любую будущую дату. Для нескольких дней добавьте каждую дату в список.</p>
            <p className="text-sm font-medium">Дат для копирования: {targets.length}</p>
          </div> : <div>
            <label htmlFor="copy-day" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">Выберите дату</label>
            <input id="copy-day" type="date" value={selectedDate} disabled={isSaving}
              onChange={handleDateChange} min={minDateStr} max={todayStr}
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{copyNative ? 'Сегодня или один из 14 предыдущих дней' : 'Сегодня'}</p>
          </div>}

          {/* Выбор приёма пищи */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
              Выберите приём пищи
            </label>
            <div className="space-y-2">
              {(['breakfast', 'lunch', 'dinner', 'snack'] as const).map((mealType) => (
                <label
                  key={mealType}
                  className="flex items-center p-3 border border-gray-200 dark:border-gray-700 rounded-lg cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                >
                  <input
                    type="radio"
                    name="mealType"
                    value={mealType}
                    checked={selectedMealType === mealType}
                    disabled={isSaving}
                    onChange={() => { setError(null); setSelectedMealType(mealType); }}
                    className="w-4 h-4 text-green-600 focus:ring-green-500 border-gray-300 dark:border-gray-600 accent-green-600"
                  />
                  <span className="ml-3 text-sm font-medium text-gray-900 dark:text-white">
                    {mealTypeNames[mealType]}
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Выбор продуктов для копирования */}
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-3">
              Что копировать
            </label>
            {(copyNative || forward) && <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">
              Копируются продукты и их КБЖУ. Заметка к приёму не копируется.
            </p>}
            
            {/* Чекбокс "Копировать весь приём пищи" */}
            <label className="flex items-center p-3 border border-gray-200 dark:border-gray-700 rounded-lg cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors mb-3">
              <input
                type="checkbox"
                checked={copyAll}
                aria-label="Копировать весь приём пищи"
                disabled={isSaving}
                onChange={(e) => { setError(null); setCopyAll(e.target.checked); }}
                className="w-4 h-4 text-green-600 focus:ring-green-500 border-gray-300 dark:border-gray-600 accent-green-600"
              />
              <span className="ml-3 text-sm font-medium text-gray-900 dark:text-white">
                Копировать весь приём пищи
              </span>
            </label>

            {/* Список продуктов */}
            <div className={`space-y-2 ${copyAll ? 'opacity-50 pointer-events-none' : ''}`}>
              {rows.map((entry) => {
                const isSelected = copyAll || selectedEntryIds.has(entry.id);
                return (
                  <label
                    key={entry.id}
                    className={`flex items-start p-3 border border-gray-200 dark:border-gray-700 rounded-lg cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors ${
                      copyAll ? '' : 'cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      aria-label={entry.name}
                      onChange={() => handleToggleEntry(entry.id)}
                      disabled={copyAll || isSaving}
                      className="mt-1 w-4 h-4 text-green-600 focus:ring-green-500 border-gray-300 dark:border-gray-600 accent-green-600 disabled:opacity-50"
                    />
                    <div className="ml-3 flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900 dark:text-white">
                        {entry.name}
                      </p>
                      <div className="flex items-center gap-3 mt-1 text-xs text-gray-500 dark:text-gray-400">
                        <span>{entry.amount}</span>
                        <span>•</span>
                        <span>{entry.calories} ккал</span>
                        <span>•</span>
                        <span>Б: {entry.protein}</span>
                        <span>Ж: {entry.fat}</span>
                        <span>У: {entry.carbs}</span>
                      </div>
                      {entry.note && (
                        <p className="text-xs text-gray-600 dark:text-gray-400 mt-1 italic line-clamp-1">
                          {entry.note}
                        </p>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>

            {/* Информация о количестве выбранных продуктов */}
            {!copyAll && (
              <div className="mt-3 p-2 bg-gray-50 dark:bg-gray-900 rounded-lg">
                <p className="text-xs text-gray-600 dark:text-gray-400">
                  Выбрано: {selection.length} из {rows.length} {rows.length === 1 ? 'продукта' : 'продуктов'}
                </p>
              </div>
            )}
          </div>
        </div>

        {(error || sameMeal) && (
          <p role="alert" className="px-4 pb-3 text-sm text-red-600 dark:text-red-400">
            {error || 'Выберите другой приём пищи или дату.'}
          </p>
        )}
        {/* Footer buttons */}
        <div className="p-4 border-t border-gray-200 dark:border-gray-700 flex gap-3">
          <button
            onClick={onClose}
            disabled={isSaving}
            className="flex-1 py-3 px-4 rounded-lg border-2 border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white font-medium hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
          >
            Отмена
          </button>
          <button
            onClick={handleCopy}
            disabled={!canCopy || isSaving}
            className="flex-1 py-3 px-4 rounded-lg bg-green-600 text-white font-medium hover:bg-green-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isSaving ? 'Копируем…' : 'Копировать'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default CopyMealModal;

