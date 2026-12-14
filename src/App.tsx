import { useEffect } from 'react';
import Editor2D, { stageHandle } from './components/Editor2D';
import Inspector from './components/Inspector';
import Sidebar, { TOOL_SHORTCUTS } from './components/Sidebar';
import Viewer3D from './components/Viewer3D';
import { newFloor, newProject, useStore, type ViewMode } from './store';
import type { Project } from './types';

function download(name: string, url: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
}

function TopBar() {
  const { project, update, setProject, undo, redo, past, future, view, setView, gridStep, setGridStep } = useStore();

  const save = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    download(`${project.name || 'home'}.home.json`, url);
    URL.revokeObjectURL(url);
  };

  const open = (file: File) => {
    file.text().then((t) => {
      try {
        const p = JSON.parse(t) as Project;
        if (p.version !== 1 || !Array.isArray(p.floors) || !p.floors.length) throw new Error();
        setProject(p);
      } catch {
        alert('This file is not a valid Home Designer project.');
      }
    });
  };

  const exportPng = () => {
    const url = stageHandle.current?.toDataURL({ pixelRatio: 2 });
    if (url) download(`${project.name || 'home'}-plan.png`, url);
  };

  return (
    <header className="topbar">
      <strong className="logo">⌂ Home Designer</strong>
      <input className="project-name" value={project.name} onChange={(e) => update((p) => (p.name = e.target.value))} />
      <div className="group">
        <button onClick={() => confirm('Start a new project? Unsaved changes are lost.') && setProject(newProject())}>New</button>
        <label className="file-button">
          Open…
          <input type="file" accept=".json" hidden onChange={(e) => e.target.files?.[0] && open(e.target.files[0])} />
        </label>
        <button onClick={save}>Save</button>
        <button onClick={exportPng}>Export PNG</button>
      </div>
      <div className="group">
        <button onClick={undo} disabled={!past.length} title="Ctrl+Z">Undo</button>
        <button onClick={redo} disabled={!future.length} title="Ctrl+Y">Redo</button>
      </div>
      <div className="group">
        <span>Grid</span>
        <select value={gridStep} onChange={(e) => setGridStep(Number(e.target.value))}>
          <option value={10}>1 cm</option>
          <option value={50}>5 cm</option>
          <option value={100}>10 cm</option>
          <option value={500}>50 cm</option>
        </select>
      </div>
      <div className="group">
        {(['2d', 'split', '3d'] as ViewMode[]).map((v) => (
          <button key={v} className={view === v ? 'active' : ''} onClick={() => setView(v)}>
            {v === 'split' ? '2D + 3D' : v.toUpperCase()}
          </button>
        ))}
      </div>
    </header>
  );
}

function FloorTabs() {
  const { project, floorId, setFloor, update } = useStore();
  const floors = [...project.floors].sort((a, b) => a.elevation - b.elevation);

  const addFloor = () => {
    const top = floors.at(-1)!;
    const f = newFloor(`Floor ${floors.length}`, top.elevation + top.height + 200);
    update((p) => p.floors.push(f));
    setFloor(f.id);
  };

  const removeFloor = () => {
    if (project.floors.length < 2 || !confirm('Delete this floor and everything on it?')) return;
    update((p) => (p.floors = p.floors.filter((f) => f.id !== floorId)));
    setFloor(useStore.getState().project.floors[0].id);
  };

  return (
    <nav className="floor-tabs">
      {floors.map((f) => (
        <button key={f.id} className={f.id === floorId ? 'active' : ''} onClick={() => setFloor(f.id)}>
          {f.name}
        </button>
      ))}
      <button onClick={addFloor}>+ Floor</button>
      {project.floors.length > 1 && (
        <button className="danger" onClick={removeFloor}>
          Delete floor
        </button>
      )}
    </nav>
  );
}

export default function App() {
  const view = useStore((s) => s.view);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA') return;
      const s = useStore.getState();
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault();
        s.redo();
      } else if (k === 'delete' || k === 'backspace') {
        s.deleteSelection();
      } else if (k === 'escape') {
        if (s.tool.kind !== 'select') s.setTool({ kind: 'select' });
        else s.select(null);
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey && TOOL_SHORTCUTS[k]) {
        s.setTool(TOOL_SHORTCUTS[k]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <TopBar />
      <div className="main">
        <Sidebar />
        <div className="workspace">
          <FloorTabs />
          <div className={`views ${view}`}>
            {view !== '3d' && <Editor2D />}
            {view !== '2d' && <Viewer3D />}
          </div>
        </div>
        <Inspector />
      </div>
    </div>
  );
}
