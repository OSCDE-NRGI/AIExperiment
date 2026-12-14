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
  /** Image blob id in the asset store (IndexedDB). */
  assetId: string;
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

export const PROJECT_VERSION = 2;

export interface Project {
  version: typeof PROJECT_VERSION;
  name: string;
  floors: Floor[];
}

export type SelKind = 'wall' | 'opening' | 'area' | 'item' | 'background';

export interface SelRef {
  kind: SelKind;
  id: string;
}

/** Everything currently selected on the active floor. Empty = nothing selected. */
export type Selection = SelRef[];

export type Tool =
  | { kind: 'select' }
  | { kind: 'wall' }
  | { kind: 'area'; areaKind: AreaKind }
  | { kind: 'opening'; openingKind: OpeningKind }
  | { kind: 'item'; catalogId: string }
  | { kind: 'measure' }
  | { kind: 'calibrate' };
