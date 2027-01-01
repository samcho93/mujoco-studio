// 아주 작은 ONNX 실행기 — 강화학습 정책(MLP) 전용.
// 외부 라이브러리(onnxruntime-web) 없이 .onnx 파일을 직접 읽어 동기(sync)로 계산한다:
// 물리 스텝 사이에 바로 행동을 구할 수 있고, 오프라인 데스크톱 앱에서도 그대로 동작한다.
// 지원 연산: Gemm, MatMul, Add, Sub, Mul, Div, Neg, Sqrt, Exp, Tanh, Relu, LeakyRelu, Elu, Sigmoid, Softplus,
//            Clip, Max, Min, Identity, Constant, Flatten, Reshape, Squeeze, Unsqueeze, Concat, Cast
// 입력 하나(관측, [1, n] 또는 [n])와 출력 하나(행동)인 모델을 가정한다.
// (DOM·다른 모듈을 import 하지 않음: Node 검증 도구에서도 그대로 불러 쓴다. TS 전용 문법 금지)

interface Tensor { dims: number[]; data: Float64Array }
interface Node { op: string; inputs: string[]; outputs: string[]; attrs: Record<string, any> }

// ---------------- protobuf 읽기 ----------------
class Reader {
  buf: Uint8Array;
  pos: number;
  end: number;
  constructor(buf: Uint8Array, pos = 0, end = buf.length) { this.buf = buf; this.pos = pos; this.end = end; }
  more() { return this.pos < this.end; }
  varint(): number {
    let x = 0, mul = 1, b: number;
    do {
      b = this.buf[this.pos++];
      x += (b & 0x7f) * mul;
      mul *= 128;
    } while (b & 0x80);
    return x;
  }
  /** int64 varint (음수는 2^64 보수) */
  svarint64(): number {
    const start = this.pos;
    const v = this.varint();
    if (this.pos - start >= 10 || v >= 2 ** 63) return v - 2 ** 64;
    return v;
  }
  bytes(): Uint8Array { const n = this.varint(); const b = this.buf.subarray(this.pos, this.pos + n); this.pos += n; return b; }
  sub(): Reader { const n = this.varint(); const r = new Reader(this.buf, this.pos, this.pos + n); this.pos += n; return r; }
  str(): string { return new TextDecoder().decode(this.bytes()); }
  f32(): number { const v = new DataView(this.buf.buffer, this.buf.byteOffset + this.pos, 4).getFloat32(0, true); this.pos += 4; return v; }
  skip(wire: number) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) { const n = this.varint(); this.pos += n; }
    else if (wire === 5) this.pos += 4;
    else throw new Error('ONNX 파일 형식 오류 (wire type ' + wire + ')');
  }
  /** 반복 필드: packed(wire 2) 또는 하나씩 */
  repeated(wire: number, one: (r: Reader) => number, out: number[]) {
    if (wire === 2) { const r = this.sub(); while (r.more()) out.push(one(r)); }
    else out.push(one(this));
  }
}

const DT_FLOAT = 1, DT_INT32 = 6, DT_INT64 = 7, DT_DOUBLE = 11, DT_FLOAT16 = 10, DT_BOOL = 9, DT_UINT8 = 2, DT_INT8 = 3;

function half(u: number) {
  const s = u & 0x8000 ? -1 : 1, e = (u >> 10) & 0x1f, f = u & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + f / 1024);
}

