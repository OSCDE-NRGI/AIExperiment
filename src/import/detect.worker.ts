import { detectPlan } from './detect';

self.onmessage = (e: MessageEvent<{ rgba: Uint8ClampedArray; w: number; h: number }>) => {
  try {
    const { rgba, w, h } = e.data;
    const result = detectPlan(rgba, w, h, (step) => self.postMessage({ type: 'progress', step }));
    self.postMessage({ type: 'done', result }, { transfer: [result.closed.d.buffer] });
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err) });
  }
};
