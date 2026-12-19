import type { MediaBlob } from '../shared/types';

/** RGBA pixels (e.g. a 16x16 downscale); black when mean luminance < 2. */
export function isBlackFrame(pixels: Uint8ClampedArray): boolean {
  const n = Math.floor(pixels.length / 4);
  if (n === 0) return true;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    sum += 0.2126 * pixels[o] + 0.7152 * pixels[o + 1] + 0.0722 * pixels[o + 2];
  }
  return sum / n < 2;
}

export function captureFrame(video: HTMLVideoElement, maxWidth = 640): MediaBlob | undefined {
  try {
    const vw = video.videoWidth, vh = video.videoHeight;
    if (!vw || !vh) return undefined;
    const w = Math.min(vw, maxWidth);
    const h = Math.round(vh * (w / vw));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.drawImage(video, 0, 0, w, h);

    const small = document.createElement('canvas');
    small.width = 16; small.height = 16;
    const sctx = small.getContext('2d');
    if (!sctx) return undefined;
    sctx.drawImage(canvas, 0, 0, 16, 16);
    if (isBlackFrame(sctx.getImageData(0, 0, 16, 16).data)) return undefined;

    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    return { base64, mime: 'image/jpeg' };
  } catch (e) {
    if (e instanceof DOMException && e.name === 'SecurityError') return undefined;
    return undefined;
  }
}
