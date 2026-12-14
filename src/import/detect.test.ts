import { describe, expect, it } from 'vitest';
import { estimateScale, nameRooms, parseMetres } from './annotate';
import { detectPlan } from './detect';

/** Draws a simple plan: 2 rooms, one door between them, one window in the top wall, plus thin "text" noise. */
function syntheticPlan() {
  const w = 500;
  const h = 360;
  const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  const rect = (x0: number, y0: number, x1: number, y1: number, v = 0) => {
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const p = (y * w + x) * 4;
        rgba[p] = rgba[p + 1] = rgba[p + 2] = v;
      }
  };
  // Outer walls, 12 px thick: box from (50,50) to (450,310).
  rect(50, 50, 450, 62); // top
  rect(50, 298, 450, 310); // bottom
  rect(50, 50, 62, 310); // left
  rect(438, 50, 450, 310); // right
  // Window in the top wall at x 100..160: clear the wall, draw 2 thin lines.
  rect(100, 50, 160, 62, 255);
  rect(100, 52, 160, 54);
  rect(100, 58, 160, 60);
  // Interior wall at x 246..254 with a door gap y 200..260.
  rect(246, 62, 254, 200);
  rect(246, 260, 254, 298);
  // Thin noise (text strokes / furniture outlines).
  rect(100, 150, 180, 152);
  rect(300, 120, 302, 200);
  return { rgba, w, h };
}

describe('plan detection', () => {
  const { rgba, w, h } = syntheticPlan();
  const r = detectPlan(rgba, w, h);

  it('finds the outer and interior walls and ignores thin strokes', () => {
    expect(r.walls.length).toBe(5);
    expect(r.thickness).toBeGreaterThanOrEqual(8);
    expect(r.thickness).toBeLessThanOrEqual(12);
  });

  it('joins wall corners at the centre lines', () => {
    const top = r.walls.find((x) => Math.abs(x.a.y - 56) < 1 && x.a.y === x.b.y)!;
    expect(top.a.x).toBeCloseTo(56, 0);
    expect(top.b.x).toBeCloseTo(444, 0);
  });

  it('detects the window and the door', () => {
    const openings = r.walls.flatMap((x) => x.openings);
    expect(openings.filter((o) => o.kind === 'window')).toHaveLength(1);
    expect(openings.filter((o) => o.kind === 'door')).toHaveLength(1);
    const win = openings.find((o) => o.kind === 'window')!;
    expect(win.width).toBeCloseTo(60, -1);
  });

  it('finds two closed rooms', () => {
    expect(r.rooms).toHaveLength(2);
  });

  it('estimates the scale from dimension labels and names rooms', () => {
    // Left room interior is 62..246 = 184 px wide. Say that is 3,68 m -> 20 mm/px.
    // Right room interior 254..438 = 184 px; label its height 62..298 = 236 px as 4,72 m.
    const word = (text: string, x: number, y: number) => ({ text, x0: x - 10, y0: y - 5, x1: x + 10, y1: y + 5 });
    const lines = [
      { text: '3,68', words: [word('3,68', 150, 80)] },
      { text: '4,72', words: [word('4,72', 420, 180)] },
      { text: 'H : 2,50', words: [word('H', 330, 280), word(':', 340, 280), word('2,50', 360, 280)] },
      { text: 'Stue', words: [word('Stue', 150, 200)] },
      { text: 'Køkken', words: [word('Køkken', 350, 200)] },
    ];
    const s = estimateScale(r.closed, lines)!;
    expect(s.mmPerPx).toBeCloseTo(20, 0);
    expect(s.inliers).toBe(2);
    const names = nameRooms(r.rooms, lines);
    expect(names.sort()).toEqual(['Køkken', 'Stue']);
  });

  it('parses Danish metre labels', () => {
    expect(parseMetres('3,35')).toBe(3350);
    expect(parseMetres('Stue')).toBeNull();
  });
});
