// 강화학습 환경 — 관측·행동·보상·종료를 JSON 명세(RlSpec, 워크스페이스의 rl/env.json)로 정의하고
// MuJoCo 모델 위에서 Gym 형식(reset / step)으로 돌린다.
// python/rl/studio_env.py 가 같은 명세를 같은 식으로 계산한다: 식을 바꾸면 두 파일을 함께 고칠 것.
// (DOM·다른 모듈을 import 하지 않음: Node 검증 도구에서도 그대로 불러 쓴다. 매개변수 속성·enum 같은 TS 전용 문법 금지)

export type ObsType =
  | 'joint_pos' | 'joint_vel' | 'body_height' | 'body_gravity' | 'root_linvel' | 'root_angvel'
  | 'last_action' | 'phase' | 'sensors' | 'target_delta';
export type RewType =
  | 'alive' | 'forward_vel' | 'lateral_vel' | 'vertical_vel' | 'upright' | 'height' | 'yaw_rate'
  | 'pose' | 'action_l2' | 'action_rate' | 'joint_vel' | 'energy' | 'reach' | 'feet_air_time' | 'gait';
export type Axis = 'x' | '-x' | 'y' | '-y';

export interface ObsTerm { type: ObsType; scale?: number; period?: number }
/** window: 전진 속도를 최근 window 초 동안의 평균으로 잼 (0·없음 = 한 제어 주기). 앞뒤로 흔들기만 해서 점수를 얻는 것을 막음 */
export interface RewTerm { type: RewType; weight: number; target?: number; sigma?: number; window?: number }

export interface RlSpec {
  version: 1;
  preset: string;
  /** 기준 바디 (몸통·진자 막대·팔 끝 등). 보상·종료·관측이 이 바디를 본다. '' 이면 없음 */
  body: string;
  /** 목표 도달(reach)에 쓸 site. '' 이면 body 위치를 씀 */
  site: string;
  /** 전진 방향 (월드 축) */
  axis: Axis;
  /** 행동 한 번에 진행할 물리 스텝 수 (제어 주기 = frame_skip × timestep) */
  frame_skip: number;
  /** 에피소드 길이 [초] — 넘으면 잘림(truncated) */
  episode_s: number;
  /** 시작 자세: 키프레임 번호 (-1 = 설계 자세 qpos0), 관절 위치·속도에 더할 균일 노이즈 폭 */
  init: { key: number; qpos_noise: number; qvel_noise: number };
  /** 행동 [-1,1] → ctrl. range: ctrlrange 전체에 대응, offset: home + a·scale·(반폭) */
  action: { mode: 'range' | 'offset'; scale: number; actuators: string[]; home: number[] };
  obs: ObsTerm[];
  reward: RewTerm[];
  /** 종료: 기준 바디 높이가 fall_height 미만(0 = 끔), 기울기가 max_tilt 도 초과(0 = 끔). 종료 시 penalty 를 보상에 더함 */
  term: { fall_height: number; max_tilt: number; penalty: number };
  /** 목표 지점 범위 (reach): 에피소드마다 [min, max] 안에서 뽑음 */
  target: { min: number[]; max: number[] } | null;
  /** 도메인 랜덤화: 마찰·질량 배율 범위, 밀기(기준 바디 수평 속도에 ±push_v 를 push_every 초마다 더함) */
  random: { friction: number[] | null; mass: number[] | null; push_v: number; push_every: number };
  /** 발 (보행 보상용): 바디 이름과 보행 박자 안의 위상(0~1, 0.5 차이 = 번갈아). 발 바디와 그 아래 바디의 geom 이 로봇 밖(바닥 등)에 닿으면 '디딤' */
  feet?: { body: string; offset: number }[];
}

export const OBS_LABEL: Record<ObsType, string> = {
  joint_pos: '관절 위치 (시작 자세 기준)',
  joint_vel: '관절 속도',
  body_height: '기준 바디 높이',
  body_gravity: '기준 바디 기울기 (몸 좌표의 중력 방향)',
  root_linvel: '몸통 선속도 (몸 좌표)',
  root_angvel: '몸통 각속도 (몸 좌표)',
  last_action: '직전 행동',
  phase: '보행 박자 (sin, cos)',
  sensors: '센서 값 전체',
  target_delta: '목표까지 벡터',
};
export const REW_LABEL: Record<RewType, string> = {
  alive: '살아 있음 (매 스텝 +1)',
  forward_vel: '전진 속도',
  lateral_vel: '옆 미끄러짐 (−속도²)',
  vertical_vel: '위아래 흔들림 (−속도²)',
  upright: '똑바로 서 있음 (cos 기울기)',
  height: '높이 유지 (−오차²)',
  yaw_rate: '방향 틀어짐 (−회전속도²)',
  pose: '기본 자세 유지 (−관절 오차²)',
  action_l2: '행동 크기 (−Σa²)',
  action_rate: '행동 변화 (−Σ(Δa)²)',
  joint_vel: '관절 속도 (−Σqd²)',
  energy: '에너지 (−Σ|힘×속도|)',
  reach: '목표 도달',
  feet_air_time: '발 공중 시간 (착지 때 +공중시간−목표)',
  gait: '보행 박자 맞추기 (디딤·들림 일치 비율)',
};
/** 보상 항의 부호가 '벌점' 인지 (UI 표시용) */
export const REW_PENALTY = new Set<RewType>(['lateral_vel', 'vertical_vel', 'height', 'yaw_rate', 'pose', 'action_l2', 'action_rate', 'joint_vel', 'energy']);