function readTensor(r: Reader): { name: string; t: Tensor } {
  const dims: number[] = [];
  let type = DT_FLOAT, name = '';
  let raw: Uint8Array | null = null;
  const vals: number[] = [];
  while (r.more()) {
    const tag = r.varint(), f = tag >>> 3, w = tag & 7;
    if (f === 1) r.repeated(w, (x) => x.svarint64(), dims);
    else if (f === 2) type = r.varint();
    else if (f === 4) r.repeated(w, (x) => x.f32(), vals);
    else if (f === 5 || f === 7) r.repeated(w, (x) => x.svarint64(), vals);
    else if (f === 8) name = r.str();
    else if (f === 9) raw = r.bytes();
    else if (f === 10) r.repeated(w, (x) => { const v = new DataView(x.buf.buffer, x.buf.byteOffset + x.pos, 8).getFloat64(0, true); x.pos += 8; return v; }, vals);
    else r.skip(w);
  }
  const n = dims.reduce((a, b) => a * b, 1);
  const data = new Float64Array(n);
  if (raw) {
    const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    for (let i = 0; i < n; i++) {
      switch (type) {
        case DT_FLOAT: data[i] = dv.getFloat32(4 * i, true); break;
        case DT_DOUBLE: data[i] = dv.getFloat64(8 * i, true); break;
        case DT_INT64: data[i] = Number(dv.getBigInt64(8 * i, true)); break;
        case DT_INT32: data[i] = dv.getInt32(4 * i, true); break;
        case DT_FLOAT16: data[i] = half(dv.getUint16(2 * i, true)); break;
        case DT_BOOL: case DT_UINT8: data[i] = dv.getUint8(i); break;
        case DT_INT8: data[i] = dv.getInt8(i); break;
        default: throw new Error('지원하지 않는 텐서 자료형: ' + type);
      }
    }
  } else for (let i = 0; i < n; i++) data[i] = vals[i] ?? 0;
  return { name, t: { dims, data } };
}

function readAttr(r: Reader): { name: string; value: any } {
  let name = '', value: any = null;
  const floats: number[] = [], ints: number[] = [];
  while (r.more()) {
    const tag = r.varint(), f = tag >>> 3, w = tag & 7;
    if (f === 1) name = r.str();
    else if (f === 2) value = r.f32();
    else if (f === 3) value = r.svarint64();
    else if (f === 4) value = r.str();
    else if (f === 5) value = readTensor(r.sub()).t;
    else if (f === 7) r.repeated(w, (x) => x.f32(), floats);
    else if (f === 8) r.repeated(w, (x) => x.svarint64(), ints);
    else r.skip(w);
  }
  if (value === null) value = floats.length ? floats : ints;
  return { name, value };
}

function readNode(r: Reader): Node {
  const n: Node = { op: '', inputs: [], outputs: [], attrs: {} };
  while (r.more()) {
    const tag = r.varint(), f = tag >>> 3, w = tag & 7;
    if (f === 1) n.inputs.push(r.str());
    else if (f === 2) n.outputs.push(r.str());
    else if (f === 4) n.op = r.str();
    else if (f === 5) { const a = readAttr(r.sub()); n.attrs[a.name] = a.value; }
    else r.skip(w);
  }
  return n;
}

function readValueInfo(r: Reader): { name: string; dims: number[] } {
  let name = '';
  const dims: number[] = [];
  while (r.more()) {
    const tag = r.varint(), f = tag >>> 3, w = tag & 7;
    if (f === 1) name = r.str();
    else if (f === 2) {           // TypeProto
      const tp = r.sub();
      while (tp.more()) {
        const t2 = tp.varint();
        if (t2 >>> 3 === 1) {     // tensor_type
          const tt = tp.sub();
          while (tt.more()) {
            const t3 = tt.varint();
            if (t3 >>> 3 === 2) { // shape
              const sh = tt.sub();
              while (sh.more()) {
                const t4 = sh.varint();
                if (t4 >>> 3 === 1) {
                  const dm = sh.sub();
                  let v = -1;
                  while (dm.more()) { const t5 = dm.varint(); if (t5 >>> 3 === 1) v = dm.svarint64(); else dm.skip(t5 & 7); }
                  dims.push(v);
                } else sh.skip(t4 & 7);
              }
            } else tt.skip(t3 & 7);
          }
        } else tp.skip(t2 & 7);
      }
    } else r.skip(w);
  }
  return { name, dims };
}

// ---------------- 텐서 연산 ----------------
const size = (d: number[]) => d.reduce((a, b) => a * b, 1);

