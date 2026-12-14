// All lengths are integer millimetres. 2D plan: x right, y down.

export interface Point {
  x: number;
  y: number;
}

export interface Wall {
  id: string;
  a: Point;
  b: Point;
  thickness: number;
  height: number;
  color: string;
}

export type OpeningKind = 'door' | 'window';

export interface Opening {
  id: string;
  kind: OpeningKind;
  wallId: string;
  /** Distance from wall start (a) to opening centre. */
  offset: number;
  width: number;
  height: number;
  /** Height of bottom edge above the floor. */
  sill: number;
}

export type AreaKind = 'room' | 'outdoor';

export interface Area {
  id: string;
  kind: AreaKind;
  name: string;
  points: Point[];
  color: string;
}

export interface Item {
  id: string;
  catalogId: string;
  name: string;
  x: number;
  y: number;
  width: number;
  depth: number;
  height: number;
  /** Degrees, clockwise in plan view. */
  rotation: number;
  color: string;
}

export interface Background {
  dataUrl: string;
  x: number;
  y: number;
  /** Millimetres per image pixel. */
  scale: number;
  opacity: number;
}

export interface Floor {
  id: string;
  name: string;
  elevation: number;
  height: number;
  background?: Background;
  walls: Wall[];
  openings: Opening[];
  areas: Area[];
  items: Item[];
}

export interface Project {
  version: 1;
  name: string;
  floors: Floor[];
}

export type Selection =
  | { kind: 'wall' | 'opening' | 'area' | 'item'; id: string }
  | null;

export type Tool =
  | { kind: 'select' }
  | { kind: 'wall' }
  | { kind: 'area'; areaKind: AreaKind }
  | { kind: 'opening'; openingKind: OpeningKind }
  | { kind: 'item'; catalogId: string }
  | { kind: 'measure' }
  | { kind: 'calibrate' };
