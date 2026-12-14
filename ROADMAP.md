# Home Designer – Implementation Plan (v0.2 → v0.4)

Platform stays web-only (React + TypeScript + Vite). Desktop (Tauri) is optional after 0.4 and is
driven by offline/file-system needs, not performance.

Conventions for every version:
- All geometry stays integer **mm**; new fields must follow this.
- Every project-format change bumps `Project.version` and adds a migration in `src/migrations.ts`.
- Every feature ships with unit tests for its pure logic (geometry, detection, migrations).
- Heavy work (image processing, OCR, model loading) runs in **Web Workers** so the UI never freezes.

---

## v0.2 – Floorplan import & editor foundations

Goal: upload a plan like a Danish estate-agent floorplan and get an editable, correctly scaled
starting project in under a minute of user work.

### 2.1 Foundations (do first)
| Task | Details |
|---|---|
| IndexedDB storage | Replace localStorage autosave with IndexedDB (`idb-keyval`). Store images as Blobs in a separate `assets` store; project references them by `assetId`. Removes the ~5 MB limit. |
| Asset store | `src/assets.ts`: `putAsset(blob) → id`, `getAssetUrl(id)`. Background images move from `dataUrl` to `assetId`. |
| Project migrations | `src/migrations.ts` with `migrate(raw) → Project`. v1 → v2 converts `background.dataUrl` to an asset. |
| Save/Open format | `.home` file = zip (JSZip) containing `project.json` + `assets/*`. Keep `.json` import for old files. |
| Undo coalescing | `update(fn, { mergeKey })`: consecutive edits with same key (typing a name, dragging a colour picker) become one undo step. |
| 2D render performance | Keep cursor/draft state in a separate small component/layer so mouse-move doesn't re-render walls/items. Memoise wall/item/area components. |

### 2.2 Floorplan auto-import
Pipeline in a worker (`src/import/worker.ts`) using **OpenCV.js** (lazy-loaded) and **Tesseract.js** (Danish + English).

| Step | Module | Algorithm | Output |
|---|---|---|---|
| 1. Preprocess | `preprocess.ts` | Greyscale → adaptive threshold → deskew (dominant line angle) | binary image |
| 2. Wall mask | `walls.ts` | Morphological opening with kernel ≈ estimated wall thickness keeps thick strokes only; drops text, furniture, door arcs | wall mask |
| 3. Vectorise | `walls.ts` | Skeletonise → trace polylines → simplify (Douglas–Peucker) → snap to 0°/90° (± tolerance, keep diagonals) → merge collinear → join endpoints | `Wall[]` in px, with thickness from distance transform |
| 4. Rooms | `rooms.ts` | Close door gaps (bridge wall ends < ~1 m apart in line), flood-fill white regions, drop exterior & tiny regions, polygon from contour | `Area[]` in px |
| 5. OCR | `ocr.ts` | Tesseract on original image; parse `\d+,\d{2}` as metres, other words as labels | text boxes |
| 6. Scale | `scale.ts` | For each dimension number, find nearest room and the room's inner span along the text's axis; candidate mm/px = value / span; take median, reject outliers | `mmPerPx` + confidence |
| 7. Labels | `labels.ts` | Text box centre inside room polygon → room name; map known words (Stue, Køkken, Bad, Soveværelse, Entré, Gang, Bryggers, Terrasse…) to colour presets | named rooms |
| 8. Openings | `openings.ts` | Windows: thin parallel double-lines inside wall band. Doors: gap in wall + quarter-arc nearby (Hough circles) | `Opening[]` (marked low-confidence) |

UI: **Import wizard** (`src/components/ImportWizard.tsx`)
1. Upload image (PNG/JPG). *PDF import moved to v0.3.*
2. Crop to the plan; choose which floor it becomes.
3. Run detection with progress bar.
4. Review screen: detected geometry overlaid on the image, colour-coded by confidence; toggle walls/rooms/openings; fix scale (shows detected value, "Calibrate manually" fallback).
5. Accept → creates walls/rooms/openings on the floor, keeps image as background at 30 % opacity.

Test fixtures: `test-data/` with 5–10 real plans + hand-made expected JSON. Test metric: wall IoU ≥ 0.85, scale error ≤ 2 %, room count exact on clean plans.

### 2.3 Editor improvements
| Feature | Notes |
|---|---|
| Edit room corners | Drag vertex handles; double-click edge to insert vertex; Del to remove vertex |
| Multi-select | Shift-click and box-select; move/delete/duplicate together. Ctrl+A selects the whole floor (incl. image) to align floors |
| Copy/paste | Ctrl+C/V, also across floors |
| Split wall | Click on wall with Split tool → two walls (needed after import fixes) |
| Wall auto-join | Walls drawn to touch a wall's middle split it automatically |
| Walk-through camera | First-person mode in 3D (WASD + mouse, eye height 1.65 m, collision with walls) |
| Dimension lines | Optional persistent dimension annotations in 2D |