function broadcast(a: Tensor, b: Tensor, f: (x: number, y: number) => number): Tensor {
  const nd = Math.max(a.dims.length, b.dims.length);
  const ad = [...Array(nd - a.dims.length).fill(1), ...a.dims];
  const bd = [...Array(nd - b.dims.length).fill(1), ...b.dims];
  const od = ad.map((x, i) => {
    if (x === bd[i] || bd[i] === 1) return x;
    if (x === 1) return bd[i];
    throw new Error(`모양이 맞지 않습니다: [${a.dims}] · [${b.dims}]`);
  });
  const n = size(od), out = new Float64Array(n);
  if (size(ad) === n && size(bd) === n) { for (let i = 0; i < n; i++) out[i] = f(a.data[i], b.data[i]); return { dims: od, data: out }; }
  const idx = new Array(nd).fill(0);
  const strides = (d: number[]) => { const s = new Array(nd).fill(0); let k = 1; for (let i = nd - 1; i >= 0; i--) { s[i] = d[i] === 1 ? 0 : k; k *= d[i]; } return s; };
  const as = strides(ad), bs = strides(bd);
  for (let i = 0; i < n; i++) {
    let ai = 0, bi = 0;
    for (let k = 0; k < nd; k++) { ai += idx[k] * as[k]; bi += idx[k] * bs[k]; }
    out[i] = f(a.data[ai], b.data[bi]);
    for (let k = nd - 1; k >= 0; k--) { if (++idx[k] < od[k]) break; idx[k] = 0; }
  }
  return { dims: od, data: out };
}
const unary = (a: Tensor, f: (x: number) => number): Tensor => ({ dims: a.dims.slice(), data: a.data.map(f) });

function matmul(a: Tensor, b: Tensor): Tensor {
  const a2 = a.dims.length === 1 ? [1, a.dims[0]] : a.dims, b2 = b.dims.length === 1 ? [b.dims[0], 1] : b.dims;
  if (a2.length !== 2 || b2.length !== 2) throw new Error('MatMul 은 2차원까지만 지원합니다');
  const [m, k] = a2, [k2, n] = b2;
  if (k !== k2) throw new Error(`MatMul 모양 오류: [${a.dims}] × [${b.dims}]`);
  const out = new Float64Array(m * n);
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) { let s = 0; for (let t = 0; t < k; t++) s += a.data[i * k + t] * b.data[t * n + j]; out[i * n + j] = s; }
  const dims = a.dims.length === 1 ? (b.dims.length === 1 ? [] : [n]) : b.dims.length === 1 ? [m] : [m, n];
  return { dims, data: out };
}

function gemm(a: Tensor, b: Tensor, c: Tensor | undefined, at: Record<string, any>): Tensor {
  const alpha = at.alpha ?? 1, beta = at.beta ?? 1, ta = !!at.transA, tb = !!at.transB;
  const [ar, ac] = a.dims.length === 1 ? [1, a.dims[0]] : a.dims;
  const [br, bc] = b.dims;
  const M = ta ? ac : ar, K = ta ? ar : ac, N = tb ? br : bc;
  const out = new Float64Array(M * N);
  for (let i = 0; i < M; i++) for (let j = 0; j < N; j++) {
    let s = 0;
    for (let t = 0; t < K; t++) s += (ta ? a.data[t * ac + i] : a.data[i * ac + t]) * (tb ? b.data[j * bc + t] : b.data[t * bc + j]);
    out[i * N + j] = alpha * s;
  }
  let y: Tensor = { dims: [M, N], data: out };
  if (c) y = broadcast(y, { dims: c.dims, data: c.data.map((v) => v * beta) }, (x, z) => x + z);
  return y;
}

// ---------------- 모델 ----------------
export class OnnxModel {
  nodes: Node[] = [];
  init = new Map<string, Tensor>();
  inputName = '';
  inputDims: number[] = [];
  outputName = '';
  outputDims: number[] = [];
  meta: Record<string, string> = {};
  producer = '';

