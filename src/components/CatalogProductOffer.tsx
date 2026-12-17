import { useRef, useState } from 'react';
import { clearCatalogProductOffer, readCatalogProductOffer, submitCatalogProductOffer } from '../services/catalogProductOffer';

export default function CatalogProductOffer({ owner, offerKey }: { owner: string; offerKey: unknown }) {
  const offer = readCatalogProductOffer(owner, offerKey);
  const [expanded, setExpanded] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(false);
  const inFlight = useRef(false);
  if (dismissed) return null;
  if (submitted) return <p role="status" className="mb-3 text-sm">Отправлено на проверку. Твой продукт остался в личной базе.</p>;
  if (!offer) return null;
  const { product } = offer;
  const units = { grams: '100 г', PER_100_ML: '100 мл', PER_PORTION: 'порцию' };
  const submit = async () => {
    if (!expanded || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setError(false);
    try {
      await submitCatalogProductOffer(offer);
      setSubmitted(true);
    } catch {
      setError(true);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };
  return <section aria-label="Предложение для каталога" className="mb-3 rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-700">
    <p>Продукт сохранён в твоей личной базе.</p>
    {!expanded ? <div className="flex flex-wrap gap-x-4">
      <button type="button" className="min-h-11 font-medium underline" onClick={() => setExpanded(true)}>Сообщить о продукте</button>
      <button type="button" className="min-h-11" onClick={() => { clearCatalogProductOffer(); setDismissed(true); }}>Не сейчас</button>
    </div> : <>
      <p>На проверку отправятся только эти данные. Фото, дневник и данные аккаунта не попадут в предложение.</p>
      <ul className="mt-2 list-inside list-disc">
        <li>Название: {product.name}</li>
        {product.brand && <li>Бренд: {product.brand}</li>}
        {product.barcode && <li>Штрихкод: {product.barcode}</li>}
        <li>На {units[product.basis]}: {product.calories} ккал, белки {product.protein} г, жиры {product.fat} г, углеводы {product.carbs} г</li>
      </ul>
      <p className="mt-2">Карточка не появится в общем каталоге без проверки.</p>
      {error && <p role="alert">Отправка не подтверждена. Твой продукт уже сохранён.</p>}
      <div className="flex flex-wrap gap-x-4">
        <button type="button" disabled={sending} className="min-h-11 font-medium underline" onClick={() => void submit()}>
          {sending ? 'Отправляем…' : 'Отправить на проверку'}
        </button>
        <button type="button" disabled={sending} className="min-h-11" onClick={() => { clearCatalogProductOffer(); setDismissed(true); }}>Отмена</button>
      </div>
    </>}
  </section>;
}
