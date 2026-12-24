import { useEffect, useRef, useState, useId } from 'react';
import { Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { ZXingHtml5QrcodeDecoder } from 'html5-qrcode/esm/zxing-html5-qrcode-decoder';
import { X, Loader2 } from 'lucide-react';
import { barcodeCameraConstraints, nextBarcodeCamera, requestContinuousBarcodeFocus, validProductBarcode } from '../utils/productBarcode';

interface CameraBarcodeScannerProps {
  onScan: (barcode: string) => void;
  onClose: () => void;
}

// Own acquisition/playback so close/reopen cannot race an asynchronous
// permission prompt or leave a camera playing on a detached element.
// Reuse the same local bundled ZXing decoder; no camera upload/storage.
let previousCameraRelease: Promise<void> = Promise.resolve();
const formats = [Html5QrcodeSupportedFormats.EAN_13, Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A, Html5QrcodeSupportedFormats.ITF];
const silentLogger = { log() {}, warn() {}, logError() {}, logErrors() {} };
function releaseTracks(stream?: MediaStream) {
  for (const track of stream?.getTracks() ?? []) {
    try { track.stop(); } catch { /* already stopped */ }
  }
}

const CameraBarcodeScanner = ({ onScan, onClose }: CameraBarcodeScannerProps) => {
  const readerId = 'barcode-reader-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const callbacks = useRef({ onScan, onClose });
  callbacks.current = { onScan, onClose };
  const cancel = useRef<() => void>(()=>undefined);
  const [isScanning, setIsScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [aspectRatio, setAspectRatio] = useState(1);
  const [cameraId, setCameraId] = useState<string>();
  const [nextCameraId, setNextCameraId] = useState<string>();

  useEffect(() => {
    let active = true;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const previous = previousCameraRelease;
    // Keep references even if the overlay is removed during permission.
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    const decoder = new ZXingHtml5QrcodeDecoder(formats,false,silentLogger);
    let attempts = 0;
    const release = () => {
      active = false;
      clearTimeout(timer);
      releaseTracks(stream);
      if (video && stream && video.srcObject === stream) {
        video.pause();
        video.srcObject = null;
      }
      canvas.width = 0;
      canvas.height = 0;
    };

    // Wait until a prior capture is actually released before acquiring a new
    // device. A cancelled permission prompt can resolve *after* unmount; that
    // late stream is stopped immediately and no decoder is started.
    const acquired = previous.catch(()=>{}).then(async () => {
      if (!active || !video) return undefined;
      const next = await navigator.mediaDevices.getUserMedia({
        audio: false, video: barcodeCameraConstraints(cameraId),
      });
      if (!active) { releaseTracks(next); return undefined; }
      stream = next;
      return next;
    });
    const stop = () => {
      release();
      previousCameraRelease = acquired.then(()=>{ release(); },()=>{ release(); });
    };
    cancel.current = stop;

    const scan = async () => {
      if (!active || !video) return;
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        try {
          // Crop the actual camera pixels, not the screen-sized CSS preview.
          // Keep the frame shown to the user and a bounded decode canvas.
          // Alternate orientation when a horizontal search has failed.
          const sourceWidth = Math.floor(video.videoWidth * .90);
          const sourceHeight = Math.floor(video.videoHeight * .60);
          const scale = Math.min(1, 1280 / Math.max(sourceWidth,sourceHeight));
          const width = Math.max(1,Math.floor(sourceWidth*scale));
          const height = Math.max(1,Math.floor(sourceHeight*scale));
          const rotate = (attempts++ % 2) === 1;
          const canvasW = rotate ? height : width;
          const canvasH = rotate ? width : height;
          if (canvas.width !== canvasW) canvas.width=canvasW;
          if (canvas.height !== canvasH) canvas.height=canvasH;
          const ctx = canvas.getContext('2d',{willReadFrequently:true});
          if (ctx) {
            ctx.setTransform(rotate?0:1,rotate?1:0,rotate?-1:0,rotate?0:1,rotate?height:0,0);
            ctx.drawImage(video,Math.floor((video.videoWidth-sourceWidth)/2),Math.floor((video.videoHeight-sourceHeight)/2),
              sourceWidth,sourceHeight,0,0,width,height);
            const result = await decoder.decodeAsync(canvas);
            if (!active) return;
            const code = validProductBarcode(result.text);
            if (code) {
              stop();
              callbacks.current.onScan(code);
              return;
            }
          }
        } catch { /* no valid barcode in this local frame */ }
      }
      // Never overlap frame decoding. Keep the formerly working 10fps cap.
      if (active) timer = setTimeout(()=>void scan(),100);
    };

    void acquired.then(async current => {
      if (!active || !current || !video) return;
      const track = current.getVideoTracks()[0];
      if (!track) throw new Error('camera_track_missing');
      // Keep existing geometry when changing supported focus mode.
      await requestContinuousBarcodeFocus(track);
      if (!active) return;
      video.srcObject = current;
      // The library previously called play() without catching rejection. We
      // catch it here, including when a user closes during startup.
      await video.play();
      if (!active) return;
      if (video.videoWidth && video.videoHeight) setAspectRatio(video.videoWidth/video.videoHeight);
      setIsScanning(true);
      setError(null);
      void scan();
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const currentId = cameraId || track.getSettings().deviceId ||
          devices.find(device=>device.kind==='videoinput'&&device.label===track.label)?.deviceId || '';
        if (active) setNextCameraId(nextBarcodeCamera(devices,currentId));
      } catch { /* no additional camera exposed */ }
    }).catch(() => {
      if (active) {
        setError('Не удалось открыть камеру. Проверьте разрешения или введите код вручную.');
        setIsScanning(false);
        stop();
      }
    });
    return stop;
  }, [readerId,cameraId]);

  const switchCamera = () => {
    if (!nextCameraId) return;
    cancel.current();
    setNextCameraId(undefined);
    setIsScanning(false);
    setError(null);
    setCameraId(nextCameraId);
  };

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
        <div id={readerId} className="relative overflow-hidden" style={{width:`min(100%, ${aspectRatio*65}vh)`,aspectRatio}}>
          <video ref={videoRef} className="block h-full w-full object-contain" muted playsInline aria-label="Предпросмотр камеры" />
          {isScanning && !error && <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="rounded border-2 border-white" style={{width:'90%',height:'60%',boxShadow:'0 0 0 100vmax rgba(0,0,0,.55)'}} />
          </div>}
        </div>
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
                {nextCameraId && <button type="button" onClick={switchCamera} className="mt-3 mr-2 min-h-11 rounded-lg border border-white px-4 py-2 text-sm font-semibold text-white">Сменить камеру</button>}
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

