import { useEffect, useRef, useState } from 'react';
import { putAsset } from '../assets';
import { formatArea, polygonArea } from '../geometry';
import { analyzePlan, toFloorGeometry, type PlanAnalysis } from '../import/pipeline';
import { newFloor, useStore } from '../store';

const PREVIEW_W = 860;
const PREVIEW_H = 560;

export default function ImportWizard() {
  const { setImportOpen, project, floorId, update, setFloor } = useStore();
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<'pick' | 'running' | 'review'>('pick');
  const [step, setStep] = useState({ text: '', fraction: undefined as number | undefined });
  const [error, setError] = useState('');
  const [analysis, setAnalysis] = useState<PlanAnalysis | null>(null);
  const [scaleText, setScaleText] = useState('');
  const [show, setShow] = useState({ walls: true, openings: true, rooms: true });
  const [target, setTarget] = useState<string>(floorId);
  const [newName, setNewName] = useState(`Floor ${project.floors.length}`);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const mmPerPx = Number(scaleText.replace(',', '.'));
  const scaleValid = mmPerPx > 0 && Number.isFinite(mmPerPx);
  const close = () => setImportOpen(false);

  const run = async (f: File) => {
    setFile(f);
    setError('');
    setPhase('running');
    try {
      const a = await analyzePlan(f, (text, fraction) => setStep({ text, fraction }));
      setAnalysis(a);
      setScaleText(a.scale ? a.scale.mmPerPx.toFixed(2) : '');
      setPhase('review');
    } catch (e) {
      setError(`Could not read this image: ${e}`);
      setPhase('pick');
    }
  };

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv || !analysis) return;
    const { detect, canvas: img, names } = analysis;
    const k = Math.min(PREVIEW_W / detect.width, PREVIEW_H / detect.height);
    cv.width = Math.round(detect.width * k);
    cv.height = Math.round(detect.height * k);
    const ctx = cv.getContext('2d')!;
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    ctx.restore();
    ctx.scale(k, k);

    if (show.rooms) {
      detect.rooms.forEach((poly, i) => {
        ctx.beginPath();
        poly.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        ctx.fillStyle = `hsla(${(i * 67) % 360}, 70%, 60%, 0.35)`;
        ctx.fill();
        const cx = poly.reduce((s, p) => s + p.x, 0) / poly.length;
        const cy = poly.reduce((s, p) => s + p.y, 0) / poly.length;
        ctx.fillStyle = '#000';
        ctx.font = `${13 / k}px system-ui`;
        ctx.textAlign = 'center';
        ctx.fillText(names[i] ?? `Room ${i + 1}`, cx, cy);
        if (scaleValid) {
          const area = polygonArea(poly.map((p) => ({ x: p.x * mmPerPx, y: p.y * mmPerPx })));
          ctx.fillText(formatArea(area), cx, cy + 15 / k);
        }
      });
    }
    for (const w of detect.walls) {
      if (show.walls) {
        ctx.strokeStyle = 'rgba(220, 40, 40, 0.85)';
        ctx.lineWidth = w.thickness;
        ctx.beginPath();
        ctx.moveTo(w.a.x, w.a.y);
        ctx.lineTo(w.b.x, w.b.y);
        ctx.stroke();
      }
      if (show.openings) {
        const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
        const ux = (w.b.x - w.a.x) / len;
        const uy = (w.b.y - w.a.y) / len;
        for (const o of w.openings) {
          const s = o.offset - o.width / 2;
          const e = o.offset + o.width / 2;
          ctx.strokeStyle = o.kind === 'door' ? '#1e9e4a' : '#1e6fd9';
          ctx.lineWidth = w.thickness + 4;
          ctx.beginPath();
          ctx.moveTo(w.a.x + ux * s, w.a.y + uy * s);
          ctx.lineTo(w.a.x + ux * e, w.a.y + uy * e);
          ctx.stroke();
        }
      }
    }
  }, [analysis, show, mmPerPx, scaleValid]);

  const accept = async () => {
    if (!analysis || !file || !scaleValid) return;
    const assetId = await putAsset(file);
    const background = { assetId, x: 0, y: 0, scale: mmPerPx * analysis.factor, opacity: 0.35 };

    if (target === 'new') {
      const floors = [...project.floors].sort((a, b) => a.elevation - b.elevation);
      const top = floors.at(-1)!;
      const f = newFloor(newName || 'New floor', top.elevation + top.height + 200);
      Object.assign(f, toFloorGeometry(analysis, { mmPerPx, ...show, wallHeight: f.height }), { background });
      update((p) => p.floors.push(f));
      setFloor(f.id);
    } else {
      const existing = project.floors.find((f) => f.id === target)!;
      const hasContent = existing.walls.length || existing.areas.length || existing.openings.length;
      if (hasContent && !confirm(`Replace walls, doors, windows and rooms on "${existing.name}"? Furniture is kept.`)) return;
      setFloor(target);
      const geo = toFloorGeometry(analysis, { mmPerPx, ...show, wallHeight: existing.height });
      update((p) => {
        const f = p.floors.find((x) => x.id === target)!;
        Object.assign(f, geo, { background });
      });
    }
    useStore.getState().requestFit();
    close();
  };

  const counts = analysis && {
    walls: analysis.detect.walls.length,
    doors: analysis.detect.walls.flatMap((w) => w.openings).filter((o) => o.kind === 'door').length,
    windows: analysis.detect.walls.flatMap((w) => w.openings).filter((o) => o.kind === 'window').length,
    rooms: analysis.detect.rooms.length,
  };

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <header>
          <h2>Import floorplan</h2>
          <button onClick={close}>✕</button>
        </header>

        {phase === 'pick' && (
          <div className="import-pick">
            <p>
              Upload an image of one floor (PNG or JPG). Walls, doors, windows and rooms are detected automatically, and the
              scale is read from the printed dimensions. Works best on clean estate-agent plans.
            </p>
            <label className="file-button primary">
              Choose image…
              <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && run(e.target.files[0])} />
            </label>
            {error && <p className="error">{error}</p>}
          </div>
        )}

        {phase === 'running' && (
          <div className="import-pick">
            <p>{step.text}…</p>
            <progress value={step.fraction} max={1} />
            <p className="muted">First run downloads text-recognition data (about 10 MB).</p>
          </div>
        )}

        {phase === 'review' && analysis && counts && (
          <div className="import-review">
            <canvas ref={canvasRef} />
            <div className="import-side">
              <h3>Detected</h3>
              <label>
                <input type="checkbox" checked={show.walls} onChange={(e) => setShow({ ...show, walls: e.target.checked })} /> {counts.walls}{' '}
                walls <span className="dot" style={{ background: '#dc2828' }} />
              </label>
              <label>
                <input type="checkbox" checked={show.openings} disabled={!show.walls} onChange={(e) => setShow({ ...show, openings: e.target.checked })} />{' '}
                {counts.doors} doors <span className="dot" style={{ background: '#1e9e4a' }} />, {counts.windows} windows{' '}
                <span className="dot" style={{ background: '#1e6fd9' }} />
              </label>
              <label>
                <input type="checkbox" checked={show.rooms} onChange={(e) => setShow({ ...show, rooms: e.target.checked })} /> {counts.rooms} rooms
              </label>

              <h3>Scale</h3>
              <label className="field">
                <span>mm per px</span>
                <input value={scaleText} onChange={(e) => setScaleText(e.target.value)} />
              </label>
              {analysis.scale ? (
                <p className="muted">
                  Read from dimensions: {analysis.scale.inliers} of {analysis.scale.total} labels agree.
                  {analysis.scale.inliers < 3 && ' Low confidence – check room areas.'}
                </p>
              ) : (
                <p className="error">No dimensions found. Enter a scale, or import and use “Calibrate” afterwards.</p>
              )}
              <p className="muted">Check the room areas in the preview against the plan. You can recalibrate later with the Calibrate tool.</p>

              <h3>Put on floor</h3>
              <select value={target} onChange={(e) => setTarget(e.target.value)}>
                {project.floors.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
                <option value="new">+ New floor…</option>
              </select>
              {target === 'new' && (
                <label className="field">
                  <span>Name</span>
                  <input value={newName} onChange={(e) => setNewName(e.target.value)} />
                </label>
              )}

              <div className="import-actions">
                <button onClick={() => setPhase('pick')}>Back</button>
                <button className="active" disabled={!scaleValid} onClick={accept}>
                  Create
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