  static parse(bytes: Uint8Array): OnnxModel {
    const mdl = new OnnxModel();
    const r = new Reader(bytes);
    let graph: Reader | null = null;
    while (r.more()) {
      const tag = r.varint(), f = tag >>> 3, w = tag & 7;
      if (f === 7 && w === 2) graph = r.sub();
      else if (f === 2 && w === 2) mdl.producer = r.str();
      else if (f === 14 && w === 2) {
        const e = r.sub();
        let k = '', v = '';
        while (e.more()) { const t = e.varint(); if (t >>> 3 === 1) k = e.str(); else if (t >>> 3 === 2) v = e.str(); else e.skip(t & 7); }
        mdl.meta[k] = v;
      } else r.skip(w);
    }
    if (!graph) throw new Error('ONNX 그래프가 없습니다 (올바른 .onnx 파일인지 확인하세요)');
    const inputs: { name: string; dims: number[] }[] = [], outputs: { name: string; dims: number[] }[] = [];
    while (graph.more()) {
      const tag = graph.varint(), f = tag >>> 3, w = tag & 7;
      if (f === 1) mdl.nodes.push(readNode(graph.sub()));
      else if (f === 5) { const t = readTensor(graph.sub()); mdl.init.set(t.name, t.t); }
      else if (f === 11) inputs.push(readValueInfo(graph.sub()));
      else if (f === 12) outputs.push(readValueInfo(graph.sub()));
      else graph.skip(w);
    }
    const real = inputs.filter((i) => !mdl.init.has(i.name));
    if (real.length !== 1) throw new Error(`입력이 하나인 모델만 지원합니다 (입력 ${real.length}개)`);
    if (!outputs.length) throw new Error('출력이 없습니다');
    mdl.inputName = real[0].name; mdl.inputDims = real[0].dims;
    mdl.outputName = outputs[0].name; mdl.outputDims = outputs[0].dims;
    const known = new Set(Object.keys(OPS));
    const bad = [...new Set(mdl.nodes.map((n) => n.op).filter((o) => !known.has(o)))];
    if (bad.length) throw new Error('지원하지 않는 ONNX 연산: ' + bad.join(', ') + ' — MuJoCo Studio 의 export_onnx.py 로 내보낸 단순 MLP 정책을 쓰세요');
    return mdl;
  }

  /** 관측 벡터 길이 (입력 마지막 차원). 모르면 -1 */
  get obsDim() { return this.inputDims.length ? this.inputDims[this.inputDims.length - 1] : -1; }
  get actDim() { return this.outputDims.length ? this.outputDims[this.outputDims.length - 1] : -1; }

  run(obs: ArrayLike<number>): Float64Array {
    const env = new Map<string, Tensor>(this.init);
    const rank = this.inputDims.length || 2;
    env.set(this.inputName, { dims: rank === 1 ? [obs.length] : [1, obs.length], data: Float64Array.from(obs as ArrayLike<number>) });
    for (const n of this.nodes) {
      const ins = n.inputs.map((x) => (x ? env.get(x) : undefined));
      for (let i = 0; i < n.inputs.length; i++) if (n.inputs[i] && !ins[i]) throw new Error(`${n.op} 의 입력 '${n.inputs[i]}' 이 없습니다`);
      const outs = OPS[n.op](ins as Tensor[], n.attrs);
      n.outputs.forEach((o, i) => env.set(o, outs[i]));
    }
    const y = env.get(this.outputName);
    if (!y) throw new Error('출력이 계산되지 않았습니다');
    return y.data;
  }
}

const num1 = (t: Tensor | undefined, d: number) => (t && t.data.length ? t.data[0] : d);
const axesOf = (ins: Tensor[], at: Record<string, any>) => (ins[1] ? Array.from(ins[1].data) : (at.axes as number[]) ?? []);

