import type { Bin } from './raster';

export type Axis = 'h' | 'v';

export interface PxOpening {
  kind: 'door' | 'window';
  /** Absolute coordinates along the wall axis. */
  from: number;
  to: number;
}

/**
 * Axis-aligned wall segment in pixel space.
 * h: runs along x at y = c.  v: runs along y at x = c.
 */
export interface Seg {
  axis: Axis;
  c: number;
  s0: number;
  s1: number;
  t: number;
  joined: [boolean, boolean];
  openings: PxOpening[];
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/** Finds straight wall bands: consecutive lines whose long ink runs share the same extent. */
export function extractSegments(m: Bin, axis: Axis, T: number, minThick: number): Seg[] {
  const horizontal = axis === 'h';
  const lines = horizontal ? m.h : m.w;
  const len = horizontal ? m.w : m.h;
  const at = (l: number, i: number) => m.d[horizontal ? l * m.w + i : i * m.w + l];
  const minLen = Math.max(2 * T, 3 * minThick);
  const maxThick = Math.max(2.5 * T, minThick + 2);
  const tol = Math.max(2, Math.round(T / 3));

  interface Band {
    start: number;
    last: number;
    s0s: number[];
    s1s: number[];
  }
  let active: Band[] = [];
  const out: Seg[] = [];
  const close = (b: Band) => {
    const n = b.last - b.start + 1;
    const s0 = median(b.s0s);
    const s1 = median(b.s1s);
    if (n >= minThick && n <= maxThick && s1 - s0 >= minLen) {
      out.push({ axis, c: b.start + n / 2, s0, s1, t: n, joined: [false, false], openings: [] });
    }
  };

  for (let l = 0; l <= lines; l++) {
    const runs: [number, number][] = [];
    if (l < lines) {
      let s = -1;
      for (let i = 0; i <= len; i++) {
        const v = i < len ? at(l, i) : 0;
        if (v && s < 0) s = i;
        else if (!v && s >= 0) {
          if (i - s >= minLen) runs.push([s, i]);
          s = -1;
        }
      }
    }
    const next: Band[] = [];
    const used = new Set<Band>();
    for (const [s0, s1] of runs) {
      const b = active.find(
        (x) => !used.has(x) && Math.abs(x.s0s.at(-1)! - s0) <= tol && Math.abs(x.s1s.at(-1)! - s1) <= tol,
      );
      if (b) {
        b.last = l;
        b.s0s.push(s0);
        b.s1s.push(s1);
        used.add(b);
        next.push(b);
      } else {
        next.push({ start: l, last: l, s0s: [s0], s1s: [s1] });
      }
    }
    for (const b of active) if (!used.has(b)) close(b);
    active = next;
  }
  return out;
}

/**
 * Classifies an empty stretch of a wall. Window symbols draw two or more lines along the wall across the
 * whole gap; doors leave it open or show at most one line (a door leaf drawn along the wall).
 */
function classifyGap(dark: Bin, s: Seg, from: number, to: number): 'door' | 'window' {
  const half = s.t / 2 + 1;
  const a0 = Math.max(0, Math.floor(from));
  const a1 = Math.ceil(to);
  if (a1 - a0 < 2) return 'door';
  let lines = 0;
  let inLine = false;
  for (let across = Math.floor(s.c - half); across <= Math.ceil(s.c + half); across++) {
    let ink = 0;
    for (let along = a0; along < a1; along++) {
      const x = s.axis === 'h' ? along : across;
      const y = s.axis === 'h' ? across : along;
      if (x >= 0 && y >= 0 && x < dark.w && y < dark.h) ink += dark.d[y * dark.w + x];
    }
    const full = ink / (a1 - a0) >= 0.7;
    if (full && !inLine) lines++;
    inLine = full;
  }
  return lines >= 2 ? 'window' : 'door';
}

/** Joins collinear segments separated by a gap; the gap becomes a door or window. */
export function mergeCollinear(segs: Seg[], dark: Bin, T: number, maxGap: number): Seg[] {
  const list = [...segs].sort((a, b) => (a.axis === b.axis ? (a.c === b.c ? a.s0 - b.s0 : a.c - b.c) : a.axis < b.axis ? -1 : 1));
  const tol = Math.max(2, T / 3);
  let changed = true;
  while (changed) {
    changed = false;
    for (const a of list) {
      let best: Seg | null = null;
      for (const b of list) {
        if (b === a || b.axis !== a.axis || Math.abs(b.c - a.c) > tol) continue;
        if (b.s0 < a.s0) continue;
        const gap = b.s0 - a.s1;
        if (gap > maxGap) continue;
        if (!best || b.s0 < best.s0) best = b;
      }
      if (!best) continue;
      const gap = best.s0 - a.s1;
      if (gap > 2) a.openings.push({ kind: classifyGap(dark, a, a.s1, best.s0), from: a.s1, to: best.s0 });
      const la = a.s1 - a.s0;
      const lb = best.s1 - best.s0;
      a.c = (a.c * la + best.c * lb) / (la + lb);
      a.t = Math.max(a.t, best.t);
      a.s1 = Math.max(a.s1, best.s1);
      a.openings.push(...best.openings);
      list.splice(list.indexOf(best), 1);
      changed = true;
      break;
    }
  }
  return list;
}

/** Removes segments mostly covered by perpendicular segments: these come from filled symbols (stoves, chimneys). */
export function dropBlobSegments(segs: Seg[]): Seg[] {
  return segs.filter((s) => {
    // Ignore the ends, where perpendicular walls legitimately overlap at corners.
    const a = s.s0 + s.t;
    const b = s.s1 - s.t;
    if (b <= a) return true;
    let covered = 0;
    for (const p of segs) {
      if (p.axis === s.axis || s.c < p.s0 || s.c > p.s1) continue;
      const lo = Math.max(a, p.c - p.t / 2);
      const hi = Math.min(b, p.c + p.t / 2);
      if (hi > lo) covered += hi - lo;
    }
    return covered < 0.5 * (b - a);
  });
}

const contains = (p: Seg, along: number, across: number, tol: number) =>
  Math.abs(across - p.c) <= p.t / 2 + tol && along >= p.s0 - tol && along <= p.s1 + tol;

/** Moves segment ends that sit inside a perpendicular wall to that wall's centre line. */
export function joinEnds(segs: Seg[], T: number) {
  const tol = Math.max(2, T / 2);
  const updates: [Seg, 0 | 1, number][] = [];
  for (const s of segs) {
    ([0, 1] as const).forEach((end) => {
      const e = end === 0 ? s.s0 : s.s1;
      let best: Seg | null = null;
      for (const p of segs) {
        if (p.axis === s.axis) continue;
        // In p's frame, our end is at along = s.c, across = e.
        if (!contains(p, s.c, e, tol)) continue;
        if (!best || Math.abs(p.c - e) < Math.abs(best.c - e)) best = p;
      }
      if (best) updates.push([s, end, best.c]);
    });
  }
  for (const [s, end, v] of updates) {
    if (end === 0) s.s0 = v;
    else s.s1 = v;
    s.joined[end] = true;
  }
}

/**
 * Free wall ends usually stop at a door next to a perpendicular wall.
 * Walk along the wall direction; if another wall is hit within maxGap, extend to it and add a door/window.
 */
export function extendFreeEnds(segs: Seg[], walls: Bin, dark: Bin, maxGap: number) {
  for (const s of segs) {
    ([0, 1] as const).forEach((end) => {
      if (s.joined[end]) return;
      const dir = end === 0 ? -1 : 1;
      const edge = end === 0 ? s.s0 : s.s1;
      const c = Math.round(s.c);
      const len = s.axis === 'h' ? walls.w : walls.h;
      let i = end === 0 ? Math.floor(edge) - 1 : Math.ceil(edge);
      let steps = 0;
      for (; i >= 0 && i < len && steps <= maxGap; i += dir, steps++) {
        const idx = s.axis === 'h' ? c * walls.w + i : i * walls.w + c;
        if (walls.d[idx]) break;
      }
      if (i < 0 || i >= len || steps > maxGap || steps < 2) return;
      const hitEdge = end === 0 ? i + 1 : i;
      const target = segs.find((p) => p.axis !== s.axis && contains(p, s.c, i, 1));
      const from = Math.min(edge, hitEdge);
      const to = Math.max(edge, hitEdge);
      s.openings.push({ kind: classifyGap(dark, s, from, to), from, to });
      const newEnd = target ? target.c : hitEdge;
      if (end === 0) s.s0 = newEnd;
      else s.s1 = newEnd;
      s.joined[end] = true;
    });
  }
}
