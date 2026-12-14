import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, PointerLockControls, Sky } from '@react-three/drei';
import { catalogEntry } from '../catalog';
import { blockedAt } from '../floorOps';
import { centroid, dist, polygonArea } from '../geometry';
import { useStore } from '../store';
import type { Area, Floor, Item, Opening, Wall } from '../types';

// Plan (x, y) in mm maps to 3D (x, z) in metres; y is up.
const M = 1 / 1000;

function WallMesh({ wall, openings }: { wall: Wall; openings: Opening[] }) {
  const len = dist(wall.a, wall.b);
  const angle = Math.atan2(wall.b.y - wall.a.y, wall.b.x - wall.a.x);
  const H = wall.height;

  // Split the wall into solid boxes around each opening: [start, end, bottom, top] in mm.
  const pieces: [number, number, number, number][] = [];
  let cursor = 0;
  for (const o of [...openings].sort((a, b) => a.offset - b.offset)) {
    const s = Math.max(cursor, o.offset - o.width / 2);
    const e = Math.min(len, o.offset + o.width / 2);
    if (s > cursor) pieces.push([cursor, s, 0, H]);
    if (o.sill > 0) pieces.push([s, e, 0, o.sill]);
    if (o.sill + o.height < H) pieces.push([s, e, o.sill + o.height, H]);
    if (o.kind === 'window') pieces.push([s, e, -1, -1]); // marker for glass
    cursor = Math.max(cursor, e);
  }
  if (cursor < len) pieces.push([cursor, len, 0, H]);

  return (
    <group position={[wall.a.x * M, 0, wall.a.y * M]} rotation={[0, -angle, 0]}>
      {pieces.map(([s, e, b, t], i) => {
        if (b === -1) return null;
        return (
          <mesh key={i} position={[((s + e) / 2) * M, ((b + t) / 2) * M, 0]} castShadow receiveShadow>
            <boxGeometry args={[(e - s) * M, (t - b) * M, wall.thickness * M]} />
            <meshStandardMaterial color={wall.color} />
          </mesh>
        );
      })}
      {openings
        .filter((o) => o.kind === 'window')
        .map((o) => (
          <mesh key={o.id} position={[o.offset * M, (o.sill + o.height / 2) * M, 0]}>
            <boxGeometry args={[o.width * M, o.height * M, 0.01]} />
            <meshStandardMaterial color="#9fd0ff" transparent opacity={0.35} />
          </mesh>
        ))}
    </group>
  );
}

function AreaMesh({ area }: { area: Area }) {
  const geom = useMemo(() => {
    const shape = new THREE.Shape(area.points.map((p) => new THREE.Vector2(p.x * M, -p.y * M)));
    return new THREE.ShapeGeometry(shape);
  }, [area.points]);
  return (
    <mesh geometry={geom} rotation={[-Math.PI / 2, 0, 0]} position={[0, area.kind === 'room' ? 0.01 : 0.005, 0]} receiveShadow>
      <meshStandardMaterial color={area.color} side={THREE.DoubleSide} />
    </mesh>
  );
}

function Box({ w, h, d, y, x = 0, z = 0, color }: { w: number; h: number; d: number; y: number; x?: number; z?: number; color: string }) {
  return (
    <mesh position={[x, y, z]} castShadow receiveShadow>
      <boxGeometry args={[w, h, d]} />
      <meshStandardMaterial color={color} />
    </mesh>
  );
}

