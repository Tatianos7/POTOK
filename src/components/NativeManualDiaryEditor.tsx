import { useRef, useState } from 'react';
import { resizeNativeManualFoodSnapshotV1 } from '../utils/nativeManualFoodSnapshotV1';
import type { NativeManualDiaryRowV1 } from '../services/nativeManualFoodDiaryV1';
import { ProductIdentity } from './ProductLabelDetails';

export function formatNativeDiaryNumber(value: string) {
  return new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 }).format(Number(value));
}

export default function NativeManualDiaryEditor({ row, onChange, onDelete, onClose }: {
  row: NativeManualDiaryRowV1;
  onChange: (amount: string) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState(formatNativeDiaryNumber(row.snapshot.amount).replace(/\s/g, ''));
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const unit = row.snapshot.unit;
  const preview = resizeNativeManualFoodSnapshotV1(row.snapshot, { unit, amount });
  const action = async (remove: boolean) => {
    if (lock.current || stale) return;
    if (!remove && !preview) {
      setError('Введите количество больше нуля. Допустимо до трёх знаков после запятой.');
      return;
    }
    setError(''); setBusy(true); lock.current = true;
    try {
      if (remove) await onDelete(); else await onChange(amount);
    } catch (issue) {
      const code = (issue as { code?: string } | null)?.code;
      if (code === '40001' || code === 'P0002') {
        setStale(true);
        setError('Запись уже изменилась. Закройте окно и откройте запись снова.');
      } else {
        setError('Не удалось подтвердить изменение. Проверьте соединение и повторите.');
      }
    } finally {
      lock.current = false; setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 sm:items-center">
      <section role="dialog" aria-modal="true" aria-labelledby="native-diary-title"
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-2xl bg-white p-5 text-gray-900 shadow-lg sm:rounded-2xl dark:bg-gray-800 dark:text-white">
        <h2 id="native-diary-title"><ProductIdentity name={row.name} brand={row.brand} showBarcode={false} nameClassName="text-base font-semibold" /></h2>
        <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">
          {unit === 'ml' ? 'КБЖУ по этикетке на 100 мл' : 'КБЖУ по этикетке на одну порцию'}
        </p>
        <label className="my-4 block text-sm">
          {unit === 'ml' ? 'Объём (мл)' : 'Количество порций'}
          <input autoFocus aria-label="Новое количество" value={amount} inputMode="decimal" disabled={busy || stale}
            onChange={(event) => { setAmount(event.target.value); setError(''); }}
            className="mt-1 w-full rounded-xl border border-gray-300 p-3 dark:border-gray-600 dark:bg-gray-900" />
        </label>
        {preview && <p className="text-sm" aria-label="КБЖУ записи">
          {formatNativeDiaryNumber(preview.totals.calories)} ккал · Б {formatNativeDiaryNumber(preview.totals.protein)} г ·
          Ж {formatNativeDiaryNumber(preview.totals.fat)} г · У {formatNativeDiaryNumber(preview.totals.carbs)} г
        </p>}
        {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
          <button type="button" disabled={busy || stale} className="min-h-10 text-red-700 dark:text-red-400"
            onClick={() => deleteConfirm ? void action(true) : setDeleteConfirm(true)}>
            {deleteConfirm ? 'Подтвердить удаление' : 'Удалить запись'}
          </button>
          <div className="flex gap-2">
            <button type="button" disabled={busy} className="min-h-10 px-2" onClick={onClose}>Закрыть</button>
            <button type="button" disabled={busy || stale || deleteConfirm} onClick={() => void action(false)}
              className="min-h-10 rounded-xl bg-gray-900 px-4 font-medium text-white disabled:opacity-50 dark:bg-white dark:text-gray-900">
              Сохранить
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
