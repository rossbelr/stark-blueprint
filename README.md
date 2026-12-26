# stark-blueprint
Jarvis, pull up the blueprint. 3D holograms on your wall, controlled with your bare hands.

> 🚧 Work in progress — see the [implementation plan](docs/PLAN.md).

## Run it

Requirements: Node 18+, Google Chrome, a webcam (Mac camera or iPhone via Continuity Camera).

```bash
npm install      # also copies MediaPipe wasm and downloads the hand model into public/
npm run dev      # open http://localhost:5173 in Chrome
```

| Key | Action |
|---|---|
| `?` | Help overlay |
| `C` | Calibrate your comfortable movement area (`Shift+C` resets) |
| `V` | Show / hide camera preview |
| `H` | Show / hide HUD |
| `F` | Fullscreen |
| `1` / `2` | Less / more smoothing |
| `R` | Reset objects |
| `T` | Rotation mode: wrist → drag (spin like a globe) → off |
| `D` | Start / stop diagnostic recording (downloads a JSON with every tracked frame) |

**Gestures:** pinch (thumb + index) over an object to grab it · move your hand to move it · twist your wrist to rotate it · pinch with both hands to scale (and twist like a steering wheel).

## Stack
Three.js · MediaPipe Hand Landmarker · One Euro filter · Vite