**Done when:** example floorplan imports with all main walls, correct scale (±2 %), named rooms, and a user can fix the rest in < 5 minutes.

---

## v0.3 – Structure & realism

### 3.1 Building structure
| Feature | Data model | Notes |
|---|---|---|
| Stairs | `Stair { id, x, y, width, length, rotation, rise, steps, type: 'straight' \| 'L' \| 'U' \| 'spiral', toFloorId }` | Auto-calculate steps from floor heights; cuts hole in floor above |
| Floor slabs & holes | `Floor.slab { thickness }`, holes from stairs | 3D floors become extruded slabs instead of flat areas |
| Roofs | `Roof { id, outline: Point[], type: 'gable' \| 'hip' \| 'flat' \| 'shed', pitch, overhang, ridgeAngle }` | Generate from building outline (button "Roof from walls"); straight-skeleton for hip roofs |
| Sloped ceilings | Rooms on attic floor clipped by roof | Shows usable floor area (> 1.9 m height) separately |
| Curved walls | `Wall.arc?: number` (sagitta in mm) | Rendered as segments in 3D |
| Wall materials per side | `Wall.sideA`, `Wall.sideB` material refs | Different paint inside/outside |

### 3.2 Materials & textures
- `src/materials.ts` library: paint (colour), wood floor, tiles, concrete, brick, grass, gravel, water.
- PBR textures (CC0 from ambientCG/Poly Haven), compressed as KTX2, loaded on demand, real-world size in mm so tiles/planks are true to scale.
- Apply to walls (per side), floors (per room), outdoor areas, objects.

### 3.3 Custom models & import
- **PDF floorplan import** (moved from v0.2): render the first page (or a chosen page) with pdf.js, then run the normal detection pipeline.
- Import **GLB/glTF** files as catalogue items (stored as assets). Auto-measure bounding box; user scale still works (non-uniform scaling to chosen W×D×H).
- Built-in catalogue upgraded to simple low-poly GLB models (one file per item, < 100 KB each), falling back to current procedural shapes.
- "My objects": save a configured item (size + colour + model) for reuse.

### 3.4 Performance work (needed here, not before)
- Instanced rendering for repeated items (trees, chairs).
- Merge static wall geometry per floor.
- LOD for imported models; texture size caps.
- Target: 2 000 objects at 60 fps on a mid-range laptop.

**Done when:** a two-storey house with stairs, gable roof, textured floors and imported furniture renders and edits smoothly.

---

## v0.4 – Planning outputs & environment

### 4.1 Lists & costs
- Items and materials get optional `price`, `link`, `note`.
- **Bill of materials** panel: furniture list, paint area per wall side (m², minus openings), flooring area per room (+ waste %), fence/hedge lengths.
- Export as CSV.

### 4.2 Documents
- **PDF export** (jsPDF + svg2pdf) at true scale: choose 1:50 / 1:100 on A4/A3, title block, scale bar, north arrow, dimension lines, room areas, one page per floor.
- High-res 3D screenshots, saved camera viewpoints.

### 4.3 Sun & environment
- Project `location { lat, lon }` and `northAngle` (north arrow, also detected on import if present).
- Sun position from date/time (SunCalc); time slider shows real shadows in 3D — useful for garden/terrace planning.
- Terrain: simple height points for gardens/fields (optional, flat by default).

### 4.4 Usability
- Templates: start from common Danish layouts (2-room apartment, parcelhus, rækkehus).
- Built-in help/onboarding tour.
- Settings: default wall thickness, grid, snapping options.
- PWA: installable, works offline (service worker) — covers most "desktop app" wishes without Tauri.

**Done when:** a user can design house + garden, get a to-scale PDF for a contractor, and a shopping/material list with costs.

---

## After 0.4 (not planned in detail)
- Tauri desktop build (native files, fully offline)
- Cloud accounts, sharing links, real-time collaboration
- AI assistant ("furnish this room"), AI fallback for messy/hand-drawn plan import
- AR viewing on phone

## Suggested order & rough effort (one developer)
| Version | Main risk | Effort |
|---|---|---|
| 0.2 foundations | low | 1 week |
| 0.2 auto-import | detection quality on varied plans | 3–4 weeks |
| 0.2 editor | low | 1–2 weeks |
| 0.3 structure (stairs/roofs) | roof geometry | 3 weeks |
| 0.3 materials/models | asset size, loading | 2 weeks |
| 0.4 outputs & sun | PDF scale accuracy | 2–3 weeks |
| 0.4 usability/PWA | low | 1 week |