function ItemMesh({ item }: { item: Item }) {
  const w = item.width * M;
  const d = item.depth * M;
  const h = item.height * M;
  const c = item.color;
  const shape = catalogEntry(item.catalogId).shape;

  let body: ReactNode;
  switch (shape) {
    case 'sofa':
      body = (
        <>
          <Box w={w} h={h * 0.5} d={d} y={h * 0.25} color={c} />
          <Box w={w} h={h * 0.5} d={d * 0.2} y={h * 0.75} z={-d * 0.4} color={c} />
          <Box w={w * 0.1} h={h * 0.25} d={d} y={h * 0.625} x={-w * 0.45} color={c} />
          <Box w={w * 0.1} h={h * 0.25} d={d} y={h * 0.625} x={w * 0.45} color={c} />
        </>
      );
      break;
    case 'bed':
      body = (
        <>
          <Box w={w} h={h * 0.6} d={d} y={h * 0.3} color="#8b6b4a" />
          <Box w={w * 0.96} h={h * 0.4} d={d * 0.96} y={h * 0.8} color={c} />
          <Box w={w} h={h * 1.8} d={0.05} y={h * 0.9} z={-d / 2} color="#8b6b4a" />
        </>
      );
      break;
    case 'table':
    case 'chair': {
      const leg = Math.min(w, d) * 0.08;
      const seat = shape === 'chair' ? h * 0.5 : h;
      const legs = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => [sx, sz] as const));
      body = (
        <>
          <Box w={w} h={0.04} d={d} y={seat - 0.02} color={c} />
          {legs.map(([sx, sz], i) => (
            <Box key={i} w={leg} h={seat - 0.04} d={leg} y={(seat - 0.04) / 2} x={sx * (w / 2 - leg)} z={sz * (d / 2 - leg)} color={c} />
          ))}
          {shape === 'chair' && <Box w={w} h={h - seat} d={0.04} y={seat + (h - seat) / 2} z={-d / 2 + 0.02} color={c} />}
        </>
      );
      break;
    }
    case 'tree':
      body = (
        <>
          <mesh position={[0, h * 0.2, 0]} castShadow>
            <cylinderGeometry args={[w * 0.04, w * 0.06, h * 0.4]} />
            <meshStandardMaterial color="#6b4a2f" />
          </mesh>
          <mesh position={[0, h * 0.65, 0]} scale={[w / 2, h * 0.35, d / 2]} castShadow>
            <sphereGeometry args={[1, 16, 12]} />
            <meshStandardMaterial color={c} />
          </mesh>
        </>
      );
      break;
    case 'bush':
      body = (
        <mesh position={[0, h / 2, 0]} scale={[w / 2, h / 2, d / 2]} castShadow>
          <sphereGeometry args={[1, 16, 12]} />
          <meshStandardMaterial color={c} />
        </mesh>
      );
      break;
    default:
      body = <Box w={w} h={h} d={d} y={h / 2} color={c} />;
  }

  return (
    <group position={[item.x * M, 0, item.y * M]} rotation={[0, (-item.rotation * Math.PI) / 180, 0]}>
      {body}
    </group>
  );
}

function FloorMesh({ floor }: { floor: Floor }) {
  return (
    <group position={[0, floor.elevation * M, 0]}>
      {floor.areas.map((a) => (
        <AreaMesh key={a.id} area={a} />
      ))}
      {floor.walls.map((w) => (
        <WallMesh key={w.id} wall={w} openings={floor.openings.filter((o) => o.wallId === w.id)} />
      ))}
      {floor.items.map((i) => (
        <ItemMesh key={i.id} item={i} />
      ))}
    </group>
  );
}

