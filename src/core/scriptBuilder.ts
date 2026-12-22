// 🧩 동작 만들기: 자세 타임라인 + 키보드 매핑을 컨트롤러 스크립트 코드로 바꾸고, 그 코드를 다시 읽어 들인다.
// 만든 코드는 일반 스크립트와 똑같이 실행된다(sim 도우미 사용). DOM·다른 모듈을 import 하지 않음: Node 검증 도구에서도 쓴다.

export type Ease = 'smooth' | 'linear' | 'step';
export interface Pose { name: string; move: number; hold: number; ease: Ease; v: number[] }
export type KeyMode = 'hold' | 'rate';
export interface KeyRow { key: string; act: number; mode: KeyMode; v: number }
export interface BuilderState {
  name: string;
  /** 제어할 액추에이터: 이름(있으면) 또는 번호. poses[].v, keys[].act 는 이 배열의 순서를 따른다 */
  acts: (string | number)[];
  poses: Pose[];
  loop: boolean;
  keys: KeyRow[];
  /** 키보드 '누르는 동안' 값이 따라가는 시간상수(초) */
  smooth: number;
}

export const EASE_LABEL: Record<Ease, string> = { smooth: '부드럽게', linear: '일정 속도', step: '바로' };
export const KEY_MODE_LABEL: Record<KeyMode, string> = { hold: '누르는 동안 +값', rate: '누르는 동안 초당 +값 (누적)' };
export const MARK = '// @builder 1';

