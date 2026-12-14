import { CATALOG } from '../catalog';
import { useStore } from '../store';
import type { Tool } from '../types';

const TOOLS: { label: string; tool: Tool; key: string }[] = [
  { label: 'Select', tool: { kind: 'select' }, key: 'V' },
  { label: 'Wall', tool: { kind: 'wall' }, key: 'W' },
  { label: 'Room', tool: { kind: 'area', areaKind: 'room' }, key: 'R' },
  { label: 'Outdoor area', tool: { kind: 'area', areaKind: 'outdoor' }, key: 'O' },
  { label: 'Door', tool: { kind: 'opening', openingKind: 'door' }, key: 'D' },
  { label: 'Window', tool: { kind: 'opening', openingKind: 'window' }, key: 'N' },
  { label: 'Measure', tool: { kind: 'measure' }, key: 'M' },
];

export const TOOL_SHORTCUTS = Object.fromEntries(TOOLS.map((t) => [t.key.toLowerCase(), t.tool]));

const sameTool = (a: Tool, b: Tool) => JSON.stringify(a) === JSON.stringify(b);

export default function Sidebar() {
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const categories = [...new Set(CATALOG.map((c) => c.category))];

  return (
    <aside className="sidebar">
      <h3>Tools</h3>
      <div className="tool-grid">
        {TOOLS.map((t) => (
          <button key={t.label} className={sameTool(tool, t.tool) ? 'active' : ''} onClick={() => setTool(t.tool)} title={`Shortcut: ${t.key}`}>
            {t.label} <kbd>{t.key}</kbd>
          </button>
        ))}
      </div>

      <h3>Objects</h3>
      {categories.map((cat) => (
        <details key={cat} open>
          <summary>{cat}</summary>
          <div className="catalog">
            {CATALOG.filter((c) => c.category === cat).map((c) => (
              <button
                key={c.id}
                className={tool.kind === 'item' && tool.catalogId === c.id ? 'active' : ''}
                onClick={() => setTool({ kind: 'item', catalogId: c.id })}
                title={`${c.width / 10} × ${c.depth / 10} × ${c.height / 10} cm`}
              >
                <span className="swatch" style={{ background: c.color }} />
                {c.name}
              </button>
            ))}
          </div>
        </details>
      ))}
    </aside>
  );
}
