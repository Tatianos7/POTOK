import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { AdminOffer } from '../services/adminWorkspaceService';

const fields = [
  ['calories', 'Калории, ккал'], ['protein', 'Белки, г'], ['fat', 'Жиры, г'], ['carbs', 'Углеводы, г'],
] as const;
type Nutrient = typeof fields[number][0];
type Product = AdminOffer['product'];
const input = 'mt-1 min-h-11 w-full rounded-lg border border-slate-400 bg-white px-3 text-base dark:border-slate-500 dark:bg-slate-900';
const action = 'min-h-11 rounded-xl border border-slate-400 px-4 font-medium disabled:opacity-50';

export default function AdminOfferEditDialog({ offer, busy, error, onDismiss, onSave }: {
  offer: AdminOffer; busy: boolean; error?: string; onDismiss: () => void; onSave: (product: Product) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [values, setValues] = useState({
    name: offer.product.name, brand: offer.product.brand ?? '', barcode: offer.product.barcode ?? '',
    calories: String(offer.product.calories), protein: String(offer.product.protein),
    fat: String(offer.product.fat), carbs: String(offer.product.carbs),
  });
  const [basis, setBasis] = useState<Product['basis']>(offer.product.basis);
  const [invalid, setInvalid] = useState('');
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal(); }, []);

  const set = (key: keyof typeof values, value: string) => {
    setValues(d => ({ ...d, [key]: value })); setInvalid('');
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    if (!values.name.trim()) return setInvalid('Введите название продукта.');
    const barcode = values.barcode.trim();
    if (barcode && !/^\d{8,14}$/.test(barcode)) return setInvalid('Штрихкод: введите от 8 до 14 цифр или оставьте поле пустым.');
    const numbers: Partial<Record<Nutrient, number>> = {};
    for (const [field, label] of fields) {
      const value = values[field].trim().replace(',', '.');
      const n = Number(value);
      if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value) || !Number.isFinite(n) || n < 0 || n > 999999.99) {
        return setInvalid(`Проверьте поле «${label}»: нужно число не меньше нуля.`);
      }
      numbers[field] = n;
    }
    onSave({ name: values.name.trim(), brand: values.brand.trim() || null, barcode: barcode || null, basis,
      ...(numbers as Record<Nutrient, number>) });
  };
  return <dialog ref={ref} aria-labelledby="edit-offer-title"
    onCancel={event => { event.preventDefault(); if (!busy) onDismiss(); }}
    className="max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-2xl bg-white p-4 text-slate-900 backdrop:bg-slate-900/50 dark:bg-slate-800 dark:text-slate-100 sm:p-5">
    <h3 id="edit-offer-title" className="text-xl font-semibold">Исправить заявку</h3>
    <p className="mt-2 text-sm">Сверьте с этикеткой. Сохранение не публикует продукт и не меняет личную карточку пользователя.</p>
    <form className="mt-4" onSubmit={submit}>
      <fieldset className="grid gap-3" disabled={busy}>
        <label className="text-sm">Название<input autoFocus className={input} value={values.name} maxLength={200} required onChange={e => set('name', e.target.value)} /></label>
        <label className="text-sm">Бренд<input className={input} value={values.brand} maxLength={120} onChange={e => set('brand', e.target.value)} /></label>
        <label className="text-sm">Штрихкод<input className={input} value={values.barcode} inputMode="numeric" maxLength={14} onChange={e => set('barcode', e.target.value)} /></label>
        <label className="text-sm">Значения с этикетки<select className={input} value={basis} onChange={e => setBasis(e.target.value as Product['basis'])}>
          <option value="grams">На 100 г</option><option value="PER_100_ML">На 100 мл</option><option value="PER_PORTION">На порцию</option>
        </select></label>
        {basis !== offer.product.basis && <p className="text-sm" role="status">При смене единицы числа не пересчитываются. Введите значения с этикетки для выбранной единицы.</p>}
        <div className="grid grid-cols-2 gap-3">{fields.map(([key, label]) => <label key={key} className="min-w-0 text-sm">{label}
          <input className={input} value={values[key]} inputMode="decimal" maxLength={16} required onChange={e => set(key, e.target.value)} />
        </label>)}</div>
      </fieldset>
      {(invalid || error) && <p role="alert" className="mt-3 text-sm text-red-700 dark:text-red-300">{invalid || error}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className={action} disabled={busy} onClick={onDismiss}>Отмена</button>
        <button type="submit" className={action + ' bg-teal-800 text-white'} disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить исправление'}</button>
      </div>
    </form>
  </dialog>;
}
