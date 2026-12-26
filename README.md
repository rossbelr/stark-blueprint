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
| `V` | Show / hide camera preview |
| `H` | Show / hide HUD |
| `F` | Fullscreen |
| `1` / `2` | Less / more smoothing |

## Stack
Three.js · MediaPipe Hand Landmarker · One Euro filter · Vite
