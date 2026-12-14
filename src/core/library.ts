// User's own asset collection (IndexedDB) + online fetchers.
import { idb } from './db';
import { workspace, findMainCandidates } from './workspace';

export interface LibraryItem {
  id: string;
  name: string;
  tags: string[];
  note: string;
  main: string;
  files: Record<string, Uint8Array>;
  thumb?: string; // data URL
  source?: string;
  created: number;
  updated: number;
}

export const userLibrary = {
  async list(): Promise<LibraryItem[]> {
    const all = await idb.all<LibraryItem>('library');
    return all.sort((a, b) => b.updated - a.updated);
  },
  get: (id: string) => idb.get<LibraryItem>('library', id),
  async put(item: LibraryItem) { item.updated = Date.now(); await idb.put('library', item.id, item); },
  del: (id: string) => idb.del('library', id),
  async saveWorkspace(name: string, tags: string[], note: string, thumb?: string): Promise<LibraryItem> {
    const item: LibraryItem = {
      id: 'u-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name, tags, note, main: workspace.main, files: Object.fromEntries(workspace.files),
      thumb, source: workspace.source, created: Date.now(), updated: Date.now(),
    };
    await idb.put('library', item.id, item);
    return item;
  },
  async addFiles(name: string, files: Map<string, Uint8Array>, tags: string[] = []): Promise<LibraryItem | null> {
    const main = findMainCandidates(files)[0];
    if (!main) return null;
    const item: LibraryItem = {
      id: 'u-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name, tags, note: '', main, files: Object.fromEntries(files), created: Date.now(), updated: Date.now(),
    };
    await idb.put('library', item.id, item);
    return item;
  },
};

// ---------------- online fetch (GitHub raw) ----------------
export interface OnlineModel { id: string; name: string; maker: string; kind: string; repo: 'menagerie' | 'mujoco'; path: string; desc: string }

export const MENAGERIE_BASE = 'https://raw.githubusercontent.com/google-deepmind/mujoco_menagerie/main/';
export const MUJOCO_BASE = 'https://raw.githubusercontent.com/google-deepmind/mujoco/main/';

