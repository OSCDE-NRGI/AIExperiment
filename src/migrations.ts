import { putAsset } from './assets';
import { PROJECT_VERSION, type Project } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Upgrades any saved project to the current format. Throws if the data is not a project. */
export async function migrate(raw: any): Promise<Project> {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.floors) || !raw.floors.length) {
    throw new Error('Not a Home Designer project');
  }
  let p = structuredClone(raw);

  if (p.version === 1) {
    // v1 stored background images inline as data URLs; v2 keeps them in the asset store.
    for (const f of p.floors) {
      if (f.background?.dataUrl) {
        const blob = await (await fetch(f.background.dataUrl)).blob();
        const { dataUrl: _drop, ...rest } = f.background;
        void _drop;
        f.background = { ...rest, assetId: await putAsset(blob) };
      }
    }
    p.version = 2;
  }

  if (p.version !== PROJECT_VERSION) throw new Error(`Unsupported project version ${p.version}`);
  return p as Project;
}
