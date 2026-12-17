import type { Page } from '../main';
import { h, clear, panel, fmt, helpBtn, toast, checkbox, num, select } from '../ui/dom';
import { SimView } from '../ui/simview';
import { workspace } from '../core/workspace';
import { compileWorkspace, errorBanner } from './common';
import { Names, MjModel, MjData, INTEGRATORS, JNT_NAMES } from '../core/mujoco';
import { LiveChart } from '../ui/chart';
import { CodeEditor } from '../ui/codeEditor';
import { download } from '../core/files';
import { setThumbProvider } from '../core/actions';
import { thumb } from './viewer';

const TORTOISE_CORE = `// ===== 로봇 거북이 공통 걸음 엔진 (두 거북이 모델 모두: 액추에이터 15개, 같은 순서) =====
// 액추에이터: 앞왼(yaw,pitch,elbow) 앞오른(…) 뒤왼(yaw,pitch,knee) 뒤오른(…) 목(yaw,pitch,extend)
const IDX = { front_l: 0, front_r: 3, hind_l: 6, hind_r: 9 };
const LATERAL = { hind_l: 0.0, front_l: 0.25, hind_r: 0.5, front_r: 0.75 }; // 한 번에 한 다리 (느리고 안정)
const TROT = { front_l: 0.0, hind_r: 0.0, front_r: 0.5, hind_l: 0.5 };       // 대각선 두 다리씩 (빠름)

// 걸음 정의: stride = 다리별 보폭 배율(+ 앞으로, - 뒤로, 0 제자리), period 주기(s), swing 공중 비율
function gait(stride, opt = {}) {
  if (typeof stride === 'number') stride = { front_l: stride, front_r: stride, hind_l: stride, hind_r: stride };
  return { stride, period: opt.period ?? 4.0, swing: opt.swing ?? 0.25, offset: opt.offset ?? LATERAL, lift: opt.lift ?? 1.0 };
}
const WALK = gait(1), BACK = gait(-1);
const TROT_FWD = gait(1, { period: 2.0, swing: 0.45, offset: TROT });
const TURN_LEFT = gait({ front_l: -1, hind_l: -1, front_r: 1, hind_r: 1 }, { period: 2.0, swing: 0.45, offset: TROT });
const TURN_RIGHT = gait({ front_l: 1, hind_l: 1, front_r: -1, hind_r: -1 }, { period: 2.0, swing: 0.45, offset: TROT });

function phase(u, swing) {          // [앞뒤 -1..1, 들기 0..1]
  u = ((u % 1) + 1) % 1;
  if (u < swing) { const s = u / swing; return [-Math.cos(Math.PI * s), Math.sin(Math.PI * s)]; }
  return [1 - 2 * (u - swing) / (1 - swing), 0];
}
// 네 다리 제어값 쓰기. amp(0..1)로 걸음 전체 크기를 키우고 줄임
function legs(ctrl, t, g, amp) {
  for (const leg in IDX) {
    const i = IDX[leg], side = leg.endsWith('_l') ? 1 : -1;
    const [fwd, lift] = phase(t / g.period + g.offset[leg], g.swing);
    const k = g.stride[leg] * amp, L = g.lift * amp;
    if (leg.startsWith('front')) {
      ctrl[i] = -side * 0.30 * fwd * k;          // 어깨 yaw: 발 앞뒤
      ctrl[i + 1] = -0.40 * lift * L;            // 어깨 pitch: 위팔 들기
      ctrl[i + 2] = 0.40 * lift * L;             // 팔꿈치: 아래팔 수직 유지
    } else {
      ctrl[i] = -side * 0.15 * fwd * k;          // 고관절 yaw (보조)
      ctrl[i + 1] = -0.40 * lift * L;            // 고관절 pitch: 넓적다리 들기
      ctrl[i + 2] = 0.35 * fwd * k + 0.40 * lift * L; // 무릎: 기둥 앞뒤 + 수직 유지
    }
  }
}
// 목: yaw 진폭·주기, 끄덕임, 넣고 빼기(-0.07 = 쏙 들어감 .. 0.02)
function neck(ctrl, t, look = 0.25, lookT = 9, extend = 0, pitch = 0) {
  ctrl[12] = look * Math.sin(2 * Math.PI * t / lookT);
  ctrl[13] = pitch + 0.10 * Math.sin(2 * Math.PI * t / 4);
  ctrl[14] = extend;
}
// 움츠리기 k(0..1): 네 다리를 모두 들어 배를 바닥에 내리고 목을 집어넣음
function crouch(ctrl, k) {
  for (const leg in IDX) { const i = IDX[leg]; ctrl[i] = 0; ctrl[i + 1] = -0.55 * k; ctrl[i + 2] = 0.55 * k; }
  ctrl[12] = 0; ctrl[13] = 0.35 * k; ctrl[14] = -0.07 * k;
}
const smooth = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

// 동작 순서표 실행: [{dur, gait} | {dur, look, lookT} | {dur, crouch: 1}], 구간 경계에서 1초씩 부드럽게 멈춤
function runPlan(ctrl, t, plan, loop = true) {
  const total = plan.reduce((a, p) => a + p.dur, 0);
  let tt = loop ? t % total : Math.min(t, total - 1e-6), p = plan[0];
  for (p of plan) { if (tt < p.dur) break; tt -= p.dur; }
  if (p.crouch) { crouch(ctrl, p.crouch * smooth(Math.min(tt / 1.5, (p.dur - tt) / 1.5))); return p; }
  legs(ctrl, tt, p.gait ?? WALK, p.gait ? smooth(Math.min(tt, p.dur - tt)) : 0);
  neck(ctrl, tt, p.look ?? 0.25, p.lookT ?? 9);
  return p;
}
// ===== 엔진 끝 =====
`;

