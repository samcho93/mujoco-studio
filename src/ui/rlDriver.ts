// 3D 화면(SimView)의 물리 루프에 강화학습 환경을 붙여 돌린다.
// SimView 가 실시간으로 mj_step 을 부르는 사이에, frame_skip 스텝마다 관측 → 행동을 정하고(before)
// 제어 주기가 끝나면 보상·종료를 계산한다(after). Ctrl+드래그·속도·일시정지가 그대로 동작한다.
import { RlEnv, type RlSpec, type StepInfo } from '../core/rl';
import { OnnxModel } from '../core/onnx';
import { mj, type MjModel, type MjData } from '../core/mujoco';
import { workspace } from '../core/workspace';

export type ActFn = (obs: Float64Array) => ArrayLike<number>;

export class ViewRunner {
  readonly env: RlEnv;
  act: ActFn;
  /** 에피소드가 끝나면 새로 시작 (RL 화면). 플레이그라운드에서는 끔 */
  autoReset = true;
  /** 시간이 다 된(넘어지지 않은) 에피소드도 새로 시작할지. 플레이그라운드에서는 끔 — 계속 달림 */
  resetOnTimeout = true;
  /** 초기 노이즈·랜덤화·밀기 */
  rand = true;
  onStep?: (info: StepInfo, env: RlEnv) => void;
  onEpisode?: (ret: number, len: number, reason: string) => void;
  private sub = 0;
  private lastTime = -1;

  constructor(model: MjModel, data: MjData, spec: RlSpec, act: ActFn) {
    this.env = new RlEnv(mj(), model, spec, data, (Date.now() & 0xffff) + 1);
    this.act = act;
    this.env.attach();
  }
  /** 새 에피소드 (랜덤화·노이즈 포함) */
  reset() {
    this.env.reset(this.rand);
    this.sub = 0;
    this.lastTime = this.env.data.time;
  }
  /** SimView.beforeStep */
  before() {
    const d = this.env.data;
    if (d.time < this.lastTime - 1e-9) { this.env.attach(); this.sub = 0; }   // 밖에서 리셋됨
    this.lastTime = d.time;
    if (this.sub === 0) this.env.applyAction(this.act(this.env.observe()));
  }
  /** SimView.afterStep */
  after() {
    this.lastTime = this.env.data.time;
    if (++this.sub < this.env.spec.frame_skip) return;
    this.sub = 0;
    const info = this.env.evaluate();
    if (this.rand) this.env.maybePush();
    this.onStep?.(info, this.env);
    if (info.terminated || info.truncated) {
      this.onEpisode?.(this.env.ret, this.env.steps, info.reason);
      if (this.autoReset && (info.terminated || this.resetOnTimeout)) this.reset(); else this.env.attach();
    }
  }
  dispose() { this.env.dispose(); }
}

// ---------------- 워크스페이스에 저장된 학습 정책 ----------------
export const POLICY_PATH = 'rl/policy.onnx';
export const SPEC_PATH = 'rl/env.json';

let cache: { bytes: Uint8Array; model: OnnxModel } | null = null;
/** 워크스페이스의 rl/policy.onnx (없으면 null, 읽기 실패는 예외) */
export function loadWorkspacePolicy(): OnnxModel | null {
  const b = workspace.files.get(POLICY_PATH);
  if (!b) return null;
  if (cache?.bytes === b) return cache.model;
  const model = OnnxModel.parse(b);
  cache = { bytes: b, model };
  return model;
}
/** 정책을 돌릴 때 쓸 명세: 정책 파일에 들어 있는 명세 > 워크스페이스의 rl/env.json */
export function policyEnvSpec(pol: OnnxModel): any | null {
  const s = pol.meta.mjstudio_env;
  if (s) { try { return JSON.parse(s); } catch { /* ignore */ } }
  const t = workspace.readText(SPEC_PATH);
  if (t) { try { return JSON.parse(t); } catch { /* ignore */ } }
  return null;
}
