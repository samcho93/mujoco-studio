import type { Page } from '../main';
import { h, clear, panel, fmt, helpBtn, toast, checkbox, num, select, prompt as promptDlg, dragSplit } from '../ui/dom';
import { SimView } from '../ui/simview';
import { workspace } from '../core/workspace';
import { compileWorkspace, errorBanner } from './common';
import { Names, MjModel, MjData, INTEGRATORS, JNT_NAMES } from '../core/mujoco';
import { LiveChart } from '../ui/chart';
import { CodeEditor } from '../ui/codeEditor';
import { NEW_SCRIPT } from '../data/starters';
import { download } from '../core/files';
import { setThumbProvider } from '../core/actions';
import { thumb } from './viewer';
import { compileControl, scriptMeta } from '../core/scriptRuntime';
import { motionsFor, type Motion } from '../data/motions';
import { go } from '../core/actions';

/** 내 스크립트: 워크스페이스의 scripts/*.js (MJCF 에디터에서 만들고 편집) */
export const isScriptPath = (p: string) => /\.js$/i.test(p);

const SCRIPT_TEMPLATES: Record<string, { label: string; code: string }> = {
  sine: {
    label: '사인파 입력',
    code: `// 모든 액추에이터에 서로 다른 위상의 사인파를 입력합니다.
function control(model, data, t) {
  const amp = 0.5, freq = 0.5; // 진폭, 주파수(Hz)
  for (let i = 0; i < model.nu; i++) {
    const lo = model.actuator_ctrlrange[2 * i], hi = model.actuator_ctrlrange[2 * i + 1];
    const mid = (lo + hi) / 2, half = (hi - lo) / 2 || 1;
    data.ctrl[i] = mid + amp * half * Math.sin(2 * Math.PI * freq * t + i);
  }
}`,
  },
  sim_named: {
    label: 'sim 도우미: 이름으로 제어',
    code: `// sim 도우미로 액추에이터·관절·센서를 번호 대신 이름으로 다룹니다.
// 아래 이름은 예시입니다. 제어 탭의 슬라이더 옆 이름을 보고 바꾸세요.
function control(model, data, t) {
  const name = 'shoulder';                 // ← 액추에이터 이름
  if (!sim.hasAct(name)) { if (t < 0.01) sim.log("'" + name + "' 액추에이터가 없습니다"); return; }
  const lo = sim.lo(name), hi = sim.hi(name);
  sim.set(name, (lo + hi) / 2 + (hi - lo) / 4 * Math.sin(2 * Math.PI * t / 3));
  if (Math.floor(t) !== Math.floor(t - sim.dt)) sim.log('t=' + Math.floor(t), name + ' =', sim.get(name));
}`,
  },
  sim_plan: {
    label: 'sim 도우미: 순서표(plan)',
    code: `// 시간 순서표: 구간마다 목표값을 정하고 부드럽게 옮겨 갑니다.
// sim.plan(t, 단계들) → 지금 단계 { ...단계, tt(단계 안 시간), k(0..1), index }
const STEPS = [
  { dur: 2, v: 0.0 },
  { dur: 2, v: 1.0 },
  { dur: 2, v: -1.0 },
];
function control(model, data, t) {
  const s = sim.plan(t, STEPS);
  for (let i = 0; i < model.nu; i++) {
    const lo = model.actuator_ctrlrange[2 * i], hi = model.actuator_ctrlrange[2 * i + 1];
    data.ctrl[i] = (lo + hi) / 2 + (hi - lo) / 2 * s.v * sim.smooth(s.k * 3);
  }
}`,
  },
  sim_keys: {
    label: 'sim 도우미: 키보드 조종',
    code: `// 키보드로 첫 두 액추에이터를 조종합니다 (3D 뷰를 한 번 클릭한 뒤 W/S, A/D).
let a = 0, b = 0, last = 0;
function control(model, data, t) {
  const dt = t - last; last = t;
  const k = 1 - Math.exp(-dt / 0.2);           // 부드럽게 따라가기
  a += ((sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0) - a) * k;
  b += ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0) - b) * k;
  if (model.nu > 0) sim.setFrac(0, 0.5 + 0.5 * a);
  if (model.nu > 1) sim.setFrac(1, 0.5 + 0.5 * b);
}`,
  },
  pd: {
    label: 'PD 제어 (목표 각도)',
    code: `// motor 액추에이터가 연결된 관절을 목표 위치로 PD 제어합니다.
// (position 액추에이터라면 data.ctrl에 목표값을 바로 넣으면 됩니다)
const target = 0.8;     // 목표 관절값 [rad 또는 m]
const kp = 30, kd = 3;  // 게인
function control(model, data, t) {
  for (let i = 0; i < model.nu; i++) {
    const j = model.actuator_trnid[2 * i];          // 액추에이터 i가 구동하는 관절 id
    const q = data.qpos[model.jnt_qposadr[j]];      // 관절 위치
    const v = data.qvel[model.jnt_dofadr[j]];       // 관절 속도
    data.ctrl[i] = kp * (target - q) - kd * v;
  }
}`,
  },
  bang: {
    label: '뱅뱅 (2초 주기)',
    code: `// 2초마다 최대/최소 입력을 번갈아 줍니다.
function control(model, data, t) {
  const on = Math.floor(t / 2) % 2 === 0;
  for (let i = 0; i < model.nu; i++) {
    data.ctrl[i] = on ? model.actuator_ctrlrange[2 * i + 1] : model.actuator_ctrlrange[2 * i];
  }
}`,
  },
  sensor: {
    label: '센서 읽기 + 로그',
    code: `// 센서 값을 읽어 제어에 사용하는 예시. console.log는 브라우저 개발자도구(F12)에 표시됩니다.
let last = 0;
function control(model, data, t) {
  if (model.nsensor > 0 && t - last > 0.5) {
    last = t;
    console.log('t=' + t.toFixed(2), 'sensor0 =', data.sensordata[0]);
  }
  // 예: 첫 센서 값이 양수면 첫 액추에이터를 음의 방향으로
  if (model.nu > 0 && model.nsensor > 0) data.ctrl[0] = -Math.sign(data.sensordata[0]) * 0.5;
}`,
  },
};