const TRACK_CORE = `// ===== 궤도형 구동부 공통 도우미 =====
// 액추에이터: 0 = left_drive, 1 = right_drive (궤도 속도 rad/s, -12..12)
// 센서: sensordata[0..2] 차체 위치, [3..5] 차체 속도(차체 기준, [3]=전진), [6..8] 자이로(rad/s), [9],[10] 좌/우 궤도 속도
const R = 0.135, MAXW = 12, TRACK = 0.72;          // 바퀴 반지름, 최대 궤도 속도, 유효 궤도 간격
const yaw = (q) => Math.atan2(2 * (q[3] * q[6] + q[4] * q[5]), 1 - 2 * (q[5] * q[5] + q[6] * q[6])); // qpos[3..6] 쿼터니언
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// 원하는 전진 속도 v(m/s)와 회전 속도 w(rad/s, + = 왼쪽)를 좌/우 궤도 속도로 바꿔 넣음 (차동 조향)
function drive(data, v, w) {
  let l = (v - w * TRACK / 2) / R, r = (v + w * TRACK / 2) / R;
  const s = Math.max(1, Math.abs(l) / MAXW, Math.abs(r) / MAXW);
  data.ctrl[0] = l / s; data.ctrl[1] = r / s;
}
// 시뮬레이션을 리셋하면(t가 줄어들면) 상태 변수를 초기화하기 위한 도우미
let _lastT = -1;
const wasReset = (t) => { const r = t < _lastT; _lastT = t; return r; };
// ===== 도우미 끝 =====
`;


