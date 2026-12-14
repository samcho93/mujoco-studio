// Generic three.js viewport (Z-up) used by every 3D view in the app.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export class Viewport {
  readonly container: HTMLElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly root = new THREE.Group(); // content
  readonly hemi: THREE.HemisphereLight;
  readonly sun: THREE.DirectionalLight;
  readonly grid: THREE.GridHelper;
  private raf = 0;
  private ro: ResizeObserver;
  private disposed = false;
  private lastT = performance.now();
  frameHooks = new Set<(dt: number) => void>();
  bounds = new THREE.Box3(new THREE.Vector3(-1, -1, 0), new THREE.Vector3(1, 1, 1));

  constructor(container: HTMLElement) {
    this.container = container;
    container.classList.add('viewport');
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x1a2029);
    this.camera = new THREE.PerspectiveCamera(45, 1, 0.01, 1000);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(2.5, -2.5, 1.8);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.screenSpacePanning = true;
    this.controls.target.set(0, 0, 0.4);

    this.hemi = new THREE.HemisphereLight(0xdfe8ff, 0x3a3328, 1.3);
    this.hemi.position.set(0, 0, 1);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);
    const fill = new THREE.DirectionalLight(0xbfd4ff, 0.5);
    fill.position.set(-3, 2, 2);
    this.scene.add(fill);

    this.grid = new THREE.GridHelper(20, 40, 0x3c4656, 0x2a313c);
    this.grid.rotation.x = Math.PI / 2;
    this.grid.visible = false;
    this.scene.add(this.grid);
    this.scene.add(this.root);

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private loop(t: number) {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (t - this.lastT) / 1000);
    this.lastT = t;
    for (const h of this.frameHooks) {
      try { h(dt); } catch (e) { console.error(e); }
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  /** Configure lights/shadows for a scene of the given bounds. */
  setBounds(box: THREE.Box3) {
    if (box.isEmpty()) return;
    this.bounds.copy(box);
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(0.3, size.length() * 0.6);
    this.sun.position.set(c.x + r * 1.2, c.y - r * 0.8, c.z + r * 2.2);
    this.sun.target.position.copy(c);
    const cam = this.sun.shadow.camera as THREE.OrthographicCamera;
    cam.left = -r * 1.5; cam.right = r * 1.5; cam.top = r * 1.5; cam.bottom = -r * 1.5;
    cam.near = 0.01; cam.far = r * 8;
    cam.updateProjectionMatrix();
    this.camera.near = Math.max(0.001, r / 500);
    this.camera.far = Math.max(100, r * 200);
    this.camera.updateProjectionMatrix();
  }

  fit(box: THREE.Box3 = this.bounds) {
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(0.15, size.length() * 0.5);
    const dist = r / Math.sin((this.camera.fov * Math.PI) / 360) * 1.05;
    const dir = new THREE.Vector3(1, -1.25, 0.75).normalize();
    this.controls.target.copy(c);
    this.camera.position.copy(c).addScaledVector(dir, dist);
    this.camera.updateProjectionMatrix();
  }

  setView(dir: 'front' | 'side' | 'top' | 'iso') {
    const c = this.controls.target.clone();
    const dist = this.camera.position.distanceTo(c);
    const d = { front: [0, -1, 0.05], side: [1, 0, 0.05], top: [0, -0.001, 1], iso: [1, -1.25, 0.75] }[dir];
    const v = new THREE.Vector3(...(d as [number, number, number])).normalize();
    this.camera.position.copy(c).addScaledVector(v, dist);
  }

  /** NDC from a pointer event */
  ndc(ev: { clientX: number; clientY: number }) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  }
  raycast(ev: { clientX: number; clientY: number }, objects: THREE.Object3D[]) {
    const rc = new THREE.Raycaster();
    rc.setFromCamera(this.ndc(ev), this.camera);
    return rc.intersectObjects(objects, true).filter((h) => h.object.visible && isVisible(h.object));
  }

  screenshot(name = 'mujoco-studio.png') {
    this.renderer.render(this.scene, this.camera);
    const url = this.renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.controls.dispose();
    disposeObject(this.scene);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}

function isVisible(o: THREE.Object3D): boolean {
  let p: THREE.Object3D | null = o;
  while (p) { if (!p.visible) return false; p = p.parent; }
  return true;
}

export function disposeObject(o: THREE.Object3D) {
  o.traverse((c: any) => {
    c.geometry?.dispose?.();
    const mats = Array.isArray(c.material) ? c.material : c.material ? [c.material] : [];
    for (const m of mats) { m.map?.dispose?.(); m.dispose?.(); }
  });
}
