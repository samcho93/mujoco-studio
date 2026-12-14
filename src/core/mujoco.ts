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

/** Build a MjVFS from a workspace file map. Adds both full path and basename variants. */
export function buildVFS(files: Map<string, Uint8Array>, mainDir = '') {
  const m = mj();
  const vfs = new m.MjVFS();
  const added = new Set<string>();
  const add = (name: string, data: Uint8Array) => {
    if (!name || added.has(name) || name === 'model.xml') return;
    added.add(name);
    try { vfs.addBuffer(name, data); } catch { /* duplicate */ }
  };
  for (const [path, data] of files) {
    if (!MESH_EXT.test(path)) continue;
    if (mainDir && path.startsWith(mainDir)) add(path.slice(mainDir.length), data);
    add(path, data);
  }
  // basename fallbacks
  for (const [path, data] of files) {
    if (!MESH_EXT.test(path)) continue;
    const base = path.split('/').pop()!;
    add(base, data);
  }
  return vfs;
}

/** Compile an MJCF/URDF string with the given asset files. */
export function compileXML(xml: string, files: Map<string, Uint8Array> = new Map(), mainPath = 'model.xml'): CompileResult {
  const m = mj();
  const t0 = performance.now();
  let vfs: any = null;
  try {
    // from_xml_string() registers the XML text itself in the VFS (as model.xml),
    // so the main file must not be added again.
    const all = new Map(files);
    all.delete(mainPath);
    all.delete('model.xml');
    const slash = mainPath.lastIndexOf('/');
    vfs = buildVFS(all, slash >= 0 ? mainPath.slice(0, slash + 1) : '');
    const model = m.MjModel.from_xml_string(xml, vfs);
    return { model, error: null, warnings: [], ms: performance.now() - t0 };
  } catch (e: any) {
    let msg = e?.message ?? String(e);
    msg = msg.replace(/^MuJoCo Error:\s*/, '').trim();
    return { model: null, error: msg, warnings: [], ms: performance.now() - t0 };
  } finally {
    try { vfs?.delete(); } catch { /* ignore */ }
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
  private buf: Int8Array;
  private dec = new TextDecoder();
  constructor(private model: MjModel) {
    this.buf = model.names;
  }
  at(adr: number): string {
    if (adr < 0 || adr >= this.buf.length) return '';
    let end = adr;
    while (end < this.buf.length && this.buf[end] !== 0) end++;
    return this.dec.decode(new Uint8Array(this.buf.buffer, this.buf.byteOffset + adr, end - adr));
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
