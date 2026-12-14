import type { Area, Opening, Wall } from '../types';
import { uid } from '../store';
import { estimateScale, nameRooms, roomColor, type OcrLine, type ScaleEstimate } from './annotate';
import type { DetectResult } from './detect';
import { runOcr } from './ocr';

/** Plans are normalised to this size so wall and text thickness are in a predictable pixel range. */
const TARGET_SIDE = 1800;

export interface PlanAnalysis {
  detect: DetectResult;
  lines: OcrLine[];
  scale: ScaleEstimate | null;
  names: (string | null)[];
  /** Processed pixels per original image pixel. */
  factor: number;
  canvas: HTMLCanvasElement;
}

export type ImportProgress = (step: string, fraction?: number) => void;

function runDetection(rgba: Uint8ClampedArray, w: number, h: number, onStep: (s: string) => void): Promise<DetectResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./detect.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      if (e.data.type === 'progress') onStep(e.data.step);
      else {
        worker.terminate();
        if (e.data.type === 'done') resolve(e.data.result);
        else reject(new Error(e.data.message));
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message));
    };
    worker.postMessage({ rgba, w, h }, [rgba.buffer]);
  });
}

export async function analyzePlan(file: Blob, progress: ImportProgress): Promise<PlanAnalysis> {
  progress('Loading image', 0);
  const bmp = await createImageBitmap(file);
  const factor = TARGET_SIDE / Math.max(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * factor);
  canvas.height = Math.round(bmp.height * factor);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);

  let lastOcr = -1;
  const [detect, lines] = await Promise.all([
    runDetection(data, canvas.width, canvas.height, (s) => progress(s)),
    runOcr(canvas, (p) => {
      if (p - lastOcr < 0.05) return;
      lastOcr = p;
      progress('Reading text and dimensions', p);
    }).catch((e) => {
      console.warn('OCR failed; scale must be set manually', e);
      return [] as OcrLine[];
    }),
  ]);

  progress('Calculating scale', 1);
  return {
    detect,
    lines,
    scale: estimateScale(detect.closed, lines),
    names: nameRooms(detect.rooms, lines),
    factor,
    canvas,
  };
}

export interface ImportOptions {
  mmPerPx: number;
  walls: boolean;
  openings: boolean;
  rooms: boolean;
  wallHeight: number;
}

const mm = (v: number, s: number) => Math.round((v * s) / 10) * 10;

/** Converts the pixel-space analysis into project geometry in millimetres. */
export function toFloorGeometry(a: PlanAnalysis, o: ImportOptions): { walls: Wall[]; openings: Opening[]; areas: Area[] } {
  const s = o.mmPerPx;
  const walls: Wall[] = [];
  const openings: Opening[] = [];
  if (o.walls) {
    for (const dw of a.detect.walls) {
      const wall: Wall = {
        id: uid(),
        a: { x: mm(dw.a.x, s), y: mm(dw.a.y, s) },
        b: { x: mm(dw.b.x, s), y: mm(dw.b.y, s) },
        thickness: Math.max(80, mm(dw.thickness, s)),
        height: o.wallHeight,
        color: '#f2f2f2',
      };
      if (wall.a.x === wall.b.x && wall.a.y === wall.b.y) continue;
      walls.push(wall);
      if (!o.openings) continue;
      for (const op of dw.openings) {
        const door = op.kind === 'door';
        openings.push({
          id: uid(),
          kind: op.kind,
          wallId: wall.id,
          offset: Math.round(op.offset * s),
          width: Math.round(op.width * s),
          height: door ? 2100 : 1200,
          sill: door ? 0 : 900,
        });
      }
    }
  }
  const areas: Area[] = [];
  if (o.rooms) {
    a.detect.rooms.forEach((poly, i) => {
      const name = a.names[i] ?? `Room ${i + 1}`;
      areas.push({
        id: uid(),
        kind: 'room',
        name,
        points: poly.map((p) => ({ x: mm(p.x, s), y: mm(p.y, s) })),
        color: roomColor(name),
      });
    });
  }
  return { walls, openings, areas };
}