// ---------------- 모델 조회 ----------------
const utf8 = new TextDecoder();
function nameAt(m: any, adr: number): string {
  const n: Int8Array = m.names;
  let e = adr;
  while (e < n.length && n[e] !== 0) e++;
  return utf8.decode(new Uint8Array(n.buffer, n.byteOffset + adr, e - adr));
}
function objName(m: any, adrKey: string, i: number): string {
  const nm = nameAt(m, m[adrKey][i]);
  return nm || '#' + i;
}
function findObj(m: any, adrKey: string, count: number, name: string): number {
  if (!name) return -1;
  if (/^#\d+$/.test(name)) { const i = Number(name.slice(1)); return i < count ? i : -1; }
  for (let i = 0; i < count; i++) if (nameAt(m, m[adrKey][i]) === name) return i;
  return -1;
}
export const actName = (m: any, i: number) => objName(m, 'name_actuatoradr', i);
export const bodyName = (m: any, i: number) => (i === 0 ? 'world' : objName(m, 'name_bodyadr', i));
export const siteName = (m: any, i: number) => objName(m, 'name_siteadr', i);
export const findBody = (m: any, n: string) => findObj(m, 'name_bodyadr', m.nbody, n);
export const findSite = (m: any, n: string) => findObj(m, 'name_siteadr', m.nsite, n);
export const findAct = (m: any, n: string) => findObj(m, 'name_actuatoradr', m.nu, n);

/** 바디 b 아래(자신 제외)에 hinge·slide 관절이 있는지 — 다리·팔이 달린 몸인지 */
function hasLimbs(m: any, b: number): boolean {
  for (let j = 0; j < m.njnt; j++) {
    const jb = m.jnt_bodyid[j];
    if (jb !== b && m.body_rootid[jb] === b && (m.jnt_type[j] === 2 || m.jnt_type[j] === 3)) return true;
  }
  return false;
}
/** free joint 가 달린 첫 최상위 바디 중 관절 달린 몸 (장면의 굴러다니는 상자 등은 제외). 없으면 -1 */
export function freeRoot(m: any): number {
  for (let b = 1; b < m.nbody; b++) {
    if (m.body_rootid[b] === b && m.body_jntnum[b] > 0 && m.jnt_type[m.body_jntadr[b]] === 0 && hasLimbs(m, b)) return b;
  }
  return -1;
}
/** 걷는 로봇의 몸통: free joint 바디, 없으면 위아래로 움직이는 slide 관절이 달린 최상위 바디 (평면 보행 로봇) */
export function legRoot(m: any): number {
  const r = freeRoot(m);
  if (r >= 0) return r;
  for (let b = 1; b < m.nbody; b++) {
    if (m.body_parentid[b] !== 0 || !hasLimbs(m, b)) continue;
    for (let j = m.body_jntadr[b]; j < m.body_jntadr[b] + m.body_jntnum[b]; j++) {
      if (m.jnt_type[j] === 2 && Math.abs(m.jnt_axis[3 * j + 2]) > 0.5) return b;
    }
  }
  return -1;
}
/** 관측·보상에 쓰는 관절: hinge(3)·slide(2) 전부, 번호 순 */
export function rlJoints(m: any): number[] {
  const out: number[] = [];
  for (let j = 0; j < m.njnt; j++) if (m.jnt_type[j] === 2 || m.jnt_type[j] === 3) out.push(j);
  return out;
}
function actRange(m: any, i: number): [number, number] {
  if (!m.actuator_ctrllimited[i]) return [-1, 1];
  return [m.actuator_ctrlrange[2 * i], m.actuator_ctrlrange[2 * i + 1]];
}
/** position 액추에이터처럼 ctrl 이 목표 관절값인지 */
function isPositionLike(m: any, i: number): boolean {
  const kp = m.actuator_gainprm[i * 10], b1 = m.actuator_biasprm[i * 10 + 1];
  return m.actuator_gaintype[i] === 0 && m.actuator_biastype[i] === 1 && kp > 0 && Math.abs(kp + b1) < 1e-9 * Math.max(1, kp);
}

// ---------------- 기본 명세 (프리셋) ----------------
export type Preset = 'walk' | 'stand' | 'balance' | 'reach' | 'custom';
export const PRESET_LABEL: Record<Preset, string> = {
  walk: '걷기 — 앞으로 나아가기',
  stand: '서 있기 — 밀려도 버티기',
  balance: '균형 잡기 — 도립진자·막대 세우기',
  reach: '목표 도달 — 로봇 팔 끝을 목표점으로',
  custom: '직접 구성',
};

/** 모델을 보고 가장 알맞은 프리셋 */
export function suggestPreset(m: any): Preset {
  if (legRoot(m) >= 0 && m.nu > 0) return 'walk';
  if (passiveHinge(m) >= 0) return 'balance';
  if (m.nu > 0) return 'reach';
  return 'custom';
}
/** 액추에이터가 없는 hinge 관절 (도립진자 막대 등) */
function passiveHinge(m: any): number {
  const driven = new Set<number>();
  for (let i = 0; i < m.nu; i++) if (m.actuator_trntype[i] === 0) driven.add(m.actuator_trnid[2 * i]);
  for (let j = 0; j < m.njnt; j++) if (m.jnt_type[j] === 3 && !driven.has(j)) return j;
  return -1;
}
/** 가장 깊은 바디 (팔 끝) */
function deepestBody(m: any): number {
  let best = -1, bestD = -1;
  for (let b = 1; b < m.nbody; b++) {
    let d = 0, p = b;
    while (p > 0) { p = m.body_parentid[p]; d++; }
    if (d > bestD) { bestD = d; best = b; }
  }
  return best;
}

/** 시작 자세(키프레임 또는 qpos0)로 리셋한 MjData 를 잠깐 만들어 fn 에 넘김 */
function withResetData<T>(M: any, m: any, key: number, fn: (d: any) => T): T {
  const d = new M.MjData(m);
  try {
    if (key >= 0 && key < m.nkey) M.mj_resetDataKeyframe(m, d, key); else M.mj_resetData(m, d);
    M.mj_forward(m, d);
    return fn(d);
  } finally { d.delete(); }
}

/** 액추에이터의 '기본 자세' ctrl: position 형은 시작 자세의 관절값, 나머지는 키프레임 ctrl(없으면 0) */
export function homeCtrl(M: any, m: any, key: number, names: string[]): number[] {
  return withResetData(M, m, key, (d) => names.map((n) => {
    const i = findAct(m, n);
    if (i < 0) return 0;
    const [lo, hi] = actRange(m, i);
    let v = d.ctrl[i];
    if (isPositionLike(m, i) && m.actuator_trntype[i] === 0) {
      const j = m.actuator_trnid[2 * i];
      if (m.jnt_type[j] === 2 || m.jnt_type[j] === 3) v = d.qpos[m.jnt_qposadr[j]];
    }
    return Math.max(lo, Math.min(hi, v));
  }));
}

/** 발 자동 찾기: 몸통 아래 끝 바디(자식 없음, geom 있음) 중 시작 자세에서 가장 낮은 쪽.
 * 위상: 발 2개 → 왼쪽 0 / 오른쪽 0.5, 4개 → 대각선 짝(트롯), 그 밖 → 고르게 나눔 */
export function detectFeet(M: any, m: any, spec: RlSpec): { body: string; offset: number }[] {
  let r = legRoot(m);
  if (r < 0) r = findBody(m, spec.body);
  if (r <= 0) return [];
  const parentSet = new Set<number>();
  for (let b = 1; b < m.nbody; b++) parentSet.add(m.body_parentid[b]);
  const under = (b: number) => { let q = m.body_parentid[b]; while (q > 0) { if (q === r) return true; q = m.body_parentid[q]; } return false; };
  const leaves: number[] = [];
  for (let b = 1; b < m.nbody; b++) if (b !== r && under(b) && !parentSet.has(b) && m.body_geomnum[b] > 0) leaves.push(b);
  if (!leaves.length) return [];
  const [ax, ay] = AXIS[spec.axis] ?? AXIS.x;
  return withResetData(M, m, spec.init.key, (d) => {
    const z = leaves.map((b) => d.xpos[3 * b + 2]);
    const minZ = Math.min(...z), comZ = d.subtree_com[3 * r + 2];
    const feet = leaves.filter((_, i) => z[i] <= minZ + 0.25 * Math.max(0, comZ - minZ) + 1e-4);
    const rel = feet.map((b) => {
      const dx = d.xpos[3 * b] - d.xpos[3 * r], dy = d.xpos[3 * b + 1] - d.xpos[3 * r + 1];
      return { fwd: dx * ax + dy * ay, lat: -dx * ay + dy * ax };
    });
    return feet.map((b, i) => {
      let off = feet.length > 1 ? i / feet.length : 0;
      if (feet.length === 2) off = rel[i].lat >= 0 ? 0 : 0.5;
      else if (feet.length === 4) off = rel[i].fwd * rel[i].lat >= 0 ? 0 : 0.5;
      return { body: bodyName(m, b), offset: off };
    });
  });
}

export function defaultSpec(M: any, m: any, preset: Preset = suggestPreset(m)): RlSpec {
  const ts = m.opt.timestep;
  const key = m.nkey > 0 ? 0 : -1;
  const acts = Array.from({ length: m.nu }, (_, i) => actName(m, i));
  const allPos = m.nu > 0 && acts.every((_, i) => isPositionLike(m, i));
  const root = legRoot(m), free = freeRoot(m) >= 0;
  const spec: RlSpec = {
    version: 1, preset, body: '', site: '', axis: 'x',
    frame_skip: Math.max(1, Math.round(0.02 / ts)),
    episode_s: 10,
    init: { key, qpos_noise: 0.02, qvel_noise: 0.02 },
    action: { mode: allPos ? 'offset' : 'range', scale: allPos ? 0.5 : 1, actuators: acts, home: [] },
    obs: [], reward: [],
    term: { fall_height: 0, max_tilt: 0, penalty: 0 },
    target: null,
    random: { friction: null, mass: null, push_v: 0, push_every: 0 },
  };
  const h0 = (b: number) => withResetData(M, m, key, (d) => d.xpos[3 * b + 2]);
  if ((preset === 'walk' || preset === 'stand') && root >= 0) {
    const h = h0(root);
    spec.body = bodyName(m, root);
    spec.obs = [
      { type: 'body_height' }, { type: 'body_gravity' },
      ...(free ? [{ type: 'root_linvel' }, { type: 'root_angvel', scale: 0.25 }] as ObsTerm[] : []),
      { type: 'joint_pos' }, { type: 'joint_vel', scale: 0.1 }, { type: 'last_action' },
    ];
    spec.term = { fall_height: +(h * 0.5).toFixed(3), max_tilt: 60, penalty: -5 };
    spec.random = { friction: [0.7, 1.3], mass: [0.9, 1.1], push_v: free ? (preset === 'stand' ? 0.5 : 0.3) : 0, push_every: free ? 3 : 0 };
    if (preset === 'walk') {
      spec.obs.push({ type: 'phase', period: 0.8 });
      spec.reward = [
        { type: 'forward_vel', weight: 2, target: 0.3, sigma: 0.2, window: 0.5 },
        { type: 'alive', weight: 0.2 },
        { type: 'upright', weight: 0.5 },
        { type: 'lateral_vel', weight: 0.5 },
        { type: 'yaw_rate', weight: 0.2 },
        { type: 'action_rate', weight: 0.05 },
        { type: 'energy', weight: 0.0005 },
      ];
    } else {
      spec.reward = [
        { type: 'alive', weight: 1 },
        { type: 'upright', weight: 1 },
        { type: 'height', weight: 20, target: +h.toFixed(3) },
        { type: 'pose', weight: 0.2 },
        { type: 'lateral_vel', weight: 0.5 },
        { type: 'action_rate', weight: 0.05 },
      ];
    }
  } else if (preset === 'balance') {
    const j = passiveHinge(m);
    const b = j >= 0 ? m.jnt_bodyid[j] : deepestBody(m);
    spec.body = b > 0 ? bodyName(m, b) : '';
    spec.obs = [{ type: 'joint_pos' }, { type: 'joint_vel', scale: 0.2 }, { type: 'last_action' }];
    spec.reward = [{ type: 'alive', weight: 1 }, { type: 'upright', weight: 1 }, { type: 'action_l2', weight: 0.01 }, { type: 'joint_vel', weight: 0.001 }];
    spec.term = { fall_height: 0, max_tilt: 45, penalty: -5 };
    spec.init.qpos_noise = 0.05;
  } else if (preset === 'reach') {
    const b = deepestBody(m);
    let s = -1;
    for (let k = 0; k < m.nsite; k++) if (m.site_bodyid[k] === b) s = k;
    spec.body = b > 0 ? bodyName(m, b) : '';
    spec.site = s >= 0 ? siteName(m, s) : '';
    const p0 = withResetData(M, m, key, (d) => s >= 0 ? [d.site_xpos[3 * s], d.site_xpos[3 * s + 1], d.site_xpos[3 * s + 2]] : [d.xpos[3 * b], d.xpos[3 * b + 1], d.xpos[3 * b + 2]]);
    const r = [0.15, 0.15, 0.1];
    spec.target = { min: p0.map((v, k) => +(v - r[k]).toFixed(3)), max: p0.map((v, k) => +(v + r[k]).toFixed(3)) };
    spec.obs = [{ type: 'joint_pos' }, { type: 'joint_vel', scale: 0.1 }, { type: 'target_delta' }, { type: 'last_action' }];
    spec.reward = [{ type: 'reach', weight: 1, sigma: 0 }, { type: 'reach', weight: 1, sigma: 0.05 }, { type: 'action_rate', weight: 0.01 }, { type: 'joint_vel', weight: 0.001 }];
    spec.episode_s = 5;
  } else {
    spec.obs = [{ type: 'joint_pos' }, { type: 'joint_vel', scale: 0.1 }, { type: 'last_action' }];
    spec.reward = [{ type: 'alive', weight: 1 }, { type: 'action_l2', weight: 0.01 }];
    if (root >= 0) spec.body = bodyName(m, root);
  }
  spec.action.home = homeCtrl(M, m, key, acts);
  return spec;
}

/** 모델과 맞지 않는 이름을 정리하고 빠진 필드를 채움 (불러온 명세용). 문제점 목록을 돌려줌 */
export function sanitizeSpec(M: any, m: any, raw: any): { spec: RlSpec; issues: string[] } {
  const issues: string[] = [];
  const base = defaultSpec(M, m, (raw?.preset as Preset) ?? suggestPreset(m));
  const s: RlSpec = { ...base, ...raw, init: { ...base.init, ...raw?.init }, action: { ...base.action, ...raw?.action }, term: { ...base.term, ...raw?.term }, random: { ...base.random, ...raw?.random } };
  s.version = 1;
  if (s.body && findBody(m, s.body) < 0) { issues.push(`바디 '${s.body}' 가 모델에 없습니다`); s.body = base.body; }
  if (s.site && findSite(m, s.site) < 0) { issues.push(`site '${s.site}' 가 모델에 없습니다`); s.site = ''; }
  const acts = (s.action.actuators ?? []).filter((n) => findAct(m, n) >= 0);
  if (acts.length !== (s.action.actuators ?? []).length) issues.push('모델에 없는 액추에이터를 행동 목록에서 뺐습니다');
  if (!Array.isArray(s.action.home) || s.action.home.length !== acts.length || acts.length !== (s.action.actuators ?? []).length) {
    s.action.home = homeCtrl(M, m, s.init.key, acts);
  }
  s.action.actuators = acts;
  if (s.init.key >= m.nkey) s.init.key = m.nkey > 0 ? 0 : -1;
  s.frame_skip = Math.max(1, Math.round(s.frame_skip || 1));
  if (!Array.isArray(s.obs)) s.obs = base.obs;
  if (!Array.isArray(s.reward)) s.reward = base.reward;
  if (s.feet !== undefined) {
    const ok = Array.isArray(s.feet) ? s.feet.filter((f) => f && findBody(m, f.body) > 0) : [];
    if (ok.length !== (Array.isArray(s.feet) ? s.feet.length : 0)) issues.push('모델에 없는 발 바디를 뺐습니다');
    s.feet = ok.map((f) => ({ body: f.body, offset: +f.offset || 0 }));
  }
  if (s.obs.some((o) => o.type === 'root_linvel' || o.type === 'root_angvel') && freeRoot(m) < 0) {
    s.obs = s.obs.filter((o) => o.type !== 'root_linvel' && o.type !== 'root_angvel');
    issues.push('free joint 가 없어 몸통 속도 관측을 뺐습니다');
  }
  return { spec: s, issues };
}

// ---------------- 난수 ----------------
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------- 환경 ----------------
export interface StepInfo {
  reward: number;
  terms: Record<string, number>;
  terminated: boolean;
  truncated: boolean;
  reason: string;
}

const AXIS: Record<Axis, [number, number]> = { x: [1, 0], '-x': [-1, 0], y: [0, 1], '-y': [0, -1] };
const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class RlEnv {
  readonly M: any;
  readonly model: any;
  readonly data: any;
  spec: RlSpec;
  readonly obsDim: number;
  readonly actDim: number;
  readonly ctrlDt: number;
  readonly maxSteps: number;
  /** 에피소드 안에서 진행한 행동 수 */
  steps = 0;
  /** 에피소드 누적 보상 */
  ret = 0;
  target = [0, 0, 0];
  lastAction: Float64Array;
  prevAction: Float64Array;
  /** 한 스텝 물리 진행 방법 (기본: mj_step). 화면 연동 시 바꿔 끼움 */
  physicsStep: () => void;
  private ownsData: boolean;
  private rng: () => number;
  private body: number;
  private site: number;
  private root: number;
  private rootDof: number;
  private joints: number[];
  private jQ: number[];
  private jD: number[];
  private qRef: Float64Array;
  private acts: number[];
  private lo: number[];
  private hi: number[];
  private home: number[];
  private prevPos = [0, 0, 0];
  private prevYaw = 0;
  private t0 = 0;
  private nominal: { friction: Float64Array; mass: Float64Array; inertia: Float64Array } | null = null;
  private pushEvery: number;
  // 발 (보행 보상)
  private footOf: Int32Array;
  private footOff: number[];
  private robotTop: number;
  private airTime: number[];
  private inContact: boolean[];
  private phasePeriod: number;
  private needFeet: boolean;
  /** 제어 주기 경계마다의 기준 바디 위치 (전진 속도 평균 창용) */
  private posHist: number[][] = [];
  private histMax = 0;

  constructor(M: any, model: any, spec: RlSpec, data?: any, seed = 1) {
    this.M = M;
    this.model = model;
    this.spec = spec;
    this.ownsData = !data;
    this.data = data ?? new M.MjData(model);
    this.rng = mulberry32(seed);
    this.physicsStep = () => M.mj_step(this.model, this.data);
    const m = model;
    this.body = findBody(m, spec.body);
    this.site = findSite(m, spec.site);
    this.root = freeRoot(m);
    this.rootDof = this.root >= 0 ? m.jnt_dofadr[m.body_jntadr[this.root]] : -1;
    this.joints = rlJoints(m);
    this.jQ = this.joints.map((j) => m.jnt_qposadr[j]);
    this.jD = this.joints.map((j) => m.jnt_dofadr[j]);
    this.acts = spec.action.actuators.map((n) => findAct(m, n));
    if (this.acts.some((i) => i < 0)) throw new Error('행동 목록에 모델에 없는 액추에이터가 있습니다');
    this.lo = this.acts.map((i) => actRange(m, i)[0]);
    this.hi = this.acts.map((i) => actRange(m, i)[1]);
    this.home = this.acts.map((_, k) => spec.action.home[k] ?? 0);
    this.actDim = this.acts.length;
    this.lastAction = new Float64Array(this.actDim);
    this.prevAction = new Float64Array(this.actDim);
    this.ctrlDt = spec.frame_skip * m.opt.timestep;
    this.maxSteps = Math.max(1, Math.round(spec.episode_s / this.ctrlDt));
    this.pushEvery = spec.random.push_every > 0 ? Math.max(1, Math.round(spec.random.push_every / this.ctrlDt)) : 0;
    // 기준 관절값(시작 자세): 따로 만든 MjData 로 계산 — 화면의 시뮬레이션 상태를 건드리지 않음
    const jq = this.jQ, k = spec.init.key;
    this.qRef = withResetData(M, m, k, (d) => Float64Array.from(jq, (a) => d.qpos[a]));
    if (spec.target) this.target = [0, 1, 2].map((i) => (spec.target!.min[i] + spec.target!.max[i]) / 2);
    // 발: 발 바디와 그 아래 바디 → 발 번호
    this.footOf = new Int32Array(m.nbody).fill(-1);
    this.footOff = [];
    for (const f of spec.feet ?? []) {
      const fb = findBody(m, f.body);
      if (fb <= 0) continue;
      const k = this.footOff.length;
      this.footOff.push(+f.offset || 0);
      for (let b = fb; b < m.nbody; b++) {
        let q = b;
        while (q > 0 && q !== fb) q = m.body_parentid[q];
        if (q === fb && this.footOf[b] < 0) this.footOf[b] = k;
      }
    }
    const topOf = this.root >= 0 ? this.root : legRoot(m) >= 0 ? legRoot(m) : this.body;
    this.robotTop = topOf > 0 ? m.body_rootid[topOf] : -1;
    this.airTime = this.footOff.map(() => 0);
    this.inContact = this.footOff.map(() => true);
    const ph = spec.obs.find((o) => o.type === 'phase');
    this.phasePeriod = ph?.period && ph.period > 0 ? ph.period : 1;
    for (const t of spec.reward) if (t.type === 'forward_vel' && t.window && t.window > 0) this.histMax = Math.max(this.histMax, Math.max(1, Math.round(t.window / this.ctrlDt)));
    this.needFeet = this.footOff.length > 0 && spec.reward.some((t) => t.type === 'feet_air_time' || t.type === 'gait');
    this.obsDim = this.observe().length;
  }

  /** 지금 상태에서 에피소드를 새로 시작한 것으로 침 (물리 상태는 그대로 — 플레이그라운드에서 정책을 붙일 때) */
  attach() {
    this.steps = 0;
    this.ret = 0;
    this.lastAction.fill(0);
    this.prevAction.fill(0);
    this.prevPos = this.posOf();
    this.prevYaw = this.yawOf();
    this.resetFeet();
  }

  private posOf(): number[] {
    const d = this.data, b = this.body;
    if (b < 0) return [0, 0, 0];
    return [d.xpos[3 * b], d.xpos[3 * b + 1], d.xpos[3 * b + 2]];
  }
  private yawOf(): number {
    const b = this.body;
    if (b < 0) return 0;
    const x = this.data.xmat;
    return Math.atan2(x[9 * b + 3], x[9 * b]);
  }
  /** 목표 도달에 쓰는 점: site 가 있으면 site, 없으면 바디 원점 */
  effector(): number[] {
    const d = this.data;
    if (this.site >= 0) { const s = this.site; return [d.site_xpos[3 * s], d.site_xpos[3 * s + 1], d.site_xpos[3 * s + 2]]; }
    return this.posOf();
  }

  /** 발마다 로봇 밖(바닥·물체)에 닿아 있는지 */
  footContacts(): boolean[] {
    const n = this.footOff.length, out: boolean[] = new Array(n).fill(false);
    const m = this.model, d = this.data, nc = d.ncon;
    if (!n || !nc) return out;
    let vec: any = null;
    try {
      vec = d.contact;
      for (let i = 0; i < nc; i++) {
        const c = vec.get(i);
        if (!c) continue;
        const g1 = c.geom1, g2 = c.geom2;
        c.delete?.();
        const b1 = m.geom_bodyid[g1], b2 = m.geom_bodyid[g2];
        const f1 = this.footOf[b1], f2 = this.footOf[b2];
        if (f1 >= 0 && m.body_rootid[b2] !== this.robotTop) out[f1] = true;
        if (f2 >= 0 && m.body_rootid[b1] !== this.robotTop) out[f2] = true;
      }
    } finally { vec?.delete?.(); }
    return out;
  }
  private resetFeet() {
    this.posHist = [this.posOf()];
    if (!this.needFeet) return;
    this.inContact = this.footContacts();
    this.airTime.fill(0);
  }

  /** 랜덤화 없이 시작 자세로 (기준 관절값 qRef 기록) */
  private resetNominal() {
    const M = this.M, m = this.model, d = this.data, k = this.spec.init.key;
    if (k >= 0 && k < m.nkey) M.mj_resetDataKeyframe(m, d, k); else M.mj_resetData(m, d);
    for (let i = 0; i < this.jQ.length; i++) this.qRef[i] = d.qpos[this.jQ[i]];
  }

  /** 새 에피소드. rand=false 이면 노이즈·랜덤화 없이 (재현 검증용) */
  reset(rand = true): Float64Array {
    const M = this.M, m = this.model, d = this.data, s = this.spec, r = this.rng;
    this.applyRandomization(rand);
    this.resetNominal();
    if (rand) {
      for (let i = 0; i < this.jQ.length; i++) d.qpos[this.jQ[i]] += (2 * r() - 1) * s.init.qpos_noise;
      for (let i = 0; i < this.jD.length; i++) d.qvel[this.jD[i]] += (2 * r() - 1) * s.init.qvel_noise;
    }
    for (let k = 0; k < this.acts.length; k++) d.ctrl[this.acts[k]] = this.home[k];
    if (s.target) {
      const { min, max } = s.target;
      this.target = [0, 1, 2].map((k) => rand ? min[k] + r() * (max[k] - min[k]) : (min[k] + max[k]) / 2);
    }
    M.mj_forward(m, d);
    this.t0 = d.time;
    this.steps = 0;
    this.ret = 0;
    this.lastAction.fill(0);
    this.prevAction.fill(0);
    this.prevPos = this.posOf();
    this.prevYaw = this.yawOf();
    this.resetFeet();
    return this.observe();
  }

  private applyRandomization(on: boolean) {
    const m = this.model, rs = this.spec.random, r = this.rng;
    if (!this.nominal) this.nominal = { friction: Float64Array.from(m.geom_friction), mass: Float64Array.from(m.body_mass), inertia: Float64Array.from(m.body_inertia) };
    const nom = this.nominal;
    const f: Float64Array = m.geom_friction, ms: Float64Array = m.body_mass, in_: Float64Array = m.body_inertia;
    f.set(nom.friction); ms.set(nom.mass); in_.set(nom.inertia);
    if (!on) return;
    if (rs.friction) {
      const u = rs.friction[0] + r() * (rs.friction[1] - rs.friction[0]);
      for (let g = 0; g < m.ngeom; g++) f[3 * g] = nom.friction[3 * g] * u;
    }
    if (rs.mass) {
      for (let b = 1; b < m.nbody; b++) {
        const u = rs.mass[0] + r() * (rs.mass[1] - rs.mass[0]);
        ms[b] = nom.mass[b] * u;
        for (let k = 0; k < 3; k++) in_[3 * b + k] = nom.inertia[3 * b + k] * u;
      }
    }
  }
  /** 랜덤화로 바꾼 모델 값을 원래대로 */
  restoreModel() { if (this.nominal) this.applyRandomization(false); }

  observe(): Float64Array {
    const m = this.model, d = this.data, out: number[] = [];
    const b = this.body;
    for (const o of this.spec.obs) {
      const sc = o.scale ?? 1;
      switch (o.type) {
        case 'joint_pos': for (let i = 0; i < this.jQ.length; i++) out.push((d.qpos[this.jQ[i]] - this.qRef[i]) * sc); break;
        case 'joint_vel': for (let i = 0; i < this.jD.length; i++) out.push(d.qvel[this.jD[i]] * sc); break;
        case 'body_height': out.push((b >= 0 ? d.xpos[3 * b + 2] : 0) * sc); break;
        case 'body_gravity': {
          const x = d.xmat;
          if (b >= 0) out.push(-x[9 * b + 6] * sc, -x[9 * b + 7] * sc, -x[9 * b + 8] * sc); else out.push(0, 0, -sc);
          break;
        }
        case 'root_linvel': {
          const rt = this.root, x = d.xmat, v = this.rootDof;
          if (rt < 0) { out.push(0, 0, 0); break; }
          const vw = [d.qvel[v], d.qvel[v + 1], d.qvel[v + 2]];
          for (let i = 0; i < 3; i++) out.push((x[9 * rt + i] * vw[0] + x[9 * rt + 3 + i] * vw[1] + x[9 * rt + 6 + i] * vw[2]) * sc);
          break;
        }
        case 'root_angvel': {
          const v = this.rootDof;
          if (v < 0) out.push(0, 0, 0); else out.push(d.qvel[v + 3] * sc, d.qvel[v + 4] * sc, d.qvel[v + 5] * sc);
          break;
        }
        case 'last_action': for (let i = 0; i < this.actDim; i++) out.push(this.lastAction[i] * sc); break;
        case 'phase': {
          const T = o.period && o.period > 0 ? o.period : 1;
          const ph = 2 * Math.PI * (this.steps * this.ctrlDt) / T;
          out.push(Math.sin(ph) * sc, Math.cos(ph) * sc);
          break;
        }
        case 'sensors': for (let i = 0; i < m.nsensordata; i++) out.push(d.sensordata[i] * sc); break;
        case 'target_delta': { const p = this.effector(); for (let k = 0; k < 3; k++) out.push((this.target[k] - p[k]) * sc); break; }
      }
    }
    return Float64Array.from(out);
  }

  /** 행동(-1..1)을 ctrl 로 바꿔 씀. 한 제어 주기의 시작 */
  applyAction(a: ArrayLike<number>) {
    const d = this.data, s = this.spec.action;
    this.prevAction.set(this.lastAction);
    for (let k = 0; k < this.actDim; k++) {
      const x = Math.max(-1, Math.min(1, Number(a[k]) || 0));
      this.lastAction[k] = x;
      const lo = this.lo[k], hi = this.hi[k];
      const c = s.mode === 'range' ? lo + (x + 1) / 2 * (hi - lo) : this.home[k] + x * s.scale * (hi - lo) / 2;
      d.ctrl[this.acts[k]] = Math.max(lo, Math.min(hi, c));
    }
    this.prevPos = this.posOf();
    this.prevYaw = this.yawOf();
  }

  /** 제어 주기가 끝난 뒤: 보상·종료 판정, 스텝 수 증가, 밀기 */
  evaluate(): StepInfo {
    const m = this.model, d = this.data, s = this.spec, dt = this.ctrlDt;
    this.steps++;
    const p = this.posOf();
    const v = [(p[0] - this.prevPos[0]) / dt, (p[1] - this.prevPos[1]) / dt, (p[2] - this.prevPos[2]) / dt];
    const b = this.body, x = d.xmat;
    const cosTilt = b >= 0 ? x[9 * b + 8] : 1;
    const [ax, ay] = AXIS[s.axis] ?? AXIS.x;
    const terms: Record<string, number> = {};
    let reward = 0;
    const con = this.needFeet ? this.footContacts() : null;
    if (this.histMax) { this.posHist.push(p); if (this.posHist.length > this.histMax + 1) this.posHist.shift(); }
    s.reward.forEach((t) => {
      let r = 0;
      switch (t.type) {
        case 'alive': r = 1; break;
        case 'forward_vel': {
          let fv = v[0] * ax + v[1] * ay;
          const W = t.window && t.window > 0 ? Math.max(1, Math.round(t.window / dt)) : 0;
          if (W && this.posHist.length > 1) {
            const k = Math.min(W, this.posHist.length - 1), q = this.posHist[this.posHist.length - 1 - k];
            fv = ((p[0] - q[0]) * ax + (p[1] - q[1]) * ay) / (k * dt);
          }
          const tg = t.target ?? 0, sg = t.sigma && t.sigma > 0 ? t.sigma : 0.25;
          r = tg > 0 ? Math.exp(-(((fv - tg) / sg) ** 2)) : fv;
          break;
        }
        case 'lateral_vel': { const lv = -v[0] * ay + v[1] * ax; r = -lv * lv; break; }
        case 'vertical_vel': r = -v[2] * v[2]; break;
        case 'upright': r = cosTilt; break;
        case 'height': { const e = p[2] - (t.target ?? 0); r = -e * e; break; }
        case 'yaw_rate': { const w = wrapPi(this.yawOf() - this.prevYaw) / dt; r = -w * w; break; }
        case 'pose': for (let i = 0; i < this.jQ.length; i++) { const e = d.qpos[this.jQ[i]] - this.qRef[i]; r -= e * e; } break;
        case 'action_l2': for (let k = 0; k < this.actDim; k++) r -= this.lastAction[k] ** 2; break;
        case 'action_rate': for (let k = 0; k < this.actDim; k++) r -= (this.lastAction[k] - this.prevAction[k]) ** 2; break;
        case 'joint_vel': for (let i = 0; i < this.jD.length; i++) r -= d.qvel[this.jD[i]] ** 2; break;
        case 'energy': for (let i = 0; i < m.nu; i++) r -= Math.abs(d.actuator_force[i] * d.actuator_velocity[i]); break;
        case 'reach': {
          const e = this.effector();
          const dist = Math.hypot(e[0] - this.target[0], e[1] - this.target[1], e[2] - this.target[2]);
          r = t.sigma && t.sigma > 0 ? Math.exp(-((dist / t.sigma) ** 2)) : -dist;
          break;
        }
        case 'feet_air_time': {
          if (!con) break;
          const T = t.target && t.target > 0 ? t.target : 0.25;
          for (let k = 0; k < con.length; k++) if (con[k] && !this.inContact[k]) r += Math.min(this.airTime[k], 2 * T) - T;
          break;
        }
        case 'gait': {
          if (!con) break;
          const T = t.target && t.target > 0 ? t.target : this.phasePeriod;
          const u = (this.steps * dt) / T;
          let ok = 0;
          for (let k = 0; k < con.length; k++) {
            const x = u + this.footOff[k], ph = x - Math.floor(x);
            if (con[k] === ph >= 0.5) ok++;
          }
          r = ok / con.length;
          break;
        }
      }
      const w = t.weight * r;
      terms[t.type] = (terms[t.type] ?? 0) + w;
      reward += w;
    });
    if (con) {
      for (let k = 0; k < con.length; k++) {
        if (con[k]) this.airTime[k] = 0; else this.airTime[k] += dt;
        this.inContact[k] = con[k];
      }
    }
    let terminated = false, reason = '';
    let bad = false;
    const q: Float64Array = d.qpos;
    for (let i = 0; i < q.length; i++) if (!isFinite(q[i])) { bad = true; break; }
    if (bad) { terminated = true; reason = '불안정(NaN)'; }
    else if (s.term.fall_height > 0 && b >= 0 && p[2] < s.term.fall_height) { terminated = true; reason = '넘어짐(높이)'; }
    else if (s.term.max_tilt > 0 && b >= 0 && Math.acos(Math.max(-1, Math.min(1, cosTilt))) * 180 / Math.PI > s.term.max_tilt) { terminated = true; reason = '기울어짐'; }
    if (terminated) { reward += s.term.penalty; if (s.term.penalty) terms.penalty = s.term.penalty; }
    if (bad) reward = s.term.penalty;
    const truncated = !terminated && this.steps >= this.maxSteps;
    if (truncated) reason = '시간 끝';
    this.ret += reward;
    return { reward, terms, terminated, truncated, reason };
  }

  /** 밀기(랜덤화): 켜져 있고 주기가 되었으면 몸통 수평 속도에 무작위 값을 더함 */
  maybePush(): boolean {
    const s = this.spec.random;
    if (!this.pushEvery || s.push_v <= 0 || this.rootDof < 0 || this.steps === 0 || this.steps % this.pushEvery) return false;
    const d = this.data, r = this.rng;
    d.qvel[this.rootDof] += (2 * r() - 1) * s.push_v;
    d.qvel[this.rootDof + 1] += (2 * r() - 1) * s.push_v;
    return true;
  }

  /** Gym step: 행동 적용 → frame_skip 번 물리 → 보상·종료 → 다음 관측 */
  step(a: ArrayLike<number>, rand = true): StepInfo & { obs: Float64Array } {
    this.applyAction(a);
    for (let i = 0; i < this.spec.frame_skip; i++) this.physicsStep();
    const info = this.evaluate();
    if (rand) this.maybePush();
    return { ...info, obs: this.observe() };
  }

  dispose() {
    this.restoreModel();
    if (this.ownsData) { try { this.data.delete(); } catch { /* ignore */ } }
  }
}

/** 관측 벡터 각 칸의 이름 (UI·내보내기용) */
export function obsLabels(m: any, spec: RlSpec): string[] {
  const out: string[] = [];
  const js = rlJoints(m).map((j) => objName(m, 'name_jntadr', j));
  const acts = spec.action.actuators;
  for (const o of spec.obs) {
    switch (o.type) {
      case 'joint_pos': js.forEach((n) => out.push(`q:${n}`)); break;
      case 'joint_vel': js.forEach((n) => out.push(`qd:${n}`)); break;
      case 'body_height': out.push('height'); break;
      case 'body_gravity': out.push('grav.x', 'grav.y', 'grav.z'); break;
      case 'root_linvel': out.push('vel.x', 'vel.y', 'vel.z'); break;
      case 'root_angvel': out.push('angvel.x', 'angvel.y', 'angvel.z'); break;
      case 'last_action': acts.forEach((n) => out.push(`a:${n}`)); break;
      case 'phase': out.push('phase.sin', 'phase.cos'); break;
      case 'sensors': for (let i = 0; i < m.nsensordata; i++) out.push(`sensor[${i}]`); break;
      case 'target_delta': out.push('target.dx', 'target.dy', 'target.dz'); break;
    }
  }
  return out;
}

/** 검증용 기준 궤적: 노이즈·랜덤화 없이, 정해진 사인파 행동으로 n 스텝. Python 환경(check_env.py)이 같은 값을 내는지 비교 */
export function referenceRollout(env: RlEnv, n = 100) {
  const obs: number[][] = [], rew: number[] = [], act: number[][] = [], done: boolean[] = [];
  obs.push(Array.from(env.reset(false)));
  for (let t = 0; t < n; t++) {
    const a = Array.from({ length: env.actDim }, (_, k) => +(0.8 * Math.sin(0.35 * t + 1.3 * k)).toFixed(6));
    const r = env.step(a, false);
    act.push(a); rew.push(r.reward); obs.push(Array.from(r.obs)); done.push(r.terminated);
    if (r.terminated) break;
  }
  return { actions: act, rewards: rew, observations: obs, terminated: done };
}

/** 어떤 행동 함수로 에피소드 여러 번 (헤드리스) */
export function evaluatePolicy(env: RlEnv, act: (obs: Float64Array) => ArrayLike<number>, episodes: number) {
  const rets: number[] = [], lens: number[] = [], reasons: Record<string, number> = {};
  let steps = 0;
  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  for (let e = 0; e < episodes; e++) {
    let obs = env.reset(true);
    for (;;) {
      const r = env.step(act(obs));
      steps++;
      obs = r.obs;
      if (r.terminated || r.truncated) { reasons[r.reason] = (reasons[r.reason] ?? 0) + 1; break; }
    }
    rets.push(env.ret); lens.push(env.steps);
  }
  const ms = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const mr = mean(rets);
  const sd = Math.sqrt(mean(rets.map((x) => (x - mr) ** 2)));
  return { episodes, meanReturn: mr, stdReturn: sd, meanLen: mean(lens), reasons, steps, stepsPerSec: steps / Math.max(1e-6, ms / 1000) };
}
