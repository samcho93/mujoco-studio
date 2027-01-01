// 🧠 강화학습 — 과제(관측·행동·보상·종료·랜덤화)를 GUI 로 정의하고, 3D 화면에서 시험하고,
// Python 학습 패키지로 내보내고, 학습된 정책(ONNX)을 불러와 돌려 본다.
import * as THREE from 'three';
import type { Page } from '../main';
import { h, clear, panel, fmt, helpBtn, toast, checkbox, num, select, dragSplit, confirmDlg } from '../ui/dom';
import { SimView } from '../ui/simview';
import { workspace } from '../core/workspace';
import { compileWorkspace, errorBanner } from './common';
import { mj, type MjModel } from '../core/mujoco';
import { LiveChart } from '../ui/chart';
import { download, pickFiles } from '../core/files';
import { go } from '../core/actions';
import {
  type RlSpec, type ObsType, type RewType, type Preset, type Axis, type StepInfo,
  defaultSpec, sanitizeSpec, suggestPreset, RlEnv, evaluatePolicy, obsLabels, mulberry32,
  OBS_LABEL, REW_LABEL, REW_PENALTY, PRESET_LABEL, freeRoot, bodyName, siteName, actName, homeCtrl, detectFeet,
} from '../core/rl';
import { OnnxModel } from '../core/onnx';
import { ViewRunner, POLICY_PATH, SPEC_PATH, loadWorkspacePolicy, policyEnvSpec, type ActFn } from '../ui/rlDriver';
import { trainingZip } from '../core/rlExport';
import { LiveLink, LIVE_DEFAULT_URL, fmtSteps } from '../ui/rlLive';

type Source = 'zero' | 'random' | 'policy';
const SOURCE_LABEL: Record<Source, string> = { zero: '0 행동 (기본 자세 유지)', random: '무작위 행동', policy: '🧠 학습된 정책' };
const OBS_ORDER: ObsType[] = ['joint_pos', 'joint_vel', 'body_height', 'body_gravity', 'root_linvel', 'root_angvel', 'last_action', 'phase', 'sensors', 'target_delta'];
const OBS_DEFAULT_SCALE: Partial<Record<ObsType, number>> = { joint_vel: 0.1, root_angvel: 0.25 };
const REW_ORDER: RewType[] = ['forward_vel', 'alive', 'upright', 'height', 'pose', 'reach', 'feet_air_time', 'gait', 'lateral_vel', 'vertical_vel', 'yaw_rate', 'action_l2', 'action_rate', 'joint_vel', 'energy'];
const REW_PARAMS: Partial<Record<RewType, { target?: string; sigma?: string; window?: string }>> = {
  forward_vel: { target: '목표 속도 m/s (0 = 빠를수록 좋음)', sigma: '허용 폭 m/s', window: '평균 창 s — 최근 이 시간 동안의 평균 속도로 잼 (0 = 순간 속도). 앞뒤로 흔들기만 해서 점수를 얻는 것을 막습니다 (보행 로봇은 0.5 권장)' },
  height: { target: '목표 높이 m' },
  reach: { sigma: '폭 m (0 = −거리, >0 = exp 보너스)' },
  feet_air_time: { target: '목표 공중 시간 s — 발이 땅에 닿을 때 (공중에 있던 시간 − 목표)를 받음. 짧게 종종걸음하면 벌점' },
  gait: { target: '주기 s — 0 이면 보행 박자 관측의 주기. 발마다 정한 위상에 맞게 디디고 들면 +1 (발 수로 나눔)' },
};
const GAIT_REW = (t: string) => t === 'feet_air_time' || t === 'gait';
const specKey = (s: any) => { const { model: _m, name: _n, ...rest } = s ?? {}; return JSON.stringify(rest); };

