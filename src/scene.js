// Escena Three.js estilo holograma: wireframes cian gruesos + bloom.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

const CYAN = new THREE.Color(0x3ff2ff);
const HOVER = new THREE.Color(0xb8fbff);
const LINE_WIDTH = 3; // px
const _spinAxis = new THREE.Vector3();

export class HoloScene {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(0x000000, 1);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 100);
    this.camera.position.set(0, 0, 12);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.6, 0.3, 0.12);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.lineMaterials = [];
    this.objects = [];
    this._buildBackground();
    this._buildObjects();

    this.resize();
    this.reset();
    addEventListener('resize', () => this.resize());
  }

  // ---------- Construcción ----------
  _lineMaterial(opacity = 0.95, width = LINE_WIDTH) {
    const mat = new LineMaterial({
      color: CYAN.clone(),
      linewidth: width,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    mat.userData.baseWidth = width;
    this.lineMaterials.push(mat);
    return mat;
  }

  _edges(geometry, mat) {
    const g = new LineSegmentsGeometry().fromEdgesGeometry(new THREE.EdgesGeometry(geometry, 1));
    return new LineSegments2(g, mat);
  }

  /** Objeto holograma: contorno principal + figura interior + relleno tenue. */
  _makeHolo(name, outerGeo, innerGeo) {
    const group = new THREE.Group();
    group.name = name;

    const outerMat = this._lineMaterial(0.95);
    group.add(this._edges(outerGeo, outerMat));

    const innerMat = this._lineMaterial(0.55, 2);
    if (innerGeo) group.add(this._edges(innerGeo, innerMat));

    const fill = new THREE.Mesh(
      outerGeo,
      new THREE.MeshBasicMaterial({
        color: CYAN,
        transparent: true,
        opacity: 0.025,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    group.add(fill);

    outerGeo.computeBoundingSphere();
    group.userData = {
      name,
      mats: [outerMat, innerMat],
      fill,
      radius: outerGeo.boundingSphere.radius,
      hover: 0, // 0..1 animado
      grab: 0, // 0..1 animado
      isHovered: false,
      isGrabbed: false,
      lastTouched: 0,
      spin: new THREE.Vector3(), // inercia de giro (eje * rad/s)
      angVel: new THREE.Vector3(),
      prevQ: new THREE.Quaternion(),
    };
    this.scene.add(group);
    this.objects.push(group);
    return group;
  }

  _buildObjects() {
    this._makeHolo('Núcleo', new THREE.IcosahedronGeometry(1.3, 0), new THREE.DodecahedronGeometry(0.6, 0));
    this._makeHolo('Cubo', new THREE.BoxGeometry(2, 2, 2), new THREE.OctahedronGeometry(0.85));
    this._makeHolo('Anillo', new THREE.TorusGeometry(1.1, 0.4, 6, 20), new THREE.TorusGeometry(1.1, 0.06, 3, 20));
  }

  _buildBackground() {
    const grid = new THREE.GridHelper(60, 60, CYAN, CYAN);
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -10;
    grid.material.transparent = true;
    grid.material.opacity = 0.025;
    grid.material.depthWrite = false;
    this.scene.add(grid);
  }

  // ---------- Utilidades ----------
  /** Medio alto/ancho visible en el plano z = 0. */
  halfExtents() {
    const hh = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.camera.position.z;
    return { hw: hh * this.camera.aspect, hh };
  }

  /** Pixel de pantalla -> punto en el plano z = 0. */
  screenToWorld(px, py, out = new THREE.Vector3()) {
    const { hw, hh } = this.halfExtents();
    return out.set((px / innerWidth) * 2 * hw - hw, hh - (py / innerHeight) * 2 * hh, 0);
  }

  reset() {
    const { hw } = this.halfExtents();
    const xs = [-hw * 0.5, 0, hw * 0.5];
    this.objects.forEach((obj, i) => {
      obj.position.set(xs[i], 0, 0);
      obj.quaternion.identity();
      obj.rotation.set(0.4, 0.6 * i, 0);
      obj.scale.setScalar(1);
      obj.userData.lastTouched = 0;
      obj.userData.spin.set(0, 0, 0);
    });
  }

  resize() {
    const dpr = Math.min(devicePixelRatio, 2);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(innerWidth, innerHeight);
    for (const m of this.lineMaterials) m.resolution.set(innerWidth, innerHeight);
  }

  // ---------- Animación ----------
  update(dt, now) {
    const k = 1 - Math.exp(-dt * 12); // suavizado de los efectos visuales
    for (const obj of this.objects) {
      const u = obj.userData;
      u.hover += ((u.isHovered ? 1 : 0) - u.hover) * k;
      u.grab += ((u.isGrabbed ? 1 : 0) - u.grab) * k;

      for (const m of u.mats) {
        // Agarrado = un poco más claro y grueso, pero sin volverse una mancha blanca.
        m.color.copy(CYAN).lerp(HOVER, Math.max(u.hover * 0.6, u.grab));
        m.linewidth = m.userData.baseWidth + Math.max(u.hover * 0.5, u.grab);
      }
      u.fill.material.opacity = 0.02 + u.hover * 0.015 + u.grab * 0.02;

      // Inercia: sigue girando después de soltarlo y frena poco a poco.
      const spinSpeed = u.spin.length();
      if (!u.isGrabbed && spinSpeed > 0.05) {
        _spinAxis.copy(u.spin).divideScalar(spinSpeed);
        obj.rotateOnWorldAxis(_spinAxis, spinSpeed * dt);
        u.spin.multiplyScalar(Math.exp(-dt * 1.2));
        u.lastTouched = now;
      }

      // Giro lento si nadie lo ha tocado en 2.5 s.
      if (!u.isGrabbed && now - u.lastTouched > 2500) {
        obj.rotateOnWorldAxis(THREE.Object3D.DEFAULT_UP, dt * 0.25);
      }
    }
  }

  render() {
    this.composer.render();
  }
}
