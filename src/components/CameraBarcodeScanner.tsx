import { useEffect, useRef, useState, useId } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { X, Loader2 } from 'lucide-react';
import { requestContinuousBarcodeFocus, validProductBarcode } from '../utils/productBarcode';

interface CameraBarcodeScannerProps {
  onScan: (barcode: string) => void;
  onClose: () => void;
}

const CameraBarcodeScanner = ({ onScan, onClose }: CameraBarcodeScannerProps) => {
  const readerId = 'barcode-reader-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const callbacks = useRef({ onScan, onClose });
  callbacks.current = { onScan, onClose };
  const cancel = useRef<() => void>(()=>undefined);
  const [isScanning, setIsScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let accepted = false;
    let scanner: Html5Qrcode | undefined;
    let started: Promise<null> | undefined;
    let closing: Promise<void> | undefined;
    const stop = () => closing ??= (async () => {
      try { await started; } catch { /* start failed */ }
      if (!scanner) return;
      try { if (scanner.isScanning) await scanner.stop(); } catch { /* closed */ }
      try { scanner.clear(); } catch { /* already removed */ }
    })();
    cancel.current = () => { active=false; void stop(); };
    // Delay startup until the mounted element is stable (StrictMode's first
    // effect is immediately cleaned up); never restart on callback renders.
    const timer = setTimeout(() => {
      if (!active) return;
      try {
        scanner = new Html5Qrcode(readerId, {
          formatsToSupport: [Html5QrcodeSupportedFormats.EAN_13, Html5QrcodeSupportedFormats.EAN_8,
            Html5QrcodeSupportedFormats.UPC_A, Html5QrcodeSupportedFormats.ITF],
          // Android WebView BarcodeDetector support is inconsistent. Use the
          // bundled decoder; scanning remains local/offline.
          useBarCodeDetectorIfSupported: false, verbose:false,
        });
        started = scanner.start({ facingMode: 'environment' }, {
          fps: 12, qrbox: (width,height)=>({width:Math.floor(width*.9),height:Math.floor(Math.min(height*.7,width*.6))}),
        }, decoded => {
          const code = validProductBarcode(decoded);
          if (!active || accepted || !code) return;
          accepted = true;
          // Do not await start() synchronously from its decode callback.
          void stop().then(() => { if (active) callbacks.current.onScan(code); });
        }, () => {});
        void started.then(() => {
          if (active && !accepted && scanner) {
            setIsScanning(true);
            setError(null);
            void requestContinuousBarcodeFocus(scanner);
          } else void stop();
        }, () => { if (active) { setError('Не удалось открыть камеру. Проверьте разрешения или введите код вручную.'); setIsScanning(false); } });
      } catch {
        if (active) setError('Не удалось открыть камеру. Введите код вручную.');
      }
    },0);
    return () => { active=false; clearTimeout(timer); void stop(); };
  }, [readerId]);

  const handleStop = () => { cancel.current(); callbacks.current.onClose(); };

  return (
    <div className="fixed inset-0 z-50 bg-black">
      {/* Header */}
      <div className="absolute top-0 left-0 right-0 z-10 bg-black bg-opacity-50 px-4 py-4 flex items-center justify-between">
        <h3 className="text-lg font-semibold text-white">
          Сканирование штрих-кода
        </h3>
        <button
          aria-label="Закрыть камеру"
          onClick={handleStop}
          className="p-2 hover:bg-white hover:bg-opacity-20 rounded-lg transition-colors"
        >
          <X className="w-6 h-6 text-white" />
        </button>
      </div>

      {/* Scanner */}
      <div className="w-full h-full flex items-center justify-center">
        <div id={readerId} className="w-full h-full"></div>
      </div>

      {/* Instructions */}
      <div className="absolute bottom-0 left-0 right-0 z-10 bg-black bg-opacity-75 px-4 py-6">
        {error ? (
          <div className="text-center">
            <p className="text-red-400 mb-3">{error}</p>
            <button
              onClick={handleStop}
              className="px-6 py-3 rounded-lg bg-white text-black font-semibold hover:bg-gray-200 transition-colors"
            >
              Ввести код вручную
            </button>
          </div>
        ) : (
          <div className="text-center text-white">
            {isScanning ? (
              <>
                <p className="text-lg font-semibold mb-2">Наведите камеру на штрих-код</p>
                <p className="text-sm text-gray-300">Держите код в рамке и немного отодвиньте телефон, если изображение размыто.</p>
              </>
            ) : (
              <div className="flex items-center justify-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin" />
                <p className="text-sm">Инициализация камеры...</p>
              </div>
            )}
            <button type="button" onClick={handleStop} className="mt-3 min-h-11 rounded-lg border border-white px-4 py-2 text-sm font-semibold text-white">
              Ввести код вручную
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default CameraBarcodeScanner;

