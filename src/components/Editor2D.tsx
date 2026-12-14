import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { Arc, Circle, Group, Image as KImage, Layer, Line, Rect, Shape, Stage, Text, Transformer } from 'react-konva';
import { create } from 'zustand';
import { useAssetImage } from '../assets';
import { catalogEntry } from '../catalog';
import { splitWallsAtPoint } from '../floorOps';
import { centroid, dist, formatArea, formatLength, pointAlong, polygonArea, projectOnSegment, snap, snapPoint } from '../geometry';
import { uid, useFloor, useStore } from '../store';
import type { Area, Floor, Item, Opening, Point, SelRef, Tool, Wall } from '../types';

export const stageHandle: { current: Konva.Stage | null } = { current: null };

const SELECT_COLOR = '#2f80ed';

/**
 * Fast-changing pointer state lives in its own tiny store, so moving the mouse
 * only re-renders the overlay layer and not the whole plan.
 */
const useOverlay = create<{ cursor: Point | null; box: { a: Point; b: Point } | null }>(() => ({ cursor: null, box: null }));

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

/** Intersection of line p1-p2 with segment a-b (or null if parallel / outside the segment). */
function intersectLineSegment(p1: Point, p2: Point, a: Point, b: Point): Point | null {
  const d1x = p2.x - p1.x;
  const d1y = p2.y - p1.y;
  const d2x = b.x - a.x;
  const d2y = b.y - a.y;
  const den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < 1e-9) return null;
  const u = ((a.x - p1.x) * d1y - (a.y - p1.y) * d1x) / den;
  if (u < 0 || u > 1) return null;
  return { x: Math.round(a.x + d2x * u), y: Math.round(a.y + d2y * u) };
}

