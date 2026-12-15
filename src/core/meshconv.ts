// Mesh conversion utilities: three.js geometry <-> binary STL, loaders for many formats.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MeshoptSimplifier } from 'meshoptimizer';

/** Encode a non-indexed or indexed BufferGeometry as binary STL. */
export function geometryToSTL(geo: THREE.BufferGeometry): Uint8Array {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const ntri = Math.floor(pos.count / 3);
  const buf = new ArrayBuffer(84 + ntri * 50);
  const dv = new DataView(buf);
  const header = 'MuJoCo Studio binary STL';
  for (let i = 0; i < header.length; i++) dv.setUint8(i, header.charCodeAt(i));
  dv.setUint32(80, ntri, true);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  let o = 84;
  for (let t = 0; t < ntri; t++) {
    a.fromBufferAttribute(pos, t * 3); b.fromBufferAttribute(pos, t * 3 + 1); c.fromBufferAttribute(pos, t * 3 + 2);
    n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
    for (const v of [n, a, b, c]) { dv.setFloat32(o, v.x, true); dv.setFloat32(o + 4, v.y, true); dv.setFloat32(o + 8, v.z, true); o += 12; }
    dv.setUint16(o, 0, true); o += 2;
  }
  return new Uint8Array(buf);
}

/** Merge all meshes in an Object3D (with world transforms) into one position-only geometry. */
export function flattenObject(obj: THREE.Object3D): THREE.BufferGeometry | null {
  obj.updateMatrixWorld(true);
  const geos: THREE.BufferGeometry[] = [];
  obj.traverse((c: any) => {
    if (!c.isMesh || !c.geometry) return;
    let g: THREE.BufferGeometry = c.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
    g = g.index ? g.toNonIndexed() : g;
    g.applyMatrix4(c.matrixWorld);
    geos.push(g);
  });
  if (!geos.length) return null;
  return geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
}

export interface LoadedPart { name: string; geometry: THREE.BufferGeometry; color?: [number, number, number]; path: string[]; simplified?: [number, number] }

/** MuJoCo STL 디코더는 면 200,000개를 넘는 파일을 거부합니다. 여유를 두고 이보다 많으면 자동 단순화합니다. */
export const STL_FACE_LIMIT = 200000;
export const MAX_FACES = 100000;

export function triCount(g: THREE.BufferGeometry) {
  return Math.floor((g.index ? g.index.count : g.getAttribute('position').count) / 3);
}

/**
 * 삼각형이 maxTris보다 많으면 meshoptimizer(quadric 오차 기반)로 단순화합니다.
 * 위상 때문에 목표에 못 미치면 sloppy(격자 병합) 방식으로 한 번 더 줄입니다.
 */
export async function simplifyGeometry(geo: THREE.BufferGeometry, maxTris = MAX_FACES): Promise<{ geometry: THREE.BufferGeometry; from: number; to: number }> {
  const from = triCount(geo);
  if (from <= maxTris) return { geometry: geo, from, to: from };
  await MeshoptSimplifier.ready;
  let g = geo.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  g = mergeVertices(g, 1e-7);
  const pos = new Float32Array((g.getAttribute('position') as THREE.BufferAttribute).array);
  const idx = new Uint32Array(g.index!.array);
  const target = maxTris * 3;
  let [out] = MeshoptSimplifier.simplify(idx, pos, 3, target, 1.0, ['Prune']);
  if (out.length > target) [out] = MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, target, 1.0);
  const res = new THREE.BufferGeometry();
  res.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  res.setIndex(new THREE.BufferAttribute(out, 1));
  const compact = res.toNonIndexed();
  return { geometry: compact, from, to: Math.floor(out.length / 3) };
}

/** MuJoCo가 그대로 읽을 수 있는 이진 STL인지(ASCII 아님, 면 수 제한 이내) 확인 */
export function stlNeedsConversion(data: Uint8Array): boolean {
  if (data.byteLength < 84) return true;
  const n = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(80, true);
  const isBinary = 84 + n * 50 === data.byteLength;
  return !isBinary || n < 1 || n > STL_FACE_LIMIT;
}

const dec = new TextDecoder();

/** Load a mesh/CAD file to a list of parts (geometries in file units). 면이 너무 많은 파트는 자동 단순화합니다. */
export async function loadMeshFile(name: string, data: Uint8Array, onStatus?: (s: string) => void, maxTris = MAX_FACES): Promise<LoadedPart[]> {
  const parts = await loadMeshFileRaw(name, data, onStatus);
  for (const p of parts) {
    const n = triCount(p.geometry);
    if (n <= maxTris) continue;
    onStatus?.(`${p.name}: 면 ${n.toLocaleString()}개 → ${maxTris.toLocaleString()}개 이하로 단순화 중…`);
    await new Promise((r) => setTimeout(r, 0));
    const r = await simplifyGeometry(p.geometry, maxTris);
    p.geometry = r.geometry;
    p.simplified = [r.from, r.to];
  }
  return parts;
}

