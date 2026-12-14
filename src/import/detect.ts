import { dominantThickness, fillRect, open, or, threshold, emptyBin, type Bin } from './raster';
import { labelFree, simplifyPolygon, traceContour, type Pt } from './rooms';
import { dropBlobSegments, extendFreeEnds, extractSegments, joinEnds, mergeCollinear, type Seg } from './walls';

export interface DetectedWall {
  a: Pt;
  b: Pt;
  thickness: number;
  openings: { kind: 'door' | 'window'; offset: number; width: number }[];
}

export interface DetectResult {
  width: number;
  height: number;
  /** Dominant wall thickness in px. */
  thickness: number;
  walls: DetectedWall[];
  rooms: Pt[][];
  /** Walls with door/window gaps closed. Used for scale rays and room lookup. */
  closed: Bin;
}

export type Progress = (step: string) => void;

function polygonAreaPx(pts: Pt[]) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    s += p.x * q.y - q.x * p.y;
  }
  return Math.abs(s) / 2;
}

function rasterizeSegs(w: number, h: number, segs: Seg[]): Bin {
  const b = emptyBin(w, h);
  for (const s of segs) {
    const half = s.t / 2;
    const a0 = s.s0 - (s.joined[0] ? half : 0);
    const a1 = s.s1 + (s.joined[1] ? half : 0);
    if (s.axis === 'h') fillRect(b, a0, s.c - half, a1, s.c + half);
    else fillRect(b, s.c - half, a0, s.c + half, a1);
  }
  return b;
}

/** Full geometry pipeline on an RGBA image. Pure and synchronous: run it in a worker. */
export function detectPlan(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, progress: Progress = () => {}): DetectResult {
  progress('Finding walls');
  const dark = threshold(rgba, w, h);
  const T = dominantThickness(dark);
  // Remove everything thinner than about half a wall: text, furniture outlines, door arcs, window symbols.
  const k = Math.max(3, Math.min(15, Math.round(T * 0.45)));
  const mask = open(dark, k);

  progress('Tracing walls');
  let segs = dropBlobSegments([...extractSegments(mask, 'h', T, k), ...extractSegments(mask, 'v', T, k)]);
  const maxGap = Math.round(T * 11);
  segs = mergeCollinear(segs, dark, T, maxGap);
  joinEnds(segs, T);
  extendFreeEnds(segs, or(mask, rasterizeSegs(w, h, segs)), dark, maxGap);

  progress('Finding rooms');
  const closed = or(mask, rasterizeSegs(w, h, segs));
  const { labels, comps } = labelFree(closed);
  const minRoom = (3 * T) ** 2;
  const rooms: Pt[][] = [];
  for (const c of comps) {
    if (c.touchesBorder || c.size < minRoom) continue;
    const contour = traceContour(labels, w, h, c.label, c.start);
    const poly = simplifyPolygon(contour, Math.max(1.5, T / 4), Math.max(2, T / 3));
    if (poly.length >= 3 && polygonAreaPx(poly) >= minRoom) rooms.push(poly);
  }

  const walls: DetectedWall[] = segs.map((s) => {
    const a = s.axis === 'h' ? { x: s.s0, y: s.c } : { x: s.c, y: s.s0 };
    const b = s.axis === 'h' ? { x: s.s1, y: s.c } : { x: s.c, y: s.s1 };
    return {
      a,
      b,
      thickness: s.t,
      openings: s.openings
        .filter((o) => o.to - o.from >= T)
        .map((o) => ({ kind: o.kind, offset: (o.from + o.to) / 2 - s.s0, width: o.to - o.from })),
    };
  });

  return { width: w, height: h, thickness: T, walls, rooms, closed };
}
