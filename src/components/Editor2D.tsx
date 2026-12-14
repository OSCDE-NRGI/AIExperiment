import { useEffect, useMemo, useRef, useState } from 'react';
import Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { Arc, Circle, Group, Image as KImage, Layer, Line, Rect, Shape, Stage, Text, Transformer } from 'react-konva';
import { catalogEntry } from '../catalog';
import { centroid, dist, formatArea, formatLength, pointAlong, polygonArea, projectOnSegment, snap, snapPoint } from '../geometry';
import { uid, useFloor, useStore } from '../store';
import type { Floor, Point, Wall } from '../types';

export const stageHandle: { current: Konva.Stage | null } = { current: null };

const SELECT_COLOR = '#2f80ed';

function useImage(src?: string) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!src) return setImg(null);
    const i = new window.Image();
    i.onload = () => setImg(i);
    i.src = src;
  }, [src]);
  return img;
}

function wallAngle(w: Wall) {
  return (Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x) * 180) / Math.PI;
}

/** Floor with any in-progress endpoint drag applied, so walls follow live. */
function withMovedPoint(floor: Floor, move: { from: Point; to: Point } | null): Floor {
  if (!move) return floor;
  const same = (p: Point) => p.x === move.from.x && p.y === move.from.y;
  return {
    ...floor,
    walls: floor.walls.map((w) => ({ ...w, a: same(w.a) ? move.to : w.a, b: same(w.b) ? move.to : w.b })),
  };
}

