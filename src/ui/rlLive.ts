// 학습 실시간 보기: Python train.py 가 띄운 로컬 서버(live.py)에서 진행 상황과 최신 정책을 주기적으로 가져온다.
import { OnnxModel } from '../core/onnx';

export const LIVE_DEFAULT_URL = 'http://127.0.0.1:8765';

export interface LiveStatus {
  app: string;
  version: number;
  policy_steps: number;
  timesteps: number;
  total: number;
  fps: number;
  ep_rew_mean: number | null;
  ep_len_mean: number | null;
  history: [number, number, number][];
  done: boolean;
  name?: string;
}

export type LiveState = 'connecting' | 'ok' | 'lost' | 'off';

export const fmtSteps = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));

export class LiveLink {
  readonly url: string;
  status: LiveStatus | null = null;
  state: LiveState = 'off';
  policySteps = 0;
  onStatus?: (s: LiveStatus) => void;
  onPolicy?: (p: OnnxModel, bytes: Uint8Array, steps: number) => void;
  onState?: (s: LiveState) => void;
  private timer = 0;
  private ver = 0;
  private fails = 0;
  private stopped = true;

  constructor(url: string) {
    this.url = url.trim().replace(/\/+$/, '') || LIVE_DEFAULT_URL;
  }

  private async get(path: string, ms = 4000): Promise<Response> {
    const r = await fetch(this.url + path, { cache: 'no-store', signal: AbortSignal.timeout(ms) });
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
    return r;
  }

  /** 학습 중인 과제 명세 (연결 확인 겸) */
  async spec(): Promise<any> {
    const st = await (await this.get('/status')).json();
    if (st?.app !== 'mjstudio-rl') throw new Error('MuJoCo Studio 학습 서버가 아닙니다');
    return (await this.get('/env.json')).json();
  }

  start() {
    this.stopped = false;
    this.setState('connecting');
    void this.tick();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.setState('off');
  }

  private setState(s: LiveState) {
    if (this.state === s) return;
    this.state = s;
    this.onState?.(s);
  }

  private async tick() {
    if (this.stopped) return;
    try {
      const st = (await (await this.get('/status')).json()) as LiveStatus;
      if (st?.app !== 'mjstudio-rl') throw new Error('not a trainer');
      if (this.stopped) return;
      this.fails = 0;
      this.status = st;
      this.setState('ok');
      this.onStatus?.(st);
      if (st.version > 0 && st.version !== this.ver) {
        const bytes = new Uint8Array(await (await this.get('/policy.onnx', 15000)).arrayBuffer());
        const p = OnnxModel.parse(bytes);
        this.ver = st.version;
        this.policySteps = st.policy_steps;
        if (!this.stopped) this.onPolicy?.(p, bytes, st.policy_steps);
      }
    } catch {
      if (++this.fails >= 2) this.setState('lost');
    }
    if (!this.stopped) this.timer = window.setTimeout(() => void this.tick(), this.state === 'lost' ? 5000 : 2000);
  }
}
