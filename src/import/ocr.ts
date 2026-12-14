import Tesseract from 'tesseract.js';
import type { OcrLine } from './annotate';

/** Reads text on the plan. Tesseract runs in its own worker; language data is fetched on first use. */
export async function runOcr(image: HTMLCanvasElement, onProgress?: (p: number) => void): Promise<OcrLine[]> {
  const worker = await Tesseract.createWorker(['dan', 'eng'], 1, {
    logger: (m) => {
      if (m.status === 'recognizing text') onProgress?.(m.progress);
    },
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: '11' as Tesseract.PSM }); // sparse text
    const { data } = await worker.recognize(image, {}, { blocks: true });
    const lines: OcrLine[] = [];
    for (const block of data.blocks ?? [])
      for (const para of block.paragraphs)
        for (const line of para.lines) {
          const words = line.words
            .filter((w) => w.confidence > 40 && w.text.trim())
            .map((w) => ({ text: w.text.trim(), ...w.bbox }));
          if (words.length) lines.push({ text: words.map((w) => w.text).join(' '), words });
        }
    return lines;
  } finally {
    await worker.terminate();
  }
}
