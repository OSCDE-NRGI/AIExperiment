import type { Point } from './types';

export const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

export const snap = (v: number, step: number) => Math.round(v / step) * step;

export const snapPoint = (p: Point, step: number): Point => ({ x: snap(p.x, step), y: snap(p.y, step) });

/** Polygon area in mm² (absolute). */
export function polygonArea(points: Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const q = points[(i + 1) % points.length];
    sum += p.x * q.y - q.x * p.y;
  }
  return Math.abs(sum) / 2;
}

export function centroid(points: Point[]): Point {
  const n = points.length || 1;
  return {
    x: points.reduce((s, p) => s + p.x, 0) / n,
    y: points.reduce((s, p) => s + p.y, 0) / n,
  };
}

/** Projects p onto segment ab; returns distance along ab (clamped) and distance from segment. */
export function projectOnSegment(p: Point, a: Point, b: Point) {
  const len = dist(a, b);
  if (len === 0) return { along: 0, distance: dist(p, a) };
  const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (len * len);
  const tc = Math.max(0, Math.min(1, t));
  const proj = { x: a.x + (b.x - a.x) * tc, y: a.y + (b.y - a.y) * tc };
  return { along: tc * len, distance: dist(p, proj) };
}

export const pointAlong = (a: Point, b: Point, d: number): Point => {
  const len = dist(a, b) || 1;
  return { x: a.x + ((b.x - a.x) * d) / len, y: a.y + ((b.y - a.y) * d) / len };
};

export const formatLength = (mm: number) => `${(mm / 1000).toFixed(2)} m`;
export const formatArea = (mm2: number) => `${(mm2 / 1e6).toFixed(2)} m²`;
