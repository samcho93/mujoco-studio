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
// 키: ground(흔적을 그릴 바닥 geom: plane 또는 hfield, 쉼표로 여러 개 — 첫 번째 위에 그림),
//     geoms(발 geom 이름, 쉼표 구분. * = 바닥에 닿는 모든 로봇 geom 을 자동으로),
//     draw(0 이면 흔적은 그리지 않고 발 영향 수치만 계산),
//     kpa(가장 진한 흔적이 되는 압력 kPa), min(흔적이 생기기 시작하는 압력 kPa), res(흔적 지도 해상도 px),
//     color(눌린 풀 색 r,g,b 0..1), soil(아주 세게 눌려 드러난 흙 색), fade(풀이 다시 일어서는 반감기 s, 0 = 영구)
import * as THREE from 'three';
import { mj, GEOM, type MjModel, type MjData } from './mujoco';

export interface PrintSpec {
  ground: number; grounds: number[]; geoms: number[]; auto: boolean; draw: boolean; kpa: number; min: number; res: number;
  color: number[]; soil: number[]; fade: number;
}

/** 발 하나가 지금 바닥에 주는 영향 (마지막 프레임) */
export interface FootStat {
  geom: number;
  /** 법선 하중 N */
  force: number;
  /** 접지 압력 kPa */
  kpa: number;
  /** 바닥 지지력(spec.kpa) 대비 압력 0..∞ */
  load: number;
  /** 침하 깊이 m (접촉 침투 깊이) */
  sink: number;
  /** 접촉점 미끄럼 속도 m/s */
  slip: number;
  /** 접지 면적 m² */
  area: number;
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
    const grounds = (kv.ground ?? '').split(',').map((s) => gid(s.trim())).filter((g) => g >= 0);
    const ground = grounds[0] ?? -1;
    const auto = (kv.geoms ?? '').trim() === '*';
    const geoms = auto ? [] : (kv.geoms ?? '').split(',').map((s) => gid(s.trim())).filter((g) => g >= 0);
    if (ground < 0 || (!auto && !geoms.length)) { console.warn('[studio:prints] ground/geoms 를 찾지 못함', kv); return null; }
    const num = (k: string, d: number) => (kv[k] != null && isFinite(+kv[k]) ? +kv[k] : d);
    const col = (k: string, d: number[]) => (kv[k] ? kv[k].split(',').map(Number) : d);
    return {
      ground, grounds, geoms, auto, draw: kv.draw !== '0', kpa: num('kpa', 10), min: num('min', 1.5), res: Math.min(4096, Math.max(128, num('res', 1024))),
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
  private acc = new Map<number, { f: number; x: number; y: number; z: number; sink: number; slip: number; nx: number; ny: number; nz: number }>();
  private area0 = new Map<number, number>();   // 발 목록을 적은 경우: 발바닥 면적 π·a·b
  /** 마지막 프레임의 발별 압력(kPa) — 상태 표시용 */
  pressure: number[] = [];
  /** 마지막 프레임에 바닥에 닿은 발들의 영향 */
  stats: FootStat[] = [];
  /** 리셋 이후 가장 깊은 침하(m) · 가장 큰 압력(kPa) */
  peakSink = 0; peakKpa = 0;
  /** 화면 표시·흔적 세기용으로 부드럽게 한 값 (충돌 순간의 한 프레임 튐을 걸러 냄, 시간 상수 약 0.1 s) */
  private ema = new Map<number, { f: number; sink: number; slip: number }>();
  private lastSim = -1;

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
    for (const g of spec.geoms) {
      const a = m.geom_size[g * 3], b = m.geom_size[g * 3 + 1] || a;
      this.area0.set(g, Math.PI * a * b);
    }
    this.overlay.visible = spec.draw;
  }

