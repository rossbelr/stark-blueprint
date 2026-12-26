// Grabadora de diagnóstico (tecla D): guarda cada cuadro de detección y al
// terminar descarga un .json para analizar fallas con números exactos.
// También sirve como dataset para el modelo de gestos propio (Fase 3).

const MAX_SECONDS = 120;
const round = (v) => Math.round(v * 1e4) / 1e4;

export class DiagRecorder {
  constructor() {
    this.active = false;
    this.frames = [];
    this.t0 = 0;
    this.meta = {};
  }

  start(meta) {
    this.active = true;
    this.frames = [];
    this.t0 = performance.now();
    this.meta = { ...meta, startedAt: new Date().toISOString() };
  }

  /** Segundos grabados. */
  elapsed() {
    return (performance.now() - this.t0) / 1000;
  }

  /** hands: manos ya procesadas; held: { label: nombreDelObjeto } */
  add({ now, detectMs, hands, held }) {
    if (!this.active) return;
    this.frames.push({
      t: round((now - this.t0) / 1000),
      ms: round(detectMs),
      hands: hands.map((h) => ({
        mp: h.rawLabel, // etiqueta de MediaPipe
        label: h.label, // etiqueta final
        score: round(h.score),
        r3: round(h.gesture?.r3 ?? -1),
        r2: round(h.gesture?.r2 ?? -1),
        ratio: round(h.gesture?.ratio ?? -1),
        pinch: h.gesture?.pinching ? 1 : 0,
        held: held[h.label] ?? null,
        lm: h.landmarks.flatMap((p) => [round(p.x), round(p.y), round(p.z)]),
        world: h.world.flatMap((p) => [round(p.x), round(p.y), round(p.z)]),
      })),
    });
    if (this.elapsed() > MAX_SECONDS) this.stop();
  }

  stop() {
    if (!this.active) return null;
    this.active = false;
    const data = { meta: { ...this.meta, seconds: round(this.elapsed()) }, frames: this.frames };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `stark-diag-${this.meta.startedAt.replace(/[:.]/g, '-')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return data;
  }
}
