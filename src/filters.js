// Filtro One Euro (Casiez et al., 2012): suaviza mucho cuando la mano está
// quieta y poco cuando se mueve rápido, para no agregar retraso.

function alpha(cutoff, dt) {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

export class OneEuroFilter {
  constructor({ minCutoff = 1.0, beta = 0.01, dCutoff = 1.0 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.reset();
  }

  reset() {
    this.x = null;
    this.dx = 0;
    this.t = null;
  }

  /** value: número, tSec: tiempo en segundos */
  filter(value, tSec) {
    if (this.x === null) {
      this.x = value;
      this.t = tSec;
      return value;
    }
    const dt = Math.max(tSec - this.t, 1e-3);
    this.t = tSec;
    const rawDx = (value - this.x) / dt;
    this.dx += alpha(this.dCutoff, dt) * (rawDx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += alpha(cutoff, dt) * (value - this.x);
    return this.x;
  }
}

/** Filtro para un punto 2D (x, y). */
export class OneEuro2D {
  constructor(opts) {
    this.fx = new OneEuroFilter(opts);
    this.fy = new OneEuroFilter(opts);
  }

  set(opts) {
    Object.assign(this.fx, opts);
    Object.assign(this.fy, opts);
  }

  reset() {
    this.fx.reset();
    this.fy.reset();
  }

  filter(x, y, tSec) {
    return { x: this.fx.filter(x, tSec), y: this.fy.filter(y, tSec) };
  }
}