const TT_CORE = TORTOISE_CORE + `
// ===== 궤도 거북이 도우미: 액추에이터 0..14 = 다리·목(위 엔진), 15 = left_drive, 16 = right_drive (rad/s, -11..11)
// 다리 서보의 0점은 '살짝 접어 든 자세'라 걸음 동작을 그대로 줘도 발이 땅에 닿지 않습니다 (배 아래 궤도로 이동).
const TR = 0.031, TMAXW = 11, TTRACK = 0.42;    // 바퀴 반지름, 최대 궤도 속도, 유효 궤도 간격(미끄럼 포함)
const yaw = (q) => Math.atan2(2 * (q[3] * q[6] + q[4] * q[5]), 1 - 2 * (q[5] * q[5] + q[6] * q[6]));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
function drive(data, v, w) {                     // v m/s (+ 앞), w rad/s (+ 왼쪽)
  let l = (v - w * TTRACK / 2) / TR, r = (v + w * TTRACK / 2) / TR;
  const s = Math.max(1, Math.abs(l) / TMAXW, Math.abs(r) / TMAXW);
  data.ctrl[15] = l / s; data.ctrl[16] = r / s;
}
// 실제 이동에 맞춘 다리 흉내: 전진·후진·회전 속도에 따라 걸음 종류와 빠르기를 고름
const STEP_V = 0.12;                             // 이 속도(m/s)에서 걸음 한 주기 = gait.period
let _ph = 0, _lt = 0;
function mimic(data, t, v, w) {
  const dt = Math.max(0, Math.min(0.05, t - _lt)); _lt = t;
  const turn = Math.abs(w) * TTRACK / 2, mag = Math.max(Math.abs(v), turn);
  const g = Math.abs(v) >= turn ? (v >= 0 ? TROT_FWD : gait(-1, { period: 2.0, swing: 0.45, offset: TROT })) : (w > 0 ? TURN_LEFT : TURN_RIGHT);
  _ph += dt * Math.min(2.5, mag / STEP_V);
  legs(data.ctrl, _ph * g.period / 2, g, Math.min(1, mag / 0.04));
}
let _lastT = -1;
const wasReset = (t) => { const r = t < _lastT; _lastT = t; if (r) { _ph = 0; _lt = 0; } return r; };
// ===== 도우미 끝 =====
`;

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
  tracked: {
    label: '궤도 차량 주행',
    code: `// 궤도형 구동부: 좌/우 궤도 속도(rad/s)로 차동 조향합니다.
// 액추에이터 0 = left_drive, 1 = right_drive (범위 -12..12, 1 rad/s ≈ 0.135 m/s)
// 직진 → 턱 넘기 → 제자리 회전 → 경사로 오르기 순서로 달립니다.
const plan = [
  // [지속 시간(s), 왼쪽, 오른쪽]
  [1.0, 0, 0],      // 정지
  [5.0, 7, 7],      // 직진: 턱과 경사로를 넘음
  [1.5, 0, 0],
  [2.0, 6, -6],     // 제자리 오른쪽 회전
  [3.0, 7, 4],      // 왼쪽으로 크게 돌기
  [2.0, -6, -6],    // 후진
];
const total = plan.reduce((a, p) => a + p[0], 0);

function control(model, data, t) {
  if (model.nu !== 2) return;      // 궤도형 구동부가 아니면 아무것도 하지 않음
  let tt = t % total, i = 0;
  while (tt > plan[i][0]) { tt -= plan[i][0]; i++; }
  data.ctrl[0] = plan[i][1];
  data.ctrl[1] = plan[i][2];
}`,
  },
  track_keys: {
    label: '궤도 차량: 키보드 조종',
    code: TRACK_CORE + `
// 키보드로 직접 운전합니다. (뷰 화면을 한 번 클릭한 뒤)
//   W / S : 전진 / 후진      A / D : 왼쪽 / 오른쪽 회전      Shift : 빠르게
// 화살표 →, Space, F 키는 플레이그라운드 단축키(한 단계 / 재생 / 화면 맞춤)라 쓰지 않습니다.
const SPEED = 0.6, FAST = 1.4, TURN = 1.6;   // m/s, m/s, rad/s
const ACCEL = 2.0;                            // 가속 정도 (클수록 즉각 반응)
const keys = window.__trackKeys || (window.__trackKeys = {});
if (!window.__trackKeysOn) {
  window.__trackKeysOn = true;
  const ok = (e) => !(e.target.closest && e.target.closest('input, textarea, select, [contenteditable], .cm-editor'));
  window.addEventListener('keydown', (e) => { if (ok(e)) keys[e.key.toLowerCase()] = true; if (e.key === 'Shift') keys.shift = true; });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; if (e.key === 'Shift') keys.shift = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
}
let v = 0, w = 0, last = 0;
function control(model, data, t) {
  if (model.nu !== 2) return;
  if (wasReset(t)) { v = 0; w = 0; }
  const dt = Math.max(0, t - last); last = t;
  const tv = ((keys.w ? 1 : 0) - (keys.s ? 1 : 0)) * (keys.shift ? FAST : SPEED);
  const tw = ((keys.a ? 1 : 0) - (keys.d ? 1 : 0)) * TURN;
  const a = 1 - Math.exp(-ACCEL * dt * 3);
  v += (tv - v) * a; w += (tw - w) * a;
  drive(data, v, w);
}`,
  },
  track_waypoints: {
    label: '궤도 차량: 웨이포인트 따라가기',
    code: TRACK_CORE + `
// 차체 위치·방향(qpos)으로 목표 지점까지의 방향 오차를 계산해 따라갑니다 (비례 제어).
// 오차가 크면 먼저 제자리에서 돌고, 어느 정도 맞으면 전진합니다. POINTS 를 바꿔 경로를 만들어 보세요.
const POINTS = [[0, -2], [-2, -2], [-2, 0], [0, 0]];   // 2 m 사각형 (장애물 없는 쪽)
const SPEED = 0.6, TOL = 0.25, KP = 2.5;
let i = 0;
function control(model, data, t) {
  if (model.nu !== 2) return;
  if (wasReset(t)) i = 0;
  const q = data.qpos, x = q[0], y = q[1], th = yaw(q);
  let [gx, gy] = POINTS[i], dist = Math.hypot(gx - x, gy - y);
  if (dist < TOL) { i = (i + 1) % POINTS.length; [gx, gy] = POINTS[i]; dist = Math.hypot(gx - x, gy - y); console.log('웨이포인트 ' + i + ' → (' + gx + ', ' + gy + ')'); }
  const err = wrap(Math.atan2(gy - y, gx - x) - th);
  const v = Math.abs(err) > 0.5 ? 0 : SPEED * Math.cos(err) * Math.min(1, dist / 0.6 + 0.2);
  drive(data, v, clamp(KP * err, -1.5, 1.5));
}`,
  },
  track_heading: {
    label: '궤도 차량: 직진 유지 (자이로 보정)',
    code: TRACK_CORE + `
// 실제 로봇처럼 왼쪽 모터가 15% 약하다고 가정합니다(MISMATCH). 그대로 두면 왼쪽으로 휘지만,
// 방향(yaw)과 자이로 각속도로 바로잡아(PD 제어) x축 차선을 따라 곧게 달립니다.
// CLOSED_LOOP = false 로 바꾸면 보정 없이 달려 10초에 약 1 m 옆으로 벗어나는 것을 비교할 수 있습니다.
const CLOSED_LOOP = true, MISMATCH = 0.85;
const SPEED = 0.8, KP = 3.0, KD = 0.3, LANE_K = 1.0;  // LANE_K: y=0 차선으로 돌아오는 정도
function control(model, data, t) {
  if (model.nu !== 2) return;
  const q = data.qpos, th = yaw(q);
  const ref = CLOSED_LOOP ? clamp(-LANE_K * q[1], -0.5, 0.5) : 0;   // 옆으로 밀리면 차선 쪽을 향함
  const w = CLOSED_LOOP ? KP * wrap(ref - th) - KD * data.sensordata[8] : 0;
  drive(data, t < 0.5 ? 0 : SPEED, w);
  data.ctrl[0] *= MISMATCH;   // 약한 왼쪽 모터 (외란)
}`,
  },
  track_cruise: {
    label: '궤도 차량: 정속 주행 (속도 PI 제어)',
    code: TRACK_CORE + `
// 경사로를 오르거나 턱을 넘을 때 속도가 떨어지지 않도록, 실제 전진 속도(센서)를 재서 궤도 속도를 보정합니다.
//   궤도 속도 = 목표/R (앞먹임) + KP·오차 + KI·∫오차
// 그래프 패널에서 chassis_vel 의 첫 값을 띄워 목표 속도와 비교해 보세요. KI = 0 으로 두면 오르막에서 처집니다.
const TARGET = 0.5, KP = 8, KI = 6;
let integ = 0, last = 0, lastLog = 0;
function control(model, data, t) {
  if (model.nu !== 2) return;
  if (wasReset(t)) { integ = 0; last = 0; lastLog = 0; }
  const dt = Math.max(0, t - last); last = t;
  const vx = data.sensordata[3], e = TARGET - vx;
  integ = clamp(integ + e * dt, -8 / Math.max(KI, 1e-6), 8 / Math.max(KI, 1e-6));   // 적분 포화 방지
  const u = TARGET / R + KP * e + KI * integ;
  const steer = -3 * wrap(yaw(data.qpos));                                   // 방향은 x축 유지
  const s = steer * TRACK / 2 / R;
  data.ctrl[0] = clamp(u - s, -MAXW, MAXW); data.ctrl[1] = clamp(u + s, -MAXW, MAXW);
  if (t - lastLog > 1) { lastLog = t; console.log('t=' + t.toFixed(1) + ' 속도 ' + vx.toFixed(2) + ' m/s (목표 ' + TARGET + ')'); }
}`,
  },
  track_slalom: {
    label: '궤도 차량: 슬라럼',
    code: TRACK_CORE + `
// 목표 방향을 사인파로 흔들고 그 방향을 따라가게 해서(방향 비례 제어) 좌우로 S자를 그리며 달립니다.
// 회전 속도를 직접 사인파로 주면 평균 방향이 한쪽으로 쏠리지만, 방향을 목표로 주면 축을 따라 갑니다.
const SPEED = 0.6, AMP = 0.6, PERIOD = 5;   // 진폭(rad), 한 번 왕복 시간(s)
function control(model, data, t) {
  if (model.nu !== 2) return;
  const ref = AMP * Math.sin(2 * Math.PI * t / PERIOD) * Math.min(1, t / 3);
  drive(data, SPEED, 3 * wrap(ref - yaw(data.qpos)) - 0.2 * data.sensordata[8]);
}`,
  },
  tortoise: {
    label: '로봇 거북이 걷기',
    code: `// 에셋 라이브러리의 "로봇 거북이"용 걷기 컨트롤러 (영상과 같은 측면순서 걸음)
// 한 번에 다리 하나만 들고, 순서: 왼뒤 → 왼앞 → 오른뒤 → 오른앞, 한 주기 4초
const PERIOD = 4.0, SWING = 0.25;
const OFFSET = { hind_l: 0.0, front_l: 0.25, hind_r: 0.5, front_r: 0.75 };
const FRONT_STRIDE = 0.30, FRONT_LIFT = 0.40;   // 앞다리: 어깨 yaw 진폭, 들기
const HIND_STRIDE = 0.35, HIND_YAW = 0.15, HIND_LIFT = 0.40; // 뒷다리: 무릎(기둥) 진폭, yaw 보조, 들기
// 액추에이터 순서: 앞왼(yaw,pitch,elbow) 앞오른(…) 뒤왼(yaw,pitch,knee) 뒤오른(…) 목(yaw,pitch,extend)
const IDX = { front_l: 0, front_r: 3, hind_l: 6, hind_r: 9 };

function phase(t, leg) {           // [앞뒤 -1..1, 들기 0..1]
  const u = ((t / PERIOD) + OFFSET[leg]) % 1;
  if (u < SWING) { const s = u / SWING; return [-Math.cos(Math.PI * s), Math.sin(Math.PI * s)]; }
  const s = (u - SWING) / (1 - SWING);
  return [1 - 2 * s, 0];
}

function control(model, data, t) {
  if (model.nu !== 15) return;     // 로봇 거북이 모델이 아니면 아무것도 하지 않음
  const ramp = Math.min(1, t / 1.5);
  for (const leg of ['front_l', 'front_r']) {
    const side = leg.endsWith('_l') ? 1 : -1, [fwd, lift] = phase(t, leg), i = IDX[leg];
    data.ctrl[i] = -side * FRONT_STRIDE * fwd * ramp;  // 어깨 yaw: 발 앞뒤
    data.ctrl[i + 1] = -FRONT_LIFT * lift * ramp;      // 어깨 pitch: 위팔 들기
    data.ctrl[i + 2] = FRONT_LIFT * lift * ramp;       // 팔꿈치: 아래팔 수직 유지
  }
  for (const leg of ['hind_l', 'hind_r']) {
    const side = leg.endsWith('_l') ? 1 : -1, [fwd, lift] = phase(t, leg), i = IDX[leg];
    data.ctrl[i] = -side * HIND_YAW * fwd * ramp;                     // 고관절 yaw: 보조
    data.ctrl[i + 1] = -HIND_LIFT * lift * ramp;                       // 고관절 pitch: 넓적다리 들기
    data.ctrl[i + 2] = (HIND_STRIDE * fwd + HIND_LIFT * lift) * ramp;  // 무릎: 기둥 앞뒤 + 수직 유지
  }
  data.ctrl[12] = 0.25 * Math.sin(2 * Math.PI * t / 9);      // 고개 두리번
  data.ctrl[13] = 0.10 * Math.sin(2 * Math.PI * t / PERIOD); // 끄덕임
  data.ctrl[14] = 0;                                         // 목 넣고 빼기 (-0.07..0.02)
}`,
  },
  tortoise_back: {
    label: '로봇 거북이: 뒤로 걷기',
    code: TORTOISE_CORE + `
// 보폭 배율을 음수로 주면 같은 걸음 순서로 뒷걸음질합니다. (20초에 약 0.5 m)
function control(model, data, t) {
  if (model.nu !== 15) return;
  legs(data.ctrl, t, BACK, Math.min(1, t / 1.5));
  neck(data.ctrl, t, 0.15, 6, -0.03);   // 조심스럽게 목을 조금 넣고 뒤로
}`,
  },
  tortoise_turn: {
    label: '로봇 거북이: 제자리 회전',
    code: TORTOISE_CORE + `
// 왼쪽 다리는 뒤로, 오른쪽 다리는 앞으로 밀어 그 자리에서 돕니다 (대각 걸음, 약 8~9°/s).
// 다리 관절 구조상 완전한 제자리는 아니고, 몸이 반지름 약 0.3 m의 작은 원을 그리며 돕니다.
// DIR = 1 이면 왼쪽(반시계), -1 이면 오른쪽(시계) 회전
const DIR = 1;
function control(model, data, t) {
  if (model.nu !== 15) return;
  legs(data.ctrl, t, DIR > 0 ? TURN_LEFT : TURN_RIGHT, Math.min(1, t / 1.5));
  neck(data.ctrl, t, 0, 9, 0, 0);
  data.ctrl[12] = 0.35 * DIR;           // 도는 쪽으로 고개를 돌림
}`,
  },
  tortoise_curve: {
    label: '로봇 거북이: 원 그리며 걷기',
    code: TORTOISE_CORE + `
// 안쪽 다리 보폭을 줄이면 그쪽으로 휘어 걷습니다. INNER = 안쪽 보폭 배율 (1 = 직진, 0 = 급회전)
const INNER = 0.3, LEFT = true;
const CURVE = gait(LEFT ? { front_l: INNER, hind_l: INNER, front_r: 1, hind_r: 1 }
                        : { front_l: 1, hind_l: 1, front_r: INNER, hind_r: INNER },
                   { period: 2.0, swing: 0.45, offset: TROT });
function control(model, data, t) {
  if (model.nu !== 15) return;
  legs(data.ctrl, t, CURVE, Math.min(1, t / 1.5));
  neck(data.ctrl, t, 0.1, 5);
  data.ctrl[12] += LEFT ? 0.25 : -0.25;  // 가는 방향을 바라봄
}`,
  },
  tortoise_trot: {
    label: '로봇 거북이: 빠른 걸음 (대각)',
    code: TORTOISE_CORE + `
// 대각선 두 다리(앞왼+뒤오른, 앞오른+뒤왼)를 함께 움직이는 트롯. 측면순서 걸음보다 약 3~4배 빠릅니다.
// PERIOD 를 줄이면 더 빨라지지만 1.4초 이하에서는 불안정해질 수 있습니다.
const PERIOD = 2.0;
const FAST = gait(1, { period: PERIOD, swing: 0.45, offset: TROT });
function control(model, data, t) {
  if (model.nu !== 15) return;
  legs(data.ctrl, t, FAST, Math.min(1, t / 1.5));
  neck(data.ctrl, t, 0.05, 6, 0.02, -0.1);  // 목을 쭉 빼고 앞을 봄
}`,
  },
  tortoise_hide: {
    label: '로봇 거북이: 숨었다가 다시 걷기',
    code: TORTOISE_CORE + `
// 걷다가 멈춰 다리와 목을 움츠려 배를 바닥에 붙이고(위험 감지!) 잠시 뒤 다시 일어나 걷습니다.
const PLAN = [
  { dur: 8, gait: WALK },          // 걷기
  { dur: 3, look: 0.6, lookT: 3 }, // 멈춰서 두리번
  { dur: 7, crouch: 1 },           // 등껍질 속으로 숨기 (목 쏙, 배 바닥)
  { dur: 3, look: 0.4, lookT: 3 }, // 조심스럽게 살피기
];
function control(model, data, t) {
  if (model.nu !== 15) return;
  runPlan(data.ctrl, t, PLAN);
}`,
  },
  tortoise_patrol: {
    label: '로봇 거북이: 순찰 미션',
    code: TORTOISE_CORE + `
// 동작 순서표(PLAN)를 바꿔 나만의 미션을 만들어 보세요. 순서대로 실행하고 끝나면 반복합니다.
// gait: WALK, BACK, TROT_FWD, TURN_LEFT, TURN_RIGHT 또는 gait({...}, {...}) 로 직접 정의
const PLAN = [
  { dur: 12, gait: WALK },         // 천천히 직진
  { dur: 10, gait: TURN_LEFT },    // 왼쪽으로 약 90° 회전
  { dur: 8, gait: TROT_FWD },      // 빠르게 직진
  { dur: 6, look: 0.6, lookT: 4 }, // 멈춰서 두리번
  { dur: 10, gait: TURN_RIGHT },   // 오른쪽으로 회전
  { dur: 6, crouch: 1 },           // 잠깐 쉬기
];
let shown = '';
function control(model, data, t) {
  if (model.nu !== 15) return;
  const p = runPlan(data.ctrl, t, PLAN);
  const name = p.crouch ? '쉬기' : p.gait ? Object.entries({ WALK, BACK, TROT_FWD, TURN_LEFT, TURN_RIGHT }).find(([, g]) => g === p.gait)?.[0] ?? '걸음' : '두리번';
  if (name !== shown) { shown = name; console.log('순찰: ' + name + ' (t=' + t.toFixed(1) + 's)'); }
}`,
  },
  land_tortoise: {
    label: '육지거북: 대각 보행 (키보드·데모)',
    code: `// 에셋 라이브러리의 "육지거북 로봇 (대각 연동)"용 보행 컨트롤러 (액추에이터 19개)
// 이 모델은 앞다리 sh_pro 하나가 같은 쪽 견대 yaw와 대각선 반대편 뒷다리 hip_pro를 equality로 함께 움직입니다
// (FL↔HR, FR↔HL). 그래서 대각선 두 다리를 한 쌍으로 함께 들고 내리는 대각 보행을 하고, 두 쌍은 반 주기 어긋납니다.
//   · 두 다리로 설 때는 무게중심이 남은 두 발을 잇는 대각선 위에 있어야 넘어지지 않습니다.
//     그래서 앞왼+뒤오른을 드는 동안 몸을 오른쪽으로, 앞오른+뒤왼을 드는 동안 왼쪽으로 옮깁니다
//     (팔꿈치·무릎을 좌우 반대로 굽혔다 폄). 이게 없으면 들린 앞발 쪽으로 몸이 기울어 발이 끌립니다.
//   · 좌우 보폭을 따로 줄 수 없으므로(쌍마다 변수 하나) 회전은 디딤 동안 앞발과 뒷발을 좌우 반대로 밀어서 합니다.
//   · 직진할 때는 출발할 때의 방향을 기억해 몸통 방향(yaw)이 틀어지면 회전 동작으로 바로잡습니다.
//
// 조종 (3D 뷰를 한 번 클릭한 뒤):  W / S 전진 / 후진,  A / D 왼쪽 / 오른쪽으로 돌기,  E 고개 숙여 풀 뜯기,  Q 고개 들기
// 키를 한 번도 누르지 않으면 자동 데모(전진 → 왼쪽으로 돌기 → 전진 → 풀 뜯기 → 후진 → 오른쪽으로 돌기)를 반복합니다.

// ---- 걸음 설정 ----
const PERIOD = 1.2;   // 한 걸음 주기(s): 두 대각쌍이 한 번씩 드는 시간
const SWING = 0.45;   // 주기 중 한 쌍이 공중에 있는 비율 (0.5 미만 → 쌍이 바뀔 때 잠깐 네 발 지탱)
const G = {
  proCenter: 0.44,  // 앞다리 sh_pro 중심 (연동 유효 범위 0.20..0.68 rad의 가운데)
  pro: 0.22,        // sh_pro 보폭 진폭 → 견대 yaw ×1.42, 대각 뒷다리 hip_pro ×1.7 이 따라 움직임
  frontLift: 0.39,  // 앞다리 어깨 거상(들기)
  hindLift: 0.37,   // 뒷다리 고관절 거상(들기)
  flexFwd: 0.45,    // 전진할 때 들면서 팔꿈치·무릎을 굽힘 (발을 높이 들어 앞으로 끌어당김)
  flexBack: 0.0,    // 후진할 때는 굽히지 않음
  sway: 0.50,       // 몸 좌우 옮기기: 팔꿈치·무릎을 좌우 반대로 굽히는 진폭(rad)
  swayLead: 0.10,   // 몸 옮기기 타이밍 (주기 비율) — 전진·회전
  swayLeadBack: -0.25, // 후진할 때의 몸 옮기기 타이밍
  turnFront: -0.30, // 회전: 디딤 동안 앞발 좌우 밀기 (팔꿈치)
  turnHind: 0.30,   // 회전: 디딤 동안 뒷발 좌우 밀기 (무릎), 앞발과 반대 방향
  heading: 1.5,     // 직진 방향 유지 게인 (방향 오차 rad → 회전 명령)
};
const SMOOTH = 1.0;  // 속도·회전 명령이 바뀔 때 따라가는 시간 상수(s)

// ---- 액추에이터 번호 (모델의 <actuator> 순서) ----
//  0 fl_sh_pro  1 fl_sh_elev  2 fl_sh_rot  3 fl_elbow  4 fl_fore_rot
//  5 fr_sh_pro  6 fr_sh_elev  7 fr_sh_rot  8 fr_elbow  9 fr_fore_rot
// 10 pelvis_yaw 11 hl_hip_elev 12 hl_hip_rot 13 hl_knee 14 hr_hip_elev 15 hr_hip_rot 16 hr_knee
// 17 neck_yaw  18 neck_pitch (+ = 고개 듦)
// 대각쌍: [앞다리 첫 번호, 앞다리 좌(+1)/우(-1), 뒷다리 첫 번호, 뒷다리 좌/우, 위상]
const PAIRS = [[0, 1, 14, -1, 0.0],   // A = 앞왼 + 뒤오른
               [5, -1, 11, 1, 0.5]];  // B = 앞오른 + 뒤왼
// 서 있는 자세 = keyframe "stand"의 관절값
const STAND = [0.4729, -0.1427, 0.1237, 1.6008, -0.0742,
               0.4729, -0.1427, 0.1237, 1.6008, -0.0742,
               0.0,
               -0.0236, 0.0611, 1.6247,
               -0.0236, 0.0611, 1.6247,
               0.0, 0.0];

// ---- 키보드 ----
const keys = window.__ldKeys || (window.__ldKeys = {});
if (!window.__ldKeysOn) {
  window.__ldKeysOn = true;
  const ok = (e) => !(e.target.closest && e.target.closest('input, textarea, select, [contenteditable], .cm-editor'));
  window.addEventListener('keydown', (e) => { if (ok(e)) { keys[e.key.toLowerCase()] = true; keys.used = true; } });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
  window.addEventListener('blur', () => { for (const k in keys) if (k !== 'used') keys[k] = false; });
}

// ---- 자동 데모 순서표: [시간(s), 전진(-1..1), 회전(+ 왼쪽, -1..1), 목 동작, 이름] ----
const PLAN = [
  [12, 1, 0, 'walk', '전진'],
  [10, 0, 1, 'walk', '왼쪽으로 돌기'],
  [10, 1, 0, 'walk', '전진'],
  [6, 0, 0, 'graze', '풀 뜯기'],
  [10, -1, 0, 'walk', '후진'],
  [10, 0, -1, 'walk', '오른쪽으로 돌기'],
];

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const yawOf = (q) => Math.atan2(2 * (q[3] * q[6] + q[4] * q[5]), 1 - 2 * (q[5] * q[5] + q[6] * q[6])); // qpos[3..6] 쿼터니언
function phase(u) {                 // u(0..1) → [앞뒤 -1..1, 들기 0..1]
  u = ((u % 1) + 1) % 1;
  if (u < SWING) { const s = u / SWING; return [-Math.cos(Math.PI * s), Math.sin(Math.PI * s)]; } // 공중: 뒤→앞으로 들어 옮김
  return [1 - 2 * (u - SWING) / (1 - SWING), 0];                                                 // 지면: 앞→뒤로 밀어 몸을 전진
}
function planAt(t) {
  const total = PLAN.reduce((a, p) => a + p[0], 0);
  let tt = t % total;
  for (const p of PLAN) { if (tt < p[0]) return p; tt -= p[0]; }
  return PLAN[0];
}
function neckTarget(mode, t, w) {   // [neck_yaw, neck_pitch]
  if (mode === 'graze') return [0.15 * Math.sin(2 * Math.PI * t / 3), -0.52 + 0.12 * Math.max(0, Math.sin(2 * Math.PI * t / 1.2))]; // 고개 숙여 오물오물
  if (mode === 'up') return [0.5 * Math.sin(2 * Math.PI * t / 5), 0.45];                                                            // 고개 들고 두리번
  return [clamp(0.5 * w + 0.15 * Math.sin(2 * Math.PI * t / 7), -0.6, 0.6), 0.05 * Math.sin(4 * Math.PI * t / PERIOD)];            // 도는 쪽을 보고 끄덕
}

let v = 0, w = 0, last = 0, shown = '', neck = [0, 0], hold = 0, cmdKey = '';
function control(model, data, t) {
  if (model.nu !== 19) return;      // 이 육지거북(대각 연동, 액추에이터 19개) 모델이 아니면 아무것도 하지 않음
  if (t < last) { v = 0; w = 0; shown = ''; neck = [0, 0]; cmdKey = ''; }   // 리셋됨
  const dt = Math.max(0, t - last); last = t;

  // 목표 명령: 키보드 또는 자동 데모 (처음 1초는 서서 자세 잡기)
  let tv, tw, mode, name;
  if (keys.used) {
    tv = (keys.w ? 1 : 0) - (keys.s ? 1 : 0);
    tw = (keys.a ? 1 : 0) - (keys.d ? 1 : 0);
    mode = keys.e ? 'graze' : keys.q ? 'up' : 'walk';
    if (mode === 'graze') { tv = 0; tw = 0; }
    name = '키보드';
  } else {
    [, tv, tw, mode, name] = planAt(Math.max(0, t - 1));
    if (t < 1) { tv = 0; tw = 0; mode = 'walk'; }
  }
  const a = 1 - Math.exp(-dt / SMOOTH);
  v += (tv - v) * a; w += (tw - w) * a;

  // 직진 방향 유지: 직진 명령이 시작될 때의 방향을 기억하고, 틀어지면 회전 동작으로 되돌림
  const yaw = yawOf(data.qpos), key = name + tv + ',' + tw;
  if (key !== cmdKey || tw !== 0 || tv === 0) hold = yaw;
  cmdKey = key;
  const fix = (tv !== 0 && tw === 0) ? clamp(G.heading * wrap(hold - yaw), -0.5, 0.5) : 0;
  const turn = clamp(w + fix, -1, 1);

  const ramp = clamp((t - 0.3) / 1.5, 0, 1);            // 시작할 때 천천히
  const amp = Math.max(Math.abs(v), Math.abs(turn));     // 걸음 크기 (0이면 그냥 서 있음)
  const flex = (v < 0 ? G.flexBack : G.flexFwd) * amp;   // 들 때 팔꿈치·무릎 굽힘
  const u0 = t / PERIOD;
  const lead = v < 0 ? G.swayLeadBack : G.swayLead;
  const sway = Math.sin(2 * Math.PI * (u0 + SWING / 2 - 0.25 - lead)) * amp * G.sway * ramp; // + = 몸을 오른쪽으로 (쌍 A를 드는 동안)

  const c = STAND.slice();
  for (const [fb, fs, hb, hs, ph] of PAIRS) {
    const [fwd, lift0] = phase(u0 + ph);
    const l = lift0 * amp;
    c[fb] = G.proCenter + G.pro * fwd * v;                                     // 쌍의 앞뒤 (대각 뒷다리·견대는 연동)
    c[fb + 1] += G.frontLift * l;                                              // 앞다리 들기
    c[fb + 3] += flex * l + fs * G.turnFront * fwd * turn - fs * sway;         // 팔꿈치: 들기 + 회전 + 몸 옮기기
    c[hb] += G.hindLift * l;                                                   // 뒷다리 들기
    c[hb + 2] += flex * l + hs * G.turnHind * fwd * turn - hs * sway;          // 무릎: 들기 + 회전 + 몸 옮기기
  }
  // 목: 목표 자세로 부드럽게 (0.4 s 시간 상수)
  const nt = neckTarget(mode, t, w), b = 1 - Math.exp(-dt / 0.4);
  for (let k = 0; k < 2; k++) { neck[k] += (nt[k] - neck[k]) * b; c[17 + k] = neck[k]; }

  for (let k = 0; k < 19; k++) {
    const lo = model.actuator_ctrlrange[2 * k], hi = model.actuator_ctrlrange[2 * k + 1];
    data.ctrl[k] = clamp(c[k], lo, hi);
  }
  if (name !== shown) { shown = name; console.log('육지거북(대각): ' + name + ' (t=' + t.toFixed(1) + 's)'); }
}`,
  },
  tt_keys: {
    label: '궤도 거북이: 키보드 조종',
    code: TT_CORE + `
// 에셋 라이브러리의 "궤도 거북이"용. 배 아래 궤도로 달리고, 다리는 공중에서 걷는 흉내만 냅니다.
//   W / S : 전진 / 후진      A / D : 왼쪽 / 오른쪽 회전      Shift : 빠르게      (뷰 화면을 한 번 클릭한 뒤)
const SPEED = 0.12, FAST = 0.3, TURN = 0.8, ACCEL = 2.0;
const keys = window.__trackKeys || (window.__trackKeys = {});
if (!window.__trackKeysOn) {
  window.__trackKeysOn = true;
  const ok = (e) => !(e.target.closest && e.target.closest('input, textarea, select, [contenteditable], .cm-editor'));
  window.addEventListener('keydown', (e) => { if (ok(e)) keys[e.key.toLowerCase()] = true; if (e.key === 'Shift') keys.shift = true; });
  window.addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; if (e.key === 'Shift') keys.shift = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
}
let v = 0, w = 0, last = 0;
function control(model, data, t) {
  if (model.nu !== 17) return;      // 궤도 거북이 모델이 아니면 아무것도 하지 않음
  if (wasReset(t)) { v = 0; w = 0; last = 0; }
  const dt = Math.max(0, t - last); last = t;
  const tv = ((keys.w ? 1 : 0) - (keys.s ? 1 : 0)) * (keys.shift ? FAST : SPEED);
  const tw = ((keys.a ? 1 : 0) - (keys.d ? 1 : 0)) * TURN;
  const a = 1 - Math.exp(-ACCEL * dt * 3);
  v += (tv - v) * a; w += (tw - w) * a;
  drive(data, v, w);
  mimic(data, t, v, w);
  neck(data.ctrl, t, 0.25 + 0.3 * Math.abs(w), 6);   // 돌 때는 고개도 그쪽으로
  if (Math.abs(w) > 0.05) data.ctrl[12] = Math.max(-0.6, Math.min(0.6, 0.5 * w));
}`,
  },
  tt_patrol: {
    label: '궤도 거북이: 순찰 미션',
    code: TT_CORE + `
// 순서표대로 달리고 돌고 멈추고 숨습니다. 다리는 실제 이동 속도에 맞춰 걷는 흉내를 냅니다.
// v: 전진 속도(m/s, - 후진), w: 회전(rad/s, + 왼쪽), look: 두리번 세기, crouch: 등껍질 속으로 숨기
const PLAN = [
  { dur: 10, v: 0.12, w: 0 },            // 천천히 직진
  { dur: 4, v: 0, w: 0.8 },              // 제자리에서 왼쪽으로
  { dur: 8, v: 0.25, w: 0 },             // 빠르게 직진
  { dur: 4, v: 0, w: 0, look: 0.6 },     // 멈춰서 두리번
  { dur: 10, v: 0.12, w: -0.35 },        // 오른쪽으로 크게 돌기
  { dur: 6, v: 0, w: 0, crouch: 1 },     // 숨기
  { dur: 5, v: -0.08, w: 0 },            // 살금살금 후진
];
let shown = -1;
function control(model, data, t) {
  if (model.nu !== 17) return;
  wasReset(t);
  const total = PLAN.reduce((a, p) => a + p.dur, 0);
  let tt = t % total, k = 0;
  while (tt >= PLAN[k].dur) { tt -= PLAN[k].dur; k++; }
  const p = PLAN[k], e = smooth(Math.min(tt, p.dur - tt));   // 구간 경계에서 1초씩 부드럽게
  const v = (p.v ?? 0) * e, w = (p.w ?? 0) * e;
  drive(data, v, w);
  if (p.crouch) crouch(data.ctrl, smooth(Math.min(tt / 1.5, (p.dur - tt) / 1.5)));
  else { mimic(data, t, v, w); neck(data.ctrl, t, p.look ?? 0.25, p.look ? 3 : 9); }
  if (k !== shown) { shown = k; console.log('순찰 ' + (k + 1) + '/' + PLAN.length + ' (t=' + t.toFixed(1) + 's)'); }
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
    el.append(h('div', { class: 'two-col' }, h('div', { class: 'center-col' }, msg, transport, center), right));
    const view = new SimView(center, { physics: true, perturb: true, helpId: 'view-controls' });
    setThumbProvider(() => thumb(view));
    view.onUnstable = (m) => { toast(m, 'error', 6000); syncTransport(); };

    let model: MjModel | null = null;
    let names: Names;
    let ctrlSliders: { inp: HTMLInputElement; val: HTMLElement }[] = [];
    let script: ((m: MjModel, d: MjData, t: number) => void) | null = null;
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
      const ed = new CodeEditor(host, localStorage.getItem('pgScript') || SCRIPT_TEMPLATES.sine.code, 'js');
      scriptErr = h('div', { class: 'script-err' });
      const status = h('span', { class: 'badge' }, '꺼짐');
      const run = () => {
        try {
          localStorage.setItem('pgScript', ed.value);
          const f = new Function(`"use strict";\n${ed.value}\n;return typeof control === 'function' ? control : null;`)();
          if (!f) throw new Error('control(model, data, t) 함수를 찾을 수 없습니다');
          script = f;
          scriptErr.textContent = '';
          status.textContent = '실행 중'; status.classList.add('on');
          if (!view.running) { view.running = true; syncTransport(); }
          toast('컨트롤러 스크립트를 적용했습니다', 'ok', 1500);
        } catch (e: any) { scriptErr.textContent = '오류: ' + e.message; script = null; status.textContent = '오류'; status.classList.remove('on'); }
      };
      const stop = () => { script = null; status.textContent = '꺼짐'; status.classList.remove('on'); };
      stopScriptUI = (msg) => { stop(); scriptErr.textContent = msg; status.textContent = '오류'; };
      ed.onSave = run;
      const tpl = h('select', { class: 'input' }, h('option', { value: '' }, '예제 템플릿…'), ...Object.entries(SCRIPT_TEMPLATES).map(([k, v]) => h('option', { value: k }, v.label))) as HTMLSelectElement;
      tpl.onchange = () => { if (tpl.value) { ed.value = SCRIPT_TEMPLATES[tpl.value].code; tpl.value = ''; } };
      return h('div', null, panel('컨트롤러 스크립트', 'playground-script',
        h('p', { class: 'small muted' }, h('code', null, 'function control(model, data, t)'), ' 가 매 물리 스텝마다 호출됩니다. data.ctrl[i]에 제어 입력을 쓰세요. Ctrl+S = 적용'),
        h('div', { class: 'row gap' }, h('button', { class: 'btn primary small', onclick: run }, '▶ 적용'), h('button', { class: 'btn small', onclick: stop }, '■ 중지'), tpl, status),
        host, scriptErr));
    };
    let stopScriptUI: (msg: string) => void = () => {};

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

    const load = (keepCam = false) => {
      clear(msg);
      tabCache.clear();
      const r = compileWorkspace();
      if (r.error) { msg.appendChild(errorBanner(r.error)); view.setModel(null); model = null; clear(tabsBody); return; }
      const wasRunning = view.running;
      view.setModel(r.model, keepCam);
      model = view.model;
      names = new Names(model);
      view.running = wasRunning;
      syncTransport();
      showTab(activeTab);
    };
    load();

    const off = workspace.on((reason) => { if (reason !== 'rename') load(reason === 'edit'); });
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
