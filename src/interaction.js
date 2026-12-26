// Agarrar, mover, girar y escalar objetos con las manos.
//
// - Pellizco sobre un objeto = agarrarlo. Mover la mano = moverlo.
// - Girar la muñeca mientras lo agarras = girarlo.
// - Segunda mano pellizca (no sobre otro objeto) = modo dos manos:
//   separar/juntar = escalar, girar como volante = girar en el plano.

import * as THREE from 'three';

const GRACE_MS = 300; // si la cámara pierde la mano un momento, no suelta el objeto
const MIN_SCALE = 0.3;
const MAX_SCALE = 4;
const Z_AXIS = new THREE.Vector3(0, 0, 1);

const _qDelta = new THREE.Quaternion();
const _qInv = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _mid = new THREE.Vector3();

/** Multiplica el ángulo de un giro (para que no tengas que torcer tanto la muñeca). */
function scaleRotation(q, gain) {
  if (q.w < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  const s = Math.sqrt(Math.max(0, 1 - q.w * q.w));
  if (s < 1e-5) return q.identity();
  const angle = 2 * Math.acos(Math.min(1, q.w));
  _axis.set(q.x / s, q.y / s, q.z / s);
  return q.setFromAxisAngle(_axis, angle * gain);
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
    this.rotationEnabled = true;
    this.rotationGain = 1.3;
  }

  reset() {
    for (const h of this.hands.values()) h.obj = null;
    this.two = null;
  }

  _hand(label) {
    let h = this.hands.get(label);
    if (!h) {
      h = {
        label,
        pinching: false,
        present: false,
        lastSeen: 0,
        obj: null,
        world: new THREE.Vector3(),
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
  update(inputs, now) {
    for (const h of this.hands.values()) h.present = false;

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
      }
    }

    // Manos que desaparecieron más tiempo que la gracia: soltar.
    for (const [label, h] of this.hands) {
      if (!h.present && now - h.lastSeen > GRACE_MS) {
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

    // Estados visuales
    for (const obj of this.holo.objects) {
      const u = obj.userData;
      u.isGrabbed = false;
      u.isHovered = false;
      for (const h of this.hands.values()) {
        if (h.obj === obj) u.isGrabbed = true;
        if (h.present && this._hitScore(obj, h.world) < 1) u.isHovered = true;
      }
      if (u.isGrabbed) u.lastTouched = now;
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
      // Se une al objeto que ya tiene la otra mano -> modo dos manos.
      h.obj = other.obj;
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
    h.qStart.copy(h.quat);
    h.objQStart.copy(h.obj.quaternion);
  }

  _updateSingle(h) {
    const obj = h.obj;
    obj.position.copy(h.world).add(h.offset);
    obj.position.z = 0;

    if (this.rotationEnabled) {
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

    if (this.rotationEnabled) {
      const ang = Math.atan2(t.b.world.y - t.a.world.y, t.b.world.x - t.a.world.x);
      _qDelta.setFromAxisAngle(Z_AXIS, wrapAngle(ang - t.ang0));
      _qTarget.multiplyQuaternions(_qDelta, t.q0);
      obj.quaternion.slerp(_qTarget, 0.5);
    }
  }
}