const r4 = (x: number) => { const v = Math.round(x * 1e4) / 1e4; return Object.is(v, -0) ? 0 : v; };
const js = (x: unknown) => JSON.stringify(x);
const KEY_NAMES: Record<string, string> = { arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', shift: 'Shift', control: 'Ctrl', alt: 'Alt', enter: 'Enter', ' ': 'Space' };
export const keyLabel = (k: string) => KEY_NAMES[k] ?? (k.length === 1 ? k.toUpperCase() : k);

export function emptyState(acts: (string | number)[]): BuilderState {
  return { name: '내 동작', acts, poses: [], loop: true, keys: [], smooth: 0.15 };
}

/** 키 안내 문자열 (스크립트의 @keys 줄, 동작 버튼의 ⌨ 표시) */
export function keysText(s: BuilderState, actName: (a: string | number) => string = String): string {
  const by = new Map<string, string[]>();
  for (const k of s.keys) {
    if (!k.key) continue;
    const sign = k.v >= 0 ? '+' : '';
    const t = `${actName(s.acts[k.act])} ${sign}${r4(k.v)}${k.mode === 'rate' ? '/s' : ''}`;
    (by.get(k.key) ?? by.set(k.key, []).get(k.key)!).push(t);
  }
  return [...by].map(([k, a]) => `${keyLabel(k)}: ${a.join(', ')}`).join(' · ');
}

/** 상태 → 스크립트 코드 */
export function generate(s: BuilderState): string {
  const keys = s.keys.filter((k) => k.key && k.act >= 0 && k.act < s.acts.length);
  const desc = [`자세 ${s.poses.length}개${s.poses.length ? (s.loop ? ', 반복' : ', 한 번') : ''}`, keys.length ? `키 ${keys.length}개` : ''].filter(Boolean).join(' · ');
  const kt = keysText({ ...s, keys });
  const L: string[] = [];
  L.push(`// @name ${s.name.replace(/\n/g, ' ') || '내 동작'}`);
  L.push(`// @desc 🧩 동작 만들기 · ${desc}`);
  if (kt) L.push(`// @keys ${kt}`);
  L.push(MARK);
  L.push('// 플레이그라운드 → 🧩 동작 만들기 패널이 만든 코드입니다. 아래 상수(ACTS~SMOOTH)를 고쳐도 패널에서 다시 열 수 있습니다.');
  L.push('');
  L.push(`const ACTS = ${js(s.acts)};   // 제어할 액추에이터 (이름 또는 번호)`);
  L.push(`// 자세: v = ACTS 순서의 목표값, move = 앞 자세에서 옮겨 가는 시간(초), hold = 머무는 시간(초), ease = 'smooth' | 'linear' | 'step'`);
  L.push('const POSES = [');
  for (const p of s.poses) L.push(`  { name: ${js(p.name)}, move: ${r4(p.move)}, hold: ${r4(p.hold)}, ease: ${js(p.ease)}, v: ${js(p.v.map(r4))} },`);
  L.push('];');
  L.push(`const LOOP = ${s.loop};      // 마지막 자세 다음에 처음 자세로 돌아가 반복`);
  L.push(`// 키보드: act = ACTS 의 번호, mode 'hold' = 누르는 동안 v 를 더함, 'rate' = 누르는 동안 초당 v 씩 쌓임 (놓아도 유지)`);
  L.push('const KEYS = [');
  for (const k of keys) L.push(`  { key: ${js(k.key)}, act: ${k.act}, mode: ${js(k.mode)}, v: ${r4(k.v)} },   // ${String(s.acts[k.act]).replace(/\n/g, ' ')}`);
  L.push('];');
  L.push(`const SMOOTH = ${r4(Math.max(0.01, s.smooth))};   // 'hold' 키 값이 따라가는 시간상수(초)`);
  L.push(RUNTIME);
  return L.join('\n');
}

const RUNTIME = `
let start = null, last = 0;
const hold = ACTS.map(() => 0), acc = ACTS.map(() => 0);

function ease(k, e) { return e === 'step' ? 1 : e === 'linear' ? k : sim.smooth(k); }

// 시간 t 의 타임라인 값 (자세가 없으면 시작할 때의 값)
function timeline(t) {
  if (!POSES.length) return start;
  const cycle = POSES.reduce((a, p) => a + p.move + p.hold, 0);
  let n = 0, tt = t;
  if (LOOP && cycle > 0) { n = Math.floor(t / cycle); tt = t - n * cycle; }
  for (let i = 0; i < POSES.length; i++) {
    const p = POSES[i];
    const prev = i > 0 ? POSES[i - 1].v : n > 0 ? POSES[POSES.length - 1].v : start;
    if (tt < p.move) { const k = ease(tt / p.move, p.ease); return p.v.map((v, j) => prev[j] + (v - prev[j]) * k); }
    tt -= p.move;
    if (tt < p.hold) return p.v;
    tt -= p.hold;
  }
  return POSES[POSES.length - 1].v;
}

function control(model, data, t) {
  if (!start) start = ACTS.map((a) => sim.get(a));
  const dt = Math.max(0, t - last); last = t;
  const f = 1 - Math.exp(-dt / SMOOTH);
  const want = ACTS.map(() => 0);
  for (const k of KEYS) {
    if (!sim.key(k.key)) continue;
    if (k.mode === 'hold') want[k.act] += k.v; else acc[k.act] += k.v * dt;
  }
  const base = timeline(t);
  for (let j = 0; j < ACTS.length; j++) {
    hold[j] += (want[j] - hold[j]) * f;
    let v = base[j] + hold[j] + acc[j];
    const i = sim.act(ACTS[j]);
    if (model.actuator_ctrllimited[i]) {          // 범위 밖으로 쌓이지 않게
      const c = sim.clamp(v, sim.lo(i), sim.hi(i));
      acc[j] += c - v; v = c;
    }
    sim.set(i, v);
  }
}`;

/** 이 코드가 동작 만들기로 만든 것인지 */
export const isBuilderCode = (code: string) => code.includes(MARK);

/** 코드 → 상태. 코드 위쪽의 상수만 실행해서 읽는다(control 은 부르지 않음). 실패하면 throw */
export function parse(code: string): BuilderState {
  if (!isBuilderCode(code)) throw new Error('동작 만들기로 만든 스크립트가 아닙니다 (// @builder 1 줄이 없음)');
  const head = code.split(/^let start = null/m)[0];
  const stub = new Proxy({}, { get: () => () => 0 });
  const o = new Function('sim', `"use strict";\n${head}\n;return { ACTS, POSES, LOOP, KEYS, SMOOTH };`)(stub);
  const name = /^\s*\/\/\s*@name\s+(.+)$/m.exec(code)?.[1].trim() ?? '내 동작';
  const acts: (string | number)[] = Array.isArray(o.ACTS) ? o.ACTS.filter((a: unknown) => typeof a === 'string' || typeof a === 'number') : [];
  const n = acts.length;
  const num = (x: unknown, d: number) => (typeof x === 'number' && isFinite(x) ? x : d);
  const poses: Pose[] = (Array.isArray(o.POSES) ? o.POSES : []).map((p: any, i: number) => ({
    name: typeof p?.name === 'string' ? p.name : `자세 ${i + 1}`,
    move: Math.max(0, num(p?.move, 1)), hold: Math.max(0, num(p?.hold, 0)),
    ease: (['smooth', 'linear', 'step'] as const).includes(p?.ease) ? p.ease : 'smooth',
    v: Array.from({ length: n }, (_, j) => num(p?.v?.[j], 0)),
  }));
  const keys: KeyRow[] = (Array.isArray(o.KEYS) ? o.KEYS : [])
    .filter((k: any) => typeof k?.key === 'string' && Number.isInteger(k?.act) && k.act >= 0 && k.act < n)
    .map((k: any) => ({ key: k.key.toLowerCase(), act: k.act, mode: k.mode === 'rate' ? 'rate' : 'hold', v: num(k.v, 0) }));
  return { name, acts, poses, loop: o.LOOP !== false, keys, smooth: Math.max(0.01, num(o.SMOOTH, 0.15)) };
}

/**
 * 다른 액추에이터 목록(지금 모델)에 맞춰 상태를 옮긴다: 이름으로 짝짓고, 없는 액추에이터의 값은 버리며
 * 새로 생긴 액추에이터는 fill(j) 값으로 채운다. dropped = 지금 모델에 없는 액추에이터 수
 */
export function remap(s: BuilderState, acts: (string | number)[], fill: (j: number) => number): { state: BuilderState; dropped: number } {
  const from = acts.map((a) => s.acts.findIndex((b) => b === a));
  const dropped = s.acts.filter((a) => !acts.includes(a)).length;
  const poses = s.poses.map((p) => ({ ...p, v: from.map((k, j) => (k >= 0 ? p.v[k] : fill(j))) }));
  const keys = s.keys.map((k) => ({ ...k, act: from.indexOf(k.act) })).filter((k) => k.act >= 0);
  return { state: { ...s, acts, poses, keys }, dropped };
}

/** 시간 t 에 타임라인이 몇 번째 자세 구간에 있는지 (UI 표시용, 자세가 없으면 -1) */
export function poseAt(s: BuilderState, t: number): number {
  const P = s.poses;
  if (!P.length) return -1;
  const cycle = P.reduce((a, p) => a + p.move + p.hold, 0);
  let tt = s.loop && cycle > 0 ? t % cycle : t;
  for (let i = 0; i < P.length; i++) { tt -= P[i].move + P[i].hold; if (tt < 0) return i; }
  return P.length - 1;
}

/**
 * AI 가 낸 JSON({name, loop, smooth, poses, keys}) → 상태. acts 는 지금 모델의 액추에이터 목록(순서 그대로).
 * 형식이 틀리면 무엇이 틀렸는지 알려 주는 오류를 throw (AI 에게 다시 보내 고치게 함)
 */
export function fromJson(o: any, acts: (string | number)[]): BuilderState {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('JSON 최상위는 { name, loop, smooth, poses, keys } 객체여야 합니다');
  const n = acts.length, errs: string[] = [];
  const isNum = (x: unknown): x is number => typeof x === 'number' && isFinite(x);
  const poses: Pose[] = [];
  (Array.isArray(o.poses) ? o.poses : []).forEach((p: any, i: number) => {
    const at = `poses[${i}]`;
    if (!Array.isArray(p?.v) || p.v.length !== n) { errs.push(`${at}.v 는 길이 ${n}(액추에이터 수)인 숫자 배열이어야 합니다 (지금 ${Array.isArray(p?.v) ? p.v.length : '없음'})`); return; }
    if (!p.v.every(isNum)) { errs.push(`${at}.v 에 숫자가 아닌 값이 있습니다`); return; }
    if (p.move != null && !(isNum(p.move) && p.move >= 0)) errs.push(`${at}.move 는 0 이상의 숫자여야 합니다`);
    if (p.hold != null && !(isNum(p.hold) && p.hold >= 0)) errs.push(`${at}.hold 는 0 이상의 숫자여야 합니다`);
    poses.push({ name: typeof p.name === 'string' && p.name ? p.name : `자세 ${i + 1}`, move: isNum(p.move) ? Math.max(0, p.move) : 1, hold: isNum(p.hold) ? Math.max(0, p.hold) : 0.5,
      ease: (['smooth', 'linear', 'step'] as const).includes(p.ease) ? p.ease : 'smooth', v: p.v.slice() });
  });
  const keys: KeyRow[] = [];
  (Array.isArray(o.keys) ? o.keys : []).forEach((k: any, i: number) => {
    const at = `keys[${i}]`;
    if (typeof k?.key !== 'string' || !k.key) { errs.push(`${at}.key 는 키 이름 문자열이어야 합니다`); return; }
    if (!Number.isInteger(k.act) || k.act < 0 || k.act >= n) { errs.push(`${at}.act 는 0~${n - 1} 사이 액추에이터 번호여야 합니다`); return; }
    if (!isNum(k.v)) { errs.push(`${at}.v 는 숫자여야 합니다`); return; }
    keys.push({ key: k.key.toLowerCase(), act: k.act, mode: k.mode === 'rate' ? 'rate' : 'hold', v: k.v });
  });
  if (!poses.length && !keys.length && !errs.length) errs.push('poses 와 keys 가 모두 비어 있습니다');
  if (errs.length) throw new Error(errs.slice(0, 6).join('\n'));
  return { name: typeof o.name === 'string' && o.name.trim() ? o.name.trim() : '내 동작', acts, poses, loop: o.loop !== false, keys, smooth: isNum(o.smooth) && o.smooth > 0 ? o.smooth : 0.15 };
}
