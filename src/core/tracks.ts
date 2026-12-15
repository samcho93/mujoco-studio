// 움직이는 궤도 벨트 (MuJoCo Studio 렌더러 확장).
//
// MuJoCo는 궤도 벨트처럼 경로를 따라 도는 표면을 직접 표현할 수 없어서, MJCF의 <custom><text>로
// 벨트를 선언하면 렌더러가 스프로킷 관절 각도에 맞춰 러그(돌기)를 경로를 따라 움직여 그린다.
// 물리에는 영향이 없고, 다른 MuJoCo 뷰어에서는 이 선언이 무시된다(정적인 벨트 geom이 그대로 보임).
//
//   <custom>
//     <text name="studio:track:left" data="body=chassis joint=left_sprocket_spin x0=-0.365 x1=0.365 zc=0.135
//            r=0.135 y=0.36 width=0.12 pitch=0.034 hide=left_belt,left_lug"/>
//   </custom>
//
// 키: body(벨트가 붙은 몸체), joint(회전 관절 — 각도×r 만큼 벨트가 이동), x0/x1(뒤/앞 끝 원의 중심 x),
//     zc(끝 원 중심 높이), r(벨트 바깥면 반지름), y(벨트 중심 y), width(폭), pitch(러그 간격),
//     thick(벨트 두께, 기본 0.014), lug(러그 높이, 기본 0.01), lugw(러그 길이, 기본 pitch*0.38),
//     color / lugcolor("r,g,b" 0..1), hide(쉼표로 구분한 geom 이름 접두사 — 이 geom들은 숨김)
import * as THREE from 'three';
import type { MjModel, MjData } from './mujoco';

export interface TrackSpec {
  name: string; body: number; qadr: number; x0: number; x1: number; zc: number; r: number; y: number;
  width: number; pitch: number; thick: number; lug: number; lugw: number;
  color: THREE.Color; lugColor: THREE.Color; hide: string[];
}

function readStr(buf: ArrayLike<number>, adr: number, len?: number): string {
  let end = adr;
  const max = len != null ? adr + len : buf.length;
  while (end < max && buf[end] !== 0) end++;
  const bytes = new Uint8Array(end - adr);
  for (let i = adr; i < end; i++) bytes[i - adr] = buf[i] & 0xff;
  return new TextDecoder().decode(bytes);
}

function nameId(m: MjModel, kind: 'body' | 'jnt' | 'geom', name: string, count: number): number {
  const adrs = m[`name_${kind}adr`], names = m.names;
  for (let i = 0; i < count; i++) if (readStr(names, adrs[i]) === name) return i;
  return -1;
}

const rgb = (s: string | undefined, def: number) => {
  if (!s) return new THREE.Color(def);
  const p = s.split(',').map(Number);
  return new THREE.Color().setRGB(p[0] || 0, p[1] || 0, p[2] || 0, THREE.SRGBColorSpace);
};

