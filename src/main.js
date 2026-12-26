// Cámara + detección de manos + cursores suavizados + hologramas que se agarran.

import { listCameras, savedCameraId, startCamera } from './camera.js';
import { createHandTracker, parseResult, HAND_CONNECTIONS } from './hands.js';
import { OneEuro2D } from './filters.js';
import { HandGestures } from './gestures.js';
import { HoloScene } from './scene.js';
import { Interaction } from './interaction.js';
import { DiagRecorder } from './diag.js';
import { Calibration, loadArea } from './calibration.js';

// ---------- Elementos ----------
const $ = (id) => document.getElementById(id);
const video = $('video');
const overlay = $('overlay');
const octx = overlay.getContext('2d');
const previewCanvas = $('preview-canvas');
const pctx = previewCanvas.getContext('2d');
const ui = {
  hud: $('hud'),
  preview: $('preview'),
  fpsRender: $('fps-render'),
  fpsDetect: $('fps-detect'),
  msDetect: $('ms-detect'),
  handsCount: $('hands-count'),
  handsLabels: $('hands-labels'),
  smoothing: $('smoothing'),
  pinchInfo: $('pinch-info'),
  rotation: $('rotation'),
  help: $('help'),
  cameraSelect: $('camera-select'),
  status: $('status'),
};

// ---------- Estado ----------
const state = {
  landmarker: null,
  delegate: null,
  lastVideoTime: -1,
  hands: [], // resultado crudo del último cuadro
  cursors: new Map(), // label -> { filter, gestures, x, y, pinching, ratio, quat, lastSeen }
  detectMsAvg: 0,
  frames: 0,
  detections: 0,
  fpsTimer: performance.now(),
  fpsRender: 0,
  fpsDetect: 0,
};
window.__sb = state; // para depurar desde la consola
state.debug = {};

const holo = new HoloScene($('scene'));
const interaction = new Interaction(holo);
const diag = new DiagRecorder();
state.holo = holo;
state.interaction = interaction;
let lastFrame = performance.now();

// Área de la cámara que se estira a toda la pantalla (se ajusta con C).
const area = loadArea();
const calib = new Calibration(area);

// Niveles de suavizado: 1 = poco (más rápido), 5 = mucho (más estable).
const SMOOTHING = [
  null,
  { minCutoff: 3.0, beta: 0.02 },
  { minCutoff: 1.8, beta: 0.015 },
  { minCutoff: 1.0, beta: 0.01 },
  { minCutoff: 0.6, beta: 0.008 },
  { minCutoff: 0.3, beta: 0.006 },
];
let smoothingLevel = Number(localStorage.getItem('sb.smoothing')) || 3;

function setStatus(text, isError = false) {
  ui.status.textContent = text;
  ui.status.classList.toggle('error', isError);
}

