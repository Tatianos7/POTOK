import { useEffect, useRef, useState } from 'react';
import { createNativeManualFoodLabelsV1, type NativeManualFoodLabelV1, type ReuseNativeManualFoodLabelV1 } from '../services/nativeManualFoodLabelsV1';
import { nativeManualFoodStagingTransport } from '../services/nativeManualFoodStaging';
import { createNativeManualFoodSnapshotV1 } from '../utils/nativeManualFoodSnapshotV1';
import { formatNativeDiaryNumber as fmt } from './NativeManualDiaryEditor';

type Meal = ReuseNativeManualFoodLabelV1['mealType'];
const mealNames: Record<Meal, string> = { breakfast: 'Завтрак', lunch: 'Обед', dinner: 'Ужин', snack: 'Перекус' };
const id = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const storageKey = (owner: string, day: string, barcode?: string) => `potok:label-reuse:v1:${owner}:${day}${barcode ? ':' + barcode : ''}`;
function restore(owner: string, day: string, barcode?: string): ReuseNativeManualFoodLabelV1 | null {
  try {
    const raw = sessionStorage.getItem(storageKey(owner, day, barcode));
    if (!raw || raw.length > 1000) return null;
    const { sent, request } = JSON.parse(raw);
    if (!request || !Number.isFinite(sent) || Date.now() - sent > 86_400_000 || sent > Date.now() ||
        request.date !== day || !Object.prototype.hasOwnProperty.call(mealNames, request.mealType) ||
        typeof request.labelId !== 'string' || !id.test(request.labelId) ||
        typeof request.entryId !== 'string' || !id.test(request.entryId) ||
        typeof request.amount !== 'string' || !/^(0|[1-9][0-9]{0,8})\.[0-9]{3}$/.test(request.amount) ||
        Number(request.amount) <= 0 || typeof request.timeZone !== 'string' || !request.timeZone.trim() || request.timeZone.length > 80) return null;
    return request;
  } catch { return null; }
}
function remember(owner: string, day: string, request: ReuseNativeManualFoodLabelV1, barcode?: string) {
  try { sessionStorage.setItem(storageKey(owner, day, barcode), JSON.stringify({ sent: Date.now(), request })); } catch {}
}
function clear(owner: string, day: string, entryId: string, barcode?: string) {
  try { if (restore(owner, day, barcode)?.entryId === entryId) sessionStorage.removeItem(storageKey(owner, day, barcode)); } catch {}
}

