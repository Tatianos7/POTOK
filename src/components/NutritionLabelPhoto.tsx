import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Camera, Image } from 'lucide-react';
import type { LabelBasis, ParsedNutritionLabel } from '../utils/nutritionLabelOcr';
import { labelDiagnosticCodes, labelDiagnosticEnabled, labelDiagnosticSummary, type LabelDiagnosticCode, type LabelTrace } from '../services/nutritionLabelDiagnostics';

declare const __LABEL_DIAGNOSTIC_BUILD__: string;
const diagnosticsBuild = typeof __LABEL_DIAGNOSTIC_BUILD__ === 'string' ? __LABEL_DIAGNOSTIC_BUILD__ : 'OCR-D1';

const labelCamera = registerPlugin<{
  capture(): Promise<{ status: 'cancelled' } | { status: 'captured'; jpegBase64: string }>
}>('NutritionLabelCamera');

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
  const captureRequest = useRef<object | null>(null);
  const [capturing, setCapturing] = useState(false);
  const nativeAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<ParsedNutritionLabel | null>(null);
  const [message, setMessage] = useState('');
  const [diagnostics, setDiagnostics] = useState<{ stages: LabelDiagnosticCode[]; missing: string[] } | null>(null);
  const diagnosticsEnabled = labelDiagnosticEnabled(import.meta.env.MODE, import.meta.env.VITE_POTOK_STAGING_PREVIEW, window.location.search);
  useEffect(() => () => { request.current?.abort(); request.current = null; captureRequest.current = null; }, []);

  const analyze = async (file: File) => {
    request.current?.abort();
    const active = new AbortController();
    request.current = active;
    setBusy(true);
    setDraft(null);
    setMessage('');
    setDiagnostics(null);
    const stages: LabelDiagnosticCode[] = [];
    const trace: LabelTrace | undefined = diagnosticsEnabled ? code => {
      if (!active.signal.aborted && request.current === active) stages.push(code);
    } : undefined;
    const finishTrace = (outcome: LabelDiagnosticCode, missing: string[] = []) => {
      if (diagnosticsEnabled) setDiagnostics({ stages: [...stages, outcome], missing });
    };
    trace?.('LOAD');
    const timeout = window.setTimeout(() => {
      active.abort();
      if (request.current !== active) return;
      request.current = null;
      setBusy(false);
      finishTrace('TIMEOUT');
      setMessage('Не успели прочитать этикетку. Попробуйте другое фото или введите КБЖУ вручную.');
    }, 40_000);
    try {
      const { recognizeNutritionLabel } = await import('../services/recognizeNutritionLabel');
      const result = await recognizeNutritionLabel(file, active.signal, trace);
      if (request.current !== active || active.signal.aborted) return;
      if (diagnosticsEnabled) {
        const { outcome, missing } = labelDiagnosticSummary(result);
        finishTrace(outcome, missing);
      }
      if (!result.basis || !Object.keys(result.fields).length) {
        setMessage('Не удалось уверенно прочитать цифры и единицу. Снимите крупнее строку КБЖУ или таблицу вместе с единицей либо введите данные вручную.');
      } else {
        setDraft(result);
      }
    } catch (error) {
      if (request.current === active && !active.signal.aborted) {
        const invalid = error instanceof Error && error.message === 'label_file_invalid';
        finishTrace(invalid ? 'INVALID_FILE' : 'ERROR');
        setMessage(invalid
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

  const takePhoto = async () => {
    if (!nativeAndroid) { cameraInput.current?.click(); return; }
    if (captureRequest.current || request.current) return;
    const pending = {};
    captureRequest.current = pending;
    setCapturing(true);
    setMessage('');
    try {
      const result = await labelCamera.capture();
      if (captureRequest.current !== pending || result.status === 'cancelled') return;
      const decoded = atob(result.jpegBase64);
      const bytes = Uint8Array.from(decoded, char => char.charCodeAt(0));
      void analyze(new File([bytes], 'label.jpg', { type: 'image/jpeg' }));
    } catch (error) {
      if (captureRequest.current !== pending) return;
      const code = (error as { code?: string } | null)?.code;
      setMessage(code === 'CAMERA_DENIED'
        ? 'Разрешите ПОТОКУ доступ к камере в настройках Android или выберите фото из галереи.'
        : code === 'CAMERA_SIZE'
          ? 'Фото больше 15 МБ. Снимите этикетку в меньшем разрешении или выберите фото из галереи.'
          : 'Камера недоступна. Попробуйте снова или выберите фото из галереи.');
    } finally {
      if (captureRequest.current === pending) {
        captureRequest.current = null;
        setCapturing(false);
      }
    }
  };

  const basis = draft?.basis;
  return <section aria-label="КБЖУ с этикетки" className="space-y-2 rounded-xl border border-gray-300 p-3 dark:border-gray-700">
    {!nativeAndroid && <input ref={cameraInput} hidden type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
      onChange={handlePhotoChoice} />}
    <input ref={galleryInput} hidden type="file" accept="image/jpeg,image/png,image/webp"
      onChange={handlePhotoChoice} />
    <div className="flex flex-wrap gap-x-4">
      <button type="button" className="flex min-h-11 items-center gap-2 font-semibold underline" disabled={busy || capturing}
        onClick={() => void takePhoto()}><Camera size={18} aria-hidden />Сфотографировать этикетку</button>
      <button type="button" className="flex min-h-11 items-center gap-2 font-semibold underline" disabled={busy || capturing}
        onClick={() => galleryInput.current?.click()}><Image size={18} aria-hidden />Выбрать из галереи</button>
    </div>
    <p className="text-sm text-gray-600 dark:text-gray-300">{preferred
      ? 'Снимите крупно текст или одну колонку с КБЖУ и единицей. Фото не отправляется с устройства.'
      : 'Фото обработается на устройстве. Проверьте цифры перед сохранением.'}</p>
    {busy && <p role="status">Читаем этикетку…</p>}
    {message && <p role="status">{message}</p>}
    {diagnosticsEnabled && <div aria-label="Диагностика этикетки" className="space-y-1 rounded-lg border border-gray-300 p-2 text-sm dark:border-gray-700">
      <p className="font-semibold">Диагностика этикетки · {diagnosticsBuild}</p>
      {diagnostics && <>
        <p>Код проверки: <span className="break-all">{diagnostics.stages.join(' / ')}</span></p>
        <p>{labelDiagnosticCodes[diagnostics.stages[diagnostics.stages.length - 1]]}</p>
        {diagnostics.missing.length > 0 && <p>Не прочитано: {diagnostics.missing.join(', ')}</p>}
      </>}
      <p>Фото и текст этикетки остаются на устройстве.</p>
    </div>}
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