async function loadMeshFileRaw(name: string, data: Uint8Array, onStatus?: (s: string) => void): Promise<LoadedPart[]> {
  const ext = name.split('.').pop()!.toLowerCase();
  const base = name.split('/').pop()!.replace(/\.[^.]+$/, '');
  const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  if (ext === 'stl') {
    const { STLLoader } = await import('three/examples/jsm/loaders/STLLoader.js');
    const g = new STLLoader().parse(ab);
    return [{ name: base, geometry: g, path: [base] }];
  }
  if (ext === 'obj') {
    const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js');
    const o = new OBJLoader().parse(dec.decode(data));
    return objectToParts(o, base);
  }
  if (ext === 'ply') {
    const { PLYLoader } = await import('three/examples/jsm/loaders/PLYLoader.js');
    const g = new PLYLoader().parse(ab);
    return [{ name: base, geometry: g, path: [base] }];
  }
  if (ext === 'glb' || ext === 'gltf') {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const gltf: any = await new Promise((res, rej) => new GLTFLoader().parse(ext === 'glb' ? ab : dec.decode(data), '', res, rej));
    return objectToParts(gltf.scene, base);
  }
  if (ext === '3mf') {
    const { ThreeMFLoader } = await import('three/examples/jsm/loaders/3MFLoader.js');
    const o = new ThreeMFLoader().parse(ab);
    return objectToParts(o, base);
  }
  if (ext === 'dae') {
    const { ColladaLoader } = await import('three/examples/jsm/loaders/ColladaLoader.js');
    const c: any = new ColladaLoader().parse(dec.decode(data), '');
    return objectToParts(c.scene, base);
  }
  if (ext === 'step' || ext === 'stp' || ext === 'iges' || ext === 'igs' || ext === 'brep') {
    onStatus?.('OpenCascade(WASM) 로딩 중… (처음 한 번, 약 7MB)');
    const occt = await loadOcct();
    onStatus?.('CAD 형상 삼각분할 중…');
    const params = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.5 };
    const res = ext === 'brep' ? occt.ReadBrepFile(data, params) : ext.startsWith('i') ? occt.ReadIgesFile(data, params) : occt.ReadStepFile(data, params);
    if (!res.success) throw new Error('STEP/IGES 파일을 읽지 못했습니다');
    const parts: LoadedPart[] = [];
    const walk = (node: any, path: string[]) => {
      const p = node.name ? [...path, node.name] : path;
      for (const mi of node.meshes ?? []) {
        const mesh = res.meshes[mi];
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(mesh.attributes.position.array, 3));
        if (mesh.index) g.setIndex(Array.from(mesh.index.array as number[]));
        parts.push({ name: mesh.name || p[p.length - 1] || `${base}_${mi}`, geometry: g, color: mesh.color, path: p });
      }
      for (const c of node.children ?? []) walk(c, p);
    };
    walk(res.root, []);
    return parts;
  }
  throw new Error(`지원하지 않는 형식: .${ext}`);
}

function objectToParts(root: THREE.Object3D, base: string): LoadedPart[] {
  root.updateMatrixWorld(true);
  const parts: LoadedPart[] = [];
  root.traverse((c: any) => {
    if (!c.isMesh || !c.geometry) return;
    let g: THREE.BufferGeometry = c.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
    g.applyMatrix4(c.matrixWorld);
    const path: string[] = [];
    let p: THREE.Object3D | null = c;
    while (p && p !== root) { if (p.name) path.unshift(p.name); p = p.parent; }
    const col = c.material?.color;
    parts.push({ name: c.name || path[path.length - 1] || `${base}_${parts.length}`, geometry: g, color: col ? [col.r, col.g, col.b] : undefined, path: [base, ...path] });
  });
  return parts;
}

let occtP: Promise<any> | null = null;
export function loadOcct(): Promise<any> {
  if (!occtP) {
    occtP = new Promise((resolve, reject) => {
      const base = import.meta.env.BASE_URL + 'vendor/occt/';
      const s = document.createElement('script');
      s.src = base + 'occt-import-js.js';
      s.onload = () => {
        (window as any).occtimportjs({ locateFile: (f: string) => base + f }).then(resolve, reject);
      };
      s.onerror = () => reject(new Error('OpenCascade 스크립트를 불러오지 못했습니다'));
      document.head.appendChild(s);
    });
  }
  return occtP;
}

/** Convert a mesh file MuJoCo can't read (dae/ply/glb...) into binary STL. */
export async function convertToSTL(name: string, data: Uint8Array): Promise<Uint8Array> {
  const parts = await loadMeshFile(name, data);
  const geos = parts.map((p) => { const g = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry; for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k); return g; });
  const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
  if (!merged) throw new Error('빈 메시');
  return geometryToSTL(merged);
}

/** Basic mesh statistics for the mesh analyzer. */
export function meshStats(geo: THREE.BufferGeometry) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const ntri = pos.count / 3;
  const box = new THREE.Box3().setFromBufferAttribute(pos);
  // signed volume, centroid and inertia (about centroid) via tetrahedra (unit density)
  let vol = 0;
  const c = new THREE.Vector3();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3();
  let xx = 0, yy = 0, zz = 0;
  for (let t = 0; t < ntri; t++) {
    a.fromBufferAttribute(pos, t * 3); b.fromBufferAttribute(pos, t * 3 + 1); d.fromBufferAttribute(pos, t * 3 + 2);
    const v = a.dot(new THREE.Vector3().crossVectors(b, d)) / 6;
    vol += v;
    c.x += v * (a.x + b.x + d.x) / 4; c.y += v * (a.y + b.y + d.y) / 4; c.z += v * (a.z + b.z + d.z) / 4;
    const sq = (p: number, q: number, r: number) => (p * p + q * q + r * r + p * q + q * r + r * p) / 10;
    xx += v * sq(a.x, b.x, d.x); yy += v * sq(a.y, b.y, d.y); zz += v * sq(a.z, b.z, d.z);
  }
  if (Math.abs(vol) > 1e-15) c.divideScalar(vol);
  // second moments about origin -> about centroid
  const Ixx = (yy + zz) - vol * (c.y * c.y + c.z * c.z);
  const Iyy = (xx + zz) - vol * (c.x * c.x + c.z * c.z);
  const Izz = (xx + yy) - vol * (c.x * c.x + c.y * c.y);
  return { ntri, box, volume: Math.abs(vol), centroid: c, inertiaPerDensity: [Math.abs(Ixx), Math.abs(Iyy), Math.abs(Izz)], watertightHint: vol > 0 };
}
