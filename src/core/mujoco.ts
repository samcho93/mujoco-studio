// MuJoCo WASM loader & helpers
import loadMujoco from '@mujoco/mujoco';
import wasmUrl from '@mujoco/mujoco/mujoco.wasm?url';

export type Mj = any;
export type MjModel = any;
export type MjData = any;

let mjPromise: Promise<Mj> | null = null;
let mjInstance: Mj | null = null;

export function getMujoco(): Promise<Mj> {
  if (!mjPromise) {
    mjPromise = (loadMujoco as any)({
      locateFile: (p: string) => (p.endsWith('.wasm') ? wasmUrl : p),
    }).then((m: Mj) => {
      mjInstance = m;
      return m;
    });
  }
  return mjPromise!;
}
export function mj(): Mj {
  if (!mjInstance) throw new Error('MuJoCo가 아직 로드되지 않았습니다');
  return mjInstance;
}

export const GEOM = { PLANE: 0, HFIELD: 1, SPHERE: 2, CAPSULE: 3, ELLIPSOID: 4, CYLINDER: 5, BOX: 6, MESH: 7, SDF: 8 };
export const GEOM_NAMES = ['plane', 'hfield', 'sphere', 'capsule', 'ellipsoid', 'cylinder', 'box', 'mesh', 'sdf'];
export const JNT_NAMES = ['free', 'ball', 'slide', 'hinge'];
export const OBJ = { BODY: 1, JOINT: 3, GEOM: 5, SITE: 6, CAMERA: 7, MESH: 11, ACTUATOR: 19, SENSOR: 20, TENDON: 18, KEY: 23 };

const MESH_EXT = /\.(stl|obj|msh|png|skn|bin|hfield|ply|xml|urdf|mjcf)$/i;

export interface CompileResult {
  model: MjModel | null;
  error: string | null;
  warnings: string[];
  ms: number;
}

// ---------- 컴파일용 파일 시스템 ----------
// MjVFS.addBuffer()는 바이트를 JS→C++로 한 개씩 변환해 매우 느립니다(4.6 MB에 ~4초).
// 대신 Emscripten 메모리 파일 시스템(MEMFS)에 파일을 쓰고(단순 메모리 복사) 경로로 컴파일합니다.
// 같은 데이터는 다시 쓰지 않으므로 에디터의 반복 컴파일도 빠릅니다.
const FS_ROOT = '/ws';
const written = new Map<string, Uint8Array>(); // FS 경로 → 마지막으로 쓴 데이터
const linked = new Map<string, string>(); // basename 대체 링크 경로 → 대상 경로

function fsMkdirP(FS: any, dir: string) {
  let cur = '';
  for (const part of dir.split('/').filter(Boolean)) {
    cur += '/' + part;
    try { FS.mkdir(cur); } catch { /* exists */ }
  }
}
function fsUnlink(FS: any, p: string) { try { FS.unlink(p); } catch { /* ignore */ } }

/** 워크스페이스 파일을 MEMFS(/ws/...)에 반영. 바뀐 파일만 다시 쓰고, 사라진 파일은 지웁니다. */
function syncFS(files: Map<string, Uint8Array>, mainDir: string) {
  const FS = mj().FS;
  const want = new Map<string, Uint8Array>();
  for (const [path, data] of files) {
    if (!MESH_EXT.test(path)) continue;
    want.set(`${FS_ROOT}/${normalize(path)}`, data);
  }
  // 이전 링크 정리
  for (const l of linked.keys()) fsUnlink(FS, l);
  linked.clear();
  for (const [p] of written) if (!want.has(p)) { fsUnlink(FS, p); written.delete(p); }
  for (const [p, data] of want) {
    if (written.get(p) === data) continue;
    fsMkdirP(FS, p.slice(0, p.lastIndexOf('/')));
    fsUnlink(FS, p);
    FS.writeFile(p, data);
    written.set(p, data);
  }
  // basename 대체 경로(URDF의 package:// 등 경로가 맞지 않을 때): 메인 폴더에 심볼릭 링크
  const baseDir = `${FS_ROOT}/${normalize(mainDir)}`.replace(/\/$/, '');
  for (const p of want.keys()) {
    const l = `${baseDir}/${p.split('/').pop()}`;
    if (want.has(l) || linked.has(l)) continue;
    try { FS.symlink(p, l); linked.set(l, p); } catch { /* ignore */ }
  }
}
function normalize(p: string) {
  const out: string[] = [];
  for (const s of p.replace(/\\/g, '/').split('/')) { if (s === '..') out.pop(); else if (s && s !== '.') out.push(s); }
  return out.join('/');
}