// ---------- Tamaño ----------
function resize() {
  const dpr = Math.min(window.devicePixelRatio, 2);
  overlay.width = Math.round(innerWidth * dpr);
  overlay.height = Math.round(innerHeight * dpr);
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener('resize', resize);
resize();

// ---------- Cámaras ----------
async function refreshCameraList() {
  const cams = await listCameras();
  const current = savedCameraId();
  ui.cameraSelect.innerHTML = '';
  cams.forEach((c, i) => {
    const opt = document.createElement('option');
    opt.value = c.deviceId;
    opt.textContent = c.label || `Cámara ${i + 1}`;
    if (c.deviceId === current) opt.selected = true;
    ui.cameraSelect.appendChild(opt);
  });
}

async function useCamera(deviceId) {
  setStatus('Abriendo cámara…');
  try {
    const info = await startCamera(video, deviceId);
    state.lastVideoTime = -1;
    await refreshCameraList();
    setStatus(`${info.label} · ${info.width}×${info.height}${state.landmarker ? ` · ${state.delegate}` : ''}`);
  } catch (err) {
    console.error(err);
    const msg =
      err.name === 'NotAllowedError'
        ? 'Permiso de cámara denegado. Actívalo en Chrome (candado junto a la URL).'
        : `Error de cámara: ${err.message}`;
    setStatus(msg, true);
  }
}

ui.cameraSelect.addEventListener('change', () => useCamera(ui.cameraSelect.value));
navigator.mediaDevices.addEventListener('devicechange', refreshCameraList);

// ---------- Cursores ----------
function applySmoothing() {
  const opts = SMOOTHING[smoothingLevel];
  for (const c of state.cursors.values()) c.filter.set(opts);
  ui.smoothing.textContent = `${smoothingLevel}/5`;
  localStorage.setItem('sb.smoothing', smoothingLevel);
}

/** Punto entre la punta del pulgar (4) y del índice (8) en la cámara, en espejo (0..1). */
function handPoint(lm) {
  return { nx: 1 - (lm[4].x + lm[8].x) / 2, ny: (lm[4].y + lm[8].y) / 2 };
}

/** Punto de la cámara -> pixel de pantalla usando el área calibrada. */
function handToScreen(lm) {
  const { nx, ny } = handPoint(lm);
  const u = (nx - area.x0) / (area.x1 - area.x0);
  const v = (ny - area.y0) / (area.y1 - area.y0);
  const clamp = (t) => Math.min(1.05, Math.max(-0.05, t));
  return { x: clamp(u) * innerWidth, y: clamp(v) * innerHeight };
}

const CURSOR_KEEP_MS = 800; // guarda el estado de una mano perdida (para no soltar objetos)
const CONTINUITY_MS = 100; // "la misma mano" = vista en el cuadro anterior
const MAX_JUMP = 0.08; // movimiento máximo de la muñeca entre cuadros (normalizado)
const DISAGREE_FRAMES = 8; // si MediaPipe insiste tantos cuadros, le hacemos caso

/**
 * Por defecto usamos la etiqueta de MediaPipe (izquierda/derecha).
 * Solo la corregimos si la MISMA mano se viene siguiendo sin cortes y
 * MediaPipe la cambia por un momento (parpadeo de etiqueta).
 */
function assignLabels(hands, now) {
  const tracked = (label) => {
    const c = state.cursors.get(label);
    return c && c.wrist && now - c.lastSeen < CONTINUITY_MS ? c : null;
  };
  const dist = (h, c) => Math.hypot(h.landmarks[0].x - c.wrist.x, h.landmarks[0].y - c.wrist.y);
  for (const h of hands) h.rawLabel = h.label;

  if (hands.length === 1) {
    const h = hands[0];
    const other = h.label === 'Right' ? 'Left' : 'Right';
    const co = tracked(other);
    if (co && !tracked(h.label) && dist(h, co) < MAX_JUMP && (co.disagree ?? 0) < DISAGREE_FRAMES) {
      h.label = other;
    }
  } else if (hands.length === 2) {
    const [a, b] = hands;
    const ca = tracked(a.label);
    const cb = tracked(b.label);
    if (ca && cb) {
      const keep = dist(a, ca) + dist(b, cb);
      const swap = dist(a, cb) + dist(b, ca);
      const insist = Math.max(ca.disagree ?? 0, cb.disagree ?? 0) >= DISAGREE_FRAMES;
      if (swap + 0.05 < keep && !insist) [a.label, b.label] = [b.label, a.label];
    }
  }
}

state.debug.updateCursors = (...a) => updateCursors(...a);
function updateCursors(hands, now) {
  const tSec = now / 1000;
  assignLabels(hands, now);
  for (const h of hands) {
    let c = state.cursors.get(h.label);
    if (!c) {
      c = { filter: new OneEuro2D(SMOOTHING[smoothingLevel]), gestures: new HandGestures(), x: 0, y: 0, lastSeen: now };
      state.cursors.set(h.label, c);
    } else if (now - c.lastSeen > 150) {
      c.filter.reset(); // volvió después de perderse: no suavizar desde la posición vieja
    }
    c.wrist = { x: h.landmarks[0].x, y: h.landmarks[0].y };
    c.disagree = h.rawLabel !== h.label ? (c.disagree ?? 0) + 1 : 0;
    if (calib.active) {
      const hp = handPoint(h.landmarks);
      calib.addSample(hp.nx, hp.ny);
    }
    const p = handToScreen(h.landmarks);
    const f = c.filter.filter(p.x, p.y, tSec);
    c.x = f.x;
    c.y = f.y;
    const g = c.gestures.update(h, video.videoWidth / video.videoHeight || 16 / 9);
    h.gesture = g;
    c.pinching = g.pinching;
    c.ratio = g.ratio;
    c.quat = g.quat;
    c.lastSeen = now;
  }
  // Quitar cursores de manos que ya no se ven.
  for (const [label, c] of state.cursors) {
    if (now - c.lastSeen > CURSOR_KEEP_MS) state.cursors.delete(label);
  }
}

// ---------- Dibujo ----------
function drawOverlay() {
  octx.clearRect(0, 0, innerWidth, innerHeight);
  const now = performance.now();
  for (const [label, c] of state.cursors) {
    if (now - c.lastSeen > 150) continue; // mano perdida: no dibujar
    octx.save();
    octx.strokeStyle = '#3ff2ff';
    octx.fillStyle = '#3ff2ff';
    octx.shadowColor = '#3ff2ff';
    octx.shadowBlur = 18;
    // El anillo se cierra conforme pellizcas; lleno = agarrando.
    const open = Math.min(1, Math.max(0, ((c.ratio ?? 1) - 0.2) / 0.6));
    const r = 10 + open * 16;
    octx.lineWidth = 3;
    octx.beginPath();
    octx.arc(c.x, c.y, r, 0, Math.PI * 2);
    octx.stroke();
    if (c.pinching) {
      octx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      octx.shadowColor = '#ffffff';
    }
    octx.beginPath();
    octx.arc(c.x, c.y, c.pinching ? 8 : 4, 0, Math.PI * 2);
    octx.fill();
    octx.fillStyle = '#3ff2ff';
    octx.shadowBlur = 0;
    octx.font = '12px ui-monospace, Menlo, monospace';
    octx.fillText(label === 'Right' ? 'DER' : label === 'Left' ? 'IZQ' : label, c.x + 28, c.y - 18);
    octx.restore();
  }
}

function drawPreview() {
  if (ui.preview.classList.contains('hidden') || !video.videoWidth) return;
  if (previewCanvas.width !== video.videoWidth) {
    previewCanvas.width = video.videoWidth;
    previewCanvas.height = video.videoHeight;
  }
  const w = previewCanvas.width;
  const h = previewCanvas.height;
  pctx.clearRect(0, 0, w, h);
  pctx.lineWidth = 3;
  for (const hand of state.hands) {
    const lm = hand.landmarks;
    pctx.strokeStyle = hand.label === 'Right' ? '#3ff2ff' : '#ffb63f';
    pctx.beginPath();
    for (const { start, end } of HAND_CONNECTIONS) {
      pctx.moveTo(lm[start].x * w, lm[start].y * h);
      pctx.lineTo(lm[end].x * w, lm[end].y * h);
    }
    pctx.stroke();
    pctx.fillStyle = '#ffffff';
    for (const p of lm) {
      pctx.beginPath();
      pctx.arc(p.x * w, p.y * h, 4, 0, Math.PI * 2);
      pctx.fill();
    }
  }
}

function updateHud(now) {
  const elapsed = now - state.fpsTimer;
  if (elapsed < 500) return;
  state.fpsRender = (state.frames * 1000) / elapsed;
  state.fpsDetect = (state.detections * 1000) / elapsed;
  state.frames = 0;
  state.detections = 0;
  state.fpsTimer = now;
  ui.fpsRender.textContent = state.fpsRender.toFixed(0);
  ui.fpsDetect.textContent = state.landmarker ? state.fpsDetect.toFixed(0) : '--';
  ui.msDetect.textContent = state.landmarker ? state.detectMsAvg.toFixed(1) : '--';
  if (diag.active) setStatus(`● GRABANDO diagnóstico ${diag.elapsed().toFixed(0)} s (D para terminar)`, true);
  ui.handsCount.textContent = state.hands.length;
  ui.pinchInfo.textContent =
    [...state.cursors]
      .filter(([, c]) => performance.now() - c.lastSeen < 150)
      .map(([label, c]) => `${label === 'Right' ? 'DER' : 'IZQ'} ${(c.ratio ?? 0).toFixed(2)}${c.pinching ? ' ●' : ''}`)
      .join(' · ') || '--';
  ui.handsLabels.textContent = state.hands
    .map((h) => (h.label === 'Right' ? 'DER' : h.label === 'Left' ? 'IZQ' : h.label))
    .join(' ');
}

// ---------- Loop principal ----------
function loop() {
  requestAnimationFrame(loop);
  const now = performance.now();
  state.frames++;

  let detectedThisFrame = false;
  if (state.landmarker && video.readyState >= 2 && video.currentTime !== state.lastVideoTime) {
    detectedThisFrame = true;
    state.lastVideoTime = video.currentTime;
    const t0 = performance.now();
    const result = state.landmarker.detectForVideo(video, t0);
    const ms = performance.now() - t0;
    state.lastDetectMs = ms;
    state.detectMsAvg = state.detectMsAvg ? state.detectMsAvg * 0.9 + ms * 0.1 : ms;
    state.detections++;
    state.hands = parseResult(result);
    updateCursors(state.hands, now);
  } else if (state.cursors.size) {
    updateCursors([], now); // limpia cursores viejos
  }

  // Interacción con los hologramas (manos vistas en los últimos 120 ms).
  calib.update(now);
  const inputs = [];
  if (!calib.active) for (const [label, c] of state.cursors) {
    if (c.quat && now - c.lastSeen < 120) inputs.push({ label, x: c.x, y: c.y, pinching: c.pinching, quat: c.quat });
  }
  const dt = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  interaction.update(inputs, now, dt);

  if (diag.active && detectedThisFrame) {
    const held = {};
    for (const [label, h] of interaction.hands) if (h.obj) held[label] = h.obj.name;
    diag.add({ now, detectMs: state.lastDetectMs, hands: state.hands, held });
  }
  holo.update(dt, now);
  holo.render();

  drawOverlay();
  calib.draw(octx, innerWidth, innerHeight, now);
  drawPreview();
  updateHud(now);
}

// ---------- Teclado ----------
addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT') return;
  const k = e.key.toLowerCase();
  if (e.key === '?' || e.key === '/') ui.help.classList.toggle('hidden');
  else if (k === 'escape') {
    calib.cancel();
    ui.help.classList.add('hidden');
  } else if (k === 'c') {
    if (e.shiftKey) calib.resetToDefault(performance.now());
    else if (calib.active) calib.cancel();
    else {
      interaction.reset();
      calib.start(performance.now());
    }
  } else if (k === 'v') ui.preview.classList.toggle('hidden');
  else if (k === 'h') ui.hud.classList.toggle('hidden');
  else if (k === 'f') {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen();
  } else if (k === 'd') {
    if (diag.active) {
      const data = diag.stop();
      setStatus(`Diagnóstico guardado: ${data.frames.length} cuadros (revisa Descargas)`);
    } else {
      diag.start({
        camera: ui.cameraSelect.selectedOptions[0]?.textContent,
        video: `${video.videoWidth}x${video.videoHeight}`,
        screen: `${innerWidth}x${innerHeight}`,
        delegate: state.delegate,
        rotationMode: interaction.rotationMode,
      });
    }
  } else if (k === 'r') {
    holo.reset();
    interaction.reset();
  } else if (k === 't') {
    const mode = interaction.cycleRotationMode();
    ui.rotation.textContent = { wrist: 'MUÑECA', drag: 'ARRASTRE', off: 'OFF' }[mode];
  } else if (k === '1' && smoothingLevel > 1) {
    smoothingLevel--;
    applySmoothing();
  } else if (k === '2' && smoothingLevel < 5) {
    smoothingLevel++;
    applySmoothing();
  }
});

// ---------- Arranque ----------
async function init() {
  applySmoothing();
  requestAnimationFrame(loop);
  await useCamera(savedCameraId());
  setStatus(`${ui.status.textContent} · cargando modelo de manos…`);
  try {
    const { landmarker, delegate } = await createHandTracker();
    state.landmarker = landmarker;
    state.delegate = delegate;
    setStatus(`${ui.cameraSelect.selectedOptions[0]?.textContent ?? 'Cámara'} · manos listas (${delegate})`);
  } catch (err) {
    console.error(err);
    setStatus(`No se pudo cargar el modelo de manos: ${err.message}`, true);
  }
}

init();