export default function Editor2D() {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Konva.Stage>(null);
  const trRef = useRef<Konva.Transformer>(null);
  const itemRefs = useRef(new Map<string, Konva.Group>());
  const boxStart = useRef<Point | null>(null);
  const suppressClick = useRef(false);

  const [size, setSize] = useState({ width: 800, height: 600 });
  const [scale, setScale] = useState(0.1); // pixels per mm (1 m = 100 px)
  const [pos, setPos] = useState({ x: 100, y: 100 });
  const [draft, setDraft] = useState<Point[]>([]);
  const [move, setMove] = useState<{ from: Point; to: Point } | null>(null);
  const [shiftDown, setShiftDown] = useState(false);

  const storedFloor = useFloor();
  const floor = useMemo(() => withMovedPoint(storedFloor, move), [storedFloor, move]);
  const lowerFloor = useStore((s) => {
    const sorted = [...s.project.floors].sort((a, b) => a.elevation - b.elevation);
    const i = sorted.findIndex((f) => f.id === s.floorId);
    return i > 0 ? sorted[i - 1] : null;
  });
  const { tool, selection, gridStep, update, select, toggleSelect, moveSelection, setTool, fitRequest } = useStore();
  const bgImage = useAssetImage(floor.background?.assetId);

  // Zoom to fit the floor's content on floor change, after imports, and on request (F key / button).
  useEffect(() => {
    const f = useStore.getState().project.floors.find((x) => x.id === storedFloor.id);
    if (!f) return;
    const pts = [...f.walls.flatMap((w) => [w.a, w.b]), ...f.areas.flatMap((a) => a.points), ...f.items];
    if (!pts.length) return;
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const x0 = Math.min(...xs) - 1000;
    const x1 = Math.max(...xs) + 1000;
    const y0 = Math.min(...ys) - 1000;
    const y1 = Math.max(...ys) + 1000;
    const el = containerRef.current!;
    const s = Math.min(2, Math.max(0.005, Math.min(el.clientWidth / (x1 - x0), el.clientHeight / (y1 - y0))));
    setScale(s);
    setPos({ x: el.clientWidth / 2 - ((x0 + x1) / 2) * s, y: el.clientHeight / 2 - ((y0 + y1) / 2) * s });
  }, [storedFloor.id, fitRequest]);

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
    useOverlay.setState({ cursor: null, box: null });
  }, [tool, storedFloor.id]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDraft([]);
      if (e.key === 'Shift') setShiftDown(true);
    };
    const up = (e: KeyboardEvent) => e.key === 'Shift' && setShiftDown(false);
    const blur = () => setShiftDown(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);

  const single = selection.length === 1 ? selection[0] : null;
  const multi = selection.length > 1;

  useEffect(() => {
    const tr = trRef.current;
    if (!tr) return;
    const node = single?.kind === 'item' ? itemRefs.current.get(single.id) : undefined;
    tr.nodes(node ? [node] : []);
    tr.getLayer()?.batchDraw();
  }, [single, floor.items]);

  const tol = 12 / scale;

  /** Snaps to wall ends, then wall centre lines (for T-junctions), then the grid. */
  const snapWorld = (p: Point, shift: boolean, exclude: string[] = []): Point => {
    const last = draft.at(-1);
    const walls = floor.walls.filter((w) => !exclude.includes(w.id));
    if (shift && last) {
      const dx = Math.abs(p.x - last.x);
      const dy = Math.abs(p.y - last.y);
      p = dx > dy ? { x: p.x, y: last.y } : { x: last.x, y: p.y };
    }
    for (const w of walls) {
      for (const e of [w.a, w.b]) if (dist(e, p) < tol) return e;
    }
    for (const w of walls) {
      const r = projectOnSegment(p, w.a, w.b);
      if (r.distance >= Math.max(tol, w.thickness / 2)) continue;
      if (shift && last) {
        const hit = intersectLineSegment(last, p, w.a, w.b);
        if (hit) return hit;
        continue;
      }
      const q = pointAlong(w.a, w.b, r.along);
      return { x: Math.round(q.x), y: Math.round(q.y) };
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

  const onMouseDown = (e: KonvaEventObject<MouseEvent>) => {
    if (tool.kind !== 'select' || e.evt.button !== 0 || !e.evt.shiftKey || e.target !== stageRef.current) return;
    const p = pointer();
    boxStart.current = p;
    useOverlay.setState({ box: { a: p, b: p } });
  };

  const onMouseMove = (e: KonvaEventObject<MouseEvent>) => {
    if (boxStart.current) {
      useOverlay.setState({ box: { a: boxStart.current, b: pointer() } });
      return;
    }
    if (tool.kind === 'select') return;
    useOverlay.setState({
      cursor: tool.kind === 'item' || tool.kind === 'opening' ? pointer() : snapWorld(pointer(), e.evt.shiftKey),
    });
  };

  const onMouseUp = () => {
    const a = boxStart.current;
    if (!a) return;
    boxStart.current = null;
    const b = pointer();
    useOverlay.setState({ box: null });
    if (dist(a, b) < 3 / scale) return;
    suppressClick.current = true;
    const x0 = Math.min(a.x, b.x);
    const x1 = Math.max(a.x, b.x);
    const y0 = Math.min(a.y, b.y);
    const y1 = Math.max(a.y, b.y);
    const inside = (p: Point) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
    const hits: SelRef[] = [
      ...floor.walls.filter((w) => inside(w.a) && inside(w.b)).map((w) => ({ kind: 'wall' as const, id: w.id })),
      ...floor.areas.filter((x) => x.points.every(inside)).map((x) => ({ kind: 'area' as const, id: x.id })),
      ...floor.items.filter((i) => inside(i)).map((i) => ({ kind: 'item' as const, id: i.id })),
    ];
    const merged = [...selection.filter((r) => r.kind !== 'opening')];
    for (const h of hits) if (!merged.some((r) => r.kind === h.kind && r.id === h.id)) merged.push(h);
    select(merged);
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
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (tool.kind === 'select') {
      if (e.target === stageRef.current && !e.evt.shiftKey) select(null);
      return;
    }
    const raw = pointer();
    const p = snapWorld(raw, e.evt.shiftKey);

    switch (tool.kind) {
      case 'wall': {
        const last = draft.at(-1);
        if (last && dist(last, p) > 0) {
          update((_, f) => {
            const id = uid();
            f.walls.push({ id, a: last, b: p, thickness: 150, height: f.height, color: '#f2f2f2' });
            // Ending on the middle of another wall makes a T-junction: split that wall so they connect.
            splitWallsAtPoint(f, last, [id]);
            splitWallsAtPoint(f, p, [id]);
          });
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
        update((_, f) =>
          f.openings.push({
            id: uid(),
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
        const answer = window.prompt(`Measured ${formatLength(measured)}. Enter the REAL distance in cm:`);
        const real = Number(answer?.replace(',', '.')) * 10;
        if (real > 0 && measured > 0) {
          const k = real / measured;
          // Rescale everything on the floor around the first point (image, walls, rooms, openings).
          const sc = (q: Point): Point => ({ x: Math.round(first.x + (q.x - first.x) * k), y: Math.round(first.y + (q.y - first.y) * k) });
          update((_, f) => {
            if (f.background) {
              const bg = f.background;
              bg.scale *= k;
              Object.assign(bg, sc(bg));
            }
            for (const w of f.walls) {
              w.a = sc(w.a);
              w.b = sc(w.b);
              w.thickness = Math.round(w.thickness * k);
            }
            for (const o of f.openings) {
              o.offset = Math.round(o.offset * k);
              o.width = Math.round(o.width * k);
            }
            for (const a of f.areas) a.points = a.points.map(sc);
            for (const i of f.items) Object.assign(i, sc(i));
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
  const isSelected = (kind: SelRef['kind'], id: string) => selection.some((r) => r.kind === kind && r.id === id);
  const grouped = (kind: SelRef['kind'], id: string) => multi && isSelected(kind, id);
  const selectable = tool.kind === 'select';

  const clickSelect = (e: KonvaEventObject<MouseEvent>, ref: SelRef) => {
    e.cancelBubble = true;
    if (e.evt.shiftKey) toggleSelect(ref);
    else select(ref);
  };

  const renderArea = (a: Area, inGroup: boolean) => {
    const c = centroid(a.points);
    const sel = isSelected('area', a.id);
    return (
      <Group
        key={a.id}
        draggable={selectable && sel && !inGroup}
        listening={selectable}
        onClick={(e) => clickSelect(e, { kind: 'area', id: a.id })}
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
          onDblClick={(e) => {
            if (!sel || inGroup) return;
            e.cancelBubble = true;
            const p = pointer();
            let best = 0;
            let bestD = Infinity;
            a.points.forEach((q, i) => {
              const d = projectOnSegment(p, q, a.points[(i + 1) % a.points.length]).distance;
              if (d < bestD) {
                bestD = d;
                best = i;
              }
            });
            const np = snapPoint(p, gridStep);
            update((_, f) => f.areas.find((x) => x.id === a.id)!.points.splice(best + 1, 0, np));
          }}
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
  };

  const renderWall = (w: Wall) => {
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
          onClick={(e) => clickSelect(e, { kind: 'wall', id: w.id })}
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
  };

  const renderOpening = (o: Opening, inGroup: boolean) => {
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
        draggable={selectable && sel && !inGroup}
        onClick={(e) => clickSelect(e, { kind: 'opening', id: o.id })}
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
  };

  const renderItem = (it: Item, inGroup: boolean) => {
    const entry = catalogEntry(it.catalogId);
    const round = entry.shape === 'tree' || entry.shape === 'bush';
    const sel = isSelected('item', it.id);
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
        draggable={selectable && !inGroup}
        onClick={(e) => clickSelect(e, { kind: 'item', id: it.id })}
        onDragStart={() => !sel && select({ kind: 'item', id: it.id })}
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
          <Circle
            radius={it.width / 2}
            scaleY={it.depth / it.width}
            fill={it.color}
            opacity={0.8}
            stroke={sel && inGroup ? SELECT_COLOR : '#2d5a29'}
            strokeWidth={sel && inGroup ? 2 : 1}
            strokeScaleEnabled={false}
          />
        ) : (
          <Rect
            x={-it.width / 2}
            y={-it.depth / 2}
            width={it.width}
            height={it.depth}
            fill={it.color}
            stroke={sel && inGroup ? SELECT_COLOR : '#333'}
            strokeWidth={sel && inGroup ? 2 : 1}
            strokeScaleEnabled={false}
            cornerRadius={Math.min(it.width, it.depth) * 0.05}
          />
        )}
        <Text text={it.name} fontSize={px(11)} width={it.width} offsetX={it.width / 2} offsetY={px(6)} align="center" fill="#222" listening={false} />
      </Group>
    );
  };

  const bg = floor.background;
  const bgNode = bgImage && bg && (
    <KImage image={bgImage} x={bg.x} y={bg.y} scaleX={bg.scale} scaleY={bg.scale} opacity={bg.opacity} listening={false} />
  );
  const bgGrouped = grouped('background', 'background');
  const areas = [...floor.areas].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'outdoor' ? -1 : 1));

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
        draggable={selectable && !shiftDown}
        onDragEnd={(e) => {
          if (e.target === stageRef.current) setPos({ x: e.target.x(), y: e.target.y() });
        }}
        onWheel={onWheel}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onClick={onStageClick}
        onDblClick={onDblClick}
        onContextMenu={(e) => {
          e.evt.preventDefault();
          setDraft([]);
        }}
      >
        <Layer listening={false}>
          <Rect x={view.x0} y={view.y0} width={view.x1 - view.x0} height={view.y1 - view.y0} fill="#fbfbf8" />
          {!bgGrouped && bgNode}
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
            <Line key={w.id} points={[w.a.x, w.a.y, w.b.x, w.b.y]} stroke="#000" opacity={0.12} strokeWidth={w.thickness} />
          ))}
        </Layer>

        <Layer>
          {areas.filter((a) => !grouped('area', a.id)).map((a) => renderArea(a, false))}
          {floor.walls.filter((w) => !grouped('wall', w.id)).map(renderWall)}
          {floor.openings.filter((o) => !grouped('wall', o.wallId)).map((o) => renderOpening(o, false))}
          {floor.items.filter((i) => !grouped('item', i.id)).map((i) => renderItem(i, false))}

          {multi && (
            <Group
              draggable={selectable}
              onDragMove={(e) => {
                if (e.target !== e.currentTarget) return;
                e.target.position(snapPoint(e.target.position(), e.evt.altKey ? 1 : gridStep));
              }}
              onDragEnd={(e) => {
                if (e.target !== e.currentTarget) return;
                const { x, y } = e.target.position();
                e.target.position({ x: 0, y: 0 });
                moveSelection(Math.round(x), Math.round(y));
              }}
            >
              {bgGrouped && bgNode}
              {areas.filter((a) => grouped('area', a.id)).map((a) => renderArea(a, true))}
              {floor.walls.filter((w) => grouped('wall', w.id)).map(renderWall)}
              {floor.openings.filter((o) => grouped('wall', o.wallId)).map((o) => renderOpening(o, true))}
              {floor.items.filter((i) => grouped('item', i.id)).map((i) => renderItem(i, true))}
            </Group>
          )}

          <Transformer ref={trRef} rotationSnaps={[0, 45, 90, 135, 180, 225, 270, 315]} ignoreStroke keepRatio={false} flipEnabled={false} />

          {single?.kind === 'area' &&
            (() => {
              const a = floor.areas.find((x) => x.id === single.id);
              if (!a) return null;
              return a.points.map((pt, i) => (
                <Circle
                  key={`${a.id}-${i}`}
                  x={pt.x}
                  y={pt.y}
                  radius={px(6)}
                  fill="#fff"
                  stroke={SELECT_COLOR}
                  strokeWidth={2}
                  strokeScaleEnabled={false}
                  draggable
                  onClick={(e) => {
                    e.cancelBubble = true;
                    if (e.evt.altKey && a.points.length > 3) {
                      update((_, f) => f.areas.find((x) => x.id === a.id)!.points.splice(i, 1));
                    }
                  }}
                  onDragStart={(e) => (e.cancelBubble = true)}
                  onDragMove={(e) => {
                    e.cancelBubble = true;
                    e.target.position(snapWorld(e.target.position(), false));
                  }}
                  onDragEnd={(e) => {
                    e.cancelBubble = true;
                    const np = snapWorld(e.target.position(), false);
                    update((_, f) => {
                      f.areas.find((x) => x.id === a.id)!.points[i] = np;
                    });
                  }}
                />
              ));
            })()}

          {single?.kind === 'wall' &&
            (() => {
              const w = storedFloor.walls.find((x) => x.id === single.id);
              if (!w) return null;
              return [w.a, w.b].map((orig, i) => {
                const shown = move && move.from.x === orig.x && move.from.y === orig.y ? move.to : orig;
                // Walls sharing this end move with it, so they must not be snap targets.
                const attached = storedFloor.walls
                  .filter((x) => (x.a.x === orig.x && x.a.y === orig.y) || (x.b.x === orig.x && x.b.y === orig.y))
                  .map((x) => x.id);
                return (
                  <Circle
                    key={i}
                    x={shown.x}
                    y={shown.y}
                    radius={px(7)}
                    fill="#fff"
                    stroke={SELECT_COLOR}
                    strokeWidth={2}
                    strokeScaleEnabled={false}
                    draggable
                    onDragStart={(e) => {
                      e.cancelBubble = true;
                      setMove({ from: orig, to: orig });
                    }}
                    onDragMove={(e) => {
                      e.cancelBubble = true;
                      const to = snapWorld(e.target.position(), false, attached);
                      e.target.position(to);
                      setMove({ from: orig, to });
                    }}
                    onDragEnd={(e) => {
                      e.cancelBubble = true;
                      const to = snapWorld(e.target.position(), false, attached);
                      setMove(null);
                      update((_, f) => {
                        const same = (p: Point) => p.x === orig.x && p.y === orig.y;
                        for (const wall of f.walls) {
                          if (same(wall.a)) wall.a = to;
                          if (same(wall.b)) wall.b = to;
                        }
                        splitWallsAtPoint(f, to, attached);
                      });
                    }}
                  />
                );
              });
            })()}
        </Layer>

        <OverlayLayer draft={draft} tool={tool} scale={scale} />
      </Stage>
      <ScaleBar scale={scale} />
      <button className="fit-button" onClick={() => useStore.getState().requestFit()} title="Zoom to fit (F)">
        Fit
      </button>
      <div className="hint">{toolHint(tool.kind)}</div>
    </div>
  );
}

/** Draft shapes, snapped cursor and selection box. The only part that re-renders on mouse move. */
function OverlayLayer({ draft, tool, scale }: { draft: Point[]; tool: Tool; scale: number }) {
  const cursor = useOverlay((s) => s.cursor);
  const box = useOverlay((s) => s.box);
  const px = (n: number) => n / scale;

  let draftNodes: ReactNode = null;
  if (draft.length) {
    if (tool.kind === 'measure' || tool.kind === 'calibrate') {
      const end = draft[1] ?? cursor;
      if (end) {
        const mid = { x: (draft[0].x + end.x) / 2, y: (draft[0].y + end.y) / 2 };
        draftNodes = (
          <>
            <Line points={[draft[0].x, draft[0].y, end.x, end.y]} stroke="#e2574c" strokeWidth={2} strokeScaleEnabled={false} dash={[6, 4]} />
            <Text x={mid.x} y={mid.y} text={formatLength(dist(draft[0], end))} fontSize={px(14)} fill="#e2574c" fontStyle="bold" />
          </>
        );
      }
    } else {
      const pts = [...draft, ...(cursor ? [cursor] : [])];
      const flat = pts.flatMap((p) => [p.x, p.y]);
      const last = draft.at(-1)!;
      draftNodes = (
        <>
          {tool.kind === 'wall' ? (
            <Line points={flat} stroke="#555" strokeWidth={150} opacity={0.5} />
          ) : (
            <Line points={flat} stroke={SELECT_COLOR} strokeWidth={2} strokeScaleEnabled={false} fill="rgba(47,128,237,0.15)" closed={pts.length > 2} />
          )}
          {cursor && <Text x={cursor.x + px(10)} y={cursor.y + px(10)} text={formatLength(dist(last, cursor))} fontSize={px(13)} fill="#333" />}
          {draft.map((p, i) => (
            <Circle key={i} x={p.x} y={p.y} radius={px(4)} fill={SELECT_COLOR} />
          ))}
        </>
      );
    }
  }

  return (
    <Layer listening={false}>
      {draftNodes}
      {cursor && tool.kind !== 'select' && tool.kind !== 'item' && tool.kind !== 'opening' && (
        <Circle x={cursor.x} y={cursor.y} radius={px(4)} stroke={SELECT_COLOR} strokeWidth={1.5} strokeScaleEnabled={false} />
      )}
      {box && (
        <Rect
          x={Math.min(box.a.x, box.b.x)}
          y={Math.min(box.a.y, box.b.y)}
          width={Math.abs(box.b.x - box.a.x)}
          height={Math.abs(box.b.y - box.a.y)}
          fill="rgba(47,128,237,0.1)"
          stroke={SELECT_COLOR}
          strokeWidth={1}
          strokeScaleEnabled={false}
          dash={[4, 3]}
        />
      )}
    </Layer>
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
      return 'Click to place wall points. Shift = straight lines. Ending on a wall connects to it. Double-click / Esc to stop.';
    case 'area':
      return 'Click corners. Click the first point or double-click to close the area.';
    case 'opening':
      return 'Click on a wall to place the opening.';
    case 'item':
      return 'Click to place the object.';
    case 'measure':
      return 'Click two points to measure.';
    case 'calibrate':
      return 'Click two points with a known distance, then enter the real length.';
    default:
      return 'Drag to pan, scroll to zoom. Shift+click / Shift+drag to multi-select, Ctrl+A selects the floor, arrows nudge.';
  }
}