export const playgroundPage: Page = {
  id: 'playground', title: '플레이그라운드', icon: '🎮', help: 'playground', desc: '실시간 물리 시뮬레이션과 제어 실험',
  mount(el) {
    const center = h('div', { class: 'center' });
    const msg = h('div', { class: 'msg-host' });
    const transport = h('div', { class: 'transport' });
    const tabsHead = h('div', { class: 'tabs' });
    const tabsBody = h('div', { class: 'tab-body' });
    const right = h('div', { class: 'side right wide' }, tabsHead, tabsBody);
    const split = h('div', { class: 'split-v', tip: '드래그해서 오른쪽 패널 너비 조절 · 더블클릭하면 기본 너비' });
    el.append(h('div', { class: 'two-col' }, h('div', { class: 'center-col' }, msg, transport, center), split, right));
    let sideW = parseFloat(localStorage.getItem('pgSideW') || '') || 0;
    const applySideW = () => { if (sideW) { sideW = Math.max(260, Math.min(window.innerWidth * 0.7, sideW)); right.style.width = `${sideW}px`; } else right.style.width = ''; };
    applySideW();
    dragSplit(split, (dx) => { sideW = (sideW || right.getBoundingClientRect().width) - dx; applySideW(); }, () => localStorage.setItem('pgSideW', String(Math.round(sideW))));
    split.ondblclick = () => { sideW = 0; applySideW(); localStorage.removeItem('pgSideW'); };
    const view = new SimView(center, { physics: true, perturb: true, helpId: 'view-controls' });
    setThumbProvider(() => thumb(view));
    view.onUnstable = (m) => { toast(m, 'error', 6000); syncTransport(); };

    let model: MjModel | null = null;
    let names: Names;
    let ctrlSliders: { inp: HTMLInputElement; val: HTMLElement }[] = [];
    let script: ((m: MjModel, d: MjData, t: number) => void) | null = null;
    /** 실행 중인 스크립트: 모델을 다시 불러오면 같은 코드로 다시 만든다 */
    let active: { code: string; label: string; kind: 'motion' | 'mine' | 'tab'; id: string } | null = null;
    let motionLog: string[] = [];
    let motionUI: { refresh: () => void; log: () => void } | null = null;
    let scriptErr: HTMLElement;
    let chart: LiveChart;
    let signals: { label: string; get: (d: MjData) => number }[] = [];
    let chosen = new Set<number>();
    let recording: number[][] | null = null;
    let recEvery = 5, recCount = 0;
    let recInfo: HTMLElement;
    let stateEls: { el: HTMLElement; get: (d: MjData) => string }[] = [];
    let activeTab = 'ctrl';

    // ---------- transport ----------
    const playBtn = h('button', { class: 'btn primary', tip: '재생 / 일시정지 (Space)' }, '▶ 재생');
    const syncTransport = () => { playBtn.textContent = view.running ? '⏸ 일시정지' : '▶ 재생'; playBtn.classList.toggle('primary', !view.running); };
    playBtn.onclick = () => { view.running = !view.running; syncTransport(); };
    const speedSel = select(['0.1', '0.25', '0.5', '1', '2', '4'].map((v) => ({ value: v, label: v + 'x' })), '1', (v) => (view.speed = parseFloat(v)));
    transport.append(
      playBtn,
      h('button', { class: 'btn', tip: '한 스텝 진행 (→, 일시정지 상태에서)', onclick: () => { view.running = false; syncTransport(); view.stepOnce(); } }, '⏭ 스텝'),
      h('button', { class: 'btn', tip: '초기 상태로 리셋 (Backspace) — 키프레임이 있으면 첫 키프레임으로', onclick: () => doReset() }, '↺ 리셋'),
      h('span', { class: 'tb-lbl', tip: '시뮬레이션 속도 배율 (실시간 대비)' }, '속도'), speedSel,
      h('div', { class: 'grow' }),
      h('span', { class: 'muted small' }, 'Ctrl+드래그: 바디 끌기'),
      helpBtn('playground'));

    const doReset = () => {
      view.reset();
      chart?.clear();
      syncCtrl(true);
    };

    // ---------- tabs ----------
    const TABS: [string, string, () => HTMLElement][] = [
      ['ctrl', '제어', () => buildCtrl()],
      ['state', '상태', () => buildState()],
      ['opt', '물리 옵션', () => buildOpt()],
      ['plot', '그래프', () => buildPlot()],
      ['script', '스크립트', () => buildScript()],
      ['rec', '기록', () => buildRec()],
    ];
    const tabCache = new Map<string, HTMLElement>();
    const showTab = (id: string) => {
      activeTab = id;
      for (const b of Array.from(tabsHead.children)) b.classList.toggle('active', (b as HTMLElement).dataset.tab === id);
      clear(tabsBody);
      let c = tabCache.get(id);
      if (!c) { c = TABS.find((t) => t[0] === id)![2](); tabCache.set(id, c); }
      tabsBody.appendChild(c);
    };
    for (const [id, label] of TABS) tabsHead.appendChild(h('button', { class: 'tab', 'data-tab': id, onclick: () => showTab(id) }, label));

    // ---------- control ----------
    const buildCtrl = () => {
      const m = model!;
      const box = h('div');
      ctrlSliders = [];
      box.appendChild(buildMotions());
      if (!m.nu) box.appendChild(panel('액추에이터', 'concept-actuators', h('p', { class: 'muted' }, '이 모델에는 액추에이터가 없습니다. Ctrl+드래그로 바디를 끌거나, MJCF 에디터에서 <actuator>를 추가해 보세요.')));
      else {
        const grid = h('div', { class: 'slider-grid' });
        for (let i = 0; i < m.nu; i++) {
          const limited = m.actuator_ctrllimited[i];
          const lo = limited ? m.actuator_ctrlrange[2 * i] : -1, hi = limited ? m.actuator_ctrlrange[2 * i + 1] : 1;
          const inp = h('input', { type: 'range', min: String(lo), max: String(hi), step: String((hi - lo) / 400), value: String(view.data!.ctrl[i]) }) as HTMLInputElement;
          const val = h('span', { class: 'sv' }, fmt(view.data!.ctrl[i]));
          inp.oninput = () => { if (!script) view.data!.ctrl[i] = parseFloat(inp.value); val.textContent = fmt(+inp.value); };
          inp.ondblclick = () => { inp.value = '0'; inp.dispatchEvent(new Event('input')); };
          ctrlSliders.push({ inp, val });
          grid.appendChild(h('div', { class: 'slider-row', tip: `ctrlrange ${fmt(lo)} ~ ${fmt(hi)}${limited ? '' : ' (제한 없음: ±1 표시)'} · 더블클릭하면 0` }, h('label', null, names.actuator(i)), inp, val));
        }
        box.appendChild(panel(`액추에이터 (${m.nu})`, 'concept-actuators', grid,
          h('div', { class: 'row gap' }, h('button', { class: 'btn small', onclick: () => { view.data!.ctrl.fill(0); syncCtrl(true); } }, '모두 0으로'),
            h('span', { class: 'muted small' }, '스크립트가 실행 중이면 슬라이더는 값 표시만 합니다'))));
      }
      if (m.nkey) {
        const keys = h('div', { class: 'row gap wrap' });
        for (let k = 0; k < m.nkey; k++) keys.appendChild(h('button', { class: 'btn small', onclick: () => { view.resetToKey(k); syncCtrl(true); } }, '🔑 ' + names.key(k)));
        box.appendChild(panel('키프레임', 'concept-mjcf-structure', keys));
      }
      box.appendChild(panel('마우스로 힘 가하기', 'view-controls', h('p', { class: 'small' }, h('b', null, 'Ctrl + 왼쪽 드래그'), '로 바디를 잡아당길 수 있습니다. 노란 선이 가해지는 스프링 힘을 나타냅니다. 바디를 클릭하면 선택(하이라이트)됩니다.')));
      return box;
    };
    // ---------- 동작 (모델별 내장 동작 + 내 스크립트) ----------
    const startScript = (code: string, label: string, kind: 'motion' | 'mine' | 'tab', id: string, reset = true): boolean => {
      try {
        if (reset) { view.reset(); chart?.clear(); }
        motionLog = [];
        script = compileControl(code, model!, (msg) => { motionLog.push(msg); if (motionLog.length > 60) motionLog.shift(); motionUI?.log(); });
        active = { code, label, kind, id };
        if (kind !== 'tab') showInTab(code, (kind === 'motion' ? '🎬 동작: ' : '📜 내 스크립트: ') + label, true);
        if (!view.running) { view.running = true; syncTransport(); }
        motionUI?.refresh(); syncScriptTab();
        return true;
      } catch (e: any) {
        script = null; active = null;
        toast(`${label}: ${e.message}`, 'error', 5000);
        motionUI?.refresh(); syncScriptTab();
        return false;
      }
    };
    const stopScript = () => {
      script = null; active = null;
      const m = model, d = view.data;
      if (m && d) {                                  // 제어 입력을 키프레임 값(없으면 0)으로 되돌림
        for (let i = 0; i < m.nu; i++) d.ctrl[i] = m.nkey ? m.key_ctrl[i] : 0;
      }
      syncCtrl(true); motionUI?.refresh(); syncScriptTab();
    };
    let syncScriptTab = () => {};
    // ---------- 스크립트 탭 내용: 모델마다 따로, 선택한 동작을 따라감 ----------
    const curMotions = (): Motion[] => (model ? motionsFor(model, (i) => names.actuator(i), workspace.source) : []);
    const draftKey = () => workspace.source || 'ws:' + workspace.name;
    const readDrafts = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem('pgScripts') || '{}'); } catch { return {}; } };
    const writeDraft = (code: string | null) => {
      const d = readDrafts(), k = draftKey();
      delete d[k];
      if (code != null) d[k] = code;
      const ks = Object.keys(d); for (const x of ks.slice(0, Math.max(0, ks.length - 40))) delete d[x];   // 최근 40개 모델만
      try { localStorage.setItem('pgScripts', JSON.stringify(d)); } catch { /* 용량 초과 무시 */ }
    };
    /** 스크립트 탭을 열 때 보여 줄 코드: 실행 중인 동작 > 이 모델에서 직접 고친 코드 > 이 모델의 첫 동작 > 이 모델용 시작 코드 */
    const defaultTab = (): { code: string; label: string } => {
      if (active) return { code: active.code, label: active.kind === 'tab' ? '✏ 직접 작성 (실행 중)' : (active.kind === 'motion' ? '🎬 동작: ' : '📜 내 스크립트: ') + active.label };
      const dr = readDrafts()[draftKey()];
      if (dr) return { code: dr, label: '✏ 이 모델에서 직접 고친 스크립트' };
      const mo = curMotions()[0];
      if (mo) return { code: mo.code, label: '🎬 동작: ' + mo.name + ' (이 모델의 첫 동작)' };
      return { code: NEW_SCRIPT(model ? Array.from({ length: model.nu }, (_, i) => names.actuator(i)) : []), label: '📄 이 모델용 시작 코드' };
    };
    let tabEd: CodeEditor | null = null, tabSrc: HTMLElement | null = null;
    /** 스크립트 탭에 코드를 띄움 (탭이 아직 안 만들어졌으면 만들 때 defaultTab 이 같은 코드를 고름) */
    const showInTab = (code: string, label: string, fromMotion = false) => {
      if (fromMotion) writeDraft(null);              // 동작을 고르면 그 동작이 탭의 기준이 됨
      if (tabEd) { tabEd.value = code; tabEd.setError(-1); }
      if (tabSrc) tabSrc.textContent = label;
    };
    const myScripts = () => [...workspace.files.keys()].filter(isScriptPath).sort().map((p) => ({ path: p, code: workspace.readText(p), ...scriptMeta(workspace.readText(p), p.replace(/^.*\//, '').replace(/\.js$/i, '')) }));
    const buildMotions = () => {
      const m = model!;
      const motions: Motion[] = motionsFor(m, (i) => names.actuator(i), workspace.source);
      const list = h('div', { class: 'motion-grid' });
      const mine = h('div', { class: 'motion-grid' });
      const status = h('div', { class: 'motion-status' });
      const logEl = h('pre', { class: 'motion-log' });
      const btn = (label: string, desc: string, keys: string | undefined, kind: 'motion' | 'mine', id: string, code: () => string, extra?: HTMLElement) => {
        const b = h('button', { class: 'motion-btn', 'data-id': kind + ':' + id, tip: desc + (keys ? `\n⌨ ${keys}` : '') },
          h('b', null, label), desc ? h('small', null, desc) : null, keys ? h('small', { class: 'keys' }, '⌨ ' + keys) : null);
        b.onclick = () => { if (active && active.kind === kind && active.id === id) stopScript(); else startScript(code(), label, kind, id); };
        return extra ? h('div', { class: 'motion-wrap' }, b, extra) : b;
      };
      for (const mo of motions) list.appendChild(btn(mo.name, mo.desc, mo.keys, 'motion', mo.id, () => mo.code));
      const renderMine = () => {
        clear(mine);
        for (const s of myScripts()) {
          const edit = h('button', { class: 'icon-btn small', tip: 'MJCF 에디터에서 편집', onclick: (e: MouseEvent) => { e.stopPropagation(); sessionStorage.setItem('edOpen', s.path); go('editor'); } }, '✎');
          mine.appendChild(btn(s.name, s.desc, s.keys, 'mine', s.path, () => workspace.readText(s.path), edit));
        }
        if (!mine.childElementCount) mine.appendChild(h('p', { class: 'muted small' }, '아직 없습니다. MJCF 에디터 → 파일 → ', h('b', null, '+ 새 스크립트'), ' 로 만들거나, 스크립트 탭의 ', h('b', null, '💾 내 스크립트로 저장'), '을 쓰세요.'));
      };
      renderMine();
      const refresh = () => {
        for (const el of Array.from(box.querySelectorAll<HTMLElement>('.motion-btn'))) el.classList.toggle('on', !!active && el.dataset.id === active.kind + ':' + active.id);
        clear(status);
        if (active) status.append(h('span', { class: 'badge on' }, '▶ 실행 중'), ' ', h('b', null, active.label), ' ', h('button', { class: 'btn small', onclick: stopScript }, '■ 정지'), ' ', h('button', { class: 'btn small', tip: '처음부터 다시 (리셋 후 실행)', onclick: () => active && startScript(active.code, active.label, active.kind, active.id) }, '↺ 처음부터'));
        else status.append(h('span', { class: 'muted small' }, '버튼을 누르면 리셋 후 그 동작을 실행합니다. 같은 버튼을 다시 누르면 멈춥니다.'));
        logEl.style.display = active && motionLog.length ? '' : 'none';
      };
      const log = () => { logEl.textContent = motionLog.slice(-6).join('\n'); logEl.style.display = motionLog.length ? '' : 'none'; };
      const box = h('div', null,
        panel(`🎬 동작${motions.length ? ` (${motions.length})` : ''}`, 'playground-motions',
          motions.length ? list : h('p', { class: 'muted small' }, '이 모델에 맞는 내장 동작이 없습니다. 아래 "내 스크립트"나 스크립트 탭에서 직접 만들어 보세요.'),
          status, logEl),
        panel('📜 내 스크립트', 'playground-script', mine));
      motionUI = { refresh, log };
      refresh(); log();
      return box;
    };

    const syncCtrl = (force = false) => {
      if (!view.data) return;
      ctrlSliders.forEach((s, i) => {
        if (force || script) { s.inp.value = String(view.data!.ctrl[i]); s.val.textContent = fmt(view.data!.ctrl[i]); }
      });
    };

    // ---------- state ----------
    /** 매 프레임 갱신되는 값용 고정폭 포맷: 1e-12 같은 수치 잡음은 0으로, 폭은 항상 동일 → 표가 흔들리지 않음 */
    const sf = (x: number) => {
      const v = Math.abs(x) < 5e-4 ? 0 : x;
      const s = Math.abs(v) >= 1e4 ? v.toExponential(1) : v.toFixed(3);
      return s.padStart(8, ' ');
    };
    const sfv = (arr: Float64Array) => Array.from(arr).map(sf).join(' ');
    const buildState = () => {
      const m = model!;
      stateEls = [];
      view.opt.enableflags |= 2; // mjENBL_ENERGY: 에너지 표시용
      const tbl = h('table', { class: 'kv state' }, h('tr', null, h('th', null, '관절'), h('th', null, '종류'), h('th', null, 'qpos'), h('th', null, 'qvel')));
      for (let j = 0; j < m.njnt; j++) {
        const t = m.jnt_type[j], qa = m.jnt_qposadr[j], da = m.jnt_dofadr[j];
        const nq = t === 0 ? 7 : t === 1 ? 4 : 1, nv = t === 0 ? 6 : t === 1 ? 3 : 1;
        const q = h('td', { class: 'mono' }), v = h('td', { class: 'mono' });
        stateEls.push({ el: q, get: (d) => sfv(d.qpos.subarray(qa, qa + nq) as Float64Array) });
        stateEls.push({ el: v, get: (d) => sfv(d.qvel.subarray(da, da + nv) as Float64Array) });
        tbl.appendChild(h('tr', null, h('th', null, names.joint(j)), h('td', null, JNT_NAMES[t]), q, v));
      }
      const box = h('div', null, panel('관절 상태', 'concept-body-geom-joint', tbl));
      if (m.nsensor) {
        const st = h('table', { class: 'kv state' });
        for (let s = 0; s < m.nsensor; s++) {
          const adr = m.sensor_adr[s], dim = m.sensor_dim[s];
          const td = h('td', { class: 'mono' });
          stateEls.push({ el: td, get: (d) => sfv(d.sensordata.subarray(adr, adr + dim) as Float64Array) });
          st.appendChild(h('tr', null, h('th', null, names.sensor(s)), td));
        }
        box.appendChild(panel('센서', 'concept-sensors', st));
      }
      const misc = h('table', { class: 'kv' });
      const add = (k: string, f: (d: MjData) => string) => { const td = h('td', { class: 'mono' }); stateEls.push({ el: td, get: f }); misc.appendChild(h('tr', null, h('th', null, k), td)); };
      add('시간', (d) => d.time.toFixed(4) + ' s');
      add('접촉 수 (ncon)', (d) => String(d.ncon));
      add('제약 수 (nefc)', (d) => String(d.nefc));
      add('에너지 (위치/운동)', (d) => { const e = d.energy; return e ? `${sf(e[0]).trim()} / ${sf(e[1]).trim()} J` : '-'; });
      box.appendChild(panel('시뮬레이션', 'concept-solver-options', misc));
      return box;
    };

    // ---------- options ----------
    const buildOpt = () => {
      const m = model!;
      const opt = view.opt;
      const g = opt.gravity as Float64Array;
      const g0 = [g[0], g[1], g[2]];
      const contactOn = !(opt.disableflags & 16);
      const box = h('div');
      box.appendChild(panel('물리 옵션', 'concept-solver-options',
        checkbox('중력 켜기', !(opt.disableflags & 128), (v) => { opt.disableflags = v ? opt.disableflags & ~128 : opt.disableflags | 128; }, '중력 비활성화 플래그(mjDSBL_GRAVITY) 토글'),
        h('div', { class: 'field-row' }, h('span', null, '중력 벡터'), ...[0, 1, 2].map((k) => num(g[k], (v) => { g[k] = v; }, { width: '70px' })),
          h('button', { class: 'btn small', tip: '원래 값으로', onclick: () => { g.set(g0); rebuildOpt(); } }, '↺')),
        checkbox('접촉(충돌) 켜기', contactOn, (v) => { opt.disableflags = v ? opt.disableflags & ~16 : opt.disableflags | 16; }, '접촉 비활성화 플래그(mjDSBL_CONTACT) 토글 — 끄면 물체가 서로 통과합니다'),
        h('div', { class: 'field-row', tip: '시뮬레이션 1스텝 시간. 작을수록 정확·안정하지만 느립니다' }, h('span', null, 'timestep (s)'), num(opt.timestep, (v) => { if (v > 0) opt.timestep = v; }, { step: 0.0005, min: 0.0001, width: '90px' })),
        h('div', { class: 'field-row', tip: '수치 적분기. 강성이 큰 모델은 implicitfast/implicit, 정확도는 RK4' }, h('span', null, '적분기'),
          select(INTEGRATORS.map((v, i) => ({ value: String(i), label: v })), String(opt.integrator), (v) => (opt.integrator = parseInt(v)))),
        h('div', { class: 'field-row', tip: '제약 솔버 최대 반복 횟수' }, h('span', null, '솔버 반복'), num(opt.iterations, (v) => (opt.iterations = Math.max(1, Math.round(v))), { step: 1, min: 1, width: '90px' })),
        h('div', { class: 'field-row', tip: '유체 밀도 (kg/m³). 공기 1.2, 물 1000. 0이면 비활성' }, h('span', null, '매질 밀도'), num(opt.density, (v) => (opt.density = v), { width: '90px' })),
        h('div', { class: 'field-row', tip: '유체 점성 (Pa·s). 공기 1.8e-5, 물 0.0009' }, h('span', null, '매질 점성'), num(opt.viscosity, (v) => (opt.viscosity = v), { width: '90px' })),
        h('div', { class: 'field-row', tip: '바람 속도 벡터 (m/s) — 밀도가 0보다 커야 효과가 있습니다' }, h('span', null, '바람'), ...[0, 1, 2].map((k) => num((opt.wind as Float64Array)[k], (v) => { (opt.wind as Float64Array)[k] = v; }, { width: '60px' }))),
        h('p', { class: 'muted small' }, '변경 사항은 즉시 적용되며, 모델 XML은 바뀌지 않습니다. 모델을 다시 불러오면 원래 값으로 돌아갑니다.')));
      return box;
    };
    const rebuildOpt = () => { tabCache.delete('opt'); if (activeTab === 'opt') showTab('opt'); };

    // ---------- plot ----------
    const buildPlot = () => {
      const m = model!;
      signals = [];
      for (let j = 0; j < m.njnt; j++) {
        const t = m.jnt_type[j];
        if (t === 2 || t === 3) {
          const qa = m.jnt_qposadr[j], da = m.jnt_dofadr[j];
          signals.push({ label: `qpos · ${names.joint(j)}`, get: (d) => d.qpos[qa] });
          signals.push({ label: `qvel · ${names.joint(j)}`, get: (d) => d.qvel[da] });
        } else if (t === 0) {
          const qa = m.jnt_qposadr[j];
          signals.push({ label: `높이 z · ${names.joint(j)}`, get: (d) => d.qpos[qa + 2] });
        }
      }
      for (let i = 0; i < m.nu; i++) {
        signals.push({ label: `ctrl · ${names.actuator(i)}`, get: (d) => d.ctrl[i] });
        signals.push({ label: `힘 · ${names.actuator(i)}`, get: (d) => d.actuator_force[i] });
      }
      for (let s = 0; s < m.nsensor; s++) {
        const adr = m.sensor_adr[s], dim = m.sensor_dim[s];
        for (let k = 0; k < dim; k++) signals.push({ label: `센서 · ${names.sensor(s)}${dim > 1 ? `[${k}]` : ''}`, get: (d) => d.sensordata[adr + k] });
      }
      signals.push({ label: '접촉 수', get: (d) => d.ncon });
      chosen = new Set(signals.length ? [0] : []);
      const list = h('div', { class: 'sig-list' });
      const chartHost = h('div', { class: 'chart-host' });
      chart = new LiveChart(chartHost);
      const apply = () => chart.setSeries([...chosen].map((i) => signals[i].label));
      signals.forEach((s, i) => list.appendChild(checkbox(s.label, chosen.has(i), (v) => {
        if (v) { if (chosen.size >= 8) { toast('최대 8개 신호까지 표시합니다', 'warn'); return; } chosen.add(i); } else chosen.delete(i);
        apply();
      })));
      apply();
      return h('div', null, panel('실시간 그래프', 'playground', chartHost,
        h('div', { class: 'row gap' }, h('button', { class: 'btn small', onclick: () => chart.clear() }, '지우기'), h('span', { class: 'muted small' }, '최근 약 600 프레임 표시')),
        h('h5', null, '표시할 신호 (최대 8개)'), list));
    };

    // ---------- script ----------
    const buildScript = () => {
      const host = h('div', { class: 'script-ed' });
      const first = defaultTab();
      const ed = new CodeEditor(host, first.code, 'js');
      tabEd = ed;
      tabSrc = h('span', { class: 'script-src', tip: '지금 에디터에 보이는 코드가 어디서 왔는지. 제어 탭에서 동작을 고르면 그 동작의 코드로 바뀝니다' }, first.label);
      ed.onChange = (v) => { writeDraft(v); if (tabSrc && !tabSrc.textContent!.startsWith('✏')) tabSrc.textContent = '✏ 수정함 — ' + tabSrc.textContent; };
      let edH = parseFloat(localStorage.getItem('pgScriptH') || '') || 300;
      const applyEdH = () => { edH = Math.max(140, Math.min(window.innerHeight * 0.9, edH)); host.style.height = `${edH}px`; };
      applyEdH();
      const grip = h('div', { class: 'split-h', tip: '드래그해서 스크립트 에디터 높이 조절 · 더블클릭하면 패널 높이에 맞춤' });
      dragSplit(grip, (_dx, dy) => { edH += dy; applyEdH(); }, () => localStorage.setItem('pgScriptH', String(Math.round(edH))));
      grip.ondblclick = () => {   // 패널 아래 끝까지 채우기
        const avail = right.getBoundingClientRect().bottom - host.getBoundingClientRect().top - 60;
        edH = Math.abs(edH - avail) < 8 ? 300 : avail; applyEdH(); localStorage.setItem('pgScriptH', String(Math.round(edH)));
      };
      scriptErr = h('div', { class: 'script-err' });
      const status = h('span', { class: 'badge' }, '꺼짐');
      const run = () => {
        scriptErr.textContent = '';
        if (startScript(ed.value, '스크립트 탭', 'tab', 'tab', false)) toast('컨트롤러 스크립트를 적용했습니다', 'ok', 1500);
        else scriptErr.textContent = '오류 — 위 알림을 확인하세요';
      };
      const stop = () => { if (active?.kind === 'tab') stopScript(); };
      syncScriptTab = () => {
        const on = active?.kind === 'tab';
        status.textContent = on ? '실행 중' : active ? `동작 실행 중: ${active.label}` : '꺼짐';
        status.classList.toggle('on', !!active);
      };
      stopScriptUI = (msg) => { stopScript(); scriptErr.textContent = msg; status.textContent = '오류'; };
      const saveMine = async () => {
        const meta = scriptMeta(ed.value, '');
        const n = await promptDlg('내 스크립트로 저장', '파일 이름 (scripts/ 폴더에 저장, MJCF 에디터에서 편집)', meta.name ? meta.name.replace(/[^\w가-힣-]+/g, '_') : 'my_motion');
        if (!n) return;
        const path = 'scripts/' + n.replace(/\.js$/i, '') + '.js';
        workspace.writeFile(path, ed.value.startsWith('// @name') ? ed.value : `// @name ${n}\n` + ed.value, true);
        workspace.emit('script');
        toast(`${path} 에 저장했습니다 — 제어 탭의 "내 스크립트"에 나타납니다`, 'ok', 3000);
      };
      ed.onSave = run;
      const mos = curMotions();
      const tpl = h('select', { class: 'input' }, h('option', { value: '' }, '코드 불러오기…'),
        mos.length ? h('optgroup', { label: '이 모델의 동작' }, ...mos.map((mo) => h('option', { value: 'm:' + mo.id }, '🎬 ' + mo.name))) : null,
        h('optgroup', { label: '일반 예제' }, ...Object.entries(SCRIPT_TEMPLATES).map(([k, v]) => h('option', { value: k }, v.label)))) as HTMLSelectElement;
      tpl.onchange = () => {
        const v = tpl.value; tpl.value = '';
        if (!v) return;
        if (v.startsWith('m:')) { const mo = mos.find((x) => x.id === v.slice(2)); if (mo) { showInTab(mo.code, '🎬 동작: ' + mo.name); writeDraft(null); } }
        else { showInTab(SCRIPT_TEMPLATES[v].code, '📄 일반 예제: ' + SCRIPT_TEMPLATES[v].label); writeDraft(ed.value); }
      };
      syncScriptTab();
      return h('div', null, panel('컨트롤러 스크립트', 'playground-script',
        h('p', { class: 'small muted' }, h('code', null, 'function control(model, data, t)'), ' 가 매 물리 스텝마다 호출됩니다. data.ctrl[i] 에 쓰거나 ', h('code', null, "sim.set('이름', 값)"), ' 처럼 이름으로 제어하세요. Ctrl+S = 적용'),
        h('div', { class: 'row gap wrap' }, h('button', { class: 'btn primary small', onclick: run }, '▶ 적용'), h('button', { class: 'btn small', onclick: stop }, '■ 중지'), tpl,
          h('button', { class: 'btn small', tip: '워크스페이스의 scripts/ 폴더에 저장합니다. 제어 탭의 "내 스크립트" 버튼으로 실행하고, MJCF 에디터에서 편집할 수 있습니다', onclick: saveMine }, '💾 내 스크립트로 저장'), status),
        h('div', { class: 'small muted script-src-row' }, '코드: ', tabSrc),
        host, grip, scriptErr));
    };
    let stopScriptUI: (msg: string) => void = () => stopScript();

    // ---------- record ----------
    const buildRec = () => {
      recInfo = h('div', { class: 'muted small' }, '대기 중');
      const btn = h('button', { class: 'btn primary small' }, '● 녹화 시작');
      const m = model!;
      const header = () => {
        const cols = ['time'];
        for (let i = 0; i < m.nq; i++) cols.push(`qpos${i}`);
        for (let i = 0; i < m.nv; i++) cols.push(`qvel${i}`);
        for (let i = 0; i < m.nu; i++) cols.push(`ctrl_${names.actuator(i)}`);
        for (let i = 0; i < m.nsensordata; i++) cols.push(`sensor${i}`);
        return cols;
      };
      btn.onclick = () => {
        if (recording) { recording = null; btn.textContent = '● 녹화 시작'; btn.classList.add('primary'); recInfo.textContent = '녹화를 멈췄습니다'; }
        else { recording = []; recCount = 0; btn.textContent = '■ 녹화 중지'; btn.classList.remove('primary'); if (!view.running) { view.running = true; syncTransport(); } }
      };
      let lastRec: number[][] = [];
      const save = () => {
        const rows = recording ?? lastRec;
        if (!rows.length) { toast('녹화된 데이터가 없습니다', 'warn'); return; }
        const csv = [header().join(','), ...rows.map((r) => r.join(','))].join('\n');
        download(`${workspace.name}_sim.csv`, csv, 'text/csv');
      };
      view.afterStep.add(() => { if (recording) lastRec = recording; });
      return h('div', null, panel('데이터 기록 (CSV)', 'playground',
        h('p', { class: 'small' }, '시간, qpos, qvel, ctrl, 센서 값을 CSV로 기록합니다. 엑셀·Python(pandas)에서 분석할 수 있습니다.'),
        h('div', { class: 'field-row' }, h('span', null, '기록 간격(스텝)'), num(recEvery, (v) => (recEvery = Math.max(1, Math.round(v))), { step: 1, min: 1, width: '80px' })),
        h('div', { class: 'row gap' }, btn, h('button', { class: 'btn small', onclick: save }, '⬇ CSV 다운로드')), recInfo));
    };

    // ---------- step hooks ----------
    view.beforeStep.add((m, d) => {
      if (!script) return;
      try { script(m, d, d.time); } catch (e: any) { script = null; stopScriptUI('실행 오류: ' + e.message); toast('스크립트 오류로 중지했습니다: ' + e.message, 'error'); }
    });
    view.afterStep.add((m, d) => {
      if (!recording) return;
      if (recCount++ % recEvery) return;
      const row = [d.time, ...d.qpos, ...d.qvel, ...d.ctrl, ...d.sensordata];
      recording.push(row);
      if (recording.length > 200000) { recording = null; toast('기록 한도(20만 행)에 도달해 중지했습니다', 'warn'); }
    });
    let frameN = 0;
    view.onFrame.add(() => {
      const d = view.data;
      if (!d) return;
      frameN++;
      if (activeTab === 'plot' && chart && chosen.size) {
        if (view.running || frameN % 10 === 0) chart.push(d.time, [...chosen].map((i) => signals[i].get(d)));
        chart.draw();
      }
      if (activeTab === 'state' && frameN % 4 === 0) for (const s of stateEls) s.el.textContent = s.get(d);
      if (activeTab === 'ctrl' && script && frameN % 3 === 0) syncCtrl();
      if (activeTab === 'rec' && recInfo && recording && frameN % 15 === 0) recInfo.textContent = `녹화 중… ${recording.length}행`;
    });

    const load = (keepCam = false, reason = '') => {
      clear(msg);
      tabCache.clear();
      tabEd = null; tabSrc = null;
      const r = compileWorkspace();
      if (r.error) { msg.appendChild(errorBanner(r.error)); view.setModel(null); model = null; clear(tabsBody); return; }
      const wasRunning = view.running;
      view.setModel(r.model, keepCam);
      model = view.model;
      names = new Names(model);
      motionUI = null;
      if (active) {                                   // 실행 중이던 스크립트를 새 모델로 다시 만듦 (프로젝트를 바꾸면 정지)
        if (reason === 'load') { script = null; active = null; }
        else { const a = active; startScript(a.code, a.label, a.kind, a.id, false); }
      }
      view.running = wasRunning;
      syncTransport();
      showTab(activeTab);
    };
    load();

    const off = workspace.on((reason) => {
      if (reason === 'script') { if (activeTab === 'ctrl') { tabCache.delete('ctrl'); showTab('ctrl'); } return; }   // 내 스크립트 목록만 갱신
      if (reason !== 'rename') load(reason === 'edit', reason);
    });
    // MJCF 에디터의 "▶ 플레이그라운드에서 실행"
    const pending = sessionStorage.getItem('pgRunScript');
    if (pending && model) {
      sessionStorage.removeItem('pgRunScript');
      const code = workspace.readText(pending);
      if (code) startScript(code, scriptMeta(code, pending).name, 'mine', pending);
    }
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') { e.preventDefault(); playBtn.click(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); view.running = false; syncTransport(); view.stepOnce(); }
      else if (e.key === 'Backspace') { e.preventDefault(); doReset(); }
      else if (e.key === 'f' || e.key === 'F') view.fit();
      else if (e.key === 't' || e.key === 'T') view.setFollow(!view.follow);
    };
    window.addEventListener('keydown', key);
    return () => { off(); view.dispose(); window.removeEventListener('keydown', key); setThumbProvider(null); };
  },
};