export const rlPage: Page = {
  id: 'rl', title: '강화학습', icon: '🧠', help: 'rl', desc: '관측·보상을 정의하고 학습 패키지를 내보내 학습한 정책을 실행',
  mount(el) {
    const center = h('div', { class: 'center' });
    const msg = h('div', { class: 'msg-host' });
    const transport = h('div', { class: 'transport' });
    const tabsHead = h('div', { class: 'tabs' });
    const tabsBody = h('div', { class: 'tab-body' });
    const right = h('div', { class: 'side right wide rl-side' }, tabsHead, tabsBody);
    const split = h('div', { class: 'split-v', tip: '드래그해서 오른쪽 패널 너비 조절 · 더블클릭하면 기본 너비' });
    el.append(h('div', { class: 'two-col' }, h('div', { class: 'center-col' }, msg, transport, center), split, right));
    let sideW = parseFloat(localStorage.getItem('rlSideW') || '') || 380;
    const applySideW = () => { sideW = Math.max(300, Math.min(window.innerWidth * 0.7, sideW)); right.style.width = `${sideW}px`; };
    applySideW();
    dragSplit(split, (dx) => { sideW -= dx; applySideW(); }, () => localStorage.setItem('rlSideW', String(Math.round(sideW))));
    split.ondblclick = () => { sideW = 380; applySideW(); localStorage.removeItem('rlSideW'); };

    const view = new SimView(center, { physics: true, perturb: true, helpId: 'view-controls' });
    view.onUnstable = (m) => { toast(m, 'error', 6000); resetEpisode(); };
    const M = mj();

    let model: MjModel | null = null;
    let spec: RlSpec | null = null;
    let runner: ViewRunner | null = null;
    let source: Source = 'zero';
    let policy: OnnxModel | null = null;
    let rand = localStorage.getItem('rlRand') !== '0';
    let activeTab = 'task';
    let rnd = mulberry32(12345);
    // 실행 상태 표시
    let lastInfo: StepInfo | null = null;
    let episodes: { ret: number; len: number; reason: string }[] = [];
    let epCount = 0;
    let chart: LiveChart | null = null;
    let liveEls: { step: HTMLElement; ret: HTMLElement; rew: HTMLElement; terms: HTMLElement; hist: HTMLElement } | null = null;
    // 학습 실시간 보기 (Python train.py 의 live 서버)
    let live: LiveLink | null = null;
    let livePending: OnnxModel | null = null;
    let liveRender: (() => void) | null = null;
    let policyRender: (() => void) | null = null;

    // ---------- 목표점 표시 ----------
    const marker = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshStandardMaterial({ color: 0x33d17a, transparent: true, opacity: 0.55, emissive: 0x114422 }));
    marker.visible = false;
    view.vp.scene.add(marker);

    // ---------- transport ----------
    const playBtn = h('button', { class: 'btn primary', tip: '재생 / 일시정지 (Space)' }, '▶ 재생');
    const syncTransport = () => { playBtn.textContent = view.running ? '⏸ 일시정지' : '▶ 재생'; playBtn.classList.toggle('primary', !view.running); };
    playBtn.onclick = () => { view.running = !view.running; syncTransport(); };
    const srcSel = select((Object.keys(SOURCE_LABEL) as Source[]).map((v) => ({ value: v, label: SOURCE_LABEL[v] })), source, (v) => setSource(v));
    srcSel.setAttribute('tip', '3D 화면에서 행동을 누가 정할지: 0 행동·무작위 행동으로 과제(보상·종료)를 점검하고, 학습한 정책을 불러오면 그 정책으로 돌립니다');
    const dragHint = h('span', { class: 'muted small' }, 'Ctrl+드래그: 밀어 보기');
    const liveBadge = h('button', { class: 'badge live-badge', style: 'display:none', tip: '학습 실시간 보기 — 3D 화면의 정책이 학습 중인 최신 정책으로 바뀝니다 (누르면 학습 탭)', onclick: () => showTab('train') });
    const speedSel = select(['0.25', '0.5', '1', '2', '4'].map((v) => ({ value: v, label: v + 'x' })), '1', (v) => (view.speed = parseFloat(v)));
    transport.append(
      playBtn,
      h('button', { class: 'btn', tip: '새 에피소드 (Backspace) — 시작 자세 + 노이즈·랜덤화', onclick: () => resetEpisode() }, '↺ 새 에피소드'),
      h('span', { class: 'tb-lbl' }, '행동'), srcSel,
      h('span', { class: 'tb-lbl', tip: '시뮬레이션 속도 배율' }, '속도'), speedSel,
      checkbox('랜덤화', rand, (v) => { rand = v; localStorage.setItem('rlRand', v ? '1' : '0'); if (runner) runner.rand = v; resetEpisode(); }, '초기 노이즈·마찰·질량 랜덤화·밀기를 켭니다 (학습과 같은 조건)'),
      h('div', { class: 'grow' }),
      liveBadge,
      dragHint,
      helpBtn('rl'));

    // ---------- 명세 저장 / 러너 ----------
    let saveTimer = 0;
    const saveSpec = () => {
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        if (!spec) return;
        workspace.writeFile(SPEC_PATH, JSON.stringify(spec, null, 2), true);
        workspace.emit('rl');
      }, 300);
    };
    const makeAct = (): ActFn => {
      if (source === 'policy' && policy && runner) {
        const p = policy, n = runner.env.actDim;
        return (o) => {
          try { return p.run(o); } catch (e: any) { toast('정책 실행 오류: ' + e.message, 'error', 5000); setSource('zero'); return new Float64Array(n); }
        };
      }
      if (source === 'random') return () => Array.from({ length: runner?.env.actDim ?? 0 }, () => 2 * rnd() - 1);
      return () => new Float64Array(runner?.env.actDim ?? 0);
    };
    const rebuildRunner = (reset = true) => {
      runner?.dispose();
      runner = null;
      if (!model || !view.data || !spec) return;
      try {
        runner = new ViewRunner(model, view.data, spec, () => []);
      } catch (e: any) { msg.appendChild(h('div', { class: 'error-banner' }, '⚠ 환경 오류: ' + e.message)); return; }
      runner.rand = rand;
      runner.act = makeAct();
      runner.onStep = (info) => { lastInfo = info; if (activeTab === 'run') chart?.push(runner!.env.steps * runner!.env.ctrlDt, [info.reward, runner!.env.ret / Math.max(1, runner!.env.steps)]); };
      runner.onEpisode = (ret, len, reason) => {
        epCount++;
        episodes.unshift({ ret, len, reason });
        episodes = episodes.slice(0, 8);
        if (livePending) {
          policy = livePending; livePending = null;
          if (runner && source === 'policy') runner.act = makeAct();
          updateLiveBadge(); liveRender?.(); policyRender?.();
        }
      };
      if (source === 'policy' && !policyFits()) setSource('zero', false);
      if (reset) resetEpisode();
      updateSummary();
    };
    const resetEpisode = () => {
      if (!runner) return;
      runner.reset();
      view.scene?.update(view.data!);
      lastInfo = null;
      chart?.clear();
      if (!view.running) view.forward();
    };
    const policyFits = () => !!policy && !!runner && policy.obsDim === runner.env.obsDim && (policy.actDim < 0 || policy.actDim === runner.env.actDim);
    const setSource = (s: Source, reset = true) => {
      if (s === 'policy') {
        if (!policy) { toast('먼저 학습 탭에서 정책(.onnx)을 불러오세요', 'warn'); s = 'zero'; }
        else if (!policyFits()) { toast(`정책의 관측 ${policy.obsDim}개 / 행동 ${policy.actDim}개가 지금 과제(관측 ${runner?.env.obsDim}, 행동 ${runner?.env.actDim})와 다릅니다 — 학습 탭에서 '정책의 과제 명세로 바꾸기'를 누르세요`, 'warn', 7000); s = 'zero'; }
      }
      source = s;
      srcSel.value = s;
      if (runner) runner.act = makeAct();
      if (reset) resetEpisode();
      if (s !== 'zero' && !view.running) { view.running = true; syncTransport(); }
    };
    // ---------- 학습 실시간 보기 ----------
    const updateLiveBadge = () => {
      liveBadge.style.display = live ? '' : 'none';
      dragHint.style.display = live ? 'none' : '';
      if (!live) return;
      const st = live.status;
      liveBadge.className = 'badge live-badge' + (live.state === 'ok' ? ' on' : live.state === 'lost' && !st?.done ? ' warn' : '');
      liveBadge.textContent = live.state === 'connecting' ? '📡 연결 중…'
        : live.policySteps ? `📡 ${fmtSteps(live.policySteps)} 스텝 정책${livePending ? ' (곧 새 정책)' : ''}${live.state === 'lost' ? (st?.done ? ' · 학습 끝' : ' · 응답 없음') : ''}`
        : live.state === 'lost' ? '📡 응답 없음' : '📡 첫 정책을 기다리는 중';
    };
    const connectLive = async (url: string) => {
      if (!model) return;
      const link = new LiveLink(url);
      let remote: any;
      try { remote = await link.spec(); } catch (e: any) {
        toast(`학습 서버(${link.url})에 연결하지 못했습니다 — train.py 가 실행 중인지, 주소가 맞는지 확인하세요. (${e.message})`, 'error', 8000);
        return;
      }
      if (specKey(remote) !== specKey(spec)) {
        if (await confirmDlg('학습 중인 과제와 다릅니다', '지금 열린 과제 명세가 학습 중인 것과 다릅니다. 학습 중인 명세로 바꿀까요? (정책을 제대로 보려면 바꿔야 합니다)', '바꾸기')) {
          const r = sanitizeSpec(M, model!, remote);
          for (const x of r.issues) toast(x, 'warn', 5000);
          spec = r.spec; saveSpec(); rebuildRunner();
        }
      }
      live?.stop();
      live = link; livePending = null;
      let first = true;
      const upd = () => { updateLiveBadge(); liveRender?.(); };
      link.onStatus = upd;
      link.onState = upd;
      link.onPolicy = (p, bytes) => {
        workspace.writeFile(POLICY_PATH, bytes, true); workspace.emit('rl');
        if (first) {
          first = false; policy = p; livePending = null;
          setSource('policy');
          if (!view.running) { view.running = true; syncTransport(); }
        } else if (source === 'policy' && runner && runner.env.steps > 0) livePending = p; // 다음 에피소드부터
        else { policy = p; if (runner && source === 'policy') runner.act = makeAct(); }
        updateSummary(); upd(); policyRender?.();
      };
      link.start();
      upd();
      toast(`학습 서버에 연결했습니다 (${link.url})`, 'ok');
    };
    const disconnectLive = () => { live?.stop(); live = null; livePending = null; updateLiveBadge(); liveRender?.(); };

    view.beforeStep.add(() => runner?.before());
    view.afterStep.add(() => runner?.after());

    const changed = (rebuild = true) => { msg.querySelector('.spec-fix')?.remove(); saveSpec(); if (rebuild) { rebuildRunner(); refreshTab(); } else updateSummary(); };

    // ---------- tabs ----------
    const TABS: [string, string, () => HTMLElement][] = [
      ['task', '과제', () => buildTask()],
      ['reward', '보상·종료', () => buildReward()],
      ['run', '▶ 시험', () => buildRun()],
      ['train', '🎓 학습', () => buildTrain()],
    ];
    const showTab = (id: string) => {
      activeTab = id;
      for (const b of Array.from(tabsHead.children)) b.classList.toggle('active', (b as HTMLElement).dataset.tab === id);
      clear(tabsBody);
      liveEls = null; chart = null; liveRender = null; policyRender = null;
      if (!model || !spec) return;
      tabsBody.appendChild(TABS.find((t) => t[0] === id)![2]());
    };
    const refreshTab = () => showTab(activeTab);
    for (const [id, label] of TABS) tabsHead.appendChild(h('button', { class: 'tab', 'data-tab': id, onclick: () => showTab(id) }, label));

    const summaryEl = h('div', { class: 'rl-summary' });
    const updateSummary = () => {
      clear(summaryEl);
      if (!runner || !spec) return;
      const e = runner.env;
      summaryEl.append(
        h('span', { class: 'badge on' }, `관측 ${e.obsDim}`), h('span', { class: 'badge on' }, `행동 ${e.actDim}`),
        h('span', { class: 'badge' }, `제어 ${(e.ctrlDt * 1000).toFixed(0)} ms`), h('span', { class: 'badge' }, `최대 ${e.maxSteps} 스텝`),
        policy ? h('span', { class: 'badge' + (policyFits() ? ' on' : ' warn') }, policyFits() ? '정책 맞음' : '정책 안 맞음') : '');
    };

    // ---------- 과제 탭 ----------
    const bodyOptions = (m: MjModel) => [{ value: '', label: '(없음)' }, ...Array.from({ length: m.nbody - 1 }, (_, i) => ({ value: bodyName(m, i + 1), label: bodyName(m, i + 1) }))];
    const buildTask = () => {
      const m = model!, s = spec!;
      const box = h('div');
      box.appendChild(summaryEl);
      updateSummary();
      // 프리셋
      let pick: Preset = (s.preset as Preset) in PRESET_LABEL ? (s.preset as Preset) : 'custom';
      const presetSel = select((Object.keys(PRESET_LABEL) as Preset[]).map((v) => ({ value: v, label: PRESET_LABEL[v] + (v === suggestPreset(m) ? ' ★' : '') })), pick, (v) => (pick = v));
      box.appendChild(panel('과제 프리셋', 'rl', presetSel,
        h('div', { class: 'row gap' },
          h('button', { class: 'btn small primary', onclick: async () => {
            if (!await confirmDlg('프리셋 적용', `'${PRESET_LABEL[pick]}' 기본값으로 관측·행동·보상·종료를 모두 바꿉니다.`, '적용')) return;
            spec = defaultSpec(M, m, pick); changed();
          } }, '이 프리셋으로 다시 만들기'),
          h('span', { class: 'muted small' }, '★ = 이 모델에 추천')),
        h('p', { class: 'muted small' }, '프리셋으로 시작한 뒤 아래에서 하나씩 고치세요. 바꾼 내용은 프로젝트의 rl/env.json 에 저장됩니다.')));
      // 기준 바디·축
      const sites = [{ value: '', label: '(바디 원점 사용)' }, ...Array.from({ length: m.nsite }, (_, i) => ({ value: siteName(m, i), label: siteName(m, i) }))];
      box.appendChild(panel('기준', 'rl',
        h('div', { class: 'field-row', tip: '보상(속도·높이·기울기)·종료·관측이 이 바디를 봅니다. 보통 몸통(걷기), 막대(균형), 팔 끝(도달)' }, h('span', null, '기준 바디'), select(bodyOptions(m), s.body, (v) => { s.body = v; changed(); })),
        h('div', { class: 'field-row', tip: '전진 속도·옆 미끄러짐을 잴 방향 (월드 좌표)' }, h('span', null, '전진 방향'), select((['x', '-x', 'y', '-y'] as Axis[]).map((v) => ({ value: v, label: v })), s.axis, (v) => { s.axis = v; changed(false); })),
        m.nsite ? h('div', { class: 'field-row', tip: '목표 도달에 쓸 점 (팔 끝 site)' }, h('span', null, '도달 점(site)'), select(sites, s.site, (v) => { s.site = v; changed(); })) : null));
      // 시간·시작
      const keys = [{ value: '-1', label: '설계 자세 (qpos0)' }, ...Array.from({ length: m.nkey }, (_, k) => ({ value: String(k), label: `키프레임 ${k}` }))];
      const ms = h('span', { class: 'muted small' });
      const upMs = () => { ms.textContent = `= ${(s.frame_skip * m.opt.timestep * 1000).toFixed(1)} ms (${(1 / (s.frame_skip * m.opt.timestep)).toFixed(0)} Hz)`; };
      upMs();
      box.appendChild(panel('시간과 시작 자세', 'rl',
        h('div', { class: 'field-row', tip: '행동 한 번에 진행할 물리 스텝 수. 실제 로봇의 제어 주기에 맞추세요 (보통 20 ms = 50 Hz)' }, h('span', null, '제어 주기'), num(s.frame_skip, (v) => { s.frame_skip = Math.max(1, Math.round(v)); upMs(); changed(); }, { step: 1, min: 1, width: '70px' }), h('span', { class: 'muted small' }, '스텝'), ms),
        h('div', { class: 'field-row' }, h('span', null, '에피소드 길이'), num(s.episode_s, (v) => { s.episode_s = Math.max(0.1, v); changed(); }, { step: 1, min: 0.1, width: '70px' }), h('span', { class: 'muted small' }, '초')),
        h('div', { class: 'field-row' }, h('span', null, '시작 자세'), select(keys, String(s.init.key), (v) => { s.init.key = Number(v); s.action.home = homeCtrl(M, m, s.init.key, s.action.actuators); changed(); })),
        h('div', { class: 'field-row', tip: '에피소드마다 관절 위치·속도에 더할 균일 노이즈 폭 (rad, m, rad/s). 같은 자세만 외우지 않게 합니다' }, h('span', null, '시작 노이즈'),
          num(s.init.qpos_noise, (v) => { s.init.qpos_noise = Math.max(0, v); changed(false); }, { step: 0.01, min: 0, width: '70px' }), h('span', { class: 'muted small' }, '위치'),
          num(s.init.qvel_noise, (v) => { s.init.qvel_noise = Math.max(0, v); changed(false); }, { step: 0.01, min: 0, width: '70px' }), h('span', { class: 'muted small' }, '속도'))));
      // 행동
      const actBox = h('div', { class: 'rl-checks' });
      for (let i = 0; i < m.nu; i++) {
        const n = actName(m, i);
        actBox.appendChild(checkbox(n, s.action.actuators.includes(n), (v) => {
          const all = Array.from({ length: m.nu }, (_, k) => actName(m, k));
          const set = new Set(s.action.actuators);
          if (v) set.add(n); else set.delete(n);
          s.action.actuators = all.filter((x) => set.has(x));
          s.action.home = homeCtrl(M, m, s.init.key, s.action.actuators);
          changed();
        }));
      }
      box.appendChild(panel(`행동 — 액추에이터 ${s.action.actuators.length}/${m.nu}`, 'rl',
        h('div', { class: 'field-row', tip: 'offset: 기본 자세 ctrl 에서 ±배율×반폭만큼 움직임 (position 액추에이터 권장) · range: -1..1 을 ctrlrange 전체에 대응 (motor 액추에이터)' },
          h('span', null, '방식'), select([{ value: 'offset', label: 'offset (기본 자세 ± 배율)' }, { value: 'range', label: 'range (ctrlrange 전체)' }], s.action.mode, (v) => { s.action.mode = v as any; changed(false); })),
        s.action.mode === 'offset' ? h('div', { class: 'field-row', tip: '행동 1 이 ctrlrange 반폭의 몇 배인지. 작을수록 부드럽고 안전, 클수록 큰 동작' }, h('span', null, '배율'), num(s.action.scale, (v) => { s.action.scale = Math.max(0.01, v); changed(false); }, { step: 0.05, min: 0.01, width: '70px' })) : null,
        m.nu ? actBox : h('p', { class: 'muted' }, '액추에이터가 없습니다.')));
      // 관측
      const obsBox = h('div', { class: 'rl-obs' });
      const hasFree = freeRoot(m) >= 0;
      for (const t of OBS_ORDER) {
        if ((t === 'root_linvel' || t === 'root_angvel') && !hasFree) continue;
        if (t === 'target_delta' && !s.target) continue;
        if (t === 'sensors' && !m.nsensordata) continue;
        const cur = s.obs.find((o) => o.type === t);
        const row = h('div', { class: 'rl-obs-row' },
          checkbox(OBS_LABEL[t], !!cur, (v) => {
            if (v) { const o: any = { type: t }; if (OBS_DEFAULT_SCALE[t]) o.scale = OBS_DEFAULT_SCALE[t]; if (t === 'phase') o.period = 0.8; s.obs.push(o); s.obs.sort((a, b) => OBS_ORDER.indexOf(a.type) - OBS_ORDER.indexOf(b.type)); }
            else s.obs = s.obs.filter((o) => o.type !== t);
            changed();
          }));
        if (cur && t === 'phase') row.append(h('span', { class: 'muted small' }, '주기'), num(cur.period ?? 1, (v) => { cur.period = Math.max(0.05, v); changed(false); }, { step: 0.1, min: 0.05, width: '60px' }), h('span', { class: 'muted small' }, '초'));
        obsBox.appendChild(row);
      }
      const labels = obsLabels(m, s);
      box.appendChild(panel(`관측 — ${labels.length}개`, 'rl', obsBox,
        h('details', null, h('summary', { class: 'muted small' }, '관측 벡터 순서 보기'), h('pre', { class: 'rl-pre' }, labels.map((l, i) => `${i}: ${l}`).join('\n'))),
        h('p', { class: 'muted small' }, '실제 로봇에서도 잴 수 있는 값만 고르면 학습한 정책을 로봇에 옮기기 쉽습니다 (예: 관절 엔코더, IMU 기울기·각속도).')));
      // 발 (보행 보상)
      if (s.feet?.length || s.reward.some((t) => GAIT_REW(t.type))) {
        const feet = (s.feet ??= []);
        const rows = h('div');
        feet.forEach((f, i) => rows.appendChild(h('div', { class: 'field-row' },
          select(bodyOptions(m).slice(1), f.body, (v) => { f.body = v; changed(); }),
          h('span', { class: 'muted small', tip: '보행 박자 한 주기 안에서 이 발을 드는 시점 (0~1). 0.5 차이 = 번갈아 딛기' }, '위상'),
          num(f.offset, (v) => { f.offset = Math.max(0, Math.min(1, v)); changed(false); }, { step: 0.25, min: 0, max: 1, width: '60px' }),
          h('button', { class: 'icon-btn small', tip: '이 발 빼기', onclick: () => { feet.splice(i, 1); changed(); } }, '✕'))));
        box.appendChild(panel(`발 (보행 보상) — ${feet.length}개`, 'rl', rows,
          h('div', { class: 'row gap' },
            h('button', { class: 'btn small', onclick: () => { feet.push({ body: bodyName(m, Math.max(1, m.nbody - 1)), offset: feet.length % 2 ? 0.5 : 0 }); changed(); } }, '+ 발 추가'),
            h('button', { class: 'btn small', tip: '몸통 아래 끝 바디 중 가장 낮은 것을 발로 잡고 위상을 정합니다 (2개: 좌우 번갈아, 4개: 대각선 짝)', onclick: () => {
              const f = detectFeet(M, m, s);
              if (!f.length) { toast('발을 찾지 못했습니다', 'warn'); return; }
              s.feet = f; changed(); toast(`발 ${f.length}개: ${f.map((x) => x.body).join(', ')}`, 'ok');
            } }, '자동 찾기')),
          h('p', { class: 'muted small' }, '발 바디(와 그 아래 바디)의 geom 이 바닥에 닿으면 \'디딤\' 으로 봅니다. 보행 보상 — 발 공중 시간(발을 충분히 들었다 내리기), 보행 박자 맞추기(정한 위상대로 번갈아 딛기) — 이 이 목록을 씁니다.')));
      }
      // 목표 범위
      if (s.target) {
        const t = s.target;
        const rowN = (lbl: string, arr: number[]) => h('div', { class: 'field-row' }, h('span', null, lbl), ...[0, 1, 2].map((k) => num(arr[k], (v) => { arr[k] = v; changed(false); }, { step: 0.01, width: '64px' })));
        box.appendChild(panel('목표 지점 범위 (x y z)', 'rl', rowN('최소', t.min), rowN('최대', t.max), h('p', { class: 'muted small' }, '에피소드마다 이 상자 안에서 목표를 뽑습니다. 3D 화면의 초록 공이 목표입니다.')));
      }
      return box;
    };

    // ---------- 보상·종료 탭 ----------
    const buildReward = () => {
      const m = model!, s = spec!;
      const box = h('div');
      const list = h('div', { class: 'rl-rew' });
      s.reward.forEach((t, idx) => {
        const p = REW_PARAMS[t.type] ?? {};
        list.appendChild(h('div', { class: 'rl-rew-row' },
          h('div', { class: 'row' }, h('b', { class: REW_PENALTY.has(t.type) ? 'pen' : 'bon' }, (REW_PENALTY.has(t.type) ? '− ' : '+ ') + REW_LABEL[t.type]), h('div', { class: 'grow' }),
            h('button', { class: 'icon-btn small', tip: '이 항 지우기', onclick: () => { s.reward.splice(idx, 1); changed(); } }, '✕')),
          h('div', { class: 'field-row' }, h('span', null, '가중치'), num(t.weight, (v) => { t.weight = v; changed(false); }, { step: 0.05, width: '70px' }),
            p.target ? h('span', { class: 'muted small', tip: p.target }, p.target.split(' ')[0]) : null, p.target ? num(t.target ?? 0, (v) => { t.target = v; changed(false); }, { step: 0.05, width: '64px' }) : null,
            p.sigma ? h('span', { class: 'muted small', tip: p.sigma }, '폭') : null, p.sigma ? num(t.sigma ?? 0, (v) => { t.sigma = Math.max(0, v); changed(false); }, { step: 0.01, min: 0, width: '64px' }) : null),
          p.window ? h('div', { class: 'field-row' }, h('span', { class: 'muted small', tip: p.window }, '평균 창'), num(t.window ?? 0, (v) => { t.window = Math.max(0, v); changed(); }, { step: 0.1, min: 0, width: '64px' }), h('span', { class: 'muted small' }, '초')) : null,
          GAIT_REW(t.type) && !s.feet?.length ? h('div', { class: 'small', style: 'color:#f0c88f' }, '⚠ 발이 정해지지 않아 0 입니다 — 과제 탭의 \'발\' 에서 고르세요') : null));
      });
      const addSel = h('select', { class: 'input' }, h('option', { value: '' }, '+ 보상 항 추가…'), ...REW_ORDER.map((t) => h('option', { value: t }, REW_LABEL[t]))) as HTMLSelectElement;
      addSel.onchange = () => {
        const t = addSel.value as RewType;
        if (!t) return;
        const def: any = { type: t, weight: REW_PENALTY.has(t) ? 0.1 : 1 };
        if (t === 'forward_vel') { def.target = 0.3; def.sigma = 0.2; def.window = 0.5; }
        if (t === 'height') def.target = runner ? +runner.env.data.xpos[3 * Math.max(0, m.nbody > 1 ? 1 : 0) + 2].toFixed(3) : 0.3;
        if (t === 'reach') def.sigma = 0.05;
        if (t === 'feet_air_time') { def.target = 0.25; def.weight = 1; }
        if (t === 'gait') { def.target = 0; def.weight = 0.5; }
        if (GAIT_REW(t)) {
          if (!s.feet?.length) {
            s.feet = detectFeet(M, m, s);
            if (s.feet.length) toast(`발 ${s.feet.length}개를 자동으로 찾았습니다: ${s.feet.map((f) => f.body).join(', ')} — 과제 탭에서 고칠 수 있습니다`, 'ok', 6000);
            else toast('발을 찾지 못했습니다 — 과제 탭의 \'발\' 에서 직접 고르세요', 'warn', 6000);
          }
          if (t === 'gait' && !s.obs.some((o) => o.type === 'phase')) {
            s.obs.push({ type: 'phase', period: 0.8 });
            s.obs.sort((a, b) => OBS_ORDER.indexOf(a.type) - OBS_ORDER.indexOf(b.type));
            toast('보행 박자에 맞추려면 정책이 박자를 알아야 해서 \'보행 박자\' 관측(주기 0.8 초)을 켰습니다', 'ok', 6000);
          }
        }
        s.reward.push(def);
        changed();
      };
      box.appendChild(panel('보상 — 매 제어 스텝 Σ 가중치 × 항', 'rl', list, addSel,
        h('p', { class: 'muted small' }, '− 항은 벌점입니다 (값이 0 이하). ▶ 시험 탭에서 항마다 실제 값을 보며 가중치를 맞추세요: 주가 되는 목표(전진·도달) 보상이 벌점 합보다 커야 합니다.')));
      box.appendChild(panel('종료 (넘어짐)', 'rl',
        h('div', { class: 'field-row', tip: '기준 바디 높이가 이보다 낮으면 에피소드를 끝냅니다 (0 = 끔)' }, h('span', null, '높이 아래'), num(s.term.fall_height, (v) => { s.term.fall_height = Math.max(0, v); changed(false); }, { step: 0.01, min: 0, width: '70px' }), h('span', { class: 'muted small' }, 'm')),
        h('div', { class: 'field-row', tip: '기준 바디가 수직에서 이 각도보다 더 기울면 끝냅니다 (0 = 끔)' }, h('span', null, '기울기 초과'), num(s.term.max_tilt, (v) => { s.term.max_tilt = Math.max(0, v); changed(false); }, { step: 5, min: 0, width: '70px' }), h('span', { class: 'muted small' }, '도')),
        h('div', { class: 'field-row', tip: '종료될 때 한 번 더하는 보상 (음수 = 벌점)' }, h('span', null, '종료 벌점'), num(s.term.penalty, (v) => { s.term.penalty = v; changed(false); }, { step: 1, width: '70px' }))));
      const r = s.random;
      const range = (lbl: string, tip: string, cur: number[] | null, def: number[], set: (v: number[] | null) => void) => {
        const v = cur ?? def.slice();
        const a = num(v[0], (x) => { v[0] = x; set(v); changed(false); }, { step: 0.05, width: '60px' });
        const b = num(v[1], (x) => { v[1] = x; set(v); changed(false); }, { step: 0.05, width: '60px' });
        a.disabled = b.disabled = !cur;
        return h('div', { class: 'field-row', tip }, checkbox(lbl, !!cur, (on) => { set(on ? v : null); changed(); }), a, h('span', { class: 'muted small' }, '~'), b);
      };
      box.appendChild(panel('도메인 랜덤화 (튼튼한 정책)', 'rl',
        range('마찰 배율', '에피소드마다 모든 바닥·발 마찰에 이 범위의 배율을 곱합니다', r.friction, [0.7, 1.3], (v) => (r.friction = v)),
        range('질량 배율', '에피소드마다 바디마다 질량에 이 범위의 배율을 곱합니다', r.mass, [0.9, 1.1], (v) => (r.mass = v)),
        freeRoot(m) >= 0 ? h('div', { class: 'field-row', tip: '정해진 주기마다 몸통 수평 속도에 ±이 값(m/s)을 더해 밀칩니다 (0 = 끔)' }, h('span', null, '밀기'),
          num(r.push_v, (v) => { r.push_v = Math.max(0, v); changed(false); }, { step: 0.1, min: 0, width: '60px' }), h('span', { class: 'muted small' }, 'm/s, 매'),
          num(r.push_every, (v) => { r.push_every = Math.max(0, v); changed(); }, { step: 0.5, min: 0, width: '60px' }), h('span', { class: 'muted small' }, '초')) : null,
        h('p', { class: 'muted small' }, '랜덤화는 학습과 ▶ 시험(맨 위 "랜덤화" 체크)에만 쓰입니다. 실제 로봇으로 옮길 정책이라면 켜 두세요.')));
      return box;
    };

    // ---------- 시험 탭 ----------
    const buildRun = () => {
      const box = h('div');
      const step = h('b'), ret = h('b'), rew = h('b');
      const terms = h('div', { class: 'rl-terms' });
      const hist = h('div', { class: 'rl-hist' });
      liveEls = { step, ret, rew, terms, hist };
      const chartHost = h('div');
      box.appendChild(panel('지금 에피소드', 'rl',
        h('div', { class: 'rl-live' }, h('span', null, '스텝 ', step), h('span', null, '누적 보상 ', ret), h('span', null, '이번 보상 ', rew)),
        chartHost, terms));
      chart = new LiveChart(chartHost);
      chart.setSeries(['이번 스텝 보상', '스텝당 평균']);
      box.appendChild(panel('지난 에피소드', 'rl', hist));
      // 헤드리스 평가
      let nEp = 10;
      const out = h('div', { class: 'rl-eval' });
      const evalBtn = h('button', { class: 'btn small primary' }, '▶ 평가 실행');
      evalBtn.onclick = () => runEval(nEp, out, evalBtn);
      box.appendChild(panel('헤드리스 평가 (화면 없이 빠르게)', 'rl',
        h('div', { class: 'field-row' }, h('span', null, '에피소드 수'), num(nEp, (v) => (nEp = Math.max(1, Math.round(v))), { step: 1, min: 1, width: '70px' }), evalBtn),
        h('p', { class: 'muted small' }, `지금 고른 행동(${SOURCE_LABEL[source]})으로 랜덤화를 켠 채 여러 에피소드를 돌려 평균 보상·길이·끝난 이유를 봅니다. 0 행동이 이미 높은 점수를 받으면 보상을 다시 설계해야 합니다.`),
        out));
      updateLive();
      return box;
    };
    const updateLive = () => {
      if (!liveEls || !runner) return;
      const e = runner.env;
      liveEls.step.textContent = `${e.steps} / ${e.maxSteps}`;
      liveEls.ret.textContent = fmt(e.ret, 2);
      liveEls.rew.textContent = lastInfo ? fmt(lastInfo.reward, 3) : '–';
      clear(liveEls.terms);
      if (lastInfo) {
        const vals = Object.entries(lastInfo.terms);
        const mx = Math.max(1e-6, ...vals.map(([, v]) => Math.abs(v)));
        for (const [k, v] of vals) {
          liveEls.terms.appendChild(h('div', { class: 'rl-term' }, h('span', null, (REW_LABEL as any)[k] ?? k),
            h('i', { class: v >= 0 ? 'pos' : 'neg', style: `width:${(Math.abs(v) / mx) * 100}%` }), h('em', null, fmt(v, 3))));
        }
      }
      clear(liveEls.hist);
      if (!episodes.length) liveEls.hist.appendChild(h('p', { class: 'muted small' }, '아직 끝난 에피소드가 없습니다.'));
      episodes.forEach((ep, i) => liveEls!.hist.appendChild(h('div', { class: 'rl-hist-row' }, h('span', null, `#${epCount - i}`), h('b', null, fmt(ep.ret, 2)), h('span', null, `${ep.len} 스텝`), h('span', { class: 'muted' }, ep.reason))));
    };
    const runEval = (n: number, out: HTMLElement, btn: HTMLButtonElement) => {
      const r = compileWorkspace();
      if (!r.model || !spec) { toast('모델 컴파일 실패', 'error'); return; }
      const env = new RlEnv(M, r.model, spec, undefined, 777);
      const pol = source === 'policy' && policy && policyFits() ? policy : null;
      const rr = mulberry32(99);
      const act = pol ? (o: Float64Array) => pol.run(o) : source === 'random' ? () => Array.from({ length: env.actDim }, () => 2 * rr() - 1) : () => new Float64Array(env.actDim);
      const rets: number[] = [], lens: number[] = [], reasons: Record<string, number> = {};
      let steps = 0, ms = 0, i = 0;
      btn.disabled = true;
      const next = () => {
        if (i >= n) {
          env.dispose(); r.model!.delete(); btn.disabled = false;
          const mean = rets.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
          clear(out);
          out.append(h('table', { class: 'kv' },
            h('tr', null, h('th', null, '행동'), h('td', null, SOURCE_LABEL[source])),
            h('tr', null, h('th', null, '평균 보상'), h('td', null, `${fmt(mean, 2)} ± ${fmt(sd, 2)}`)),
            h('tr', null, h('th', null, '평균 길이'), h('td', null, `${fmt(lens.reduce((a, b) => a + b, 0) / n, 1)} / ${env.maxSteps} 스텝`)),
            h('tr', null, h('th', null, '끝난 이유'), h('td', null, Object.entries(reasons).map(([k, v]) => `${k} ${v}`).join(', '))),
            h('tr', null, h('th', null, '속도'), h('td', null, `${Math.round(steps / Math.max(1e-3, ms / 1000))} 스텝/초 (실시간의 ${fmt(steps * env.ctrlDt / Math.max(1e-3, ms / 1000), 0)}배)`))));
          return;
        }
        out.textContent = `계산 중… ${i + 1} / ${n}`;
        const t0 = performance.now();
        const e1 = evaluatePolicy(env, act, 1);
        ms += performance.now() - t0;
        steps += e1.steps; rets.push(e1.meanReturn); lens.push(e1.meanLen);
        for (const [k, v] of Object.entries(e1.reasons)) reasons[k] = (reasons[k] ?? 0) + v;
        i++;
        setTimeout(next, 0);
      };
      setTimeout(next, 0);
    };

    // ---------- 학습 탭 ----------
    const buildTrain = () => {
      const m = model!;
      const box = h('div');
      box.appendChild(panel('1. 학습 패키지 내보내기', 'rl',
        h('p', { class: 'small' }, '모델·과제 명세(env.json)·Python 학습 스크립트를 zip 하나로 내려받습니다. 압축을 풀고 ', h('b', null, 'train.bat'), ' 을 실행하면 환경 설치 → 일치 확인 → PPO 학습 → ', h('code', null, 'policy.onnx'), ' 까지 자동으로 진행됩니다.'),
        h('button', { class: 'btn primary', onclick: () => {
          try { const z = trainingZip(spec!); download(z.name, z.data, 'application/zip'); toast(`${z.name} 을 내려받았습니다`, 'ok'); }
          catch (e: any) { toast('내보내기 실패: ' + e.message, 'error', 6000); }
        } }, '⬇ 학습 패키지 (zip)'),
        h('details', null, h('summary', { class: 'muted small' }, '직접 실행하려면 (macOS · Linux)'), h('pre', { class: 'rl-pre' },
          'python -m venv .venv && source .venv/bin/activate\npip install torch --index-url https://download.pytorch.org/whl/cpu\npip install -r requirements.txt\npython check_env.py      # 브라우저와 같은지 확인\npython train.py --steps 1000000\npython play.py           # 데스크톱 뷰어로 보기'))));
      box.appendChild(buildLivePanel());
      const info = h('div');
      const renderInfo = () => {
        clear(info);
        if (!policy) { info.append(h('p', { class: 'muted small' }, '아직 불러온 정책이 없습니다.')); return; }
        const emb = policyEnvSpec(policy);
        const same = emb && specKey(emb) === specKey(spec);
        info.append(h('table', { class: 'kv' },
          h('tr', null, h('th', null, '입력 → 출력'), h('td', null, `관측 ${policy.obsDim} → 행동 ${policy.actDim}`)),
          h('tr', null, h('th', null, '연산'), h('td', null, `${policy.nodes.length}개 (${[...new Set(policy.nodes.map((n) => n.op))].join(', ')})`)),
          h('tr', null, h('th', null, '과제 명세'), h('td', null, !policy.meta.mjstudio_env ? '들어 있지 않음 (지금 과제로 실행)' : same ? '✔ 지금 과제와 같음' : '⚠ 지금 과제와 다름'))));
        if (policy.meta.mjstudio_env && !same) {
          info.append(h('p', { class: 'small' }, '정책은 학습할 때의 관측·행동 정의로만 제대로 동작합니다.'),
            h('button', { class: 'btn small primary', onclick: () => {
              const r = sanitizeSpec(M, m, emb);
              for (const x of r.issues) toast(x, 'warn', 5000);
              spec = r.spec; changed(); toast('정책의 과제 명세로 바꿨습니다', 'ok');
            } }, '정책의 과제 명세로 바꾸기'));
        }
        info.append(h('div', { class: 'row gap' },
          h('button', { class: 'btn small primary', disabled: !policyFits(), onclick: () => { setSource('policy'); showTab('run'); } }, '▶ 3D 화면에서 실행'),
          h('button', { class: 'btn small', tip: '플레이그라운드의 제어 탭에서도 이 정책을 실행할 수 있습니다 (Ctrl+드래그로 밀어 보기)', onclick: () => go('playground') }, '🎮 플레이그라운드에서'),
          h('button', { class: 'btn small danger', onclick: async () => {
            if (!await confirmDlg('정책 지우기', '프로젝트에서 rl/policy.onnx 를 지웁니다.', '지우기', true)) return;
            workspace.files.delete(POLICY_PATH); workspace.emit('rl'); policy = null; if (source === 'policy') setSource('zero'); renderInfo(); updateSummary();
          } }, '지우기')));
      };
      renderInfo();
      policyRender = renderInfo;
      box.appendChild(panel('2. 학습된 정책 불러오기', 'rl',
        h('p', { class: 'small' }, '학습이 끝나면 생기는 ', h('code', null, 'policy.onnx'), ' 를 여세요. 프로젝트(rl/policy.onnx)에 저장되어 플레이그라운드에서도 쓸 수 있습니다.'),
        h('button', { class: 'btn', onclick: async () => {
          const files = await pickFiles({ accept: '.onnx' });
          const [name, bytes] = [...files.entries()][0] ?? [];
          if (!bytes) return;
          try {
            const p = OnnxModel.parse(bytes);
            workspace.writeFile(POLICY_PATH, bytes, true); workspace.emit('rl');
            policy = p;
            toast(`${name} — 관측 ${p.obsDim}, 행동 ${p.actDim}`, 'ok');
            const emb = policyEnvSpec(p);
            if (p.meta.mjstudio_env && emb && specKey(emb) !== specKey(spec)) {
              if (await confirmDlg('과제 명세가 다릅니다', '이 정책은 지금과 다른 과제 명세로 학습되었습니다. 정책의 명세로 바꿀까요? (정책을 제대로 돌리려면 바꿔야 합니다)', '바꾸기')) {
                const r = sanitizeSpec(M, m, emb); for (const x of r.issues) toast(x, 'warn', 5000); spec = r.spec; saveSpec(); rebuildRunner();
              }
            }
            renderInfo(); updateSummary();
            if (policyFits()) setSource('policy');
          } catch (e: any) { toast('정책을 읽지 못했습니다: ' + e.message, 'error', 7000); }
        } }, '📂 정책 불러오기 (.onnx)'),
        info));
      box.appendChild(panel('학습이 잘 안 될 때', 'rl', h('ul', { class: 'small rl-tips' },
        h('li', null, '0 행동·무작위 행동의 평가 점수가 이미 높다 → 주 목표 보상(전진·도달)의 가중치를 키우거나 살아 있음 보상을 줄이기'),
        h('li', null, '금방 넘어진다 → 행동 배율을 줄이고, 종료 벌점 키우기'),
        h('li', null, '떨거나 튄다 → 행동 변화(action_rate) 벌점 키우기, 제어 주기 늘리기'),
        h('li', null, '시뮬레이션에서는 되는데 흔들리면 약하다 → 도메인 랜덤화(마찰·질량·밀기) 켜고 다시 학습'))));
      return box;
    };

    const buildLivePanel = () => {
      let url = localStorage.getItem('rlLiveUrl') || LIVE_DEFAULT_URL;
      const urlIn = h('input', { type: 'text', value: url, spellcheck: 'false', style: 'flex:1;min-width:0' }) as HTMLInputElement;
      urlIn.onchange = () => { url = urlIn.value.trim() || LIVE_DEFAULT_URL; localStorage.setItem('rlLiveUrl', url); };
      const connBtn = h('button', { class: 'btn small' }) as HTMLButtonElement;
      connBtn.onclick = () => { if (live) disconnectLive(); else void connectLive(url); };
      const stateEl = h('div', { class: 'small rl-live-state' });
      const bar = h('div', { class: 'bar' });
      const prog = h('div', { class: 'progress' }, bar);
      const kv = h('table', { class: 'kv' });
      const hostR = h('div', { class: 'chart-host rl-live-chart' }), hostL = h('div', { class: 'chart-host rl-live-chart' });
      const chR = new LiveChart(hostR); chR.setSeries(['평균 보상 (에피소드당)']); chR.xFmt = fmtSteps;
      const chL = new LiveChart(hostL); chL.setSeries([`평균 길이 (스텝, 최대 ${runner?.env.maxSteps ?? '–'})`]); chL.xFmt = fmtSteps;
      const charts = h('div', null, hostR, hostL);
      const render = () => {
        connBtn.textContent = live ? '■ 끊기' : '📡 연결';
        connBtn.classList.toggle('primary', !live);
        urlIn.disabled = !!live;
        const st = live?.status ?? null;
        const state = live?.state ?? 'off';
        stateEl.textContent = !live ? '연결 안 됨 — train.py 를 실행한 뒤 연결하세요.'
          : state === 'connecting' ? '연결 중…'
          : state === 'lost' ? (st?.done ? '✔ 학습이 끝났습니다 — 마지막 정책을 그대로 씁니다.' : '⚠ 응답 없음 — 학습이 끝났거나 멈췄습니다. 다시 살아나면 자동으로 이어집니다.')
          : st?.done ? '✔ 학습 끝 — 최종 정책' : '● 학습 중 — 새 정책이 나오면 다음 에피소드부터 3D 화면에 반영됩니다';
        stateEl.className = 'small rl-live-state' + (state === 'ok' ? ' ok' : state === 'lost' && !st?.done ? ' warn' : '');
        clear(kv);
        prog.style.display = st ? '' : 'none';
        charts.style.display = st && st.history.length ? '' : 'none';
        if (!st) return;
        const pct = st.total ? Math.min(100, (st.timesteps / st.total) * 100) : 0;
        bar.style.width = `${pct}%`;
        const left = st.fps > 0 && st.total > st.timesteps && !st.done ? (st.total - st.timesteps) / st.fps : 0;
        kv.append(
          h('tr', null, h('th', null, '진행'), h('td', null, `${fmtSteps(st.timesteps)} / ${fmtSteps(st.total)} 스텝 (${pct.toFixed(0)}%)`)),
          h('tr', null, h('th', null, '속도'), h('td', null, `${st.fps} 스텝/초${left ? ` · 남은 시간 약 ${left >= 3600 ? `${(left / 3600).toFixed(1)}시간` : `${Math.max(1, Math.round(left / 60))}분`}` : ''}`)),
          h('tr', null, h('th', null, '평균 보상'), h('td', null, st.ep_rew_mean == null ? '–' : fmt(st.ep_rew_mean, 2))),
          h('tr', null, h('th', null, '평균 길이'), h('td', null, st.ep_len_mean == null ? '–' : `${fmt(st.ep_len_mean, 1)} / ${runner?.env.maxSteps ?? '–'} 스텝`)),
          h('tr', null, h('th', null, '3D 화면 정책'), h('td', null, live?.policySteps ? `${fmtSteps(live.policySteps)} 스텝 시점${livePending ? ' (다음 에피소드부터 새 정책)' : ''}` : '첫 정책을 기다리는 중 (약 20초)')));
        chR.clear(); chL.clear();
        for (const [t, r, l] of st.history) { chR.push(t, [r]); chL.push(t, [l]); }
        requestAnimationFrame(() => { chR.draw(); chL.draw(); });
      };
      liveRender = render;
      render();
      return panel('📡 학습 실시간 보기', 'rl',
        h('p', { class: 'small' }, 'Python 에서 ', h('code', null, 'train.py'), ' 로 학습하는 동안 연결하면, 새 정책이 나올 때마다(기본 20초) 3D 화면의 로봇이 그 정책으로 바뀌고 학습 곡선이 그려집니다. 학습을 같은 컴퓨터에서 돌릴 때 쓸 수 있습니다.'),
        h('div', { class: 'field-row' }, urlIn, connBtn),
        stateEl, prog, kv, charts);
    };

    // ---------- 화면 갱신 ----------
    let frameN = 0;
    view.onFrame.add(() => {
      frameN++;
      if (runner && spec?.target) {
        marker.visible = true;
        const t = runner.env.target;
        marker.position.set(t[0], t[1], t[2]);
        const r = Math.max(0.015, (spec.reward.find((x) => x.type === 'reach' && (x.sigma ?? 0) > 0)?.sigma ?? 0.03) * 0.6);
        marker.scale.setScalar(r);
      } else marker.visible = false;
      if (activeTab === 'run') {
        if (chart) chart.draw();
        if (frameN % 6 === 0) updateLive();
      }
    });

    // ---------- 모델 ----------
    const load = (keepCam = false) => {
      clear(msg);
      runner?.dispose(); runner = null;
      const r = compileWorkspace();
      if (r.error || !r.model) {
        if (r.error) msg.appendChild(errorBanner(r.error));
        view.setModel(null); model = null; spec = null; clear(tabsBody); return;
      }
      view.setModel(r.model, keepCam);
      model = view.model;
      const saved = workspace.readText(SPEC_PATH);
      if (saved) {
        try {
          const res = sanitizeSpec(M, model, JSON.parse(saved));
          spec = res.spec;
          if (res.issues.length) msg.appendChild(h('div', { class: 'warn-banner spec-fix' }, '⚠ 저장된 과제 명세를 모델에 맞게 고쳤습니다: ' + res.issues.join(' · ')));
        } catch { spec = defaultSpec(M, model); }
      } else { spec = defaultSpec(M, model); saveSpec(); }
      try { policy = loadWorkspacePolicy(); } catch (e: any) { policy = null; toast('저장된 정책을 읽지 못했습니다: ' + e.message, 'warn'); }
      episodes = []; epCount = 0;
      rebuildRunner();
      if (freeRoot(model) >= 0 && !Array.from(model.geom_bodyid as Int32Array).some((b) => b === 0)) {
        msg.appendChild(h('div', { class: 'warn-banner' }, '⚠ 이 모델에는 바닥(월드에 붙은 geom)이 없어 로봇이 끝없이 떨어집니다. 바닥이 들어 있는 scene 파일을 메인으로 열거나 <worldbody> 에 plane geom 을 추가하세요.'));
      }
      if (!model.nu) msg.appendChild(h('div', { class: 'warn-banner' }, '⚠ 이 모델에는 액추에이터가 없어 행동을 정할 수 없습니다. MJCF 에디터에서 <actuator> 를 추가하세요.'));
      syncTransport();
      refreshTab();
    };
    load();
    showTab(activeTab);

    const off = workspace.on((reason) => {
      if (reason === 'rl' || reason === 'rename' || reason === 'script') return;
      load(reason === 'edit');
    });
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') { e.preventDefault(); playBtn.click(); }
      else if (e.key === 'Backspace') { e.preventDefault(); resetEpisode(); }
      else if (e.key === 'f' || e.key === 'F') view.fit();
      else if (e.key === 't' || e.key === 'T') view.setFollow(!view.follow);
    };
    window.addEventListener('keydown', key);
    return () => {
      clearTimeout(saveTimer);
      if (spec) workspace.writeFile(SPEC_PATH, JSON.stringify(spec, null, 2), true);
      runner?.dispose();
      live?.stop();
      off(); view.dispose(); window.removeEventListener('keydown', key);
      marker.geometry.dispose(); (marker.material as THREE.Material).dispose();
    };
  },
};