export default function NativeLabelReusePicker({ owner, day, pilot, meal, requireMeal, onSaved, initialLabel, barcode, onCancel }: {
  owner: string; day: string; pilot: boolean; meal: Meal | ''; requireMeal: () => void; onSaved: (meal: Meal) => void;
  initialLabel?: NativeManualFoodLabelV1; barcode?: string; onCancel?: () => void;
}) {
  const [labels, setLabels] = useState<readonly NativeManualFoodLabelV1[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [selection, setSelection] = useState<{label: NativeManualFoodLabelV1; meal: Meal} | null>(() => initialLabel && meal ? {label: initialLabel, meal} : null);
  const [pending, setPending] = useState(() => restore(owner, day, barcode));
  const [amount, setAmount] = useState(pending?.amount ?? (initialLabel ? (initialLabel.unit === 'ml' ? '100' : '1') : ''));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const request = useRef(0);
  const alive = useRef(false);
  const client = () => createNativeManualFoodLabelsV1(nativeManualFoodStagingTransport(owner, pilot));

  const load = async (after: string | null) => {
    const seq = ++request.current;
    setLoading(true);
    setLoadError(false);
    try {
      const result = await client().list(after);
      if (request.current !== seq) return;
      setLabels(previous => after ? [...previous, ...result.labels] : result.labels);
      setCursor(result.nextAfterId);
    } catch { if (request.current === seq) setLoadError(true); }
    finally { if (request.current === seq) setLoading(false); }
  };
  useEffect(() => {
    alive.current = true;
    if (!initialLabel) void load(null);
    return () => { alive.current = false; request.current++; };
  }, [owner, day, pilot, initialLabel]);

  const preview = selection && (!pending || pending.labelId === selection.label.id) && createNativeManualFoodSnapshotV1({
    ownerId: owner, foodId: selection.label.id, basis: selection.label.basis, perBasis: selection.label.perBasis,
  }, { unit: selection.label.unit, amount });
  const save = async () => {
    if (lock.current) return;
    if (initialLabel && pending && pending.labelId !== initialLabel.id) { setError('Сохранённый продукт изменился. Откройте дневник и проверьте предыдущую запись.'); return; }
    if (!pending && (!selection || !preview)) {
      setError('Введите количество больше нуля. Можно использовать запятую, до трёх знаков после неё.');
      return;
    }
    const input = pending ?? (selection && preview ? {
      labelId: selection.label.id, entryId: crypto.randomUUID(), date: day, mealType: selection.meal,
      amount: preview.amount, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    } : null);
    if (!input) return;
    lock.current = true;
    setBusy(true);
    setError('');
    if (!pending) remember(owner, day, input, barcode);
    setPending(input);
    try {
      await client().reuse(input);
      clear(owner, day, input.entryId, barcode);
      if (alive.current) onSaved(input.mealType);
    } catch (issue) {
      const code = (issue as {code?: string})?.code;
      if (!alive.current) return;
      if (code === '22023' || code === 'P0002') {
        clear(owner, day, input.entryId, barcode);
        setPending(null);
        setError(code === '22023' ? 'Проверьте количество и дату.' : 'Сохранённый продукт недоступен. Выберите другой.');
        if (code === 'P0002') { if (onCancel) onCancel(); else { setSelection(null); void load(null); } }
      } else {
        setError('Не удалось подтвердить добавление. Повторите сохранение: дубля не будет.');
      }
    } finally { lock.current = false; if (alive.current) setBusy(false); }
  };

  if (selection || pending) return <section className="space-y-2 rounded-xl border border-gray-200 p-3" aria-label="Добавить сохранённый продукт">
    <h5 className="text-sm font-semibold">{selection?.label.name ?? 'Незавершённое добавление'}</h5>
    <p className="text-xs text-gray-600">{mealNames[pending?.mealType ?? selection!.meal]}</p>
    {selection && <label className="block text-xs">
      {selection.label.unit === 'ml' ? 'Объём (мл)' : 'Количество порций'}
      <input aria-label="Количество сохранённого продукта" value={amount} inputMode="decimal" autoFocus
        className="mt-1 w-full rounded-lg border px-3 py-2" disabled={busy || !!pending}
        onChange={event => { setAmount(event.target.value); setError(''); }} />
    </label>}
    {preview && <p className="text-xs" aria-label="КБЖУ сохранённого продукта">
      {fmt(preview.totals.calories)} ккал · Б {fmt(preview.totals.protein)} г · Ж {fmt(preview.totals.fat)} г · У {fmt(preview.totals.carbs)} г
    </p>}
    {!selection && pending && <p className="text-xs">Можно завершить добавление без дубля.</p>}
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    <div className="flex justify-end gap-3">
      {!pending && <button type="button" className="min-h-10 text-xs" onClick={() => {if(onCancel) onCancel(); else {setSelection(null);setError('');}}}>Отмена</button>}
      <button type="button" disabled={busy} className="min-h-10 rounded-lg bg-gray-900 px-4 text-xs text-white disabled:opacity-50"
        onClick={() => void save()}>{pending ? 'Повторить сохранение' : 'Добавить в дневник'}</button>
    </div>
  </section>;

  // Older manual entries could create identical label cards. Collapse only
  // identical labels for selection; never merge their stored diary rows or IDs.
  const seen = new Set<string>();
  const distinct = labels.filter(label => {
    const key = JSON.stringify([label.name, label.brand, label.basis, label.perBasis]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return <section aria-label="Свои продукты в мл и порциях" className="space-y-2">
    <h5 className="text-xs font-semibold">В миллилитрах и порциях</h5>
    {distinct.map(label => <button key={label.id} type="button" className="block w-full rounded-xl border border-gray-200 p-3 text-left"
      onClick={() => {if (!meal) {requireMeal();return;} setSelection({label,meal}); setAmount(label.unit === 'ml' ? '100' : '1'); setError('');}}>
      <span className="block text-xs font-semibold">{label.name}{label.brand ? ` · ${label.brand}` : ''}</span>
      <span className="block text-xs text-gray-600">{fmt(label.perBasis.calories)} ккал / {label.unit === 'ml' ? '100 мл' : '1 порция'}</span>
      <span className="text-xs text-gray-600">Б {fmt(label.perBasis.protein)} г · Ж {fmt(label.perBasis.fat)} г · У {fmt(label.perBasis.carbs)} г</span>
    </button>)}
    {loading && <p role="status" className="text-xs">Загружаем сохранённые продукты…</p>}
    {loadError && <p className="text-xs text-red-700">Не удалось загрузить весь список. <button type="button" className="underline" onClick={() => void load(cursor)}>Повторить</button></p>}
    {!loading && !loadError && !labels.length && <p className="text-xs text-gray-600">Нет сохранённых продуктов в мл и порциях.</p>}
    {!loading && !loadError && cursor && <button type="button" className="min-h-10 text-xs underline" onClick={() => void load(cursor)}>Показать ещё</button>}
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
  </section>;
}
