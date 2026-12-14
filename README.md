# Home Designer v0.1

A web-based house and apartment designer where every measurement is true to size. You draw floorplans with walls, rooms, doors, windows and outdoor areas, place resizable furniture and garden objects, and see it all in a live 3D preview.

## Run

```bash
npm install
npm run dev      # development server
npm run build    # production build in dist/
npm test         # unit tests
```

## Tech stack

| Concern | Choice |
|---|---|
| Language / build | TypeScript + Vite |
| UI | React |
| 2D editor | Konva (react-konva) |
| 3D preview | Three.js via @react-three/fiber + drei |
| State / undo | Zustand, snapshot history |
| Persistence | localStorage autosave + `.home.json` export/import |
| Tests | Vitest |
| Desktop (later) | Tauri wrapper around the same web app |

## Units

All geometry is stored as **millimetres**. The UI shows sizes in **cm** and lengths and areas in **m / m²**.
The 2D stage is drawn directly in mm units, so what you see is to scale. In the 3D view, 1 unit = 1 m.

## v0.1 features

- Multiple floors with elevation and wall height; the floor below is shown faintly as a guide
- Wall drawing with grid snap (1 / 5 / 10 / 50 cm), endpoint snapping, Shift for straight lines, and live length labels
- Editable walls: length, thickness, height and colour; drag endpoints and connected walls follow
- Rooms and outdoor areas (lawn, field, terrace, gravel, water) drawn as polygons, with automatic m² area
- Doors and windows placed in walls, with width, height and sill height; they cut real openings in 3D
- Object catalogue (living, bedroom, kitchen, bathroom, outdoor), with resize handles, rotation, exact cm inputs, colour and duplicate
- Floorplan image import, scale calibration from a known distance, and adjustable opacity for tracing
- Measure tool and scale bar
- Undo/redo, keyboard shortcuts (V W R O D N M, Del, Esc, Ctrl+Z/Y)
- Save/open project file, autosave, PNG export of the plan
- 3D preview with orbit camera, shadows and stacked floors

## Roadmap

- **0.2:** Tauri desktop build, walk-through camera, editing room corners, copy/paste
- **0.3:** stairs, roofs, custom GLB models, textures
- **0.4:** furniture/material list with cost, PDF export with dimensions, sun and shadow study
