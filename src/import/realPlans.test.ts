import fs from 'node:fs';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { detectPlan } from './detect';

/** Regression check on real estate-agent plans in test-data/ (skipped when the files are missing). */
const cases = [
  { file: 'test-data/stueplan.png', minRooms: 14, minWalls: 28, maxWalls: 45 },
  { file: 'test-data/1-sal.png', minRooms: 5, minWalls: 8, maxWalls: 14 },
];

function downscale(src: PNG, k: number) {
  const w = Math.round(src.width * k);
  const h = Math.round(src.height * k);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = (Math.floor(y / k) * src.width + Math.floor(x / k)) * 4;
      out.set(src.data.subarray(p, p + 4), (y * w + x) * 4);
    }
  return { data: out, w, h };
}

describe.each(cases)('real plan $file', ({ file, minRooms, minWalls, maxWalls }) => {
  it.skipIf(!fs.existsSync(file))('detects walls, openings and rooms', () => {
    const src = PNG.sync.read(fs.readFileSync(file));
    const { data, w, h } = downscale(src, 1800 / Math.max(src.width, src.height));
    const r = detectPlan(data, w, h);
    expect(r.rooms.length).toBeGreaterThanOrEqual(minRooms);
    expect(r.walls.length).toBeGreaterThanOrEqual(minWalls);
    expect(r.walls.length).toBeLessThanOrEqual(maxWalls);
    expect(r.walls.flatMap((x) => x.openings).some((o) => o.kind === 'window')).toBe(true);
  });
});
