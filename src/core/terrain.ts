// 플레이그라운드 바닥 재질/지형: 모델 MJCF 의 바닥 평면(worldbody 의 plane geom)을 찾아
// 재질(마찰·무르기·구름 저항·색)을 바꾸고, 울퉁불퉁한 언덕과 비포장 잔요철을 heightfield 로, 돌을 작은 상자로 깐다.
// 원본 워크스페이스 XML 은 건드리지 않고 컴파일 직전에 변환한 텍스트만 쓴다.

export type TerrainId = 'original' | 'asphalt' | 'grass' | 'dirt' | 'gravel' | 'sand' | 'mud' | 'ice' | 'wet' | 'rubber';

export interface TerrainPreset {
  id: TerrainId;
  name: string;
  icon: string;
  desc: string;
  /** 미끄럼 마찰 · 비틀림 마찰 · 구름 저항(m) */
  friction: [number, number, number];
  /** 0 단단함 … 100 아주 무름 */
  soft: number;
  bump: number;
  rough: number;
  /** 텍스처: 바탕색, 반점색, 반점 비율, 체커 여부, 반사율 */
  tex: { rgb1: [number, number, number]; rgb2: [number, number, number]; mark: [number, number, number]; random: number; checker?: boolean; reflect?: number; repeat?: number };
  /** 발 영향: 지지력(이 압력이면 가장 깊은 흔적, kPa), 흔적이 생기기 시작하는 압력, 눌린 색, 아주 깊이 눌린 색, 회복 반감기(s, 0 = 영구).
   *  없으면 흔적이 남지 않는 단단한 바닥(수치만 표시) */
  print?: { bear: number; min: number; color: [number, number, number]; soil: [number, number, number]; fade: number; what: string };
  /** 흔적이 안 남는 바닥의 지지력 (지지력 대비 하중 표시용) */
  bear?: number;
}

export const TERRAINS: TerrainPreset[] = [
  { id: 'original', name: '원래 바닥', icon: '🏁', desc: '모델에 적힌 바닥 그대로', friction: [1, 0.005, 0.0001], soft: 15, bump: 0, rough: 0,
    tex: { rgb1: [0.5, 0.5, 0.5], rgb2: [0.5, 0.5, 0.5], mark: [0.5, 0.5, 0.5], random: 0  }, bear: 300 },
  { id: 'asphalt', name: '포장길', icon: '🛣️', desc: '단단하고 평평, 마찰 큼', friction: [1.0, 0.005, 0.0002], soft: 5, bump: 0, rough: 0,
    tex: { rgb1: [0.2, 0.2, 0.22], rgb2: [0.2, 0.2, 0.22], mark: [0.42, 0.42, 0.42], random: 0.12  }, bear: 3000 },
  { id: 'grass', name: '잔디밭', icon: '🌱', desc: '조금 무르고 완만한 기복', friction: [0.75, 0.01, 0.0015], soft: 40, bump: 15, rough: 10,
    tex: { rgb1: [0.22, 0.45, 0.16], rgb2: [0.22, 0.45, 0.16], mark: [0.36, 0.62, 0.24], random: 0.35  },
    print: { bear: 35, min: 4, color: [0.52, 0.6, 0.3], soil: [0.34, 0.28, 0.17], fade: 40, what: '풀이 눕고, 세게 밟으면 흙이 드러남 (40초 뒤 반쯤 회복)' } },
  { id: 'dirt', name: '오프로드 흙길', icon: '🚜', desc: '언덕과 패인 곳, 잔돌', friction: [0.8, 0.02, 0.0015], soft: 30, bump: 45, rough: 45,
    tex: { rgb1: [0.42, 0.31, 0.2], rgb2: [0.42, 0.31, 0.2], mark: [0.55, 0.43, 0.3], random: 0.3  },
    print: { bear: 60, min: 5, color: [0.3, 0.22, 0.14], soil: [0.21, 0.15, 0.1], fade: 0, what: '눌린 흙 자국·바퀴 자국이 그대로 남음' } },
  { id: 'gravel', name: '자갈길', icon: '🪨', desc: '잔요철과 돌이 많음', friction: [0.65, 0.02, 0.002], soft: 20, bump: 10, rough: 80,
    tex: { rgb1: [0.47, 0.45, 0.42], rgb2: [0.47, 0.45, 0.42], mark: [0.62, 0.6, 0.56], random: 0.4  },
    print: { bear: 150, min: 15, color: [0.36, 0.34, 0.31], soil: [0.26, 0.25, 0.23], fade: 0, what: '무거운 발만 자갈을 밀어내 흐린 자국' } },
  { id: 'sand', name: '모래밭', icon: '🏖️', desc: '무르고 바퀴가 잘 안 구름', friction: [0.55, 0.03, 0.004], soft: 60, bump: 20, rough: 15,
    tex: { rgb1: [0.83, 0.73, 0.52], rgb2: [0.83, 0.73, 0.52], mark: [0.92, 0.84, 0.66], random: 0.25  },
    print: { bear: 25, min: 2, color: [0.68, 0.58, 0.4], soil: [0.55, 0.46, 0.31], fade: 0, what: '가벼운 발도 또렷한 발자국' } },
  { id: 'mud', name: '진흙', icon: '🟫', desc: '푹 꺼지고 미끄러움', friction: [0.35, 0.03, 0.006], soft: 85, bump: 15, rough: 20,
    tex: { rgb1: [0.28, 0.2, 0.13], rgb2: [0.28, 0.2, 0.13], mark: [0.36, 0.27, 0.18], random: 0.25, reflect: 0.08  },
    print: { bear: 12, min: 0.8, color: [0.19, 0.13, 0.08], soil: [0.13, 0.09, 0.05], fade: 0, what: '깊게 파이고 끌린 자국까지 남음' } },
  { id: 'ice', name: '빙판', icon: '🧊', desc: '거의 마찰 없음', friction: [0.03, 0.001, 0], soft: 3, bump: 0, rough: 0,
    tex: { rgb1: [0.74, 0.87, 0.95], rgb2: [0.74, 0.87, 0.95], mark: [0.95, 0.98, 1], random: 0.06, reflect: 0.3  }, bear: 5000 },
  { id: 'wet', name: '젖은 타일', icon: '💧', desc: '미끄러운 실내 바닥', friction: [0.15, 0.003, 0], soft: 3, bump: 0, rough: 0,
    tex: { rgb1: [0.62, 0.64, 0.66], rgb2: [0.52, 0.54, 0.57], mark: [0.62, 0.64, 0.66], random: 0, checker: true, reflect: 0.25, repeat: 2  }, bear: 5000 },
  { id: 'rubber', name: '고무 매트', icon: '🟦', desc: '아주 잘 붙음', friction: [1.6, 0.02, 0.0005], soft: 25, bump: 0, rough: 0,
    tex: { rgb1: [0.2, 0.3, 0.45], rgb2: [0.2, 0.3, 0.45], mark: [0.27, 0.37, 0.52], random: 0.15  }, bear: 800 },
];
export const terrainPreset = (id: string) => TERRAINS.find((t) => t.id === id) ?? TERRAINS[0];

