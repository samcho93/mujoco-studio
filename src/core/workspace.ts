// The shared "current project": a main XML file + asset files in a virtual folder.
import { idb } from './db';

export interface ProjectData {
  name: string;
  main: string; // path of main xml inside files
  files: Record<string, Uint8Array>;
  source?: string; // where it came from (asset id, url, upload)
}

type Listener = (reason: string) => void;

const enc = new TextEncoder();
const dec = new TextDecoder();

class Workspace {
  name = '새 프로젝트';
  main = 'model.xml';
  files = new Map<string, Uint8Array>();
  source = '';
  version = 0;
  private listeners = new Set<Listener>();
  private saveTimer: any = null;

  on(fn: Listener) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(reason: string) {
    this.version++;
    for (const l of this.listeners) l(reason);
    this.scheduleSave();
  }

  get hasModel() { return this.files.has(this.main); }
  get xml(): string { const b = this.files.get(this.main); return b ? dec.decode(b) : ''; }

  setXML(xml: string, reason = 'edit') {
    this.files.set(this.main, enc.encode(xml));
    this.emit(reason);
  }
  readText(path: string) { const b = this.files.get(path); return b ? dec.decode(b) : ''; }
  writeFile(path: string, data: Uint8Array | string, silent = false) {
    this.files.set(path, typeof data === 'string' ? enc.encode(data) : data);
    if (!silent) this.emit('files');
  }
  removeFile(path: string) { this.files.delete(path); this.emit('files'); }
  renameFile(from: string, to: string) {
    const d = this.files.get(from);
    if (!d) return;
    this.files.delete(from);
    this.files.set(to, d);
    if (this.main === from) this.main = to;
    this.emit('files');
  }
  setMain(path: string) { this.main = path; this.emit('load'); }

  load(p: { name: string; main: string; files: Map<string, Uint8Array> | Record<string, Uint8Array>; source?: string }) {
    this.name = p.name;
    this.main = p.main;
    this.files = p.files instanceof Map ? new Map(p.files) : new Map(Object.entries(p.files));
    this.source = p.source ?? '';
    this.emit('load');
  }
  loadXML(name: string, xml: string, source = '') {
    this.load({ name, main: 'model.xml', files: new Map([['model.xml', enc.encode(xml)]]), source });
  }
  toData(): ProjectData {
    return { name: this.name, main: this.main, files: Object.fromEntries(this.files), source: this.source };
  }

  private scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => idb.put('kv', 'workspace', this.toData()).catch(() => {}), 600);
  }
  async restore(): Promise<boolean> {
    try {
      const d = await idb.get<ProjectData>('kv', 'workspace');
      if (d && d.files && d.main) {
        this.name = d.name; this.main = d.main; this.source = d.source ?? '';
        this.files = new Map(Object.entries(d.files));
        this.version++;
        return true;
      }
    } catch { /* ignore */ }
    return false;
  }
}

export const workspace = new Workspace();

/** Main candidate xml/urdf files in a file map, best first. */
export function findMainCandidates(files: Map<string, Uint8Array>): string[] {
  const xmls = [...files.keys()].filter((p) => /\.(xml|mjcf|urdf)$/i.test(p));
  const score = (p: string) => {
    const t = dec.decode(files.get(p)!.subarray(0, 4000));
    let s = 0;
    if (/<mujoco/i.test(t)) s += 10;
    if (/<robot/i.test(t)) s += 8;
    if (/scene/i.test(p)) s += 5;
    if (/<worldbody/.test(t)) s += 3;
    s -= p.split('/').length; // prefer shallow
    // files included by others are less likely main
    for (const [q, d] of files) if (q !== p && /\.xml$/i.test(q) && dec.decode(d).includes(p.split('/').pop()!)) s -= 6;
    return s;
  };
  return xmls.sort((a, b) => score(b) - score(a));
}
