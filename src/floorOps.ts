import { dist, projectOnSegment } from './geometry';
import type { Floor, Point, SelRef } from './types';

const newId = () => Math.random().toString(36).slice(2, 10);

const has = (refs: SelRef[], kind: SelRef['kind'], id: string) => refs.some((r) => r.kind === kind && r.id === id);

/** Every selectable thing on the floor (openings follow their walls, so they are not listed). */
export function allRefs(f: Floor): SelRef[] {
  return [
    ...f.walls.map((w) => ({ kind: 'wall' as const, id: w.id })),
    ...f.areas.map((a) => ({ kind: 'area' as const, id: a.id })),
    ...f.items.map((i) => ({ kind: 'item' as const, id: i.id })),
    ...(f.background ? [{ kind: 'background' as const, id: 'background' }] : []),
  ];
}

/** Moves selected walls (with their doors/windows), areas, items and the background image. */
export function moveRefs(f: Floor, refs: SelRef[], dx: number, dy: number) {
  if (!dx && !dy) return;
  const mv = (p: Point): Point => ({ x: p.x + dx, y: p.y + dy });
  for (const w of f.walls) {
    if (!has(refs, 'wall', w.id)) continue;
    w.a = mv(w.a);
    w.b = mv(w.b);
  }
  for (const a of f.areas) if (has(refs, 'area', a.id)) a.points = a.points.map(mv);
  for (const i of f.items) if (has(refs, 'item', i.id)) Object.assign(i, mv(i));
  if (f.background && has(refs, 'background', 'background')) Object.assign(f.background, mv(f.background));
}

export function deleteRefs(f: Floor, refs: SelRef[]) {
  f.walls = f.walls.filter((w) => !has(refs, 'wall', w.id));
  f.openings = f.openings.filter((o) => !has(refs, 'opening', o.id) && f.walls.some((w) => w.id === o.wallId));
  f.areas = f.areas.filter((a) => !has(refs, 'area', a.id));
  f.items = f.items.filter((i) => !has(refs, 'item', i.id));
  if (has(refs, 'background', 'background')) delete f.background;
}

/** Splits a wall at a distance along it; doors/windows go to whichever part contains their centre. */
export function splitWallAt(f: Floor, wallId: string, along: number): string | null {
  const w = f.walls.find((x) => x.id === wallId);
  if (!w) return null;
  const len = dist(w.a, w.b);
  if (along <= 0 || along >= len) return null;
  const p = {
    x: Math.round(w.a.x + ((w.b.x - w.a.x) * along) / len),
    y: Math.round(w.a.y + ((w.b.y - w.a.y) * along) / len),
  };
  const second = { ...w, id: newId(), a: p, b: w.b };
  w.b = p;
  f.walls.push(second);
  for (const o of f.openings) {
    if (o.wallId === wallId && o.offset > along) {
      o.wallId = second.id;
      o.offset -= along;
    }
  }
  return second.id;
}

/**
 * If p lies on the middle part of a wall (a T-junction), splits that wall at p so the walls connect.
 * Returns true if a wall was split.
 */
export function splitWallsAtPoint(f: Floor, p: Point, ignore: string[] = []): boolean {
  for (const w of [...f.walls]) {
    if (ignore.includes(w.id)) continue;
    const r = projectOnSegment(p, w.a, w.b);
    const len = dist(w.a, w.b);
    if (r.distance <= 1 && r.along > 1 && r.along < len - 1) {
      splitWallAt(f, w.id, r.along);
      return true;
    }
  }
  return false;
}

/** True if a person (radius in mm) standing at p would overlap a wall, except where a door lets them through. */
export function blockedAt(p: Point, floor: Floor, radius = 200): boolean {
  for (const w of floor.walls) {
    const r = projectOnSegment(p, w.a, w.b);
    if (r.distance >= w.thickness / 2 + radius) continue;
    const throughDoor = floor.openings.some(
      (o) =>
        o.wallId === w.id &&
        o.sill < 300 &&
        o.height > 1500 &&
        r.along > o.offset - o.width / 2 + radius * 0.6 &&
        r.along < o.offset + o.width / 2 - radius * 0.6,
    );
    if (!throughDoor) return true;
  }
  return false;
}
