import { uid, useStore } from './store';
import type { Area, Item, Opening, SelRef, Wall } from './types';

interface Clip {
  walls: Wall[];
  openings: Opening[];
  areas: Area[];
  items: Item[];
}

let clip: Clip | null = null;
/** Each paste shifts a bit further so repeated pastes don't stack exactly. */
let pasteCount = 0;

export function copySelection() {
  const { selection, project, floorId } = useStore.getState();
  const floor = project.floors.find((f) => f.id === floorId);
  if (!selection.length || !floor) return;
  const ids = (k: SelRef['kind']) => new Set(selection.filter((r) => r.kind === k).map((r) => r.id));
  const walls = floor.walls.filter((w) => ids('wall').has(w.id));
  const wallIds = new Set(walls.map((w) => w.id));
  clip = structuredClone({
    walls,
    openings: floor.openings.filter((o) => wallIds.has(o.wallId)),
    areas: floor.areas.filter((a) => ids('area').has(a.id)),
    items: floor.items.filter((i) => ids('item').has(i.id)),
  });
  pasteCount = 0;
}

/** Pastes onto the current floor (works across floors), offset slightly, and selects the result. */
export function pasteClipboard() {
  if (!clip) return;
  const c = clip;
  const d = 300 * ++pasteCount;
  const mv = (p: { x: number; y: number }) => ({ x: p.x + d, y: p.y + d });
  const s = useStore.getState();
  const refs: SelRef[] = [];
  s.update((_, f) => {
    const wallMap = new Map<string, string>();
    for (const w of c.walls) {
      const id = uid();
      wallMap.set(w.id, id);
      f.walls.push({ ...w, id, a: mv(w.a), b: mv(w.b) });
      refs.push({ kind: 'wall', id });
    }
    for (const o of c.openings) f.openings.push({ ...o, id: uid(), wallId: wallMap.get(o.wallId)! });
    for (const a of c.areas) {
      const id = uid();
      f.areas.push({ ...a, id, points: a.points.map(mv) });
      refs.push({ kind: 'area', id });
    }
    for (const i of c.items) {
      const id = uid();
      f.items.push({ ...i, id, ...mv(i) });
      refs.push({ kind: 'item', id });
    }
  });
  s.select(refs);
}
