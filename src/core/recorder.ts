// 3D 캔버스만 동영상으로 녹화. 메뉴·패널 같은 DOM 은 담기지 않는다.
//
// 1순위: WebCodecs(VideoEncoder, H.264) + 직접 만든 MP4 먹서.
//   - 녹화 버튼을 누른 순간부터 프레임마다 실제 시각을 붙여 인코더에 넣는다. 인코더가 준비되는 동안 들어온
//     프레임은 대기열에 쌓일 뿐 버려지지 않으므로, MediaRecorder 처럼 앞부분(큰 화면에서 0.3~0.5초)이 잘리지 않는다.
// 2순위: WebCodecs 가 없는 브라우저는 MediaRecorder + canvas.captureStream (MP4 또는 WebM).

const MR_TYPES = [
  'video/mp4;codecs=avc1.640028',
  'video/mp4;codecs=avc1',
  'video/mp4',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];
// H.264 High 프로필, 레벨 4.0 → 5.1 → 5.2 (큰 화면일수록 높은 레벨이 필요)
const AVC_CODECS = ['avc1.640028', 'avc1.640033', 'avc1.640034', 'avc1.4d0028', 'avc1.42002a'];

const hasWebCodecs = () => typeof (globalThis as any).VideoEncoder === 'function' && typeof (globalThis as any).VideoFrame === 'function';
const hasMediaRecorder = () => typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';

export function recordingSupported(): boolean {
  return hasWebCodecs() || hasMediaRecorder();
}

interface Backend {
  readonly ext: string;
  stop(): Promise<Blob | null>;
}

export class CanvasRecorder {
  private be: Backend | null = null;
  private t0 = 0;
  private starting = false;

  constructor(private canvas: HTMLCanvasElement, private fps = 30, private bitrate = 12_000_000) {}

  get recording() { return !!this.be || this.starting; }
  /** 녹화한 시간(초) */
  get elapsed() { return this.recording ? (performance.now() - this.t0) / 1000 : 0; }
  get ext() { return this.be?.ext ?? 'mp4'; }

  async start() {
    if (this.recording) return;
    this.starting = true;
    this.t0 = performance.now();
    try {
      let be: Backend | null = null;
      if (hasWebCodecs()) {
        try { be = await WebCodecsBackend.create(this.canvas, this.fps, this.bitrate, this.t0); } catch (e) { console.warn('WebCodecs 녹화를 쓸 수 없어 MediaRecorder 로 녹화합니다:', e); }
      }
      if (!be) {
        if (!hasMediaRecorder()) throw new Error('이 브라우저는 동영상 녹화를 지원하지 않습니다');
        be = new MediaRecorderBackend(this.canvas, this.fps, this.bitrate);
        this.t0 = performance.now();
      }
      this.be = be;
    } finally {
      this.starting = false;
    }
  }

  /** 멈추고 녹화 결과를 돌려준다 (녹화 중이 아니면 null) */
  async stop(): Promise<Blob | null> {
    const be = this.be;
    this.be = null;
    return be ? be.stop() : null;
  }
}

// ---------------------------------------------------------------- WebCodecs + MP4
class WebCodecsBackend implements Backend {
  readonly ext = 'mp4';
  private enc!: VideoEncoder;
  private copy: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private samples: { data: Uint8Array; ts: number; key: boolean }[] = [];
  private avcC: Uint8Array | null = null;
  private raf = 0;
  private timer = 0;
  private lastCap = -1e9;
  private nFrames = 0;
  private error: any = null;
  private stopped = false;

  private constructor(private src: HTMLCanvasElement, private w: number, private h: number, private fps: number, private t0: number) {
    this.copy = document.createElement('canvas');
    this.copy.width = w; this.copy.height = h;
    this.ctx = this.copy.getContext('2d', { alpha: false })!;
  }

  static async create(src: HTMLCanvasElement, fps: number, bitrate: number, t0: number): Promise<WebCodecsBackend> {
    // H.264(4:2:0)은 가로·세로가 짝수여야 함
    const w = Math.max(2, src.width & ~1), h = Math.max(2, src.height & ~1);
    let config: VideoEncoderConfig | null = null;
    for (const codec of AVC_CODECS) {
      const c: VideoEncoderConfig = { codec, width: w, height: h, bitrate, framerate: fps, latencyMode: 'quality', avc: { format: 'avc' } } as VideoEncoderConfig;
      try { const r = await VideoEncoder.isConfigSupported(c); if (r.supported) { config = c; break; } } catch { /* 다음 코덱 */ }
    }
    if (!config) throw new Error('H.264 인코더를 쓸 수 없습니다');
    const b = new WebCodecsBackend(src, w, h, fps, t0);
    b.enc = new VideoEncoder({
      output: (chunk, meta) => {
        const desc = meta?.decoderConfig?.description;
        if (desc && !b.avcC) b.avcC = toBytes(desc);
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        b.samples.push({ data, ts: chunk.timestamp, key: chunk.type === 'key' });
      },
      error: (e) => { b.error = e; },
    });
    b.enc.configure(config);
    b.capture(true);   // 누른 순간의 화면을 첫 프레임으로
    b.loop();
    return b;
  }

