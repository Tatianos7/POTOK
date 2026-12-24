import * as ZXing from 'html5-qrcode/third_party/zxing-js.umd';
import { validProductBarcode } from '../utils/productBarcode';

const hints = new Map<number, unknown>([
  [ZXing.DecodeHintType.POSSIBLE_FORMATS, [ZXing.BarcodeFormat.EAN_13, ZXing.BarcodeFormat.EAN_8,
    ZXing.BarcodeFormat.UPC_A, ZXing.BarcodeFormat.ITF]],
  [ZXing.DecodeHintType.TRY_HARDER, true],
]);

// A crisp camera preview is not sufficient: the quick reader can miss
// tilted labels or a barcode against busy packaging. Search one bounded
// region/orientation per frame, retaining actual camera pixels and quiet zones.
// The photo path and the live path use the same local decoder and GTIN check.
const attempts = [
  [.90, .60, .5, .5, 0],
  [.65, .65, .5, .5, 0],
  [.65, .65, .5, .5, 9],
  [.65, .65, .5, .5, -9],
  [.90, .60, .5, .5, 90],
  [.65, .65, .5, .5, 90],
  [1, 1, .5, .5, 0],
  [.90, .60, .5, .5, 12],
  [.90, .60, .5, .5, -12],
  [.65, .65, 0, .5, 0],
  [.65, .65, 1, .5, 0],
  [.65, .65, .5, 0, 0],
  [.65, .65, .5, 1, 0],
  [1, 1, .5, .5, 90],
] as const;
export const barcodeFrameAttemptCount = attempts.length;

export function decodeBarcodeFrame(source: CanvasImageSource, sourceWidth: number, sourceHeight: number,
  canvas: HTMLCanvasElement, attempt: number): string | null {
  if (sourceWidth <= 0 || sourceHeight <= 0) return null;
  const [wf,hf,xf,yf,angle] = attempts[attempt % attempts.length];
  const sw = Math.max(1, Math.floor(sourceWidth*wf));
  const sh = Math.max(1, Math.floor(sourceHeight*hf));
  const sx = Math.floor((sourceWidth-sw)*xf);
  const sy = Math.floor((sourceHeight-sh)*yf);
  const longest = Math.max(sw,sh);
  const scale = longest < 600 ? Math.min(2, 1000/longest) : Math.min(1,1200/longest);
  const w = Math.max(1,Math.round(sw*scale)), h = Math.max(1,Math.round(sh*scale));
  const rad = angle*Math.PI/180;
  const cw = Math.round(Math.abs(w*Math.cos(rad))+Math.abs(h*Math.sin(rad)))+32;
  const ch = Math.round(Math.abs(w*Math.sin(rad))+Math.abs(h*Math.cos(rad)))+32;
  if (canvas.width !== cw) canvas.width = cw;
  if (canvas.height !== ch) canvas.height = ch;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if (!ctx) return null;
  ctx.setTransform(1,0,0,1,0,0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0,0,cw,ch);
  ctx.translate(cw/2,ch/2);
  ctx.rotate(rad);
  ctx.drawImage(source,sx,sy,sw,sh,-w/2,-h/2,w,h);
  try {
    const reader=new ZXing.MultiFormatReader(false,hints);
    const luminance=new ZXing.HTMLCanvasElementLuminanceSource(canvas);
    const result=reader.decode(new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(luminance)));
    return validProductBarcode(result.text);
  } catch { return null; }
}
