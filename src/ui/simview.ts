// Reusable 3D simulation view: viewport + MuJoCo scene + view-option toolbar + optional physics loop.
import * as THREE from 'three';
import { Viewport } from '../core/viewport';
import { MjScene, ViewOptions, defaultViewOptions } from '../core/mjscene';
import { mj, MjModel, MjData } from '../core/mujoco';
import { h, helpBtn } from './dom';

export interface SimViewOptions {
  physics?: boolean;        // run mj_step loop
  perturb?: boolean;        // allow Ctrl+drag forces
  toolbar?: boolean;
  helpId?: string;
  compactToolbar?: boolean;
  /** Start from qpos0 (design pose) instead of keyframe 0. */
  noKeyframe?: boolean;
}

const savedOpts: ViewOptions = (() => {
  try { return { ...defaultViewOptions(), ...JSON.parse(localStorage.getItem('viewOpts') || '{}') }; } catch { return defaultViewOptions(); }
})();

export class SimView {
  readonly el: HTMLElement;
  readonly vp: Viewport;
  scene: MjScene | null = null;
  model: MjModel | null = null;
  data: MjData | null = null;
  opt: any = null;
  running = false;
  speed = 1;
  opts: ViewOptions = savedOpts;
  onSelect?: (bodyId: number) => void;
  /** If set, replaces the default click-to-select-body behaviour. */
  onPick?: (hit: ReturnType<MjScene['pick']>, ev: PointerEvent) => void;
  beforeStep = new Set<(m: MjModel, d: MjData) => void>();
  afterStep = new Set<(m: MjModel, d: MjData) => void>();
  onFrame = new Set<() => void>();
  realtimeFactor = 0;
  private statusEl: HTMLElement;
  private emptyEl: HTMLElement;
  private simDebt = 0;
  private perturbState: { body: number; local: THREE.Vector3; target: THREE.Vector3; plane: THREE.Plane; prev: THREE.Vector3 | null; mass?: number } | null = null;
  private firstFit = true;
  /** 카메라 따라가기: 선택한 바디(없으면 첫 free joint 바디)의 최상위 바디를 따라 카메라를 평행이동 */
  follow = localStorage.getItem('simFollow') === '1';
  private selBody = -1;
  private followPrev: THREE.Vector3 | null = null;
  private followBtn: HTMLElement | null = null;

  constructor(parent: HTMLElement, private cfg: SimViewOptions = {}) {
    const canvasHost = h('div', { class: 'sim-canvas' });
    this.statusEl = h('div', { class: 'sim-status' });
    this.emptyEl = h('div', { class: 'sim-empty' }, h('div', { class: 'big' }, '🧊'), h('div', null, '모델이 없습니다'), h('div', { class: 'muted' }, 'XML/URDF/zip 파일을 끌어다 놓거나 에셋 라이브러리에서 모델을 여세요'));
    this.el = h('div', { class: 'simview' }, canvasHost, this.emptyEl, this.statusEl);
    parent.appendChild(this.el);
    this.vp = new Viewport(canvasHost);
    if (cfg.toolbar !== false) this.el.appendChild(this.buildToolbar());
    this.vp.frameHooks.add((dt) => this.frame(dt));
    this.installMouse();
  }

  // ---------------- model ----------------
  setModel(model: MjModel | null, keepCamera = false) {
    this.disposeModel();
    this.model = model;
    this.emptyEl.style.display = model ? 'none' : '';
    if (!model) return;
    const M = mj();
    this.data = new M.MjData(model);
    this.opt = model.opt;
    if (model.nkey > 0 && !this.cfg.noKeyframe) {
      try { M.mj_resetDataKeyframe(model, this.data, 0); } catch { /* ignore */ }
    }
    M.mj_forward(model, this.data);
    this.scene = new MjScene(this.vp, model, this.opts);
    this.scene.update(this.data);
    const b = this.scene.computeBounds();
    this.vp.setBounds(b);
    if (!keepCamera || this.firstFit) { this.vp.fit(b); this.firstFit = false; }
    this.simDebt = 0;
    this.selBody = -1;
    this.followPrev = null;
  }

  private disposeModel() {
    this.scene?.dispose();
    this.scene = null;
    try { this.data?.delete(); } catch { /* ignore */ }
    try { this.model?.delete(); } catch { /* ignore */ }
    this.opt = null;
    this.data = null;
    this.model = null;
    this.perturbState = null;
  }

  reset() {
    if (!this.model || !this.data) return;
    const M = mj();
    if (this.model.nkey > 0 && !this.cfg.noKeyframe) M.mj_resetDataKeyframe(this.model, this.data, 0);
    else M.mj_resetData(this.model, this.data);
    M.mj_forward(this.model, this.data);
    this.scene?.update(this.data);
    this.simDebt = 0;
  }