  private loop() {
    const tick = () => { if (this.stopped) return; this.capture(false); this.raf = requestAnimationFrame(tick); };
    this.raf = requestAnimationFrame(tick);
    // 탭이 가려져 rAF 가 멈춰도 시간이 맞도록 타이머로도 확인 (화면이 그대로면 같은 그림이 이어짐)
    this.timer = window.setInterval(() => this.capture(false), 1000 / this.fps);
  }

  private capture(force: boolean) {
    if (this.stopped || this.error || this.enc.state !== 'configured') return;
    const now = performance.now();
    const interval = 1000 / this.fps;
    if (!force && now - this.lastCap < interval * 0.95) return;
    // 인코더가 밀리면 이번 프레임은 건너뜀 (시각은 실제 시각이라 길이는 그대로)
    if (!force && this.enc.encodeQueueSize > 12) return;
    this.lastCap = now;
    this.ctx.drawImage(this.src, 0, 0, this.w, this.h);
    const ts = Math.round((now - this.t0) * 1000);   // µs
    const frame = new VideoFrame(this.copy, { timestamp: ts });
    const key = this.nFrames % Math.max(1, Math.round(this.fps * 2)) === 0;   // 2초마다 키프레임
    try { this.enc.encode(frame, { keyFrame: key }); } finally { frame.close(); }
    this.nFrames++;
  }

  async stop(): Promise<Blob | null> {
    this.capture(true);   // 멈춘 순간의 화면을 마지막 프레임으로
    const endUs = Math.round((performance.now() - this.t0) * 1000);
    this.stopped = true;
    cancelAnimationFrame(this.raf);
    clearInterval(this.timer);
    try { await this.enc.flush(); } catch (e) { this.error ??= e; }
    try { this.enc.close(); } catch { /* 이미 닫힘 */ }
    if (this.error) console.error('녹화 인코더 오류:', this.error);
    if (!this.samples.length || !this.avcC) return null;
    this.samples.sort((a, b) => a.ts - b.ts);
    return muxMp4(this.samples, this.avcC, this.w, this.h, endUs, this.fps);
  }
}

function toBytes(d: AllowSharedBufferSource): Uint8Array {
  if (d instanceof ArrayBuffer) return new Uint8Array(d.slice(0));
  const v = d as ArrayBufferView;
  return new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) as ArrayBuffer);
}

