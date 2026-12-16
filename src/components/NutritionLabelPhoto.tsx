import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, Image } from 'lucide-react';
import type { LabelBasis, ParsedNutritionLabel } from '../utils/nutritionLabelOcr';

const units: Record<LabelBasis, string> = { grams: '100 г', PER_100_ML: '100 мл', PER_PORTION: 'порцию' };
const labels = { calories: 'Ккал', protein: 'Белки', fat: 'Жиры', carbs: 'Углеводы' } as const;

export default function NutritionLabelPhoto({ preferred, supportsNativeBasis, onApply }: {
  preferred: boolean;
  supportsNativeBasis: boolean;
  onApply: (result: ParsedNutritionLabel & { basis: LabelBasis }) => void;
}) {
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<ParsedNutritionLabel | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => () => { request.current?.abort(); request.current = null; }, []);

  const analyze = async (file: File) => {
    request.current?.abort();
    const active = new AbortController();
    request.current = active;
    setBusy(true);
    setDraft(null);
    setMessage('');
    const timeout = window.setTimeout(() => {
      active.abort();
      if (request.current !== active) return;
      request.current = null;
      setBusy(false);
      setMessage('Не успели прочитать этикетку. Попробуйте другое фото или введите КБЖУ вручную.');
    }, 40_000);
    try {
      const { recognizeNutritionLabel } = await import('../services/recognizeNutritionLabel');
      const result = await recognizeNutritionLabel(file, active.signal);
      if (request.current !== active || active.signal.aborted) return;
      if (!result.basis || !Object.keys(result.fields).length) {
        setMessage('Не удалось уверенно прочитать цифры и единицу. Снимите крупнее строку КБЖУ или таблицу вместе с единицей либо введите данные вручную.');
      } else {
        setDraft(result);
      }
    } catch (error) {
      if (request.current === active && !active.signal.aborted) {
        setMessage(error instanceof Error && error.message === 'label_file_invalid'
          ? 'Выберите фото JPG, PNG или WebP размером до 15 МБ.'
          : 'Фото не удалось прочитать. Можно повторить или ввести данные вручную.');
      }
    } finally {
      clearTimeout(timeout);
      if (request.current === active) { request.current = null; setBusy(false); }
    }
  };

  const handlePhotoChoice = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file) void analyze(file);
  };

  const basis = draft?.basis;
  return <section aria-label="КБЖУ с этикетки" className="space-y-2 rounded-xl border border-gray-300 p-3 dark:border-gray-700">
    <input ref={cameraInput} hidden type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
      onChange={handlePhotoChoice} />
    <input ref={galleryInput} hidden type="file" accept="image/jpeg,image/png,image/webp"
      onChange={handlePhotoChoice} />
    <div className="flex flex-wrap gap-x-4">
      <button type="button" className="flex min-h-11 items-center gap-2 font-semibold underline" disabled={busy}
        onClick={() => cameraInput.current?.click()}><Camera size={18} aria-hidden />Сфотографировать этикетку</button>
      <button type="button" className="flex min-h-11 items-center gap-2 font-semibold underline" disabled={busy}
        onClick={() => galleryInput.current?.click()}><Image size={18} aria-hidden />Выбрать из галереи</button>
    </div>
    <p className="text-sm text-gray-600 dark:text-gray-300">{preferred
      ? 'Снимите крупно текст или одну колонку с КБЖУ и единицей. Фото не отправляется с устройства.'
      : 'Фото обработается на устройстве. Проверьте цифры перед сохранением.'}</p>
    {busy && <p role="status">Читаем этикетку…</p>}
    {message && <p role="status">{message}</p>}
    {draft && basis && <>
      <p className="font-medium">Черновик с фото: на {units[basis]}</p>
      <dl className="grid grid-cols-2 gap-1">{Object.entries(labels).map(([field, label]) => (
        <div key={field}><dt>{label}</dt><dd>{draft.fields[field as keyof typeof labels] ?? 'Не прочитано'}</dd></div>
      ))}</dl>
      {basis !== 'grams' && !supportsNativeBasis
        ? <p role="status">В этом режиме нельзя сохранить КБЖУ на {units[basis]}. Не переносите эти цифры в поля на 100 г.</p>
        : <button type="button" className="min-h-11 font-semibold underline" onClick={() => {
          onApply({ ...draft, basis });
          setDraft(null);
          setMessage('Проверьте КБЖУ и заполните пропуски перед сохранением.');
        }}>Подставить в форму</button>}
    </>}
  </section>;
}
