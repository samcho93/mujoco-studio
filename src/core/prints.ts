// 바닥에 남는 발자국·이동 흔적 (MuJoCo Studio 렌더러 확장).
//
// MuJoCo 바닥은 변형되지 않으므로, 물리 엔진이 계산한 실제 접촉력으로 '눌린 정도'를 구해 바닥 위에 그린다.
//   압력 p = (발 geom 과 바닥 사이 법선 접촉력의 합) / (발바닥 면적 π·a·b)
//   p 가 min 보다 크면 발 모양(타원, 발 방향)으로 흔적을 남기고, kpa 에 가까울수록 진하게(풀이 눕고 → 흙이 보임).
// 같은 자리를 더 세게 누르면 더 진해지고(최댓값 유지), 끌리면 끌린 자국이 된다. 시뮬레이션을 리셋하면 지워진다.
//
//   <custom>
//     <text name="studio:prints" data="ground=grass_field geoms=front_l_foot,front_r_foot,hind_l_foot,hind_r_foot
//            kpa=10 min=1.5 res=1024 color=0.55,0.6,0.3 soil=0.36,0.29,0.18 fade=0"/>
//   </custom>
//
// 키: ground(흔적을 그릴 바닥 geom: plane 또는 hfield), geoms(발 geom 이름, 쉼표 구분),
//     kpa(가장 진한 흔적이 되는 압력 kPa), min(흔적이 생기기 시작하는 압력 kPa), res(흔적 지도 해상도 px),
//     color(눌린 풀 색 r,g,b 0..1), soil(아주 세게 눌려 드러난 흙 색), fade(풀이 다시 일어서는 반감기 s, 0 = 영구)
import * as THREE from 'three';
import { mj, type MjModel, type MjData } from './mujoco';

export interface PrintSpec {
  ground: number; geoms: number[]; kpa: number; min: number; res: number;
  color: number[]; soil: number[]; fade: number;
}

function readStr(buf: ArrayLike<number>, adr: number, len?: number): string {
  let end = adr;
  const max = len != null ? adr + len : buf.length;
  while (end < max && buf[end] !== 0) end++;
  const bytes = new Uint8Array(end - adr);
  for (let i = adr; i < end; i++) bytes[i - adr] = buf[i] & 0xff;
  return new TextDecoder().decode(bytes);
}

export function parsePrints(m: MjModel): PrintSpec | null {
  const n = m.ntext ?? 0;
  for (let i = 0; i < n; i++) {
    if (readStr(m.names, m.name_textadr[i]) !== 'studio:prints') continue;
    const kv: Record<string, string> = {};
    for (const tok of readStr(m.text_data, m.text_adr[i], m.text_size[i]).trim().split(/\s+/)) {
      const k = tok.indexOf('='); if (k > 0) kv[tok.slice(0, k)] = tok.slice(k + 1);
    }
    const gid = (name: string) => {
      for (let g = 0; g < m.ngeom; g++) if (readStr(m.names, m.name_geomadr[g]) === name) return g;
      return -1;
    };
    const ground = gid(kv.ground ?? '');
    const geoms = (kv.geoms ?? '').split(',').map((s) => gid(s.trim())).filter((g) => g >= 0);
    if (ground < 0 || !geoms.length) { console.warn('[studio:prints] ground/geoms 를 찾지 못함', kv); return null; }
    const num = (k: string, d: number) => (kv[k] != null && isFinite(+kv[k]) ? +kv[k] : d);
    const col = (k: string, d: number[]) => (kv[k] ? kv[k].split(',').map(Number) : d);
    return {
      ground, geoms, kpa: num('kpa', 10), min: num('min', 1.5), res: Math.min(4096, Math.max(128, num('res', 1024))),
      color: col('color', [0.55, 0.6, 0.3]), soil: col('soil', [0.36, 0.29, 0.18]), fade: num('fade', 0),
    };
  }
  return null;
}

export class PrintLayer {
  readonly overlay: THREE.Mesh;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private img: ImageData;
  private tex: THREE.CanvasTexture;
  private grid: Float32Array;          // 0..1 눌린 정도
  private sx: number; private sy: number; private cx: number; private cy: number;
  private dirty: [number, number, number, number] | null = null;
  private lastUpload = 0;
  private lastTime = -1;
  private lastFade = 0;
  private inv = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private force: Float64Array;
  private cpos: Float64Array;         // 발별 접촉점 (힘 가중 평균, 월드 x y z)
  private area: Float64Array;
  /** 마지막 프레임의 발별 압력(kPa) — 상태 표시용 */
  pressure: number[] = [];

