export type ItemShape = 'box' | 'sofa' | 'bed' | 'table' | 'chair' | 'tree' | 'bush';

export interface CatalogEntry {
  id: string;
  name: string;
  category: 'Living' | 'Bedroom' | 'Kitchen' | 'Bathroom' | 'Outdoor';
  shape: ItemShape;
  width: number;
  depth: number;
  height: number;
  color: string;
}

export const CATALOG: CatalogEntry[] = [
  { id: 'sofa', name: 'Sofa', category: 'Living', shape: 'sofa', width: 2000, depth: 900, height: 850, color: '#7a8ca3' },
  { id: 'armchair', name: 'Armchair', category: 'Living', shape: 'sofa', width: 850, depth: 850, height: 850, color: '#a3887a' },
  { id: 'coffee-table', name: 'Coffee table', category: 'Living', shape: 'table', width: 1200, depth: 600, height: 450, color: '#8b6b4a' },
  { id: 'tv-unit', name: 'TV unit', category: 'Living', shape: 'box', width: 1800, depth: 400, height: 500, color: '#444444' },
  { id: 'bookshelf', name: 'Bookshelf', category: 'Living', shape: 'box', width: 800, depth: 300, height: 2000, color: '#c9a66b' },
  { id: 'bed-double', name: 'Double bed', category: 'Bedroom', shape: 'bed', width: 1600, depth: 2000, height: 500, color: '#d9d4c7' },
  { id: 'bed-single', name: 'Single bed', category: 'Bedroom', shape: 'bed', width: 900, depth: 2000, height: 500, color: '#d9d4c7' },
  { id: 'wardrobe', name: 'Wardrobe', category: 'Bedroom', shape: 'box', width: 1000, depth: 600, height: 2100, color: '#eeeeee' },
  { id: 'dining-table', name: 'Dining table', category: 'Kitchen', shape: 'table', width: 1800, depth: 900, height: 750, color: '#8b6b4a' },
  { id: 'chair', name: 'Chair', category: 'Kitchen', shape: 'chair', width: 450, depth: 500, height: 900, color: '#5c4a3a' },
  { id: 'kitchen-unit', name: 'Kitchen unit', category: 'Kitchen', shape: 'box', width: 600, depth: 600, height: 900, color: '#f5f5f5' },
  { id: 'fridge', name: 'Fridge', category: 'Kitchen', shape: 'box', width: 600, depth: 650, height: 1850, color: '#dddddd' },
  { id: 'toilet', name: 'Toilet', category: 'Bathroom', shape: 'box', width: 400, depth: 650, height: 400, color: '#ffffff' },
  { id: 'shower', name: 'Shower', category: 'Bathroom', shape: 'box', width: 900, depth: 900, height: 50, color: '#cfe3ef' },
  { id: 'sink', name: 'Sink', category: 'Bathroom', shape: 'box', width: 600, depth: 450, height: 850, color: '#ffffff' },
  { id: 'tree', name: 'Tree', category: 'Outdoor', shape: 'tree', width: 4000, depth: 4000, height: 6000, color: '#3f7d3a' },
  { id: 'bush', name: 'Bush', category: 'Outdoor', shape: 'bush', width: 1200, depth: 1200, height: 1000, color: '#4f8f45' },
  { id: 'garden-table', name: 'Garden table', category: 'Outdoor', shape: 'table', width: 1500, depth: 900, height: 740, color: '#9a8466' },
  { id: 'shed', name: 'Shed', category: 'Outdoor', shape: 'box', width: 2500, depth: 2000, height: 2200, color: '#8a5a3c' },
];

export function catalogEntry(id: string): CatalogEntry {
  return CATALOG.find((c) => c.id === id) ?? CATALOG[0];
}