export interface TerrainCfg {
  preset: TerrainId;
  /** 울퉁불퉁 정도 0~100 → 언덕 높이 0~25 cm */
  bump: number;
  /** 비포장 정도 0~100 → 잔요철 0~3.5 cm, 돌 0~240개 */
  rough: number;
  friction: number;
  /** 바닥 무르기 0~100 */
  soft: number;
  /** 지형 반경(m) */
  size: number;
  seed: number;
  /** 출발 지점(원점) 주변을 평평하게 */
  pad: boolean;
  /** 발 흔적 그리기 */
  prints: boolean;
}

export function defaultTerrain(id: TerrainId = 'original'): TerrainCfg {
  const p = terrainPreset(id);
  return { preset: p.id, bump: p.bump, rough: p.rough, friction: p.friction[0], soft: p.soft, size: 6, seed: 1, pad: true, prints: true };
}

export const bumpHeight = (bump: number) => (Math.max(0, Math.min(100, bump)) / 100) * 0.25;
export const roughHeight = (rough: number) => (Math.max(0, Math.min(100, rough)) / 100) * 0.035;
export const stoneCount = (rough: number, size: number) => Math.min(300, Math.round(Math.pow(Math.max(0, rough) / 100, 1.3) * 240 * Math.min(2, (size / 6) ** 2)));

/** 이 설정의 지지력(kPa): 재질 기본값에서 무르기를 더 올리면 약해지고, 내리면 단단해진다 */
export function bearing(cfg: TerrainCfg) {
  const p = terrainPreset(cfg.preset);
  const base = p.print?.bear ?? p.bear ?? 300;
  return base * Math.exp((p.soft - cfg.soft) / 30);
}

/** 무르기 → solref(시간 상수, 감쇠비) · solimp */
export function softness(soft: number) {
  const s = Math.max(0, Math.min(100, soft)) / 100;
  return {
    solref: [0.004 + 0.09 * s, 1 + 0.6 * s],
    solimp: [0.95 - 0.55 * s, 0.99 - 0.09 * s, 0.001 + 0.02 * s],
  };
}