  constructor(readonly spec: PrintSpec, private m: MjModel, readonly ground: THREE.Mesh) {
    const res = spec.res;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = res;
    this.ctx = this.canvas.getContext('2d')!;
    this.img = this.ctx.createImageData(res, res);
    this.grid = new Float32Array(res * res);
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 8;
    const geo = ground.geometry;
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    this.sx = (bb.max.x - bb.min.x) / 2; this.sy = (bb.max.y - bb.min.y) / 2;
    this.cx = (bb.max.x + bb.min.x) / 2; this.cy = (bb.max.y + bb.min.y) / 2;
    const mat = new THREE.MeshStandardMaterial({
      map: this.tex, transparent: true, depthWrite: false, roughness: 1, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
      vertexColors: !!geo.getAttribute('color'),
    });
    this.overlay = new THREE.Mesh(geo, mat);
    this.overlay.matrixAutoUpdate = false;
    this.overlay.receiveShadow = true;
    this.overlay.renderOrder = 1;
    this.overlay.raycast = () => {};   // 선택(피킹) 대상 아님
    this.force = new Float64Array(spec.geoms.length);
    this.cpos = new Float64Array(spec.geoms.length * 3);
    this.area = new Float64Array(spec.geoms.length);
    spec.geoms.forEach((g, k) => {
      const a = m.geom_size[g * 3], b = m.geom_size[g * 3 + 1] || a;
      this.area[k] = Math.PI * a * b;
    });
  }

  clear() {
    this.grid.fill(0);
    this.img.data.fill(0);
    this.ctx.putImageData(this.img, 0, 0);
    this.tex.needsUpdate = true;
    this.dirty = null;
  }

  update(d: MjData) {
    this.overlay.matrix.copy(this.ground.matrix);
    this.overlay.matrixWorldNeedsUpdate = true;
    this.overlay.visible = this.ground.visible;
    if (d.time < this.lastTime - 1e-9) this.clear();          // 리셋
    const advanced = d.time !== this.lastTime;
    this.lastTime = d.time;
    if (!advanced) return;
    this.contactForces(d);
    const sp = this.spec, m = this.m;
    this.inv.copy(this.ground.matrix).invert();
    this.pressure = [];
    sp.geoms.forEach((g, k) => {
      const kpa = this.force[k] / this.area[k] / 1000;
      this.pressure.push(kpa);
      if (kpa <= sp.min) return;
      const I = Math.min(1, (kpa - sp.min) / Math.max(1e-6, sp.kpa - sp.min));
      // 흔적 중심 = 실제로 바닥을 누른 접촉점(힘 가중 평균), 방향 = 발 geom x축 — 바닥 로컬 좌표로
      const gm = d.geom_xmat, F = this.force[k];
      this.v.set(this.cpos[k * 3] / F, this.cpos[k * 3 + 1] / F, this.cpos[k * 3 + 2] / F).applyMatrix4(this.inv);
      const px = this.v.x, py = this.v.y;
      this.v.set(gm[g * 9], gm[g * 9 + 3], gm[g * 9 + 6]).transformDirection(this.inv);
      const ang = Math.atan2(this.v.y, this.v.x);
      const a = m.geom_size[g * 3], b = m.geom_size[g * 3 + 1] || a;
      this.stamp(px, py, a, b, ang, I);
    });
    if (sp.fade > 0 && d.time - this.lastFade > 1) {
      const f = Math.pow(0.5, (d.time - this.lastFade) / sp.fade);
      this.lastFade = d.time;
      for (let i = 0; i < this.grid.length; i++) this.grid[i] *= f;
      const r = sp.res; this.mark(0, 0, r - 1, r - 1);
    }
    const now = performance.now();
    if (this.dirty && now - this.lastUpload > 66) { this.flush(); this.lastUpload = now; }
  }

