import { useEffect, useId, useRef, useState } from 'react';
import { clearCatalogProductOffer, readCatalogProductOffer, submitCatalogProductOffer } from '../services/catalogProductOffer';

export default function CatalogProductOffer({ owner, offerKey, onFinish, savedOnly = false }: {
  owner: string; offerKey: string; onFinish: (submitted: boolean) => void; savedOnly?: boolean;
}) {
  const title = useId();
  const description = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const inFlight = useRef<AbortController | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => {
      inFlight.current?.abort();
      inFlight.current = null;
      if (element?.open) element.close();
    };
  }, []);
  const later = () => {
    const sendingAttempt = inFlight.current;
    inFlight.current = null;
    sendingAttempt?.abort();
    if (readCatalogProductOffer(owner, offerKey)) clearCatalogProductOffer();
    onFinish(false);
  };
  const submit = async () => {
    if (inFlight.current) return;
    const offer = readCatalogProductOffer(owner, offerKey);
    if (!offer) { setError(true); return; }
    const attempt = new AbortController();
    inFlight.current = attempt;
    setSending(true);
    setError(false);
    try {
      await submitCatalogProductOffer(offer, attempt.signal);
    } catch {
      if (inFlight.current !== attempt) return;
      inFlight.current = null;
      setSending(false);
      setError(true);
      return;
    }
    if (inFlight.current === attempt) {
      inFlight.current = null;
      onFinish(true);
    }
  };
  return <dialog ref={dialog} aria-labelledby={title} aria-describedby={description}
    onCancel={(event) => { event.preventDefault(); later(); }}
    className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl bg-white p-5 text-gray-900 shadow-xl backdrop:bg-black/50 dark:bg-gray-800 dark:text-white">
    <h2 id={title} className="text-lg font-semibold">Продукт сохранён</h2>
    {savedOnly && <p className="mt-2 text-sm text-green-700 dark:text-green-300">Сохранён в «Мои продукты», в дневник не добавлен.</p>}
    <p id={description} className="mt-2 text-sm leading-relaxed">
      Передать название, бренд, штрихкод и КБЖУ на проверку для общего каталога? Фото и данные аккаунта не отправляются.
    </p>
    {error && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">Отправка не подтверждена. Твой продукт уже сохранён.</p>}
    <div className="mt-4 flex flex-wrap justify-end gap-2">
      <button type="button" autoFocus className="min-h-11 rounded-lg px-4 font-medium" onClick={later}>{sending ? (savedOnly ? 'Закрыть' : 'В дневник') : 'Потом'}</button>
      <button type="button" disabled={sending} className="min-h-11 rounded-lg bg-blue-700 px-4 font-medium text-white disabled:opacity-60" onClick={() => void submit()}>
        {sending ? 'Отправляем…' : 'Передать в базу'}
      </button>
    </div>
  </dialog>;
}
