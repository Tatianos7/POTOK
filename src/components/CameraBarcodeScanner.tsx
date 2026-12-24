import { useEffect, useRef, useState, useId } from 'react';
import { decodeBarcodeFrame, barcodeFrameAttemptCount } from '../services/barcodeFrame';
import { X, Loader2 } from 'lucide-react';
import { barcodeCameraConstraints, isFrontBarcodeCamera, isRearBarcodeCamera, rearBarcodeCameraCandidates, requestContinuousBarcodeFocus, type BarcodeRearCamera } from '../utils/productBarcode';

interface CameraBarcodeScannerProps {
  onScan: (barcode: string) => void;
  onClose: () => void;
}

// Own acquisition/playback so close/reopen cannot race an asynchronous
// permission prompt or leave a camera playing on a detached element.
// Use the same local high-accuracy ZXing decoder as still capture; no upload/storage.
let previousCameraRelease: Promise<void> = Promise.resolve();
// A successful lens is remembered only within the running JS session.
// Device IDs never leave this module and are not written to any storage.
let successfulLens: BarcodeRearCamera | undefined;
const MIN_LENS_DWELL_MS = 1800;
const MAX_LENS_PROBES = 4;
interface CameraSelection { id?: string; requireRear: boolean }
interface OpenedLens { selection: CameraSelection; focus: boolean }
const defaultRear: CameraSelection = {requireRear:true};
const permissionDenied = (error: unknown) =>
  ['NotAllowedError','PermissionDeniedError','SecurityError'].includes((error as {name?:string} | undefined)?.name ?? '');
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
  const [selection, setSelection] = useState<CameraSelection>(()=>successfulLens ?? defaultRear);
  const plan = useRef({
    preferred: successfulLens,
    attemptedIds: new Set<string>(),
    attemptedDefault: false,
    candidates: [] as BarcodeRearCamera[],
    opened: [] as OpenedLens[],
    probes: 0,
    settled: false,
  });

  useEffect(() => {
    let active = true;
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const previous = previousCameraRelease;
    const session = plan.current;
    // Keep references even if the overlay is removed during permission.
    const video = videoRef.current;
    const canvas = document.createElement('canvas');
    let attempts = 0;
    let inventoryReady = false;
    let openedAt = 0;
    let currentLens: CameraSelection = selection;
    let currentId = selection.id;
    let focus = false;
    let rememberEligible = false;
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
      session.probes++;
      if (selection.id) session.attemptedIds.add(selection.id);
      else session.attemptedDefault = true;
      const next = await navigator.mediaDevices.getUserMedia({
        audio: false, video: barcodeCameraConstraints(selection.id,selection.requireRear),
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
    const switchTo = (candidate: CameraSelection) => {
      if (!active) return;
      stop();
      setIsScanning(false);
      setError(null);
      setSelection({...candidate});
    };

    // Probe each eligible back lens at most once, then settle on a previously
    // working or autofocus-capable lens. A blank label must not cause
    // indefinite camera switching. Equal scores keep the last opened lens.
    const advance = (failed: boolean): boolean => {
      if (session.settled) return false;
      const next = session.probes < MAX_LENS_PROBES
        ? session.candidates.find(candidate=>!session.attemptedIds.has(candidate.id))
        : undefined;
      if (next) { switchTo(next); return true; }
      // A stale successful exact lens ID may have disappeared. Retry the
      // platform's rear camera once, but never after permission denial.
      if (failed && !session.attemptedDefault && session.probes < MAX_LENS_PROBES) {
        switchTo(defaultRear);
        return true;
      }
      session.settled = true;
      const best = session.opened.reduce<OpenedLens | undefined>((prior,lens)=>{
        const score = (value: OpenedLens) => (value.selection.id && value.selection.id === session.preferred?.id ? 4 : 0) +
          (value.focus ? 2 : 0);
        return !prior || score(lens) >= score(prior) ? lens : prior;
      },undefined);
      if (best && (failed || best.selection.id !== currentLens.id)) {
        switchTo(best.selection);
        return true;
      }
      return false;
    };

    const scan = () => {
      if (!active || !video) return;
      if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
        try {
          const code = decodeBarcodeFrame(video, video.videoWidth, video.videoHeight, canvas, attempts);
          attempts = (attempts + 1) % barcodeFrameAttemptCount;
          if (!active) return;
          if (code) {
            if (rememberEligible && currentLens.id) successfulLens = {id:currentLens.id,requireRear:currentLens.requireRear};
            stop();
            callbacks.current.onScan(code);
            return;
          }
          // Check every decoder variant, and give the lens time to focus.
          // Only a completed failed cycle on a real frame can advance.
          if (attempts === 0 && inventoryReady && !session.settled &&
              performance.now()-openedAt >= MIN_LENS_DWELL_MS && advance(false)) return;
        } catch { /* no valid barcode in this local frame */ }
      }
      // Never overlap frame decoding. Keep the formerly working 10fps cap.
      if (active) timer = setTimeout(()=>void scan(),100);
    };

    void acquired.then(async current => {
      if (!active || !current || !video) return;
      const track = current.getVideoTracks()[0];
      if (!track) throw new Error('camera_track_missing');
      const settings = track.getSettings();
      const provenRear = isRearBarcodeCamera(track.label,settings.facingMode);
      const canConstrainRear = navigator.mediaDevices.getSupportedConstraints?.().facingMode === true;
      if (isFrontBarcodeCamera(track.label,settings.facingMode) ||
          (selection.id && settings.deviceId && selection.id !== settings.deviceId) ||
          (selection.id && selection.requireRear && !provenRear) ||
          (!selection.id && !canConstrainRear && !provenRear)) {
        // A generic lens must be proven rear before displaying/decoding it.
        throw new Error('camera_not_rear');
      }
      // An unknown default camera acquired under an exact rear constraint
      // can scan, but cannot become a remembered explicit ID without proof.
      rememberEligible = provenRear || (!!selection.id && !selection.requireRear);
      currentId = settings.deviceId || selection.id;
      if (currentId) {
        session.attemptedIds.add(currentId);
        currentLens = {id:currentId,requireRear:selection.requireRear && !isRearBarcodeCamera(track.label)};
      }
      // Keep existing geometry when changing supported focus mode.
      focus = await requestContinuousBarcodeFocus(track);
      if (!active) return;
      video.srcObject = current;
      // The library previously called play() without catching rejection. We
      // catch it here, including when a user closes during startup.
      await video.play();
      if (!active) return;
      if (video.videoWidth && video.videoHeight) setAspectRatio(video.videoWidth/video.videoHeight);
      setIsScanning(true);
      setError(null);
      openedAt = performance.now();
      session.opened.push({selection:currentLens,focus});
      void scan();
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (!active) return;
        if (!currentId) {
          const matching = devices.filter(device=>device.kind==='videoinput'&&device.label&&device.label===track.label);
          if (matching.length===1 && matching[0].deviceId) {
            currentId=matching[0].deviceId;
            session.attemptedIds.add(currentId);
            currentLens={id:currentId,requireRear:!isRearBarcodeCamera(track.label)};
            session.opened[session.opened.length-1]={selection:currentLens,focus};
          }
        }
        // Do not guess whether a device is the current one. Unknown camera
        // labels may only be probed if exact rear constraints are supported.
        if (currentId) {
          session.candidates = rearBarcodeCameraCandidates(devices,canConstrainRear);
        }
      } catch { /* no additional camera exposed */ }
      finally { if (active) inventoryReady=true; }
    }).catch(error => {
      if (!active) return;
      if (!permissionDenied(error)) {
        if (selection.id && successfulLens?.id === selection.id) successfulLens=undefined;
        if (advance(true)) return;
      }
      setError('Не удалось открыть камеру. Проверьте разрешения или введите код вручную.');
      setIsScanning(false);
      stop();
    });
    return stop;
  }, [readerId,selection]);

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