  private contactForces(d: MjData) {
    this.force.fill(0);
    this.cpos.fill(0);
    const n = d.ncon;
    if (!n) return;
    const M = mj();
    let vec: any = null, buf: any = null;
    try {
      vec = d.contact;
      buf = new M.DoubleBuffer(6);
      const gr = this.spec.ground, gs = this.spec.geoms;
      for (let i = 0; i < n; i++) {
        const c = vec.get(i);
        if (!c) continue;
        const g1 = c.geom1, g2 = c.geom2, cp = c.pos;
        c.delete?.();
        const other = g1 === gr ? g2 : g2 === gr ? g1 : -1;
        if (other < 0) continue;
        const k = gs.indexOf(other);
        if (k < 0) continue;
        M.mj_contactForce(this.m, d, i, buf);
        const fn = Math.max(0, buf.GetView()[0]);
        this.force[k] += fn;
        this.cpos[k * 3] += fn * cp[0]; this.cpos[k * 3 + 1] += fn * cp[1]; this.cpos[k * 3 + 2] += fn * cp[2];
      }
    } catch { /* 접촉 정보를 못 읽으면 이번 프레임은 건너뜀 */ } finally {
      vec?.delete?.(); buf?.delete?.();
    }
  }

  /** 바닥 로컬 (x, y) 에 반지름 a×b, 방향 ang 의 타원 흔적. 가장자리는 부드럽게. */
  private stamp(x: number, y: number, a: number, b: number, ang: number, I: number) {
    const r = this.spec.res;
    const ppx = r / (2 * this.sx), ppy = r / (2 * this.sy);
    const u = (x - this.cx + this.sx) * ppx, vv = (1 - (y - this.cy + this.sy) / (2 * this.sy)) * r;
    const R = Math.max(a, b);
    const x0 = Math.max(0, Math.floor(u - R * ppx)), x1 = Math.min(r - 1, Math.ceil(u + R * ppx));
    const y0 = Math.max(0, Math.floor(vv - R * ppy)), y1 = Math.min(r - 1, Math.ceil(vv + R * ppy));
    if (x0 > x1 || y0 > y1) return;
    const c = Math.cos(ang), s = Math.sin(ang);
    for (let py = y0; py <= y1; py++) {
      const wy = -((py + 0.5) - vv) / ppy;
      for (let px = x0; px <= x1; px++) {
        const wx = ((px + 0.5) - u) / ppx;
        const lx = (wx * c + wy * s) / a, ly = (-wx * s + wy * c) / b;
        const q = lx * lx + ly * ly;
        if (q >= 1) continue;
        const e = q < 0.55 ? 1 : 1 - (q - 0.55) / 0.45;           // 가장자리 부드럽게
        const val = I * e * e * (3 - 2 * e);
        const i = py * r + px;
        if (val > this.grid[i]) this.grid[i] = val;
      }
    }
    this.mark(x0, y0, x1, y1);
  }

  private mark(x0: number, y0: number, x1: number, y1: number) {
    if (!this.dirty) this.dirty = [x0, y0, x1, y1];
    else {
      const dd = this.dirty;
      dd[0] = Math.min(dd[0], x0); dd[1] = Math.min(dd[1], y0); dd[2] = Math.max(dd[2], x1); dd[3] = Math.max(dd[3], y1);
    }
  }

  private flush() {
    const [x0, y0, x1, y1] = this.dirty!;
    this.dirty = null;
    const r = this.spec.res, D = this.img.data, g = this.grid;
    const C = this.spec.color.map((v) => Math.round(Math.pow(v, 1 / 2.2) * 255));
    const S = this.spec.soil.map((v) => Math.round(Math.pow(v, 1 / 2.2) * 255));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * r + x, k = i * 4, v = g[i];
        if (v <= 0.003) { D[k + 3] = 0; continue; }
        const t = v < 0.8 ? 0 : (v - 0.8) / 0.2;                   // 아주 세게 눌린 곳만 흙 색
        const st = t * t * (3 - 2 * t);
        D[k] = C[0] + (S[0] - C[0]) * st;
        D[k + 1] = C[1] + (S[1] - C[1]) * st;
        D[k + 2] = C[2] + (S[2] - C[2]) * st;
        D[k + 3] = Math.round(255 * Math.min(0.5, 0.08 + 0.45 * v)); // 은은하게: 눌린 풀은 살짝 밝고 누렇게
      }
    this.ctx.putImageData(this.img, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    this.tex.needsUpdate = true;
  }

  dispose() {
    this.tex.dispose();
    (this.overlay.material as THREE.Material).dispose();
  }
}
