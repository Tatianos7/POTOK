/**
 * Extend the background of an existing reviewed pose, not the pose itself.
 * Only 16×16 pixels are sampled from the already-loaded static image.
 * Median edge colors ignore isolated equipment/body pixels and avoid white bars.
 */
type EdgeColors = {left: string; right: string; top: string; bottom: string};
const SAMPLE_SIZE = 16;

export function getExerciseThumbnailEdgeColors(data: ArrayLike<number>, size: number): EdgeColors | null {
  if (!Number.isInteger(size) || size < 2 || data.length !== size * size * 4) return null;
  const edge = (points: [number, number][]): string => {
    const values: number[][] = [[], [], []];
    for (const [x, y] of points) {
      const i = (y * size + x) * 4;
      if (data[i + 3] < 240) continue;
      for (let channel = 0; channel < 3; channel++) values[channel].push(data[i + channel]);
    }
    const rgb = values.map(channel => {
      if (!channel.length) return 241;
      channel.sort((a,b) => a-b);
      return channel[Math.floor(channel.length/2)];
    });
    return `rgb(${rgb.join(', ')})`;
  };
  const indices = Array.from({length: size}, (_, i) => i);
  return {
    left: edge(indices.map(y => [0,y])),
    right: edge(indices.map(y => [size-1,y])),
    top: edge(indices.map(x => [x,0])),
    bottom: edge(indices.map(x => [x,size-1])),
  };
}

export function sampleExerciseThumbnailFill(
  image: HTMLImageElement,
  [width, height, left, top, right, bottom]: readonly [number, number, number, number, number, number],
): EdgeColors | null {
  if (!image.complete || image.naturalWidth !== width || image.naturalHeight !== height || left < 0 || top < 0 || right > width || bottom > height || left >= right || top >= bottom) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SAMPLE_SIZE;
    const context = canvas.getContext('2d', {willReadFrequently: true});
    if (!context) return null;
    context.drawImage(image, left, top, right-left, bottom-top, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    return getExerciseThumbnailEdgeColors(context.getImageData(0,0,SAMPLE_SIZE,SAMPLE_SIZE).data, SAMPLE_SIZE);
  } catch {
    // A failed read is cosmetic only; the valid single pose remains visible.
    return null;
  }
}

export function getExerciseThumbnailFill(colors: EdgeColors, aspectRatio: number): {compact: string; large: string} {
  const gradient = (frameRatio: number) => {
    const portrait = aspectRatio < frameRatio;
    const a = portrait ? colors.left : colors.top;
    const b = portrait ? colors.right : colors.bottom;
    return `linear-gradient(${portrait ? 'to right' : 'to bottom'}, ${a} 0%, ${a} 49%, ${b} 51%, ${b} 100%)`;
  };
  // Match the exact content box (border is 1px); center gradient is hidden by the crop.
  return {compact: gradient(56/46), large: gradient(68/52)};
}