/** Compile an MJCF/URDF string with the given asset files. */
export function compileXML(xml: string, files: Map<string, Uint8Array> = new Map(), mainPath = 'model.xml'): CompileResult {
  const m = mj();
  const t0 = performance.now();
  const main = normalize(mainPath) || 'model.xml';
  const slash = main.lastIndexOf('/');
  const mainDir = slash >= 0 ? main.slice(0, slash + 1) : '';
  const ext = /\.urdf$/i.test(main) ? '.urdf' : '.xml';
  // 메인 파일은 매번 고유 이름으로 써서 다른 파일과 겹치지 않게 합니다
  const mainFs = `${FS_ROOT}/${mainDir}__studio_main${ext}`;
  try {
    const all = new Map(files);
    all.delete(mainPath);
    syncFS(all, mainDir);
    fsMkdirP(m.FS, mainFs.slice(0, mainFs.lastIndexOf('/')));
    m.FS.writeFile(mainFs, xml);
    const model = m.MjModel.from_xml_path(mainFs);
    return { model, error: null, warnings: [], ms: performance.now() - t0 };
  } catch (e: any) {
    let msg = e?.message ?? String(e);
    msg = msg.replace(/^MuJoCo Error:\s*/, '').replace(/^Loading error:\s*(Error:\s*)?/, '').replace(/__studio_main\.(xml|urdf)/g, main.split('/').pop()!).trim();
    return { model: null, error: msg, warnings: [], ms: performance.now() - t0 };
  } finally {
    fsUnlink(m.FS, mainFs);
  }
}

/** Save the last successfully compiled model as canonical MJCF text. */
export function saveLastXML(model: MjModel): string | null {
  const m = mj();
  const p = '/__studio_out.xml';
  try {
    const ok = m.mj_saveLastXML(p, model);
    if (!ok) return null;
    const txt = m.FS.readFile(p, { encoding: 'utf8' });
    try { m.FS.unlink(p); } catch { /* ignore */ }
    return txt;
  } catch {
    return null;
  }
}

/** Name lookup helper that reads the model's names buffer directly. */
export class Names {
  private dec = new TextDecoder();
  constructor(private model: MjModel) {}
  /** 매번 새로 읽음: WASM 메모리가 늘어나면(MjData 를 새로 만들 때 등) 예전 배열 뷰는 비어 버린다 */
  private get buf(): Int8Array { return this.model.names; }
  at(adr: number): string {
    const b = this.buf;
    if (adr < 0 || adr >= b.length) return '';
    let end = adr;
    while (end < b.length && b[end] !== 0) end++;
    return this.dec.decode(new Uint8Array(b.buffer, b.byteOffset + adr, end - adr));
  }
  get(kind: 'body' | 'jnt' | 'geom' | 'site' | 'actuator' | 'sensor' | 'mesh' | 'cam' | 'key' | 'tendon' | 'mat', id: number): string {
    const adrs = this.model[`name_${kind}adr`];
    if (!adrs || id < 0 || id >= adrs.length) return '';
    return this.at(adrs[id]);
  }
  body(i: number) { return this.get('body', i) || (i === 0 ? 'world' : `body ${i}`); }
  joint(i: number) { return this.get('jnt', i) || `joint ${i}`; }
  geom(i: number) { return this.get('geom', i) || `geom ${i}`; }
  actuator(i: number) { return this.get('actuator', i) || `actuator ${i}`; }
  sensor(i: number) { return this.get('sensor', i) || `sensor ${i}`; }
  site(i: number) { return this.get('site', i) || `site ${i}`; }
  key(i: number) { return this.get('key', i) || `key ${i}`; }
}

export function modelStats(model: MjModel) {
  const masses: Float64Array = model.body_mass;
  let total = 0;
  for (let i = 1; i < masses.length; i++) total += masses[i];
  return {
    nq: model.nq, nv: model.nv, nu: model.nu, na: model.na, nbody: model.nbody, njnt: model.njnt,
    ngeom: model.ngeom, nsite: model.nsite, nmesh: model.nmesh, nsensor: model.nsensor, ntendon: model.ntendon,
    neq: model.neq, nkey: model.nkey, ncam: model.ncam, nlight: model.nlight, nmat: model.nmat, ntex: model.ntex,
    timestep: model.opt.timestep, totalMass: total, extent: model.stat.extent,
  };
}

export const INTEGRATORS = ['Euler', 'RK4', 'implicit', 'implicitfast'];
