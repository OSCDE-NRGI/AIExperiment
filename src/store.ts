import { create } from 'zustand';
import type { Floor, Project, Selection, Tool } from './types';

const STORAGE_KEY = 'home-designer-project';

export const uid = () => Math.random().toString(36).slice(2, 10);

export function newFloor(name: string, elevation: number): Floor {
  return { id: uid(), name, elevation, height: 2500, walls: [], openings: [], areas: [], items: [] };
}

export function newProject(): Project {
  return { version: 1, name: 'My home', floors: [newFloor('Ground floor', 0)] };
}

function loadProject(): Project {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Project;
      if (p.version === 1 && p.floors.length) return p;
    }
  } catch {
    /* ignore corrupt storage */
  }
  return newProject();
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

  /** Applies a mutation to a copy of the project and records it for undo. */
  update: (fn: (p: Project, floor: Floor) => void) => void;
  setProject: (p: Project) => void;
  undo: () => void;
  redo: () => void;
  setFloor: (id: string) => void;
  select: (s: Selection) => void;
  setTool: (t: Tool) => void;
  setView: (v: ViewMode) => void;
  setGridStep: (n: number) => void;
  toggle3dAllFloors: () => void;
  deleteSelection: () => void;
}

const initial = loadProject();

export const useStore = create<State>((set, get) => ({
  project: initial,
  floorId: initial.floors[0].id,
  selection: null,
  tool: { kind: 'select' },
  view: 'split',
  gridStep: 100,
  show3dAllFloors: true,
  past: [],
  future: [],

  update: (fn) => {
    const { project, floorId, past } = get();
    const next = structuredClone(project);
    const floor = next.floors.find((f) => f.id === floorId) ?? next.floors[0];
    fn(next, floor);
    set({ project: next, past: [...past, project].slice(-200), future: [] });
  },
  setProject: (p) => set({ project: p, floorId: p.floors[0].id, selection: null, past: [], future: [] }),
  undo: () => {
    const { past, project, future, floorId } = get();
    const prev = past.at(-1);
    if (!prev) return;
    set({
      project: prev,
      past: past.slice(0, -1),
      future: [project, ...future],
      selection: null,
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
      selection: null,
      floorId: next.floors.some((f) => f.id === floorId) ? floorId : next.floors[0].id,
    });
  },
  setFloor: (id) => set({ floorId: id, selection: null }),
  select: (s) => set({ selection: s }),
  setTool: (t) => set({ tool: t, selection: null }),
  setView: (v) => set({ view: v }),
  setGridStep: (n) => set({ gridStep: n }),
  toggle3dAllFloors: () => set({ show3dAllFloors: !get().show3dAllFloors }),
  deleteSelection: () => {
    const sel = get().selection;
    if (!sel) return;
    get().update((_, f) => {
      if (sel.kind === 'wall') {
        f.walls = f.walls.filter((w) => w.id !== sel.id);
        f.openings = f.openings.filter((o) => o.wallId !== sel.id);
      } else if (sel.kind === 'opening') f.openings = f.openings.filter((o) => o.id !== sel.id);
      else if (sel.kind === 'area') f.areas = f.areas.filter((a) => a.id !== sel.id);
      else f.items = f.items.filter((i) => i.id !== sel.id);
    });
    set({ selection: null });
  },
}));

export const useFloor = () =>
  useStore((s) => s.project.floors.find((f) => f.id === s.floorId) ?? s.project.floors[0]);

let saveTimer: ReturnType<typeof setTimeout> | undefined;
useStore.subscribe((s, prev) => {
  if (s.project === prev.project) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s.project));
    } catch {
      /* storage full (e.g. large background image) */
    }
  }, 300);
});
