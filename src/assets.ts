import { createStore, get, set } from 'idb-keyval';
import { useEffect, useState } from 'react';

const assetStore = createStore('home-designer-assets', 'assets');
const urlCache = new Map<string, string>();

const newId = () => `a_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

export async function putAsset(blob: Blob, id = newId()): Promise<string> {
  await set(id, blob, assetStore);
  return id;
}

export function getAsset(id: string): Promise<Blob | undefined> {
  return get<Blob>(id, assetStore);
}

export async function assetUrl(id: string): Promise<string | undefined> {
  const cached = urlCache.get(id);
  if (cached) return cached;
  const blob = await getAsset(id);
  if (!blob) return undefined;
  const url = URL.createObjectURL(blob);
  urlCache.set(id, url);
  return url;
}

export function useAssetImage(id?: string): HTMLImageElement | null {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    let alive = true;
    setImg(null);
    if (!id) return;
    assetUrl(id).then((url) => {
      if (!url || !alive) return;
      const i = new Image();
      i.onload = () => alive && setImg(i);
      i.src = url;
    });
    return () => {
      alive = false;
    };
  }, [id]);
  return img;
}
