// Copies MediaPipe wasm files and downloads the hand model into public/
// so the app works offline. Runs automatically after `npm install`.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wasmSrc = join(root, 'node_modules/@mediapipe/tasks-vision/wasm');
const wasmDst = join(root, 'public/mediapipe/wasm');
const modelDir = join(root, 'public/models');

const MODELS = {
  'hand_landmarker.task':
    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task',
};

if (existsSync(wasmSrc)) {
  mkdirSync(wasmDst, { recursive: true });
  cpSync(wasmSrc, wasmDst, { recursive: true });
  console.log('[setup] wasm de MediaPipe copiado a public/mediapipe/wasm');
} else {
  console.log('[setup] todavía no está @mediapipe/tasks-vision (corre npm install)');
}

mkdirSync(modelDir, { recursive: true });
for (const [name, url] of Object.entries(MODELS)) {
  const out = join(modelDir, name);
  if (existsSync(out)) continue;
  console.log(`[setup] descargando ${name}...`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo descargar ${name}: HTTP ${res.status}`);
  writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  console.log(`[setup] listo: public/models/${name}`);
}
