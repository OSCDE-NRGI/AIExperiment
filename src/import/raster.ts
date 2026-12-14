/** Binary raster: d[y * w + x] is 1 for "ink"/wall, 0 for free space. */
export interface Bin {
  w: number;
  h: number;
  d: Uint8Array;
}

export const emptyBin = (w: number, h: number): Bin => ({ w, h, d: new Uint8Array(w * h) });

/** Dark pixels (luminance below level) become 1. Transparent pixels count as white. */
export function threshold(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, level = 110): Bin {
  const out = emptyBin(w, h);
  for (let i = 0, p = 0; i < out.d.length; i++, p += 4) {
    if (rgba[p + 3] < 128) continue;
    const lum = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2];
    out.d[i] = lum < level ? 1 : 0;
  }
  return out;
}

/**
 * 1-D sliding window along rows (horizontal) or columns.
 * mode 'all' = erosion (window fully set), 'any' = dilation.
 */
function slide(b: Bin, k: number, horizontal: boolean, mode: 'all' | 'any'): Bin {
  const { w, h } = b;
  const out = emptyBin(w, h);
  const lines = horizontal ? h : w;
  const len = horizontal ? w : h;
  const before = Math.floor((k - 1) / 2);
  const after = k - 1 - before;
  const prefix = new Int32Array(len + 1);
  for (let l = 0; l < lines; l++) {
    const idx = (i: number) => (horizontal ? l * w + i : i * w + l);
    for (let i = 0; i < len; i++) prefix[i + 1] = prefix[i] + b.d[idx(i)];
    for (let i = 0; i < len; i++) {
      const s = i - before;
      const e = i + after;
      if (mode === 'all') {
        out.d[idx(i)] = s >= 0 && e < len && prefix[e + 1] - prefix[s] === k ? 1 : 0;
      } else {
        out.d[idx(i)] = prefix[Math.min(len, e + 1)] - prefix[Math.max(0, s)] > 0 ? 1 : 0;
      }
    }
  }
  return out;
}

export const erode = (b: Bin, k: number) => slide(slide(b, k, true, 'all'), k, false, 'all');
export const dilate = (b: Bin, k: number) => slide(slide(b, k, true, 'any'), k, false, 'any');
/** Morphological opening with a k×k square: removes strokes thinner than k. */
export const open = (b: Bin, k: number) => dilate(erode(b, k), k);

export function or(a: Bin, b: Bin): Bin {
  const out = emptyBin(a.w, a.h);
  for (let i = 0; i < a.d.length; i++) out.d[i] = a.d[i] | b.d[i];
  return out;
}

/**
 * Estimates the dominant wall thickness from run lengths of ink in both directions.
 * Thin strokes (text, symbols) are ignored by requiring runs >= minRun.
 */
export function dominantThickness(b: Bin, minRun = 4, maxRun = 80): number {
  const hist = new Int32Array(maxRun + 1);
  const count = (horizontal: boolean) => {
    const lines = horizontal ? b.h : b.w;
    const len = horizontal ? b.w : b.h;
    for (let l = 0; l < lines; l++) {
      let run = 0;
      for (let i = 0; i <= len; i++) {
        const v = i < len ? b.d[horizontal ? l * b.w + i : i * b.w + l] : 0;
        if (v) run++;
        else {
          if (run >= minRun && run <= maxRun) hist[run]++;
          run = 0;
        }
      }
    }
  };
  count(true);
  count(false);
  let best = 0;
  for (let i = minRun; i <= maxRun; i++) if (hist[i] > hist[best]) best = i;
  return best || minRun;
}

export function fillRect(b: Bin, x0: number, y0: number, x1: number, y1: number) {
  const xa = Math.max(0, Math.floor(Math.min(x0, x1)));
  const xb = Math.min(b.w - 1, Math.ceil(Math.max(x0, x1)) - 1);
  const ya = Math.max(0, Math.floor(Math.min(y0, y1)));
  const yb = Math.min(b.h - 1, Math.ceil(Math.max(y0, y1)) - 1);
  for (let y = ya; y <= yb; y++) b.d.fill(1, y * b.w + xa, y * b.w + xb + 1);
}

/** Fraction of set pixels inside a rectangle. */
export function density(b: Bin, x0: number, y0: number, x1: number, y1: number): number {
  const xa = Math.max(0, Math.floor(x0));
  const xb = Math.min(b.w, Math.ceil(x1));
  const ya = Math.max(0, Math.floor(y0));
  const yb = Math.min(b.h, Math.ceil(y1));
  let n = 0;
  let total = 0;
  for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++, total++) n += b.d[y * b.w + x];
  return total ? n / total : 0;
}
