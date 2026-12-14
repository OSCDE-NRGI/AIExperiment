import { useEffect, useState, type ReactNode } from 'react';
import { dist, formatArea, polygonArea } from '../geometry';
import { useFloor, useStore } from '../store';
import type { Floor, Project } from '../types';

/** Number input in centimetres, backed by a millimetre value. Commits on blur / Enter. */
function CmInput({ label, mm, onChange, min = 0 }: { label: string; mm: number; onChange: (mm: number) => void; min?: number }) {
  const [text, setText] = useState(String(mm / 10));
  useEffect(() => setText(String(Math.round(mm) / 10)), [mm]);
  const commit = () => {
    const v = Number(text.replace(',', '.'));
    if (Number.isFinite(v) && v * 10 >= min) onChange(Math.round(v * 10));
    else setText(String(mm / 10));
  };
  return (
    <label className="field">
      <span>{label}</span>
      <input value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
      <em>cm</em>
    </label>
  );
}

function ColorInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span>Colour</span>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

export default function Inspector() {
  const selection = useStore((s) => s.selection);
  const update = useStore((s) => s.update);
  const deleteSelection = useStore((s) => s.deleteSelection);
  const floor = useFloor();

  const edit = <T,>(find: (f: Floor) => T | undefined, fn: (x: T) => void) =>
    update((_p: Project, f) => {
      const x = find(f);
      if (x) fn(x);
    });

  if (!selection) return <FloorPanel />;

  let body: ReactNode = null;
  if (selection.kind === 'item') {
    const it = floor.items.find((i) => i.id === selection.id);
    if (!it) return <FloorPanel />;
    const e = (fn: (x: NonNullable<typeof it>) => void) => edit((f) => f.items.find((i) => i.id === it.id), fn);
    body = (
      <>
        <label className="field">
          <span>Name</span>
          <input value={it.name} onChange={(ev) => e((x) => (x.name = ev.target.value))} />
        </label>
        <CmInput label="Width" mm={it.width} min={10} onChange={(v) => e((x) => (x.width = v))} />
        <CmInput label="Depth" mm={it.depth} min={10} onChange={(v) => e((x) => (x.depth = v))} />
        <CmInput label="Height" mm={it.height} min={10} onChange={(v) => e((x) => (x.height = v))} />
        <label className="field">
          <span>Rotation</span>
          <input type="number" value={it.rotation} step={15} onChange={(ev) => e((x) => (x.rotation = Number(ev.target.value) % 360))} />
          <em>°</em>
        </label>
        <ColorInput value={it.color} onChange={(v) => e((x) => (x.color = v))} />
        <button
          onClick={() =>
            update((_, f) => {
              f.items.push({ ...it, id: Math.random().toString(36).slice(2, 10), x: it.x + 300, y: it.y + 300 });
            })
          }
        >
          Duplicate
        </button>
      </>
    );
  } else if (selection.kind === 'wall') {
    const w = floor.walls.find((x) => x.id === selection.id);
    if (!w) return <FloorPanel />;
    const e = (fn: (x: NonNullable<typeof w>) => void) => edit((f) => f.walls.find((x) => x.id === w.id), fn);
    const len = dist(w.a, w.b);
    body = (
      <>
        <CmInput
          label="Length"
          mm={len}
          min={10}
          onChange={(v) =>
            e((x) => {
              const k = v / len;
              x.b = { x: Math.round(x.a.x + (x.b.x - x.a.x) * k), y: Math.round(x.a.y + (x.b.y - x.a.y) * k) };
            })
          }
        />
        <CmInput label="Thickness" mm={w.thickness} min={10} onChange={(v) => e((x) => (x.thickness = v))} />
        <CmInput label="Height" mm={w.height} min={10} onChange={(v) => e((x) => (x.height = v))} />
        <ColorInput value={w.color} onChange={(v) => e((x) => (x.color = v))} />
        <p className="muted">Drag the round handles to move wall ends. Connected walls follow.</p>
      </>
    );
  } else if (selection.kind === 'opening') {
    const o = floor.openings.find((x) => x.id === selection.id);
    if (!o) return <FloorPanel />;
    const e = (fn: (x: NonNullable<typeof o>) => void) => edit((f) => f.openings.find((x) => x.id === o.id), fn);
    body = (
      <>
        <CmInput label="Width" mm={o.width} min={10} onChange={(v) => e((x) => (x.width = v))} />
        <CmInput label="Height" mm={o.height} min={10} onChange={(v) => e((x) => (x.height = v))} />
        <CmInput label="Sill height" mm={o.sill} onChange={(v) => e((x) => (x.sill = v))} />
        <CmInput label="From wall start" mm={o.offset} onChange={(v) => e((x) => (x.offset = v))} />
      </>
    );
  } else if (selection.kind === 'area') {
    const a = floor.areas.find((x) => x.id === selection.id);
    if (!a) return <FloorPanel />;
    const e = (fn: (x: NonNullable<typeof a>) => void) => edit((f) => f.areas.find((x) => x.id === a.id), fn);
    body = (
      <>
        <label className="field">
          <span>Name</span>
          <input value={a.name} onChange={(ev) => e((x) => (x.name = ev.target.value))} />
        </label>
        <p>Area: <b>{formatArea(polygonArea(a.points))}</b></p>
        <ColorInput value={a.color} onChange={(v) => e((x) => (x.color = v))} />
        {a.kind === 'outdoor' && (
          <div className="presets">
            {[
              ['Lawn', '#9cc97a'],
              ['Field', '#d9c77a'],
              ['Terrace', '#b9a48a'],
              ['Gravel', '#c9c4ba'],
              ['Water', '#7ab3d9'],
            ].map(([n, c]) => (
              <button key={n} onClick={() => e((x) => (x.color = c))}>
                <span className="swatch" style={{ background: c }} />
                {n}
              </button>
            ))}
          </div>
        )}
        <p className="muted">Select it, then drag to move the whole area.</p>
      </>
    );
  }

  return (
    <aside className="inspector">
      <h3>{selection.kind[0].toUpperCase() + selection.kind.slice(1)}</h3>
      {body}
      <button className="danger" onClick={deleteSelection}>
        Delete
      </button>
    </aside>
  );
}

