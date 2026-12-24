import { Html5QrcodeSupportedFormats } from 'html5-qrcode';
// Use the same typed decoder as the live scanner, from the locked html5-qrcode
// version. Its public scanFile creates object URLs that are not fully revoked.
import { ZXingHtml5QrcodeDecoder } from 'html5-qrcode/esm/zxing-html5-qrcode-decoder';
import { validProductBarcode } from '../utils/productBarcode';

const formats = [Html5QrcodeSupportedFormats.EAN_13,Html5QrcodeSupportedFormats.EAN_8,
  Html5QrcodeSupportedFormats.UPC_A,Html5QrcodeSupportedFormats.ITF];
const silentLogger = { log() {}, warn() {}, logError() {}, logErrors() {} };

// Keep only a temporary bounded bitmap/canvas. No upload or stored photo.
export async function decodeBarcodePhoto(file: File): Promise<string> {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || !file.size || file.size > 15 * 1024 * 1024) {
    throw new Error('barcode_photo_invalid');
  }
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > 64_000_000) throw new Error('barcode_photo_size');
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const decoder = new ZXingHtml5QrcodeDecoder(formats,false,silentLogger);
    for (const rotate of [false,true]) {
      canvas.width = (rotate ? height : width) + 32;
      canvas.height = (rotate ? width : height) + 32;
      const ctx = canvas.getContext('2d',{willReadFrequently:true});
      if (!ctx) throw new Error('barcode_photo_canvas');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      if (rotate) { ctx.translate(height+16,16); ctx.rotate(Math.PI/2); }
      else ctx.translate(16,16);
      ctx.drawImage(bitmap,0,0,width,height);
      try {
        const result = await decoder.decodeAsync(canvas);
        const code = validProductBarcode(result.text);
        if (code) return code;
      } catch { /* try the rotated image, then fail without guessing */ }
    }
    throw new Error('barcode_photo_unreadable');
  } finally {
    bitmap.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}
