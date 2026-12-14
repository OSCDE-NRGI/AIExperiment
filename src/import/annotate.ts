import type { Bin } from './raster';
import type { Pt } from './rooms';

export interface OcrWord {
  text: string;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrLine {
  text: string;
  words: OcrWord[];
}

/** Danish plans print metres with a decimal comma: "3,35". */
export function parseMetres(text: string): number | null {
  const m = /^(\d{1,2})[,.](\d{2})$/.exec(text.trim());
  return m ? Number(`${m[1]}.${m[2]}`) * 1000 : null;
}

/** Distance through free space from (x, y) to the nearest wall in both directions along one axis. */
function span(b: Bin, x: number, y: number, horizontal: boolean): number | null {
  const step = (dir: number) => {
    let i = horizontal ? x : y;
    const len = horizontal ? b.w : b.h;
    for (; i >= 0 && i < len; i += dir) {
      if (b.d[horizontal ? y * b.w + i : i * b.w + x]) return i;
    }
    return null;
  };
  const lo = step(-1);
  const hi = step(1);
  if (lo === null || hi === null) return null;
  return hi - lo - 1;
}

export interface ScaleEstimate {
  mmPerPx: number;
  /** Dimension labels that agree with the chosen scale. */
  inliers: number;
  total: number;
}

/**
 * Each dimension label measures the room it sits in, either horizontally or vertically.
 * Both readings are candidates; the true scale is the value most candidates agree on.
 */
export function estimateScale(closed: Bin, lines: OcrLine[], tolerance = 0.03): ScaleEstimate | null {
  const candidates: { s: number; label: number }[] = [];
  let label = 0;
  for (const line of lines) {
    line.words.forEach((w, i) => {
      const mm = parseMetres(w.text);
      // "H : 1,97" is a ceiling height, not a room dimension.
      const prev = line.words.slice(Math.max(0, i - 2), i).map((x) => x.text.toUpperCase());
      if (!mm || prev.some((t) => t.startsWith('H'))) return;
      const cx = Math.round((w.x0 + w.x1) / 2);
      const cy = Math.round((w.y0 + w.y1) / 2);
      if (cx < 0 || cy < 0 || cx >= closed.w || cy >= closed.h || closed.d[cy * closed.w + cx]) return;
      label++;
      for (const horizontal of [true, false]) {
        const px = span(closed, cx, cy, horizontal);
        if (px && px > 10) candidates.push({ s: mm / px, label });
      }
    });
  }
  if (!candidates.length) return null;

  let best: { s: number; labels: Set<number> } | null = null;
  for (const c of candidates) {
    const agree = candidates.filter((o) => Math.abs(o.s - c.s) / c.s <= tolerance);
    const labels = new Set(agree.map((o) => o.label));
    if (!best || labels.size > best.labels.size) {
      const sorted = agree.map((o) => o.s).sort((a, b) => a - b);
      best = { s: sorted[Math.floor(sorted.length / 2)], labels };
    }
  }
  return { mmPerPx: best!.s, inliers: best!.labels.size, total: label };
}

const IGNORED_WORDS = new Set(['sk', 'op', 'ned', 'ovn', 'opv', 'fyr', 'vv', 't', 'v', 'h', 'n', 's', 'ø', 'køl', 'frys', 'vm', 'tt']);

const ROOM_WORDS: [RegExp, string][] = [
  [/bad|toilet|wc/i, '#cfe3ef'],
  [/køkken|kokken/i, '#f0e2c8'],
  [/værelse|vaerelse|soveværelse|sove/i, '#e6dcf0'],
  [/stue|alrum/i, '#e8dcc8'],
  [/gang|entré|entre|hall|vindfang/i, '#ddd8cc'],
  [/bryggers|depot|viktualie|kælder|teknik|walk/i, '#d8dcd0'],
];

export function roomColor(name: string): string {
  return ROOM_WORDS.find(([re]) => re.test(name))?.[1] ?? '#e8dcc8';
}

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Cleans an OCR line into a room name, or null if it carries no name. */
export function cleanName(line: OcrLine): string | null {
  const words = line.words
    .map((w) => w.text.replace(/[^\p{L}/\-]/gu, ''))
    .filter((t) => t.length >= 2 && !IGNORED_WORDS.has(t.toLowerCase()));
  if (!words.length) return null;
  const name = words.join(' ');
  return name.length >= 3 ? name : null;
}

/** Picks the best name for each room from OCR lines whose centre lies inside it. */
export function nameRooms(rooms: Pt[][], lines: OcrLine[]): (string | null)[] {
  return rooms.map((poly) => {
    const names = lines
      .map((l) => {
        const xs = l.words.flatMap((w) => [w.x0, w.x1]);
        const ys = l.words.flatMap((w) => [w.y0, w.y1]);
        const c = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
        return pointInPolygon(c, poly) ? cleanName(l) : null;
      })
      .filter((n): n is string => !!n);
    names.sort((a, b) => Number(ROOM_WORDS.some(([re]) => re.test(b))) - Number(ROOM_WORDS.some(([re]) => re.test(a))) || b.length - a.length);
    return names[0] ?? null;
  });
}
