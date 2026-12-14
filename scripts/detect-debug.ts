/**
 * Runs floorplan detection on the images in test-data/ and writes overlay images to test-data/out/.
 * Usage: npx tsx scripts/detect-debug.ts [--ocr]
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import Tesseract from 'tesseract.js';
import { estimateScale, nameRooms, type OcrLine } from '../src/import/annotate';
import { detectPlan } from '../src/import/detect';

const TARGET_SIDE = 1800;
const dir = path.resolve('test-data');
const outDir = path.join(dir, 'out');
fs.mkdirSync(outDir, { recursive: true });
const useOcr = process.argv.includes('--ocr');

function resize(src: PNG, w: number, h: number): PNG {
  const out = new PNG({ width: w, height: h });
  const sx = src.width / w;
  const sy = src.height / h;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // Box filter over the source pixels covered by this output pixel.
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
      const y0 = Math.floor(y * sy);
      const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
      const acc = [0, 0, 0, 0];
      let n = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const p = (yy * src.width + xx) * 4;
          for (let c = 0; c < 4; c++) acc[c] += src.data[p + c];
          n++;
        }
      const q = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) out.data[q + c] = acc[c] / n;
    }
  return out;
}

function drawLine(img: PNG, x0: number, y0: number, x1: number, y1: number, width: number, rgb: [number, number, number]) {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const half = width / 2;
  const minX = Math.floor(Math.min(x0, x1) - half);
  const maxX = Math.ceil(Math.max(x0, x1) + half);
  const minY = Math.floor(Math.min(y0, y1) - half);
  const maxY = Math.ceil(Math.max(y0, y1) + half);
  for (let y = minY; y <= maxY; y++)
    for (let x = minX; x <= maxX; x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      const t = Math.max(0, Math.min(len, ((x - x0) * (x1 - x0) + (y - y0) * (y1 - y0)) / len));
      const px = x0 + ((x1 - x0) * t) / len;
      const py = y0 + ((y1 - y0) * t) / len;
      if (Math.hypot(x - px, y - py) > half) continue;
      const p = (y * img.width + x) * 4;
      img.data[p] = rgb[0];
      img.data[p + 1] = rgb[1];
      img.data[p + 2] = rgb[2];
    }
}

for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.png'))) {
  const src = PNG.sync.read(fs.readFileSync(path.join(dir, file)));
  const k = TARGET_SIDE / Math.max(src.width, src.height);
  const img = resize(src, Math.round(src.width * k), Math.round(src.height * k));
  const t0 = performance.now();
  const r = detectPlan(img.data, img.width, img.height);
  const ms = Math.round(performance.now() - t0);
  const openings = r.walls.flatMap((w) => w.openings);
  console.log(`\n${file}: ${img.width}x${img.height}, ${ms} ms, wall thickness ${r.thickness}px`);
  console.log(`  walls ${r.walls.length}, doors ${openings.filter((o) => o.kind === 'door').length}, windows ${openings.filter((o) => o.kind === 'window').length}, rooms ${r.rooms.length}`);

  let lines: OcrLine[] = [];
  if (useOcr) {
    const worker = await Tesseract.createWorker(['dan', 'eng'], 1);
    await worker.setParameters({ tessedit_pageseg_mode: '11' as Tesseract.PSM });
    const { data } = await worker.recognize(PNG.sync.write(img), {}, { blocks: true });
    await worker.terminate();
    for (const b of data.blocks ?? [])
      for (const p of b.paragraphs)
        for (const l of p.lines) {
          const words = l.words.filter((w) => w.confidence > 40 && w.text.trim()).map((w) => ({ text: w.text.trim(), ...w.bbox }));
          if (words.length) lines.push({ text: words.map((w) => w.text).join(' '), words });
        }
    console.log(`  OCR lines: ${lines.map((l) => l.text).join(' | ')}`);
    const s = estimateScale(r.closed, lines);
    console.log(`  scale: ${s ? `${s.mmPerPx.toFixed(2)} mm/px (${s.inliers}/${s.total} labels agree)` : 'none'}`);
    const names = nameRooms(r.rooms, lines);
    r.rooms.forEach((poly, i) => {
      let a = 0;
      for (let j = 0; j < poly.length; j++) {
        const p = poly[j];
        const q = poly[(j + 1) % poly.length];
        a += p.x * q.y - q.x * p.y;
      }
      const m2 = s ? ((Math.abs(a) / 2) * s.mmPerPx ** 2) / 1e6 : 0;
      console.log(`    room ${i + 1}: ${names[i] ?? '?'} ${m2.toFixed(1)} m²`);
    });
  }

  // Fade the source, then draw rooms (outline), walls (red), doors (green), windows (blue).
  for (let i = 0; i < img.data.length; i += 4) for (let c = 0; c < 3; c++) img.data[i + c] = 255 - (255 - img.data[i + c]) * 0.3;
  for (const poly of r.rooms)
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length];
      drawLine(img, p.x, p.y, q.x, q.y, 2, [200, 120, 0]);
    });
  for (const w of r.walls) {
    drawLine(img, w.a.x, w.a.y, w.b.x, w.b.y, w.thickness, [220, 40, 40]);
    const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
    const ux = (w.b.x - w.a.x) / len;
    const uy = (w.b.y - w.a.y) / len;
    for (const o of w.openings) {
      const s = o.offset - o.width / 2;
      const e = o.offset + o.width / 2;
      drawLine(img, w.a.x + ux * s, w.a.y + uy * s, w.a.x + ux * e, w.a.y + uy * e, w.thickness + 4, o.kind === 'door' ? [30, 160, 70] : [30, 110, 220]);
    }
  }
  fs.writeFileSync(path.join(outDir, file), PNG.sync.write(img));
}