  resetToKey(i: number) {
    if (!this.model || !this.data) return;
    const M = mj();
    M.mj_resetDataKeyframe(this.model, this.data, i);
    M.mj_forward(this.model, this.data);
    this.scene?.update(this.data);
  }

  forward() {
    if (!this.model || !this.data) return;
    mj().mj_forward(this.model, this.data);
    this.scene?.update(this.data);
  }

  stepOnce(n = 1) {
    if (!this.model || !this.data) return;
    for (let i = 0; i < n; i++) this.doStep();
    this.scene?.update(this.data);
  }

  private doStep() {
    const m = this.model!, d = this.data!;
    (d.xfrc_applied as Float64Array).fill(0);      // 외력은 매 스텝 새로: 스크립트가 쓴 힘 + 마우스로 끄는 힘
    for (const f of this.beforeStep) f(m, d);
    this.applyPerturb();
    mj().mj_step(m, d);
    for (const f of this.afterStep) f(m, d);
  }

  private frame(dt: number) {
    if (!this.model || !this.data) return;
    if (this.cfg.physics && this.running) {
      const m = this.model, d = this.data;
      const ts = this.opt.timestep;
      this.simDebt += dt * this.speed;
      const t0 = performance.now();
      const startT = d.time;
      let steps = 0;
      while (this.simDebt >= ts) {
        this.doStep();
        this.simDebt -= ts;
        steps++;
        if (performance.now() - t0 > 30) { this.simDebt = 0; break; } // can't keep up
      }
      const simAdv = d.time - startT;
      this.realtimeFactor = dt > 0 ? this.realtimeFactor * 0.9 + (simAdv / dt) * 0.1 : this.realtimeFactor;
      const bad = this.checkUnstable();
      if (bad) { this.running = false; this.onUnstable?.(bad); }
    } else if (this.perturbState && this.cfg.physics) {
      // nothing
    }
    this.scene!.update(this.data);
    this.followCamera();
    if (this.perturbState) {
      const p = this.grabWorld();
      this.scene!.showPerturb(p, this.perturbState.target);
    } else this.scene!.showPerturb(null);
    for (const f of this.onFrame) f();
    this.updateStatus();
  }
  onUnstable?: (msg: string) => void;

  // ---------------- follow camera ----------------
  /** 따라갈 바디: 선택한 바디의 최상위 바디, 선택이 없으면 free joint가 달린 첫 최상위 바디 */
  private followTarget(): number {
    const m = this.model;
    if (!m) return -1;
    if (this.selBody > 0) return m.body_rootid[this.selBody];
    for (let b = 1; b < m.nbody; b++) {
      if (m.body_rootid[b] === b && m.body_jntnum[b] > 0 && m.jnt_type[m.body_jntadr[b]] === 0) return b;
    }
    return -1;
  }
  private followCamera() {
    const d = this.data;
    const b = this.follow ? this.followTarget() : -1;
    if (!d || b < 0) { this.followPrev = null; return; }
    // 서브트리 무게중심을 따라감 (다리가 움직여도 흔들림이 적음)
    const c = d.subtree_com as Float64Array;
    const p = new THREE.Vector3(c[b * 3], c[b * 3 + 1], c[b * 3 + 2]);
    if (this.followPrev && !this.perturbState) {
      const delta = p.clone().sub(this.followPrev);
      if (delta.lengthSq() > 0 && delta.length() < 5) {
        this.vp.camera.position.add(delta);
        this.vp.controls.target.add(delta);
      }
    }
    this.followPrev = p;
  }
  setFollow(on: boolean) {
    this.follow = on;
    localStorage.setItem('simFollow', on ? '1' : '0');
    this.followBtn?.classList.toggle('on', on);
    this.followPrev = null;
    if (on && this.data) {   // 켜는 순간 대상이 화면 가운데 오도록 회전 중심을 옮김
      const b = this.followTarget();
      if (b >= 0) {
        const c = this.data.subtree_com as Float64Array;
        const p = new THREE.Vector3(c[b * 3], c[b * 3 + 1], c[b * 3 + 2]);
        const delta = p.sub(this.vp.controls.target);
        this.vp.camera.position.add(delta);
        this.vp.controls.target.add(delta);
      }
    }
  }
  private checkUnstable(): string | null {
    const q: Float64Array = this.data!.qpos;
    for (let i = 0; i < q.length; i++) if (!isFinite(q[i])) return '시뮬레이션이 불안정해져(NaN) 일시정지했습니다. timestep을 줄이거나 리셋하세요.';
    return null;
  }

  private updateStatus() {
    if (!this.cfg.physics) { this.statusEl.textContent = ''; return; }
    const d = this.data!;
    this.statusEl.textContent = `t = ${d.time.toFixed(3)} s   ×${this.realtimeFactor.toFixed(2)} 실시간   ${this.running ? '▶ 실행 중' : '⏸ 일시정지'}${this.speed !== 1 ? `   속도 ${this.speed}x` : ''}`;
  }

