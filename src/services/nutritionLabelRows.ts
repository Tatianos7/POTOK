type Rule = { y: number; left: number; right: number };
export type NutritionRow = { top: number; bottom: number; left: number; right: number; ruleLeft: number; ruleRight: number };

const luma = (data: Uint8ClampedArray, index: number) =>
  (299 * data[index] + 587 * data[index + 1] + 114 * data[index + 2]) / 1000;

// Detect a single regular group of long horizontal leaders. Do not assign nutritional
// meaning to the row number: the label and unit still have to be read from the crop.
export function findNutritionRows(canvas: HTMLCanvasElement): NutritionRow[] {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d');
  if (!ctx) return [];
  const { data } = ctx.getImageData(0, 0, width, height);
  const minRun = Math.max(80, Math.round(width * 0.18));
  const rules: Rule[] = [];
  for (let y = 0; y < height; y++) {
    let start = -1;
    let longest: Rule | undefined;
    for (let x = 0; x <= width; x++) {
      const i = (y * width + x) * 4;
      const dark = x < width && data[i + 3] > 127 && luma(data, i) < 145;
      if (dark) {
        if (start < 0) start = x;
      } else if (start >= 0) {
        if (x - start >= minRun && (!longest || x - start > longest.right - longest.left)) {
          longest = { y, left: start, right: x };
        }
        start = -1;
      }
    }
    if (longest) {
      const previous = rules[rules.length - 1];
      if (previous && y - previous.y <= 3 && Math.abs(previous.right - longest.right) <= 5) {
        previous.y = y;
        previous.left = Math.min(previous.left, longest.left);
        previous.right = Math.max(previous.right, longest.right);
      } else {
        rules.push(longest);
      }
    }
  }
  if (rules.length < 3 || rules.length > 10) return [];
  const pitch = (rules[rules.length - 1].y - rules[0].y) / (rules.length - 1);
  if (pitch < 12 || pitch > Math.min(120, width * 0.15)) return [];
  const rightEdge = rules[0].right;
  if (rules.some((r, i) => Math.abs(r.right - rightEdge) > pitch * 0.35 ||
    (i > 0 && Math.abs(r.y - rules[i - 1].y - pitch) > pitch * 0.23))) return [];
  const left = Math.max(0, Math.floor(Math.min(...rules.map(r => r.left)) - pitch * 2.85));
  const right = Math.min(width, Math.ceil(Math.max(...rules.map(r => r.right)) + pitch * 2.9));
  return rules.map((r, i) => ({
    top: Math.max(0, Math.round(i > 0 ? rules[i - 1].y + 1 : r.y - pitch + 1)),
    bottom: Math.min(height, Math.round(r.y + pitch * 0.17)),
    left, right, ruleLeft: r.left, ruleRight: r.right,
  }));
}

export function prepareNutritionRow(canvas: HTMLCanvasElement, row: NutritionRow, threshold: number) {
  const w = row.right - row.left, h = row.bottom - row.top;
  const crop = document.createElement('canvas');
  crop.width = w;
  crop.height = h;
  const ctx = crop.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(canvas, row.left, row.top, w, h, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h);
  const ruleStart = Math.max(0, row.ruleLeft - row.left);
  const ruleEnd = Math.min(w, row.ruleRight - row.left);
  for (let y = 0; y < h; y++) {
    // Whiten only lines consisting almost entirely of the detected leader. Preserve
    // extra numbers or text in the gap so that an ambiguous row is rejected.
    let darkInRule = 0;
    for (let x = ruleStart; x < ruleEnd; x++) {
      const i = (y * w + x) * 4;
      if (pixels.data[i + 3] > 127 && luma(pixels.data, i) < threshold) darkInRule++;
    }
    const eraseLeader = darkInRule >= (ruleEnd - ruleStart) * 0.88;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const erase = eraseLeader && x >= ruleStart && x < ruleEnd;
      const value = !erase && pixels.data[i + 3] > 127 && luma(pixels.data, i) < threshold ? 0 : 255;
      pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = value;
      pixels.data[i + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const scale = Math.min(3, 2000 / w);
  const padded = document.createElement('canvas');
  const pad = 12;
  padded.width = Math.ceil(w * scale) + pad * 2;
  padded.height = Math.ceil(h * scale) + pad * 2;
  const output = padded.getContext('2d');
  if (!output) return null;
  output.fillStyle = '#fff';
  output.fillRect(0, 0, padded.width, padded.height);
  output.imageSmoothingQuality = 'high';
  output.drawImage(crop, pad, pad, padded.width - pad * 2, padded.height - pad * 2);
  return padded;
}