export default function Editor2D() {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const trRef = useRef<Konva.Transformer>(null);
  const itemRefs = useRef(new Map<string, Konva.Group>());

  const [size, setSize] = useState({ width: 800, height: 600 });
  const [scale, setScale] = useState(0.1); // pixels per mm (1 m = 100 px)
  const [pos, setPos] = useState({ x: 100, y: 100 });
  const [draft, setDraft] = useState<Point[]>([]);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [move, setMove] = useState<{ from: Point; to: Point } | null>(null);

  const storedFloor = useFloor();
  const floor = useMemo(() => withMovedPoint(storedFloor, move), [storedFloor, move]);
  const lowerFloor = useStore((s) => {
    const sorted = [...s.project.floors].sort((a, b) => a.elevation - b.elevation);
    const i = sorted.findIndex((f) => f.id === s.floorId);
    return i > 0 ? sorted[i - 1] : null;
  });
  const { tool, selection, gridStep, update, select, setTool } = useStore();
  const bgImage = useImage(floor.background?.dataUrl);

  useEffect(() => {
    const el = containerRef.current!;
    const ro = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    stageHandle.current = stageRef.current;
  });

  useEffect(() => {
    setDraft([]);
  }, [tool, storedFloor.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDraft([]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const tr = trRef.current;
    if (!tr) return;
    const node = selection?.kind === 'item' ? itemRefs.current.get(selection.id) : undefined;
    tr.nodes(node ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [selection, floor.items]);

  const tol = 12 / scale;

  const snapWorld = (p: Point, shift: boolean): Point => {
    const last = draft.at(-1);
    if (shift && last) {
      const dx = Math.abs(p.x - last.x);
      const dy = Math.abs(p.y - last.y);
      p = dx > dy ? { x: p.x, y: last.y } : { x: last.x, y: p.y };
    }
    for (const w of floor.walls) {
      for (const e of [w.a, w.b]) if (dist(e, p) < tol) return e;
    }
    if (shift && last) {
      return p.y === last.y ? { x: snap(p.x, gridStep), y: p.y } : { x: p.x, y: snap(p.y, gridStep) };
    }
    return snapPoint(p, gridStep);
  };

  const pointer = (): Point => {
    const p = stageRef.current!.getRelativePointerPosition()!;
    return { x: p.x, y: p.y };
  };

  const nearestWall = (p: Point) => {
    let best: { wall: Wall; along: number } | null = null;
    let bestD = Infinity;
    for (const w of floor.walls) {
      const r = projectOnSegment(p, w.a, w.b);
      if (r.distance < bestD && r.distance < w.thickness / 2 + 300) {
        bestD = r.distance;
        best = { wall: w, along: r.along };
      }
    }
    return best;
  };

  const onWheel = (e: KonvaEventObject<WheelEvent>) => {
    e.evt.preventDefault();
    const stage = stageRef.current!;
    const ptr = stage.getPointerPosition()!;
    const world = { x: (ptr.x - pos.x) / scale, y: (ptr.y - pos.y) / scale };
    const next = Math.min(2, Math.max(0.005, scale * (e.evt.deltaY > 0 ? 1 / 1.15 : 1.15)));
    setScale(next);
    setPos({ x: ptr.x - world.x * next, y: ptr.y - world.y * next });
  };

  const onMouseMove = (e: KonvaEventObject<MouseEvent>) => {
    if (tool.kind === 'select') return;
    setCursor(tool.kind === 'item' || tool.kind === 'opening' ? pointer() : snapWorld(pointer(), e.evt.shiftKey));
  };

  const finishArea = (points: Point[]) => {
    if (tool.kind !== 'area' || points.length < 3) return;
    const areaKind = tool.areaKind;
    const n = floor.areas.filter((a) => a.kind === areaKind).length + 1;
    update((_, f) =>
      f.areas.push({
        id: uid(),
        kind: areaKind,
        name: areaKind === 'room' ? `Room ${n}` : `Garden ${n}`,
        points,
        color: areaKind === 'room' ? '#e8dcc8' : '#9cc97a',
      }),
    );
    setDraft([]);
  };

  const onStageClick = (e: KonvaEventObject<MouseEvent>) => {
    if (e.evt.button !== 0) return;
    if (tool.kind === 'select') {
      if (e.target === stageRef.current) select(null);
      return;
    }
    const raw = pointer();
    const p = snapWorld(raw, e.evt.shiftKey);

    switch (tool.kind) {
      case 'wall': {
        const last = draft.at(-1);
        if (last && dist(last, p) > 0) {
          update((_, f) => f.walls.push({ id: uid(), a: last, b: p, thickness: 150, height: f.height, color: '#f2f2f2' }));
        }
        setDraft([p]);
        break;
      }
      case 'area': {
        if (draft.length >= 3 && dist(draft[0], p) < tol) finishArea(draft);
        else setDraft([...draft, p]);
        break;
      }
      case 'opening': {
        const hit = nearestWall(raw);
        if (!hit) break;
        const isDoor = tool.openingKind === 'door';
        const width = isDoor ? 900 : 1200;
        const len = dist(hit.wall.a, hit.wall.b);
        const offset = Math.min(len - width / 2, Math.max(width / 2, snap(hit.along, 50)));
        const id = uid();
        update((_, f) =>
          f.openings.push({
            id,
            kind: tool.openingKind,
            wallId: hit.wall.id,
            offset,
            width,
            height: isDoor ? 2100 : 1200,
            sill: isDoor ? 0 : 900,
          }),
        );
        break;
      }
      case 'item': {
        const c = catalogEntry(tool.catalogId);
        const id = uid();
        update((_, f) =>
          f.items.push({
            id,
            catalogId: c.id,
            name: c.name,
            x: snap(raw.x, 50),
            y: snap(raw.y, 50),
            width: c.width,
            depth: c.depth,
            height: c.height,
            rotation: 0,
            color: c.color,
          }),
        );
        setTool({ kind: 'select' });
        select({ kind: 'item', id });
        break;
      }
      case 'measure': {
        setDraft(draft.length === 1 ? [draft[0], p] : [p]);
        break;
      }
      case 'calibrate': {
        if (draft.length !== 1) {
          setDraft([p]);
          break;
        }
        const first = draft[0];
        const measured = dist(first, p);
        setDraft([first, p]);
        const answer = window.prompt(`Measured ${formatLength(measured)} on the image. Enter the REAL distance in cm:`);
        const real = Number(answer?.replace(',', '.')) * 10;
        if (real > 0 && measured > 0 && floor.background) {
          const k = real / measured;
          update((_, f) => {
            const bg = f.background!;
            bg.scale *= k;
            bg.x = first.x + (bg.x - first.x) * k;
            bg.y = first.y + (bg.y - first.y) * k;
          });
          setTool({ kind: 'select' });
        }
        setDraft([]);
        break;
      }
    }
  };

  const onDblClick = () => {
    if (tool.kind === 'wall') setDraft([]);
    if (tool.kind === 'area') finishArea(draft);
  };

  // Visible world bounds, used for the grid.
  const view = {
    x0: -pos.x / scale,
    y0: -pos.y / scale,
    x1: (size.width - pos.x) / scale,
    y1: (size.height - pos.y) / scale,
  };

  const px = (n: number) => n / scale; // screen pixels -> world mm
  const isSelected = (kind: string, id: string) => selection?.kind === kind && selection.id === id;
  const selectable = tool.kind === 'select';

  const renderDraft = () => {
    if (!draft.length) return null;
    const pts = [...draft, ...(cursor && tool.kind !== 'measure' && tool.kind !== 'calibrate' ? [cursor] : [])];
    if (tool.kind === 'measure' || tool.kind === 'calibrate') {
      const end = draft[1] ?? cursor;
      if (!end) return null;
      const mid = { x: (draft[0].x + end.x) / 2, y: (draft[0].y + end.y) / 2 };
      return (
        <>
          <Line points={[draft[0].x, draft[0].y, end.x, end.y]} stroke="#e2574c" strokeWidth={2} strokeScaleEnabled={false} dash={[6, 4]} />
          <Text x={mid.x} y={mid.y} text={formatLength(dist(draft[0], end))} fontSize={px(14)} fill="#e2574c" fontStyle="bold" />
        </>
      );
    }
    const flat = pts.flatMap((p) => [p.x, p.y]);
    const last = draft.at(-1)!;
    return (
      <>
        {tool.kind === 'wall' ? (
          <Line points={flat} stroke="#555" strokeWidth={150} opacity={0.5} />
        ) : (
          <Line points={flat} stroke={SELECT_COLOR} strokeWidth={2} strokeScaleEnabled={false} fill="rgba(47,128,237,0.15)" closed={pts.length > 2} />
        )}
        {cursor && (
          <Text x={cursor.x + px(10)} y={cursor.y + px(10)} text={formatLength(dist(last, cursor))} fontSize={px(13)} fill="#333" />
        )}
        {draft.map((p, i) => (
          <Circle key={i} x={p.x} y={p.y} radius={px(4)} fill={SELECT_COLOR} />
        ))}
      </>
    );
  };

  return (
    <div ref={containerRef} className="editor2d" style={{ cursor: selectable ? 'default' : 'crosshair' }}>
      <Stage
        ref={stageRef}
        width={size.width}
        height={size.height}
        x={pos.x}
        y={pos.y}
        scaleX={scale}
        scaleY={scale}
        draggable={selectable}
        onDragEnd={(e) => {
          if (e.target === stageRef.current) setPos({ x: e.target.x(), y: e.target.y() });
        }}
        onWheel={onWheel}
        onMouseMove={onMouseMove}
        onClick={onStageClick}
        onDblClick={onDblClick}
        onContextMenu={(e) => {
          e.evt.preventDefault();
          setDraft([]);
        }}
      >
        <Layer listening={false}>
          <Rect x={view.x0} y={view.y0} width={view.x1 - view.x0} height={view.y1 - view.y0} fill="#fbfbf8" />
          {bgImage && floor.background && (
            <KImage
              image={bgImage}
              x={floor.background.x}
              y={floor.background.y}
              scaleX={floor.background.scale}
              scaleY={floor.background.scale}
              opacity={floor.background.opacity}
            />
          )}
          <Shape
            sceneFunc={(ctx) => {
              const minor = scale * 100 >= 8 ? 100 : scale * 1000 >= 8 ? 1000 : 10000;
              const drawLines = (step: number, color: string) => {
                ctx.beginPath();
                for (let x = Math.floor(view.x0 / step) * step; x <= view.x1; x += step) {
                  ctx.moveTo(x, view.y0);
                  ctx.lineTo(x, view.y1);
                }
                for (let y = Math.floor(view.y0 / step) * step; y <= view.y1; y += step) {
                  ctx.moveTo(view.x0, y);
                  ctx.lineTo(view.x1, y);
                }
                ctx.strokeStyle = color;
                ctx.lineWidth = 1 / scale;
                ctx.stroke();
              };
              drawLines(minor, '#ecece6');
              drawLines(minor * 10, '#d4d4cc');
            }}
          />
          {lowerFloor?.walls.map((w) => (
            <Line key={w.id} points={[w.a.x, w.a.y, w.b.x, w.b.y]} stroke="#000" opacity={0.08} strokeWidth={w.thickness} />
          ))}
        </Layer>

        <Layer>
          {[...floor.areas]
            .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'outdoor' ? -1 : 1))
            .map((a) => {
              const c = centroid(a.points);
              const sel = isSelected('area', a.id);
              return (
                <Group
                  key={a.id}
                  draggable={selectable && sel}
                  listening={selectable}
                  onClick={(e) => {
                    e.cancelBubble = true;
                    select({ kind: 'area', id: a.id });
                  }}
                  onDragEnd={(e) => {
                    const dx = snap(e.target.x(), gridStep);
                    const dy = snap(e.target.y(), gridStep);
                    e.target.position({ x: 0, y: 0 });
                    update((_, f) => {
                      const area = f.areas.find((x) => x.id === a.id)!;
                      area.points = area.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
                    });
                  }}
                >
                  <Line
                    points={a.points.flatMap((p) => [p.x, p.y])}
                    closed
                    fill={a.color}
                    opacity={a.kind === 'room' ? 0.85 : 0.7}
                    stroke={sel ? SELECT_COLOR : undefined}
                    strokeWidth={sel ? 2 : 0}
                    strokeScaleEnabled={false}
                  />
                  <Text
                    x={c.x}
                    y={c.y}
                    text={`${a.name}\n${formatArea(polygonArea(a.points))}`}
                    fontSize={px(13)}
                    align="center"
                    fill="#333"
                    offsetX={px(40)}
                    width={px(80)}
                    listening={false}
                  />
                </Group>
              );
            })}

          {floor.walls.map((w) => {
            const sel = isSelected('wall', w.id);
            const len = dist(w.a, w.b);
            const mid = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
            const ang = wallAngle(w);
            const upright = ang > 90 || ang < -90 ? ang + 180 : ang;
            return (
              <Group key={w.id}>
                <Line
                  points={[w.a.x, w.a.y, w.b.x, w.b.y]}
                  stroke={sel ? '#9cc3f5' : '#3a3a3a'}
                  strokeWidth={w.thickness}
                  lineCap="square"
                  listening={selectable}
                  hitStrokeWidth={Math.max(w.thickness, px(10))}
                  onClick={(e) => {
                    e.cancelBubble = true;
                    select({ kind: 'wall', id: w.id });
                  }}
                />
                <Text
                  x={mid.x}
                  y={mid.y}
                  rotation={upright}
                  text={formatLength(len)}
                  fontSize={px(11)}
                  fill="#666"
                  width={px(80)}
                  offsetX={px(40)}
                  offsetY={w.thickness / 2 + px(15)}
                  align="center"
                  listening={false}
                />
              </Group>
            );
          })}

          {floor.openings.map((o) => {
            const w = floor.walls.find((x) => x.id === o.wallId);
            if (!w) return null;
            const p = pointAlong(w.a, w.b, o.offset);
            const sel = isSelected('opening', o.id);
            const len = dist(w.a, w.b);
            return (
              <Group
                key={o.id}
                x={p.x}
                y={p.y}
                rotation={wallAngle(w)}
                listening={selectable}
                draggable={selectable && sel}
                onClick={(e) => {
                  e.cancelBubble = true;
                  select({ kind: 'opening', id: o.id });
                }}
                onDragMove={(e) => {
                  const r = projectOnSegment(e.target.position(), w.a, w.b);
                  const along = Math.min(len - o.width / 2, Math.max(o.width / 2, snap(r.along, 10)));
                  e.target.position(pointAlong(w.a, w.b, along));
                }}
                onDragEnd={(e) => {
                  const along = Math.round(projectOnSegment(e.target.position(), w.a, w.b).along);
                  update((_, f) => {
                    f.openings.find((x) => x.id === o.id)!.offset = along;
                  });
                }}
              >
                <Rect
                  x={-o.width / 2}
                  y={-w.thickness / 2 - 5}
                  width={o.width}
                  height={w.thickness + 10}
                  fill={o.kind === 'door' ? '#fff' : '#cfe8ff'}
                  stroke={sel ? SELECT_COLOR : '#3a3a3a'}
                  strokeWidth={sel ? 2 : 1}
                  strokeScaleEnabled={false}
                />
                {o.kind === 'door' && (
                  <Arc
                    x={-o.width / 2}
                    y={w.thickness / 2}
                    innerRadius={0}
                    outerRadius={o.width}
                    angle={90}
                    stroke="#888"
                    strokeWidth={1}
                    strokeScaleEnabled={false}
                    dash={[4, 4]}
                    listening={false}
                  />
                )}
              </Group>
            );
          })}

          {floor.items.map((it) => {
            const entry = catalogEntry(it.catalogId);
            const round = entry.shape === 'tree' || entry.shape === 'bush';
            return (
              <Group
                key={it.id}
                ref={(n) => {
                  if (n) itemRefs.current.set(it.id, n);
                  else itemRefs.current.delete(it.id);
                }}
                x={it.x}
                y={it.y}
                rotation={it.rotation}
                listening={selectable}
                draggable={selectable}
                onClick={(e) => {
                  e.cancelBubble = true;
                  select({ kind: 'item', id: it.id });
                }}
                onDragStart={() => select({ kind: 'item', id: it.id })}
                onDragEnd={(e) => {
                  const x = snap(e.target.x(), 10);
                  const y = snap(e.target.y(), 10);
                  update((_, f) => {
                    const item = f.items.find((i) => i.id === it.id)!;
                    item.x = x;
                    item.y = y;
                  });
                }}
                onTransformEnd={(e) => {
                  const n = e.target;
                  const width = Math.max(50, Math.round(it.width * n.scaleX()));
                  const depth = Math.max(50, Math.round(it.depth * n.scaleY()));
                  const rotation = Math.round(n.rotation());
                  const x = Math.round(n.x());
                  const y = Math.round(n.y());
                  n.scale({ x: 1, y: 1 });
                  update((_, f) => {
                    Object.assign(f.items.find((i) => i.id === it.id)!, { width, depth, rotation, x, y });
                  });
                }}
              >
                {round ? (
                  <Circle radius={it.width / 2} scaleY={it.depth / it.width} fill={it.color} opacity={0.8} stroke="#2d5a29" strokeWidth={1} strokeScaleEnabled={false} />
                ) : (
                  <Rect
                    x={-it.width / 2}
                    y={-it.depth / 2}
                    width={it.width}
                    height={it.depth}
                    fill={it.color}
                    stroke="#333"
                    strokeWidth={1}
                    strokeScaleEnabled={false}
                    cornerRadius={Math.min(it.width, it.depth) * 0.05}
                  />
                )}
                <Text
                  text={it.name}
                  fontSize={px(11)}
                  width={it.width}
                  offsetX={it.width / 2}
                  offsetY={px(6)}
                  align="center"
                  fill="#222"
                  listening={false}
                />
              </Group>
            );
          })}

          <Transformer
            ref={trRef}
            rotationSnaps={[0, 45, 90, 135, 180, 225, 270, 315]}
            ignoreStroke
            keepRatio={false}
            flipEnabled={false}
          />

          {selection?.kind === 'wall' &&
            (() => {
              const w = floor.walls.find((x) => x.id === selection.id);
              if (!w) return null;
              return [w.a, w.b].map((pt, i) => (
                <Circle
                  key={i}
                  x={pt.x}
                  y={pt.y}
                  radius={px(7)}
                  fill="#fff"
                  stroke={SELECT_COLOR}
                  strokeWidth={2}
                  strokeScaleEnabled={false}
                  draggable
                  onDragStart={(e) => {
                    e.cancelBubble = true;
                    const orig = i === 0 ? storedFloor.walls.find((x) => x.id === w.id)!.a : storedFloor.walls.find((x) => x.id === w.id)!.b;
                    setMove({ from: orig, to: orig });
                  }}
                  onDragMove={(e) => {
                    e.cancelBubble = true;
                    if (!move) return;
                    const to = snapPoint(e.target.position(), gridStep);
                    e.target.position(to);
                    setMove({ from: move.from, to });
                  }}
                  onDragEnd={(e) => {
                    e.cancelBubble = true;
                    if (!move) return;
                    const { from, to } = move;
                    setMove(null);
                    update((_, f) => {
                      const same = (p: Point) => p.x === from.x && p.y === from.y;
                      for (const wall of f.walls) {
                        if (same(wall.a)) wall.a = to;
                        if (same(wall.b)) wall.b = to;
                      }
                    });
                  }}
                />
              ));
            })()}
        </Layer>

        <Layer listening={false}>
          {renderDraft()}
          {cursor && tool.kind !== 'select' && tool.kind !== 'item' && tool.kind !== 'opening' && (
            <Circle x={cursor.x} y={cursor.y} radius={px(4)} stroke={SELECT_COLOR} strokeWidth={1.5} strokeScaleEnabled={false} />
          )}
        </Layer>
      </Stage>
      <ScaleBar scale={scale} />
      <div className="hint">{toolHint(tool.kind)}</div>
    </div>
  );
}

function ScaleBar({ scale }: { scale: number }) {
  const options = [100, 250, 500, 1000, 2000, 5000, 10000, 20000, 50000];
  const mm = options.find((o) => o * scale >= 80) ?? 50000;
  return (
    <div className="scalebar">
      <div style={{ width: mm * scale }} />
      <span>{mm >= 1000 ? `${mm / 1000} m` : `${mm / 10} cm`}</span>
    </div>
  );
}

function toolHint(kind: string) {
  switch (kind) {
    case 'wall':
      return 'Click to place wall points. Shift = straight lines. Double-click / Esc / right-click to stop.';
    case 'area':
      return 'Click corners. Click the first point or double-click to close the area.';
    case 'opening':
      return 'Click on a wall to place the opening.';
    case 'item':
      return 'Click to place the object.';
    case 'measure':
      return 'Click two points to measure.';
    case 'calibrate':
      return 'Click two points on the image with a known distance, then enter the real length.';
    default:
      return 'Drag empty space to pan, scroll to zoom. Click to select. Del to delete, Ctrl+Z / Ctrl+Y undo/redo.';
  }
}