export const ONLINE_MODELS: OnlineModel[] = [
  { id: 'panda', name: 'Franka Emika Panda', maker: 'Franka Emika', kind: '7축 로봇팔', repo: 'menagerie', path: 'franka_emika_panda/scene.xml', desc: '연구용으로 가장 널리 쓰이는 7자유도 협동 로봇팔 + 그리퍼' },
  { id: 'fr3', name: 'Franka FR3', maker: 'Franka Robotics', kind: '7축 로봇팔', repo: 'menagerie', path: 'franka_fr3/scene.xml', desc: 'Franka Research 3 로봇팔' },
  { id: 'ur5e', name: 'UR5e', maker: 'Universal Robots', kind: '6축 로봇팔', repo: 'menagerie', path: 'universal_robots_ur5e/scene.xml', desc: '산업용 협동로봇 UR5e' },
  { id: 'iiwa14', name: 'KUKA LBR iiwa 14', maker: 'KUKA', kind: '7축 로봇팔', repo: 'menagerie', path: 'kuka_iiwa_14/scene.xml', desc: '토크 센서 내장 7축 경량 로봇' },
  { id: 'gen3', name: 'Kinova Gen3', maker: 'Kinova', kind: '7축 로봇팔', repo: 'menagerie', path: 'kinova_gen3/scene.xml', desc: '초경량 7자유도 로봇팔' },
  { id: 'xarm7', name: 'xArm7', maker: 'UFACTORY', kind: '7축 로봇팔', repo: 'menagerie', path: 'ufactory_xarm7/scene.xml', desc: 'UFACTORY xArm 7' },
  { id: 'sawyer', name: 'Sawyer', maker: 'Rethink Robotics', kind: '7축 로봇팔', repo: 'menagerie', path: 'rethink_robotics_sawyer/scene.xml', desc: 'Rethink Sawyer 단일팔 로봇' },
  { id: 'vx300s', name: 'ViperX 300s', maker: 'Trossen Robotics', kind: '6축 로봇팔', repo: 'menagerie', path: 'trossen_vx300s/scene.xml', desc: '저가형 연구용 로봇팔' },
  { id: 'aloha', name: 'ALOHA 2', maker: 'Trossen / Google', kind: '양팔 로봇', repo: 'menagerie', path: 'aloha/scene.xml', desc: '양팔 원격조작 플랫폼' },
  { id: '2f85', name: 'Robotiq 2F-85', maker: 'Robotiq', kind: '그리퍼', repo: 'menagerie', path: 'robotiq_2f85/scene.xml', desc: '2지 적응형 그리퍼 (텐던·equality 예제로도 좋음)' },
  { id: 'shadow', name: 'Shadow Hand (오른손)', maker: 'Shadow Robot', kind: '로봇 손', repo: 'menagerie', path: 'shadow_hand/scene_right.xml', desc: '24자유도 인간형 로봇 손' },
  { id: 'leap', name: 'LEAP Hand', maker: 'CMU', kind: '로봇 손', repo: 'menagerie', path: 'leap_hand/scene_right.xml', desc: '저가형 16자유도 손' },
  { id: 'allegro', name: 'Allegro Hand', maker: 'Wonik Robotics', kind: '로봇 손', repo: 'menagerie', path: 'wonik_allegro/scene_right.xml', desc: '원익로보틱스 4지 로봇 손' },
  { id: 'go2', name: 'Unitree Go2', maker: 'Unitree', kind: '4족 보행', repo: 'menagerie', path: 'unitree_go2/scene.xml', desc: '소형 4족 보행 로봇' },
  { id: 'go1', name: 'Unitree Go1', maker: 'Unitree', kind: '4족 보행', repo: 'menagerie', path: 'unitree_go1/scene.xml', desc: 'Unitree Go1' },
  { id: 'a1', name: 'Unitree A1', maker: 'Unitree', kind: '4족 보행', repo: 'menagerie', path: 'unitree_a1/scene.xml', desc: 'Unitree A1' },
  { id: 'spot', name: 'Spot', maker: 'Boston Dynamics', kind: '4족 보행', repo: 'menagerie', path: 'boston_dynamics_spot/scene.xml', desc: 'Boston Dynamics Spot' },
  { id: 'anymal', name: 'ANYmal C', maker: 'ANYbotics', kind: '4족 보행', repo: 'menagerie', path: 'anybotics_anymal_c/scene.xml', desc: '산업 점검용 4족 로봇' },
  { id: 'g1', name: 'Unitree G1', maker: 'Unitree', kind: '휴머노이드', repo: 'menagerie', path: 'unitree_g1/scene.xml', desc: '소형 휴머노이드' },
  { id: 'h1', name: 'Unitree H1', maker: 'Unitree', kind: '휴머노이드', repo: 'menagerie', path: 'unitree_h1/scene.xml', desc: '풀사이즈 휴머노이드' },
  { id: 't1', name: 'Booster T1', maker: 'Booster Robotics', kind: '휴머노이드', repo: 'menagerie', path: 'booster_t1/scene.xml', desc: '휴머노이드 T1' },
  { id: 'bhl', name: 'Berkeley Humanoid', maker: 'UC Berkeley', kind: '휴머노이드', repo: 'menagerie', path: 'berkeley_humanoid/scene.xml', desc: '연구용 경량 휴머노이드' },
  { id: 'cassie', name: 'Cassie', maker: 'Agility Robotics', kind: '2족 보행', repo: 'menagerie', path: 'agility_cassie/scene.xml', desc: '폐쇄 루프 다리를 가진 2족 보행 로봇' },
  { id: 'stretch', name: 'Google Robot', maker: 'Google', kind: '모바일 매니퓰레이터', repo: 'menagerie', path: 'google_robot/scene.xml', desc: 'Everyday Robots 모바일 매니퓰레이터' },
  { id: 'x2', name: 'Skydio X2', maker: 'Skydio', kind: '드론', repo: 'menagerie', path: 'skydio_x2/scene.xml', desc: '쿼드로터 드론' },
  { id: 'humanoid', name: 'Humanoid (공식 예제)', maker: 'DeepMind', kind: '휴머노이드', repo: 'mujoco', path: 'model/humanoid/humanoid.xml', desc: 'MuJoCo 기본 휴머노이드 (강화학습 벤치마크)' },
  { id: 'car', name: 'Car (공식 예제)', maker: 'DeepMind', kind: '차량', repo: 'mujoco', path: 'model/car/car.xml', desc: '텐던으로 조향하는 간단한 자동차' },
  { id: 'cards', name: 'Cards (공식 예제)', maker: 'DeepMind', kind: '물리', repo: 'mujoco', path: 'model/cards/cards.xml', desc: '카드 더미 — 얇은 물체 접촉' },
  { id: 'flag', name: 'Flag (공식 예제)', maker: 'DeepMind', kind: '연성체', repo: 'mujoco', path: 'model/flex/flag.xml', desc: 'flex 기반 깃발 시뮬레이션' },
  { id: 'arm26', name: 'Arm26 근육 (공식 예제)', maker: 'DeepMind', kind: '근골격', repo: 'mujoco', path: 'model/tendon_arm/arm26.xml', desc: '근육 액추에이터로 움직이는 팔' },
  { id: 'balloons', name: 'Balloons (공식 예제)', maker: 'DeepMind', kind: '유체', repo: 'mujoco', path: 'model/balloons/balloons.xml', desc: '부력과 유체 저항' },
];

