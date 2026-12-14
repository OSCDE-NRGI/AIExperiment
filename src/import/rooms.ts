import type { Bin } from './raster';

export interface Pt {
  x: number;
  y: number;
}

export interface Component {
  label: number;
  size: number;
  /** First pixel index in raster order (top-left-most), used to start contour tracing. */
  start: number;
  touchesBorder: boolean;
}

/** Labels 4-connected regions of free (0) pixels. */
export function labelFree(b: Bin): { labels: Int32Array; comps: Component[] } {
  const { w, h, d } = b;
  const labels = new Int32Array(w * h);
  const comps: Component[] = [];
  const stack = new Int32Array(w * h);
  for (let i = 0; i < d.length; i++) {
    if (d[i] || labels[i]) continue;
    const label = comps.length + 1;
    const comp: Component = { label, size: 0, start: i, touchesBorder: false };
    let sp = 0;
    stack[sp++] = i;
    labels[i] = label;
    while (sp) {
      const p = stack[--sp];
      comp.size++;
      const x = p % w;
      const y = (p - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) comp.touchesBorder = true;
      const push = (q: number) => {
        if (!d[q] && !labels[q]) {
          labels[q] = label;
          stack[sp++] = q;
        }
      };
      if (x > 0) push(p - 1);
      if (x < w - 1) push(p + 1);
      if (y > 0) push(p - w);
      if (y < h - 1) push(p + w);
    }
    comps.push(comp);
  }
  return { labels, comps };
}

// Clockwise in image coordinates (y down), starting west.
const DIRS: [number, number][] = [
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
];
const dirIndex = (dx: number, dy: number) => DIRS.findIndex(([x, y]) => x === dx && y === dy);

/** Moore-neighbour boundary tracing of one labelled region. */
export function traceContour(labels: Int32Array, w: number, h: number, label: number, start: number): Pt[] {
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && labels[y * w + x] === label;
  const sx = start % w;
  const sy = (start - sx) / w;
  const out: Pt[] = [{ x: sx, y: sy }];
  let cx = sx;
  let cy = sy;
  let back = 0; // west of the start pixel is outside (it is the first pixel in raster order)
  const maxSteps = 4 * w * h;
  for (let step = 0; step < maxSteps; step++) {
    let moved = false;
    for (let i = 1; i <= 8; i++) {
      const d = (back + i) % 8;
      const nx = cx + DIRS[d][0];
      const ny = cy + DIRS[d][1];
      if (!inside(nx, ny)) continue;
      const pd = (back + i - 1) % 8;
      const px = cx + DIRS[pd][0];
      const py = cy + DIRS[pd][1];
      cx = nx;
      cy = ny;
      back = dirIndex(px - cx, py - cy);
      moved = true;
      break;
    }
    if (!moved || (cx === sx && cy === sy)) break;
    out.push({ x: cx, y: cy });
  }
  return out;
}

function perpDist(p: Pt, a: Pt, b: Pt) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (!len) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
}

function rdp(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    let maxD = 0;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const dd = perpDist(pts[i], pts[s], pts[e]);
      if (dd > maxD) {
        maxD = dd;
        idx = i;
      }
    }
    if (maxD > eps && idx > 0) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Simplifies a closed contour and squares up nearly axis-aligned edges. */
export function simplifyPolygon(contour: Pt[], eps: number, axisTol: number): Pt[] {
  if (contour.length < 4) return contour;
  // Split at the point farthest from the start so both halves are open paths.
  let far = 0;
  let farD = 0;
  contour.forEach((p, i) => {
    const d = Math.hypot(p.x - contour[0].x, p.y - contour[0].y);
    if (d > farD) {
      farD = d;
      far = i;
    }
  });
  const a = rdp(contour.slice(0, far + 1), eps);
  const b = rdp([...contour.slice(far), contour[0]], eps);
  let poly = [...a.slice(0, -1), ...b.slice(0, -1)].map((p) => ({ ...p }));

  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    if (Math.abs(q.x - p.x) <= axisTol && Math.abs(q.y - p.y) > axisTol) q.x = p.x;
    else if (Math.abs(q.y - p.y) <= axisTol && Math.abs(q.x - p.x) > axisTol) q.y = p.y;
  }
  // Drop duplicates and collinear points left after squaring.
  poly = poly.filter((p, i) => {
    const prev = poly[(i - 1 + poly.length) % poly.length];
    const next = poly[(i + 1) % poly.length];
    if (prev.x === p.x && prev.y === p.y) return false;
    return !((prev.x === p.x && p.x === next.x) || (prev.y === p.y && p.y === next.y));
  });
  return poly;
}
