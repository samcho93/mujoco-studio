// 3D 캔버스만 동영상으로 녹화 (MediaRecorder + canvas.captureStream). 메뉴·패널 같은 DOM 은 담기지 않는다.
// 브라우저가 지원하면 MP4(H.264), 아니면 WebM(VP9/VP8) 으로 저장한다.

const TYPES = [
  'video/mp4;codecs=avc1.640028',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

export function recordingSupported(): boolean {
  return typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
}

export class CanvasRecorder {
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private t0 = 0;
  private mime = '';

  constructor(private canvas: HTMLCanvasElement, private fps = 30, private bitrate = 12_000_000) {}

  get recording() { return !!this.rec && this.rec.state !== 'inactive'; }
  /** 녹화한 시간(초) */
  get elapsed() { return this.recording ? (performance.now() - this.t0) / 1000 : 0; }
  get ext() { return this.mime.startsWith('video/mp4') ? 'mp4' : 'webm'; }

  start() {
    if (this.recording) return;
    const stream = this.canvas.captureStream(this.fps);
    this.mime = TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
    this.rec = new MediaRecorder(stream, { ...(this.mime ? { mimeType: this.mime } : {}), videoBitsPerSecond: this.bitrate });
    this.mime = this.rec.mimeType || this.mime || 'video/webm';
    this.chunks = [];
    this.rec.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    this.rec.start(1000);
    this.t0 = performance.now();
  }

  /** 멈추고 녹화 결과를 돌려준다 (녹화 중이 아니면 null) */
  stop(): Promise<Blob | null> {
    const rec = this.rec;
    if (!rec || rec.state === 'inactive') return Promise.resolve(null);
    return new Promise((res) => {
      rec.onstop = () => {
        rec.stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(this.chunks, { type: this.mime.split(';')[0] });
        this.chunks = [];
        this.rec = null;
        res(blob.size ? blob : null);
      };
      rec.stop();
    });
  }
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** 파일 이름용: 모델 이름 + 날짜시각 */
export function videoName(model: string, ext: string) {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const base = (model || 'mujoco-studio').replace(/\.(xml|mjcf)$/i, '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
  return `${base}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${ext}`;
}