function FloorPanel() {
  const floor = useFloor();
  const update = useStore((s) => s.update);
  const setTool = useStore((s) => s.setTool);
  const rooms = floor.areas.filter((a) => a.kind === 'room');
  const total = rooms.reduce((s, a) => s + polygonArea(a.points), 0);
  const bg = floor.background;

  const importImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      update((_, f) => (f.background = { dataUrl, x: 0, y: 0, scale: 10, opacity: 0.5 }));
    };
    reader.readAsDataURL(file);
  };

  return (
    <aside className="inspector">
      <h3>Floor</h3>
      <label className="field">
        <span>Name</span>
        <input value={floor.name} onChange={(e) => update((_, f) => (f.name = e.target.value))} />
      </label>
      <CmInput label="Elevation" mm={floor.elevation} min={-100000} onChange={(v) => update((_, f) => (f.elevation = v))} />
      <CmInput label="Wall height" mm={floor.height} min={10} onChange={(v) => update((_, f) => (f.height = v))} />
      <p>
        Indoor area: <b>{formatArea(total)}</b> ({rooms.length} rooms)
      </p>

      <h3>Floorplan image</h3>
      <label className="file-button">
        {bg ? 'Replace image…' : 'Import image…'}
        <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && importImage(e.target.files[0])} />
      </label>
      {bg && (
        <>
          <button onClick={() => setTool({ kind: 'calibrate' })}>Calibrate scale</button>
          <label className="field">
            <span>Opacity</span>
            <input type="range" min={0.1} max={1} step={0.05} value={bg.opacity} onChange={(e) => update((_, f) => (f.background!.opacity = Number(e.target.value)))} />
          </label>
          <button className="danger" onClick={() => update((_, f) => delete f.background)}>
            Remove image
          </button>
        </>
      )}
      <p className="muted">Tip: import a floorplan, calibrate with a known wall length, then trace walls on top.</p>
    </aside>
  );
}