/** 모델의 custom text 중 studio:track:* 선언을 읽는다. */
export function parseTracks(m: MjModel): TrackSpec[] {
  const out: TrackSpec[] = [];
  const n = m.ntext ?? 0;
  if (!n) return out;
  for (let i = 0; i < n; i++) {
    const name = readStr(m.names, m.name_textadr[i]);
    if (!name.startsWith('studio:track')) continue;
    const data = readStr(m.text_data, m.text_adr[i], m.text_size[i]);
    const kv: Record<string, string> = {};
    for (const tok of data.trim().split(/\s+/)) { const k = tok.indexOf('='); if (k > 0) kv[tok.slice(0, k)] = tok.slice(k + 1); }
    const body = nameId(m, 'body', kv.body ?? '', m.nbody);
    const jid = nameId(m, 'jnt', kv.joint ?? '', m.njnt);
    if (body < 0) { console.warn(`[${name}] body '${kv.body}' 없음`); continue; }
    const num = (k: string, d: number) => (kv[k] != null && isFinite(+kv[k]) ? +kv[k] : d);
    const pitch = num('pitch', 0.034);
    out.push({
      name, body, qadr: jid >= 0 ? m.jnt_qposadr[jid] : -1,
      x0: num('x0', -0.3), x1: num('x1', 0.3), zc: num('zc', 0.1), r: num('r', 0.1), y: num('y', 0),
      width: num('width', 0.1), pitch, thick: num('thick', 0.014), lug: num('lug', 0.01), lugw: num('lugw', pitch * 0.38),
      color: rgb(kv.color, 0x1b1b1d), lugColor: rgb(kv.lugcolor, 0x29292c),
      hide: (kv.hide ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    });
  }
  return out;
}

/** 경로 위 점과 바깥 법선 (경로: 윗면 뒤→앞, 앞 원, 아랫면 앞→뒤, 뒤 원). 양의 관절 회전 = 윗면이 +x로 이동 */
function pathAt(t: TrackSpec, s: number, p: THREE.Vector3, nrm: THREE.Vector3, rr: number) {
  const L = t.x1 - t.x0, A = Math.PI * rr, P = 2 * L + 2 * A;
  s = ((s % P) + P) % P;
  if (s < L) { p.set(t.x0 + s, t.y, t.zc + rr); nrm.set(0, 0, 1); return; }
  s -= L;
  if (s < A) { const a = Math.PI / 2 - s / rr; p.set(t.x1 + rr * Math.cos(a), t.y, t.zc + rr * Math.sin(a)); nrm.set(Math.cos(a), 0, Math.sin(a)); return; }
  s -= A;
  if (s < L) { p.set(t.x1 - s, t.y, t.zc - rr); nrm.set(0, 0, -1); return; }
  s -= L;
  const a = -Math.PI / 2 - s / rr;
  p.set(t.x0 + rr * Math.cos(a), t.y, t.zc + rr * Math.sin(a)); nrm.set(Math.cos(a), 0, Math.sin(a));
}

export class TrackVisual {
  readonly group = new THREE.Group();
  private lugs: THREE.InstancedMesh;
  private nLug: number;
  private pitch: number;
  private _p = new THREE.Vector3();
  private _n = new THREE.Vector3();
  private _t = new THREE.Vector3();
  private _y = new THREE.Vector3(0, 1, 0);
  private _m = new THREE.Matrix4();
  private lastS = NaN;

  constructor(readonly spec: TrackSpec) {
    const t = spec;
    this.group.matrixAutoUpdate = false;
    const P = 2 * (t.x1 - t.x0) + 2 * Math.PI * t.r;
    this.nLug = Math.max(4, Math.round(P / t.pitch));
    this.pitch = P / this.nLug; // 이음매 없이 딱 맞게
    // 벨트 밴드: 바깥면 r, 안쪽면 r-thick 인 닫힌 띠
    const seg = Math.max(64, this.nLug * 2);
    const pos: number[] = [], idx: number[] = [];
    const w = t.width / 2, ri = t.r - t.thick;
    for (let i = 0; i <= seg; i++) {
      const s = (i / seg) * P;
      pathAt(t, s, this._p, this._n, t.r);
      const o = this._p.clone();
      const inn = o.clone().addScaledVector(this._n, -t.thick);
      // 4 정점: 바깥(+w,-w), 안쪽(+w,-w)
      pos.push(o.x, t.y + w, o.z, o.x, t.y - w, o.z, inn.x, t.y + w, inn.z, inn.x, t.y - w, inn.z);
      if (i < seg) {
        const a = i * 4, b = (i + 1) * 4;
        idx.push(a, b, a + 1, a + 1, b, b + 1);                 // 바깥면
        idx.push(a + 2, a + 3, b + 2, a + 3, b + 3, b + 2);     // 안쪽면
        idx.push(a, a + 2, b, a + 2, b + 2, b);                 // +y 옆면
        idx.push(a + 1, b + 1, a + 3, a + 3, b + 1, b + 3);     // -y 옆면
      }
    }
    void ri;
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    bg.setIndex(idx);
    bg.computeVertexNormals();
    const band = new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ color: t.color, roughness: 0.92, metalness: 0, side: THREE.DoubleSide }));
    band.castShadow = true; band.receiveShadow = true;
    this.group.add(band);
    // 러그: 바깥면에 붙은 가로 돌기
    const lg = new THREE.BoxGeometry(t.lugw, t.width * 0.96, t.lug);
    lg.translate(0, 0, t.lug / 2);
    this.lugs = new THREE.InstancedMesh(lg, new THREE.MeshStandardMaterial({ color: t.lugColor, roughness: 0.85 }), this.nLug);
    this.lugs.castShadow = true; this.lugs.receiveShadow = true;
    this.lugs.frustumCulled = false;
    this.group.add(this.lugs);
    this.placeLugs(0);
  }

  private placeLugs(s0: number) {
    const t = this.spec;
    for (let i = 0; i < this.nLug; i++) {
      pathAt(t, s0 + i * this.pitch, this._p, this._n, t.r);
      // 로컬 x = 진행 방향(접선), z = 바깥 법선, y = 폭 방향
      this._t.crossVectors(this._y, this._n).normalize();
      this._m.makeBasis(this._t, this._y, this._n).setPosition(this._p);
      this.lugs.setMatrixAt(i, this._m);
    }
    this.lugs.instanceMatrix.needsUpdate = true;
  }

  update(d: MjData, setPose: (o: THREE.Object3D, b: number) => void) {
    setPose(this.group, this.spec.body);
    const s = this.spec.qadr >= 0 ? d.qpos[this.spec.qadr] * this.spec.r : 0;
    const sm = ((s % this.pitch) + this.pitch) % this.pitch; // 주기성: 한 피치만큼만 이동하면 됨
    if (sm !== this.lastS) { this.lastS = sm; this.placeLugs(sm); }
  }

  dispose() {
    this.group.traverse((o: any) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
  }
}
