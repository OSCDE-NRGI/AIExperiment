import { describe, expect, it } from 'vitest';
import { polygonArea, projectOnSegment, snapPoint } from './geometry';

describe('geometry', () => {
  it('computes a 4 x 3 m room as 12 m²', () => {
    const pts = [{ x: 0, y: 0 }, { x: 4000, y: 0 }, { x: 4000, y: 3000 }, { x: 0, y: 3000 }];
    expect(polygonArea(pts) / 1e6).toBe(12);
  });

  it('projects a point onto a wall', () => {
    const r = projectOnSegment({ x: 1500, y: 200 }, { x: 0, y: 0 }, { x: 4000, y: 0 });
    expect(r.along).toBe(1500);
    expect(r.distance).toBe(200);
  });

  it('snaps to the grid', () => {
    expect(snapPoint({ x: 149, y: 151 }, 100)).toEqual({ x: 100, y: 200 });
  });
});
