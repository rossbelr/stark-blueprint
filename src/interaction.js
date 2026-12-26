// Agarrar, mover, girar y escalar objetos con las manos.
//
// Modos de giro (tecla T):
//  - 'wrist' (MUÑECA): pellizco = agarrar y mover; girar la muñeca = girar.
//  - 'drag'  (ARRASTRE): pellizco y arrastrar con una mano = girar como globo.
//  - 'off':  solo mover.
// Dos manos sobre el mismo objeto (en cualquier modo): mover, escalar y girar como volante.
// Al soltar mientras giras, el objeto sigue girando (inercia).

import * as THREE from 'three';

const GRACE_MS = 300; // mano perdida sin objeto: se olvida
const HOLD_GRACE_MS = 700; // mano perdida con objeto: espera antes de soltar
const MIN_SCALE = 0.3;
const MAX_SCALE = 4;
const DRAG_GAIN = 1.0; // radianes por unidad de mundo arrastrada
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

export const ROTATION_MODES = ['wrist', 'drag', 'off'];

const _qDelta = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _w = new THREE.Vector3();

/** Multiplica el ángulo de un giro (para no tener que torcer tanto la muñeca). */
function scaleRotation(q, gain) {
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const s = Math.sqrt(Math.max(0, 1 - q.w * q.w));
  if (s < 1e-5) return q.identity();
  const angle = 2 * Math.acos(Math.min(1, q.w));
  _axis.set(q.x / s, q.y / s, q.z / s);
  return q.setFromAxisAngle(_axis, angle * gain);
}

/** Cuaternión -> vector eje * ángulo. */
function toAxisAngle(q, out) {
  const w = q.w < 0 ? -q.w : q.w;
  const sign = q.w < 0 ? -1 : 1;
  const s = Math.sqrt(Math.max(0, 1 - w * w));
  if (s < 1e-6) return out.set(0, 0, 0);
  const angle = 2 * Math.acos(Math.min(1, w));
  return out.set((sign * q.x) / s, (sign * q.y) / s, (sign * q.z) / s).multiplyScalar(angle);
}

