// Gestos con reglas simples (después se compara contra un modelo entrenado):
// - Pellizco: distancia 3D pulgar-índice / tamaño de la mano, con histéresis.
// - Orientación de la palma: cuaternión a partir de muñeca y nudillos.

import * as THREE from 'three';

// Puntos de MediaPipe
const WRIST = 0;
const THUMB_TIP = 4;
const INDEX_MCP = 5;
const INDEX_TIP = 8;
const MIDDLE_MCP = 9;
const PINKY_MCP = 17;

function dist3(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Qué tan cerrado está el pellizco. ~0.2 tocándose, ~1 mano abierta. No depende de la distancia a la cámara. */
export function pinchRatio(world) {
  const hand = dist3(world[WRIST], world[MIDDLE_MCP]);
  return hand > 1e-6 ? dist3(world[THUMB_TIP], world[INDEX_TIP]) / hand : 1;
}

export class PinchDetector {
  constructor({ close = 0.3, open = 0.45 } = {}) {
    this.close = close; // por debajo: se cierra el pellizco
    this.open = open; // por encima: se abre (el hueco entre los dos evita parpadeos)
    this.ratio = null;
    this.pinching = false;
  }

  update(rawRatio) {
    this.ratio = this.ratio === null ? rawRatio : this.ratio * 0.5 + rawRatio * 0.5;
    if (this.pinching) {
      if (this.ratio > this.open) this.pinching = false;
    } else if (this.ratio < this.close) {
      this.pinching = true;
    }
    return this.pinching;
  }
}

// Coordenadas de MediaPipe (x der, y abajo, z lejos de la cámara) -> escena en espejo
// (x der, y arriba, z hacia ti). Así la mano en pantalla se mueve como en un espejo.
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _up = new THREE.Vector3();
const _across = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _m = new THREE.Matrix4();
const toScene = (p, out) => out.set(-p.x, -p.y, -p.z);

/** Orientación de la palma como cuaternión. */
export function palmQuaternion(world, out = new THREE.Quaternion()) {
  const wrist = toScene(world[WRIST], _a);
  const middle = toScene(world[MIDDLE_MCP], _b);
  const index = toScene(world[INDEX_MCP], _c);
  const pinky = toScene(world[PINKY_MCP], _d);

  _up.subVectors(middle, wrist).normalize();
  _across.subVectors(index, pinky);
  _normal.crossVectors(_across, _up).normalize();
  _across.crossVectors(_up, _normal).normalize();
  _m.makeBasis(_across, _up, _normal);
  return out.setFromRotationMatrix(_m);
}

/** Estado de gestos de una mano (uno por etiqueta Left/Right). */
export class HandGestures {
  constructor() {
    this.pinch = new PinchDetector();
    this.quat = new THREE.Quaternion();
    this._raw = new THREE.Quaternion();
    this._hasQuat = false;
  }

  update(hand) {
    const pinching = this.pinch.update(pinchRatio(hand.world));
    palmQuaternion(hand.world, this._raw);
    if (!this._hasQuat) {
      this.quat.copy(this._raw);
      this._hasQuat = true;
    } else {
      this.quat.slerp(this._raw, 0.35); // suaviza el giro
    }
    return { pinching, ratio: this.pinch.ratio, quat: this.quat };
  }
}