const OPS: Record<string, (ins: Tensor[], at: Record<string, any>) => Tensor[]> = {
  Gemm: (i, a) => [gemm(i[0], i[1], i[2], a)],
  MatMul: (i) => [matmul(i[0], i[1])],
  Add: (i) => [broadcast(i[0], i[1], (x, y) => x + y)],
  Sub: (i) => [broadcast(i[0], i[1], (x, y) => x - y)],
  Mul: (i) => [broadcast(i[0], i[1], (x, y) => x * y)],
  Div: (i) => [broadcast(i[0], i[1], (x, y) => x / y)],
  Max: (i) => [i.reduce((p, c) => broadcast(p, c, Math.max))],
  Min: (i) => [i.reduce((p, c) => broadcast(p, c, Math.min))],
  Neg: (i) => [unary(i[0], (x) => -x)],
  Sqrt: (i) => [unary(i[0], Math.sqrt)],
  Exp: (i) => [unary(i[0], Math.exp)],
  Tanh: (i) => [unary(i[0], Math.tanh)],
  Relu: (i) => [unary(i[0], (x) => (x > 0 ? x : 0))],
  LeakyRelu: (i, a) => { const al = a.alpha ?? 0.01; return [unary(i[0], (x) => (x > 0 ? x : al * x))]; },
  Elu: (i, a) => { const al = a.alpha ?? 1; return [unary(i[0], (x) => (x > 0 ? x : al * (Math.exp(x) - 1)))]; },
  Sigmoid: (i) => [unary(i[0], (x) => 1 / (1 + Math.exp(-x)))],
  Softplus: (i) => [unary(i[0], (x) => (x > 20 ? x : Math.log1p(Math.exp(x))))],
  Clip: (i, a) => { const lo = num1(i[1], a.min ?? -Infinity), hi = num1(i[2], a.max ?? Infinity); return [unary(i[0], (x) => Math.min(hi, Math.max(lo, x)))]; },
  Identity: (i) => [i[0]],
  Cast: (i) => [i[0]],
  Constant: (_i, a) => {
    if (a.value) return [a.value];
    if (typeof a.value_float === 'number') return [{ dims: [], data: Float64Array.of(a.value_float) }];
    if (Array.isArray(a.value_floats)) return [{ dims: [a.value_floats.length], data: Float64Array.from(a.value_floats) }];
    if (typeof a.value_int === 'number') return [{ dims: [], data: Float64Array.of(a.value_int) }];
    if (Array.isArray(a.value_ints)) return [{ dims: [a.value_ints.length], data: Float64Array.from(a.value_ints) }];
    throw new Error('Constant 값 형식을 지원하지 않습니다');
  },
  Flatten: (i, a) => { const ax = a.axis ?? 1, d = i[0].dims; const l = size(d.slice(0, ax)); return [{ dims: [l, size(d) / l], data: i[0].data }]; },
  Reshape: (i) => {
    const d = i[0].dims, want = Array.from(i[1].data).map((v, k) => (v === 0 ? d[k] : v));
    const neg = want.indexOf(-1);
    if (neg >= 0) want[neg] = size(d) / -size(want);
    return [{ dims: want, data: i[0].data }];
  },
  Squeeze: (i, a) => {
    const d = i[0].dims, ax = axesOf(i, a).map((x) => (x < 0 ? x + d.length : x));
    return [{ dims: d.filter((v, k) => (ax.length ? !ax.includes(k) : v !== 1)), data: i[0].data }];
  },
  Unsqueeze: (i, a) => {
    const d = i[0].dims.slice(), ax = axesOf(i, a), n = d.length + ax.length;
    for (const x of ax.map((x) => (x < 0 ? x + n : x)).sort((p, q) => p - q)) d.splice(x, 0, 1);
    return [{ dims: d, data: i[0].data }];
  },
  Concat: (i, a) => {
    const nd = i[0].dims.length, ax = (a.axis ?? 0) < 0 ? a.axis + nd : a.axis ?? 0;
    const outer = size(i[0].dims.slice(0, ax));
    const dims = i[0].dims.slice();
    dims[ax] = i.reduce((s, t) => s + t.dims[ax], 0);
    const out: number[] = [];
    for (let o = 0; o < outer; o++) for (const t of i) { const inner = size(t.dims.slice(ax)); for (let k = 0; k < inner; k++) out.push(t.data[o * inner + k]); }
    return [{ dims, data: Float64Array.from(out) }];
  },
};

/** MuJoCo Studio 가 정책에 넣어 두는 과제 명세 (export_onnx.py: metadata_props 'mjstudio_env') */
export function policySpec(mdl: OnnxModel): any | null {
  const s = mdl.meta.mjstudio_env;
  if (!s) return null;
  try { return JSON.parse(s); } catch { return null; }
}