  // ---------------- perturbation (Ctrl + drag) ----------------
  private grabWorld(): THREE.Vector3 | null {
    const ps = this.perturbState, d = this.data;
    if (!ps || !d) return null;
    const b = ps.body;
    const xp = d.xpos, xm = d.xmat;
    const l = ps.local;
    return new THREE.Vector3(
      xp[b * 3] + xm[b * 9] * l.x + xm[b * 9 + 1] * l.y + xm[b * 9 + 2] * l.z,
      xp[b * 3 + 1] + xm[b * 9 + 3] * l.x + xm[b * 9 + 4] * l.y + xm[b * 9 + 5] * l.z,
      xp[b * 3 + 2] + xm[b * 9 + 6] * l.x + xm[b * 9 + 7] * l.y + xm[b * 9 + 8] * l.z,
    );
  }

  private applyPerturb() {
    const d = this.data!, m = this.model!;
    const xf: Float64Array = d.xfrc_applied;
    const ps = this.perturbState;
    if (!ps) return;
    const p = this.grabWorld()!;
    const b = ps.body;
    // MuJoCo simulate 와 같이: 잡은 바디가 속한 최상위 바디(root)의 서브트리 질량 기준 — 바퀴처럼 가벼운 부품을 잡아도 차량 전체가 끌린다
    const mass = ps.mass ?? Math.max(1e-3, m.body_subtreemass[m.body_rootid[b]]);
    const ts = this.opt.timestep;
    const v = ps.prev ? p.clone().sub(ps.prev).divideScalar(ts) : new THREE.Vector3();
    ps.prev = p.clone();
    const kp = 120, kd = 2 * Math.sqrt(kp) * 0.9;
    const F = ps.target.clone().sub(p).multiplyScalar(kp * mass).addScaledVector(v, -kd * mass);
    const maxF = mass * 300;
    if (F.length() > maxF) F.setLength(maxF);
    const com = new THREE.Vector3(d.xipos[b * 3], d.xipos[b * 3 + 1], d.xipos[b * 3 + 2]);
    const r = p.clone().sub(com);
    const T = r.clone().cross(F);
    xf[b * 6] += F.x; xf[b * 6 + 1] += F.y; xf[b * 6 + 2] += F.z;
    xf[b * 6 + 3] += T.x; xf[b * 6 + 4] += T.y; xf[b * 6 + 5] += T.z;
  }

