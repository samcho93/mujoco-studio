// Simple real-time line chart on canvas.
import { h } from './dom';

const COLORS = ['#4f8cff', '#ff6b6b', '#33d17a', '#f5c211', '#c061cb', '#26c6da', '#ff9f43', '#a0a8b8'];

export class LiveChart {
  readonly el: HTMLElement;
  private cv: HTMLCanvasElement;
  private series: { name: string; data: number[] }[] = [];
  private t: number[] = [];
  maxPoints = 600;
  /** x 축 눈금 글자 (기본: 초) */
  xFmt: (t: number) => string = (t) => `${t.toFixed(2)}s`;
  private legend: HTMLElement;

  constructor(parent: HTMLElement) {
    this.cv = h('canvas', { class: 'chart-cv' }) as HTMLCanvasElement;
    this.legend = h('div', { class: 'chart-legend' });
    this.el = h('div', { class: 'chart' }, this.cv, this.legend);
    parent.appendChild(this.el);
  }

  setSeries(names: string[]) {
    this.series = names.map((n) => ({ name: n, data: [] }));
    this.t = [];
    this.legend.innerHTML = '';
    names.forEach((n, i) => this.legend.appendChild(h('span', null, h('i', { style: `background:${COLORS[i % COLORS.length]}` }), n)));
  }
  get names() { return this.series.map((s) => s.name); }
  clear() { this.t = []; for (const s of this.series) s.data = []; }

  push(t: number, values: number[]) {
    if (this.t.length && t < this.t[this.t.length - 1]) this.clear();
    this.t.push(t);
    values.forEach((v, i) => this.series[i]?.data.push(v));
    if (this.t.length > this.maxPoints) {
      this.t.shift();
      for (const s of this.series) s.data.shift();
    }
  }

  draw() {
    const cv = this.cv;
    const dpr = devicePixelRatio || 1;
    const W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== W * dpr || cv.height !== H * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
    const g = cv.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const pad = { l: 46, r: 8, t: 8, b: 18 };
    let lo = Infinity, hi = -Infinity;
    for (const s of this.series) for (const v of s.data) { if (isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
    if (!isFinite(lo)) { lo = -1; hi = 1; }
    if (hi - lo < 1e-9) { hi += 0.5; lo -= 0.5; }
    const m = (hi - lo) * 0.08; hi += m; lo -= m;
    const t0 = this.t[0] ?? 0, t1 = this.t[this.t.length - 1] ?? 1;
    const X = (t: number) => pad.l + ((t - t0) / Math.max(1e-9, t1 - t0)) * (W - pad.l - pad.r);
    const Y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
    g.strokeStyle = '#2c3440'; g.fillStyle = '#7d8796'; g.font = '10px ui-monospace, monospace'; g.lineWidth = 1;
    for (let k = 0; k <= 4; k++) {
      const v = lo + ((hi - lo) * k) / 4, y = Y(v);
      g.beginPath(); g.moveTo(pad.l, y); g.lineTo(W - pad.r, y); g.stroke();
      g.fillText(Math.abs(v) >= 1000 || (Math.abs(v) < 0.01 && v !== 0) ? v.toExponential(1) : v.toFixed(2), 2, y + 3);
    }
    g.fillText(this.xFmt(t0), pad.l, H - 4);
    g.fillText(this.xFmt(t1), W - pad.r - 40, H - 4);
    if (lo < 0 && hi > 0) { g.strokeStyle = '#47515f'; g.beginPath(); g.moveTo(pad.l, Y(0)); g.lineTo(W - pad.r, Y(0)); g.stroke(); }
    this.series.forEach((s, i) => {
      g.strokeStyle = COLORS[i % COLORS.length]; g.lineWidth = 1.6; g.beginPath();
      s.data.forEach((v, k) => { const x = X(this.t[k]), y = Y(v); if (k === 0) g.moveTo(x, y); else g.lineTo(x, y); });
      g.stroke();
    });
  }
}