// ---- 최소 MP4 먹서: ftyp + moov(앞쪽, 바로 재생 가능) + mdat. H.264 한 트랙, B 프레임 없음.
const TIMESCALE = 90000;
function u32(n: number) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }
function u16(n: number) { return [(n >>> 8) & 255, n & 255]; }
function str(s: string) { return Array.from(s, (c) => c.charCodeAt(0)); }
function box(type: string, ...parts: (number[] | Uint8Array)[]): Uint8Array {
  let len = 8;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  out.set(u32(len), 0); out.set(str(type), 4);
  let o = 8;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function full(type: string, version: number, flags: number, ...parts: (number[] | Uint8Array)[]) {
  return box(type, [version, (flags >>> 16) & 255, (flags >>> 8) & 255, flags & 255], ...parts);
}
const MATRIX = [...u32(0x00010000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x00010000), ...u32(0), ...u32(0), ...u32(0), ...u32(0x40000000)];

function muxMp4(samples: { data: Uint8Array; ts: number; key: boolean }[], avcC: Uint8Array, w: number, h: number, endUs: number, fps: number): Blob {
  const n = samples.length;
  const toTicks = (us: number) => Math.round((us * TIMESCALE) / 1e6);
  // 각 샘플의 길이 = 다음 샘플 시각 - 이 샘플 시각, 마지막은 멈춘 시각까지
  const deltas: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = toTicks(samples[i].ts);
    const next = i + 1 < n ? toTicks(samples[i + 1].ts) : Math.max(t + 1, toTicks(endUs));
    deltas.push(Math.max(1, next - t));
  }
  // 첫 프레임이 0 이 아닌 시각에서 시작하면 그만큼 첫 프레임을 늘림 (영상은 항상 0초부터)
  deltas[0] += toTicks(samples[0].ts);
  const dur = deltas.reduce((a, b) => a + b, 0);
  const durMs = Math.round((dur * 1000) / TIMESCALE);

  const stts: number[] = [];
  let cnt = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0 && deltas[i] !== deltas[i - 1]) { stts.push(cnt, deltas[i - 1]); cnt = 0; }
    cnt++;
  }
  stts.push(cnt, deltas[n - 1]);
  const keys: number[] = [];
  samples.forEach((s, i) => { if (s.key) keys.push(i + 1); });
  if (!keys.length) keys.push(1);
  let mdatLen = 0;
  for (const s of samples) mdatLen += s.data.length;

  const ftyp = box('ftyp', str('isom'), u32(512), str('isom'), str('iso2'), str('avc1'), str('mp41'));
  const moov = (chunkOffset: number) => {
    const sttsBox = full('stts', 0, 0, u32(stts.length / 2), stts.flatMap((v) => u32(v)));
    const stss = full('stss', 0, 0, u32(keys.length), keys.flatMap((v) => u32(v)));
    const stsc = full('stsc', 0, 0, u32(1), u32(1), u32(n), u32(1));
    const stsz = full('stsz', 0, 0, u32(0), u32(n), samples.flatMap((s) => u32(s.data.length)));
    const stco = full('stco', 0, 0, u32(1), u32(chunkOffset));
    const avc1 = box('avc1',
      [0, 0, 0, 0, 0, 0], u16(1),            // reserved, data_reference_index
      u16(0), u16(0), u32(0), u32(0), u32(0), // pre_defined/reserved
      u16(w), u16(h), u32(0x00480000), u32(0x00480000), u32(0), u16(1),
      new Uint8Array(32),                     // compressorname
      u16(0x0018), u16(0xffff),
      box('avcC', avcC));
    const stsd = full('stsd', 0, 0, u32(1), avc1);
    const stbl = box('stbl', stsd, sttsBox, stss, stsc, stsz, stco);
    const dinf = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)));
    const minf = box('minf', full('vmhd', 0, 1, u16(0), u16(0), u16(0), u16(0)), dinf, stbl);
    const hdlr = full('hdlr', 0, 0, u32(0), str('vide'), u32(0), u32(0), u32(0), str('VideoHandler'), [0]);
    const mdhd = full('mdhd', 0, 0, u32(0), u32(0), u32(TIMESCALE), u32(dur), u16(0x55c4), u16(0));
    const mdia = box('mdia', mdhd, hdlr, minf);
    const tkhd = full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(durMs), u32(0), u32(0), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(w * 65536), u32(h * 65536));
    const trak = box('trak', tkhd, mdia);
    const mvhd = full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(durMs), u32(0x00010000), u16(0x0100), u16(0), u32(0), u32(0), MATRIX, new Uint8Array(24), u32(2));
    return box('moov', mvhd, trak);
  };
  const moovLen = moov(0).length;
  const offset = ftyp.length + moovLen + 8;
  void fps;
  return new Blob([ftyp, moov(offset), new Uint8Array([...u32(mdatLen + 8), ...str('mdat')]), ...samples.map((s) => s.data)] as BlobPart[], { type: 'video/mp4' });
}

// ---------------------------------------------------------------- MediaRecorder (예비)
class MediaRecorderBackend implements Backend {
  private rec: MediaRecorder;
  private chunks: Blob[] = [];
  private mime: string;

  constructor(canvas: HTMLCanvasElement, fps: number, bitrate: number) {
    const stream = canvas.captureStream(fps);
    const mime = MR_TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
    this.rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: bitrate });
    this.mime = this.rec.mimeType || mime || 'video/webm';
    this.rec.ondataavailable = (e) => { if (e.data.size) this.chunks.push(e.data); };
    this.rec.start(1000);
  }

  get ext() { return this.mime.startsWith('video/mp4') ? 'mp4' : 'webm'; }

  stop(): Promise<Blob | null> {
    const rec = this.rec;
    if (rec.state === 'inactive') return Promise.resolve(null);
    return new Promise((res) => {
      rec.onstop = () => {
        rec.stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(this.chunks, { type: this.mime.split(';')[0] });
        this.chunks = [];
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
