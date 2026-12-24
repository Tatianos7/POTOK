// html5-qrcode 2.3.8 already bundles ZXing. The wrapper hard-codes
// TRY_HARDER=false (optimized for real-time scanning), which misses small,
// off-centre barcodes in a high-resolution still image. Use the same locked
// decoder with its available still-image search hint, without extra services.
import * as ZXing from 'html5-qrcode/third_party/zxing-js.umd';
import { validProductBarcode } from '../utils/productBarcode';

const formats = [ZXing.BarcodeFormat.EAN_13, ZXing.BarcodeFormat.EAN_8,
  ZXing.BarcodeFormat.UPC_A, ZXing.BarcodeFormat.ITF];
const hints = new Map<number, unknown>([
  [ZXing.DecodeHintType.POSSIBLE_FORMATS, formats],
  [ZXing.DecodeHintType.TRY_HARDER, true],
]);

function decodeStill(canvas: HTMLCanvasElement): string | null {
  const reader = new ZXing.MultiFormatReader(false, hints);
  const bytes = new ZXing.HTMLCanvasElementLuminanceSource(canvas);
  const result = reader.decode(new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(bytes)));
  return validProductBarcode(result.text);
}

interface PhotoRegion { x: number; y: number; width: number; height: number }
function photoRegions(width: number, height: number): PhotoRegion[] {
  const whole = {x: 0, y: 0, width, height};
  // A full-resolution photo may be downsampled until the narrow black/white
  // bars disappear. Retry overlapping crops directly from the original
  // bitmap, not an already downsampled canvas. This also improves off-centre
  // scans. At most 15 regions × 2 orientations, one canvas, max side 2000.
  const cropW = Math.round(width * 0.65);
  const cropH = Math.round(height * 0.65);
  if (!cropW || !cropH || cropW === width && cropH === height) return [whole];
  const lastX = width - cropW, lastY = height - cropH;
  const regions = [whole,
    {x: Math.floor(lastX/2), y: Math.floor(lastY/2), width:cropW,height:cropH},
    ...[0,lastY].flatMap(y => [0,lastX].map(x => ({x,y,width:cropW,height:cropH}))),
  ];
  if (Math.max(width,height) > 2500) {
    // A second, tighter grid recovers sub-2-pixel bars from a large photo.
    // Overlap between tiles retains the full code and quiet zone.
    const tileW = Math.round(width * 0.43), tileH = Math.round(height * 0.43);
    const endX=width-tileW, endY=height-tileH;
    regions.push(...[0,Math.floor(endY/2),endY].flatMap(y =>
      [0,Math.floor(endX/2),endX].map(x=>({x,y,width:tileW,height:tileH}))));
  }
  return regions;
}

// Keep only a temporary bounded bitmap/canvas. No upload or stored photo.
export async function decodeBarcodePhoto(file: File): Promise<string> {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || !file.size || file.size > 15 * 1024 * 1024) {
    throw new Error('barcode_photo_invalid');
  }
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 64_000_000) throw new Error('barcode_photo_size');
    for (const region of photoRegions(bitmap.width, bitmap.height)) {
      const scale = Math.min(1, 2000 / Math.max(region.width, region.height));
      const width = Math.max(1, Math.round(region.width * scale));
      const height = Math.max(1, Math.round(region.height * scale));
      for (const rotate of [false,true]) {
        canvas.width = (rotate ? height : width) + 32;
        canvas.height = (rotate ? width : height) + 32;
        const ctx = canvas.getContext('2d',{willReadFrequently:true});
        if (!ctx) throw new Error('barcode_photo_canvas');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0,0,canvas.width,canvas.height);
        if (rotate) { ctx.translate(height+16,16); ctx.rotate(Math.PI/2); }
        else ctx.translate(16,16);
        ctx.drawImage(bitmap,region.x,region.y,region.width,region.height,0,0,width,height);
        try {
          const code = decodeStill(canvas);
          if (code) return code;
        } catch { /* try bounded optical crop/orientation, then fail without guessing */ }
        // Let progress/interaction paint between failed CPU-bound attempts.
        await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
    }
    throw new Error('barcode_photo_unreadable');
  } finally {
    bitmap.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}
