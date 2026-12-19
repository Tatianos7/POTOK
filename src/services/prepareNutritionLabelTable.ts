// Separate visible horizontal rules from digits without cropping the photo
// or removing digit-sized strokes.
export function prepareNutritionLabelTable(canvas: HTMLCanvasElement, threshold: number, sampling: "smooth" | "nearest" = "smooth") {
  const { width, height } = canvas;
  const mask = document.createElement('canvas');
  mask.width = width;
  mask.height = height;
  const ctx = mask.getContext('2d');
  if (!ctx) return { mask: canvas, rulings: 0 };
  ctx.drawImage(canvas, 0, 0);
  const pixels = ctx.getImageData(0, 0, width, height);
  const { data } = pixels;
  const minRun = Math.max(80, Math.floor(width * 0.14));
  let rulings = 0, previousRule = -10;
  for (let y = 0; y < height; y++) {
    let start = -1, rule = false;
    for (let x = 0; x <= width; x++) {
      const i = (y * width + x) * 4;
      const dark = x < width && data[i + 3] > 127 &&
        (299 * data[i] + 587 * data[i + 1] + 114 * data[i + 2]) < threshold * 1000;
      if (x < width) {
        data[i] = data[i + 1] = data[i + 2] = dark ? 0 : 255;
        data[i + 3] = 255;
      }
      if (dark && start < 0) start = x;
      if (!dark && start >= 0) {
        if (x - start >= minRun) {
          rule = true;
          for (let col = start; col < x; col++) {
            const j = (y * width + col) * 4;
            data[j] = data[j + 1] = data[j + 2] = 255;
          }
        }
        start = -1;
      }
    }
    if (rule) {
      if (y - previousRule > 3) rulings++;
      previousRule = y;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  if (rulings < 2) return { mask: canvas, rulings };
  const scale = Math.min(2, 2000 / Math.max(width, height));
  if (scale <= 1) return { mask, rulings };
  const enlarged = document.createElement('canvas');
  enlarged.width = Math.round(width * scale);
  enlarged.height = Math.round(height * scale);
  const enlargedContext = enlarged.getContext('2d');
  if (!enlargedContext) return { mask, rulings };
  enlargedContext.imageSmoothingEnabled = sampling === "smooth";
  enlargedContext.imageSmoothingQuality = 'high';
  enlargedContext.drawImage(mask, 0, 0, enlarged.width, enlarged.height);
  return { mask: enlarged, rulings };
}