// ---------- 노이즈 ----------
function hash(ix: number, iy: number, seed: number) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}
function vnoise(x: number, y: number, seed: number) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy, seed), b = hash(ix + 1, iy, seed), c = hash(ix, iy + 1, seed), d = hash(ix + 1, iy + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function fbm(x: number, y: number, seed: number, oct: number) {
  let sum = 0, amp = 1, norm = 0, f = 1;
  for (let o = 0; o < oct; o++) { sum += amp * vnoise(x * f, y * f, seed + o * 101); norm += amp; amp *= 0.5; f *= 2.03; }
  return sum / norm;   // 대략 -1..1
}
function rng(seed: number) {
  let s = (seed * 9301 + 49297) >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1000000) / 1000000; };
}
const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 지형 높이 함수 (원점 기준, m). 언덕은 위로만 솟고 가장자리·출발 지점은 0 → 그 바깥은 원래 평면이 이어진다 */
export function heightFn(cfg: TerrainCfg) {
  const A = bumpHeight(cfg.bump), R = roughHeight(cfg.rough), L = cfg.size, seed = cfg.seed;
  return (x: number, y: number) => {
    let m = smooth(0, 1.2, L - Math.max(Math.abs(x), Math.abs(y)));
    if (cfg.pad) m *= smooth(0.6, 1.5, Math.hypot(x, y));
    if (m <= 0) return 0;
    const hill = A ? A * Math.max(0, fbm(x / 2.2, y / 2.2, seed, 4) * 0.75 + 0.5) : 0;
    const fine = R ? R * (fbm(x / 0.16, y / 0.16, seed + 7, 2) * 0.5 + 0.5) : 0;
    return Math.max(0, (hill + fine) * m);
  };
}

export interface TerrainResult {
  xml: string;
  /** 바꾼 바닥 geom 이름 ('' = 이름 없음), null = 바닥을 못 찾음 */
  floor: string | null;
  note: string;
  grid: number;
  stones: number;
  hmax: number;
  /** 지형이 깔린 반경(m), 0 = 평평 */
  size: number;
  /** 모델에 원래 있던 높이맵 geom 수 (재질만 바꿈) */
  ownHfield?: number;
}

const f4 = (v: number) => (Math.round(v * 1e4) / 1e4).toString();
const f3 = (v: number) => (Math.round(v * 1e3) / 1e3).toString();
const rgb = (c: number[]) => c.map(f3).join(' ');

/** 바닥이 될 평면을 고른다: worldbody 바로 아래 plane 중 기울어지지 않고 가장 높은 것 */
function findFloor(doc: Document): { el: Element; z: number; size: number } | null {
  let best: { el: Element; z: number; size: number } | null = null;
  for (const wb of Array.from(doc.getElementsByTagName('worldbody'))) {
    for (const g of Array.from(wb.children)) {
      if (g.tagName !== 'geom' || (g.getAttribute('type') || '') !== 'plane') continue;
      const q = g.getAttribute('quat');
      if (['euler', 'axisangle', 'xyaxes', 'zaxis'].some((a) => g.hasAttribute(a))) continue;
      if (q && q.trim().split(/\s+/).map(Number).join(' ') !== '1 0 0 0') continue;
      const pos = (g.getAttribute('pos') || '0 0 0').trim().split(/\s+/).map(Number);
      const z = pos[2] || 0;
      const size = parseFloat((g.getAttribute('size') || '0').trim().split(/\s+/)[0]) || 0;
      if (!best || z > best.z) best = { el: g, z, size };
    }
  }
  return best;
}

