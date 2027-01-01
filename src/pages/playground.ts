import type { Page } from '../main';
import { h, clear, panel, fmt, helpBtn, toast, checkbox, num, select, prompt as promptDlg, confirmDlg, dragSplit } from '../ui/dom';
import { SimView } from '../ui/simview';
import { workspace } from '../core/workspace';
import { compileWorkspace, errorBanner } from './common';
import { Names, MjModel, MjData, INTEGRATORS, JNT_NAMES, mj, compileXML, type CompileResult } from '../core/mujoco';
import { TERRAINS, terrainPreset, defaultTerrain, applyTerrain, bumpHeight, roughHeight, stoneCount, bearing, type TerrainCfg, type TerrainResult } from '../core/terrain';
import { aiChat } from '../ui/aiChat';
import { LiveChart } from '../ui/chart';
import { CodeEditor } from '../ui/codeEditor';
import { NEW_SCRIPT } from '../data/starters';
import { download } from '../core/files';
import { setThumbProvider } from '../core/actions';
import { thumb } from './viewer';
import { compileControl, scriptMeta } from '../core/scriptRuntime';
import { motionsFor, type Motion } from '../data/motions';
import { go } from '../core/actions';
import { CanvasRecorder, recordingSupported, saveBlob, videoName } from '../core/recorder';
import { ViewRunner, POLICY_PATH, loadWorkspacePolicy, policyEnvSpec } from '../ui/rlDriver';
import { sanitizeSpec } from '../core/rl';
import { type BuilderState, type Ease, type KeyMode, EASE_LABEL, KEY_MODE_LABEL, emptyState, generate, parse, remap, poseAt, isBuilderCode, keyLabel, keysText, fromJson } from '../core/scriptBuilder';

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
    let active: { code: string; label: string; kind: Kind; id: string } | null = null;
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
    type Kind = 'motion' | 'mine' | 'tab' | 'build';

    // ---------- transport ----------
    const playBtn = h('button', { class: 'btn primary', tip: '재생 / 일시정지 (Space)' }, '▶ 재생');
    const syncTransport = () => { playBtn.textContent = view.running ? '⏸ 일시정지' : '▶ 재생'; playBtn.classList.toggle('primary', !view.running); };
    playBtn.onclick = () => { view.running = !view.running; syncTransport(); };
    const speedSel = select(['0.1', '0.25', '0.5', '1', '2', '4'].map((v) => ({ value: v, label: v + 'x' })), '1', (v) => (view.speed = parseFloat(v)));
    // ---------- 동영상 녹화: 3D 화면(캔버스)만 담음, 메뉴·패널 제외 ----------
    const recorder = recordingSupported() ? new CanvasRecorder(view.vp.renderer.domElement) : null;
    let recTimer = 0;
    const recBtn = h('button', { class: 'btn', tip: recorder ? '동영상 녹화 시작/중지 — 메뉴와 패널을 뺀 3D 화면만 저장합니다 (MP4, 지원하지 않는 브라우저는 WebM)' : '이 브라우저는 동영상 녹화를 지원하지 않습니다', disabled: !recorder }, '🎥 녹화');
    const fmtRec = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
    const stopRec = async () => {
      if (!recorder?.recording) return;
      clearInterval(recTimer);
      const ext = recorder.ext, sec = recorder.elapsed;
      const blob = await recorder.stop();
      recBtn.textContent = '🎥 녹화'; recBtn.classList.remove('rec-on');
      if (!blob) { toast('녹화된 내용이 없습니다', 'warn'); return; }
      const name = videoName(workspace.name, ext);
      saveBlob(blob, name);
      toast(`동영상 저장: ${name} (${fmtRec(sec)}, ${(blob.size / 1048576).toFixed(1)} MB)`, 'ok');
    };
    recBtn.onclick = async () => {
      if (!recorder) return;
      if (recorder.recording) { void stopRec(); return; }
      try { await recorder.start(); } catch (e: any) { toast('녹화를 시작하지 못했습니다: ' + (e?.message ?? e), 'error'); return; }
      recBtn.classList.add('rec-on');
      const tick = () => { recBtn.textContent = `⏹ 녹화 중 ${fmtRec(recorder.elapsed)}`; };
      tick(); recTimer = window.setInterval(tick, 500);
    };
    transport.append(
      playBtn,
      h('button', { class: 'btn', tip: '한 스텝 진행 (→, 일시정지 상태에서)', onclick: () => { view.running = false; syncTransport(); view.stepOnce(); } }, '⏭ 스텝'),
      h('button', { class: 'btn', tip: '초기 상태로 리셋 (Backspace) — 키프레임이 있으면 첫 키프레임으로', onclick: () => doReset() }, '↺ 리셋'),
      h('span', { class: 'tb-lbl', tip: '시뮬레이션 속도 배율 (실시간 대비)' }, '속도'), speedSel,
      recBtn,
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
      ['ground', '🌍 바닥', () => buildGround()],
      ['plot', '그래프', () => buildPlot()],
      ['build', '🧩 동작 만들기', () => buildBuilder()],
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
      if (id === 'ctrl') syncCtrl(true);
      if (id === 'build') bUI?.sync();
    };
    for (const [id, label] of TABS) tabsHead.appendChild(h('button', { class: 'tab', 'data-tab': id, onclick: () => showTab(id) }, label));

    // ---------- control ----------
    const buildCtrl = () => {
      const m = model!;
      const box = h('div');
      ctrlSliders = [];
      if (workspace.files.has(POLICY_PATH)) box.appendChild(buildPolicy());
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
    // ---------- 🧠 학습된 정책 (강화학습 화면에서 불러온 rl/policy.onnx) ----------
    let polRun: ViewRunner | null = null;
    let polAuto = localStorage.getItem('pgPolAuto') !== '0';
    let polUI: (() => void) | null = null;
    const stopPolicy = () => {
      if (!polRun) return;
      polRun.dispose(); polRun = null;
      const m = model, d = view.data;
      if (m && d) for (let i = 0; i < m.nu; i++) d.ctrl[i] = m.nkey ? m.key_ctrl[i] : 0;
      polUI?.();
    };
    const startPolicy = (reset = true) => {
      stopPolicy();
      if (active || script) stopScript();
      try {
        const pol = loadWorkspacePolicy();
        if (!pol || !model || !view.data) return;
        const raw = policyEnvSpec(pol);
        if (!raw) throw new Error('정책에 과제 명세가 없고 rl/env.json 도 없습니다');
        const { spec, issues } = sanitizeSpec(mj(), model, raw);
        if (issues.length) toast('과제 명세를 이 모델에 맞게 고쳤습니다: ' + issues.join(' · '), 'warn', 6000);
        if (reset) { view.reset(); chart?.clear(); }
        const r = new ViewRunner(model, view.data, spec, (o) => pol.run(o));
        if (r.env.obsDim !== pol.obsDim) { r.dispose(); throw new Error(`관측 수가 다릅니다 (정책 ${pol.obsDim}, 모델 ${r.env.obsDim})`); }
        r.rand = false;
        r.autoReset = polAuto;
        r.resetOnTimeout = false;
        let eps = 0;
        r.onEpisode = (ret, len, reason) => { eps++; polStat = `에피소드 ${eps}: 보상 ${ret.toFixed(1)}, ${len} 스텝, ${reason}`; polUI?.(); };
        polRun = r;
        polStat = '실행 중';
        if (!view.running) { view.running = true; syncTransport(); }
      } catch (e: any) { toast('정책 실행 실패: ' + e.message, 'error', 6000); polRun = null; }
      polUI?.();
    };
    let polStat = '';
    view.beforeStep.add(() => polRun?.before());
    view.afterStep.add(() => polRun?.after());
    const buildPolicy = () => {
      const btn = h('button', { class: 'btn small primary' });
      const stat = h('span', { class: 'muted small' });
      btn.onclick = () => (polRun ? stopPolicy() : startPolicy());
      polUI = () => {
        btn.textContent = polRun ? '■ 정지' : '▶ 실행';
        btn.classList.toggle('primary', !polRun);
        stat.textContent = polRun ? polStat : '';
      };
      polUI();
      return panel('🧠 학습된 정책', 'rl',
        h('p', { class: 'small' }, '강화학습 화면에서 불러온 정책(rl/policy.onnx)으로 로봇을 움직입니다. Ctrl+드래그로 밀어 보며 얼마나 버티는지 확인하세요.'),
        h('div', { class: 'row gap wrap' }, btn,
          checkbox('넘어지면 다시 시작', polAuto, (v) => { polAuto = v; localStorage.setItem('pgPolAuto', v ? '1' : '0'); if (polRun) polRun.autoReset = v; }),
          h('button', { class: 'btn small', onclick: () => go('rl') }, '🧠 강화학습 화면')),
        stat);
    };
    // ---------- 동작 (모델별 내장 동작 + 내 스크립트) ----------
    const startScript = (code: string, label: string, kind: Kind, id: string, reset = true): boolean => {
      stopPolicy();
      try {
        if (reset) { view.reset(); chart?.clear(); }
        motionLog = [];
        script = compileControl(code, model!, (msg) => { motionLog.push(msg); if (motionLog.length > 60) motionLog.shift(); motionUI?.log(); });
        active = { code, label, kind, id };
        if (kind !== 'tab') showInTab(code, KIND_LABEL[kind] + label, true);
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
    const KIND_LABEL: Record<Kind, string> = { motion: '🎬 동작: ', mine: '📜 내 스크립트: ', tab: '✏ ', build: '🧩 동작 만들기: ' };
    /** 스크립트만 멈춤 (제어 입력은 그대로 둠) — 동작 만들기에서 슬라이더를 직접 잡을 때 */
    const haltScript = () => { if (!script && !active) return; script = null; active = null; motionUI?.refresh(); syncScriptTab(); };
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
      if (active) return { code: active.code, label: active.kind === 'tab' ? '✏ 직접 작성 (실행 중)' : KIND_LABEL[active.kind] + active.label };
      const dr = readDrafts()[draftKey()];
      if (dr) return { code: dr, label: isBuilderCode(dr) ? '🧩 동작 만들기에서 만든 코드' : '✏ 이 모델에서 직접 고친 스크립트' };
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
      const btn = (label: string, desc: string, keys: string | undefined, kind: Kind, id: string, code: () => string, extra?: HTMLElement) => {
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

    // ---------- 바닥 재질 · 지형 ----------
    let terrainInfo: TerrainResult | null = null;
    const readTerrains = (): Record<string, Partial<TerrainCfg>> => { try { return JSON.parse(localStorage.getItem('pgTerrain') || '{}'); } catch { return {}; } };
    const terrainCfg = (): TerrainCfg => ({ ...defaultTerrain(), ...(readTerrains()[draftKey()] || {}) });
    const setTerrain = (c: TerrainCfg) => {
      const all = readTerrains(), k = draftKey();
      delete all[k];
      if (c.preset !== 'original' || c.size !== 6 || !c.pad) all[k] = c;
      const ks = Object.keys(all); for (const x of ks.slice(0, Math.max(0, ks.length - 40))) delete all[x];
      try { localStorage.setItem('pgTerrain', JSON.stringify(all)); } catch { /* 용량 초과 무시 */ }
      load(true, 'terrain');
    };
    /** 워크스페이스 모델을 바닥 설정을 적용해 컴파일 (실패하면 원래 모델로) */
    const compileWithTerrain = (): CompileResult => {
      terrainInfo = null;
      if (!workspace.hasModel) return compileWorkspace();
      const c = terrainCfg();
      if (c.preset === 'original') return compileWorkspace();
      try {
        terrainInfo = applyTerrain(workspace.xml, c);
      } catch (e: any) {
        terrainInfo = { xml: workspace.xml, floor: null, note: '바닥 적용 실패: ' + (e?.message ?? e), grid: 0, stones: 0, hmax: 0, size: 0 };
      }
      if (terrainInfo.xml === workspace.xml) return compileWorkspace();
      const r = compileXML(terrainInfo.xml, workspace.files, workspace.main);
      if (!r.error) return r;
      terrainInfo = { ...terrainInfo, floor: null, note: '바닥 적용 실패(원래 바닥 사용): ' + r.error };
      toast(terrainInfo.note, 'error', 6000);
      return compileWorkspace();
    };
    const cm = (m: number) => `${Math.round(m * 1000) / 10} cm`;
    const buildGround = () => {
      const c = terrainCfg();
      const p = terrainPreset(c.preset);
      const orig = c.preset === 'original';
      const box = h('div');
      const grid = h('div', { class: 'terrain-grid' });
      for (const t of TERRAINS) {
        grid.appendChild(h('button', {
          class: 'terrain-btn' + (t.id === c.preset ? ' on' : ''),
          tip: `${t.desc}\n마찰 ${t.friction[0]} · 무르기 ${t.soft}% · 울퉁불퉁 ${t.bump}% · 비포장 ${t.rough}%`,
          onclick: () => setTerrain({ ...defaultTerrain(t.id), size: c.size, seed: c.seed, pad: c.pad }),
        }, h('span', { class: 'ti' }, t.icon), h('b', null, t.name), h('small', null, t.desc)));
      }
      const info = h('div', { class: 'terrain-info small' });
      const ti = terrainInfo;
      if (orig) info.append(h('span', { class: 'muted' }, '모델 MJCF 에 적힌 바닥을 그대로 씁니다. 위에서 재질을 고르면 바닥이 바뀝니다.'));
      else if (ti && ti.floor != null) {
        info.append(h('span', { class: 'badge on' }, p.icon + ' ' + p.name), ' ',
          `바닥 geom ${ti.floor ? `'${ti.floor}'` : '(이름 없음)'}에 적용`,
          ti.grid ? ` · 지형 ${+(ti.size * 2).toFixed(1)} m × ${+(ti.size * 2).toFixed(1)} m (${ti.grid}×${ti.grid} 격자${ti.size < c.size ? ', 모델 바닥 크기에 맞춤' : ''}) · 가장 높은 곳 ${cm(ti.hmax)}` : ' · 평평한 바닥',
          ti.stones ? ` · 돌 ${ti.stones}개` : '',
          ti.ownHfield ? ` · 모델에 있던 높이맵 지형 ${ti.ownHfield}개도 같은 재질로 바꿈 (울퉁불퉁·비포장 슬라이더는 쓰지 않음)` : '');
      } else info.append(h('span', { class: 'badge warn' }, '적용 안 됨'), ' ', ti?.note || '바닥을 찾지 못했습니다');
      const rows = h('div', { class: 'terrain-sliders' });
      const slider = (label: string, key: 'bump' | 'rough' | 'friction' | 'soft' | 'size', min: number, max: number, step: number, desc: (v: number) => string, tip: string) => {
        const inp = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(c[key]) }) as HTMLInputElement;
        const val = h('span', { class: 'sv wide' }, desc(c[key]));
        inp.disabled = orig;
        inp.oninput = () => { val.textContent = desc(+inp.value); };
        inp.onchange = () => setTerrain({ ...c, [key]: +inp.value });
        rows.appendChild(h('div', { class: 'slider-row', tip }, h('label', null, label), inp, val));
      };
      const frLabel = (v: number) => v < 0.1 ? '아주 미끄러움' : v < 0.3 ? '미끄러움' : v < 0.6 ? '약간 미끄러움' : v < 1.2 ? '보통' : '잘 붙음';
      slider('울퉁불퉁 정도', 'bump', 0, 100, 1, (v) => `${v}% · 언덕 최고 ${cm(bumpHeight(v))}`, '완만한 언덕과 패인 곳(파장 약 2 m)의 높이. 0이면 평평');
      slider('비포장 정도', 'rough', 0, 100, 1, (v) => `${v}% · 잔요철 ${cm(roughHeight(v))} · 돌 ${stoneCount(v, c.size)}개`, '자잘한 요철(파장 약 15 cm)과 흩어진 돌의 양. 높을수록 구름 저항도 커집니다');
      slider('마찰 계수', 'friction', 0.01, 2, 0.01, (v) => `${v.toFixed(2)} · ${frLabel(v)}`, '바닥의 미끄럼 마찰 계수. 바닥 값이 로봇 발/바퀴 값보다 우선합니다(priority)');
      slider('바닥 무르기', 'soft', 0, 100, 1, (v) => `${v}% · ${v < 15 ? '단단함' : v < 45 ? '약간 무름' : v < 75 ? '무름' : '푹 꺼짐'}`, '접촉의 부드러움(solref/solimp). 높으면 발이 바닥에 조금 파묻히고 덜 튑니다');
      slider('지형 크기', 'size', 2, 15, 0.5, (v) => `${v * 2} m × ${v * 2} m`, '울퉁불퉁한 지형이 깔리는 범위. 그 바깥은 같은 재질의 평평한 바닥');
      const actions = h('div', { class: 'row gap wrap' },
        checkbox('출발 지점 주변 평평하게', c.pad, (v) => setTerrain({ ...c, pad: v }), '원점 반경 약 1 m 는 평평하게 두고 돌도 놓지 않습니다 (로봇이 지형에 박힌 채 시작하지 않게)'),
        h('button', { class: 'btn small', disabled: orig || (!c.bump && !c.rough), tip: '같은 설정으로 언덕·돌 배치만 새로', onclick: () => setTerrain({ ...c, seed: c.seed + 1 }) }, '🎲 다른 지형'),
        h('button', { class: 'btn small', disabled: orig, tip: `${p.name} 기본값으로`, onclick: () => setTerrain({ ...defaultTerrain(p.id), size: c.size, seed: c.seed, pad: c.pad }) }, '↺ 기본값'));
      if (orig) rows.style.opacity = '0.5';
      box.appendChild(panel('바닥 재질', 'playground-ground', grid, info));
      box.appendChild(buildFeet(c, orig));
      box.appendChild(panel('지형 · 접촉 조절', 'playground-ground', rows, actions,
        h('p', { class: 'muted small' }, '값을 바꾸면 모델을 다시 불러와 처음 상태부터 시작합니다(실행 중인 동작은 이어서 실행). 모델 XML 파일은 바뀌지 않고, 설정은 모델마다 기억됩니다.')));
      return box;
    };
    // ---------- 발이 지형에 주는 영향 (실시간) ----------
    let feetUI: (() => void) | null = null;
    const footName = (g: number) => {
      const m = model!, gn = names.get('geom', g), bn = names.body(m.geom_bodyid[g]);
      return gn ? (gn.includes(bn) ? gn : `${bn} · ${gn}`) : bn;
    };
    const f1 = (v: number) => (isFinite(v) ? v : 0).toFixed(1);
    const buildFeet = (c: TerrainCfg, orig: boolean) => {
      const p = terrainPreset(c.preset);
      const pl = view.scene?.prints ?? null;
      feetUI = null;
      if (!pl) return panel('👣 발 영향', 'playground-ground', h('p', { class: 'muted small' }, orig ? '위에서 바닥 재질을 고르면, 로봇 발·바퀴가 바닥을 얼마나 누르고 파고드는지(하중·압력·침하·미끄럼)를 실시간으로 보여 주고 무른 바닥에는 흔적을 남깁니다.' : '바닥을 찾지 못해 발 영향을 잴 수 없습니다.'));
      const bear = orig ? pl.spec.kpa : bearing(c);
      const summary = h('div', { class: 'feet-sum small' });
      const body = h('tbody');
      const table = h('table', { class: 'feet-table' },
        h('thead', null, h('tr', null,
          h('th', { tip: '바닥에 닿은 로봇 발·바퀴·물체 geom (바디 · geom 이름). 누르는 힘이 큰 순서' }, '닿은 부분'),
          h('th', { tip: '바닥이 받치는 힘 (법선 접촉력)' }, '하중 N'),
          h('th', { tip: '하중 ÷ 접지 면적. 둥근 발·바퀴는 파고들수록 면적이 넓어집니다' }, '압력 kPa'),
          h('th', { tip: `바닥 지지력 ${f1(bear)} kPa 대비 압력. 100% 를 넘으면 가장 깊은 흔적` }, '지지력 대비'),
          h('th', { tip: '바닥에 파고든 깊이 (접촉 침투). 바닥 무르기가 클수록 깊어집니다' }, '침하 mm'),
          h('th', { tip: '접촉점에서 발이 바닥 위를 미끄러지는 속도. 빙판·진흙에서 커집니다' }, '미끄럼 cm/s'))),
        body);
      const what = p.print && !orig ? (c.prints ? p.print.what : '흔적 그리기를 껐습니다') : orig ? (pl.spec.draw ? '모델에 정의된 발자국' : '흔적 없음') : '단단한 바닥이라 흔적이 남지 않습니다 (수치만 표시)';
      const head = h('div', { class: 'row gap wrap small' },
        h('span', { class: 'badge' }, `지지력 ${f1(bear)} kPa`), h('span', { class: 'muted' }, '흔적: ' + what));
      const ctl = h('div', { class: 'row gap wrap' },
        !orig && p.print ? checkbox('발 흔적 그리기', c.prints, (v) => setTerrain({ ...c, prints: v }), '바닥 위에 발자국·바퀴 자국을 그립니다. 압력이 지지력에 가까울수록 진하고, 미끄러지면 끌린 자국이 됩니다') : null,
        h('button', { class: 'btn small', tip: '바닥에 그려진 흔적과 최대값 기록을 지웁니다 (리셋해도 지워짐)', onclick: () => { pl.clear(); pl.peakKpa = 0; pl.peakSink = 0; feetUI?.(); } }, '🧹 흔적 지우기'));
      const bar = (v: number) => {
        const w = Math.min(100, v * 100);
        return h('div', { class: 'feet-bar' + (v >= 1 ? ' over' : v >= 0.5 ? ' mid' : '') }, h('i', { style: `width:${w}%` }), h('span', null, `${Math.round(v * 100)}%`));
      };
      const refresh = () => {
        const st = pl.stats.slice(0, 10);
        clear(body);
        let tot = 0, slipMax = 0, sinkMax = 0;
        for (const f of pl.stats) { tot += f.force; slipMax = Math.max(slipMax, f.slip); sinkMax = Math.max(sinkMax, f.sink); }
        for (const f of st) body.appendChild(h('tr', null,
          h('td', { class: 'nm', tip: footName(f.geom) }, footName(f.geom)), h('td', null, f1(f.force)), h('td', null, f1(f.kpa)),
          h('td', null, bar(f.kpa / bear)), h('td', null, f1(f.sink * 1000)), h('td', { class: f.slip > 0.05 ? 'warn' : '' }, f1(f.slip * 100))));
        if (!st.length) body.appendChild(h('tr', null, h('td', { colspan: '6', class: 'muted' }, view.running ? '바닥에 닿은 발이 없습니다' : '▶ 재생하면 실시간으로 표시됩니다')));
        clear(summary);
        summary.append(
          `닿은 곳 ${pl.stats.length}개 · 전체 하중 ${f1(tot)} N · 지금 침하 최대 ${f1(sinkMax * 1000)} mm · 미끄럼 최대 ${f1(slipMax * 100)} cm/s`,
          h('br'), h('span', { class: 'muted' }, `리셋 이후 최대: 압력 ${f1(pl.peakKpa)} kPa (지지력의 ${Math.round((pl.peakKpa / bear) * 100)}%) · 침하 ${f1(pl.peakSink * 1000)} mm`));
      };
      feetUI = refresh;
      refresh();
      return panel('👣 발 영향 (실시간)', 'playground-ground', head, summary, h('div', { class: 'feet-wrap' }, table), ctl);
    };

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
        host, grip, scriptErr),
        panel('🤖 AI로 만들기 (Claude Code)', 'playground-ai',
          aiChat({ mode: 'script', key: 's:' + draftKey(), examples: AI_SCRIPT_EX, check: (c) => dryRun(c),
            apply: (code, runNow) => {
              ed.value = code; ed.setError(-1); writeDraft(code);
              if (tabSrc) tabSrc.textContent = '🤖 AI가 만든 코드';
              if (runNow) { scriptErr.textContent = ''; startScript(code, scriptMeta(code, 'AI 스크립트').name, 'tab', 'tab', true); }
            },
            context: () => modelContext() + '\n\n## 스크립트 탭의 지금 코드 (' + (tabSrc?.textContent || '') + ')\n```js\n' + ed.value + '\n```' })));
    };
    let stopScriptUI: (msg: string) => void = () => stopScript();



    // ---------- 🤖 AI 창 도우미: 모델 설명과 시험 실행 ----------
    const actKind = (i: number) => {
      const m = model!, bt = m.actuator_biastype[i], dt = m.actuator_dyntype[i], bp = m.actuator_biasprm;
      if (bt === 0) return dt === 0 ? 'motor (힘·토크 직접)' : `motor (dyntype ${dt})`;
      if (bt === 1) {
        const b1 = bp[10 * i + 1], b2 = bp[10 * i + 2];
        if (b1 !== 0) return `position (목표 위치 서보, kp=${fmt(-b1)}${b2 ? `, kv=${fmt(-b2)}` : ''})`;
        if (b2 !== 0) return `velocity (목표 속도, kv=${fmt(-b2)})`;
        return 'affine';
      }
      return bt === 2 ? 'muscle' : `기타 (biastype ${bt})`;
    };
    const actTarget = (i: number) => {
      const m = model!, id = m.actuator_trnid[2 * i], t = m.actuator_trntype[i], g = m.actuator_gear[6 * i];
      const what = t === 0 || t === 1 ? `관절 ${names.joint(id)}` : t === 3 ? `텐던 ${names.get('tendon', id) || id}` : t === 4 ? `사이트 ${names.site(id)}` : t === 5 ? `바디 ${names.body(id)}` : `trntype ${t}`;
      return what + (g !== 1 ? ` (gear ${fmt(g)})` : '');
    };
    /** AI 에게 보내는 지금 모델 설명: 크기, 액추에이터 표, 관절, 센서, 바디, MJCF 원문 */
    const modelContext = () => {
      const m = model!, L: string[] = [];
      L.push(`프로젝트: ${workspace.name}${workspace.source ? ` (출처 ${workspace.source})` : ''}`);
      if (terrainInfo?.floor != null) { const c = terrainCfg(); L.push(`바닥: 플레이그라운드에서 '${terrainPreset(c.preset).name}' 로 바꿔 둠 (마찰 ${c.friction} · 울퉁불퉁 ${c.bump}% · 비포장 ${c.rough}% · 무르기 ${c.soft}%). 아래 MJCF 원문의 바닥과 다름`); }
      L.push(`timestep ${m.opt.timestep} · nq ${m.nq} · nv ${m.nv} · nu ${m.nu} · 키프레임 ${m.nkey} · 중력 ${Array.from(m.opt.gravity as Float64Array).map((x) => fmt(x)).join(' ')}`);
      L.push('', '## 액추에이터 (번호 · 이름 · 종류 · ctrlrange · 구동 대상 · 지금 ctrl)');
      for (let i = 0; i < m.nu; i++) {
        const lim = m.actuator_ctrllimited[i];
        L.push(`${i} · ${names.get('actuator', i) || '(이름 없음: 번호로만 지정)'} · ${actKind(i)} · ${lim ? `${fmt(m.actuator_ctrlrange[2 * i])} ~ ${fmt(m.actuator_ctrlrange[2 * i + 1])}` : '제한 없음'} · ${actTarget(i)} · ${fmt(view.data!.ctrl[i])}`);
      }
      L.push('', '## 관절 (이름 · 종류 · 범위 · 지금 값)');
      for (let j = 0; j < m.njnt; j++) {
        const t = m.jnt_type[j], qa = m.jnt_qposadr[j];
        L.push(`${names.joint(j)} · ${JNT_NAMES[t]} · ${m.jnt_limited[j] ? `${fmt(m.jnt_range[2 * j])} ~ ${fmt(m.jnt_range[2 * j + 1])}` : '제한 없음'}${t >= 2 ? ` · ${fmt(view.data!.qpos[qa])}` : ''}`);
      }
      if (m.nsensor) { L.push('', '## 센서 (이름 · 차원)'); for (let k = 0; k < m.nsensor; k++) L.push(`${names.sensor(k)} · ${m.sensor_dim[k]}`); }
      L.push('', `## 바디 (${m.nbody}개)`, Array.from({ length: Math.min(m.nbody, 80) }, (_, b) => names.body(b)).join(', '));
      if (m.nkey) L.push('', '## 키프레임', Array.from({ length: m.nkey }, (_, k) => names.key(k)).join(', '), '(리셋하면 첫 키프레임에서 시작)');
      let budget = 90000;
      for (const p of [...workspace.files.keys()].filter((f) => /\.(xml|mjcf)$/i.test(f)).sort((a, b) => (a === workspace.main ? -1 : b === workspace.main ? 1 : 0))) {
        const txt = workspace.readText(p);
        if (budget <= 0) { L.push('', `## ${p} (길어서 생략)`); continue; }
        L.push('', `## MJCF 파일 ${p}${p === workspace.main ? ' (메인)' : ''}`, '```xml', txt.slice(0, budget), txt.length > budget ? '…(이하 생략)' : '', '```');
        budget -= txt.length;
      }
      return L.join('\n');
    };
    /** 스크립트를 지금 화면과 별개인 MjData 로 몇 초 돌려 본다: 오류·발산이면 메시지, 괜찮으면 null */
    const dryRun = async (code: string, seconds = 4): Promise<string | null> => {
      const m = model!, M = mj(), d = new M.MjData(m);
      try {
        if (m.nkey) M.mj_resetDataKeyframe(m, d, 0); else M.mj_resetData(m, d);
        M.mj_forward(m, d);
        const logs: string[] = [];
        const f = compileControl(code, m, (x) => { if (logs.length < 5) logs.push(x); });
        const n = Math.min(Math.ceil(seconds / m.opt.timestep), 40000), t0 = performance.now();
        for (let i = 0; i < n; i++) {
          (d.xfrc_applied as Float64Array).fill(0);
          f(m, d, d.time);
          M.mj_step(m, d);
          if (i % 100 === 0) {
            if (!(d.qpos as Float64Array).every(Number.isFinite)) return `시뮬레이션이 발산했습니다 (t=${d.time.toFixed(2)}초에 qpos 가 NaN/무한대)`;
            if (!(d.ctrl as Float64Array).every(Number.isFinite)) return `ctrl 에 NaN/무한대가 들어갔습니다 (t=${d.time.toFixed(2)}초)`;
            if (performance.now() - t0 > 3000) break;
            if (i % 2000 === 0) await new Promise((r) => setTimeout(r, 0));
          }
        }
        return null;
      } catch (e: any) { return '실행 오류: ' + e.message; }
      finally { try { d.delete(); } catch { /* ignore */ } }
    };
    const AI_SCRIPT_EX = ['모든 관절을 천천히 흔들어 보는 스크립트 만들어줘', '키보드로 조종할 수 있게 해줘', '지금 스크립트가 어떻게 동작하는지 설명해줘', '지금 코드에 주석을 달아줘'];
    const AI_BUILD_EX = ['인사하듯 손을 흔드는 동작', '물건을 집어서 옆으로 옮기는 동작', '주요 관절을 하나씩 끝까지 움직여 보는 동작', '키보드로 관절을 하나씩 조종하게 해줘'];

    // ---------- 🧩 동작 만들기: 자세 타임라인 + 키보드 매핑 → 스크립트 코드 ----------
    let bState: BuilderState | null = null;
    let bSel = -1;                                    // 편집 중인 자세 (-1 = 없음)
    let bUndo: BuilderState | null = null;            // AI 적용 전 상태
    let bUI: { sync: () => void; now: (i: number) => void } | null = null;
    const actIds = () => Array.from({ length: model!.nu }, (_, i): string | number => names.get('actuator', i) || i);
    const readBuilds = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem('pgBuilder') || '{}'); } catch { return {}; } };
    const saveBuild = (st: BuilderState) => {
      const d = readBuilds(), k = draftKey();
      delete d[k]; d[k] = JSON.stringify(st);
      const ks = Object.keys(d); for (const x of ks.slice(0, Math.max(0, ks.length - 30))) delete d[x];
      try { localStorage.setItem('pgBuilder', JSON.stringify(d)); } catch { /* 용량 초과 무시 */ }
    };
    const loadBuild = (): BuilderState => {
      const acts = actIds(), raw = readBuilds()[draftKey()];
      if (raw) { try { return remap(JSON.parse(raw), acts, (j) => view.data!.ctrl[j]).state; } catch { /* 깨진 값은 버림 */ } }
      return emptyState(acts);
    };
    const RESERVED: Record<string, string> = { ' ': '재생/일시정지', f: '화면 맞춤', t: '따라가기', backspace: '리셋', arrowright: '한 스텝' };
    const buildBuilder = () => {
      const m = model!;
      if (!m.nu) return h('div', null, panel('🧩 동작 만들기', 'playground-builder', h('p', { class: 'muted' }, '이 모델에는 액추에이터가 없어 동작을 만들 수 없습니다. MJCF 에디터에서 <actuator>를 추가해 보세요.')));
      const s = (bState ??= loadBuild());
      const persist = () => saveBuild(s);
      const rebuild = () => { tabCache.delete('build'); if (activeTab === 'build') showTab('build'); };
      const takeOver = () => {                       // 슬라이더를 직접 쓰려면 실행 중인 스크립트를 멈춤
        if (script) { haltScript(); toast('실행 중이던 스크립트를 멈추고 직접 조작합니다', 'info', 1800); }
        if (!view.running) { view.running = true; syncTransport(); }
      };

      // --- 자세 잡기 슬라이더 ---
      const sl: { inp: HTMLInputElement; val: HTMLElement }[] = [];
      const grid = h('div', { class: 'slider-grid' });
      for (let i = 0; i < m.nu; i++) {
        const limited = m.actuator_ctrllimited[i];
        const lo = limited ? m.actuator_ctrlrange[2 * i] : -1, hi = limited ? m.actuator_ctrlrange[2 * i + 1] : 1;
        const inp = h('input', { type: 'range', min: String(lo), max: String(hi), step: String((hi - lo) / 400), value: String(view.data!.ctrl[i]) }) as HTMLInputElement;
        const val = h('span', { class: 'sv' }, fmt(view.data!.ctrl[i]));
        inp.oninput = () => {
          takeOver();
          const v = parseFloat(inp.value);
          view.data!.ctrl[i] = v; val.textContent = fmt(v);
          if (bSel >= 0 && s.poses[bSel]) { s.poses[bSel].v[i] = v; persist(); }
        };
        sl.push({ inp, val });
        grid.appendChild(h('div', { class: 'slider-row', tip: `ctrlrange ${fmt(lo)} ~ ${fmt(hi)}${limited ? '' : ' (제한 없음: ±1 표시)'}` }, h('label', null, names.actuator(i)), inp, val));
      }
      const syncSl = () => sl.forEach((x, i) => { x.inp.value = String(view.data!.ctrl[i]); x.val.textContent = fmt(view.data!.ctrl[i]); });
      const editing = h('div', { class: 'small pose-editing' });

      // --- 자세 목록 ---
      const list = h('div', { class: 'pose-list' });
      const total = h('span', { class: 'muted small' });
      const applyPose = (i: number) => { const p = s.poses[i]; if (!p) return; view.data!.ctrl.set(p.v); syncSl(); };
      const selectPose = (i: number) => {
        if (bSel === i) bSel = -1;
        else { bSel = i; takeOver(); applyPose(i); }
        render();
      };
      const move = (i: number, d: number) => {
        const j = i + d; if (j < 0 || j >= s.poses.length) return;
        [s.poses[i], s.poses[j]] = [s.poses[j], s.poses[i]];
        if (bSel === i) bSel = j; else if (bSel === j) bSel = i;
        persist(); render();
      };
      const iconBtn = (label: string, tip: string, fn: () => void) => h('button', { class: 'icon-btn small', tip, onclick: (e: MouseEvent) => { e.stopPropagation(); fn(); } }, label);
      const render = () => {
        clear(list);
        if (!s.poses.length) list.appendChild(h('p', { class: 'muted small' }, '아직 자세가 없습니다. 위 슬라이더로 자세를 잡고 ', h('b', null, '+ 현재 자세 추가'), '를 누르세요.'));
        s.poses.forEach((p, i) => {
          const name = h('input', { class: 'input pose-name', value: p.name }) as HTMLInputElement;
          name.onchange = () => { p.name = name.value.trim() || `자세 ${i + 1}`; persist(); };
          const row = h('div', { class: 'pose-row' + (i === bSel ? ' sel' : ''), 'data-i': String(i), tip: '클릭하면 이 자세를 불러와 편집합니다 (다시 클릭하면 편집 끝)' },
            h('span', { class: 'pose-no' }, String(i + 1)), name,
            h('label', { class: 'pose-f', tip: i === 0 ? '시작 자세(또는 반복할 때는 마지막 자세)에서 이 자세로 옮겨 가는 시간' : '앞 자세에서 이 자세로 옮겨 가는 시간' }, '이동', num(p.move, (v) => { p.move = Math.max(0, v); persist(); sumUp(); }, { step: 0.1, min: 0, width: '58px' }), 's'),
            h('label', { class: 'pose-f', tip: '이 자세에 머무는 시간' }, '머묾', num(p.hold, (v) => { p.hold = Math.max(0, v); persist(); sumUp(); }, { step: 0.1, min: 0, width: '58px' }), 's'),
            select((Object.keys(EASE_LABEL) as Ease[]).map((e) => ({ value: e, label: EASE_LABEL[e] })), p.ease, (v) => { p.ease = v; persist(); }),
            h('span', { class: 'pose-btns' },
              iconBtn('↑', '앞으로', () => move(i, -1)), iconBtn('↓', '뒤로', () => move(i, 1)),
              iconBtn('⧉', '복제', () => { s.poses.splice(i + 1, 0, { ...p, name: p.name + ' 복사', v: [...p.v] }); bSel = i + 1; persist(); render(); }),
              iconBtn('🗑', '삭제', () => { s.poses.splice(i, 1); if (bSel === i) bSel = -1; else if (bSel > i) bSel--; persist(); render(); })));
          row.onclick = (e) => { if (/^(INPUT|SELECT|OPTION|BUTTON)$/.test((e.target as HTMLElement).tagName)) return; selectPose(i); };
          list.appendChild(row);
        });
        sumUp();
        editing.textContent = bSel >= 0 ? `✏ 「${s.poses[bSel].name}」 편집 중 — 슬라이더를 움직이면 이 자세가 바뀝니다. 목록에서 다시 클릭하면 편집을 끝냅니다.`
          : '슬라이더로 자세를 잡은 뒤 「+ 현재 자세 추가」. 목록의 자세를 클릭하면 불러와서 고칠 수 있습니다.';
        editing.classList.toggle('on', bSel >= 0);
      };
      const sumUp = () => {
        const sec = s.poses.reduce((a, p) => a + p.move + p.hold, 0);
        total.textContent = s.poses.length ? `${s.loop ? '한 바퀴' : '전체'} ${sec.toFixed(1)}초` : '';
      };
      const addPose = () => {
        s.poses.push({ name: `자세 ${s.poses.length + 1}`, move: 1, hold: 0.5, ease: 'smooth', v: Array.from(view.data!.ctrl.subarray(0, m.nu) as Float64Array) });
        bSel = -1; persist(); render();
        toast(`자세 ${s.poses.length} 을(를) 추가했습니다`, 'ok', 1200);
      };

      // --- 키보드 매핑 ---
      const keyRows = h('div', { class: 'key-rows' });
      const keySum = h('div', { class: 'muted small' });
      const renderKeys = () => {
        clear(keyRows);
        if (!s.keys.length) keyRows.appendChild(h('p', { class: 'muted small' }, '아직 없습니다. ', h('b', null, '+ 키 추가'), '로 키와 액추에이터를 짝지으세요. 예: W → 왼쪽 바퀴 +1, W → 오른쪽 바퀴 +1'));
        s.keys.forEach((k, i) => {
          const cap = h('input', { class: 'input key-cap', value: k.key ? keyLabel(k.key) : '', placeholder: '키', readonly: '', tip: '클릭한 뒤 쓸 키를 누르세요 (Esc: 취소)' }) as HTMLInputElement;
          const warnFor = () => { const r = RESERVED[k.key]; cap.classList.toggle('warn', !!r); cap.title = r ? `플레이그라운드 단축키(${r})와 겹칩니다` : ''; };
          cap.onkeydown = (e) => {
            e.preventDefault(); e.stopPropagation();
            const key = e.key.toLowerCase();
            if (key === 'escape' || key === 'tab') { cap.blur(); return; }
            k.key = key; cap.value = keyLabel(key); warnFor(); persist(); keySum.textContent = summary(); cap.blur();
          };
          warnFor();
          const lo = m.actuator_ctrllimited[k.act] ? m.actuator_ctrlrange[2 * k.act] : -1, hi = m.actuator_ctrllimited[k.act] ? m.actuator_ctrlrange[2 * k.act + 1] : 1;
          keyRows.appendChild(h('div', { class: 'key-row' }, cap,
            select(s.acts.map((_, j) => ({ value: String(j), label: names.actuator(j) })), String(k.act), (v) => { k.act = +v; k.v = (k.v < 0 ? -1 : 1) * keyStep(k.act); persist(); renderKeys(); }),
            select((Object.keys(KEY_MODE_LABEL) as KeyMode[]).map((x) => ({ value: x, label: KEY_MODE_LABEL[x] })), k.mode, (v) => { k.mode = v; persist(); keySum.textContent = summary(); }),
            h('span', { class: 'key-v', tip: `더할 값 (이 액추에이터 범위 ${fmt(lo)} ~ ${fmt(hi)})` }, num(k.v, (v) => { k.v = v; persist(); keySum.textContent = summary(); }, { step: (hi - lo) / 20 || 0.05, width: '70px' })),
            iconBtn('🗑', '삭제', () => { s.keys.splice(i, 1); persist(); renderKeys(); })));
        });
        keySum.textContent = summary();
      };
      /** 키 한 줄의 기본 값: 액추에이터 범위의 1/4 (범위가 없으면 0.5) */
      const keyStep = (j: number) => { const span = m.actuator_ctrllimited[j] ? m.actuator_ctrlrange[2 * j + 1] - m.actuator_ctrlrange[2 * j] : 2; return Math.round(span / 4 * 1e4) / 1e4 || 0.5; };
      const summary = () => { const t = keysText(s, (a) => names.actuator(s.acts.indexOf(a))); return t ? '⌨ ' + t : ''; };
      const addKey = () => {
        s.keys.push({ key: '', act: 0, mode: 'hold', v: keyStep(0) });
        persist(); renderKeys();
        (keyRows.querySelector('.key-row:last-child .key-cap') as HTMLInputElement | null)?.focus();
      };

      // --- 실행·내보내기 ---
      const nameIn = h('input', { class: 'input', value: s.name, style: 'width:140px', tip: '동작 이름 (내 스크립트로 저장할 때 버튼 이름)' }) as HTMLInputElement;
      nameIn.onchange = () => { s.name = nameIn.value.trim() || '내 동작'; persist(); };
      const ready = () => { if (!s.poses.length && !s.keys.some((k) => k.key)) { toast('자세나 키를 하나 이상 추가하세요', 'warn'); return false; } return true; };
      const runIt = () => { if (!ready()) return; bSel = -1; render(); startScript(generate(s), s.name, 'build', 'build'); };
      const toTab = () => {
        const code = generate(s);
        writeDraft(code); showInTab(code, KIND_LABEL.build + s.name); showTab('script');
        toast('스크립트 탭에 코드를 넣었습니다 — 직접 고쳐서 ▶ 적용할 수 있습니다', 'ok', 2500);
      };
      const saveMine = async () => {
        if (!ready()) return;
        const n = await promptDlg('내 스크립트로 저장', '파일 이름 (scripts/ 폴더에 저장 — 제어 탭의 "내 스크립트" 버튼으로 실행)', s.name.replace(/[^\w가-힣-]+/g, '_'));
        if (!n) return;
        const path = 'scripts/' + n.replace(/\.js$/i, '') + '.js';
        s.name = nameIn.value = n.replace(/\.js$/i, ''); persist();
        workspace.writeFile(path, generate(s), true);
        workspace.emit('script');
        toast(`${path} 에 저장했습니다`, 'ok', 2500);
      };
      const loadSel = h('select', { class: 'input', tip: '동작 만들기로 만든 스크립트를 다시 열어 고칩니다' }) as HTMLSelectElement;
      const fillLoad = () => {
        clear(loadSel);
        loadSel.appendChild(h('option', { value: '' }, '불러오기…'));
        for (const sc of myScripts()) if (isBuilderCode(sc.code)) loadSel.appendChild(h('option', { value: 'f:' + sc.path }, '📜 ' + sc.name));
        const cur = tabEd?.value ?? readDrafts()[draftKey()];
        if (cur && isBuilderCode(cur)) loadSel.appendChild(h('option', { value: 'tab' }, '✏ 스크립트 탭의 코드'));
        if (loadSel.options.length === 1) loadSel.appendChild(h('option', { value: '', disabled: true }, '(동작 만들기로 만든 스크립트가 없습니다)'));
      };
      loadSel.onfocus = fillLoad;
      loadSel.onchange = () => {
        const v = loadSel.value; loadSel.value = '';
        if (!v) return;
        const code = v === 'tab' ? (tabEd?.value ?? readDrafts()[draftKey()] ?? '') : workspace.readText(v.slice(2));
        try {
          const r = remap(parse(code), actIds(), (j) => view.data!.ctrl[j]);
          Object.assign(s, r.state); bSel = -1; persist(); rebuild();
          toast(r.dropped ? `불러왔습니다 — 이 모델에 없는 액추에이터 ${r.dropped}개는 뺐습니다` : '불러왔습니다', r.dropped ? 'warn' : 'ok', 3000);
        } catch (e: any) { toast('불러오지 못했습니다: ' + e.message, 'error', 4000); }
      };
      fillLoad();
      const clearAll = async () => {
        if (!(await confirmDlg('새로 시작', '지금 만든 자세와 키 설정을 모두 지웁니다. (저장한 내 스크립트는 그대로)', '지우기', true))) return;
        bState = emptyState(actIds()); bSel = -1; saveBuild(bState); rebuild();
      };

      const undoBtn = h('button', { class: 'btn small', tip: 'AI 가 적용하기 전 상태로 되돌립니다', style: bUndo ? '' : 'display:none', onclick: () => { if (!bUndo) return; Object.assign(s, bUndo); bUndo = null; bSel = -1; persist(); rebuild(); } }, '↶ 되돌리기');
      const checkJson = async (blk: string): Promise<string | null> => {
        let st: BuilderState;
        try { st = fromJson(JSON.parse(blk), actIds()); } catch (e: any) { return 'JSON 형식 오류: ' + e.message; }
        const bad: string[] = [];
        st.poses.forEach((p, i) => p.v.forEach((v, j) => {
          if (m.actuator_ctrllimited[j] && (v < m.actuator_ctrlrange[2 * j] - 1e-6 || v > m.actuator_ctrlrange[2 * j + 1] + 1e-6)) bad.push(`poses[${i}].v[${j}] (${names.actuator(j)}) = ${v} 이 ctrlrange ${fmt(m.actuator_ctrlrange[2 * j])} ~ ${fmt(m.actuator_ctrlrange[2 * j + 1])} 밖입니다`);
        }));
        if (bad.length) return bad.slice(0, 6).join('\n');
        return dryRun(generate(st), Math.min(8, Math.max(3, st.poses.reduce((a, p) => a + p.move + p.hold, 0))));
      };
      const applyJson = (blk: string, run: boolean) => {
        let st: BuilderState;
        try { st = fromJson(JSON.parse(blk), actIds()); } catch (e: any) { toast('적용하지 못했습니다: ' + e.message, 'error', 5000); return; }
        bUndo = JSON.parse(JSON.stringify(s));
        Object.assign(s, st); bSel = -1; persist();
        if (run) startScript(generate(s), s.name, 'build', 'build');
        rebuild();
        toast(`「${s.name}」 — 자세 ${s.poses.length}개, 키 ${s.keys.length}개를 적용했습니다`, 'ok', 2500);
      };
      const box = h('div', null,
        panel('🧩 동작 만들기', 'playground-builder',
          h('p', { class: 'small muted' }, '코드 없이 자세를 순서대로 쌓고 키보드를 짝지어 동작을 만듭니다. 만든 동작은 스크립트 코드로 바뀌어 실행·저장됩니다.'),
          h('div', { class: 'row gap wrap' },
            h('button', { class: 'btn primary small', tip: '리셋한 뒤 만든 동작을 실행합니다', onclick: runIt }, '▶ 실행'),
            h('button', { class: 'btn small', onclick: () => { if (active?.kind === 'build') stopScript(); } }, '■ 정지'),
            nameIn,
            h('button', { class: 'btn small', tip: '워크스페이스 scripts/ 폴더에 저장 — 제어 탭 "내 스크립트" 버튼으로 실행, MJCF 에디터에서 편집', onclick: saveMine }, '💾 내 스크립트로 저장'),
            h('button', { class: 'btn small', tip: '만든 코드를 스크립트 탭에 띄워 직접 고칩니다', onclick: toTab }, '📝 코드 보기'),
            loadSel,
            h('button', { class: 'btn small', onclick: clearAll }, '새로 시작'), undoBtn)),
        panel('🤖 AI로 만들기 (Claude Code)', 'playground-ai',
          aiChat({ mode: 'builder', key: 'b:' + draftKey(), examples: AI_BUILD_EX, check: checkJson, apply: applyJson,
            context: () => modelContext() + '\n\n## 동작 만들기의 지금 상태 (ACTS = 액추에이터 번호 순서, v 배열도 이 순서)\n```json\n' + JSON.stringify({ name: s.name, loop: s.loop, smooth: s.smooth, poses: s.poses, keys: s.keys }) + '\n```' })),
        panel('1. 자세 타임라인', 'playground-builder',
          grid, editing,
          h('div', { class: 'row gap wrap' },
            h('button', { class: 'btn small primary', onclick: addPose }, '+ 현재 자세 추가'),
            checkbox('반복', s.loop, (v) => { s.loop = v; persist(); sumUp(); }, '마지막 자세 다음에 첫 자세로 돌아가 계속 반복합니다'),
            total),
          list),
        panel('2. 키보드 매핑', 'playground-builder',
          h('p', { class: 'small muted' }, '실행 중에 3D 화면을 한 번 클릭한 뒤 키를 누르세요. 키 값은 타임라인 값(자세가 없으면 시작 값)에 더해집니다. 같은 키를 여러 줄에 쓰면 한 키로 여러 액추에이터를 움직입니다.'),
          keyRows,
          h('div', { class: 'row gap wrap' },
            h('button', { class: 'btn small', onclick: addKey }, '+ 키 추가'),
            h('label', { class: 'pose-f', tip: "'누르는 동안' 값이 목표에 다가가는 시간상수. 작을수록 즉각, 클수록 부드럽게" }, '반응', num(s.smooth, (v) => { s.smooth = Math.max(0.01, v); persist(); }, { step: 0.05, min: 0.01, width: '58px' }), 's')),
          keySum));
      render(); renderKeys();
      let nowI = -2;
      bUI = {
        sync: syncSl,
        now: (i) => { if (i === nowI) return; nowI = i; list.querySelectorAll<HTMLElement>('.pose-row').forEach((r) => r.classList.toggle('now', +r.dataset.i! === i)); },
      };
      return box;
    };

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
      if (activeTab === 'ground' && feetUI && frameN % 8 === 0) feetUI();
      if (activeTab === 'ctrl' && (script || polRun) && frameN % 3 === 0) syncCtrl();
      if (activeTab === 'build' && bUI && frameN % 3 === 0) {
        if (script) bUI.sync();
        bUI.now(active?.kind === 'build' && bState ? poseAt(bState, d.time) : -1);
      }
      if (activeTab === 'rec' && recInfo && recording && frameN % 15 === 0) recInfo.textContent = `녹화 중… ${recording.length}행`;
    });

    const load = (keepCam = false, reason = '') => {
      clear(msg);
      tabCache.clear();
      tabEd = null; tabSrc = null;
      bState = null; bSel = -1; bUI = null; bUndo = null; feetUI = null;
      const hadPolicy = !!polRun;
      stopPolicy();
      const r = compileWithTerrain();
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
      if (hadPolicy && reason !== 'load') startPolicy(false);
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
    return () => { void stopRec(); stopPolicy(); off(); view.dispose(); window.removeEventListener('keydown', key); setThumbProvider(null); };
  },
};
