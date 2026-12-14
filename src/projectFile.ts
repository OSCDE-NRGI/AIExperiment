import JSZip from 'jszip';
import { getAsset, putAsset } from './assets';
import { migrate } from './migrations';
import type { Project } from './types';

/** `.home` file: a zip with project.json and assets/<id>. */
export async function exportProjectFile(project: Project): Promise<Blob> {
  const zip = new JSZip();
  zip.file('project.json', JSON.stringify(project, null, 2));
  for (const f of project.floors) {
    const id = f.background?.assetId;
    if (!id) continue;
    const blob = await getAsset(id);
    if (blob) zip.file(`assets/${id}`, blob);
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

export async function importProjectFile(file: File): Promise<Project> {
  if (file.name.toLowerCase().endsWith('.json')) {
    return migrate(JSON.parse(await file.text()));
  }
  const zip = await JSZip.loadAsync(file);
  const json = zip.file('project.json');
  if (!json) throw new Error('Missing project.json');
  const assets = zip.folder('assets');
  if (assets) {
    const entries: Promise<string>[] = [];
    assets.forEach((path, entry) => {
      if (!entry.dir) entries.push(entry.async('blob').then((b) => putAsset(b, path)));
    });
    await Promise.all(entries);
  }
  return migrate(JSON.parse(await json.async('string')));
}
