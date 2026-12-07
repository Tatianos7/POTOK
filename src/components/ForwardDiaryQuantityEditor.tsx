import { useId, useRef, useState } from 'react';
import { normalizeForwardQuantity, type FreeDiaryForwardRow } from '../services/freeDiaryForwardCopyV1';

type PendingEdit = { amount: string; operationId: string };

export default function ForwardDiaryQuantityEditor({ row, onSave, onClose }: {
  row: FreeDiaryForwardRow;
  onSave: (edit: PendingEdit) => Promise<void>;
  onClose: () => void;
}) {
  const title = useId();
  const [amount, setAmount] = useState(new Intl.NumberFormat('ru-RU', {
    useGrouping: false, maximumFractionDigits: 8,
  }).format(row.amount));
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef<PendingEdit | null>(null);
  const lock = useRef(false);

  const save = async () => {
    if (lock.current || stale) return;
    const value = normalizeForwardQuantity(amount);
    if (!value) {
      setError('Введите количество больше нуля. Можно использовать запятую.');
      return;
    }
    if (!pending.current && Number(value) === row.amount) { onClose(); return; }
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      pending.current ??= { amount: value, operationId: crypto.randomUUID() };
      await onSave(pending.current);
    } catch (failure) {
      const code = (failure as { code?: string } | null)?.code;
      if (code === '40001' || code === 'P0002' || code === '23505') {
        setStale(true);
        setError('Запись уже изменилась. Закройте окно, чтобы обновить день.');
      } else if (code === '22023') {
        pending.current = null;
        setUncertain(false);
        setError('Не удалось пересчитать это количество. Проверьте значение.');
      } else {
        setUncertain(true);
        setError('Не удалось подтвердить сохранение. Повторите: порция не продублируется.');
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 sm:items-center">
    <form role="dialog" aria-modal="true" aria-labelledby={title} onSubmit={(event) => {
      event.preventDefault();
      void save();
    }} className="w-full max-w-md rounded-t-2xl bg-white p-5 text-gray-900 shadow-lg sm:rounded-2xl dark:bg-gray-800 dark:text-white">
      <h2 id={title} className="font-semibold">{row.name} · План</h2>
      <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">Изменится только порция в плане на этот день.</p>
      <label className="my-4 block text-sm">
        Количество в плане ({row.unit})
        <input autoFocus aria-label="Количество в плане" inputMode="decimal" value={amount}
          disabled={busy || stale || uncertain} onChange={(event) => { setAmount(event.target.value); setError(''); }}
          className="mt-1 w-full rounded-xl border border-gray-300 p-3 dark:border-gray-600 dark:bg-gray-900" />
      </label>
      {error && <p className="mt-2 text-sm text-red-600 dark:text-red-400" role="alert">{error}</p>}
      <div className="mt-4 flex justify-end gap-3 text-sm">
        <button type="button" disabled={busy} className="min-h-10 px-2" onClick={onClose}>Закрыть</button>
        <button type="submit" disabled={busy || stale}
          className="min-h-10 rounded-xl bg-gray-900 px-4 font-medium text-white disabled:opacity-50 dark:bg-white dark:text-gray-900">
          {uncertain ? 'Повторить сохранение' : 'Сохранить'}
        </button>
      </div>
    </form>
  </div>;
}