  /** 발 geom 모양과 침하 깊이로 접지 타원(반지름 a×b, 방향 = 월드 벡터 dir) */
  private patch(g: number, sink: number, d: MjData): { a: number; b: number; dx: number; dy: number; dz: number } {
    const m = this.m, t = m.geom_type[g], s0 = m.geom_size[g * 3], s1 = m.geom_size[g * 3 + 1], xm = d.geom_xmat;
    const ax = (c: number) => ({ dx: xm[g * 9 + c], dy: xm[g * 9 + 3 + c], dz: xm[g * 9 + 6 + c] });
    const cap = (r: number) => Math.min(r, Math.max(0.3 * r, Math.sqrt(2 * r * Math.max(sink, 0.0005))));
    if (this.area0.has(g)) return { a: s0, b: s1 || s0, ...ax(0) };
    switch (t) {
      case GEOM.BOX: return { a: s0, b: s1, ...ax(0) };
      case GEOM.CYLINDER: {                 // 바퀴: 폭(축 방향 반길이) × 눌린 길이
        const len = Math.min(0.6 * s0, Math.max(0.15 * s0, Math.sqrt(2 * s0 * Math.max(sink, 0.0005))));
        const z = ax(2);
        return Math.abs(z.dz) > 0.7 ? { a: s0, b: s0, ...ax(0) } : { a: s1, b: len, ...z };
      }
      case GEOM.SPHERE: case GEOM.CAPSULE: { const r = cap(s0); return { a: r, b: r, ...ax(0) }; }
      case GEOM.ELLIPSOID: return { a: cap(s0), b: cap(s1), ...ax(0) };
      default: { const r = Math.max(0.01, 0.35 * (m.geom_rbound[g] || 0.05)); return { a: r, b: r, ...ax(0) }; }
    }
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
    this.overlay.visible = this.ground.visible && this.spec.draw;
    if (d.time < this.lastTime - 1e-9) { this.clear(); this.peakSink = 0; this.peakKpa = 0; this.ema.clear(); }   // 리셋
    const advanced = d.time !== this.lastTime;
    this.lastTime = d.time;
    if (!advanced) return;
    this.contactForces(d);
    const sp = this.spec, m = this.m;
    this.inv.copy(this.ground.matrix).invert();
    this.pressure = sp.geoms.map(() => 0);
    this.stats = [];
    const dt = this.lastSim < 0 || d.time < this.lastSim ? 1 : d.time - this.lastSim;
    this.lastSim = d.time;
    const al = 1 - Math.exp(-dt / 0.1);
    for (const [g, e] of this.ema) if (!this.acc.has(g)) { e.f *= 1 - al; if (e.f < 1e-3) this.ema.delete(g); }
    for (const [g, c] of this.acc) {
      if (c.f <= 1e-6) continue;
      let e = this.ema.get(g);
      if (!e) { e = { f: c.f, sink: c.sink, slip: c.slip / c.f }; this.ema.set(g, e); }
      else { e.f += (c.f - e.f) * al; e.sink += (c.sink - e.sink) * al; e.slip += (c.slip / c.f - e.slip) * al; }
      const F = e.f, sink = e.sink, slip = e.slip;
      const pt = this.patch(g, sink, d);
      const area = this.area0.get(g) ?? Math.PI * pt.a * pt.b;
      const kpa = F / Math.max(1e-6, area) / 1000;
      const li = sp.geoms.indexOf(g);
      if (li >= 0) this.pressure[li] = kpa;
      this.stats.push({ geom: g, force: F, kpa, load: kpa / Math.max(1e-6, sp.kpa), sink, slip, area });
      if (sink > this.peakSink) this.peakSink = sink;
      if (kpa > this.peakKpa) this.peakKpa = kpa;
      if (!sp.draw || kpa <= sp.min) continue;
      // 끌리면 미끄러진 방향으로 길게, 푹 꺼지면 더 진하게
      const I = Math.min(1, (kpa - sp.min) / Math.max(1e-6, sp.kpa - sp.min) + Math.min(0.4, sink * 8));
      // 흔적 중심 = 실제로 바닥을 누른 접촉점(힘 가중 평균), 방향 = 발 geom 축 — 바닥 로컬 좌표로
      this.v.set(c.x / c.f, c.y / c.f, c.z / c.f).applyMatrix4(this.inv);
      const px = this.v.x, py = this.v.y;
      this.v.set(pt.dx, pt.dy, pt.dz).transformDirection(this.inv);
      const ang = Math.atan2(this.v.y, this.v.x);
      this.stamp(px, py, pt.a, pt.b, ang, I);
    }
    this.stats.sort((a, b) => b.force - a.force);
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
    this.acc.clear();
    const n = d.ncon;
    if (!n) return;
    const M = mj(), m = this.m;
    let vec: any = null, buf: any = null, vb: any = null;
    try {
      vec = d.contact;
      buf = new M.DoubleBuffer(6);
      vb = new M.DoubleBuffer(6);
      const grs = this.spec.grounds, gs = this.spec.geoms, auto = this.spec.auto;
      const gx = d.geom_xpos;
      for (let i = 0; i < n; i++) {
        const c = vec.get(i);
        if (!c) continue;
        const g1 = c.geom1, g2 = c.geom2, cp = c.pos, fr = c.frame, dist = c.dist;
        c.delete?.();
        const other = grs.includes(g1) ? g2 : grs.includes(g2) ? g1 : -1;
        if (other < 0) continue;
        if (auto ? m.geom_bodyid[other] === 0 : !gs.includes(other)) continue;
        M.mj_contactForce(m, d, i, buf);
        const fn = Math.max(0, buf.GetView()[0]);
        // 접촉점에서 발 표면의 속도(바닥은 정지) → 법선 성분을 뺀 크기 = 미끄럼 속도
        M.mj_objectVelocity(m, d, 5, other, vb, 0);
        const v = vb.GetView();
        const rx = cp[0] - gx[other * 3], ry = cp[1] - gx[other * 3 + 1], rz = cp[2] - gx[other * 3 + 2];
        let vx = v[3] + v[1] * rz - v[2] * ry, vy = v[4] + v[2] * rx - v[0] * rz, vz = v[5] + v[0] * ry - v[1] * rx;
        const vn = vx * fr[0] + vy * fr[1] + vz * fr[2];
        vx -= vn * fr[0]; vy -= vn * fr[1]; vz -= vn * fr[2];
        const slip = Math.hypot(vx, vy, vz);
        let a = this.acc.get(other);
        if (!a) { a = { f: 0, x: 0, y: 0, z: 0, sink: 0, slip: 0, nx: 0, ny: 0, nz: 0 }; this.acc.set(other, a); }
        a.f += fn;
        a.x += fn * cp[0]; a.y += fn * cp[1]; a.z += fn * cp[2];
        a.slip += fn * slip;
        if (-dist > a.sink) a.sink = -dist;
      }
    } catch { /* 접촉 정보를 못 읽으면 이번 프레임은 건너뜀 */ } finally {
      vec?.delete?.(); buf?.delete?.(); vb?.delete?.();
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
        // 은은하게: 눌린 풀은 살짝 밝고 누렇게. 바닥 탭이 만든 흔적(geoms=*)은 더 또렷하게
        D[k + 3] = Math.round(255 * (this.spec.auto ? Math.min(0.82, 0.18 + 0.7 * v) : Math.min(0.5, 0.08 + 0.45 * v)));
      }
    this.ctx.putImageData(this.img, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    this.tex.needsUpdate = true;
  }

  dispose() {
    this.tex.dispose();
    (this.overlay.material as THREE.Material).dispose();
  }
}