/** 모델 XML 에 바닥 설정을 적용한 새 XML. 원래 바닥이면 그대로 돌려준다 */
export function applyTerrain(xml: string, cfg: TerrainCfg): TerrainResult {
  const out: TerrainResult = { xml, floor: null, note: '', grid: 0, stones: 0, hmax: 0, size: 0 };
  if (cfg.preset === 'original' || typeof DOMParser === 'undefined') return out;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement;
  if (!root || root.tagName !== 'mujoco' || doc.getElementsByTagName('parsererror').length) { out.note = 'MJCF(<mujoco>) 모델이 아니라 바닥을 바꿀 수 없습니다'; return out; }
  const fl = findFloor(doc);
  if (!fl) { out.note = '이 모델에는 바닥 평면(worldbody 의 type="plane" geom)이 없습니다'; return out; }
  const p = terrainPreset(cfg.preset);
  const plane = fl.el;
  const pname = plane.getAttribute('name') || '';
  out.floor = pname;

  // 에셋: 텍스처 + 재질
  let asset = Array.from(root.children).find((c) => c.tagName === 'asset');
  if (!asset) { asset = doc.createElement('asset'); root.insertBefore(asset, root.firstElementChild); }
  const add = (parent: Element, tag: string, attrs: Record<string, string>) => {
    const e = doc.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    parent.appendChild(e);
    return e;
  };
  const t = p.tex;
  add(asset, 'texture', {
    name: 'studio_terrain_tex', type: '2d', builtin: t.checker ? 'checker' : 'flat', width: '256', height: '256',
    rgb1: rgb(t.rgb1), rgb2: rgb(t.rgb2), ...(t.random ? { mark: 'random', random: f3(t.random), markrgb: rgb(t.mark) } : {}),
  });
  add(asset, 'material', { name: 'studio_terrain_mat', texture: 'studio_terrain_tex', texuniform: 'true', texrepeat: `${t.repeat ?? 1} ${t.repeat ?? 1}`, reflectance: f3(t.reflect ?? 0), specular: '0.2', shininess: f3(t.reflect ? 0.6 : 0.1) });

  // 접촉 성질: priority 를 높여 로봇 쪽 마찰(보통 1)보다 바닥 값이 쓰이게 한다
  const fr = Math.max(0.001, cfg.friction), k = fr / p.friction[0];
  const tors = p.friction[1] * Math.min(2, k), roll = p.friction[2] * Math.min(2, k) * (1 + cfg.rough / 100);
  const sol = softness(cfg.soft);
  const contact: Record<string, string> = {
    friction: `${f4(fr)} ${f4(tors)} ${f4(roll)}`,
    solref: sol.solref.map(f4).join(' '), solimp: sol.solimp.map(f4).join(' '),
    priority: '9',
  };
  if (roll >= 0.0008) contact.condim = '6';
  else if (!plane.getAttribute('condim')) contact.condim = '3';
  const inherit: Record<string, string> = {};
  for (const a of ['contype', 'conaffinity', 'group', 'condim', 'margin', 'gap']) { const v = plane.getAttribute(a); if (v != null) inherit[a] = v; }
  plane.removeAttribute('rgba');
  plane.setAttribute('material', 'studio_terrain_mat');
  for (const [a, v] of Object.entries(contact)) plane.setAttribute(a, v);

  // 모델에 이미 있는 높이맵 지형: 재질·접촉만 바꾸고 새 지형은 깔지 않는다
  const own = Array.from(doc.getElementsByTagName('worldbody')).flatMap((wb) => Array.from(wb.children)).filter((g) => g.tagName === 'geom' && g.getAttribute('type') === 'hfield');
  own.forEach((g, i) => { if (!g.getAttribute('name')) g.setAttribute('name', `studio_hfield${i}`); });
  for (const g of own) {
    g.removeAttribute('rgba');
    g.setAttribute('material', 'studio_terrain_mat');
    for (const [a, v] of Object.entries(contact)) g.setAttribute(a, v);
  }
  out.ownHfield = own.length;

  // 지형(heightfield)
  const A = own.length ? 0 : bumpHeight(cfg.bump), R = own.length ? 0 : roughHeight(cfg.rough);
  let after: Element = plane;
  const insertAfter = (e: Element) => { after.parentNode!.insertBefore(e, after.nextSibling); after = e; };
  if (A > 0 || R > 0) {
    const L = Math.max(1.5, Math.min(fl.size > 0 ? fl.size : 30, cfg.size));
    const cell = R > 0 ? 0.05 : 0.1;
    const n = Math.max(32, Math.min(321, Math.round((2 * L) / cell) + 1));
    const H = heightFn({ ...cfg, size: L });
    const vals: string[] = [];
    let hmax = 0;
    for (let r = 0; r < n; r++) {
      const y = -L + (2 * L * r) / (n - 1);
      for (let c = 0; c < n; c++) {
        const x = -L + (2 * L * c) / (n - 1);
        const v = H(x, y);
        if (v > hmax) hmax = v;
        vals.push(f4(v));
      }
    }
    if (hmax > 1e-4) {
      out.grid = n; out.hmax = hmax; out.size = L;
      add(asset, 'hfield', { name: 'studio_terrain', nrow: String(n), ncol: String(n), size: `${f4(L)} ${f4(L)} ${f4(hmax)} 0.05`, elevation: vals.join(' ') });
      const pos = (plane.getAttribute('pos') || '0 0 0').trim().split(/\s+/).map(Number);
      const g = doc.createElement('geom');
      const attrs: Record<string, string> = {
        name: 'studio_terrain_' + (pname || 'floor'), type: 'hfield', hfield: 'studio_terrain', material: 'studio_terrain_mat',
        pos: `${f4(pos[0] || 0)} ${f4(pos[1] || 0)} ${f4(fl.z + 0.001)}`, ...inherit, ...contact,
      };
      for (const [a, v] of Object.entries(attrs)) g.setAttribute(a, v);
      insertAfter(g);

      // 돌: 비포장 정도에 비례, 출발 지점 근처는 비움
      const ns = stoneCount(cfg.rough, L);
      const rnd = rng(cfg.seed * 31 + 7);
      let placed = 0;
      for (let i = 0; i < ns * 3 && placed < ns; i++) {
        const x = (rnd() * 2 - 1) * (L - 0.6), y = (rnd() * 2 - 1) * (L - 0.6);
        if (cfg.pad && Math.hypot(x, y) < 1.1) continue;
        const s = 0.008 + Math.pow(rnd(), 2) * 0.035;
        const sx = s * (0.7 + rnd() * 0.6), sy = s * (0.7 + rnd() * 0.6), sz = s * (0.45 + rnd() * 0.35);
        const z = fl.z + H(x - (pos[0] || 0), y - (pos[1] || 0)) + sz * 0.45;
        // 무작위 자세 (quat 는 각도 단위 설정과 무관)
        const u1 = rnd(), u2 = rnd() * Math.PI * 2, tilt = (rnd() - 0.5) * 0.5;
        const cz = Math.cos(u2 / 2), szn = Math.sin(u2 / 2), ct = Math.cos(tilt / 2), st = Math.sin(tilt / 2);
        const ax = u1 < 0.5 ? 1 : 0, ay = 1 - ax;
        const q = [cz * ct, cz * st * ax - szn * st * ay, cz * st * ay + szn * st * ax, ct * szn];
        const shade = 0.75 + rnd() * 0.3;
        const st0 = doc.createElement('geom');
        const sa: Record<string, string> = {
          name: `studio_terrain_stone${placed}`, type: 'box', size: `${f4(sx)} ${f4(sy)} ${f4(sz)}`,
          pos: `${f4(x)} ${f4(y)} ${f4(z)}`, quat: q.map(f4).join(' '),
          rgba: `${f3(t.mark[0] * shade)} ${f3(t.mark[1] * shade * 0.97)} ${f3(t.mark[2] * shade * 0.94)} 1`,
          ...inherit, ...contact, condim: '3',
        };
        for (const [a, v] of Object.entries(sa)) st0.setAttribute(a, v);
        insertAfter(st0);
        placed++;
      }
      out.stones = placed;
    }
  }
  // 발 영향: 바닥에 닿는 로봇 geom 을 자동으로 찾아 하중·압력·침하·미끄럼을 재고, 무른 바닥이면 흔적을 그린다
  for (const t of Array.from(doc.getElementsByTagName('text'))) if (t.getAttribute('name') === 'studio:prints') t.parentNode?.removeChild(t);
  if (!pname) plane.setAttribute('name', 'studio_floor');
  // 첫 번째가 흔적을 그릴 면: 새로 깐 지형 > 모델의 높이맵 > 평면
  const grounds = [...(out.grid ? ['studio_terrain_' + (pname || 'floor')] : []), ...own.map((g) => g.getAttribute('name')!), plane.getAttribute('name')!];
  const pr = p.print;
  const bear = bearing(cfg);
  const span = out.grid ? 2 * out.size : fl.size > 0 ? 2 * fl.size : 20;
  let custom = Array.from(root.children).find((c) => c.tagName === 'custom');
  if (!custom) { custom = doc.createElement('custom'); root.appendChild(custom); }
  add(custom, 'text', {
    name: 'studio:prints',
    data: [`ground=${grounds.join(',')}`, 'geoms=*', `draw=${pr && cfg.prints ? 1 : 0}`, `kpa=${f3(bear)}`, `min=${f3(pr ? (pr.min * bear) / pr.bear : 1e9)}`,
      `res=${Math.max(512, Math.min(2048, Math.round(span / 0.006)))}`, `color=${(pr?.color ?? [0, 0, 0]).join(',')}`, `soil=${(pr?.soil ?? [0, 0, 0]).join(',')}`, `fade=${pr?.fade ?? 0}`].join(' '),
  });
  out.xml = new XMLSerializer().serializeToString(doc);
  return out;
}
