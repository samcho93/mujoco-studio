// 컨트롤러 스크립트 실행기 — 플레이그라운드의 스크립트 탭, 모델 동작 버튼, 내 스크립트(scripts/*.js)가 함께 사용.
// 스크립트는 `function control(model, data, t)` 를 정의하고, 전역 `sim` 도우미(아래 makeSim)를 쓸 수 있다.
// (DOM·다른 모듈을 import 하지 않음: Node 검증 도구에서도 그대로 불러 쓴다)

export type ControlFn = (model: any, data: any, t: number) => void;

// ---- 키보드 상태 (입력창에 포커스가 있으면 무시) ----
const keyState: Record<string, boolean> = {};
let keysInstalled = false;
let keyUsed = false;
function installKeys() {
  if (keysInstalled || typeof window === 'undefined') return;
  keysInstalled = true;
  const typing = (e: KeyboardEvent) => { const t = (e.target as HTMLElement)?.tagName; return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT'; };
  window.addEventListener('keydown', (e) => { if (typing(e)) return; keyState[e.key.toLowerCase()] = true; if (e.key === 'Shift') keyState.shift = true; keyUsed = true; });
  window.addEventListener('keyup', (e) => { keyState[e.key.toLowerCase()] = false; if (e.key === 'Shift') keyState.shift = false; });
  window.addEventListener('blur', () => { for (const k in keyState) keyState[k] = false; });
}

export interface SimHelpers {
  [k: string]: any;
}

/** 이름 → 인덱스 조회용 (mj_name2id 없이 names 버퍼에서 직접) */
const utf8 = new TextDecoder();
function nameAt(m: any, adr: number): string {
  const n: Int8Array = m.names;
  let e = adr;
  while (e < n.length && n[e] !== 0) e++;
  return utf8.decode(new Uint8Array(n.buffer, n.byteOffset + adr, e - adr));
}

export function makeSim(m: any, log: (msg: string) => void = () => {}) {
  installKeys();
  const cache = new Map<string, number>();
  const lookup = (kind: string, cnt: number, adrArr: any, name: string | number): number => {
    if (typeof name === 'number') return name;
    const ck = kind + ':' + name;
    let i = cache.get(ck);
    if (i === undefined) {
      i = -1;
      for (let k = 0; k < cnt; k++) if (nameAt(m, adrArr[k]) === name) { i = k; break; }
      cache.set(ck, i);
    }
    if (i < 0) throw new Error(`${kind} '${name}' 을(를) 찾을 수 없습니다`);
    return i;
  };
  const has = (kind: string, cnt: number, adrArr: any, name: string) => { try { lookup(kind, cnt, adrArr, name); return true; } catch { return false; } };
  let data: any = null;
  const sim = {
    /** 현재 MjData (control 호출마다 갱신) */
    get data() { return data; },
    model: m,
    dt: m.opt.timestep,
    // ---- 액추에이터 ----
    act: (name: string | number) => lookup('actuator', m.nu, m.name_actuatoradr, name),
    hasAct: (name: string) => has('actuator', m.nu, m.name_actuatoradr, name),
    lo: (name: string | number) => m.actuator_ctrlrange[2 * sim.act(name)],
    hi: (name: string | number) => m.actuator_ctrlrange[2 * sim.act(name) + 1],
    /** 제어 입력 쓰기 (ctrlrange 안으로 자름) */
    set(name: string | number, v: number) {
      const i = sim.act(name);
      if (m.actuator_ctrllimited[i]) v = Math.max(m.actuator_ctrlrange[2 * i], Math.min(m.actuator_ctrlrange[2 * i + 1], v));
      data.ctrl[i] = v;
    },
    get: (name: string | number) => data.ctrl[sim.act(name)],
    /** 0..1 비율로 쓰기: 0 = ctrlrange 최소, 1 = 최대 */
    setFrac(name: string | number, f: number) { const i = sim.act(name); sim.set(i, m.actuator_ctrlrange[2 * i] + (m.actuator_ctrlrange[2 * i + 1] - m.actuator_ctrlrange[2 * i]) * f); },
    // ---- 관절 ----
    joint: (name: string | number) => lookup('joint', m.njnt, m.name_jntadr, name),
    qpos: (name: string | number) => data.qpos[m.jnt_qposadr[sim.joint(name)]],
    qvel: (name: string | number) => data.qvel[m.jnt_dofadr[sim.joint(name)]],
    // ---- 센서 ----
    sensorId: (name: string | number) => lookup('sensor', m.nsensor, m.name_sensoradr, name),
    sensor: (name: string | number) => data.sensordata[m.sensor_adr[sim.sensorId(name)]],
    sensorv(name: string | number): number[] { const s = sim.sensorId(name), a = m.sensor_adr[s]; return Array.from(data.sensordata.subarray(a, a + m.sensor_dim[s]) as Float64Array); },
    // ---- 바디 ----
    body: (name: string | number) => lookup('body', m.nbody, m.name_bodyadr, name),
    pos(name: string | number): number[] { const b = sim.body(name); return [data.xpos[3 * b], data.xpos[3 * b + 1], data.xpos[3 * b + 2]]; },
    /** 월드 좌표 점 p 를 바디 좌표계로 변환 */
    local(name: string | number, p: number[]): number[] {
      const b = sim.body(name), x = data.xmat, o = 3 * b, r = 9 * b;
      const d0 = p[0] - data.xpos[o], d1 = p[1] - data.xpos[o + 1], d2 = p[2] - data.xpos[o + 2];
      return [x[r] * d0 + x[r + 3] * d1 + x[r + 6] * d2, x[r + 1] * d0 + x[r + 4] * d1 + x[r + 7] * d2, x[r + 2] * d0 + x[r + 5] * d1 + x[r + 8] * d2];
    },
    /** 바디의 속도 [vx, vy, vz] (월드 기준, 바디 원점) — 최상위 free 바디에 쓰기 좋음 */
    vel(name: string | number): number[] {
      const b = sim.body(name);
      for (let j = 0; j < m.njnt; j++) if (m.jnt_bodyid[j] === b && m.jnt_type[j] === 0) { const v = m.jnt_dofadr[j]; return [data.qvel[v], data.qvel[v + 1], data.qvel[v + 2]]; }
      return [0, 0, 0];
    },
    /** 바디의 수평 방향각(rad, +x 기준 반시계) */
    yaw(name: string | number): number { const b = sim.body(name), x = data.xmat; return Math.atan2(x[9 * b + 3], x[9 * b]); },
    // ---- 키보드 ----
    key: (k: string) => !!keyState[k.toLowerCase()],
    /** 이 스크립트가 시작된 뒤 키보드를 누른 적이 있는지 (데모 → 키보드 조종 전환용) */
    get keyUsed() { return keyUsed; },
    // ---- 수학 도우미 ----
    clamp: (x: number, a: number, b: number) => Math.max(a, Math.min(b, x)),
    lerp: (a: number, b: number, k: number) => a + (b - a) * k,
    smooth: (x: number) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); },
    wrap: (a: number) => Math.atan2(Math.sin(a), Math.cos(a)),
    /** 순서표: [{dur, ...}] 에서 시간 t 의 구간과 구간 안 시간 */
    plan<T extends { dur: number }>(t: number, steps: T[], loop = true): T & { tt: number; k: number; index: number } {
      const total = steps.reduce((a, s) => a + s.dur, 0);
      let tt = loop ? t % total : Math.min(t, total - 1e-9), i = 0;
      while (i < steps.length - 1 && tt >= steps[i].dur) { tt -= steps[i].dur; i++; }
      return { ...steps[i], tt, k: tt / steps[i].dur, index: i };
    },
    log: (...a: any[]) => log(a.map((x) => (typeof x === 'number' ? (Number.isInteger(x) ? String(x) : x.toFixed(3)) : typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ')),
    _setData(d: any) { data = d; },
  };
  return sim;
}

/**
 * 스크립트 코드를 실행 가능한 control 함수로 만든다.
 * - `sim` 도우미가 전역으로 주어진다.
 * - 시뮬레이션이 리셋되면(t 가 줄어들면) 스크립트를 처음부터 다시 만들어 변수 상태도 초기화된다.
 * - 오류는 throw (메시지에 줄 번호를 붙여 줌)
 */
export function compileControl(code: string, model: any, log?: (msg: string) => void): ControlFn {
  const build = () => {
    keyUsed = false;
    const sim = makeSim(model, log);
    let f: any;
    try {
      f = new Function('sim', `"use strict";\n${code}\n;return typeof control === 'function' ? control : null;`)(sim);
    } catch (e: any) {
      if (e instanceof SyntaxError) { const l = syntaxLine(code); const ne = new Error(l ? `${e.message} (${l}번째 줄)` : e.message); (ne as any).line = l; throw ne; }
      throw withLine(e);
    }
    if (!f) throw new Error('control(model, data, t) 함수를 찾을 수 없습니다');
    return { f: f as ControlFn, sim };
  };
  let cur = build();
  let lastT = -Infinity;
  return (m, d, t) => {
    if (t < lastT - 1e-9) cur = build();
    lastT = t;
    cur.sim._setData(d);
    try { cur.f(m, d, t); } catch (e: any) { throw withLine(e); }
  };
}

/** 문법만 검사 (에디터용). 오류 메시지 또는 null */
export function checkSyntax(code: string): { msg: string; line?: number } | null {
  try { new Function('sim', `"use strict";\n${code}\n;return typeof control === 'function' ? control : null;`); }
  catch (e: any) {
    const w = withLine(e);
    let line = (w as any).line as number | undefined;
    if (!line && e instanceof SyntaxError) line = syntaxLine(code);
    return { msg: line && !(w as any).line ? `${w.message} (${line}번째 줄)` : w.message, line };
  }
  if (!/function\s+control\s*\(|control\s*=\s*(function|\()/.test(code)) return { msg: 'control(model, data, t) 함수를 정의하세요' };
  return null;
}

/** 문법 오류 줄 찾기: 앞에서부터 n 줄만 잘라 파싱했을 때 전체 코드와 같은 오류가 처음 나는 n (근사값) */
function syntaxLine(code: string): number | undefined {
  let full = '';
  try { new Function(code); return undefined; } catch (e: any) { full = String(e?.message); }
  const lines = code.split('\n');
  for (let n = 1; n <= lines.length; n++) {
    try { new Function(lines.slice(0, n).join('\n')); }
    catch (e: any) { if (String(e?.message) === full) return n; }
  }
  return undefined;
}

function withLine(e: any): Error {
  if (!(e instanceof Error)) return new Error(String(e));
  if ((e as any).line || e instanceof SyntaxError) return e;   // 문법 오류의 스택에는 본문 줄 번호가 없음 → syntaxLine 사용
  // new Function 안의 줄 번호: "<anonymous>:L:C" — 앞에 붙인 3줄(함수 머리 2줄 + "use strict")을 뺀다
  const m = /<anonymous>:(\d+):(\d+)/.exec(e.stack || '');
  if (m) {
    const line = +m[1] - 3;
    if (line > 0) { const ne = new Error(`${e.message} (${line}번째 줄)`); (ne as any).line = line; return ne; }
  }
  return e;
}

/** 스크립트 머리 주석에서 메타데이터 읽기: // @name 이름, // @desc 설명, // @keys 키 안내 */
export function scriptMeta(code: string, fallback: string) {
  const g = (k: string) => new RegExp(`^\\s*//\\s*@${k}\\s+(.+)$`, 'm').exec(code)?.[1].trim();
  return { name: g('name') ?? fallback, desc: g('desc') ?? '', keys: g('keys') ?? '' };
}