  private installMouse() {
    const dom = this.vp.renderer.domElement;
    let downPos: { x: number; y: number } | null = null;
    dom.addEventListener('pointerdown', (e) => {
      downPos = { x: e.clientX, y: e.clientY };
      if (e.button === 0 && e.ctrlKey && this.cfg.perturb && this.scene && this.data) {
        const hit = this.scene.pick(e);
        if (hit && hit.bodyId > 0) {
          const d = this.data, b = hit.bodyId;
          const rel = hit.point.clone().sub(new THREE.Vector3(d.xpos[b * 3], d.xpos[b * 3 + 1], d.xpos[b * 3 + 2]));
          const xm = d.xmat;
          const local = new THREE.Vector3(
            xm[b * 9] * rel.x + xm[b * 9 + 3] * rel.y + xm[b * 9 + 6] * rel.z,
            xm[b * 9 + 1] * rel.x + xm[b * 9 + 4] * rel.y + xm[b * 9 + 7] * rel.z,
            xm[b * 9 + 2] * rel.x + xm[b * 9 + 5] * rel.y + xm[b * 9 + 8] * rel.z,
          );
          const n = this.vp.camera.getWorldDirection(new THREE.Vector3());
          // 천·연체(flex)의 점 하나는 아주 가볍지만 천 전체와 묶여 있으므로 flex 전체 질량을 기준으로 힘을 준다
          let mass: number | undefined;
          if (hit.flexId !== undefined && this.model) {
            const m = this.model, f = hit.flexId, va = m.flex_vertadr[f], vn = m.flex_vertnum[f];
            mass = 0;
            for (let k = 0; k < vn; k++) mass += m.body_mass[m.flex_vertbodyid[va + k]];
            mass = Math.max(1e-3, mass);
          }
          this.perturbState = { body: b, local, target: hit.point.clone(), plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, hit.point), prev: null, mass };
          this.vp.controls.enabled = false;
          this.scene.select(b);
          this.selBody = b;
          this.onSelect?.(b);
          dom.setPointerCapture(e.pointerId);
          e.preventDefault();
        }
      }
    });
    dom.addEventListener('pointermove', (e) => {
      const ps = this.perturbState;
      if (!ps) return;
      const rc = new THREE.Raycaster();
      rc.setFromCamera(this.vp.ndc(e), this.vp.camera);
      const out = new THREE.Vector3();
      if (rc.ray.intersectPlane(ps.plane, out)) ps.target.copy(out);
    });
    const end = (e: PointerEvent) => {
      if (this.perturbState) {
        this.perturbState = null;
        this.vp.controls.enabled = true;
        if (this.data) (this.data.xfrc_applied as Float64Array).fill(0);
        try { dom.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
        return;
      }
      if (downPos && e.button === 0 && Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) < 4 && this.scene) {
        const hit = this.scene.pick(e);
        if (this.onPick) { this.onPick(hit, e); downPos = null; return; }
        const b = hit && !hit.isPlane ? hit.bodyId : -1;
        this.scene.select(b);
        this.selBody = b;
        this.followPrev = null;
        this.onSelect?.(b);
      }
      downPos = null;
    };
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);
    dom.addEventListener('dblclick', (e) => {
      const hit = this.scene?.pick(e);
      if (hit) this.vp.controls.target.copy(hit.point);
    });
  }

  // ---------------- toolbar ----------------
  private buildToolbar() {
    const o = this.opts;
    const save = () => { localStorage.setItem('viewOpts', JSON.stringify(o)); this.scene?.applyOptions(); if (this.data) this.scene?.update(this.data); };
    const toggle = (key: keyof ViewOptions, icon: string, tip: string) => {
      const b = h('button', { class: 'tb-btn' + ((o as any)[key] ? ' on' : ''), tip }, icon);
      b.onclick = () => { (o as any)[key] = !(o as any)[key]; b.classList.toggle('on', (o as any)[key]); save(); };
      return b;
    };
    const groups = h('div', { class: 'tb-groups', tip: 'geom 그룹 표시 토글 (MJCF의 group 속성 0~5). 기본적으로 0,1,2가 보입니다' },
      h('span', { class: 'tb-lbl' }, 'G'),
      ...[0, 1, 2, 3, 4, 5].map((g) => {
        const b = h('button', { class: 'tb-btn small' + (o.groups[g] ? ' on' : '') }, String(g));
        b.onclick = () => { o.groups[g] = !o.groups[g]; b.classList.toggle('on', o.groups[g]); save(); };
        return b;
      }));
    const views = h('select', { class: 'tb-select', tip: '카메라 시점 프리셋' },
      h('option', { value: '' }, '시점'), h('option', { value: 'iso' }, '등각'), h('option', { value: 'front' }, '정면'), h('option', { value: 'side' }, '측면'), h('option', { value: 'top' }, '위')) as HTMLSelectElement;
    views.onchange = () => { if (views.value) { this.vp.setView(views.value as any); if (this.follow) this.setFollow(true); } views.value = ''; };
    return h('div', { class: 'sim-toolbar' + (this.cfg.compactToolbar ? ' compact' : '') },
      toggle('shadows', '☀', '그림자 표시'),
      toggle('wireframe', '▦', '와이어프레임 모드'),
      toggle('transparent', '◌', '투명 모드 — 내부 구조/관절을 보기 좋게 반투명하게 표시'),
      toggle('frames', '⟂', '바디 좌표 프레임(축) 표시: 빨강=X, 초록=Y, 파랑=Z'),
      toggle('com', '◉', '바디 무게중심(COM) 표시'),
      toggle('jointAxes', '↻', '관절 축 표시 (초록=hinge 회전축, 파랑=slide 이동축)'),
      toggle('contacts', '✳', '접촉점과 접촉력(법선 방향 선) 표시'),
      toggle('sites', '•', 'site 표시 (센서·텐던 부착점)'),
      groups,
      views,
      h('button', { class: 'tb-btn', tip: '카메라를 모델에 맞춤 (F)', onclick: () => this.fit() }, '⤢'),
      h('button', { class: 'tb-btn', tip: '스크린샷 저장 (PNG)', onclick: () => this.vp.screenshot() }, '📷'),
      ...(this.cfg.physics ? [this.followBtn = h('button', { class: 'tb-btn' + (this.follow ? ' on' : ''), tip: '카메라 따라가기 — 선택한 바디(선택이 없으면 몸통)를 카메라가 따라갑니다. 보는 각도와 거리는 그대로 (T)', onclick: () => this.setFollow(!this.follow) }, '🎯')] : []),
      helpBtn(this.cfg.helpId ?? 'view-controls'),
    );
  }

  fit() {
    if (!this.scene) return;
    const b = this.scene.computeBounds();
    this.vp.fit(b);
    if (this.follow) this.setFollow(true);   // 따라가기 중이면 맞춘 뒤 다시 대상 가운데로
  }

  dispose() {
    this.disposeModel();
    this.vp.dispose();
    this.el.remove();
  }
}