function dirOf(p: string) { const i = p.lastIndexOf('/'); return i >= 0 ? p.slice(0, i + 1) : ''; }
function normPath(p: string) {
  const parts: string[] = [];
  for (const s of p.split('/')) { if (s === '..') parts.pop(); else if (s && s !== '.') parts.push(s); }
  return parts.join('/');
}

/** Fetch an MJCF from a base URL, following <include> and asset files (meshdir/texturedir/assetdir). */
export async function fetchModelTree(baseUrl: string, mainRel: string, onProgress?: (msg: string, done: number, total: number) => void): Promise<{ main: string; files: Map<string, Uint8Array> }> {
  const files = new Map<string, Uint8Array>();
  const rootDir = dirOf(mainRel);
  const queueXml: string[] = [mainRel];
  const assetPaths = new Set<string>();
  const seen = new Set<string>();
  const dec = new TextDecoder();
  let meshdir = '', texdir = '';
  const get = async (rel: string) => {
    const r = await fetch(baseUrl + rel);
    if (!r.ok) throw new Error(`${r.status} ${rel}`);
    return new Uint8Array(await r.arrayBuffer());
  };
  while (queueXml.length) {
    const rel = queueXml.shift()!;
    if (seen.has(rel)) continue;
    seen.add(rel);
    onProgress?.(`XML: ${rel}`, seen.size, seen.size + queueXml.length);
    const data = await get(rel);
    files.set(rel.slice(rootDir.length), data);
    const doc = new DOMParser().parseFromString(dec.decode(data), 'application/xml');
    const comp = doc.querySelector('compiler');
    if (comp) {
      const ad = comp.getAttribute('assetdir');
      if (ad) { meshdir = meshdir || ad; texdir = texdir || ad; }
      if (comp.getAttribute('meshdir')) meshdir = comp.getAttribute('meshdir')!;
      if (comp.getAttribute('texturedir')) texdir = comp.getAttribute('texturedir')!;
    }
    for (const inc of Array.from(doc.querySelectorAll('include'))) {
      const f = inc.getAttribute('file');
      if (f) queueXml.push(normPath(dirOf(rel) + f));
    }
    for (const el of Array.from(doc.querySelectorAll('mesh[file], skin[file], hfield[file]'))) {
      assetPaths.add(normPath(rootDir + (meshdir ? meshdir.replace(/\/?$/, '/') : '') + el.getAttribute('file')));
    }
    for (const el of Array.from(doc.querySelectorAll('texture'))) {
      for (const a of ['file', 'fileright', 'fileleft', 'fileup', 'filedown', 'filefront', 'fileback']) {
        const f = el.getAttribute(a);
        if (f) assetPaths.add(normPath(rootDir + (texdir ? texdir.replace(/\/?$/, '/') : '') + f));
      }
    }
  }
  const list = [...assetPaths];
  let done = 0;
  const worker = async () => {
    while (list.length) {
      const p = list.shift()!;
      try { files.set(p.slice(rootDir.length), await get(p)); } catch (e) { console.warn('asset fetch failed', p, e); }
      done++;
      onProgress?.(`에셋: ${p.split('/').pop()}`, done, assetPaths.size);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  return { main: mainRel.slice(rootDir.length), files };
}
