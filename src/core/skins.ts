// MuJoCo <skin> (뼈 가중치로 휘는 메시) 렌더링.
//
// MuJoCo 는 스킨 정점을 mjData 에 계산해 두지 않고 시각화 단계(mjv_updateSkin)에서 만든다.
// 여기서도 같은 방식(선형 블렌드 스키닝)으로 매 프레임 CPU 에서 정점·법선을 계산한다.
//   뼈 b 변환: R_b = R(xquat_b) · R(bindquat_b)⁻¹,  t_b = xpos_b − R_b · bindpos_b
//   정점 v'   = Σ_b w_b · (R_b · v + t_b)        (가중치 합으로 정규화)
import * as THREE from 'three';
import type { MjModel, MjData } from './mujoco';

interface SkinData {
  mesh: THREE.Mesh;
  group: number;
  rest: Float32Array;       // 바인드 자세 정점 (월드)
  restN: Float32Array;      // 바인드 자세 법선
  bones: { body: number; ids: Int32Array; w: Float32Array; bp: THREE.Vector3; bqInv: THREE.Quaternion }[];
  wsum: Float32Array;
  inflate: number;
}

const _q = new THREE.Quaternion();
const _m = new THREE.Matrix3();
const _t = new THREE.Vector3();

export class SkinSet {
  readonly group = new THREE.Group();
  private skins: SkinData[] = [];