export default function Viewer3D() {
  const project = useStore((s) => s.project);
  const floorId = useStore((s) => s.floorId);
  const all = useStore((s) => s.show3dAllFloors);
  const toggle = useStore((s) => s.toggle3dAllFloors);
  const walk = useStore((s) => s.walking);
  const setWalk = useStore((s) => s.setWalking);
  const [locked, setLocked] = useState(false);
  useEffect(() => () => setWalk(false), [setWalk]);

  const current = project.floors.find((f) => f.id === floorId)!;
  const floors = all ? project.floors.filter((f) => f.elevation <= current.elevation) : [current];

  // Centre of the current floor's content. Keyed on the bounds so ordinary edits don't move the camera.
  const bounds = useMemo(() => {
    const pts = [...current.walls.flatMap((w) => [w.a, w.b]), ...current.areas.flatMap((a) => a.points)];
    if (!pts.length) return { x: 0, y: 0, key: 'empty' };
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const y = (Math.min(...ys) + Math.max(...ys)) / 2;
    return { x, y, key: `${current.id}:${current.background?.assetId ?? ''}:${current.walls.length > 0}` };
  }, [current]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const target = useMemo(() => new THREE.Vector3(bounds.x * M, current.elevation * M, bounds.y * M), [bounds.key]);

  return (
    <div className="viewer3d">
      <Canvas shadows camera={{ position: [target.x + 10, target.y + 12, target.z + 14], fov: 50, near: 0.05, far: 2000 }}>
        <Sky sunPosition={[50, 40, 30]} />
        <ambientLight intensity={0.6} />
        <directionalLight
          position={[target.x + 20, 30, target.z + 15]}
          intensity={1.4}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-40}
          shadow-camera-right={40}
          shadow-camera-top={40}
          shadow-camera-bottom={-40}
        />
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
          <planeGeometry args={[1000, 1000]} />
          <meshStandardMaterial color="#c8d8b0" />
        </mesh>
        {floors.map((f) => (
          <FloorMesh key={f.id} floor={f} />
        ))}
        {walk ? (
          <>
            <PointerLockControls makeDefault onLock={() => setLocked(true)} onUnlock={() => setLocked(false)} />
            <Walker floor={current} start={bounds} />
          </>
        ) : (
          <>
            <OrbitControls target={target} makeDefault maxPolarAngle={Math.PI / 2 - 0.02} />
            <CameraFollow target={target} />
          </>
        )}
      </Canvas>
      <div className="viewer-toggle">
        <label>
          <input type="checkbox" checked={all} onChange={toggle} /> Show floors below
        </label>
        <button className={walk ? 'active' : ''} onClick={() => setWalk(!walk)}>
          {walk ? 'Exit walk' : 'Walk'}
        </button>
      </div>
      {walk && !locked && (
        <div className="walk-hint">Click the 3D view to look around. W A S D / arrows to walk, Shift to run, Esc to release the mouse.</div>
      )}
    </div>
  );
}

const EYE_HEIGHT = 1650; // mm

/** Moves the orbit camera along when the floor's content centre moves (import, floor switch, exit walk). */
function CameraFollow({ target }: { target: THREE.Vector3 }) {
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    camera.position.set(target.x + 10, target.y + 12, target.z + 14);
    camera.lookAt(target);
  }, [camera, target]);
  return null;
}

/** First-person movement at eye height on the current floor, with wall collision. */
function Walker({ floor, start }: { floor: Floor; start: { x: number; y: number } }) {
  const camera = useThree((s) => s.camera);
  const keys = useRef(new Set<string>());
  const floorRef = useRef(floor);
  floorRef.current = floor;

  useEffect(() => {
    // Start in the middle of the largest room, or the centre of the plan.
    const rooms = [...floor.areas.filter((a) => a.kind === 'room')].sort((a, b) => polygonArea(b.points) - polygonArea(a.points));
    const s = rooms.length ? centroid(rooms[0].points) : start;
    camera.position.set(s.x * M, (floor.elevation + EYE_HEIGHT) * M, s.y * M);
    camera.rotation.set(0, 0, 0);
    const down = (e: KeyboardEvent) => keys.current.add(e.code);
    const up = (e: KeyboardEvent) => keys.current.delete(e.code);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
    // Only reposition when walk mode starts or the floor changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [floor.id]);

  useFrame((_, dt) => {
    const k = keys.current;
    const fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const side = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const f = floorRef.current;
    camera.position.y = (f.elevation + EYE_HEIGHT) * M;
    if (!fwd && !side) return;

    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    dir.y = 0;
    dir.normalize();
    const right = new THREE.Vector3(-dir.z, 0, dir.x);
    const move = dir.multiplyScalar(fwd).add(right.multiplyScalar(side)).normalize();
    const speed = (k.has('ShiftLeft') || k.has('ShiftRight') ? 3.5 : 1.4) * Math.min(dt, 0.1); // m per frame
    const cur = { x: camera.position.x / M, y: camera.position.z / M };
    const stuck = blockedAt(cur, f);
    // Try each axis separately so you slide along walls instead of stopping.
    const nx = { x: cur.x + (move.x * speed) / M, y: cur.y };
    if (stuck || !blockedAt(nx, f)) cur.x = nx.x;
    const nz = { x: cur.x, y: cur.y + (move.z * speed) / M };
    if (stuck || !blockedAt(nz, f)) cur.y = nz.y;
    camera.position.x = cur.x * M;
    camera.position.z = cur.y * M;
  });

  return null;
}