function wrapAngle(a) {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

export class Interaction {
  constructor(holo) {
    this.holo = holo;
    this.hands = new Map(); // label -> estado
    this.two = null; // estado del modo dos manos
    this.rotationMode = 'wrist';
    this.rotationGain = 2.0;
  }

  reset() {
    for (const h of this.hands.values()) h.obj = null;
    this.two = null;
  }

  cycleRotationMode() {
    const i = ROTATION_MODES.indexOf(this.rotationMode);
    this.rotationMode = ROTATION_MODES[(i + 1) % ROTATION_MODES.length];
    // Re-anclar lo que esté agarrado para que no salte.
    for (const h of this.hands.values()) if (h.obj && h.pinching && !this.two) this._startSingle(h);
    return this.rotationMode;
  }

  _hand(label) {
    let h = this.hands.get(label);
    if (!h) {
      h = {
        label,
        pinching: false,
        present: false,
        prevPresent: false,
        lastSeen: 0,
        obj: null,
        world: new THREE.Vector3(),
        prevWorld: new THREE.Vector3(),
        quat: new THREE.Quaternion(),
        offset: new THREE.Vector3(),
        qStart: new THREE.Quaternion(),
        objQStart: new THREE.Quaternion(),
      };
      this.hands.set(label, h);
    }
    return h;
  }

  /** inputs: [{ label, x, y (px), pinching, quat }] */
  update(inputs, now, dt) {
    for (const h of this.hands.values()) {
      h.prevPresent = h.present;
      h.present = false;
    }

    for (const inp of inputs) {
      const h = this._hand(inp.label);
      h.present = true;
      h.lastSeen = now;
      this.holo.screenToWorld(inp.x, inp.y, h.world);
      h.quat.copy(inp.quat);
      if (inp.pinching && !h.pinching) {
        h.pinching = true;
        this._onPinchStart(h);
      } else if (!inp.pinching && h.pinching) {
        h.pinching = false;
        this._onPinchEnd(h);
      } else if (h.pinching && h.obj && !h.prevPresent) {
        // La mano volvió después de perderse: seguir desde aquí, sin saltos.
        if (this.two && (this.two.a === h || this.two.b === h)) this._startTwo(this.two.a, this.two.b);
        else this._startSingle(h);
      }
    }

    // Manos perdidas más tiempo que la gracia: soltar.
    for (const [label, h] of this.hands) {
      const grace = h.obj ? HOLD_GRACE_MS : GRACE_MS;
      if (!h.present && now - h.lastSeen > grace) {
        if (h.pinching) {
          h.pinching = false;
          this._onPinchEnd(h);
        }
        this.hands.delete(label);
      }
    }

    if (this.two) this._updateTwo();
    for (const h of this.hands.values()) {
      if (h.obj && h.pinching && h.present && !(this.two && this.two.obj === h.obj)) this._updateSingle(h);
    }

    // Estados visuales + velocidad de giro (para la inercia al soltar)
    for (const obj of this.holo.objects) {
      const u = obj.userData;
      const wasGrabbed = u.isGrabbed;
      u.isGrabbed = false;
      u.isHovered = false;
      for (const h of this.hands.values()) {
        if (h.obj === obj) u.isGrabbed = true;
        if (h.present && this._hitScore(obj, h.world) < 1) u.isHovered = true;
      }

      if (u.isGrabbed) {
        u.lastTouched = now;
        u.spin.set(0, 0, 0);
        if (!wasGrabbed) {
          u.angVel.set(0, 0, 0);
        } else if (dt > 0) {
          _qDelta.multiplyQuaternions(obj.quaternion, _qInv.copy(u.prevQ).invert());
          toAxisAngle(_qDelta, _w).divideScalar(dt);
          u.angVel.lerp(_w, 0.3);
        }
        u.prevQ.copy(obj.quaternion);
      } else if (wasGrabbed) {
        // Lo soltaste: si iba girando, sigue girando.
        const speed = u.angVel.length();
        if (speed > 0.6) u.spin.copy(u.angVel).clampLength(0, 8);
      }
    }
  }

  /** < 1 = el punto está sobre el objeto. */
  _hitScore(obj, p) {
    const r = obj.userData.radius * obj.scale.x * 1.25;
    return Math.hypot(p.x - obj.position.x, p.y - obj.position.y) / r;
  }

  _pick(p) {
    let best = null;
    let bestScore = 1;
    for (const obj of this.holo.objects) {
      const s = this._hitScore(obj, p);
      if (s < bestScore) {
        bestScore = s;
        best = obj;
      }
    }
    return best;
  }

  _other(h) {
    for (const o of this.hands.values()) if (o !== h) return o;
    return null;
  }

  _onPinchStart(h) {
    const other = this._other(h);
    const picked = this._pick(h.world);
    const otherHolding = other && other.pinching && other.obj;

    if (otherHolding && (!picked || picked === other.obj)) {
      h.obj = other.obj; // se une -> modo dos manos
      this._startTwo(other, h);
    } else if (picked) {
      h.obj = picked;
      this._startSingle(h);
    }
  }

  _onPinchEnd(h) {
    if (this.two && (this.two.a === h || this.two.b === h)) {
      const other = this.two.a === h ? this.two.b : this.two.a;
      this.two = null;
      h.obj = null;
      if (other.pinching && other.obj) this._startSingle(other); // la otra mano sigue agarrando
    } else {
      h.obj = null;
    }
  }

  // ---------- Una mano ----------
  _startSingle(h) {
    h.offset.copy(h.obj.position).sub(h.world);
    h.prevWorld.copy(h.world);
    h.qStart.copy(h.quat);
    h.objQStart.copy(h.obj.quaternion);
  }

  _updateSingle(h) {
    const obj = h.obj;

    if (this.rotationMode === 'drag') {
      // Arrastrar = girar como globo; el objeto se queda en su lugar.
      const dx = h.world.x - h.prevWorld.x;
      const dy = h.world.y - h.prevWorld.y;
      obj.rotateOnWorldAxis(Y_AXIS, dx * DRAG_GAIN);
      obj.rotateOnWorldAxis(X_AXIS, -dy * DRAG_GAIN);
      h.prevWorld.copy(h.world);
      return;
    }

    obj.position.copy(h.world).add(h.offset);
    obj.position.z = 0;

    if (this.rotationMode === 'wrist') {
      _qInv.copy(h.qStart).invert();
      _qDelta.multiplyQuaternions(h.quat, _qInv);
      scaleRotation(_qDelta, this.rotationGain);
      _qTarget.multiplyQuaternions(_qDelta, h.objQStart);
      obj.quaternion.slerp(_qTarget, 0.5);
    }
  }

  // ---------- Dos manos ----------
  _startTwo(a, b) {
    const obj = a.obj;
    _mid.addVectors(a.world, b.world).multiplyScalar(0.5);
    this.two = {
      a,
      b,
      obj,
      d0: Math.max(a.world.distanceTo(b.world), 0.05),
      s0: obj.scale.x,
      ang0: Math.atan2(b.world.y - a.world.y, b.world.x - a.world.x),
      q0: obj.quaternion.clone(),
      offset: obj.position.clone().sub(_mid),
    };
  }

  _updateTwo() {
    const t = this.two;
    if (!t.a.present || !t.b.present) return; // congela mientras vuelve la mano
    const obj = t.obj;

    const d = t.a.world.distanceTo(t.b.world);
    const target = THREE.MathUtils.clamp((t.s0 * d) / t.d0, MIN_SCALE, MAX_SCALE);
    obj.scale.setScalar(THREE.MathUtils.lerp(obj.scale.x, target, 0.5));

    _mid.addVectors(t.a.world, t.b.world).multiplyScalar(0.5);
    obj.position.copy(_mid).add(t.offset);
    obj.position.z = 0;

    if (this.rotationMode !== 'off') {
      const ang = Math.atan2(t.b.world.y - t.a.world.y, t.b.world.x - t.a.world.x);
      _qDelta.setFromAxisAngle(Z_AXIS, wrapAngle(ang - t.ang0));
      _qTarget.multiplyQuaternions(_qDelta, t.q0);
      obj.quaternion.slerp(_qTarget, 0.5);
    }
  }
}