  constructor(m: MjModel, material: (matid: number, rgba: number[]) => THREE.Material) {
    const n = m.nskin ?? 0;
    for (let s = 0; s < n; s++) {
      const va = m.skin_vertadr[s], nv = m.skin_vertnum[s];
      const fa = m.skin_faceadr[s], nf = m.skin_facenum[s];
      const ta = m.skin_texcoordadr[s];
      const rest = new Float32Array(nv * 3);
      for (let i = 0; i < nv * 3; i++) rest[i] = m.skin_vert[va * 3 + i];
      const idx = new Uint32Array(nf * 3);
      for (let i = 0; i < nf * 3; i++) idx[i] = m.skin_face[fa * 3 + i];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(rest.slice(), 3));
      if (ta >= 0) {
        const uv = new Float32Array(nv * 2);
        for (let i = 0; i < nv * 2; i++) uv[i] = m.skin_texcoord[ta * 2 + i];
        geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      }
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      // 바인드 자세 법선: UV 이음매로 갈라진 정점도 같은 위치끼리 법선을 공유해 매끈하게
      geo.computeVertexNormals();
      const restN = smoothNormals(rest, geo.getAttribute('normal').array as Float32Array);
      geo.setAttribute('normal', new THREE.BufferAttribute(restN.slice(), 3));
      const r = m.skin_rgba;
      const mat = material(m.skin_matid[s], [r[s * 4], r[s * 4 + 1], r[s * 4 + 2], r[s * 4 + 3]]);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.frustumCulled = false;   // 정점이 매 프레임 움직이므로
      mesh.userData = { skinId: s };
      const bones: SkinData['bones'] = [];
      const wsum = new Float32Array(nv);
      const ba = m.skin_boneadr[s], nb = m.skin_bonenum[s];
      for (let b = ba; b < ba + nb; b++) {
        const a = m.skin_bonevertadr[b], c = m.skin_bonevertnum[b];
        const ids = new Int32Array(c), w = new Float32Array(c);
        for (let k = 0; k < c; k++) { ids[k] = m.skin_bonevertid[a + k]; w[k] = m.skin_bonevertweight[a + k]; wsum[ids[k]] += w[k]; }
        const bq = m.skin_bonebindquat;   // MuJoCo 쿼터니언 (w, x, y, z)
        bones.push({
          body: m.skin_bonebodyid[b], ids, w,
          bp: new THREE.Vector3(m.skin_bonebindpos[b * 3], m.skin_bonebindpos[b * 3 + 1], m.skin_bonebindpos[b * 3 + 2]),
          bqInv: new THREE.Quaternion(bq[b * 4 + 1], bq[b * 4 + 2], bq[b * 4 + 3], bq[b * 4]).normalize().invert(),
        });
      }
      this.skins.push({ mesh, group: m.skin_group?.[s] ?? 0, rest, restN, bones, wsum, inflate: m.skin_inflate?.[s] ?? 0 });
      this.group.add(mesh);
    }
  }

  get meshes() { return this.skins.map((s) => s.mesh); }
  groupOf(i: number) { return this.skins[i].group; }
  /** Body whose bone weighs most on vertex v of skin i (for picking). */
  bodyAtVertex(i: number, v: number): number {
    let best = -1, bw = -1;
    for (const b of this.skins[i].bones) {
      const ids = b.ids;
      for (let k = 0; k < ids.length; k++) if (ids[k] === v && b.w[k] > bw) { bw = b.w[k]; best = b.body; }
    }
    return best;
  }
  /** Dominant body per vertex of skin i (cached). */
  private dom: (Int32Array | undefined)[] = [];
  dominant(i: number): Int32Array {
    let d = this.dom[i];
    if (d) return d;
    const s = this.skins[i];
    const nv = s.rest.length / 3;
    d = new Int32Array(nv).fill(-1);
    const best = new Float32Array(nv).fill(-1);
    for (const b of s.bones) for (let k = 0; k < b.ids.length; k++) { const v = b.ids[k]; if (b.w[k] > best[v]) { best[v] = b.w[k]; d[v] = b.body; } }
    this.dom[i] = d;
    return d;
  }
  /** World bounding box of the vertices of skin i mainly driven by the given bodies (empty box if none). */
  boxFor(i: number, bodies: Set<number>, box: THREE.Box3): THREE.Box3 {
    const d = this.dominant(i);
    const P = this.skins[i].mesh.geometry.getAttribute('position').array as Float32Array;
    const v3 = new THREE.Vector3();
    for (let v = 0; v < d.length; v++) if (bodies.has(d[v])) box.expandByPoint(v3.set(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]));
    return box;
  }
  /** Body with the largest total bone weight in skin i. */
  mainBody(i: number): number {
    const s = this.skins[i];
    if ((s as any)._main !== undefined) return (s as any)._main;
    let best = -1, bw = -1;
    for (const b of s.bones) { let t = 0; for (let k = 0; k < b.w.length; k++) t += b.w[k]; if (t > bw) { bw = t; best = b.body; } }
    (s as any)._main = best;
    return best;
  }

  update(d: MjData) {
    const xp = d.xpos, xq = d.xquat;
    for (const s of this.skins) {
      const pos = s.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const nor = s.mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
      const P = pos.array as Float32Array, N = nor.array as Float32Array;
      P.fill(0); N.fill(0);
      const R = s.rest, RN = s.restN;
      for (const b of s.bones) {
        const i = b.body;
        _q.set(xq[i * 4 + 1], xq[i * 4 + 2], xq[i * 4 + 3], xq[i * 4]).multiply(b.bqInv);
        _m.setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(_q));
        const e = _m.elements;   // 열 우선
        _t.copy(b.bp).applyMatrix3(_m);
        const tx = xp[i * 3] - _t.x, ty = xp[i * 3 + 1] - _t.y, tz = xp[i * 3 + 2] - _t.z;
        const ids = b.ids, w = b.w;
        for (let k = 0; k < ids.length; k++) {
          const v = ids[k] * 3, wk = w[k];
          const x = R[v], y = R[v + 1], z = R[v + 2];
          P[v] += wk * (e[0] * x + e[3] * y + e[6] * z + tx);
          P[v + 1] += wk * (e[1] * x + e[4] * y + e[7] * z + ty);
          P[v + 2] += wk * (e[2] * x + e[5] * y + e[8] * z + tz);
          const nx = RN[v], ny = RN[v + 1], nz = RN[v + 2];
          N[v] += wk * (e[0] * nx + e[3] * ny + e[6] * nz);
          N[v + 1] += wk * (e[1] * nx + e[4] * ny + e[7] * nz);
          N[v + 2] += wk * (e[2] * nx + e[5] * ny + e[8] * nz);
        }
      }
      const ws = s.wsum;
      for (let v = 0; v < ws.length; v++) {
        const k = v * 3, inv = ws[v] > 1e-9 ? 1 / ws[v] : 0;
        const nl = Math.hypot(N[k], N[k + 1], N[k + 2]) || 1;
        N[k] /= nl; N[k + 1] /= nl; N[k + 2] /= nl;
        P[k] = P[k] * inv + N[k] * s.inflate; P[k + 1] = P[k + 1] * inv + N[k + 1] * s.inflate; P[k + 2] = P[k + 2] * inv + N[k + 2] * s.inflate;
      }
      pos.needsUpdate = true; nor.needsUpdate = true;
    }
  }

  dispose() {
    for (const s of this.skins) { s.mesh.geometry.dispose(); (s.mesh.material as THREE.Material).dispose(); }
  }
}

/** 같은 위치(이음매로 복제된) 정점끼리 법선을 평균. */
function smoothNormals(pos: Float32Array, nrm: Float32Array): Float32Array {
  const out = new Float32Array(nrm.length);
  const map = new Map<string, number[]>();
  const n = pos.length / 3;
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(pos[i * 3] * 1e5)},${Math.round(pos[i * 3 + 1] * 1e5)},${Math.round(pos[i * 3 + 2] * 1e5)}`;
    const l = map.get(key); if (l) l.push(i); else map.set(key, [i]);
  }
  for (const l of map.values()) {
    let x = 0, y = 0, z = 0;
    for (const i of l) { x += nrm[i * 3]; y += nrm[i * 3 + 1]; z += nrm[i * 3 + 2]; }
    const h = Math.hypot(x, y, z) || 1;
    for (const i of l) { out[i * 3] = x / h; out[i * 3 + 1] = y / h; out[i * 3 + 2] = z / h; }
  }
  return out;
}
