import { create } from 'zustand';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { allRefs, deleteRefs, moveRefs } from './floorOps';
import { migrate } from './migrations';
import { PROJECT_VERSION, type Floor, type Project, type SelRef, type Selection, type Tool } from './types';

const PROJECT_KEY = 'home-designer-project';
const LEGACY_LOCALSTORAGE_KEY = 'home-designer-project';
/** Edits with the same merge key within this window become a single undo step. */
const MERGE_WINDOW_MS = 1500;

export const uid = () => Math.random().toString(36).slice(2, 10);

export function newFloor(name: string, elevation: number): Floor {
  return { id: uid(), name, elevation, height: 2500, walls: [], openings: [], areas: [], items: [] };
}

export function newProject(): Project {
  return { version: PROJECT_VERSION, name: 'My home', floors: [newFloor('Ground floor', 0)] };
}

export type ViewMode = '2d' | '3d' | 'split';

interface State {
  project: Project;
  floorId: string;
  selection: Selection;
  tool: Tool;
  view: ViewMode;
  gridStep: number;
  show3dAllFloors: boolean;
  past: Project[];
  future: Project[];
  lastMerge: { key: string; time: number } | null;
  importOpen: boolean;
  setImportOpen: (open: boolean) => void;
  /** Incremented to ask the 2D editor to zoom to fit the floor. */
  fitRequest: number;
  requestFit: () => void;
  /** True while the 3D walk mode is active: movement keys belong to the walker. */
  walking: boolean;
  setWalking: (w: boolean) => void;
  /**
   * Applies a mutation to a copy of the project and records it for undo.
   * Pass a mergeKey for continuous edits (typing, colour picking) to keep one undo step.
   */
  update: (fn: (p: Project, floor: Floor) => void, mergeKey?: string) => void;
  setProject: (p: Project) => void;
  undo: () => void;
  redo: () => void;
  setFloor: (id: string) => void;
  /** Replaces the selection. Pass null/[] to clear. */
  select: (s: SelRef | SelRef[] | null) => void;
  /** Adds or removes one ref (Shift-click). */
  toggleSelect: (s: SelRef) => void;
  selectAll: () => void;
  moveSelection: (dx: number, dy: number) => void;
  setTool: (t: Tool) => void;
  setView: (v: ViewMode) => void;
  setGridStep: (n: number) => void;
  toggle3dAllFloors: () => void;
  deleteSelection: () => void;
}

const initial = newProject();

export const useStore = create<State>((set, get) => ({
  project: initial,
  floorId: initial.floors[0].id,
  selection: [],
  tool: { kind: 'select' },
  view: 'split',
  gridStep: 100,
  show3dAllFloors: true,
  past: [],
  future: [],
  lastMerge: null,
  importOpen: false,
  setImportOpen: (open) => set({ importOpen: open }),
  fitRequest: 0,
  requestFit: () => set({ fitRequest: get().fitRequest + 1 }),
  walking: false,
  setWalking: (w) => set({ walking: w }),

  update: (fn, mergeKey) => {
    const { project, floorId, past, lastMerge } = get();
    const next = structuredClone(project);
    const floor = next.floors.find((f) => f.id === floorId) ?? next.floors[0];
    fn(next, floor);
    const now = Date.now();
    const merge = !!mergeKey && lastMerge?.key === mergeKey && now - lastMerge.time < MERGE_WINDOW_MS;
    set({
      project: next,
      past: merge ? past : [...past, project].slice(-200),
      future: [],
      lastMerge: mergeKey ? { key: mergeKey, time: now } : null,
    });
  },
  setProject: (p) => set({ project: p, floorId: p.floors[0].id, selection: [], past: [], future: [], lastMerge: null }),
  undo: () => {
    const { past, project, future, floorId } = get();
    const prev = past.at(-1);
    if (!prev) return;
    set({
      project: prev,
      past: past.slice(0, -1),
      future: [project, ...future],
      selection: [],
      lastMerge: null,
      floorId: prev.floors.some((f) => f.id === floorId) ? floorId : prev.floors[0].id,
    });
  },
  redo: () => {
    const { past, project, future, floorId } = get();
    const next = future[0];
    if (!next) return;
    set({
      project: next,
      past: [...past, project],
      future: future.slice(1),
      selection: [],
      lastMerge: null,
      floorId: next.floors.some((f) => f.id === floorId) ? floorId : next.floors[0].id,
    });
  },
  setFloor: (id) => set({ floorId: id, selection: [] }),
  select: (s) => set({ selection: s ? (Array.isArray(s) ? s : [s]) : [] }),
  toggleSelect: (s) => {
    const cur = get().selection;
    const exists = cur.some((r) => r.kind === s.kind && r.id === s.id);
    set({ selection: exists ? cur.filter((r) => !(r.kind === s.kind && r.id === s.id)) : [...cur, s] });
  },
  selectAll: () => {
    const { project, floorId } = get();
    const f = project.floors.find((x) => x.id === floorId);
    if (f) set({ selection: allRefs(f), tool: { kind: 'select' } });
  },
  moveSelection: (dx, dy) => {
    const sel = get().selection;
    if (sel.length) get().update((_, f) => moveRefs(f, sel, dx, dy), 'nudge');
  },
  setTool: (t) => set({ tool: t, selection: [] }),
  setView: (v) => set({ view: v }),
  setGridStep: (n) => set({ gridStep: n }),
  toggle3dAllFloors: () => set({ show3dAllFloors: !get().show3dAllFloors }),
  deleteSelection: () => {
    const sel = get().selection;
    if (!sel.length) return;
    get().update((_, f) => deleteRefs(f, sel));
    set({ selection: [] });
  },
}));

export const useFloor = () =>
  useStore((s) => s.project.floors.find((f) => f.id === s.floorId) ?? s.project.floors[0]);

/** Loads the autosaved project (IndexedDB, or legacy localStorage from v0.1) and starts autosaving. */
export async function hydrate() {
  try {
    let raw = await idbGet(PROJECT_KEY);
    if (!raw) {
      const legacy = localStorage.getItem(LEGACY_LOCALSTORAGE_KEY);
      if (legacy) raw = JSON.parse(legacy);
    }
    if (raw) {
      useStore.getState().setProject(await migrate(raw));
      localStorage.removeItem(LEGACY_LOCALSTORAGE_KEY);
    }
  } catch (e) {
    console.warn('Could not load saved project', e);
  }

  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  useStore.subscribe((s, prev) => {
    if (s.project === prev.project) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      idbSet(PROJECT_KEY, s.project).catch((e) => console.warn('Autosave failed', e));
    }, 300);
  });
}
