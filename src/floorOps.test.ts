import { describe, expect, it } from 'vitest';
import { allRefs, blockedAt, deleteRefs, moveRefs, splitWallsAtPoint } from './floorOps';
import { newFloor } from './store';
import type { Floor } from './types';

function sample(): Floor {
  const f = newFloor('Test', 0);
  f.walls.push({ id: 'w1', a: { x: 0, y: 0 }, b: { x: 4000, y: 0 }, thickness: 150, height: 2500, color: '#fff' });
  f.openings.push({ id: 'o1', kind: 'door', wallId: 'w1', offset: 3000, width: 900, height: 2100, sill: 0 });
  f.areas.push({ id: 'a1', kind: 'room', name: 'R', color: '#fff', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] });
  f.items.push({ id: 'i1', catalogId: 'sofa', name: 'Sofa', x: 100, y: 100, width: 1, depth: 1, height: 1, rotation: 0, color: '#000' });
  f.background = { assetId: 'x', x: 0, y: 0, scale: 10, opacity: 0.5 };
  return f;
}

describe('floor operations', () => {
  it('moves the whole floor including the background image', () => {
    const f = sample();
    moveRefs(f, allRefs(f), 500, -200);
    expect(f.walls[0].a).toEqual({ x: 500, y: -200 });
    expect(f.areas[0].points[2]).toEqual({ x: 510, y: -190 });
    expect(f.items[0]).toMatchObject({ x: 600, y: -100 });
    expect(f.background).toMatchObject({ x: 500, y: -200 });
    expect(f.openings[0].offset).toBe(3000);
  });

  it('deletes walls together with their openings', () => {
    const f = sample();
    deleteRefs(f, [{ kind: 'wall', id: 'w1' }]);
    expect(f.walls).toHaveLength(0);
    expect(f.openings).toHaveLength(0);
  });

  it('splits a wall at a T-junction and keeps the door on the right part', () => {
    const f = sample();
    expect(splitWallsAtPoint(f, { x: 2000, y: 0 })).toBe(true);
    expect(f.walls).toHaveLength(2);
    expect(f.walls[0].b).toEqual({ x: 2000, y: 0 });
    const door = f.openings[0];
    expect(door.wallId).toBe(f.walls[1].id);
    expect(door.offset).toBe(1000);
  });

  it('does not split at wall ends', () => {
    const f = sample();
    expect(splitWallsAtPoint(f, { x: 4000, y: 0 })).toBe(false);
  });

  it('blocks walking through walls but not through doors', () => {
    const f = sample();
    expect(blockedAt({ x: 1000, y: 0 }, f)).toBe(true);
    expect(blockedAt({ x: 1000, y: 500 }, f)).toBe(false);
    expect(blockedAt({ x: 3000, y: 0 }, f)).toBe(false);
  });
});