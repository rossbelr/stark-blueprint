// Calibración del área de movimiento (tecla C).
// Mueves la mano por tu zona cómoda unos segundos; ese rectángulo de la cámara
// se estira a toda la pantalla, así llegas a las esquinas sin estirarte.

const STORAGE_KEY = 'sb.area';
const DEFAULT_AREA = { x0: 0.15, x1: 0.85, y0: 0.15, y1: 0.85 };
const COUNTDOWN_MS = 3000;
const RECORD_MS = 4000;
const MIN_SAMPLES = 30;
const MIN_SPAN = 0.12; // área mínima (fracción de la cámara) para aceptar la calibración

export function loadArea() {
  try {
    const a = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (a && a.x1 > a.x0 && a.y1 > a.y0) return a;
  } catch {
    /* sin calibración guardada */
  }
  return { ...DEFAULT_AREA };
}

function percentile(sorted, p) {
  const i = Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))));
  return sorted[i];
}

/** Rectángulo cómodo: percentiles 5-95 (ignora picos raros) + un pequeño margen. */
function boxFrom(samples) {
  const xs = samples.map((s) => s.x).sort((a, b) => a - b);
  const ys = samples.map((s) => s.y).sort((a, b) => a - b);
  let x0 = percentile(xs, 0.05);
  let x1 = percentile(xs, 0.95);
  let y0 = percentile(ys, 0.05);
  let y1 = percentile(ys, 0.95);
  const mx = (x1 - x0) * 0.05;
  const my = (y1 - y0) * 0.05;
  x0 -= mx;
  x1 += mx;
  y0 -= my;
  y1 += my;
  return { x0, x1, y0, y1 };
}

export class Calibration {
  constructor(area) {
    this.area = area; // se modifica en su lugar al terminar
    this.phase = 'idle'; // idle | countdown | recording
    this.samples = [];
    this.t0 = 0;
    this.message = '';
    this.messageUntil = 0;
  }

  get active() {
    return this.phase !== 'idle';
  }

  start(now) {
    this.phase = 'countdown';
    this.samples = [];
    this.t0 = now;
  }

  cancel() {
    this.phase = 'idle';
  }

  /** nx, ny: posición cruda de la mano en la cámara (0..1, ya en espejo). */
  addSample(nx, ny) {
    if (this.phase === 'recording') this.samples.push({ x: nx, y: ny });
  }

  update(now) {
    if (this.phase === 'countdown' && now - this.t0 >= COUNTDOWN_MS) {
      this.phase = 'recording';
      this.t0 = now;
    } else if (this.phase === 'recording' && now - this.t0 >= RECORD_MS) {
      this.phase = 'idle';
      this._finish(now);
    }
  }

  _finish(now) {
    this.messageUntil = now + 3000;
    if (this.samples.length < MIN_SAMPLES) {
      this.message = 'No vi tu mano suficiente tiempo. Intenta otra vez (C).';
      return;
    }
    const box = boxFrom(this.samples);
    if (box.x1 - box.x0 < MIN_SPAN || box.y1 - box.y0 < MIN_SPAN) {
      this.message = 'Moviste muy poco la mano. Recorre toda tu zona cómoda (C).';
      return;
    }
    Object.assign(this.area, box);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(this.area));
    this.message = '✓ Calibrado';
  }

  resetToDefault(now) {
    Object.assign(this.area, DEFAULT_AREA);
    localStorage.removeItem(STORAGE_KEY);
    this.message = 'Calibración reiniciada';
    this.messageUntil = now + 2000;
  }

  /** Dibuja la guía en la capa 2D. */
  draw(ctx, w, h, now) {
    if (this.phase === 'idle') {
      if (now < this.messageUntil) this._text(ctx, w, h, this.message, 28);
      return;
    }
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(0, 0, w, h);

    if (this.phase === 'countdown') {
      const n = Math.ceil((COUNTDOWN_MS - (now - this.t0)) / 1000);
      this._text(ctx, w, h, String(n), 120, -40);
      this._text(ctx, w, h, 'Prepárate: vas a mover la mano por tu zona cómoda', 24, 60);
    } else {
      // Puntos recorridos y rectángulo actual (en coordenadas de la cámara completa).
      ctx.fillStyle = 'rgba(63, 242, 255, 0.6)';
      for (const s of this.samples) ctx.fillRect(s.x * w - 2, s.y * h - 2, 4, 4);
      if (this.samples.length > 5) {
        const b = boxFrom(this.samples);
        ctx.strokeStyle = '#3ff2ff';
        ctx.lineWidth = 3;
        ctx.setLineDash([12, 8]);
        ctx.strokeRect(b.x0 * w, b.y0 * h, (b.x1 - b.x0) * w, (b.y1 - b.y0) * h);
        ctx.setLineDash([]);
      }
      const progress = (now - this.t0) / RECORD_MS;
      ctx.fillStyle = '#3ff2ff';
      ctx.fillRect(w * 0.3, h - 60, w * 0.4 * progress, 6);
      ctx.strokeStyle = 'rgba(63, 242, 255, 0.5)';
      ctx.strokeRect(w * 0.3, h - 60, w * 0.4, 6);
      this._text(ctx, w, h, 'Mueve la mano a las 4 esquinas de tu zona cómoda', 26, -h / 2 + 80);
    }
    ctx.restore();
  }

  _text(ctx, w, h, text, size, dy = 0) {
    ctx.save();
    ctx.font = `700 ${size}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3ff2ff';
    ctx.shadowColor = '#3ff2ff';
    ctx.shadowBlur = 16;
    ctx.fillText(text, w / 2, h / 2 + dy);
    ctx.restore();
  }
}
