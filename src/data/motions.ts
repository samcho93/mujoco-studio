// 에셋 라이브러리 모델별 '동작' 스크립트 (플레이그라운드의 🎬 동작 버튼으로 실행, 코드는 화면에 보이지 않음).
// 각 스크립트는 scriptRuntime 의 compileControl 로 실행된다: control(model, data, t) + 전역 sim 도우미.
// 모델 판별은 액추에이터 이름과 개수로 한다 (라이브러리에서 연 모델을 수정·저장한 뒤에도 그대로 동작).
// 검증: node tools/validate-motions.mjs

export interface Motion { id: string; name: string; desc: string; keys?: string; code: string }
export interface MotionSet { assets: string[]; nu: number; acts: string[]; motions: Motion[] }

const TORTOISE_CORE = `// ===== 로봇 거북이 공통 걸음 엔진 (두 거북이 모델 모두: 액추에이터 15개, 같은 순서) =====
// 액추에이터: 앞왼(yaw,pitch,elbow) 앞오른(…) 뒤왼(yaw,pitch,knee) 뒤오른(…) 목(yaw,pitch,extend)
const IDX = { front_l: 0, front_r: 3, hind_l: 6, hind_r: 9 };
const LATERAL = { hind_l: 0.0, front_l: 0.25, hind_r: 0.5, front_r: 0.75 }; // 한 번에 한 다리 (느리고 안정)
const TROT = { front_l: 0.0, hind_r: 0.0, front_r: 0.5, hind_l: 0.5 };       // 대각선 두 다리씩 (빠름)

// 걸음 정의: stride = 다리별 보폭 배율(+ 앞으로, - 뒤로, 0 제자리), period 주기(s), swing 공중 비율
// 한 다리씩 드는 걸음(LATERAL)은 기본으로 무게 옮기기(shift, m)를 켬: 다리를 들기 전에 몸을 나머지 세 다리 쪽으로 옮겨
// 대각선 두 다리로만 버티며 뒤뚱거리는 것을 막음. 그만큼 공중 비율을 줄이고(0.2) 보폭을 키움(reach).
function gait(stride, opt = {}) {
  if (typeof stride === 'number') stride = { front_l: stride, front_r: stride, hind_l: stride, hind_r: stride };
  const offset = opt.offset ?? LATERAL, lat = offset === LATERAL;
  return { stride, period: opt.period ?? 4.0, swing: opt.swing ?? (lat ? 0.2 : 0.25), offset, lift: opt.lift ?? 1.0,
    shift: opt.shift ?? (lat ? 0.05 : 0), reach: opt.reach ?? (lat ? 1.33 : 1) };
}
const WALK = gait(1), BACK = gait(-1);
const TROT_FWD = gait(1, { period: 2.0, swing: 0.45, offset: TROT, lift: 0.6 });   // 발을 낮게 들어 덜 흔들림
const TURN_LEFT = gait({ front_l: -1, hind_l: -1, front_r: 1, hind_r: 1 }, { period: 2.4 });   // 한 다리씩 + 무게 옮기기
const TURN_RIGHT = gait({ front_l: 1, hind_l: 1, front_r: -1, hind_r: -1 }, { period: 2.4 });

function phase(u, swing) {          // [앞뒤 -1..1, 들기 0..1]
  u = ((u % 1) + 1) % 1;
  if (u < swing) { const s = u / swing; return [-Math.cos(Math.PI * s), Math.sin(Math.PI * s)]; }
  return [1 - 2 * (u - swing) / (1 - swing), 0];
}
// 무게 옮기기: 다리 붙은 방향(yaw 축 기준 각도°)과 발까지 수평 거리(m), 몸 중심에서 본 발 방향
const MOUNT = { front_l: 30, front_r: -30, hind_l: 150, hind_r: -150 }, REACH = { front_l: 0.21, front_r: 0.21, hind_l: 0.13, hind_r: 0.13 };
const FOOT_DIR = { front_l: [0.7, 0.7], front_r: [0.7, -0.7], hind_l: [-0.7, 0.7], hind_r: [-0.7, -0.7] };
function swingBump(u, swing, lead = 0.08) {   // 그 다리가 공중에 있는 구간(앞뒤로 lead 만큼 넓힘)에서 1, 가장자리는 부드럽게
  u = (((u + lead) % 1) + 1) % 1;
  const w = swing + 2 * lead;
  if (u > w) return 0;
  const k = Math.min(u / lead, (w - u) / lead, 1);
  return k * k * (3 - 2 * k);
}
// 몸을 (sx, sy) 만큼 옮기려면 디딘 발을 반대로 밀어야 함 → 각 다리 yaw 를 발 접선 방향으로 돌림
function shiftYaw(ctrl, t, g, amp) {
  let sx = 0, sy = 0;
  for (const leg in FOOT_DIR) {
    const b = swingBump(t / g.period + g.offset[leg], g.swing);
    sx -= g.shift * FOOT_DIR[leg][0] * b; sy -= g.shift * FOOT_DIR[leg][1] * b;
  }
  for (const leg in MOUNT) {
    const a = MOUNT[leg] * Math.PI / 180;
    ctrl[IDX[leg]] += -(sx * -Math.sin(a) + sy * Math.cos(a)) / REACH[leg] * amp;
  }
}
// 네 다리 제어값 쓰기. amp(0..1)로 걸음 전체 크기를 키우고 줄임
function legs(ctrl, t, g, amp) {
  for (const leg in IDX) {
    const i = IDX[leg], side = leg.endsWith('_l') ? 1 : -1;
    const [fwd, lift] = phase(t / g.period + g.offset[leg], g.swing);
    const k = g.stride[leg] * (g.reach ?? 1) * amp, L = g.lift * amp;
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
  if (g.shift) shiftYaw(ctrl, t, g, amp);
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

const L: Record<string, { label: string; code: string }> = {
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
// 키보드 상태는 실행기(sim.key)가 관리합니다 — 3D 뷰를 한 번 클릭한 뒤 누르세요
const keys = new Proxy({}, { get: (_, k) => (k === 'used' ? sim.keyUsed : sim.key(String(k))) });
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
  if (dist < TOL) { i = (i + 1) % POINTS.length; [gx, gy] = POINTS[i]; dist = Math.hypot(gx - x, gy - y); sim.log('웨이포인트 ' + i + ' → (' + gx + ', ' + gy + ')'); }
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
  if (t - lastLog > 1) { lastLog = t; sim.log('t=' + t.toFixed(1) + ' 속도 ' + vx.toFixed(2) + ' m/s (목표 ' + TARGET + ')'); }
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
// 한 번에 다리 하나만 들고, 순서: 왼뒤 → 오른앞 → 오른뒤 → 왼앞, 한 주기 4초
// 다리를 들기 직전에 몸을 나머지 세 다리 쪽으로 옮겨(무게 옮기기) 좌우로 뒤뚱거리지 않게 합니다.
const PERIOD = 4.0, SWING = 0.2;                // SWING: 한 다리가 공중에 있는 비율 (네 다리가 모두 디디는 틈에 무게를 옮김)
const OFFSET = { hind_l: 0.0, front_l: 0.25, hind_r: 0.5, front_r: 0.75 };
const FRONT_STRIDE = 0.40, FRONT_LIFT = 0.40;   // 앞다리: 어깨 yaw 진폭, 들기
const HIND_STRIDE = 0.45, HIND_YAW = 0.15, HIND_LIFT = 0.40; // 뒷다리: 무릎(기둥) 진폭, yaw 보조, 들기
const SHIFT = 0.05, LEAD = 0.08;                // 무게 옮기기 거리(m), 다리를 들기 얼마나 전부터 옮길지(주기 비율). SHIFT = 0 이면 예전처럼 뒤뚱거림
const MOUNT = { front_l: 30, front_r: -30, hind_l: 150, hind_r: -150 };          // 다리가 붙은 방향 (°)
const REACH = { front_l: 0.21, front_r: 0.21, hind_l: 0.13, hind_r: 0.13 };      // yaw 축에서 발까지 수평 거리 (m)
const FOOT_DIR = { front_l: [0.7, 0.7], front_r: [0.7, -0.7], hind_l: [-0.7, 0.7], hind_r: [-0.7, -0.7] };
// 액추에이터 순서: 앞왼(yaw,pitch,elbow) 앞오른(…) 뒤왼(yaw,pitch,knee) 뒤오른(…) 목(yaw,pitch,extend)
const IDX = { front_l: 0, front_r: 3, hind_l: 6, hind_r: 9 };

function phase(t, leg) {           // [앞뒤 -1..1, 들기 0..1]
  const u = ((t / PERIOD) + OFFSET[leg]) % 1;
  if (u < SWING) { const s = u / SWING; return [-Math.cos(Math.PI * s), Math.sin(Math.PI * s)]; }
  const s = (u - SWING) / (1 - SWING);
  return [1 - 2 * s, 0];
}

function bump(u) {                 // 그 다리가 공중에 있는 구간(앞뒤로 LEAD 만큼 넓힘)에서 1
  u = (((u + LEAD) % 1) + 1) % 1;
  const w = SWING + 2 * LEAD;
  if (u > w) return 0;
  const k = Math.min(u / LEAD, (w - u) / LEAD, 1);
  return k * k * (3 - 2 * k);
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
  // 무게 옮기기: 공중에 뜬(뜰) 다리의 반대쪽으로 몸을 (sx, sy) 옮김 → 디딘 발을 반대로 밀도록 yaw 를 접선 방향으로 더함
  let sx = 0, sy = 0;
  for (const leg in FOOT_DIR) { const b = bump(t / PERIOD + OFFSET[leg]); sx -= SHIFT * FOOT_DIR[leg][0] * b; sy -= SHIFT * FOOT_DIR[leg][1] * b; }
  for (const leg in MOUNT) {
    const a = MOUNT[leg] * Math.PI / 180;
    data.ctrl[IDX[leg]] += -(sx * -Math.sin(a) + sy * Math.cos(a)) / REACH[leg] * ramp;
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
                   { period: 2.4 });      // 한 다리씩 들고 무게를 옮기며 걸음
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
const FAST = gait(1, { period: PERIOD, swing: 0.45, offset: TROT, lift: 0.6 });   // lift: 발 드는 높이 배율 (낮을수록 덜 흔들림)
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
  { dur: 12, gait: TURN_LEFT },    // 왼쪽으로 약 90° 회전
  { dur: 8, gait: TROT_FWD },      // 빠르게 직진
  { dur: 6, look: 0.6, lookT: 4 }, // 멈춰서 두리번
  { dur: 12, gait: TURN_RIGHT },   // 오른쪽으로 회전
  { dur: 6, crouch: 1 },           // 잠깐 쉬기
];
let shown = '';
function control(model, data, t) {
  if (model.nu !== 15) return;
  const p = runPlan(data.ctrl, t, PLAN);
  const name = p.crouch ? '쉬기' : p.gait ? Object.entries({ WALK, BACK, TROT_FWD, TURN_LEFT, TURN_RIGHT }).find(([, g]) => g === p.gait)?.[0] ?? '걸음' : '두리번';
  if (name !== shown) { shown = name; sim.log('순찰: ' + name + ' (t=' + t.toFixed(1) + 's)'); }
}`,
  },
  land_tortoise: {
    label: '육지거북: 측면순서 걸음 (키보드·데모)',
    code: `// 에셋 라이브러리의 "육지거북 로봇"(네 다리 독립 구동, 액추에이터 23개)용 보행 컨트롤러
// 실제 거북이처럼 한 번에 한 다리만 드는 측면순서(lateral sequence) 걸음: 왼뒤 → 왼앞 → 오른뒤 → 오른앞
//   · 발 위치(몸통 기준 x 앞, y 왼쪽, z 위)를 목표로 정하고, 선형 역기구학으로 관절값을 계산합니다.
//     서 있는 자세에서 각 관절을 1 rad 돌렸을 때 발이 움직이는 거리(야코비안 J)를 미리 재어 두고,
//     원하는 발 이동 dp 에 대해 dq = Jᵀ (J Jᵀ)⁻¹ dp 를 씁니다 (관절 4개로 3방향을 맞추는 최소 노름 해).
//   · 다리를 들기 조금 전에 몸을 나머지 세 다리 쪽으로 옮깁니다(무게 옮기기). 디딘 발들을 반대로 밀어서 옮깁니다.
//     무게중심이 세 발이 만드는 삼각형 안에 있어야 다리를 들어도 몸이 기울지 않습니다.
//   · 보폭은 벡터로 줍니다: 전진은 모든 발을 뒤로, 회전은 발을 몸 중심 둘레 접선 방향으로 밀어서 돕니다.
//   · 직진할 때는 출발할 때의 방향을 기억해 몸통 방향(yaw)이 틀어지면 회전을 섞어 바로잡습니다.
//
// 조종 (3D 뷰를 한 번 클릭한 뒤):  W / S 전진 / 후진,  A / D 왼쪽 / 오른쪽으로 돌기,  E 고개 숙여 풀 뜯기,  Q 고개 들기
// 키를 한 번도 누르지 않으면 자동 데모(전진 → 왼쪽으로 돌기 → 전진 → 풀 뜯기 → 후진 → 오른쪽으로 돌기)를 반복합니다.

// ---- 걸음 설정 ----
const PERIOD = 1.8;    // 네 다리가 한 번씩 드는 시간(s)
const SWING = 0.2;     // 한 다리가 공중에 있는 비율 (나머지 시간엔 네 다리 또는 세 다리로 지탱)
const OFFSET = { hl: 0.0, fl: 0.75, hr: 0.5, fr: 0.25 };   // 드는 순서: 왼뒤(0) → 왼앞(.25) → 오른뒤(.5) → 오른앞(.75)
const STRIDE = 0.06;   // 보폭(m): 디딘 발이 한 주기 동안 미는 거리
const LIFT = 0.022;    // 발 드는 높이(m)
const SHIFT = 0.025;   // 무게 옮기기 거리(m). 0 이면 다리를 들 때마다 몸이 그쪽으로 기울어 뒤뚱거립니다
const LEAD = 0.08;     // 다리를 들기 얼마나 전부터 몸을 옮길지 (주기 비율)
const TURN_R = 0.2;    // 회전 보폭 환산 반지름(m): 회전 명령 1 = 이 반지름에서 STRIDE 만큼 접선으로 밂
const HEADING = 1.5;   // 직진 방향 유지 게인
const SMOOTH = 0.8;    // 속도·회전 명령이 바뀔 때 따라가는 시간 상수(s)

// ---- 다리 모델: 서 있는 자세의 발 위치, 쓰는 관절, 서 있는 자세의 관절값, 야코비안(관절 1 rad 당 발 이동 m) ----
const FRONT_J = { girdle_yaw: [0.104, 0.002, 0.015], sh_pro: [0.062, -0.024, 0], sh_elev: [0.044, 0.078, 0.066], elbow: [-0.038, -0.069, 0.014] };
const HIND_J = { hip_pro: [0.053, 0.015, 0], hip_elev: [-0.016, 0.092, 0.055], hip_rot: [-0.091, -0.016, 0.006], knee: [0.016, -0.091, 0.008] };
const STAND_Q = { girdle_yaw: 0.0379, sh_pro: 0.4729, sh_elev: -0.1427, sh_rot: 0.1237, elbow: 1.6008, fore_rot: -0.0742,
                  hip_pro: -0.17, hip_elev: -0.0236, hip_rot: 0.0611, knee: 1.6247 };
const FOOT = { fl: [0.100, 0.135], fr: [0.100, -0.135], hl: [-0.110, 0.105], hr: [-0.110, -0.105] };
function legModel(leg) {             // 오른쪽 다리는 왼쪽의 거울: 야코비안의 y 성분 부호만 바뀜
  const tbl = leg[0] === 'f' ? FRONT_J : HIND_J, s = leg[1] === 'l' ? 1 : -1;
  const joints = Object.keys(tbl);
  return { joints, J: joints.map((j) => [tbl[j][0], s * tbl[j][1], tbl[j][2]]) };
}
const LEGS = {}; for (const leg in FOOT) LEGS[leg] = legModel(leg);

// dq = Jᵀ (J Jᵀ)⁻¹ dp  (J: 관절별 열 벡터 목록)
function ik(J, dp) {
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const c of J) for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) A[r][k] += c[r] * c[k];
  const [a, b, c] = A;
  const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  const inv = [[b[1] * c[2] - b[2] * c[1], a[2] * c[1] - a[1] * c[2], a[1] * b[2] - a[2] * b[1]],
               [b[2] * c[0] - b[0] * c[2], a[0] * c[2] - a[2] * c[0], a[2] * b[0] - a[0] * b[2]],
               [b[0] * c[1] - b[1] * c[0], a[1] * c[0] - a[0] * c[1], a[0] * b[1] - a[1] * b[0]]];
  const y = inv.map((row) => (row[0] * dp[0] + row[1] * dp[1] + row[2] * dp[2]) / det);
  return J.map((col) => col[0] * y[0] + col[1] * y[1] + col[2] * y[2]);
}

// ---- 키보드 (실행기 sim.key 가 관리 — 3D 뷰를 한 번 클릭한 뒤 누르세요) ----
const keys = new Proxy({}, { get: (_, k) => (k === 'used' ? sim.keyUsed : sim.key(String(k))) });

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
const yawOf = (q) => Math.atan2(2 * (q[3] * q[6] + q[4] * q[5]), 1 - 2 * (q[5] * q[5] + q[6] * q[6]));
function phase(u) {                 // u(0..1) → [앞뒤 -1..1(+ = 앞), 들기 0..1]
  u = ((u % 1) + 1) % 1;
  if (u < SWING) { const s = u / SWING; return [-Math.cos(Math.PI * s), Math.sin(Math.PI * s)]; }   // 공중: 뒤 → 앞
  return [1 - 2 * (u - SWING) / (1 - SWING), 0];                                                   // 디딤: 앞 → 뒤로 밀기
}
function bump(u) {                  // 그 다리가 공중에 있는 구간(앞뒤로 LEAD 만큼 넓힘)에서 1
  u = (((u + LEAD) % 1) + 1) % 1;
  const w = SWING + 2 * LEAD;
  if (u > w) return 0;
  const k = Math.min(u / LEAD, (w - u) / LEAD, 1);
  return k * k * (3 - 2 * k);
}
function planAt(t) {
  const total = PLAN.reduce((a, p) => a + p[0], 0);
  let tt = t % total;
  for (const p of PLAN) { if (tt < p[0]) return p; tt -= p[0]; }
  return PLAN[0];
}
function neckTarget(mode, t, w) {   // [neck_yaw, neck_pitch]
  if (mode === 'graze') return [0.15 * Math.sin(2 * Math.PI * t / 3), -0.52 + 0.12 * Math.max(0, Math.sin(2 * Math.PI * t / 1.2))];
  if (mode === 'up') return [0.5 * Math.sin(2 * Math.PI * t / 5), 0.45];
  return [clamp(0.5 * w + 0.15 * Math.sin(2 * Math.PI * t / 7), -0.6, 0.6), 0.04 * Math.sin(4 * Math.PI * t / PERIOD)];
}

let v = 0, w = 0, last = 0, shown = '', neck = [0, 0], hold = 0, cmdKey = '', gt = 0, kbOn = false;
function control(model, data, t) {
  if (!sim.hasAct('a_fl_girdle_yaw') || !sim.hasAct('a_hr_hip_pro')) return;   // 네 다리 독립 육지거북 모델이 아니면 아무것도 안 함
  if (t < last) { v = 0; w = 0; shown = ''; neck = [0, 0]; cmdKey = ''; gt = 0; }
  const dt = Math.max(0, t - last); last = t;
  // 조종 키(W/A/S/D/E/Q)를 한 번이라도 누르면 그때부터 키보드 조종 (F·T 같은 화면 단축키는 무시)
  if (['w', 'a', 's', 'd', 'e', 'q'].some((k) => keys[k])) kbOn = true;

  let tv, tw, mode, name;
  if (kbOn) {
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

  // 직진 방향 유지
  const yaw = yawOf(data.qpos), key = name + tv + ',' + tw;
  if (key !== cmdKey || tw !== 0 || tv === 0) hold = yaw;
  cmdKey = key;
  const fix = (tv !== 0 && tw === 0) ? clamp(HEADING * wrap(hold - yaw), -0.5, 0.5) : 0;
  const turn = clamp(w + fix, -1, 1);

  const ramp = clamp((t - 0.3) / 1.5, 0, 1);
  const amp = Math.max(Math.abs(v), Math.abs(turn)) * ramp;   // 걸음 크기 (0 이면 서 있음 — 다리를 들지 않음)
  if (amp > 0.02) gt += dt;                                   // 걸음 시계: 서 있는 동안은 멈춰서 다음에 이어서 걸음
  const u0 = gt / PERIOD;

  // 무게 옮기기: 공중에 뜬(뜰) 다리 반대쪽으로 몸을 (sx, sy) 옮김
  let sx = 0, sy = 0;
  for (const leg in FOOT) {
    const b = bump(u0 + OFFSET[leg]), p = FOOT[leg], n = Math.hypot(p[0], p[1]);
    sx -= SHIFT * p[0] / n * b; sy -= SHIFT * p[1] / n * b;
  }

  for (const leg in FOOT) {
    const p = FOOT[leg], [fwd, lift] = phase(u0 + OFFSET[leg]);
    // 보폭 벡터: 전진 v 는 앞뒤, 회전 turn 은 발 위치의 접선 방향 (-y, x)
    const dx = STRIDE * (v + turn * (-p[1]) / TURN_R) / 2, dy = STRIDE * (turn * p[0] / TURN_R) / 2;
    const dp = [dx * fwd - sx * amp, dy * fwd - sy * amp, LIFT * lift * amp];   // 몸을 s 만큼 옮기려면 발은 -s
    const { joints, J } = LEGS[leg], dq = ik(J, dp);
    joints.forEach((j, k) => sim.set('a_' + leg + '_' + j, STAND_Q[j] + dq[k]));
    for (const j of (leg[0] === 'f' ? ['sh_rot', 'fore_rot'] : [])) sim.set('a_' + leg + '_' + j, STAND_Q[j]);
  }
  sim.set('a_pelvis_yaw', 0);
  const nt = neckTarget(mode, t, w), b = 1 - Math.exp(-dt / 0.4);
  for (let k = 0; k < 2; k++) neck[k] += (nt[k] - neck[k]) * b;
  sim.set('a_neck_yaw', neck[0]); sim.set('a_neck_pitch', neck[1]);
  if (name !== shown) { shown = name; sim.log('육지거북: ' + name + ' (t=' + t.toFixed(1) + 's)'); }
}`,
  },
  drone_x2: {
    label: '드론(Skydio X2): 위치·자세 제어 비행',
    code: `// 에셋 라이브러리의 "쿼드로터 드론 (Skydio X2)"용 비행 컨트롤러
// 모터 4개(thrust1~4)는 각각 위로 미는 힘(0~13 N)과 프로펠러 반작용 토크를 냅니다.
// 드론은 기울어져야 옆으로 갈 수 있으므로, 제어는 두 단계로 나눕니다 (cascade 제어):
//   1) 위치 제어: 목표 위치·속도와의 차이로 "필요한 가속도"를 구하고, 중력을 더해 필요한 추력 벡터 T 를 만듭니다.
//      몸통 z축을 T 방향으로 기울이면 그 방향으로 가속합니다 (기울기는 MAX_TILT 로 제한).
//   2) 자세 제어: 목표 자세(z축 = T 방향, 머리 = 목표 yaw)와 현재 자세의 차이(회전 오차)와 각속도로 토크를 구합니다.
//   3) 믹서: 총 추력 F 와 토크(roll·pitch·yaw)를 네 모터의 힘으로 나눕니다.
//      roll  = 왼쪽 모터(2,3) − 오른쪽 모터(1,4),  pitch = 뒤 모터(1,2) − 앞 모터(3,4),
//      yaw   = 반시계 프로펠러(2,4) − 시계 프로펠러(1,3)  (gear 의 0.0201 = 추력 1 N 당 반작용 토크)
// 비행 경로는 PLAN 순서표로 정합니다. 각 구간은 부드럽게 출발·정지(최소 저크 곡선)하도록 시간을 휘어 씁니다.
//
// 조종 (3D 뷰를 한 번 클릭한 뒤):  W / S 앞 / 뒤,  A / D 왼쪽 / 오른쪽,  Q / E 왼쪽 / 오른쪽으로 돌기,  R / V 위 / 아래
// 키를 한 번도 누르지 않으면 PLAN 을 따라 자동 비행합니다.

// ---- 기체·제어 설정 ----
const MASS = 1.325, G = 9.81;            // 기체 질량(kg): 로터 0.25 × 4 + 몸통 0.325
const ARM_X = 0.14, ARM_Y = 0.18, YAW_K = 0.0201;   // 모터 위치(m), 추력 1 N 당 반작용 토크(N·m)
const KP = 4.0, KD = 3.2, KI = 0.8;      // 위치 게인 (P: 위치 오차, D: 속도 오차, I: 오차 적분 — 바람처럼 계속 미는 힘을 이겨냄)
const KR = [1.4, 1.2, 0.5], KW = [0.22, 0.18, 0.12];   // 자세 게인 (roll, pitch, yaw): 회전 오차, 각속도
const MAX_TILT = 0.5;                    // 최대 기울기(rad, 약 29°)
const MAX_ACC = 4.0;                     // 위치 제어가 요구할 수 있는 최대 수평 가속도(m/s²)
const YAW_RATE = 1.5;                    // 목표 yaw 가 바뀔 때 최대 회전 속도(rad/s)

// ---- 비행 순서표 ----
// ['hold', 시간, yaw?]                      : 제자리 정지비행
// ['goto', 시간, x, y, z, yaw?]              : (x, y, z) 로 직선 이동 (출발 지점 기준 상대 좌표, z 는 바닥에서 높이)
// ['circle', 시간, 중심x, 중심y, 바퀴수, yaw?] : 지금 위치에서 중심 둘레를 돎 (+ 반시계)
// ['eight', 시간, 가로, 세로, 횟수, yaw?]     : 지금 위치를 지나는 8자 비행
// ['land', 시간]                            : 내려앉아 모터 끄기
// yaw: 숫자(rad, 0 = +x 방향)면 그 방향으로, 'path' 면 가는 방향을 바라봄, 생략하면 그대로
const PLAN = [
  ['goto', 3, 0, 0, 1.2, 0, '이륙'],
  ['hold', 2, 0, '정지비행'],
  ['goto', 3, 1.5, 0, 1.2, 'path', '사각형 비행'],
  ['goto', 3, 1.5, 1.5, 1.2, 'path', '사각형 비행'],
  ['goto', 3, 0, 1.5, 1.2, 'path', '사각형 비행'],
  ['goto', 3, 0, 0, 1.2, 'path', '사각형 비행'],
  ['hold', 1.5, 0, '정지비행'],
  ['circle', 10, -1.2, 0, 1, 'path', '원 비행'],
  ['eight', 12, 1.5, 0.9, 1, 'path', '8자 비행'],
  ['goto', 6, 0, 0, 2.2, 6.283, '나선 상승 (제자리 회전)'],
  ['goto', 3, 0, 0, 1.0, 6.283, '하강'],
  ['land', 4, '착륙'],
  ['hold', 2, '착륙'],
];
const LOOP = true;          // 순서표를 다 돌면 처음부터 다시
const GUST = 0;             // 바람 세기(N): 0 보다 크면 몸통에 무작위로 바뀌는 수평 힘을 가함

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const minjerk = (s) => { s = clamp(s, 0, 1); return s * s * s * (10 - 15 * s + 6 * s * s); };
function rotm(q) {          // 쿼터니언(w,x,y,z) → 회전행렬 (행 우선, 열 = 몸통 x·y·z 축)
  const [w, x, y, z] = q;
  return [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
          2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
          2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };

// 순서표 → 시간 t 의 목표 위치 [x, y, z], 목표 yaw(또는 'path'), 이름, 착륙 여부
let segs = null;
function buildSegs(p0, yaw0) {
  segs = []; let p = p0.slice(), yaw = yaw0, t = 0;
  for (const s of PLAN) {
    const [type, dur] = s, seg = { type, t0: t, dur, from: p.slice(), yawFrom: yaw };
    if (type === 'hold') { seg.to = p.slice(); seg.yaw = s[2]; seg.name = s[3] ?? s[2]; }
    else if (type === 'goto') { seg.to = [p0[0] + s[2], p0[1] + s[3], s[4]]; seg.yaw = s[5]; seg.name = s[6]; }
    else if (type === 'circle') { seg.c = [p0[0] + s[2], p0[1] + s[3]]; seg.laps = s[4]; seg.yaw = s[5]; seg.name = s[6]; seg.to = p.slice(); }
    else if (type === 'eight') { seg.a = s[2]; seg.b = s[3]; seg.n = s[4]; seg.yaw = s[5]; seg.name = s[6]; seg.to = p.slice(); }
    else if (type === 'land') { seg.to = [p[0], p[1], 0.0]; seg.name = s[2]; }
    if (typeof seg.yaw === 'number') yaw = seg.yaw;
    segs.push(seg); p = seg.to.slice(); t += dur;
  }
  segs.total = t;
}
function pathAt(seg, u) {   // u: 0..1 (휘어진 시간)
  const f = seg.from;
  if (seg.type === 'circle') {
    const r = Math.hypot(f[0] - seg.c[0], f[1] - seg.c[1]), a0 = Math.atan2(f[1] - seg.c[1], f[0] - seg.c[0]), a = a0 + 2 * Math.PI * seg.laps * u;
    return [seg.c[0] + r * Math.cos(a), seg.c[1] + r * Math.sin(a), f[2]];
  }
  if (seg.type === 'eight') {
    const a = 2 * Math.PI * seg.n * u;
    return [f[0] + seg.a * Math.sin(a), f[1] + seg.b * Math.sin(2 * a) / 2, f[2]];
  }
  return [f[0] + (seg.to[0] - f[0]) * u, f[1] + (seg.to[1] - f[1]) * u, f[2] + (seg.to[2] - f[2]) * u];
}
function target(t) {
  let tt = LOOP ? t % segs.total : Math.min(t, segs.total - 1e-6), seg = segs[segs.length - 1];
  for (const s of segs) if (tt < s.t0 + s.dur) { seg = s; break; }
  const k = (tt - seg.t0) / seg.dur, u = (seg.type === 'circle' || seg.type === 'eight') ? minjerk(k) : minjerk(k);
  const h = 0.01, p = pathAt(seg, u), p2 = pathAt(seg, minjerk(k + h / seg.dur)), p1 = pathAt(seg, minjerk(k - h / seg.dur));
  const v = [0, 1, 2].map((i) => (p2[i] - p1[i]) / (2 * h));
  let yaw = seg.yaw;
  if (typeof yaw === 'number' && seg.type !== 'hold') yaw = seg.yawFrom + (yaw - seg.yawFrom) * u;   // 2π 같은 큰 회전도 그대로 보간
  return { p, v, yaw, name: seg.name, land: seg.type === 'land', landK: k, first: tt < 0.02 };
}

// ---- 키보드 ----
const keys = new Proxy({}, { get: (_, k) => sim.key(String(k)) });

let last = 0, ei = [0, 0, 0], yawD = 0, shown = '', kb = false, sp = null, off = false, t0 = 0, gust = [0, 0], gustT = 0;
function control(model, data, t) {
  if (!sim.hasAct('thrust1') || !sim.hasAct('thrust4') || model.nu !== 4) return;   // Skydio X2 모델이 아니면 아무것도 안 함
  const q = [data.qpos[3], data.qpos[4], data.qpos[5], data.qpos[6]], R = rotm(q);
  const pos = [data.qpos[0], data.qpos[1], data.qpos[2]], vel = [data.qvel[0], data.qvel[1], data.qvel[2]], w = [data.qvel[3], data.qvel[4], data.qvel[5]];
  const yaw = Math.atan2(R[3], R[0]);
  if (t < last || !segs) { buildSegs([pos[0], pos[1], Math.max(pos[2], 0)], yaw); ei = [0, 0, 0]; yawD = yaw; shown = ''; kb = false; sp = null; off = false; }
  const dt = Math.max(0, t - last); last = t;

  // 목표 정하기: 키보드(한 번이라도 조종 키를 누르면) 또는 순서표
  if (['w', 'a', 's', 'd', 'q', 'e', 'r', 'v'].some((k) => keys[k])) kb = true;
  let tg;
  if (kb) {
    if (!sp) sp = { p: [pos[0], pos[1], Math.max(pos[2], 0.5)], yaw };
    const f = (keys.w ? 1 : 0) - (keys.s ? 1 : 0), l = (keys.a ? 1 : 0) - (keys.d ? 1 : 0), u = (keys.r ? 1 : 0) - (keys.v ? 1 : 0);
    const spd = keys.shift ? 3 : 1.5, c = Math.cos(sp.yaw), s = Math.sin(sp.yaw);
    const v = [spd * (f * c - l * s), spd * (f * s + l * c), u * 0.8];
    for (let i = 0; i < 3; i++) sp.p[i] += v[i] * dt;
    sp.p[2] = clamp(sp.p[2], 0.15, 8);
    sp.yaw += ((keys.q ? 1 : 0) - (keys.e ? 1 : 0)) * 1.5 * dt;
    tg = { p: sp.p, v, yaw: sp.yaw, name: '키보드', land: false };
    off = false;
  } else tg = target(t);
  if (tg.name !== shown) { shown = tg.name; sim.log('드론: ' + tg.name + ' (t=' + t.toFixed(1) + 's)'); }

  // 착륙: 바닥에 닿으면 모터를 끔. 순서표가 처음으로 돌아가면 다시 켬
  if (!kb && tg.first) off = false;
  if (tg.land && tg.landK > 0.6 && pos[2] < 0.03 && Math.hypot(vel[0], vel[1], vel[2]) < 0.15) off = true;
  if (off) { for (let i = 1; i <= 4; i++) sim.set('thrust' + i, 0); ei = [0, 0, 0]; yawD = yaw; return; }

  // 목표 yaw (회전 속도 제한)
  let yt = tg.yaw;
  if (yt === 'path') yt = Math.hypot(tg.v[0], tg.v[1]) > 0.15 ? Math.atan2(tg.v[1], tg.v[0]) : yawD;
  if (typeof yt === 'number') yawD += clamp(wrap(yt - yawD), -YAW_RATE * dt, YAW_RATE * dt);

  // 1) 위치 제어 → 필요한 추력 벡터
  const ep = [0, 1, 2].map((i) => tg.p[i] - pos[i]), ev = [0, 1, 2].map((i) => tg.v[i] - vel[i]);
  for (let i = 0; i < 3; i++) ei[i] = clamp(ei[i] + ep[i] * dt, -2, 2);
  let a = [0, 1, 2].map((i) => KP * ep[i] + KD * ev[i] + KI * ei[i]);
  const ah = Math.hypot(a[0], a[1]); if (ah > MAX_ACC) { a[0] *= MAX_ACC / ah; a[1] *= MAX_ACC / ah; }
  let T = [MASS * a[0], MASS * a[1], MASS * Math.max(a[2] + G, 0.3 * G)];
  const th = Math.hypot(T[0], T[1]), lim = T[2] * Math.tan(MAX_TILT);
  if (th > lim) { T[0] *= lim / th; T[1] *= lim / th; }
  const bz = [R[2], R[5], R[8]];
  const F = T[0] * bz[0] + T[1] * bz[1] + T[2] * bz[2];       // 몸통 z축 방향 성분만 낼 수 있음

  // 2) 자세 제어: 목표 자세 Rd = [xd yd zd]
  const zd = norm(T), xc = [Math.cos(yawD), Math.sin(yawD), 0], yd = norm(cross(zd, xc)), xd = cross(yd, zd);
  const Rd = [xd[0], yd[0], zd[0], xd[1], yd[1], zd[1], xd[2], yd[2], zd[2]];
  // e = ½ vee(Rdᵀ R − Rᵀ Rd)
  const M = (A, B, i, j) => A[i] * B[j] + A[3 + i] * B[3 + j] + A[6 + i] * B[6 + j];   // (Aᵀ B)_ij
  const eR = [0.5 * (M(Rd, R, 2, 1) - M(R, Rd, 2, 1)), 0.5 * (M(Rd, R, 0, 2) - M(R, Rd, 0, 2)), 0.5 * (M(Rd, R, 1, 0) - M(R, Rd, 1, 0))];
  const tau = [0, 1, 2].map((i) => -KR[i] * eR[i] - KW[i] * w[i]);

  // 3) 믹서: [F, τx, τy, τz] → 모터 1~4 (1 뒤오른쪽, 2 뒤왼쪽, 3 앞왼쪽, 4 앞오른쪽)
  const fx = tau[0] / (4 * ARM_Y), fy = tau[1] / (4 * ARM_X), fz = tau[2] / (4 * YAW_K), f0 = F / 4;
  const mot = [f0 - fx + fy - fz, f0 + fx + fy + fz, f0 + fx - fy - fz, f0 - fx - fy + fz];
  for (let i = 0; i < 4; i++) sim.set('thrust' + (i + 1), clamp(mot[i], 0, 13));

  // 바람 (GUST > 0 일 때): 2초마다 방향·세기가 바뀌는 수평 힘
  if (GUST > 0) {
    if (t - gustT > 2 || t < gustT) { gustT = t; const ang = Math.random() * 2 * Math.PI, g = GUST * (0.5 + Math.random() * 0.5); gust = [g * Math.cos(ang), g * Math.sin(ang)]; }
    const b = sim.body('x2'); data.xfrc_applied[6 * b] = gust[0]; data.xfrc_applied[6 * b + 1] = gust[1];
  }
}`,
  },
  tt_keys: {
    label: '궤도 거북이: 키보드 조종',
    code: TT_CORE + `
// 에셋 라이브러리의 "궤도 거북이"용. 배 아래 궤도로 달리고, 다리는 공중에서 걷는 흉내만 냅니다.
//   W / S : 전진 / 후진      A / D : 왼쪽 / 오른쪽 회전      Shift : 빠르게      (뷰 화면을 한 번 클릭한 뒤)
const SPEED = 0.12, FAST = 0.3, TURN = 0.8, ACCEL = 2.0;
// 키보드 상태는 실행기(sim.key)가 관리합니다 — 3D 뷰를 한 번 클릭한 뒤 누르세요
const keys = new Proxy({}, { get: (_, k) => (k === 'used' ? sim.keyUsed : sim.key(String(k))) });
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
  if (k !== shown) { shown = k; sim.log('순찰 ' + (k + 1) + '/' + PLAN.length + ' (t=' + t.toFixed(1) + 's)'); }
}`,
  },
};

// 육지거북: 같은 보행 엔진에 순서표(PLAN)만 바꿔 여러 동작을 만든다
const LT = L.land_tortoise.code;
const ltPlan = (plan: string, keyboard = false) => {
  let c = LT.replace(/const PLAN = \[[\s\S]*?\n\];/, `const PLAN = [\n${plan}\n];`);
  if (keyboard) c = c.replace('if (kbOn) {', 'if (true) {');
  return c;
};

// 드론: 같은 비행 컨트롤러에 순서표(PLAN)·설정만 바꿔 여러 동작을 만든다
const DR = L.drone_x2.code;
const drPlan = (plan: string, opts: { loop?: boolean; gust?: number; keyboard?: boolean } = {}) => {
  let c = DR.replace(/const PLAN = \[[\s\S]*?\n\];/, `const PLAN = [\n${plan}\n];`);
  if (opts.loop === false) c = c.replace('const LOOP = true;', 'const LOOP = false;');
  if (opts.gust) c = c.replace('const GUST = 0;', `const GUST = ${opts.gust};`);
  if (opts.keyboard) c = c.replace("if (['w', 'a', 's', 'd', 'q', 'e', 'r', 'v'].some((k) => keys[k])) kb = true;", 'kb = true;   // 키보드 조종 전용');
  return c;
};

// ---------------------------------------------------------------- 새 동작 스크립트
// 공통 머리말: 각 스크립트는 sim 도우미(이름으로 액추에이터·센서·바디 접근)를 씁니다.

const M = {
  // ---------- 기초 도형 (액추에이터 없음: 스크립트가 직접 속도를 줘서 던진다) ----------
  toss: `// 4초마다 모든 물체를 위로 던져 올립니다 (free joint 의 속도 qvel 을 직접 설정).
// 액추에이터가 없는 장면에서도 스크립트로 상태를 바꿔 실험할 수 있습니다.
let next = 1;
function control(model, data, t) {
  if (t < next) return;
  next = t + 4;
  for (let j = 0; j < model.njnt; j++) {
    if (model.jnt_type[j] !== 0) continue;          // free joint 만
    const v = model.jnt_dofadr[j];
    data.qvel[v + 0] = (Math.random() - 0.5) * 1.0; // x
    data.qvel[v + 1] = (Math.random() - 0.5) * 1.0; // y
    data.qvel[v + 2] = 4 + Math.random() * 1.5;     // 위로
    data.qvel[v + 3] = (Math.random() - 0.5) * 8;   // 회전
    data.qvel[v + 4] = (Math.random() - 0.5) * 8;
  }
  sim.log('던지기!');
}`,
  redrop: `// 5초마다 모든 공을 처음 높이(1.5 m)로 되돌려 다시 떨어뜨립니다. 반발 계수(solref)에 따라 튀는 높이가 다릅니다.
let next = 5, peak = [];
function control(model, data, t) {
  // 튀어 오른 최고 높이 기록
  for (let j = 0, k = 0; j < model.njnt; j++) {
    if (model.jnt_type[j] !== 0) continue;
    const z = data.qpos[model.jnt_qposadr[j] + 2];
    if (t > next - 4.5) peak[k] = Math.max(peak[k] ?? 0, z);
    k++;
  }
  if (t < next) return;
  next = t + 5;
  sim.log('튄 최고 높이(m): ' + peak.map((z) => z.toFixed(2)).join(', '));
  peak = [];
  for (let j = 0; j < model.njnt; j++) {
    if (model.jnt_type[j] !== 0) continue;
    const q = model.jnt_qposadr[j], v = model.jnt_dofadr[j];
    data.qpos[q + 2] = 1.5;
    for (let k = 0; k < 6; k++) data.qvel[v + k] = 0;
  }
}`,

  // ---------- 마찰 경사로 ----------
  rampSlow: `// 경사를 천천히(약 2°/s) 올리면서 각 상자가 미끄러지기 시작하는 각도를 기록합니다.
// 미끄러지기 시작하는 각도 θ 에서 정지 마찰 계수 μ ≈ tan θ 입니다.
// (경사판이 돌면 상자도 함께 움직이므로, 위치를 경사판 좌표계로 바꿔서 판 위에서 움직였는지 봅니다)
const BOXES = ['ice', 'steel', 'wood', 'rubber'];
let start = null, done = {};
function control(model, data, t) {
  sim.set('ramp_angle', Math.min(0.8, Math.max(0, (t - 1) * 0.035)));
  if (t < 1) return;
  const onRamp = (b) => sim.local('ramp', sim.pos('box_' + b));
  if (!start) start = Object.fromEntries(BOXES.map((b) => [b, onRamp(b)]));
  for (const b of BOXES) {
    if (done[b]) continue;
    const p = onRamp(b), s = start[b];
    if (Math.abs(p[0] - s[0]) > 0.01) {
      done[b] = true;
      const th = sim.qpos('tilt');
      sim.log(b + ' 미끄러짐: ' + (th * 180 / Math.PI).toFixed(1) + '° → μ ≈ tan θ = ' + Math.tan(th).toFixed(2));
    }
  }
}`,
  rampSwing: `// 경사를 0 ~ 35° 사이에서 천천히 올렸다 내렸다 반복합니다 (주기 8초).
function control(model, data, t) {
  sim.set('ramp_angle', 0.3 - 0.3 * Math.cos(2 * Math.PI * t / 8));
}`,
  rampStep: `// 1초 뒤 경사를 단번에 30°로 올립니다. 마찰이 작은 상자부터 미끄러져 내려갑니다.
function control(model, data, t) {
  sim.set('ramp_angle', t > 1 ? 0.52 : 0);
}`,

  // ---------- 재질과 색상 (턴테이블) ----------
  turnSlow: `// 턴테이블을 천천히 일정 속도로 돌립니다 (0.6 rad/s).
function control(model, data, t) { sim.set('turntable_speed', 0.6); }`,
  turnSwing: `// 턴테이블을 좌우로 왕복 회전시킵니다.
function control(model, data, t) { sim.set('turntable_speed', 1.5 * Math.sin(2 * Math.PI * t / 6)); }`,
  turnRamp: `// 0에서 시작해 점점 빠르게(최대 3 rad/s) 돌리다가 멈춥니다 (20초 주기).
function control(model, data, t) {
  const k = (t % 20) / 20;
  sim.set('turntable_speed', k < 0.75 ? 3 * k / 0.75 : 0);
}`,

  // ---------- 단진자 ----------
  pendBig: `// 에너지를 조절해 진폭 120°로 크게 흔듭니다. (꼭대기 바로 위에 가로봉이 있어 한 바퀴는 돌 수 없습니다)
// 역학적 에너지 E = ½Iω² − mgl·cosθ 를 목표 에너지와 비교해, 모자라면 속도 방향으로 밀고 넘치면 붙잡습니다.
const I = 0.3675, MGL = 6.03, A = 120 * Math.PI / 180;     // 관성 모멘트·중력 토크 (모델 값), 목표 진폭
function control(model, data, t) {
  const th = sim.qpos('swing'), w = sim.qvel('swing');
  const E = 0.5 * I * w * w - MGL * Math.cos(th), Et = -MGL * Math.cos(A);
  sim.set('torque', sim.clamp(5 * (Et - E) * w, -3, 3));
}`,
  pendDamp: `// 흔들리는 진자를 속도에 반대되는 토크로 빠르게 멈춥니다 (능동 감쇠 u = -c·ω).
function control(model, data, t) {
  sim.set('torque', t < 1 ? 0 : -1.5 * sim.qvel('swing'));
}`,
  pendKeep: `// 진폭을 30°로 일정하게 유지합니다 (에너지가 모자라면 밀고, 넘치면 붙잡음).
const I = 0.3675, MGL = 6.03, A = 30 * Math.PI / 180;
function control(model, data, t) {
  const th = sim.qpos('swing'), w = sim.qvel('swing');
  const E = 0.5 * I * w * w - MGL * Math.cos(th), Et = -MGL * Math.cos(A);
  sim.set('torque', sim.clamp(4 * (Et - E) * w, -1, 1));
}`,

  // ---------- 이중 진자 ----------
  dpResonance: `// 아래 관절을 고유 진동수 근처의 사인 토크로 흔들어 점점 크게 진동시킵니다 → 혼돈 운동.
function control(model, data, t) {
  const on = t % 30 < 15;   // 15초 흔들고 15초 지켜보기
  sim.set('shoulder_torque', on ? 2.5 * Math.sin(2 * Math.PI * 0.62 * t) : 0);
  sim.set('elbow_torque', 0);
}`,
  dpHold: `// 두 관절을 PD 제어로 아래 정지 자세(0, 0)로 모읍니다.
function control(model, data, t) {
  sim.set('shoulder_torque', -20 * sim.qpos('shoulder') - 4 * sim.qvel('shoulder'));
  sim.set('elbow_torque', -12 * sim.qpos('elbow') - 2.5 * sim.qvel('elbow'));
}`,
  dpWave: `// 두 관절을 PD 로 따라가게 하며 손 흔들기처럼 부드럽게 움직입니다.
function control(model, data, t) {
  const a = 0.7 * Math.sin(2 * Math.PI * t / 4), b = 0.9 * Math.sin(2 * Math.PI * t / 2);
  sim.set('shoulder_torque', 25 * (a - sim.qpos('shoulder')) - 5 * sim.qvel('shoulder'));
  sim.set('elbow_torque', 15 * (b - sim.qpos('elbow')) - 2 * sim.qvel('elbow'));
}`,

  // ---------- 카트폴 ----------
  cpBalance: `// LQR 로 막대를 세워 균형을 잡습니다 (게인은 모델을 선형화해 계산).
// 상태 [카트 위치, 막대 각, 카트 속도, 막대 각속도] → 힘 u = -K·x
const K = [-9.806, -79.639, -12.598, -18.149];
function control(model, data, t) {
  const x = [sim.qpos('slider'), sim.wrap(sim.qpos('hinge')), sim.qvel('slider'), sim.qvel('hinge')];
  sim.set('cart_force', -(K[0] * x[0] + K[1] * x[1] + K[2] * x[2] + K[3] * x[3]));
}`,
  cpMove: `// 균형을 잡은 채 카트를 좌우로 옮깁니다 (목표 위치를 바꿔 가며 LQR).
const K = [-9.806, -79.639, -12.598, -18.149];
const TARGETS = [0, 0.8, -0.8, 0];
let shown = -1;
function control(model, data, t) {
  const i = Math.floor(t / 5) % TARGETS.length, goal = TARGETS[i];
  if (i !== shown) { shown = i; sim.log('목표 위치 ' + goal + ' m'); }
  const x = [sim.qpos('slider') - goal, sim.wrap(sim.qpos('hinge')), sim.qvel('slider'), sim.qvel('hinge')];
  sim.set('cart_force', -(K[0] * x[0] + K[1] * x[1] + K[2] * x[2] + K[3] * x[3]));
}`,
  cpSwingUp: `// 매달린 상태에서 카트를 흔들어 막대를 올린 뒤(에너지 제어) LQR 로 균형을 잡습니다.
// 시작할 때 막대를 아래로 내려 놓고 출발합니다.
const K = [-9.806, -79.639, -12.598, -18.149];
const MGL = 0.25 * 9.81 * 0.62, I = 0.2 * 0.7 * 0.7 / 3 + 0.05 * 0.49;   // 막대 근사값
let started = false, mode = '';
function control(model, data, t) {
  if (!started) { started = true; data.qpos[1] = Math.PI - 0.05; data.qvel[1] = 0; }
  const x = sim.qpos('slider'), v = sim.qvel('slider');
  const th = sim.wrap(sim.qpos('hinge')), w = sim.qvel('hinge');
  let u, m;
  if (Math.abs(th) < 0.35) {
    u = -(K[0] * x + K[1] * th + K[2] * v + K[3] * w); m = '균형';
  } else {
    const E = 0.5 * I * w * w + MGL * (Math.cos(th) - 1);       // 0 = 꼭대기 에너지
    u = sim.clamp(20 * E * Math.sign(w * Math.cos(th)), -5, 5) - 8 * x - 4 * v;   // 에너지 부족분만큼 흔들기 + 레일 가운데 유지
    m = '흔들어 올리기';
  }
  sim.set('cart_force', u);
  if (m !== mode) { mode = m; sim.log(m); }
}`,

  // ---------- 속도 구동 기구 (4절 링크·슬라이더-크랭크·기어) ----------
  velConst: (act: string, v: number) => `// 일정한 속도(${v} rad/s)로 돌립니다.
function control(model, data, t) { sim.set('${act}', ${v}); }`,
  velRamp: (act: string, vmax: number) => `// 정지 → 점점 빠르게(최대 ${vmax} rad/s) → 점점 느리게 → 정지 를 반복합니다 (12초 주기).
function control(model, data, t) {
  const k = (t % 12) / 12;
  sim.set('${act}', ${vmax} * Math.sin(Math.PI * k) ** 2);
}`,
  velReverse: (act: string, v: number) => `// 3초마다 회전 방향을 바꿉니다 (정방향 ↔ 역방향).
function control(model, data, t) { sim.set('${act}', Math.floor(t / 3) % 2 ? -${v} : ${v}); }`,

  // ---------- 뉴턴의 요람 ----------
  ncLift: (n: number) => `// 8초마다 왼쪽 공 ${n}개를 30° 들어 올렸다가 놓습니다 (관절 각도 qpos 를 직접 설정).
// 들어 올린 공 수만큼 반대쪽에서 공이 튀어 나갑니다 — 운동량과 에너지 보존.
let next = 0;
function control(model, data, t) {
  if (t < next) return;
  next = t + 8;
  for (let i = 1; i <= 5; i++) { data.qpos[sim.joint('swing_' + i)] = i <= ${n} ? 0.52 : 0; data.qvel[i - 1] = 0; }
  sim.log('공 ${n}개 들어 놓기');
}`,
  ncKeep: `// 첫 공이 바깥쪽으로 갔다가 돌아올 때마다 토크로 살짝 밀어 진동을 계속 유지합니다.
let peak = 0, lastW = 0;
function control(model, data, t) {
  const q = sim.qpos('swing_1'), w = sim.qvel('swing_1');
  if (Math.sign(w) !== Math.sign(lastW)) peak = Math.max(0, q);   // 바깥으로 간 최대 각도
  lastW = w;
  sim.set('kick_first', q > 0.05 && w < 0 && peak < 0.45 ? -3 : 0);
}`,

  // ---------- 스프링-댐퍼 ----------
  sdImpulse: `// 6초마다 세 상자를 같은 힘(40 N, 0.1초)으로 동시에 칩니다.
// 감쇠가 작은 쪽(under)은 출렁이고, 임계(critical)는 가장 빨리 멈추고, 과감쇠(over)는 천천히 돌아옵니다.
function control(model, data, t) {
  const f = (t % 6) > 1 && (t % 6) < 1.1 ? 40 : 0;
  for (const a of ['push_under', 'push_critical', 'push_over']) sim.set(a, f);
}`,
  sdStep: `// 계단 힘: 4초 동안 20 N 으로 누르고 있다가 놓습니다 (계단 응답 비교).
function control(model, data, t) {
  const f = (t % 8) < 4 ? 20 : 0;
  for (const a of ['push_under', 'push_critical', 'push_over']) sim.set(a, f);
}`,
  sdSweep: `// 주파수를 0.2 → 2 Hz 로 천천히 올리며 흔듭니다 (주파수 응답, 공진 관찰).
let phase = 0, last = 0;
function control(model, data, t) {
  const f = 0.2 + 1.8 * ((t % 40) / 40);
  phase += 2 * Math.PI * f * (t - last); last = t;
  const u = 10 * Math.sin(phase);
  for (const a of ['push_under', 'push_critical', 'push_over']) sim.set(a, u);
  if (Math.floor(t) % 5 === 0 && Math.floor(t) !== Math.floor(t - sim.dt)) sim.log('주파수 ' + f.toFixed(2) + ' Hz');
}`,

  // ---------- 도르래 ----------
  plLift: `// 가벼운 쪽을 힘으로 끌어올렸다가 놓기를 반복합니다 (6초 주기). 놓으면 무거운 쪽이 다시 내려갑니다.
function control(model, data, t) { sim.set('lift_light_mass', (t % 6) < 3 ? 6 : 0); }`,
  plHold: `// PD 제어로 가벼운 추를 높이 1.2 m 에 멈춰 세웁니다 (무거운 쪽과 힘의 균형).
function control(model, data, t) {
  const z = sim.sensor('light_height'), v = sim.sensor('light_velocity');
  const goal = 1.2 + 0.2 * Math.sin(2 * Math.PI * t / 8);
  sim.set('lift_light_mass', 1.96 + 60 * (goal - z) - 15 * v);   // 1.96 N = 무게 차이 보상
}`,

  // ---------- 2링크 팔 ----------
  armCircle: `// 역기구학(IK)으로 손끝이 원을 그리게 합니다. 빨간 목표 공(mocap)도 함께 움직입니다.
const L1 = 0.4, L2 = 0.33;                  // 위팔·아래팔 길이 (어깨 높이 0.6 m)
function ik(x, z) {                          // 어깨 기준 (x, z) → [어깨, 팔꿈치]
  const c = sim.clamp((x * x + z * z - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1);
  const e = -Math.acos(c);                   // 팔꿈치를 위로
  const s = Math.atan2(z, x) - Math.atan2(L2 * Math.sin(e), L1 + L2 * Math.cos(e));
  return [s, e];
}
function control(model, data, t) {
  const a = 2 * Math.PI * t / 5;
  const x = 0.45 + 0.15 * Math.cos(a), z = 0.25 + 0.15 * Math.sin(a);
  const [s, e] = ik(x, z);
  sim.set('shoulder_pos', -s); sim.set('elbow_pos', -e);
  if (model.nmocap) { data.mocap_pos[0] = x; data.mocap_pos[2] = 0.6 + z; }
}`,
  armEight: `// 손끝으로 8자(리사주 곡선)를 그립니다.
const L1 = 0.4, L2 = 0.33;
function ik(x, z) {
  const c = sim.clamp((x * x + z * z - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1);
  const e = -Math.acos(c);
  const s = Math.atan2(z, x) - Math.atan2(L2 * Math.sin(e), L1 + L2 * Math.cos(e));
  return [s, e];
}
function control(model, data, t) {
  const a = 2 * Math.PI * t / 6;
  const x = 0.45 + 0.18 * Math.sin(a), z = 0.2 + 0.1 * Math.sin(2 * a);
  const [s, e] = ik(x, z);
  sim.set('shoulder_pos', -s); sim.set('elbow_pos', -e);
  if (model.nmocap) { data.mocap_pos[0] = x; data.mocap_pos[2] = 0.6 + z; }
}`,
  armReach: `// 목표점 네 곳을 차례로 가리킵니다 (빨간 공이 순간 이동하고 팔이 따라감).
const L1 = 0.4, L2 = 0.33;
const PTS = [[0.55, 0.3], [0.3, 0.55], [0.6, -0.1], [-0.3, 0.45]];
function ik(x, z) {
  const c = sim.clamp((x * x + z * z - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1);
  const e = -Math.acos(c);
  const s = Math.atan2(z, x) - Math.atan2(L2 * Math.sin(e), L1 + L2 * Math.cos(e));
  return [s, e];
}
function control(model, data, t) {
  const [x, z] = PTS[Math.floor(t / 3) % PTS.length];
  const [s, e] = ik(x, z);
  sim.set('shoulder_pos', -s); sim.set('elbow_pos', -e);
  if (model.nmocap) { data.mocap_pos[0] = x; data.mocap_pos[2] = 0.6 + z; }
}`,

  // ---------- 차동 구동 로봇 ----------
  ddSquare: `// 한 변 1 m 정사각형을 그리며 주행합니다 (직진 → 제자리 90° 회전 반복). 위치·방향 피드백 사용.
const R = 0.08, W = 0.34;                       // 바퀴 반지름, 바퀴 간격
function drive(v, w) {                          // 전진 속도 v (m/s), 회전 속도 w (rad/s, + 왼쪽)
  sim.set('left_speed', (v - w * W / 2) / R);
  sim.set('right_speed', (v + w * W / 2) / R);
}
let leg = 0, mode = 'go', start = null, head = 0;
function control(model, data, t) {
  const p = sim.pos('chassis'), yaw = sim.yaw('chassis');
  if (!start) { start = p; head = yaw; }
  if (mode === 'go') {
    const d = Math.hypot(p[0] - start[0], p[1] - start[1]);
    drive(d < 0.85 ? 0.35 : 0.15, 3 * sim.wrap(head - yaw));
    if (d >= 1) { mode = 'turn'; head = sim.wrap(head + Math.PI / 2); sim.log('모서리 ' + (++leg)); }
  } else {
    const e = sim.wrap(head - yaw);
    drive(0, sim.clamp(4 * e, -2, 2) + 0.4 * Math.sign(e));   // 끝에서 느려지지 않게 최소 회전 속도
    if (Math.abs(e) < 0.03) { mode = 'go'; start = p; }
  }
}`,
  ddEight: `// 8자를 그리며 달립니다: 왼쪽으로 한 바퀴, 오른쪽으로 한 바퀴.
const R = 0.08, W = 0.34;
function drive(v, w) { sim.set('left_speed', (v - w * W / 2) / R); sim.set('right_speed', (v + w * W / 2) / R); }
let turned = 0, last = null, dir = 1;
function control(model, data, t) {
  const yaw = sim.yaw('chassis');
  if (last !== null) turned += sim.wrap(yaw - last);
  last = yaw;
  if (Math.abs(turned) >= 2 * Math.PI) { turned = 0; dir = -dir; sim.log(dir > 0 ? '왼쪽 원' : '오른쪽 원'); }
  drive(0.4, dir * 0.8);                          // 반지름 0.5 m 원
}`,
  ddKeys: `// 키보드로 운전합니다 (3D 뷰를 한 번 클릭한 뒤): W/S 전진·후진, A/D 회전, Shift 빠르게
const R = 0.08, W = 0.34;
let v = 0, w = 0, last = 0;
function control(model, data, t) {
  const dt = t - last; last = t;
  const fast = sim.key('shift') ? 2 : 1;
  const tv = ((sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0)) * 0.45 * fast;
  const tw = ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0)) * 1.8;
  const k = 1 - Math.exp(-dt / 0.25);              // 부드럽게 가감속
  v += (tv - v) * k; w += (tw - w) * k;
  sim.set('left_speed', (v - w * W / 2) / R);
  sim.set('right_speed', (v + w * W / 2) / R);
}`,
  ddPush: `// 장애물 상자를 차례로 찾아가 밀어 냅니다 (목표 방향으로 회전하며 전진).
const R = 0.08, W = 0.34;
function drive(v, w) { sim.set('left_speed', (v - w * W / 2) / R); sim.set('right_speed', (v + w * W / 2) / R); }
const TARGETS = ['obstacle_1', 'obstacle_2', 'obstacle_4', 'obstacle_3'];
let i = 0, t0 = 0;
function control(model, data, t) {
  const p = sim.pos('chassis'), yaw = sim.yaw('chassis');
  const name = TARGETS[i % TARGETS.length], q = sim.pos(name);
  const e = sim.wrap(Math.atan2(q[1] - p[1], q[0] - p[0]) - yaw);
  drive(Math.abs(e) < 0.6 ? 0.5 : 0, sim.clamp(3 * e, -2.5, 2.5));
  if (t - t0 > 7) { t0 = t; i++; sim.log('다음 목표: ' + TARGETS[i % TARGETS.length]); }
}`,

  // ---------- 4족 보행 로봇 ----------
  quadGait: (fwd: number, turn: number, note: string) => `// ${note}
// 대각선 두 다리(앞왼+뒤오른, 앞오른+뒤왼)를 함께 움직이는 트롯 걸음입니다.
// 고관절(hip, 수직축)로 다리를 앞뒤로 젓고, 무릎(knee)을 굽혀 다리를 듭니다.
const LEGS = [                       // [이름, 위상, 앞뒤 부호, 좌우 부호]
  ['front_left', 0.0, 1, 1], ['back_right', 0.0, -1, -1],
  ['front_right', 0.5, 1, -1], ['back_left', 0.5, -1, 1],
];
const PERIOD = 0.6, SWING = 0.4, STRIDE = 0.35, LIFT = 0.6, FWD = ${fwd}, TURN = ${turn};
function control(model, data, t) {
  const ramp = sim.clamp(t / 1.5, 0, 1);
  for (const [leg, ph, fb, lr] of LEGS) {
    let u = (t / PERIOD + ph) % 1, x, lift;
    if (u < SWING) { const s = u / SWING; x = -Math.cos(Math.PI * s); lift = Math.sin(Math.PI * s); }
    else { x = 1 - 2 * (u - SWING) / (1 - SWING); lift = 0; }
    const stride = (-FWD * lr + TURN) * STRIDE * ramp;       // 고관절이 수직축이라 왼쪽·오른쪽 다리의 앞뒤 방향이 반대
    sim.set(leg + '_hip_pos', stride * x);
    sim.set(leg + '_knee_pos', LIFT * lift * ramp);
  }
}`,
  quadKeys: `// 키보드로 조종합니다 (3D 뷰를 한 번 클릭한 뒤): W/S 전진·후진, A/D 왼쪽·오른쪽 회전
const LEGS = [['front_left', 0.0, 1], ['back_right', 0.0, -1], ['front_right', 0.5, -1], ['back_left', 0.5, 1]];
const PERIOD = 0.6, SWING = 0.4, STRIDE = 0.35, LIFT = 0.6;
let fwd = 0, turn = 0, amp = 0, last = 0;
function control(model, data, t) {
  const dt = t - last; last = t;
  const tf = (sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0), tt = ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0)) * 0.4;
  const k = 1 - Math.exp(-dt / 0.3);
  fwd += (tf - fwd) * k; turn += (tt - turn) * k;
  amp += ((tf || tt ? 1 : 0) - amp) * k;               // 키를 놓으면 다리를 내리고 섬
  for (const [leg, ph, lr] of LEGS) {
    let u = (t / PERIOD + ph) % 1, x, lift;
    if (u < SWING) { const s = u / SWING; x = -Math.cos(Math.PI * s); lift = Math.sin(Math.PI * s); }
    else { x = 1 - 2 * (u - SWING) / (1 - SWING); lift = 0; }
    sim.set(leg + '_hip_pos', (-fwd * lr + turn) * STRIDE * x);
    sim.set(leg + '_knee_pos', LIFT * lift * amp);
  }
}`,
  quadSit: `// 앉았다 일어서기를 반복합니다 (무릎을 굽혀 몸을 낮춤).
function control(model, data, t) {
  const k = 0.5 - 0.5 * Math.cos(2 * Math.PI * t / 4);
  for (const leg of ['front_left', 'front_right', 'back_left', 'back_right']) {
    sim.set(leg + '_hip_pos', 0);
    sim.set(leg + '_knee_pos', -0.5 + 1.2 * k);
  }
}`,
  quadWave: `// 한 다리씩 차례로 들어 인사합니다.
const LEGS = ['front_left', 'front_right', 'back_right', 'back_left'];
function control(model, data, t) {
  const i = Math.floor(t / 2) % 4, k = Math.sin(Math.PI * ((t % 2) / 2));
  LEGS.forEach((leg, j) => {
    sim.set(leg + '_hip_pos', j === i ? 0.4 * Math.sin(4 * Math.PI * t) * k : 0);
    sim.set(leg + '_knee_pos', j === i ? 0.8 * k : -0.15);
  });
}`,

  // ---------- 2D 이족 보행 ----------
  bipSquat: `// 무릎을 굽혀 앉았다 일어서기 (스쿼트). 이 로봇의 무릎은 새처럼 뒤로 굽습니다.
// 고관절 +k, 무릎 −2k, 발목 +k 로 움직이면 발이 엉덩이 바로 아래에 머물고 발바닥은 평평합니다.
// 발목에 몸통 기울기(root_pitch)를 되먹임해 앞뒤로 넘어지지 않게 합니다.
function control(model, data, t) {
  const k = 0.5 * (0.5 - 0.5 * Math.cos(2 * Math.PI * t / 4));   // 0 = 섬, 0.5 = 가장 낮게
  const p = sim.qpos('root_pitch');
  for (const s of ['left', 'right']) {
    sim.set(s + '_hip_pos', k);
    sim.set(s + '_knee_pos', -2 * k);
    sim.set(s + '_ankle_pos', k + 0.5 * p);
  }
}`,
  bipBow: `// 인사: 무릎을 살짝 굽힌 채 몸통을 앞으로 숙였다 폅니다 (발목으로 무게중심을 발 위에 유지).
function control(model, data, t) {
  const bow = 0.5 * Math.sin(Math.PI * ((t % 4) / 4)) ** 2;     // 숙이는 정도 (rad)
  const k = 0.2, p = sim.qpos('root_pitch');
  for (const s of ['left', 'right']) {
    sim.set(s + '_hip_pos', k - bow);
    sim.set(s + '_knee_pos', -2 * k);
    sim.set(s + '_ankle_pos', k + 0.5 * (p - bow));
  }
}`,

  // ---------- 6축 로봇팔 ----------
  armPick: (jobs: string, note: string) => `// ${note}
// 손끝(grip_site)이 지나갈 웨이포인트를 만들고, 역기구학(IK)으로 관절각을 계산해 부드럽게 따라갑니다.
const SH = 0.22, L1 = 0.3, L2 = 0.25, HAND = 0.19;   // 어깨 높이, 위팔, 아래팔, 손목→손끝 길이 (m)
function ik(x, y, z) {                                // 손끝(grip_site)을 (x,y,z)에, 손은 아래를 향하게
  const yaw = Math.atan2(y, x), r = Math.hypot(x, y);
  const dx = r, dz = z + HAND - SH;
  const D = sim.clamp((dx * dx + dz * dz - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1);
  const g = -Math.acos(D);
  const a1 = Math.atan2(dz, dx) - Math.atan2(L2 * Math.sin(g), L1 + L2 * Math.cos(g));
  const q2 = Math.PI / 2 - a1, b = -(a1 + g);
  return [yaw, q2, b - q2, Math.PI / 2 - b];
}
const OPEN = 0, CLOSE = 0.028, B = 0.025;             // 그리퍼 열기/닫기, 블록 반 크기
// 할 일: [집을 블록, 놓을 곳 기준 블록(그 위에 쌓음)]
const JOBS = ${jobs};
let way = [], from = null, k0 = 0, job = 0;
function plan(t) {                                     // 다음 블록의 웨이포인트 목록 만들기
  if (job >= JOBS.length) return [];
  const [pick, onto] = JOBS[job++];
  const a = sim.pos(pick), b = Array.isArray(onto) ? onto : sim.pos(onto);
  const gz = a[2] - 0.012, pz = (Array.isArray(onto) ? onto[2] : b[2] + 2 * B) - 0.012;
  sim.log(pick + ' → ' + (Array.isArray(onto) ? '(' + onto.map((v) => v.toFixed(2)) + ')' : onto + ' 위'));
  return [
    { p: [a[0], a[1], gz + 0.12], g: OPEN, dur: 1.5 },   // 블록 위로
    { p: [a[0], a[1], gz], g: OPEN, dur: 1.0 },           // 내려가기
    { p: [a[0], a[1], gz], g: CLOSE, dur: 0.8 },          // 잡기
    { p: [a[0], a[1], gz + 0.15], g: CLOSE, dur: 1.0 },   // 들어 올리기
    { p: [b[0], b[1], pz + 0.12], g: CLOSE, dur: 1.5 },   // 옮기기
    { p: [b[0], b[1], pz + 0.005], g: CLOSE, dur: 1.0 },  // 내려놓기
    { p: [b[0], b[1], pz + 0.005], g: OPEN, dur: 0.6 },   // 놓기
    { p: [b[0], b[1], pz + 0.15], g: OPEN, dur: 0.8 },    // 빠지기
  ];
}
let cur = null, seg = 0, segT = 0, home = [0.4, 0, 0.42];
function control(model, data, t) {
  if (!cur) { cur = { p: sim.sensorv('gripper_position'), g: OPEN }; way = [{ p: home, g: OPEN, dur: 1 }]; segT = t; }
  let w = way[0];
  if (!w) { way = plan(t); if (!way.length) way = [{ p: home, g: OPEN, dur: 1e9 }]; w = way[0]; segT = t; }
  const k = sim.smooth((t - segT) / w.dur);
  const p = [0, 1, 2].map((i) => sim.lerp(cur.p[i], w.p[i], k));
  const q = ik(p[0], p[1], p[2]);
  ['base_yaw', 'shoulder', 'elbow', 'wrist_pitch'].forEach((n, i) => sim.set(n, q[i]));
  sim.set('wrist_yaw', 0);
  sim.set('wrist_roll', -q[0]);                  // 손가락이 블록 면과 나란하도록 손목을 돌림
  sim.set('gripper', w.g);
  if (t - segT >= w.dur) { cur = { p: w.p, g: w.g }; way.shift(); segT = t; }
}
`,
  armTour: `// 관절을 하나씩 차례로 움직여 각 관절이 어떤 축으로 도는지 보여 줍니다 (3초씩).
const J = ['base_yaw', 'shoulder', 'elbow', 'wrist_pitch', 'wrist_yaw', 'wrist_roll', 'gripper'];
const HOME = [0, 0.754, -0.961, 1.778, 0, 0, 0];
const AMP = [1.2, 0.4, 0.5, 0.6, 1.0, 1.5, 0.028];
let shown = -1;
function control(model, data, t) {
  const i = Math.floor(t / 3) % J.length, k = Math.sin(2 * Math.PI * (t % 3) / 3);
  J.forEach((n, j) => sim.set(n, HOME[j] + (j === i ? (n === 'gripper' ? AMP[j] * Math.abs(k) : AMP[j] * k) : 0)));
  if (i !== shown) { shown = i; sim.log(J[i] + ' 관절'); }
}`,

  // ---------- 평행 그리퍼 갠트리 ----------
  gripPick: `// 갠트리 그리퍼로 큐브와 캔을 차례로 집어 쟁반에 옮깁니다 (웨이포인트 + 부드러운 보간).
// 캐리지 높이: gantry_z = 0 일 때 캐리지가 z = 0.6, 집게 아래 끝은 캐리지보다 0.11 m 아래
const HOVER = -0.25, GRASP = -0.497, OPEN = 0, CLOSE = 0.09;
const JOBS = [['cube', [0.25, -0.33]], ['can', [0.35, -0.25]]];
let way = [], cur = null, segT = 0, job = 0;
function plan() {
  if (job >= JOBS.length) return [];
  const [name, [tx, ty]] = JOBS[job++], p = sim.pos(name);
  sim.log(name + ' 집어서 쟁반으로');
  return [
    { p: [p[0], p[1], HOVER], g: OPEN, dur: 1.5 },
    { p: [p[0], p[1], GRASP], g: OPEN, dur: 1.2 },
    { p: [p[0], p[1], GRASP], g: CLOSE, dur: 0.8 },
    { p: [p[0], p[1], HOVER], g: CLOSE, dur: 1.2 },
    { p: [tx, ty, HOVER], g: CLOSE, dur: 2.2 },
    { p: [tx, ty, GRASP + 0.03], g: CLOSE, dur: 1.0 },
    { p: [tx, ty, GRASP + 0.03], g: OPEN, dur: 0.6 },
    { p: [tx, ty, HOVER], g: OPEN, dur: 1.0 },
  ];
}
function control(model, data, t) {
  if (!cur) { cur = { p: [sim.qpos('gantry_x'), sim.qpos('gantry_y'), sim.qpos('gantry_z')] }; segT = t; way = [{ p: [0, 0, HOVER], g: OPEN, dur: 1 }]; }
  if (!way.length) { way = plan(); if (!way.length) way = [{ p: [0, 0, 0], g: OPEN, dur: 1e9 }]; segT = t; }
  const w = way[0], k = sim.smooth((t - segT) / w.dur);
  sim.set('move_x', sim.lerp(cur.p[0], w.p[0], k));
  sim.set('move_y', sim.lerp(cur.p[1], w.p[1], k));
  sim.set('move_z', sim.lerp(cur.p[2], w.p[2], k));
  sim.set('grip', w.g);
  if (t - segT >= w.dur) { cur = w; way.shift(); segT = t; }
}
`,
  gripScan: `// 작업 영역을 지그재그로 훑어봅니다 (x 왕복, y 한 칸씩 이동).
function control(model, data, t) {
  const row = Math.floor(t / 3) % 6, k = (t % 3) / 3;
  const x = (row % 2 ? 1 : -1) * (0.4 * Math.cos(Math.PI * k));
  sim.set('move_x', x);
  sim.set('move_y', -0.4 + 0.16 * row);
  sim.set('move_z', -0.2);
  sim.set('grip', 0);
}`,
  gripClap: `// 그리퍼를 제자리에서 열고 닫기를 반복합니다 (집게 동작 확인).
function control(model, data, t) {
  sim.set('move_z', -0.2);
  sim.set('grip', (t % 2) < 1 ? 0.09 : 0);
}`,

  // ---------- 상자 피라미드와 철거 공 ----------
  wbPump: `// 철거 공을 공진으로 흔들어 점점 크게 휘두릅니다 (속도 방향으로 토크).
let peak = 0, lastW = 0;
function control(model, data, t) {
  const w = sim.qvel('swing'), q = sim.qpos('swing');
  if (Math.sign(w) !== Math.sign(lastW)) peak = Math.abs(q);   // 방향이 바뀌는 순간 = 진폭
  lastW = w;
  const u = Math.abs(q) > 1.3 ? -80 * Math.sign(w) : peak < 1.2 ? 60 * Math.sign(w || 1) : 0;   // 진폭 약 70°까지 키우고, 넘치면 제동
  sim.set('swing_torque', u);
}`,
  wbRebuild: `// 10초마다 피라미드를 다시 쌓고(키프레임 상태로 되돌림) 철거 공을 다시 놓습니다.
let next = 0;
function control(model, data, t) {
  if (t >= next) {
    next = t + 10;
    if (model.nkey) { for (let i = 0; i < model.nq; i++) data.qpos[i] = model.key_qpos[i]; }
    data.qvel.fill(0);
    sim.log('다시 쌓기');
  }
  sim.set('swing_torque', 0);
}`,
  wbHold: `// 공을 들어 올려 3초 붙잡았다가 놓기를 반복합니다 (PD 제어, 8초 주기).
function control(model, data, t) {
  const u = t % 8;
  sim.set('swing_torque', u < 3 ? 120 * (1.1 - sim.qpos('swing')) - 20 * sim.qvel('swing') : 0);
}`,

  // ---------- 볼풀 ----------
  bpStir: `// 막대를 일정한 속도로 돌려 공을 젓습니다.
function control(model, data, t) { sim.set('stir_speed', 3); }`,
  bpAlt: `// 3초마다 젓는 방향을 바꿉니다.
function control(model, data, t) { sim.set('stir_speed', Math.floor(t / 3) % 2 ? -5 : 5); }`,
  bpRamp: `// 천천히 시작해 최대 속도까지 올렸다가 멈춥니다 (16초 주기).
function control(model, data, t) { const k = (t % 16) / 16; sim.set('stir_speed', k < 0.75 ? 6 * k / 0.75 : 0); }`,

  // ---------- 도미노 ----------
  domPush: `// 1초 뒤 첫 도미노를 밀고, 마지막 도미노가 쓰러지는 시간을 잽니다.
let z0 = null, done = false;
function control(model, data, t) {
  sim.set('push', t > 1 ? 0.2 : 0);
  const last = sim.sensorv('last_domino');       // 마지막 도미노 중심 위치
  if (z0 === null) z0 = last[2];
  if (!done && last[2] < z0 - 0.02) {            // 중심이 2 cm 내려가면 쓰러진 것
    done = true;
    sim.log('마지막 도미노까지 ' + (t - 1).toFixed(2) + ' s 걸림');
  }
}`,
  domSlow: `// 첫 도미노를 아주 천천히 밀어 넘깁니다 (2초 동안 서서히).
function control(model, data, t) { sim.set('push', sim.clamp((t - 1) * 0.06, 0, 0.2)); }`,

  // ---------- 로프 ----------
  ropeSlow: `// 로프 위쪽 끝을 천천히 좌우로 흔듭니다 (0.4 Hz).
function control(model, data, t) { sim.set('shake_position', 0.4 * Math.sin(2 * Math.PI * 0.4 * t)); }`,
  ropeWave: `// 빠르게 작게 흔들어 로프를 따라 내려가는 파동을 만듭니다 (2 Hz).
function control(model, data, t) { sim.set('shake_position', 0.12 * Math.sin(2 * Math.PI * 2 * t)); }`,
  ropeSnap: `// 4초마다 한쪽으로 휙 옮겼다가 되돌아옵니다 (채찍질).
function control(model, data, t) { const u = t % 4; sim.set('shake_position', u < 0.25 ? 0.5 : u < 0.5 ? -0.5 : 0); }`,

  // ---------- 천 ----------
  clothLift: `// 천 아래의 공을 천천히 올렸다 내립니다 (8초 주기). 천이 공을 따라 덮였다가 펼쳐집니다.
function control(model, data, t) { sim.set('lift_ball', 0.3 - 0.3 * Math.cos(2 * Math.PI * t / 8)); }`,
  clothPoke: `// 공을 빠르게 밀어 올렸다가 내려 천을 튕깁니다 (3초 주기).
function control(model, data, t) { sim.set('lift_ball', (t % 3) < 0.4 ? 0.6 : 0); }`,

  // ---------- 바람과 공기 저항 ----------
  windWinch: `// 윈치로 매달린 물체를 천천히 올렸다 내립니다.
function control(model, data, t) { sim.set('winch_lift', 0.4 - 0.4 * Math.cos(2 * Math.PI * t / 10)); }`,
  windGust: `// 바람(model.opt.wind)을 스크립트로 바꿔 돌풍을 만듭니다: 잔잔 → 강한 돌풍 → 반대 방향.
// 물리 옵션도 스크립트에서 실시간으로 바꿀 수 있습니다 (물리 옵션 탭에서도 확인).
let shown = '';
function control(model, data, t) {
  const u = t % 15;
  const wx = u < 5 ? 1 : u < 10 ? 6 + 2 * Math.sin(6 * t) : -4;
  model.opt.wind[0] = wx;
  const name = u < 5 ? '잔잔한 바람' : u < 10 ? '돌풍' : '반대 방향 바람';
  if (name !== shown) { shown = name; sim.log(name + ' (' + wx.toFixed(1) + ' m/s)'); }
}`,

  // ---------- 팽이와 자이로스코프 ----------
  topSpin: `// 짐벌 안의 로터를 최대 토크로 600 rad/s 까지 가속합니다. 빨리 돌수록 짐벌이 기울어도 축 방향을 유지하려 합니다.
function control(model, data, t) { sim.set('rotor_motor', sim.qvel('rotor_spin') < 600 ? 0.5 : 0); if (Math.floor(t) % 3 === 0 && Math.floor(t) !== Math.floor(t - sim.dt)) sim.log('로터 ' + sim.qvel('rotor_spin').toFixed(0) + ' rad/s'); }`,
  topBrake: `// 5초 가속 → 5초 브레이크(역토크)를 반복합니다. 로터 속도에 따라 짐벌의 반응이 달라집니다.
function control(model, data, t) { const w = sim.qvel('rotor_spin'); sim.set('rotor_motor', (t % 10) < 5 ? 0.5 : -0.5 * Math.sign(w) * Math.min(1, Math.abs(w) / 5)); }`,

  // ---------- 탐사 로버 (높이맵 지형·장애물 코스) ----------
  roverGo: `// 앞으로 계속 달립니다 (좌우 바퀴 같은 속도).
function control(model, data, t) { const v = t < 1 ? 0 : 14; sim.set('rover_left_speed', v); sim.set('rover_right_speed', v); }`,
  roverZig: `// 좌우로 지그재그 주행합니다 (3초마다 방향 바꿈).
function control(model, data, t) {
  const s = Math.floor(t / 3) % 2 ? 1 : -1;
  sim.set('rover_left_speed', 14 - 6 * s); sim.set('rover_right_speed', 14 + 6 * s);
}`,
  roverKeys: `// 키보드로 운전합니다 (3D 뷰를 한 번 클릭한 뒤): W/S 전진·후진, A/D 회전, Shift 빠르게
let l = 0, r = 0, last = 0;
function control(model, data, t) {
  const dt = t - last; last = t;
  const f = sim.key('shift') ? 1 : 0.6;
  const v = ((sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0)) * 25 * f;
  const w = ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0)) * 12;
  const k = 1 - Math.exp(-dt / 0.2);
  l += (v - w - l) * k; r += (v + w - r) * k;
  sim.set('rover_left_speed', l); sim.set('rover_right_speed', r);
}`,

  // ---------- 방과 테이블 ----------
  roomDrawer: `// 서랍을 천천히 열었다 닫습니다 (6초 주기).
function control(model, data, t) { sim.set('open_drawer', 0.35 * Math.sin(Math.PI * (t % 6) / 6) ** 2); sim.set('open_door', 0); }`,
  roomDoor: `// 문을 열었다 닫습니다 (8초 주기).
function control(model, data, t) { sim.set('open_door', -1.6 * Math.sin(Math.PI * (t % 8) / 8) ** 2); sim.set('open_drawer', 0); }`,
  roomBoth: `// 문을 열고, 서랍을 열고, 서랍을 닫고, 문을 닫는 순서를 반복합니다.
const STEPS = [{ dur: 2, door: -1.6, drawer: 0 }, { dur: 2, door: -1.6, drawer: 0.35 }, { dur: 2, door: -1.6, drawer: 0 }, { dur: 2, door: 0, drawer: 0 }];
let prev = { door: 0, drawer: 0 }, idx = -1;
function control(model, data, t) {
  const s = sim.plan(t, STEPS);
  if (s.index !== idx) { prev = { door: sim.get('open_door'), drawer: sim.get('open_drawer') }; idx = s.index; }
  const k = sim.smooth(s.k * 1.5);
  sim.set('open_door', sim.lerp(prev.door, s.door, k));
  sim.set('open_drawer', sim.lerp(prev.drawer, s.drawer, k));
}`,
};

// <<robot-library-scripts — 아래는 scratchpad 생성기로 만든 로봇 라이브러리 동작 (microDuck … TIKI-mini)
const RB: Record<string, string> = {
  'microduck': `// microDuck 동작 엔진: 순서표(PLAN)의 동작을 차례로 합니다.
// 다리는 "발 위치 → 관절 각" 표(오프라인 IK, 발바닥 수평 유지)로 움직입니다. 걸을 때는 몸통 방향(yaw)을 재서 엉덩이 yaw 로 방향을 붙잡습니다.
// 동작 종류: stand 서기, look 둘러보기, nod 끄덕이기, squat 앉았다 일어서기, sway 좌우 체중 이동, step 제자리 걸음, walk 걷기(v 보폭 배율, turn 회전)
const PLAN = [
  { dur: 2, act: 'stand', label: '서기' },
  { dur: 6, act: 'look', label: '둘러보기' },
  { dur: 4, act: 'nod', label: '끄덕이기·갸웃' },
  { dur: 6, act: 'squat', label: '앉았다 일어서기' },
  { dur: 5, act: 'sway', label: '좌우 체중 이동' },
  { dur: 6, act: 'step', label: '제자리 걸음' },
  { dur: 12, act: 'walk', v: 1, label: '앞으로 걷기' },
  { dur: 8, act: 'walk', v: 0.3, turn: 1, label: '왼쪽으로 돌며 걷기' },
  { dur: 8, act: 'walk', v: 0.3, turn: -1, label: '오른쪽으로 돌며 걷기' },
  { dur: 3, act: 'stand', label: '서기' },
];
const LOOP = true;
const KEYBOARD = false;      // true: W/S 앞·뒤 걷기, A/D 회전, 방향키 대신 I/K/J/L 고개, Space 앉기
const G = { T: 0.3, S: 0.01, H: 0.006, A: 0.08, Y: 0.25, W: 0.4, kh: -3, SQ: 0.025, sv: -0.2, LK: 1 };                 // 걸음 설정: T 주기(s), S 보폭(m), H 발 들기(m), A 좌우 흔들기(rad), Y 엉덩이 yaw 폭(rad), W 회전 속도(rad/s), kh 방향 유지 게인, SQ 앉기 깊이(m), sv 제자리 걸음 보폭 보정
const IK = {'dx':[-0.03,-0.02,-0.01,0,0.01,0.02,0.03],'dz':[0,0.005,0.01,0.015,0.02,0.025,0.03,0.035,0.04],'tab':[[[0.1491,-0.4614,-0.6105],[0.1616,-0.2005,-0.3621],[0.1036,-0.0612,-0.1648],[-0.0,-0.0,0.0],[-0.1396,-0.0068,0.1328],[-0.3106,-0.0825,0.2281],[-0.5157,-0.2409,0.2749]],[[0.3322,-0.1505,-0.4827],[0.3083,0.0498,-0.2586],[0.2323,0.1692,-0.0631],[0.1158,0.2236,0.1078],[-0.0334,0.2175,0.2509],[-0.2094,0.1504,0.3599],[-0.41,0.0165,0.4265]],[[0.4765,0.0757,-0.4007],[0.4349,0.2537,-0.1812],[0.3456,0.3648,0.0192],[0.2168,0.4164,0.1996],[0.0562,0.4106,0.3544],[-0.1286,0.3471,0.4758],[-0.3327,0.2234,0.5561]],[[0.6052,0.2627,-0.3424],[0.5517,0.4309,-0.1208],[0.4507,0.5388,0.0881],[0.3089,0.5898,0.2809],[0.1348,0.584,0.4492],[-0.0618,0.5216,0.5834],[-0.2734,0.4018,0.6752]],[[0.7264,0.4252,-0.3013],[0.6639,0.5898,-0.0741],[0.5515,0.6979,0.1464],[0.3952,0.7496,0.3544],[0.205,0.7437,0.5387],[-0.0063,0.6805,0.6868],[-0.2283,0.561,0.7894]],[[0.8446,0.5699,-0.2747],[0.7748,0.7351,-0.0397],[0.6509,0.8458,0.1949],[0.4779,0.8994,0.4216],[0.2682,0.8933,0.6251],[0.0389,0.8278,0.7889],[-0.1961,0.7059,0.902]],[[0.9625,0.7004,-0.2621],[0.8872,0.8693,-0.0179],[0.7512,0.9848,0.2336],[0.5585,1.0416,0.4831],[0.3249,1.0351,0.7102],[0.0736,0.9659,0.8923],[-0.1768,0.8392,1.0159]],[[1.0824,0.8187,-0.2637],[1.0035,0.9938,-0.0097],[0.855,1.1165,0.2614],[0.6386,1.1778,0.5392],[0.3748,1.1707,0.7959],[0.0966,1.0962,0.9996],[-0.1713,0.9623,1.1336]],[[1.2061,0.9255,-0.2806],[1.1265,1.1093,-0.0173],[0.9655,1.2415,0.276],[0.7199,1.3092,0.5893],[0.4169,1.3013,0.8844],[0.1055,1.2194,1.1139],[-0.1817,1.0758,1.2574]]]};                  // 왼발 목표 (앞 dx, 위 dz) → (hip_pitch, knee, ankle) 변화량 표

const J = ['left_hip_yaw', 'left_hip_roll', 'left_hip_pitch', 'left_knee', 'left_ankle', 'neck_pitch', 'head_pitch', 'head_yaw', 'head_roll',
  'right_hip_yaw', 'right_hip_roll', 'right_hip_pitch', 'right_knee', 'right_ankle'];
let home = null, idx = {}, shown = -1, phase = 0, lastT = 0, fwd = 0, turn = 0, sit = 0, yref = null;
let amp = 0, strideF = 0, turnF = 0;   // 걸음 크기·보폭·회전은 구간이 바뀌어도 끊기지 않게 천천히 따라감

function legIK(dx, dz) {   // 표를 양선형 보간 (범위 밖은 가장자리 값)
  const fx = Math.max(0, Math.min(IK.dx.length - 1.001, (dx - IK.dx[0]) / (IK.dx[1] - IK.dx[0])));
  const fz = Math.max(0, Math.min(IK.dz.length - 1.001, (dz - IK.dz[0]) / (IK.dz[1] - IK.dz[0])));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, w = fz - j, T = IK.tab;
  return [0, 1, 2].map((k) => (T[j][i][k] * (1 - u) + T[j][i + 1][k] * u) * (1 - w) + (T[j + 1][i][k] * (1 - u) + T[j + 1][i + 1][k] * u) * w);
}

function control(model, data, t) {
  if (!home) {
    for (const n of J) idx[n] = sim.act(n);
    home = J.map((n) => (model.nkey ? model.key_ctrl[idx[n]] : 0));
  }
  const dt = Math.max(0, t - lastT); lastT = t;
  const yaw = sim.yaw('trunk_base');

  // 이번 순간의 목표
  let s, e = 1;
  if (KEYBOARD) {
    const k = 1 - Math.exp(-dt / 0.4);
    const wantF = (sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0), wantT = (sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0);
    fwd += (Math.max(-0.4, wantF) - fwd) * k; turn += (wantT - turn) * k; sit += ((sim.key(' ') ? 1 : 0) - sit) * k;
    const moving = Math.abs(fwd) + Math.abs(turn) > 0.05 || sim.key('w') || sim.key('s') || sim.key('a') || sim.key('d');
    s = { act: moving ? 'walk' : 'stand', v: fwd, turn, tt: 0, dur: 1e9 };
    e = 1;
  } else {
    s = sim.plan(t, PLAN, LOOP);
    e = sim.smooth(Math.min(s.tt, s.dur - s.tt) / 0.6);
    if (s.index !== shown) { shown = s.index; sim.log((s.label || s.act) + ' (t=' + t.toFixed(1) + 's)'); }
  }
  const q = home.slice();
  let lx = 0, lz = 0, rx = 0, rz = 0, roll = 0, yawL = 0, yawR = 0;
  const gaitOn = s.act === 'step' || s.act === 'walk';
  const kA = 1 - Math.exp(-dt / 0.5);
  amp += ((gaitOn ? 1 : 0) - amp) * kA;
  if (gaitOn) strideF += ((s.act === 'walk' ? Math.max(-0.4, Math.min(1, s.v ?? 1)) : G.sv) - strideF) * kA;
  turnF += ((gaitOn ? s.turn ?? 0 : 0) - turnF) * kA;
  if (amp > 0.005) phase += 2 * Math.PI * dt / G.T; else { phase = 0; yref = null; }
  const c = Math.cos(phase), sn = Math.sin(phase);
  if (amp > 0.005) {
    const stride = strideF * G.S;
    roll = -G.A * sn * amp;                               // 디딤발 쪽으로 몸통 이동
    lz = G.H * Math.max(0, -sn) * amp; rz = G.H * Math.max(0, sn) * amp;
    lx = 0.5 * stride * c * amp; rx = -0.5 * stride * c * amp;
    if (yref === null) yref = yaw;
    yref += turnF * G.W * dt;                             // 목표 방향 (turn 만큼 돌림)
    const tc = sim.clamp(G.kh * sim.wrap(yref - yaw), -1, 1);
    const tr = tc * G.Y * amp;
    yawL = tr * c; yawR = -tr * c;
  }
  if (s.act === 'sway') roll = -G.A * 1.2 * Math.sin(2 * Math.PI * s.tt / 2.4) * e;
  if (s.act === 'squat') { const d = 0.5 - 0.5 * Math.cos(2 * Math.PI * s.tt / 3); lz = rz = G.SQ * d * e; }
  if (KEYBOARD && sit > 0.01) { lz = Math.max(lz, 0.03 * sit); rz = Math.max(rz, 0.03 * sit); }
  const L = legIK(lx, lz), R = legIK(rx, rz);
  q[2] += L[0]; q[3] += L[1]; q[4] += L[2];
  q[11] -= R[0]; q[12] -= R[1]; q[13] -= R[2];
  q[1] += roll; q[10] += roll;
  q[0] += yawL; q[9] += yawR;
  // 고개
  if (s.act === 'look') { q[7] += G.LK * 0.6 * Math.sin(2 * Math.PI * s.tt / 5) * e; q[6] += G.LK * 0.15 * Math.sin(2 * Math.PI * s.tt / 3.4) * e; }
  if (s.act === 'nod') { q[6] += G.LK * 0.2 * Math.sin(2 * Math.PI * s.tt / 2) * e; q[8] += G.LK * 0.25 * Math.sin(2 * Math.PI * s.tt / 4) * e; }
  q[7] += 0.15 * Math.sin(phase) * amp;
  if (KEYBOARD) {
    q[7] += 0.8 * ((sim.key('j') ? 1 : 0) - (sim.key('l') ? 1 : 0));
    q[6] += 0.5 * ((sim.key('k') ? 1 : 0) - (sim.key('i') ? 1 : 0));
  }
  for (let i = 0; i < J.length; i++) sim.set(idx[J[i]], q[i]);
}
`,
  'xgoduck': `// XGO-Duck 동작 엔진: 순서표(PLAN)의 동작을 차례로 합니다.
// 다리는 "발 위치 → 관절 각" 표(오프라인 IK, 발바닥 수평 유지)로 움직입니다. 걸을 때는 몸통 방향(yaw)을 재서 엉덩이 yaw 로 방향을 붙잡습니다.
// 동작 종류: stand 서기, look 둘러보기, nod 끄덕이기, squat 앉았다 일어서기, sway 좌우 체중 이동, step 제자리 걸음, walk 걷기(v 보폭 배율, turn 회전)
const PLAN = [
  { dur: 2, act: 'stand', label: '서기' },
  { dur: 6, act: 'look', label: '둘러보기' },
  { dur: 4, act: 'nod', label: '끄덕이기·갸웃' },
  { dur: 6, act: 'squat', label: '앉았다 일어서기' },
  { dur: 5, act: 'sway', label: '좌우 체중 이동' },
  { dur: 6, act: 'step', label: '제자리 걸음' },
  { dur: 12, act: 'walk', v: 1, label: '앞으로 걷기' },
  { dur: 8, act: 'walk', v: 0.3, turn: 1, label: '왼쪽으로 돌며 걷기' },
  { dur: 8, act: 'walk', v: 0.3, turn: -1, label: '오른쪽으로 돌며 걷기' },
  { dur: 3, act: 'stand', label: '서기' },
];
const LOOP = true;
const KEYBOARD = false;      // true: W/S 앞·뒤 걷기, A/D 회전, 방향키 대신 I/K/J/L 고개, Space 앉기
const G = { T: 0.3, S: 0.01, H: 0.006, A: 0.08, Y: 0.25, W: 0.4, kh: -3, SQ: 0.025, sv: 0, LK: 1 };                 // 걸음 설정: T 주기(s), S 보폭(m), H 발 들기(m), A 좌우 흔들기(rad), Y 엉덩이 yaw 폭(rad), W 회전 속도(rad/s), kh 방향 유지 게인, SQ 앉기 깊이(m), sv 제자리 걸음 보폭 보정
const IK = {'dx':[-0.03,-0.02,-0.01,0,0.01,0.02,0.03],'dz':[0,0.005,0.01,0.015,0.02,0.025,0.03,0.035,0.04],'tab':[[[0.0305,-0.6743,-0.7048],[0.1112,-0.2883,-0.3996],[0.0824,-0.0991,-0.1816],[0.0,0.0,0.0],[-0.1222,0.0289,0.1511],[-0.2773,-0.0086,0.2687],[-0.4629,-0.1176,0.3453]],[[0.2579,-0.2804,-0.5384],[0.2693,-0.0231,-0.2924],[0.2176,0.1346,-0.0831],[0.1205,0.2222,0.1017],[-0.0131,0.2483,0.2614],[-0.1762,0.2145,0.3908],[-0.3641,0.1186,0.4827]],[[0.4152,-0.0339,-0.4492],[0.4028,0.1863,-0.2165],[0.3368,0.3309,-0.0059],[0.2271,0.4138,0.1866],[0.0814,0.4387,0.3573],[-0.0925,0.4064,0.4989],[-0.2875,0.316,0.6035]],[[0.551,0.1611,-0.3898],[0.5251,0.3651,-0.16],[0.4479,0.5044,0.0565],[0.3259,0.5858,0.26],[0.1665,0.6106,0.4441],[-0.0206,0.5786,0.5992],[-0.2261,0.4898,0.7159]],[[0.6767,0.3266,-0.3501],[0.642,0.5235,-0.1185],[0.5551,0.6619,0.1068],[0.4201,0.7442,0.3241],[0.2449,0.7694,0.5245],[0.0416,0.7368,0.6952],[-0.1772,0.6472,0.8244]],[[0.7977,0.4715,-0.3262],[0.7573,0.6667,-0.0906],[0.6614,0.8073,0.1458],[0.5123,0.8924,0.3801],[0.3183,0.9187,0.6004],[0.0953,0.8847,0.7894],[-0.1398,0.7923,0.9321]],[[0.9172,0.6003,-0.3169],[0.8735,0.7975,-0.076],[0.7695,0.9429,0.1733],[0.6045,1.0325,0.428],[0.3877,1.0606,0.6728],[0.1404,1.0244,0.884],[-0.1143,0.9272,1.0415]],[[1.0372,0.7154,-0.3219],[0.993,0.9173,-0.0757],[0.8821,1.07,0.1879],[0.6991,1.1662,0.4671],[0.4539,1.1967,0.7428],[0.176,1.1574,0.9814],[-0.102,1.0534,1.1554]],[[1.1594,0.8178,-0.3417],[1.1181,1.0268,-0.0913],[1.0023,1.1892,0.187],[0.799,1.2944,0.4955],[0.5172,1.3284,0.8112],[0.2,1.2847,1.0847],[-0.1055,1.1713,1.2768]]]};                  // 왼발 목표 (앞 dx, 위 dz) → (hip_pitch, knee, ankle) 변화량 표

const J = ['left_hip_yaw', 'left_hip_roll', 'left_hip_pitch', 'left_knee', 'left_ankle', 'neck_pitch', 'head_pitch', 'head_yaw', 'head_roll',
  'right_hip_yaw', 'right_hip_roll', 'right_hip_pitch', 'right_knee', 'right_ankle'];
let home = null, idx = {}, shown = -1, phase = 0, lastT = 0, fwd = 0, turn = 0, sit = 0, yref = null;
let amp = 0, strideF = 0, turnF = 0;   // 걸음 크기·보폭·회전은 구간이 바뀌어도 끊기지 않게 천천히 따라감

function legIK(dx, dz) {   // 표를 양선형 보간 (범위 밖은 가장자리 값)
  const fx = Math.max(0, Math.min(IK.dx.length - 1.001, (dx - IK.dx[0]) / (IK.dx[1] - IK.dx[0])));
  const fz = Math.max(0, Math.min(IK.dz.length - 1.001, (dz - IK.dz[0]) / (IK.dz[1] - IK.dz[0])));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, w = fz - j, T = IK.tab;
  return [0, 1, 2].map((k) => (T[j][i][k] * (1 - u) + T[j][i + 1][k] * u) * (1 - w) + (T[j + 1][i][k] * (1 - u) + T[j + 1][i + 1][k] * u) * w);
}

function control(model, data, t) {
  if (!home) {
    for (const n of J) idx[n] = sim.act(n);
    home = J.map((n) => (model.nkey ? model.key_ctrl[idx[n]] : 0));
  }
  const dt = Math.max(0, t - lastT); lastT = t;
  const yaw = sim.yaw('trunk_base');

  // 이번 순간의 목표
  let s, e = 1;
  if (KEYBOARD) {
    const k = 1 - Math.exp(-dt / 0.4);
    const wantF = (sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0), wantT = (sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0);
    fwd += (Math.max(-0.4, wantF) - fwd) * k; turn += (wantT - turn) * k; sit += ((sim.key(' ') ? 1 : 0) - sit) * k;
    const moving = Math.abs(fwd) + Math.abs(turn) > 0.05 || sim.key('w') || sim.key('s') || sim.key('a') || sim.key('d');
    s = { act: moving ? 'walk' : 'stand', v: fwd, turn, tt: 0, dur: 1e9 };
    e = 1;
  } else {
    s = sim.plan(t, PLAN, LOOP);
    e = sim.smooth(Math.min(s.tt, s.dur - s.tt) / 0.6);
    if (s.index !== shown) { shown = s.index; sim.log((s.label || s.act) + ' (t=' + t.toFixed(1) + 's)'); }
  }
  const q = home.slice();
  let lx = 0, lz = 0, rx = 0, rz = 0, roll = 0, yawL = 0, yawR = 0;
  const gaitOn = s.act === 'step' || s.act === 'walk';
  const kA = 1 - Math.exp(-dt / 0.5);
  amp += ((gaitOn ? 1 : 0) - amp) * kA;
  if (gaitOn) strideF += ((s.act === 'walk' ? Math.max(-0.4, Math.min(1, s.v ?? 1)) : G.sv) - strideF) * kA;
  turnF += ((gaitOn ? s.turn ?? 0 : 0) - turnF) * kA;
  if (amp > 0.005) phase += 2 * Math.PI * dt / G.T; else { phase = 0; yref = null; }
  const c = Math.cos(phase), sn = Math.sin(phase);
  if (amp > 0.005) {
    const stride = strideF * G.S;
    roll = -G.A * sn * amp;                               // 디딤발 쪽으로 몸통 이동
    lz = G.H * Math.max(0, -sn) * amp; rz = G.H * Math.max(0, sn) * amp;
    lx = 0.5 * stride * c * amp; rx = -0.5 * stride * c * amp;
    if (yref === null) yref = yaw;
    yref += turnF * G.W * dt;                             // 목표 방향 (turn 만큼 돌림)
    const tc = sim.clamp(G.kh * sim.wrap(yref - yaw), -1, 1);
    const tr = tc * G.Y * amp;
    yawL = tr * c; yawR = -tr * c;
  }
  if (s.act === 'sway') roll = -G.A * 1.2 * Math.sin(2 * Math.PI * s.tt / 2.4) * e;
  if (s.act === 'squat') { const d = 0.5 - 0.5 * Math.cos(2 * Math.PI * s.tt / 3); lz = rz = G.SQ * d * e; }
  if (KEYBOARD && sit > 0.01) { lz = Math.max(lz, 0.03 * sit); rz = Math.max(rz, 0.03 * sit); }
  const L = legIK(lx, lz), R = legIK(rx, rz);
  q[2] += L[0]; q[3] += L[1]; q[4] += L[2];
  q[11] -= R[0]; q[12] -= R[1]; q[13] -= R[2];
  q[1] += roll; q[10] += roll;
  q[0] += yawL; q[9] += yawR;
  // 고개
  if (s.act === 'look') { q[7] += G.LK * 0.6 * Math.sin(2 * Math.PI * s.tt / 5) * e; q[6] += G.LK * 0.15 * Math.sin(2 * Math.PI * s.tt / 3.4) * e; }
  if (s.act === 'nod') { q[6] += G.LK * 0.2 * Math.sin(2 * Math.PI * s.tt / 2) * e; q[8] += G.LK * 0.25 * Math.sin(2 * Math.PI * s.tt / 4) * e; }
  q[7] += 0.15 * Math.sin(phase) * amp;
  if (KEYBOARD) {
    q[7] += 0.8 * ((sim.key('j') ? 1 : 0) - (sim.key('l') ? 1 : 0));
    q[6] += 0.5 * ((sim.key('k') ? 1 : 0) - (sim.key('i') ? 1 : 0));
  }
  for (let i = 0; i < J.length; i++) sim.set(idx[J[i]], q[i]);
}
`,
  'wonderduck': `// WonderDuck 동작 엔진: 순서표(PLAN)의 동작을 차례로 합니다.
// 다리는 "발 위치 → 관절 각" 표(오프라인 IK, 발바닥 수평 유지)로 움직입니다. 걸을 때는 몸통 방향(yaw)을 재서 엉덩이 yaw 로 방향을 붙잡습니다.
// 동작 종류: stand 서기, look 둘러보기, nod 끄덕이기, squat 앉았다 일어서기, sway 좌우 체중 이동, step 제자리 걸음, walk 걷기(v 보폭 배율, turn 회전)
const PLAN = [
  { dur: 2, act: 'stand', label: '서기' },
  { dur: 6, act: 'look', label: '둘러보기' },
  { dur: 4, act: 'nod', label: '끄덕이기·갸웃' },
  { dur: 6, act: 'squat', label: '앉았다 일어서기' },
  { dur: 5, act: 'sway', label: '좌우 체중 이동' },
  { dur: 6, act: 'step', label: '제자리 걸음' },
  { dur: 12, act: 'walk', v: 1, label: '앞으로 걷기' },
  { dur: 8, act: 'walk', v: 0.3, turn: 1, label: '왼쪽으로 돌며 걷기' },
  { dur: 8, act: 'walk', v: 0.3, turn: -1, label: '오른쪽으로 돌며 걷기' },
  { dur: 3, act: 'stand', label: '서기' },
];
const LOOP = true;
const KEYBOARD = false;      // true: W/S 앞·뒤 걷기, A/D 회전, 방향키 대신 I/K/J/L 고개, Space 앉기
const G = { T: 0.26, S: 0.006, H: 0.005, A: 0.06, Y: 0.25, W: 0.4, kh: -3, SQ: 0.025, sv: -0.35, LK: 1 };                 // 걸음 설정: T 주기(s), S 보폭(m), H 발 들기(m), A 좌우 흔들기(rad), Y 엉덩이 yaw 폭(rad), W 회전 속도(rad/s), kh 방향 유지 게인, SQ 앉기 깊이(m), sv 제자리 걸음 보폭 보정
const IK = {'dx':[-0.03,-0.02,-0.01,0,0.01,0.02,0.03],'dz':[0,0.005,0.01,0.015,0.02,0.025,0.03,0.035,0.04],'tab':[[[0.0444,-0.649,-0.6934],[0.1158,-0.2808,-0.3966],[0.0842,-0.0962,-0.1805],[0.0,0.0,0.0],[-0.1236,0.0265,0.15],[-0.2797,-0.0132,0.2665],[-0.4663,-0.1246,0.3417]],[[0.2639,-0.2705,-0.5344],[0.272,-0.0187,-0.2906],[0.2183,0.136,-0.0823],[0.1196,0.2212,0.1017],[-0.0153,0.2452,0.2605],[-0.1794,0.2093,0.3887],[-0.3681,0.1112,0.4793]],[[0.4193,-0.0273,-0.4466],[0.4045,0.1893,-0.2151],[0.3366,0.3315,-0.0051],[0.2254,0.4122,0.1868],[0.0784,0.4351,0.3567],[-0.0963,0.4008,0.4971],[-0.292,0.3083,0.6003]],[[0.5541,0.1663,-0.3878],[0.526,0.3674,-0.1586],[0.4469,0.5045,0.0575],[0.3233,0.5838,0.2605],[0.1627,0.6065,0.4439],[-0.0253,0.5725,0.5978],[-0.2313,0.4818,0.713]],[[0.6791,0.3309,-0.3482],[0.6423,0.5254,-0.1169],[0.5534,0.6617,0.1082],[0.4167,0.7419,0.3252],[0.2402,0.7651,0.5249],[0.0361,0.7304,0.6942],[-0.183,0.6388,0.8218]],[[0.7997,0.4754,-0.3243],[0.7571,0.6684,-0.0886],[0.6591,0.807,0.1479],[0.508,0.8899,0.3819],[0.3126,0.914,0.6014],[0.0888,0.8778,0.789],[-0.1464,0.7834,0.9298]],[[0.9189,0.604,-0.3149],[0.8729,0.7992,-0.0737],[0.7665,0.9426,0.176],[0.5992,1.03,0.4308],[0.3808,1.0557,0.6748],[0.1328,1.0171,0.8843],[-0.1218,0.9179,1.0396]],[[1.0387,0.7191,-0.3197],[0.992,0.9192,-0.0729],[0.8783,1.0698,0.1915],[0.6926,1.1637,0.4711],[0.4455,1.1916,0.7461],[0.1671,1.1497,0.9827],[-0.1104,1.0435,1.1539]],[[1.1609,0.8216,-0.3393],[1.1169,1.0289,-0.088],[0.9977,1.1893,0.1916],[0.791,1.292,0.5011],[0.5069,1.323,0.8161],[0.1895,1.2765,1.087],[-0.1148,1.1608,1.2756]]]};                  // 왼발 목표 (앞 dx, 위 dz) → (hip_pitch, knee, ankle) 변화량 표

const J = ['left_hip_yaw', 'left_hip_roll', 'left_hip_pitch', 'left_knee', 'left_ankle', 'neck_pitch', 'head_pitch', 'head_yaw', 'head_roll',
  'right_hip_yaw', 'right_hip_roll', 'right_hip_pitch', 'right_knee', 'right_ankle'];
let home = null, idx = {}, shown = -1, phase = 0, lastT = 0, fwd = 0, turn = 0, sit = 0, yref = null;
let amp = 0, strideF = 0, turnF = 0;   // 걸음 크기·보폭·회전은 구간이 바뀌어도 끊기지 않게 천천히 따라감

function legIK(dx, dz) {   // 표를 양선형 보간 (범위 밖은 가장자리 값)
  const fx = Math.max(0, Math.min(IK.dx.length - 1.001, (dx - IK.dx[0]) / (IK.dx[1] - IK.dx[0])));
  const fz = Math.max(0, Math.min(IK.dz.length - 1.001, (dz - IK.dz[0]) / (IK.dz[1] - IK.dz[0])));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, w = fz - j, T = IK.tab;
  return [0, 1, 2].map((k) => (T[j][i][k] * (1 - u) + T[j][i + 1][k] * u) * (1 - w) + (T[j + 1][i][k] * (1 - u) + T[j + 1][i + 1][k] * u) * w);
}

function control(model, data, t) {
  if (!home) {
    for (const n of J) idx[n] = sim.act(n);
    home = J.map((n) => (model.nkey ? model.key_ctrl[idx[n]] : 0));
  }
  const dt = Math.max(0, t - lastT); lastT = t;
  const yaw = sim.yaw('trunk_base');

  // 이번 순간의 목표
  let s, e = 1;
  if (KEYBOARD) {
    const k = 1 - Math.exp(-dt / 0.4);
    const wantF = (sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0), wantT = (sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0);
    fwd += (Math.max(-0.4, wantF) - fwd) * k; turn += (wantT - turn) * k; sit += ((sim.key(' ') ? 1 : 0) - sit) * k;
    const moving = Math.abs(fwd) + Math.abs(turn) > 0.05 || sim.key('w') || sim.key('s') || sim.key('a') || sim.key('d');
    s = { act: moving ? 'walk' : 'stand', v: fwd, turn, tt: 0, dur: 1e9 };
    e = 1;
  } else {
    s = sim.plan(t, PLAN, LOOP);
    e = sim.smooth(Math.min(s.tt, s.dur - s.tt) / 0.6);
    if (s.index !== shown) { shown = s.index; sim.log((s.label || s.act) + ' (t=' + t.toFixed(1) + 's)'); }
  }
  const q = home.slice();
  let lx = 0, lz = 0, rx = 0, rz = 0, roll = 0, yawL = 0, yawR = 0;
  const gaitOn = s.act === 'step' || s.act === 'walk';
  const kA = 1 - Math.exp(-dt / 0.5);
  amp += ((gaitOn ? 1 : 0) - amp) * kA;
  if (gaitOn) strideF += ((s.act === 'walk' ? Math.max(-0.4, Math.min(1, s.v ?? 1)) : G.sv) - strideF) * kA;
  turnF += ((gaitOn ? s.turn ?? 0 : 0) - turnF) * kA;
  if (amp > 0.005) phase += 2 * Math.PI * dt / G.T; else { phase = 0; yref = null; }
  const c = Math.cos(phase), sn = Math.sin(phase);
  if (amp > 0.005) {
    const stride = strideF * G.S;
    roll = -G.A * sn * amp;                               // 디딤발 쪽으로 몸통 이동
    lz = G.H * Math.max(0, -sn) * amp; rz = G.H * Math.max(0, sn) * amp;
    lx = 0.5 * stride * c * amp; rx = -0.5 * stride * c * amp;
    if (yref === null) yref = yaw;
    yref += turnF * G.W * dt;                             // 목표 방향 (turn 만큼 돌림)
    const tc = sim.clamp(G.kh * sim.wrap(yref - yaw), -1, 1);
    const tr = tc * G.Y * amp;
    yawL = tr * c; yawR = -tr * c;
  }
  if (s.act === 'sway') roll = -G.A * 1.2 * Math.sin(2 * Math.PI * s.tt / 2.4) * e;
  if (s.act === 'squat') { const d = 0.5 - 0.5 * Math.cos(2 * Math.PI * s.tt / 3); lz = rz = G.SQ * d * e; }
  if (KEYBOARD && sit > 0.01) { lz = Math.max(lz, 0.03 * sit); rz = Math.max(rz, 0.03 * sit); }
  const L = legIK(lx, lz), R = legIK(rx, rz);
  q[2] += L[0]; q[3] += L[1]; q[4] += L[2];
  q[11] -= R[0]; q[12] -= R[1]; q[13] -= R[2];
  q[1] += roll; q[10] += roll;
  q[0] += yawL; q[9] += yawR;
  // 고개
  if (s.act === 'look') { q[7] += G.LK * 0.6 * Math.sin(2 * Math.PI * s.tt / 5) * e; q[6] += G.LK * 0.15 * Math.sin(2 * Math.PI * s.tt / 3.4) * e; }
  if (s.act === 'nod') { q[6] += G.LK * 0.2 * Math.sin(2 * Math.PI * s.tt / 2) * e; q[8] += G.LK * 0.25 * Math.sin(2 * Math.PI * s.tt / 4) * e; }
  q[7] += 0.15 * Math.sin(phase) * amp;
  if (KEYBOARD) {
    q[7] += 0.8 * ((sim.key('j') ? 1 : 0) - (sim.key('l') ? 1 : 0));
    q[6] += 0.5 * ((sim.key('k') ? 1 : 0) - (sim.key('i') ? 1 : 0));
  }
  for (let i = 0; i < J.length; i++) sim.set(idx[J[i]], q[i]);
}
`,
  'tiki-mini/square': `// TIKI-mini 주행 (차동 구동: 좌우 바퀴 속도로 전진 v 와 회전 w 를 만듦)
//   왼쪽 바퀴 = (v − w·B) / R,  오른쪽 바퀴 = (v + w·B) / R    (R 바퀴 반지름, B 바퀴 사이 거리의 절반)
// MODE: 'path' 경로점(PATH)을 차례로 따라가기, 'avoid' LiDAR(12방향 거리 센서 lidar_p0, lidar_p20 … lidar_m135)로 장애물 피해 돌아다니기, 'keys' 키보드 조종
const MODE = 'path';
const PATH = [[0.6, 0], [0.6, 0.6], [0, 0.6], [0, 0]];            // [x, y] (m) — 마지막 점 다음엔 처음 점으로
const R = 0.0325, B = 0.0962, VMAX = 0.3;
let wp = 0, l = 0, r = 0, last = 0, turnDir = 1, blocked = false;

function drive(v, w, dt) {
  const k = 1 - Math.exp(-dt / 0.15);           // 바퀴 명령을 살짝 부드럽게
  l += ((v - w * B) / R - l) * k; r += ((v + w * B) / R - r) * k;
  sim.set('left_wheel', l); sim.set('right_wheel', r);
}
const range = (n) => { const d = sim.sensor(n); return d < 0 ? 3 : d; };   // −1 = 아무것도 안 닿음

function control(model, data, t) {
  const dt = Math.max(0, t - last); last = t;
  const [x, y] = sim.pos('base_link'), yaw = sim.yaw('base_link');
  if (MODE === 'keys') {
    const f = sim.key('shift') ? 1.6 : 1;
    const v = ((sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0)) * 0.3 * f;
    const w = ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0)) * 2.5;
    return drive(v, w, dt);
  }
  if (MODE === 'avoid') {
    const front = Math.min(range('lidar_p0'), range('lidar_p20'), range('lidar_m20'), range('lidar_p40'), range('lidar_m40'));
    const left = Math.min(range('lidar_p60'), range('lidar_p90')), right = Math.min(range('lidar_m60'), range('lidar_m90'));
    // 앞이 0.35 m 안으로 막히면 더 트인 쪽으로 제자리 회전, 0.55 m 이상 트이면 다시 전진 (두 문턱 = 떨림 방지)
    if (!blocked && front < 0.35) { blocked = true; turnDir = left > right ? 1 : -1; sim.log('장애물 ' + front.toFixed(2) + ' m → ' + (turnDir > 0 ? '왼쪽' : '오른쪽') + '으로 회전'); }
    if (blocked && front > 0.55) blocked = false;
    if (blocked) return drive(0, 2.2 * turnDir, dt);
    const steer = sim.clamp((left - right) * 0.8, -1, 1) + 0.25 * Math.sin(t * 0.4);   // 넓은 쪽으로 + 살짝 배회
    const out = Math.hypot(x, y) > 1.8 ? sim.clamp(2 * sim.wrap(Math.atan2(-y, -x) - yaw), -1.5, 1.5) : 0;  // 너무 멀어지면 돌아옴
    return drive(VMAX * Math.min(1, (front - 0.25) / 0.5), steer + out, dt);
  }
  // path: 다음 경로점을 향해 방향 오차로 회전, 방향이 맞을수록 빨리 전진
  const [tx, ty] = PATH[wp];
  const dx = tx - x, dy = ty - y, dist = Math.hypot(dx, dy);
  if (dist < 0.06) { wp = (wp + 1) % PATH.length; if (wp === 0) sim.log('한 바퀴 (t=' + t.toFixed(1) + 's)'); return; }
  const err = sim.wrap(Math.atan2(dy, dx) - yaw);
  const v = VMAX * Math.max(0, Math.cos(err)) ** 2 * Math.min(1, dist / 0.15 + 0.3);
  drive(v, sim.clamp(4 * err, -3, 3), dt);
}
`,
  'tiki-mini/fig8': `// TIKI-mini 주행 (차동 구동: 좌우 바퀴 속도로 전진 v 와 회전 w 를 만듦)
//   왼쪽 바퀴 = (v − w·B) / R,  오른쪽 바퀴 = (v + w·B) / R    (R 바퀴 반지름, B 바퀴 사이 거리의 절반)
// MODE: 'path' 경로점(PATH)을 차례로 따라가기, 'avoid' LiDAR(12방향 거리 센서 lidar_p0, lidar_p20 … lidar_m135)로 장애물 피해 돌아다니기, 'keys' 키보드 조종
const MODE = 'path';
const PATH = [[0.116, 0.15], [0.225, 0.26], [0.318, 0.3], [0.39, 0.26], [0.435, 0.15], [0.45, 0], [0.435, -0.15], [0.39, -0.26], [0.318, -0.3], [0.225, -0.26], [0.116, -0.15], [0, -0], [-0.116, 0.15], [-0.225, 0.26], [-0.318, 0.3], [-0.39, 0.26], [-0.435, 0.15], [-0.45, 0], [-0.435, -0.15], [-0.39, -0.26], [-0.318, -0.3], [-0.225, -0.26], [-0.116, -0.15], [-0, -0]];            // [x, y] (m) — 마지막 점 다음엔 처음 점으로
const R = 0.0325, B = 0.0962, VMAX = 0.25;
let wp = 0, l = 0, r = 0, last = 0, turnDir = 1, blocked = false;

function drive(v, w, dt) {
  const k = 1 - Math.exp(-dt / 0.15);           // 바퀴 명령을 살짝 부드럽게
  l += ((v - w * B) / R - l) * k; r += ((v + w * B) / R - r) * k;
  sim.set('left_wheel', l); sim.set('right_wheel', r);
}
const range = (n) => { const d = sim.sensor(n); return d < 0 ? 3 : d; };   // −1 = 아무것도 안 닿음

function control(model, data, t) {
  const dt = Math.max(0, t - last); last = t;
  const [x, y] = sim.pos('base_link'), yaw = sim.yaw('base_link');
  if (MODE === 'keys') {
    const f = sim.key('shift') ? 1.6 : 1;
    const v = ((sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0)) * 0.3 * f;
    const w = ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0)) * 2.5;
    return drive(v, w, dt);
  }
  if (MODE === 'avoid') {
    const front = Math.min(range('lidar_p0'), range('lidar_p20'), range('lidar_m20'), range('lidar_p40'), range('lidar_m40'));
    const left = Math.min(range('lidar_p60'), range('lidar_p90')), right = Math.min(range('lidar_m60'), range('lidar_m90'));
    // 앞이 0.35 m 안으로 막히면 더 트인 쪽으로 제자리 회전, 0.55 m 이상 트이면 다시 전진 (두 문턱 = 떨림 방지)
    if (!blocked && front < 0.35) { blocked = true; turnDir = left > right ? 1 : -1; sim.log('장애물 ' + front.toFixed(2) + ' m → ' + (turnDir > 0 ? '왼쪽' : '오른쪽') + '으로 회전'); }
    if (blocked && front > 0.55) blocked = false;
    if (blocked) return drive(0, 2.2 * turnDir, dt);
    const steer = sim.clamp((left - right) * 0.8, -1, 1) + 0.25 * Math.sin(t * 0.4);   // 넓은 쪽으로 + 살짝 배회
    const out = Math.hypot(x, y) > 1.8 ? sim.clamp(2 * sim.wrap(Math.atan2(-y, -x) - yaw), -1.5, 1.5) : 0;  // 너무 멀어지면 돌아옴
    return drive(VMAX * Math.min(1, (front - 0.25) / 0.5), steer + out, dt);
  }
  // path: 다음 경로점을 향해 방향 오차로 회전, 방향이 맞을수록 빨리 전진
  const [tx, ty] = PATH[wp];
  const dx = tx - x, dy = ty - y, dist = Math.hypot(dx, dy);
  if (dist < 0.06) { wp = (wp + 1) % PATH.length; if (wp === 0) sim.log('한 바퀴 (t=' + t.toFixed(1) + 's)'); return; }
  const err = sim.wrap(Math.atan2(dy, dx) - yaw);
  const v = VMAX * Math.max(0, Math.cos(err)) ** 2 * Math.min(1, dist / 0.15 + 0.3);
  drive(v, sim.clamp(4 * err, -3, 3), dt);
}
`,
  'tiki-mini/patrol': `// TIKI-mini 주행 (차동 구동: 좌우 바퀴 속도로 전진 v 와 회전 w 를 만듦)
//   왼쪽 바퀴 = (v − w·B) / R,  오른쪽 바퀴 = (v + w·B) / R    (R 바퀴 반지름, B 바퀴 사이 거리의 절반)
// MODE: 'path' 경로점(PATH)을 차례로 따라가기, 'avoid' LiDAR(12방향 거리 센서 lidar_p0, lidar_p20 … lidar_m135)로 장애물 피해 돌아다니기, 'keys' 키보드 조종
const MODE = 'path';
const PATH = [[0.6, 0], [0.6, 0.5], [-0.4, 0.5], [-0.4, -0.5], [0.6, -0.5], [0.6, 0], [0, 0]];            // [x, y] (m) — 마지막 점 다음엔 처음 점으로
const R = 0.0325, B = 0.0962, VMAX = 0.3;
let wp = 0, l = 0, r = 0, last = 0, turnDir = 1, blocked = false;

function drive(v, w, dt) {
  const k = 1 - Math.exp(-dt / 0.15);           // 바퀴 명령을 살짝 부드럽게
  l += ((v - w * B) / R - l) * k; r += ((v + w * B) / R - r) * k;
  sim.set('left_wheel', l); sim.set('right_wheel', r);
}
const range = (n) => { const d = sim.sensor(n); return d < 0 ? 3 : d; };   // −1 = 아무것도 안 닿음

function control(model, data, t) {
  const dt = Math.max(0, t - last); last = t;
  const [x, y] = sim.pos('base_link'), yaw = sim.yaw('base_link');
  if (MODE === 'keys') {
    const f = sim.key('shift') ? 1.6 : 1;
    const v = ((sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0)) * 0.3 * f;
    const w = ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0)) * 2.5;
    return drive(v, w, dt);
  }
  if (MODE === 'avoid') {
    const front = Math.min(range('lidar_p0'), range('lidar_p20'), range('lidar_m20'), range('lidar_p40'), range('lidar_m40'));
    const left = Math.min(range('lidar_p60'), range('lidar_p90')), right = Math.min(range('lidar_m60'), range('lidar_m90'));
    // 앞이 0.35 m 안으로 막히면 더 트인 쪽으로 제자리 회전, 0.55 m 이상 트이면 다시 전진 (두 문턱 = 떨림 방지)
    if (!blocked && front < 0.35) { blocked = true; turnDir = left > right ? 1 : -1; sim.log('장애물 ' + front.toFixed(2) + ' m → ' + (turnDir > 0 ? '왼쪽' : '오른쪽') + '으로 회전'); }
    if (blocked && front > 0.55) blocked = false;
    if (blocked) return drive(0, 2.2 * turnDir, dt);
    const steer = sim.clamp((left - right) * 0.8, -1, 1) + 0.25 * Math.sin(t * 0.4);   // 넓은 쪽으로 + 살짝 배회
    const out = Math.hypot(x, y) > 1.8 ? sim.clamp(2 * sim.wrap(Math.atan2(-y, -x) - yaw), -1.5, 1.5) : 0;  // 너무 멀어지면 돌아옴
    return drive(VMAX * Math.min(1, (front - 0.25) / 0.5), steer + out, dt);
  }
  // path: 다음 경로점을 향해 방향 오차로 회전, 방향이 맞을수록 빨리 전진
  const [tx, ty] = PATH[wp];
  const dx = tx - x, dy = ty - y, dist = Math.hypot(dx, dy);
  if (dist < 0.06) { wp = (wp + 1) % PATH.length; if (wp === 0) sim.log('한 바퀴 (t=' + t.toFixed(1) + 's)'); return; }
  const err = sim.wrap(Math.atan2(dy, dx) - yaw);
  const v = VMAX * Math.max(0, Math.cos(err)) ** 2 * Math.min(1, dist / 0.15 + 0.3);
  drive(v, sim.clamp(4 * err, -3, 3), dt);
}
`,
  'tiki-mini/avoid': `// TIKI-mini 주행 (차동 구동: 좌우 바퀴 속도로 전진 v 와 회전 w 를 만듦)
//   왼쪽 바퀴 = (v − w·B) / R,  오른쪽 바퀴 = (v + w·B) / R    (R 바퀴 반지름, B 바퀴 사이 거리의 절반)
// MODE: 'path' 경로점(PATH)을 차례로 따라가기, 'avoid' LiDAR(12방향 거리 센서 lidar_p0, lidar_p20 … lidar_m135)로 장애물 피해 돌아다니기, 'keys' 키보드 조종
const MODE = 'avoid';
const PATH = [[0.5, 0]];            // [x, y] (m) — 마지막 점 다음엔 처음 점으로
const R = 0.0325, B = 0.0962, VMAX = 0.3;
let wp = 0, l = 0, r = 0, last = 0, turnDir = 1, blocked = false;

function drive(v, w, dt) {
  const k = 1 - Math.exp(-dt / 0.15);           // 바퀴 명령을 살짝 부드럽게
  l += ((v - w * B) / R - l) * k; r += ((v + w * B) / R - r) * k;
  sim.set('left_wheel', l); sim.set('right_wheel', r);
}
const range = (n) => { const d = sim.sensor(n); return d < 0 ? 3 : d; };   // −1 = 아무것도 안 닿음

function control(model, data, t) {
  const dt = Math.max(0, t - last); last = t;
  const [x, y] = sim.pos('base_link'), yaw = sim.yaw('base_link');
  if (MODE === 'keys') {
    const f = sim.key('shift') ? 1.6 : 1;
    const v = ((sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0)) * 0.3 * f;
    const w = ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0)) * 2.5;
    return drive(v, w, dt);
  }
  if (MODE === 'avoid') {
    const front = Math.min(range('lidar_p0'), range('lidar_p20'), range('lidar_m20'), range('lidar_p40'), range('lidar_m40'));
    const left = Math.min(range('lidar_p60'), range('lidar_p90')), right = Math.min(range('lidar_m60'), range('lidar_m90'));
    // 앞이 0.35 m 안으로 막히면 더 트인 쪽으로 제자리 회전, 0.55 m 이상 트이면 다시 전진 (두 문턱 = 떨림 방지)
    if (!blocked && front < 0.35) { blocked = true; turnDir = left > right ? 1 : -1; sim.log('장애물 ' + front.toFixed(2) + ' m → ' + (turnDir > 0 ? '왼쪽' : '오른쪽') + '으로 회전'); }
    if (blocked && front > 0.55) blocked = false;
    if (blocked) return drive(0, 2.2 * turnDir, dt);
    const steer = sim.clamp((left - right) * 0.8, -1, 1) + 0.25 * Math.sin(t * 0.4);   // 넓은 쪽으로 + 살짝 배회
    const out = Math.hypot(x, y) > 1.8 ? sim.clamp(2 * sim.wrap(Math.atan2(-y, -x) - yaw), -1.5, 1.5) : 0;  // 너무 멀어지면 돌아옴
    return drive(VMAX * Math.min(1, (front - 0.25) / 0.5), steer + out, dt);
  }
  // path: 다음 경로점을 향해 방향 오차로 회전, 방향이 맞을수록 빨리 전진
  const [tx, ty] = PATH[wp];
  const dx = tx - x, dy = ty - y, dist = Math.hypot(dx, dy);
  if (dist < 0.06) { wp = (wp + 1) % PATH.length; if (wp === 0) sim.log('한 바퀴 (t=' + t.toFixed(1) + 's)'); return; }
  const err = sim.wrap(Math.atan2(dy, dx) - yaw);
  const v = VMAX * Math.max(0, Math.cos(err)) ** 2 * Math.min(1, dist / 0.15 + 0.3);
  drive(v, sim.clamp(4 * err, -3, 3), dt);
}
`,
  'tiki-mini/keys': `// TIKI-mini 주행 (차동 구동: 좌우 바퀴 속도로 전진 v 와 회전 w 를 만듦)
//   왼쪽 바퀴 = (v − w·B) / R,  오른쪽 바퀴 = (v + w·B) / R    (R 바퀴 반지름, B 바퀴 사이 거리의 절반)
// MODE: 'path' 경로점(PATH)을 차례로 따라가기, 'avoid' LiDAR(12방향 거리 센서 lidar_p0, lidar_p20 … lidar_m135)로 장애물 피해 돌아다니기, 'keys' 키보드 조종
const MODE = 'keys';
const PATH = [[0.5, 0]];            // [x, y] (m) — 마지막 점 다음엔 처음 점으로
const R = 0.0325, B = 0.0962, VMAX = 0.3;
let wp = 0, l = 0, r = 0, last = 0, turnDir = 1, blocked = false;

function drive(v, w, dt) {
  const k = 1 - Math.exp(-dt / 0.15);           // 바퀴 명령을 살짝 부드럽게
  l += ((v - w * B) / R - l) * k; r += ((v + w * B) / R - r) * k;
  sim.set('left_wheel', l); sim.set('right_wheel', r);
}
const range = (n) => { const d = sim.sensor(n); return d < 0 ? 3 : d; };   // −1 = 아무것도 안 닿음

function control(model, data, t) {
  const dt = Math.max(0, t - last); last = t;
  const [x, y] = sim.pos('base_link'), yaw = sim.yaw('base_link');
  if (MODE === 'keys') {
    const f = sim.key('shift') ? 1.6 : 1;
    const v = ((sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0)) * 0.3 * f;
    const w = ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0)) * 2.5;
    return drive(v, w, dt);
  }
  if (MODE === 'avoid') {
    const front = Math.min(range('lidar_p0'), range('lidar_p20'), range('lidar_m20'), range('lidar_p40'), range('lidar_m40'));
    const left = Math.min(range('lidar_p60'), range('lidar_p90')), right = Math.min(range('lidar_m60'), range('lidar_m90'));
    // 앞이 0.35 m 안으로 막히면 더 트인 쪽으로 제자리 회전, 0.55 m 이상 트이면 다시 전진 (두 문턱 = 떨림 방지)
    if (!blocked && front < 0.35) { blocked = true; turnDir = left > right ? 1 : -1; sim.log('장애물 ' + front.toFixed(2) + ' m → ' + (turnDir > 0 ? '왼쪽' : '오른쪽') + '으로 회전'); }
    if (blocked && front > 0.55) blocked = false;
    if (blocked) return drive(0, 2.2 * turnDir, dt);
    const steer = sim.clamp((left - right) * 0.8, -1, 1) + 0.25 * Math.sin(t * 0.4);   // 넓은 쪽으로 + 살짝 배회
    const out = Math.hypot(x, y) > 1.8 ? sim.clamp(2 * sim.wrap(Math.atan2(-y, -x) - yaw), -1.5, 1.5) : 0;  // 너무 멀어지면 돌아옴
    return drive(VMAX * Math.min(1, (front - 0.25) / 0.5), steer + out, dt);
  }
  // path: 다음 경로점을 향해 방향 오차로 회전, 방향이 맞을수록 빨리 전진
  const [tx, ty] = PATH[wp];
  const dx = tx - x, dy = ty - y, dist = Math.hypot(dx, dy);
  if (dist < 0.06) { wp = (wp + 1) % PATH.length; if (wp === 0) sim.log('한 바퀴 (t=' + t.toFixed(1) + 's)'); return; }
  const err = sim.wrap(Math.atan2(dy, dx) - yaw);
  const v = VMAX * Math.max(0, Math.cos(err)) ** 2 * Math.min(1, dist / 0.15 + 0.3);
  drive(v, sim.clamp(4 * err, -3, 3), dt);
}
`,
  'myagv/demo': `// myAGV Plus / myAGV Pro 메카넘 휠 주행 — 바퀴마다 45° 롤러가 있어 앞뒤·옆·대각선·제자리 회전을 마음대로 섞을 수 있습니다.
//   몸체 속도 (vx 앞, vy 왼쪽, wz 회전) → 바퀴 속도:
//   FL = (vx − vy − L·wz)/R   FR = (vx + vy + L·wz)/R   RL = (vx + vy − L·wz)/R   RR = (vx − vy + L·wz)/R   (L = 앞뒤 + 좌우 바퀴 거리 절반)
// 순서표 PLAN 의 한 줄은
//   { dur, vx, vy, wz }        : 몸체 기준 속도로 dur 초 (처음·끝 0.5 초는 부드럽게)
//   { dur, go: [x, y, yaw] }   : 바닥 좌표의 그 점·방향으로 이동 (위치 되먹임)
//   { dur, circle: r, face }   : 반지름 r 원을 따라 돌기 (face: 'center' 중심 보기, 'path' 진행 방향, 숫자 = 고정 방향)
//   { dur, avoid: true }       : LiDAR(12방향 거리 센서 lidar_p0, lidar_p20 … lidar_m135)로 장애물 피하며 돌아다니기
const PLAN = [
  { dur: 3, vx: 0.25, label: '앞으로' },
  { dur: 3, vx: -0.25, label: '뒤로' },
  { dur: 3, vy: 0.25, label: '왼쪽 옆걸음' },
  { dur: 3, vy: -0.25, label: '오른쪽 옆걸음' },
  { dur: 3, vx: 0.18, vy: 0.18, label: '대각선 (왼쪽 앞)' },
  { dur: 3, vx: -0.18, vy: -0.18, label: '대각선 (오른쪽 뒤)' },
  { dur: 4, wz: 1.6, label: '제자리 회전' },
  { dur: 4, vx: 0.25, wz: 0.8, label: '돌면서 전진' },
  { dur: 4, go: [0, 0, 0], label: '처음 자리로' },
];
const LOOP = true;
const KEYBOARD = false;    // W/S 앞·뒤, A/D 왼쪽·오른쪽 옆걸음, Q/E 회전, Shift 빠르게
const VMAX = 0.3;
let R = 0, L = 0, idx = -1, last = 0, cmd = [0, 0, 0], c0 = [0, 0], dir = 1, blocked = false;

function wheels(vx, vy, wz) {
  sim.set('wheel_fl', (vx - vy - L * wz) / R); sim.set('wheel_fr', (vx + vy + L * wz) / R);
  sim.set('wheel_rl', (vx + vy - L * wz) / R); sim.set('wheel_rr', (vx - vy + L * wz) / R);
}
const range = (n) => { const d = sim.sensor(n); return d < 0 ? 4 : d; };

function control(model, data, t) {
  const dt = Math.max(0, t - last); last = t;
  if (!R) {   // 바퀴 반지름·위치를 모델에서 읽음 (롤러 중심 거리 + 롤러 반지름)
    const b = sim.body('fl_roller0'), g = model.body_geomadr[b], w = model.body_parentid[b];
    R = Math.hypot(model.body_pos[3 * b], model.body_pos[3 * b + 2]) + model.geom_size[3 * g];
    L = Math.abs(model.body_pos[3 * w]) + Math.abs(model.body_pos[3 * w + 1]);
    sim.log('바퀴 반지름 ' + (R * 1000).toFixed(0) + ' mm, L ' + (L * 1000).toFixed(0) + ' mm');
  }
  const [x, y] = sim.pos('base_link'), yaw = sim.yaw('base_link');
  let want = [0, 0, 0];
  const world = (vwx, vwy, wz) => [Math.cos(yaw) * vwx + Math.sin(yaw) * vwy, -Math.sin(yaw) * vwx + Math.cos(yaw) * vwy, wz];
  if (KEYBOARD) {
    const f = sim.key('shift') ? 1.8 : 1;
    want = [((sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0)) * VMAX * f, ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0)) * VMAX * f,
      ((sim.key('q') ? 1 : 0) - (sim.key('e') ? 1 : 0)) * 1.2 * f];
  } else {
    const s = sim.plan(t, PLAN, LOOP);
    if (s.index !== idx) { idx = s.index; c0 = [x, y]; if (s.label) sim.log(s.label + ' (t=' + t.toFixed(1) + 's)'); }
    const e = sim.smooth(Math.min(s.tt, s.dur - s.tt) / 0.5);
    if (s.go) {
      const [gx, gy, gyaw] = s.go, ex = gx - x, ey = gy - y, d = Math.hypot(ex, ey), sp = Math.min(VMAX, 2 * d) / (d || 1);
      want = world(ex * sp, ey * sp, sim.clamp(2.5 * sim.wrap(gyaw - yaw), -1.5, 1.5));
    } else if (s.circle) {
      const r = s.circle, om = VMAX / r * 0.8, a = om * s.tt, cx = c0[0] - r, cy = c0[1];   // 시작점이 원의 오른쪽 끝
      const px = cx + r * Math.cos(a), py = cy + r * Math.sin(a), vfx = -r * om * Math.sin(a), vfy = r * om * Math.cos(a);
      const face = s.face === 'center' ? Math.atan2(cy - py, cx - px) : s.face === 'path' ? Math.atan2(vfy, vfx) : (s.face ?? 0);
      want = world(vfx + 2 * (px - x), vfy + 2 * (py - y), sim.clamp(2.5 * sim.wrap(face - yaw), -1.5, 1.5) + (s.face === 'center' || s.face === 'path' ? om : 0));
    } else if (s.avoid) {
      const front = Math.min(range('lidar_p0'), range('lidar_p20'), range('lidar_m20'), range('lidar_p40'), range('lidar_m40'));
      const left = Math.min(range('lidar_p60'), range('lidar_p90')), right = Math.min(range('lidar_m60'), range('lidar_m90'));
      if (!blocked && front < 0.5) { blocked = true; dir = left > right ? 1 : -1; sim.log('장애물 ' + front.toFixed(2) + ' m → ' + (dir > 0 ? '왼쪽' : '오른쪽') + '으로 비켜 회전'); }
      if (blocked && front > 0.8) blocked = false;   // 두 문턱 (떨림 방지)
      if (blocked) want = [0, 0.15 * dir, 1.2 * dir];
      else {
        const back = Math.hypot(x, y) > 2.2 ? sim.clamp(2 * sim.wrap(Math.atan2(-y, -x) - yaw), -1.2, 1.2) : 0;
        want = [VMAX * Math.min(1, (front - 0.4) / 0.6), sim.clamp((left - right) * 0.3, -0.15, 0.15), 0.3 * Math.sin(t * 0.3) + back];
      }
    } else want = [(s.vx ?? 0) * e, (s.vy ?? 0) * e, (s.wz ?? 0) * e];
  }
  const k = 1 - Math.exp(-dt / 0.12);
  for (let i = 0; i < 3; i++) cmd[i] += (want[i] - cmd[i]) * k;
  wheels(cmd[0], cmd[1], cmd[2]);
}
`,
  'myagv/square': `// myAGV Plus / myAGV Pro 메카넘 휠 주행 — 바퀴마다 45° 롤러가 있어 앞뒤·옆·대각선·제자리 회전을 마음대로 섞을 수 있습니다.
//   몸체 속도 (vx 앞, vy 왼쪽, wz 회전) → 바퀴 속도:
//   FL = (vx − vy − L·wz)/R   FR = (vx + vy + L·wz)/R   RL = (vx + vy − L·wz)/R   RR = (vx − vy + L·wz)/R   (L = 앞뒤 + 좌우 바퀴 거리 절반)
// 순서표 PLAN 의 한 줄은
//   { dur, vx, vy, wz }        : 몸체 기준 속도로 dur 초 (처음·끝 0.5 초는 부드럽게)
//   { dur, go: [x, y, yaw] }   : 바닥 좌표의 그 점·방향으로 이동 (위치 되먹임)
//   { dur, circle: r, face }   : 반지름 r 원을 따라 돌기 (face: 'center' 중심 보기, 'path' 진행 방향, 숫자 = 고정 방향)
//   { dur, avoid: true }       : LiDAR(12방향 거리 센서 lidar_p0, lidar_p20 … lidar_m135)로 장애물 피하며 돌아다니기
const PLAN = [
  { dur: 4, go: [0.6, 0, 0], label: '방향 그대로 사각형: 앞' },
  { dur: 4, go: [0.6, 0.6, 0], label: '왼쪽' },
  { dur: 4, go: [0, 0.6, 0], label: '뒤' },
  { dur: 4, go: [0, 0, 0], label: '오른쪽' },
  { dur: 4, go: [0.6, 0, 1.57], label: '돌면서 사각형' },
  { dur: 4, go: [0.6, 0.6, 3.14], label: '' },
  { dur: 4, go: [0, 0.6, -1.57], label: '' },
  { dur: 4, go: [0, 0, 0], label: '' },
];
const LOOP = true;
const KEYBOARD = false;    // W/S 앞·뒤, A/D 왼쪽·오른쪽 옆걸음, Q/E 회전, Shift 빠르게
const VMAX = 0.3;
let R = 0, L = 0, idx = -1, last = 0, cmd = [0, 0, 0], c0 = [0, 0], dir = 1, blocked = false;

function wheels(vx, vy, wz) {
  sim.set('wheel_fl', (vx - vy - L * wz) / R); sim.set('wheel_fr', (vx + vy + L * wz) / R);
  sim.set('wheel_rl', (vx + vy - L * wz) / R); sim.set('wheel_rr', (vx - vy + L * wz) / R);
}
const range = (n) => { const d = sim.sensor(n); return d < 0 ? 4 : d; };

function control(model, data, t) {
  const dt = Math.max(0, t - last); last = t;
  if (!R) {   // 바퀴 반지름·위치를 모델에서 읽음 (롤러 중심 거리 + 롤러 반지름)
    const b = sim.body('fl_roller0'), g = model.body_geomadr[b], w = model.body_parentid[b];
    R = Math.hypot(model.body_pos[3 * b], model.body_pos[3 * b + 2]) + model.geom_size[3 * g];
    L = Math.abs(model.body_pos[3 * w]) + Math.abs(model.body_pos[3 * w + 1]);
    sim.log('바퀴 반지름 ' + (R * 1000).toFixed(0) + ' mm, L ' + (L * 1000).toFixed(0) + ' mm');
  }
  const [x, y] = sim.pos('base_link'), yaw = sim.yaw('base_link');
  let want = [0, 0, 0];
  const world = (vwx, vwy, wz) => [Math.cos(yaw) * vwx + Math.sin(yaw) * vwy, -Math.sin(yaw) * vwx + Math.cos(yaw) * vwy, wz];
  if (KEYBOARD) {
    const f = sim.key('shift') ? 1.8 : 1;
    want = [((sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0)) * VMAX * f, ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0)) * VMAX * f,
      ((sim.key('q') ? 1 : 0) - (sim.key('e') ? 1 : 0)) * 1.2 * f];
  } else {
    const s = sim.plan(t, PLAN, LOOP);
    if (s.index !== idx) { idx = s.index; c0 = [x, y]; if (s.label) sim.log(s.label + ' (t=' + t.toFixed(1) + 's)'); }
    const e = sim.smooth(Math.min(s.tt, s.dur - s.tt) / 0.5);
    if (s.go) {
      const [gx, gy, gyaw] = s.go, ex = gx - x, ey = gy - y, d = Math.hypot(ex, ey), sp = Math.min(VMAX, 2 * d) / (d || 1);
      want = world(ex * sp, ey * sp, sim.clamp(2.5 * sim.wrap(gyaw - yaw), -1.5, 1.5));
    } else if (s.circle) {
      const r = s.circle, om = VMAX / r * 0.8, a = om * s.tt, cx = c0[0] - r, cy = c0[1];   // 시작점이 원의 오른쪽 끝
      const px = cx + r * Math.cos(a), py = cy + r * Math.sin(a), vfx = -r * om * Math.sin(a), vfy = r * om * Math.cos(a);
      const face = s.face === 'center' ? Math.atan2(cy - py, cx - px) : s.face === 'path' ? Math.atan2(vfy, vfx) : (s.face ?? 0);
      want = world(vfx + 2 * (px - x), vfy + 2 * (py - y), sim.clamp(2.5 * sim.wrap(face - yaw), -1.5, 1.5) + (s.face === 'center' || s.face === 'path' ? om : 0));
    } else if (s.avoid) {
      const front = Math.min(range('lidar_p0'), range('lidar_p20'), range('lidar_m20'), range('lidar_p40'), range('lidar_m40'));
      const left = Math.min(range('lidar_p60'), range('lidar_p90')), right = Math.min(range('lidar_m60'), range('lidar_m90'));
      if (!blocked && front < 0.5) { blocked = true; dir = left > right ? 1 : -1; sim.log('장애물 ' + front.toFixed(2) + ' m → ' + (dir > 0 ? '왼쪽' : '오른쪽') + '으로 비켜 회전'); }
      if (blocked && front > 0.8) blocked = false;   // 두 문턱 (떨림 방지)
      if (blocked) want = [0, 0.15 * dir, 1.2 * dir];
      else {
        const back = Math.hypot(x, y) > 2.2 ? sim.clamp(2 * sim.wrap(Math.atan2(-y, -x) - yaw), -1.2, 1.2) : 0;
        want = [VMAX * Math.min(1, (front - 0.4) / 0.6), sim.clamp((left - right) * 0.3, -0.15, 0.15), 0.3 * Math.sin(t * 0.3) + back];
      }
    } else want = [(s.vx ?? 0) * e, (s.vy ?? 0) * e, (s.wz ?? 0) * e];
  }
  const k = 1 - Math.exp(-dt / 0.12);
  for (let i = 0; i < 3; i++) cmd[i] += (want[i] - cmd[i]) * k;
  wheels(cmd[0], cmd[1], cmd[2]);
}
`,
  'myagv/circle': `// myAGV Plus / myAGV Pro 메카넘 휠 주행 — 바퀴마다 45° 롤러가 있어 앞뒤·옆·대각선·제자리 회전을 마음대로 섞을 수 있습니다.
//   몸체 속도 (vx 앞, vy 왼쪽, wz 회전) → 바퀴 속도:
//   FL = (vx − vy − L·wz)/R   FR = (vx + vy + L·wz)/R   RL = (vx + vy − L·wz)/R   RR = (vx − vy + L·wz)/R   (L = 앞뒤 + 좌우 바퀴 거리 절반)
// 순서표 PLAN 의 한 줄은
//   { dur, vx, vy, wz }        : 몸체 기준 속도로 dur 초 (처음·끝 0.5 초는 부드럽게)
//   { dur, go: [x, y, yaw] }   : 바닥 좌표의 그 점·방향으로 이동 (위치 되먹임)
//   { dur, circle: r, face }   : 반지름 r 원을 따라 돌기 (face: 'center' 중심 보기, 'path' 진행 방향, 숫자 = 고정 방향)
//   { dur, avoid: true }       : LiDAR(12방향 거리 센서 lidar_p0, lidar_p20 … lidar_m135)로 장애물 피하며 돌아다니기
const PLAN = [
  { dur: 14, circle: 0.5, face: 0, label: '원 (방향 고정)' },
  { dur: 2, go: [0, 0, 0] },
  { dur: 14, circle: 0.5, face: 'center', label: '원 (가운데 바라보기)' },
  { dur: 2, go: [0, 0, 0] },
  { dur: 14, circle: 0.5, face: 'path', label: '원 (진행 방향 보기)' },
  { dur: 3, go: [0, 0, 0] },
];
const LOOP = true;
const KEYBOARD = false;    // W/S 앞·뒤, A/D 왼쪽·오른쪽 옆걸음, Q/E 회전, Shift 빠르게
const VMAX = 0.3;
let R = 0, L = 0, idx = -1, last = 0, cmd = [0, 0, 0], c0 = [0, 0], dir = 1, blocked = false;

function wheels(vx, vy, wz) {
  sim.set('wheel_fl', (vx - vy - L * wz) / R); sim.set('wheel_fr', (vx + vy + L * wz) / R);
  sim.set('wheel_rl', (vx + vy - L * wz) / R); sim.set('wheel_rr', (vx - vy + L * wz) / R);
}
const range = (n) => { const d = sim.sensor(n); return d < 0 ? 4 : d; };

function control(model, data, t) {
  const dt = Math.max(0, t - last); last = t;
  if (!R) {   // 바퀴 반지름·위치를 모델에서 읽음 (롤러 중심 거리 + 롤러 반지름)
    const b = sim.body('fl_roller0'), g = model.body_geomadr[b], w = model.body_parentid[b];
    R = Math.hypot(model.body_pos[3 * b], model.body_pos[3 * b + 2]) + model.geom_size[3 * g];
    L = Math.abs(model.body_pos[3 * w]) + Math.abs(model.body_pos[3 * w + 1]);
    sim.log('바퀴 반지름 ' + (R * 1000).toFixed(0) + ' mm, L ' + (L * 1000).toFixed(0) + ' mm');
  }
  const [x, y] = sim.pos('base_link'), yaw = sim.yaw('base_link');
  let want = [0, 0, 0];
  const world = (vwx, vwy, wz) => [Math.cos(yaw) * vwx + Math.sin(yaw) * vwy, -Math.sin(yaw) * vwx + Math.cos(yaw) * vwy, wz];
  if (KEYBOARD) {
    const f = sim.key('shift') ? 1.8 : 1;
    want = [((sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0)) * VMAX * f, ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0)) * VMAX * f,
      ((sim.key('q') ? 1 : 0) - (sim.key('e') ? 1 : 0)) * 1.2 * f];
  } else {
    const s = sim.plan(t, PLAN, LOOP);
    if (s.index !== idx) { idx = s.index; c0 = [x, y]; if (s.label) sim.log(s.label + ' (t=' + t.toFixed(1) + 's)'); }
    const e = sim.smooth(Math.min(s.tt, s.dur - s.tt) / 0.5);
    if (s.go) {
      const [gx, gy, gyaw] = s.go, ex = gx - x, ey = gy - y, d = Math.hypot(ex, ey), sp = Math.min(VMAX, 2 * d) / (d || 1);
      want = world(ex * sp, ey * sp, sim.clamp(2.5 * sim.wrap(gyaw - yaw), -1.5, 1.5));
    } else if (s.circle) {
      const r = s.circle, om = VMAX / r * 0.8, a = om * s.tt, cx = c0[0] - r, cy = c0[1];   // 시작점이 원의 오른쪽 끝
      const px = cx + r * Math.cos(a), py = cy + r * Math.sin(a), vfx = -r * om * Math.sin(a), vfy = r * om * Math.cos(a);
      const face = s.face === 'center' ? Math.atan2(cy - py, cx - px) : s.face === 'path' ? Math.atan2(vfy, vfx) : (s.face ?? 0);
      want = world(vfx + 2 * (px - x), vfy + 2 * (py - y), sim.clamp(2.5 * sim.wrap(face - yaw), -1.5, 1.5) + (s.face === 'center' || s.face === 'path' ? om : 0));
    } else if (s.avoid) {
      const front = Math.min(range('lidar_p0'), range('lidar_p20'), range('lidar_m20'), range('lidar_p40'), range('lidar_m40'));
      const left = Math.min(range('lidar_p60'), range('lidar_p90')), right = Math.min(range('lidar_m60'), range('lidar_m90'));
      if (!blocked && front < 0.5) { blocked = true; dir = left > right ? 1 : -1; sim.log('장애물 ' + front.toFixed(2) + ' m → ' + (dir > 0 ? '왼쪽' : '오른쪽') + '으로 비켜 회전'); }
      if (blocked && front > 0.8) blocked = false;   // 두 문턱 (떨림 방지)
      if (blocked) want = [0, 0.15 * dir, 1.2 * dir];
      else {
        const back = Math.hypot(x, y) > 2.2 ? sim.clamp(2 * sim.wrap(Math.atan2(-y, -x) - yaw), -1.2, 1.2) : 0;
        want = [VMAX * Math.min(1, (front - 0.4) / 0.6), sim.clamp((left - right) * 0.3, -0.15, 0.15), 0.3 * Math.sin(t * 0.3) + back];
      }
    } else want = [(s.vx ?? 0) * e, (s.vy ?? 0) * e, (s.wz ?? 0) * e];
  }
  const k = 1 - Math.exp(-dt / 0.12);
  for (let i = 0; i < 3; i++) cmd[i] += (want[i] - cmd[i]) * k;
  wheels(cmd[0], cmd[1], cmd[2]);
}
`,
  'myagv/avoid': `// myAGV Plus / myAGV Pro 메카넘 휠 주행 — 바퀴마다 45° 롤러가 있어 앞뒤·옆·대각선·제자리 회전을 마음대로 섞을 수 있습니다.
//   몸체 속도 (vx 앞, vy 왼쪽, wz 회전) → 바퀴 속도:
//   FL = (vx − vy − L·wz)/R   FR = (vx + vy + L·wz)/R   RL = (vx + vy − L·wz)/R   RR = (vx − vy + L·wz)/R   (L = 앞뒤 + 좌우 바퀴 거리 절반)
// 순서표 PLAN 의 한 줄은
//   { dur, vx, vy, wz }        : 몸체 기준 속도로 dur 초 (처음·끝 0.5 초는 부드럽게)
//   { dur, go: [x, y, yaw] }   : 바닥 좌표의 그 점·방향으로 이동 (위치 되먹임)
//   { dur, circle: r, face }   : 반지름 r 원을 따라 돌기 (face: 'center' 중심 보기, 'path' 진행 방향, 숫자 = 고정 방향)
//   { dur, avoid: true }       : LiDAR(12방향 거리 센서 lidar_p0, lidar_p20 … lidar_m135)로 장애물 피하며 돌아다니기
const PLAN = [
  { dur: 1000, avoid: true, label: 'LiDAR 장애물 피하기' },
];
const LOOP = true;
const KEYBOARD = false;    // W/S 앞·뒤, A/D 왼쪽·오른쪽 옆걸음, Q/E 회전, Shift 빠르게
const VMAX = 0.3;
let R = 0, L = 0, idx = -1, last = 0, cmd = [0, 0, 0], c0 = [0, 0], dir = 1, blocked = false;

function wheels(vx, vy, wz) {
  sim.set('wheel_fl', (vx - vy - L * wz) / R); sim.set('wheel_fr', (vx + vy + L * wz) / R);
  sim.set('wheel_rl', (vx + vy - L * wz) / R); sim.set('wheel_rr', (vx - vy + L * wz) / R);
}
const range = (n) => { const d = sim.sensor(n); return d < 0 ? 4 : d; };

function control(model, data, t) {
  const dt = Math.max(0, t - last); last = t;
  if (!R) {   // 바퀴 반지름·위치를 모델에서 읽음 (롤러 중심 거리 + 롤러 반지름)
    const b = sim.body('fl_roller0'), g = model.body_geomadr[b], w = model.body_parentid[b];
    R = Math.hypot(model.body_pos[3 * b], model.body_pos[3 * b + 2]) + model.geom_size[3 * g];
    L = Math.abs(model.body_pos[3 * w]) + Math.abs(model.body_pos[3 * w + 1]);
    sim.log('바퀴 반지름 ' + (R * 1000).toFixed(0) + ' mm, L ' + (L * 1000).toFixed(0) + ' mm');
  }
  const [x, y] = sim.pos('base_link'), yaw = sim.yaw('base_link');
  let want = [0, 0, 0];
  const world = (vwx, vwy, wz) => [Math.cos(yaw) * vwx + Math.sin(yaw) * vwy, -Math.sin(yaw) * vwx + Math.cos(yaw) * vwy, wz];
  if (KEYBOARD) {
    const f = sim.key('shift') ? 1.8 : 1;
    want = [((sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0)) * VMAX * f, ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0)) * VMAX * f,
      ((sim.key('q') ? 1 : 0) - (sim.key('e') ? 1 : 0)) * 1.2 * f];
  } else {
    const s = sim.plan(t, PLAN, LOOP);
    if (s.index !== idx) { idx = s.index; c0 = [x, y]; if (s.label) sim.log(s.label + ' (t=' + t.toFixed(1) + 's)'); }
    const e = sim.smooth(Math.min(s.tt, s.dur - s.tt) / 0.5);
    if (s.go) {
      const [gx, gy, gyaw] = s.go, ex = gx - x, ey = gy - y, d = Math.hypot(ex, ey), sp = Math.min(VMAX, 2 * d) / (d || 1);
      want = world(ex * sp, ey * sp, sim.clamp(2.5 * sim.wrap(gyaw - yaw), -1.5, 1.5));
    } else if (s.circle) {
      const r = s.circle, om = VMAX / r * 0.8, a = om * s.tt, cx = c0[0] - r, cy = c0[1];   // 시작점이 원의 오른쪽 끝
      const px = cx + r * Math.cos(a), py = cy + r * Math.sin(a), vfx = -r * om * Math.sin(a), vfy = r * om * Math.cos(a);
      const face = s.face === 'center' ? Math.atan2(cy - py, cx - px) : s.face === 'path' ? Math.atan2(vfy, vfx) : (s.face ?? 0);
      want = world(vfx + 2 * (px - x), vfy + 2 * (py - y), sim.clamp(2.5 * sim.wrap(face - yaw), -1.5, 1.5) + (s.face === 'center' || s.face === 'path' ? om : 0));
    } else if (s.avoid) {
      const front = Math.min(range('lidar_p0'), range('lidar_p20'), range('lidar_m20'), range('lidar_p40'), range('lidar_m40'));
      const left = Math.min(range('lidar_p60'), range('lidar_p90')), right = Math.min(range('lidar_m60'), range('lidar_m90'));
      if (!blocked && front < 0.5) { blocked = true; dir = left > right ? 1 : -1; sim.log('장애물 ' + front.toFixed(2) + ' m → ' + (dir > 0 ? '왼쪽' : '오른쪽') + '으로 비켜 회전'); }
      if (blocked && front > 0.8) blocked = false;   // 두 문턱 (떨림 방지)
      if (blocked) want = [0, 0.15 * dir, 1.2 * dir];
      else {
        const back = Math.hypot(x, y) > 2.2 ? sim.clamp(2 * sim.wrap(Math.atan2(-y, -x) - yaw), -1.2, 1.2) : 0;
        want = [VMAX * Math.min(1, (front - 0.4) / 0.6), sim.clamp((left - right) * 0.3, -0.15, 0.15), 0.3 * Math.sin(t * 0.3) + back];
      }
    } else want = [(s.vx ?? 0) * e, (s.vy ?? 0) * e, (s.wz ?? 0) * e];
  }
  const k = 1 - Math.exp(-dt / 0.12);
  for (let i = 0; i < 3; i++) cmd[i] += (want[i] - cmd[i]) * k;
  wheels(cmd[0], cmd[1], cmd[2]);
}
`,
  'myagv/keys': `// myAGV Plus / myAGV Pro 메카넘 휠 주행 — 바퀴마다 45° 롤러가 있어 앞뒤·옆·대각선·제자리 회전을 마음대로 섞을 수 있습니다.
//   몸체 속도 (vx 앞, vy 왼쪽, wz 회전) → 바퀴 속도:
//   FL = (vx − vy − L·wz)/R   FR = (vx + vy + L·wz)/R   RL = (vx + vy − L·wz)/R   RR = (vx − vy + L·wz)/R   (L = 앞뒤 + 좌우 바퀴 거리 절반)
// 순서표 PLAN 의 한 줄은
//   { dur, vx, vy, wz }        : 몸체 기준 속도로 dur 초 (처음·끝 0.5 초는 부드럽게)
//   { dur, go: [x, y, yaw] }   : 바닥 좌표의 그 점·방향으로 이동 (위치 되먹임)
//   { dur, circle: r, face }   : 반지름 r 원을 따라 돌기 (face: 'center' 중심 보기, 'path' 진행 방향, 숫자 = 고정 방향)
//   { dur, avoid: true }       : LiDAR(12방향 거리 센서 lidar_p0, lidar_p20 … lidar_m135)로 장애물 피하며 돌아다니기
const PLAN = [
  { dur: 1000 },
];
const LOOP = true;
const KEYBOARD = true;    // W/S 앞·뒤, A/D 왼쪽·오른쪽 옆걸음, Q/E 회전, Shift 빠르게
const VMAX = 0.3;
let R = 0, L = 0, idx = -1, last = 0, cmd = [0, 0, 0], c0 = [0, 0], dir = 1, blocked = false;

function wheels(vx, vy, wz) {
  sim.set('wheel_fl', (vx - vy - L * wz) / R); sim.set('wheel_fr', (vx + vy + L * wz) / R);
  sim.set('wheel_rl', (vx + vy - L * wz) / R); sim.set('wheel_rr', (vx - vy + L * wz) / R);
}
const range = (n) => { const d = sim.sensor(n); return d < 0 ? 4 : d; };

function control(model, data, t) {
  const dt = Math.max(0, t - last); last = t;
  if (!R) {   // 바퀴 반지름·위치를 모델에서 읽음 (롤러 중심 거리 + 롤러 반지름)
    const b = sim.body('fl_roller0'), g = model.body_geomadr[b], w = model.body_parentid[b];
    R = Math.hypot(model.body_pos[3 * b], model.body_pos[3 * b + 2]) + model.geom_size[3 * g];
    L = Math.abs(model.body_pos[3 * w]) + Math.abs(model.body_pos[3 * w + 1]);
    sim.log('바퀴 반지름 ' + (R * 1000).toFixed(0) + ' mm, L ' + (L * 1000).toFixed(0) + ' mm');
  }
  const [x, y] = sim.pos('base_link'), yaw = sim.yaw('base_link');
  let want = [0, 0, 0];
  const world = (vwx, vwy, wz) => [Math.cos(yaw) * vwx + Math.sin(yaw) * vwy, -Math.sin(yaw) * vwx + Math.cos(yaw) * vwy, wz];
  if (KEYBOARD) {
    const f = sim.key('shift') ? 1.8 : 1;
    want = [((sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0)) * VMAX * f, ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0)) * VMAX * f,
      ((sim.key('q') ? 1 : 0) - (sim.key('e') ? 1 : 0)) * 1.2 * f];
  } else {
    const s = sim.plan(t, PLAN, LOOP);
    if (s.index !== idx) { idx = s.index; c0 = [x, y]; if (s.label) sim.log(s.label + ' (t=' + t.toFixed(1) + 's)'); }
    const e = sim.smooth(Math.min(s.tt, s.dur - s.tt) / 0.5);
    if (s.go) {
      const [gx, gy, gyaw] = s.go, ex = gx - x, ey = gy - y, d = Math.hypot(ex, ey), sp = Math.min(VMAX, 2 * d) / (d || 1);
      want = world(ex * sp, ey * sp, sim.clamp(2.5 * sim.wrap(gyaw - yaw), -1.5, 1.5));
    } else if (s.circle) {
      const r = s.circle, om = VMAX / r * 0.8, a = om * s.tt, cx = c0[0] - r, cy = c0[1];   // 시작점이 원의 오른쪽 끝
      const px = cx + r * Math.cos(a), py = cy + r * Math.sin(a), vfx = -r * om * Math.sin(a), vfy = r * om * Math.cos(a);
      const face = s.face === 'center' ? Math.atan2(cy - py, cx - px) : s.face === 'path' ? Math.atan2(vfy, vfx) : (s.face ?? 0);
      want = world(vfx + 2 * (px - x), vfy + 2 * (py - y), sim.clamp(2.5 * sim.wrap(face - yaw), -1.5, 1.5) + (s.face === 'center' || s.face === 'path' ? om : 0));
    } else if (s.avoid) {
      const front = Math.min(range('lidar_p0'), range('lidar_p20'), range('lidar_m20'), range('lidar_p40'), range('lidar_m40'));
      const left = Math.min(range('lidar_p60'), range('lidar_p90')), right = Math.min(range('lidar_m60'), range('lidar_m90'));
      if (!blocked && front < 0.5) { blocked = true; dir = left > right ? 1 : -1; sim.log('장애물 ' + front.toFixed(2) + ' m → ' + (dir > 0 ? '왼쪽' : '오른쪽') + '으로 비켜 회전'); }
      if (blocked && front > 0.8) blocked = false;   // 두 문턱 (떨림 방지)
      if (blocked) want = [0, 0.15 * dir, 1.2 * dir];
      else {
        const back = Math.hypot(x, y) > 2.2 ? sim.clamp(2 * sim.wrap(Math.atan2(-y, -x) - yaw), -1.2, 1.2) : 0;
        want = [VMAX * Math.min(1, (front - 0.4) / 0.6), sim.clamp((left - right) * 0.3, -0.15, 0.15), 0.3 * Math.sin(t * 0.3) + back];
      }
    } else want = [(s.vx ?? 0) * e, (s.vy ?? 0) * e, (s.wz ?? 0) * e];
  }
  const k = 1 - Math.exp(-dt / 0.12);
  for (let i = 0; i < 3; i++) cmd[i] += (want[i] - cmd[i]) * k;
  wheels(cmd[0], cmd[1], cmd[2]);
}
`,
  'so-arm101/pick': `// SO-ARM101 동작: 순서표(STEPS)의 관절 자세로 차례로 움직입니다.
// q = [shoulder_pan, shoulder_lift, elbow_flex, wrist_flex, wrist_roll] (rad), g = 그리퍼 (−0.17 닫힘 … 1.7 열림)
// 각 구간에서 앞 자세 → 이 자세로 ramp 비율(기본 0.6)만큼의 시간 동안 부드럽게 옮기고 나머지 시간은 머뭅니다.
// 자세 숫자는 TCP(그리퍼 끝) 목표 위치에서 IK 로 미리 풀어 둔 값입니다.
const STEPS = [
  { dur: 1.5, q: [0, -1.2, 1.2, 0.9, 0], g: 1.2, label: '처음 자세' },
  { dur: 2.0, q: [-0.308, 0.06, -0.186, 1.658, 1.48], g: 1.2, label: '빨간 큐브: 큐브 위로' },
  { dur: 1.5, q: [-0.362, 0.138, 0.403, 1.03, 3.196], g: 1.2, label: '빨간 큐브: 내려가기' },
  { dur: 1.0, q: [-0.362, 0.138, 0.403, 1.03, 3.196], g: 0.1, label: '빨간 큐브: 집기' },
  { dur: 1.5, q: [-0.308, 0.06, -0.186, 1.658, 1.48], g: 0.1, label: '빨간 큐브: 들어 올리기' },
  { dur: 2.5, q: [-1.319, 0.043, -0.164, 1.658, 0.515], g: 0.1, label: '빨간 큐브: 쟁반 위로' },
  { dur: 1.5, q: [-1.376, 0.117, 0.19, 1.263, 2.229], g: 0.1, label: '빨간 큐브: 내려놓기' },
  { dur: 1.0, q: [-1.376, 0.117, 0.19, 1.263, 2.229], g: 1.2, label: '빨간 큐브: 놓기' },
  { dur: 1.5, q: [-1.319, 0.043, -0.164, 1.658, 0.515], g: 1.2, label: '빨간 큐브: 올라오기' },
  { dur: 2.0, q: [0.393, -0.08, -0.017, 1.658, 1.942], g: 1.2, label: '파란 큐브: 큐브 위로' },
  { dur: 1.5, q: [0.366, -0.05, 0.559, 1.062, 3.485], g: 1.2, label: '파란 큐브: 내려가기' },
  { dur: 1.0, q: [0.366, -0.05, 0.559, 1.062, 3.485], g: -0.1, label: '파란 큐브: 집기' },
  { dur: 1.5, q: [0.393, -0.08, -0.017, 1.658, 1.942], g: -0.1, label: '파란 큐브: 들어 올리기' },
  { dur: 2.5, q: [-1.187, 0.184, -0.35, 1.658, 0.446], g: -0.1, label: '파란 큐브: 쟁반 위로' },
  { dur: 1.5, q: [-1.236, 0.214, -0.015, 1.373, 1.967], g: -0.1, label: '파란 큐브: 내려놓기' },
  { dur: 1.0, q: [-1.236, 0.214, -0.015, 1.373, 1.967], g: 1.2, label: '파란 큐브: 놓기' },
  { dur: 1.5, q: [-1.187, 0.184, -0.35, 1.658, 0.446], g: 1.2, label: '파란 큐브: 올라오기' },
  { dur: 2.0, q: [0, -1.2, 1.2, 0.9, 0], g: 1.2, label: '처음 자세' },
  { dur: 3, q: [0, -1.2, 1.2, 0.9, 0], g: 0.3, label: '끝 — 처음 자세' }
];
const LOOP = false;
const J = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll', 'gripper'];
let prev = null, idx = -1, shown = -1;

function control(model, data, t) {
  const s = sim.plan(t, STEPS, LOOP);
  const tgt = s.q.concat([s.g]);
  if (s.index !== idx) {
    // 구간이 바뀌면 지금 명령을 출발 자세로
    prev = idx < 0 && model.nkey ? J.map((n) => model.key_ctrl[sim.act(n)]) : J.map((n) => sim.get(n));
    idx = s.index;
  }
  const k = sim.smooth(s.tt / (s.dur * (s.ramp ?? 0.6)));
  for (let i = 0; i < J.length; i++) sim.set(J[i], sim.lerp(prev[i], tgt[i], s.ramp === 1 ? s.k : k));
  if (s.label && s.index !== shown) { shown = s.index; sim.log(s.label + ' (t=' + t.toFixed(1) + 's)'); }
}
`,
  'so-arm101/wave': `// SO-ARM101 동작: 순서표(STEPS)의 관절 자세로 차례로 움직입니다.
// q = [shoulder_pan, shoulder_lift, elbow_flex, wrist_flex, wrist_roll] (rad), g = 그리퍼 (−0.17 닫힘 … 1.7 열림)
// 각 구간에서 앞 자세 → 이 자세로 ramp 비율(기본 0.6)만큼의 시간 동안 부드럽게 옮기고 나머지 시간은 머뭅니다.
// 자세 숫자는 TCP(그리퍼 끝) 목표 위치에서 IK 로 미리 풀어 둔 값입니다.
const STEPS = [
  { dur: 2, q: [0, -0.6, -0.4, -0.6, 0], g: 1.0, label: '손 들기' },
  { dur: 0.6, q: [0.35, -0.6, -0.4, -0.3, 0.6], g: 0.2, label: '흔들기' },
  { dur: 0.6, q: [-0.35, -0.6, -0.4, -0.9, -0.6], g: 1.0 },
  { dur: 0.6, q: [0.35, -0.6, -0.4, -0.3, 0.6], g: 1.0 },
  { dur: 0.6, q: [-0.35, -0.6, -0.4, -0.9, -0.6], g: 0.2 },
  { dur: 0.6, q: [0.35, -0.6, -0.4, -0.3, 0.6], g: 0.2 },
  { dur: 0.6, q: [-0.35, -0.6, -0.4, -0.9, -0.6], g: 1.0 },
  { dur: 0.6, q: [0.35, -0.6, -0.4, -0.3, 0.6], g: 1.0 },
  { dur: 0.6, q: [-0.35, -0.6, -0.4, -0.9, -0.6], g: 0.2 },
  { dur: 1.5, q: [0, -0.3, -0.2, -0.2, 0], g: 0.3, label: '인사' },
  { dur: 1.5, q: [0, 0.2, 0.3, 0.6, 0], g: 0.3 },
  { dur: 2, q: [0, -1.2, 1.2, 0.9, 0], g: 0.3, label: '처음 자세' },
  { dur: 1, q: [0, -1.2, 1.2, 0.9, 0], g: 0.3 }
];
const LOOP = true;
const J = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll', 'gripper'];
let prev = null, idx = -1, shown = -1;

function control(model, data, t) {
  const s = sim.plan(t, STEPS, LOOP);
  const tgt = s.q.concat([s.g]);
  if (s.index !== idx) {
    // 구간이 바뀌면 지금 명령을 출발 자세로
    prev = idx < 0 && model.nkey ? J.map((n) => model.key_ctrl[sim.act(n)]) : J.map((n) => sim.get(n));
    idx = s.index;
  }
  const k = sim.smooth(s.tt / (s.dur * (s.ramp ?? 0.6)));
  for (let i = 0; i < J.length; i++) sim.set(J[i], sim.lerp(prev[i], tgt[i], s.ramp === 1 ? s.k : k));
  if (s.label && s.index !== shown) { shown = s.index; sim.log(s.label + ' (t=' + t.toFixed(1) + 's)'); }
}
`,
  'so-arm101/circle': `// SO-ARM101 동작: 순서표(STEPS)의 관절 자세로 차례로 움직입니다.
// q = [shoulder_pan, shoulder_lift, elbow_flex, wrist_flex, wrist_roll] (rad), g = 그리퍼 (−0.17 닫힘 … 1.7 열림)
// 각 구간에서 앞 자세 → 이 자세로 ramp 비율(기본 0.6)만큼의 시간 동안 부드럽게 옮기고 나머지 시간은 머뭅니다.
// 자세 숫자는 TCP(그리퍼 끝) 목표 위치에서 IK 로 미리 풀어 둔 값입니다.
const STEPS = [
  { dur: 2, q: [0, 0.338, -0.342, 1.575, 0], g: 0.0, label: '원 시작점으로' },
  { dur: 0.25, q: [-0.102, 0.303, -0.291, 1.558, -0.102], g: 0.0, ramp: 1, label: '원 그리기 1/3' },
  { dur: 0.25, q: [-0.198, 0.205, -0.152, 1.518, -0.198], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.281, 0.06, 0.039, 1.472, -0.281], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.341, -0.118, 0.249, 1.44, -0.341], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.363, -0.318, 0.453, 1.435, -0.362], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.323, -0.52, 0.625, 1.466, -0.323], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.2, -0.684, 0.74, 1.515, -0.199], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0, -0.751, 0.78, 1.541, 0], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.199, -0.684, 0.74, 1.515, 0.199], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.323, -0.519, 0.624, 1.465, 0.323], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.363, -0.317, 0.452, 1.435, 0.362], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.341, -0.117, 0.248, 1.44, 0.341], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.281, 0.061, 0.038, 1.473, 0.281], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.198, 0.205, -0.153, 1.518, 0.198], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.102, 0.303, -0.291, 1.559, 0.102], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0, 0.338, -0.342, 1.575, 0], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.102, 0.303, -0.291, 1.558, -0.102], g: 0.0, ramp: 1, label: '원 그리기 2/3' },
  { dur: 0.25, q: [-0.198, 0.205, -0.152, 1.518, -0.198], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.281, 0.06, 0.039, 1.472, -0.281], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.341, -0.118, 0.249, 1.44, -0.341], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.363, -0.318, 0.453, 1.435, -0.362], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.323, -0.52, 0.625, 1.466, -0.323], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.2, -0.684, 0.74, 1.515, -0.199], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0, -0.751, 0.78, 1.541, 0], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.199, -0.684, 0.74, 1.515, 0.199], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.323, -0.519, 0.624, 1.465, 0.323], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.363, -0.317, 0.452, 1.435, 0.362], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.341, -0.117, 0.248, 1.44, 0.341], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.281, 0.061, 0.038, 1.473, 0.281], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.198, 0.205, -0.153, 1.518, 0.198], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.102, 0.303, -0.291, 1.559, 0.102], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0, 0.338, -0.342, 1.575, 0], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.102, 0.303, -0.291, 1.558, -0.102], g: 0.0, ramp: 1, label: '원 그리기 3/3' },
  { dur: 0.25, q: [-0.198, 0.205, -0.152, 1.518, -0.198], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.281, 0.06, 0.039, 1.472, -0.281], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.341, -0.118, 0.249, 1.44, -0.341], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.363, -0.318, 0.453, 1.435, -0.362], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.323, -0.52, 0.625, 1.466, -0.323], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [-0.2, -0.684, 0.74, 1.515, -0.199], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0, -0.751, 0.78, 1.541, 0], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.199, -0.684, 0.74, 1.515, 0.199], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.323, -0.519, 0.624, 1.465, 0.323], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.363, -0.317, 0.452, 1.435, 0.362], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.341, -0.117, 0.248, 1.44, 0.341], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.281, 0.061, 0.038, 1.473, 0.281], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.198, 0.205, -0.153, 1.518, 0.198], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0.102, 0.303, -0.291, 1.559, 0.102], g: 0.0, ramp: 1 },
  { dur: 0.25, q: [0, 0.338, -0.342, 1.575, 0], g: 0.0, ramp: 1 },
  { dur: 2, q: [0, -1.2, 1.2, 0.9, 0], g: 0.3, label: '처음 자세' }
];
const LOOP = true;
const J = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll', 'gripper'];
let prev = null, idx = -1, shown = -1;

function control(model, data, t) {
  const s = sim.plan(t, STEPS, LOOP);
  const tgt = s.q.concat([s.g]);
  if (s.index !== idx) {
    // 구간이 바뀌면 지금 명령을 출발 자세로
    prev = idx < 0 && model.nkey ? J.map((n) => model.key_ctrl[sim.act(n)]) : J.map((n) => sim.get(n));
    idx = s.index;
  }
  const k = sim.smooth(s.tt / (s.dur * (s.ramp ?? 0.6)));
  for (let i = 0; i < J.length; i++) sim.set(J[i], sim.lerp(prev[i], tgt[i], s.ramp === 1 ? s.k : k));
  if (s.label && s.index !== shown) { shown = s.index; sim.log(s.label + ' (t=' + t.toFixed(1) + 's)'); }
}
`,
  'so-arm101/poses': `// SO-ARM101 동작: 순서표(STEPS)의 관절 자세로 차례로 움직입니다.
// q = [shoulder_pan, shoulder_lift, elbow_flex, wrist_flex, wrist_roll] (rad), g = 그리퍼 (−0.17 닫힘 … 1.7 열림)
// 각 구간에서 앞 자세 → 이 자세로 ramp 비율(기본 0.6)만큼의 시간 동안 부드럽게 옮기고 나머지 시간은 머뭅니다.
// 자세 숫자는 TCP(그리퍼 끝) 목표 위치에서 IK 로 미리 풀어 둔 값입니다.
const STEPS = [
  { dur: 3, q: [0, -1.2, 1.2, 0.9, 0], g: 0.3, label: '처음 자세 (home)' },
  { dur: 3, q: [0, 0, 0, 0, 0], g: 0.3, label: '0 자세 (모든 관절 0)' },
  { dur: 3, q: [1.2, -0.4, 0.6, 0.6, 1], g: 1.2, label: '왼쪽' },
  { dur: 3, q: [-1.2, -0.4, 0.6, 0.6, -1], g: 1.2, label: '오른쪽' },
  { dur: 3, q: [0, -1.4, 0.2, 0.2, 0], g: 0.0, label: '위로 뻗기' },
  { dur: 3, q: [0, 0.6, 0.4, 1.2, 1.57], g: 1.0, label: '바닥 가까이' }
];
const LOOP = true;
const J = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll', 'gripper'];
let prev = null, idx = -1, shown = -1;

function control(model, data, t) {
  const s = sim.plan(t, STEPS, LOOP);
  const tgt = s.q.concat([s.g]);
  if (s.index !== idx) {
    // 구간이 바뀌면 지금 명령을 출발 자세로
    prev = idx < 0 && model.nkey ? J.map((n) => model.key_ctrl[sim.act(n)]) : J.map((n) => sim.get(n));
    idx = s.index;
  }
  const k = sim.smooth(s.tt / (s.dur * (s.ramp ?? 0.6)));
  for (let i = 0; i < J.length; i++) sim.set(J[i], sim.lerp(prev[i], tgt[i], s.ramp === 1 ? s.k : k));
  if (s.label && s.index !== shown) { shown = s.index; sim.log(s.label + ' (t=' + t.toFixed(1) + 's)'); }
}
`,
  'so-arm101/keys': `// SO-ARM101 키보드 조종 (3D 뷰를 한 번 클릭한 뒤 누르고 있기)
//   Q/A 몸통 회전(pan)   W/S 어깨   E/D 팔꿈치   R/F 손목 굽힘   T/G 손목 회전   Y/H 그리퍼 열기/닫기   Shift 빠르게   Space 처음 자세로
const J = ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll', 'gripper'];
const KEYS = [['q', 'a'], ['w', 's'], ['e', 'd'], ['r', 'f'], ['t', 'g'], ['y', 'h']];
const HOME = [0, -1.2, 1.2, 0.9, 0, 0.3];
let q = null, last = 0;

function control(model, data, t) {
  const dt = Math.max(0, t - last); last = t;
  if (!q) q = J.map((n) => (model.nkey ? model.key_ctrl[sim.act(n)] : 0));
  const rate = (sim.key('shift') ? 1.6 : 0.7) * dt;
  for (let i = 0; i < J.length; i++) {
    const [up, down] = KEYS[i];
    q[i] += ((sim.key(up) ? 1 : 0) - (sim.key(down) ? 1 : 0)) * rate;
    if (sim.key(' ')) q[i] += (HOME[i] - q[i]) * Math.min(1, 3 * dt);
    q[i] = sim.clamp(q[i], sim.lo(J[i]), sim.hi(J[i]));
    sim.set(J[i], q[i]);
  }
}
`,
};
// 오리 로봇: 같은 보행 엔진(RB[id], 자동 데모)에 순서표(PLAN)만 바꿔 여러 동작을 만든다
const duckPlan = (id: string, plan: string, loop = false, keyboard = false) => RB[id]
  .replace(/const PLAN = \[[\s\S]*?\n\];/, () => `const PLAN = [\n${plan}\n];`)
  .replace('const LOOP = true;', () => `const LOOP = ${loop};`)
  .replace('const KEYBOARD = false;', () => `const KEYBOARD = ${keyboard};`);
// robot-library-scripts>>





export const MOTION_SETS: MotionSet[] = [
  {
    assets: ['skydio-x2'], nu: 4, acts: ['thrust1', 'thrust4'],
    motions: [
      { id: 'demo', name: '자동 비행 데모', desc: '이륙 → 정지비행 → 사각형 → 원 → 8자 → 제자리 회전하며 상승 → 하강·착륙을 반복합니다. 키를 누르면 키보드 조종으로 바뀝니다.', keys: 'W/S 앞·뒤, A/D 왼쪽·오른쪽, Q/E 회전, R/V 상승·하강', code: DR },
      { id: 'hover', name: '이륙 후 정지비행', desc: '1.2 m 높이로 올라가 제자리에 떠 있으면서 천천히 주위를 둘러봅니다. Ctrl+드래그로 밀어 보면 제자리로 돌아옵니다.', code: drPlan("  ['goto', 3, 0, 0, 1.2, 0, '이륙'],\n  ['hold', 2, 0, '정지비행'],\n  ['goto', 8, 0, 0, 1.2, 1.57, '둘러보기'],\n  ['goto', 8, 0, 0, 1.2, -1.57, '둘러보기'],\n  ['goto', 6, 0, 0, 1.2, 0, '둘러보기'],\n  ['hold', 1000, 0, '정지비행'],", { loop: false }) },
      { id: 'square', name: '사각형 비행', desc: '한 변 1.5 m 사각형을 따라 날며 모서리마다 진행 방향으로 몸을 돌립니다.', code: drPlan("  ['goto', 3, 0, 0, 1.2, 0, '이륙'],\n  ['goto', 3, 1.5, 0, 1.2, 'path', '사각형 비행'],\n  ['goto', 3, 1.5, 1.5, 1.2, 'path', '사각형 비행'],\n  ['goto', 3, 0, 1.5, 1.2, 'path', '사각형 비행'],\n  ['goto', 3, 0, 0, 1.2, 'path', '사각형 비행'],\n  ['hold', 1, 'path', '사각형 비행'],") },
      { id: 'circle', name: '원 비행', desc: '반지름 1.2 m 원을 따라 진행 방향을 바라보며 계속 돕니다.', code: drPlan("  ['goto', 3, 0, 0, 1.2, 0, '이륙'],\n  ['circle', 9, -1.2, 0, 1, 'path', '원 비행'],\n  ['circle', 9, -1.2, 0, 1, 'path', '원 비행'],\n  ['circle', 9, -1.2, 0, 1, 'path', '원 비행'],\n  ['goto', 3, 0, 0, 0.3, 'path', '내려오기'],") },
      { id: 'eight', name: '8자 비행', desc: '가로 3 m · 세로 0.9 m 8자를 그리며 납니다.', code: drPlan("  ['goto', 3, 0, 0, 1.2, 0, '이륙'],\n  ['eight', 12, 1.5, 0.9, 1, 'path', '8자 비행'],\n  ['eight', 12, 1.5, 0.9, 1, 'path', '8자 비행'],\n  ['goto', 3, 0, 0, 0.3, 0, '내려오기'],") },
      { id: 'spiral', name: '나선 상승·하강', desc: '제자리에서 한 바퀴씩 돌면서 2.5 m 까지 올라갔다가 내려옵니다.', code: drPlan("  ['goto', 3, 0, 0, 1.0, 0, '이륙'],\n  ['goto', 8, 0, 0, 2.5, 6.283, '돌며 상승'],\n  ['hold', 1.5, '정지비행'],\n  ['goto', 8, 0, 0, 1.0, 0, '돌며 하강'],\n  ['hold', 1.5, '정지비행'],") },
      { id: 'wind', name: '바람 속 정지비행', desc: '2초마다 방향·세기가 바뀌는 옆바람(최대 2.5 N)을 맞습니다. 몸을 바람 쪽으로 기울여 버티고, 밀려나도 곧 제자리로 돌아옵니다.', code: drPlan("  ['goto', 3, 0, 0, 1.2, 0, '이륙'],\n  ['hold', 1000, 0, '바람 속 정지비행'],", { loop: false, gust: 2.5 }) },
      { id: 'land', name: '착륙', desc: '천천히 내려앉아 모터를 끕니다.', code: drPlan("  ['hold', 1, 0, '정지비행'],\n  ['land', 4, '착륙'],\n  ['hold', 1000, '착륙'],", { loop: false }) },
      { id: 'keys', name: '키보드 조종', desc: '3D 뷰를 한 번 클릭한 뒤 키보드로 조종합니다. Shift 를 누르면 빨라집니다.', keys: 'W/S 앞·뒤, A/D 왼쪽·오른쪽, Q/E 회전, R/V 상승·하강', code: drPlan("  ['hold', 1000, 0, '대기'],", { keyboard: true }) },
    ],
  },
  {
    assets: ['land-tortoise'], nu: 23, acts: ['a_fl_girdle_yaw', 'a_hr_hip_pro', 'a_neck_pitch'],
    motions: [
      { id: 'demo', name: '자동 데모', desc: '전진 → 왼쪽으로 돌기 → 전진 → 풀 뜯기 → 후진 → 오른쪽으로 돌기를 반복합니다. 키를 누르면 키보드 조종으로 바뀝니다.', keys: 'W/S 전진·후진, A/D 회전, E 풀 뜯기, Q 고개 들기', code: LT },
      { id: 'forward', name: '앞으로 걷기', desc: '한 다리씩 들며(무게 옮기기) 계속 앞으로 걷습니다 (방향 유지).', code: ltPlan("  [1000, 1, 0, 'walk', '전진'],") },
      { id: 'back', name: '뒤로 걷기', desc: '한 다리씩 들며 뒤로 걷습니다.', code: ltPlan("  [1000, -1, 0, 'walk', '후진'],") },
      { id: 'turn-left', name: '왼쪽으로 돌기', desc: '제자리에서 왼쪽으로 돕니다.', code: ltPlan("  [1000, 0, 1, 'walk', '왼쪽으로 돌기'],") },
      { id: 'turn-right', name: '오른쪽으로 돌기', desc: '제자리에서 오른쪽으로 돕니다.', code: ltPlan("  [1000, 0, -1, 'walk', '오른쪽으로 돌기'],") },
      { id: 'circle', name: '원 그리며 걷기', desc: '전진하면서 왼쪽으로 천천히 돌아 큰 원을 그립니다.', code: ltPlan("  [1000, 1, 0.5, 'walk', '원 그리기'],") },
      { id: 'graze', name: '풀 뜯기', desc: '서서 고개를 숙이고 풀을 뜯다가, 고개를 들어 두리번거립니다.', code: ltPlan("  [6, 0, 0, 'graze', '풀 뜯기'],\n  [4, 0, 0, 'up', '두리번']") },
      { id: 'keys', name: '키보드 조종', desc: '3D 뷰를 한 번 클릭한 뒤 키보드로 조종합니다.', keys: 'W/S 전진·후진, A/D 회전, E 풀 뜯기, Q 고개 들기', code: ltPlan("  [1000, 0, 0, 'walk', '대기'],", true) },
    ],
  },
  {
    assets: ['robot-tortoise', 'robot-tortoise-skin'], nu: 15, acts: ['front_l_yaw_act', 'neck_extend_act'],
    motions: [
      { id: 'walk', name: '걷기', desc: '한 번에 한 다리씩 드는 측면 순서 걸음으로 천천히 걷습니다.', code: L.tortoise.code },
      { id: 'back', name: '뒤로 걷기', desc: '같은 걸음을 거꾸로 해서 뒤로 걷습니다.', code: L.tortoise_back.code },
      { id: 'turn', name: '제자리 회전', desc: '좌우 다리를 반대로 저어 제자리에서 돕니다.', code: L.tortoise_turn.code },
      { id: 'curve', name: '원 그리며 걷기', desc: '좌우 보폭을 다르게 해서 원을 그리며 걷습니다.', code: L.tortoise_curve.code },
      { id: 'trot', name: '빠른 걸음 (대각)', desc: '대각선 두 다리씩 함께 드는 빠른 걸음입니다.', code: L.tortoise_trot.code },
      { id: 'hide', name: '숨었다가 다시 걷기', desc: '걷다가 다리와 목을 움츠려 등껍질에 숨고, 다시 나와 걷습니다.', code: L.tortoise_hide.code },
      { id: 'patrol', name: '순찰 미션', desc: '걷기·회전·두리번거리기를 섞은 순찰 순서표를 실행합니다.', code: L.tortoise_patrol.code },
    ],
  },
  {
    assets: ['tortoise-tracked'], nu: 17, acts: ['front_l_yaw_act', 'left_drive', 'right_drive'],
    motions: [
      { id: 'patrol', name: '순찰 미션', desc: '배 아래 궤도로 이동하며 다리로 걷는 흉내를 냅니다.', code: L.tt_patrol.code },
      { id: 'keys', name: '키보드 조종', desc: '3D 뷰를 한 번 클릭한 뒤 키보드로 조종합니다.', keys: 'W/S 전진·후진, A/D 회전, Shift 빠르게', code: L.tt_keys.code },
    ],
  },
  {
    assets: ['tracked-drive', 'tracked-drive-skin'], nu: 2, acts: ['left_drive', 'right_drive'],
    motions: [
      { id: 'tour', name: '코스 주행', desc: '직진 → 턱 넘기 → 제자리 회전 → 크게 돌기 → 후진 순서로 달립니다.', code: L.tracked.code },
      { id: 'keys', name: '키보드 조종', desc: '3D 뷰를 한 번 클릭한 뒤 키보드로 조종합니다.', keys: 'W/S 전진·후진, A/D 회전, Shift 빠르게', code: L.track_keys.code },
      { id: 'waypoints', name: '웨이포인트 따라가기', desc: '지정한 지점들을 차례로 찾아갑니다 (위치·방향 피드백).', code: L.track_waypoints.code },
      { id: 'heading', name: '직진 유지 (자이로 보정)', desc: '자이로로 방향 오차를 보정해 곧게 달립니다.', code: L.track_heading.code },
      { id: 'cruise', name: '정속 주행 (속도 PI)', desc: '경사·턱에서도 속도를 일정하게 유지합니다.', code: L.track_cruise.code },
      { id: 'slalom', name: '슬라럼', desc: '좌우로 굽이치며 달립니다.', code: L.track_slalom.code },
    ],
  },
  {
    assets: ['primitives-showcase'], nu: 0, acts: [],
    motions: [{ id: 'toss', name: '던져 올리기', desc: '4초마다 모든 물체를 위로 던져 올립니다. 모양마다 구르는 방식이 다릅니다.', code: M.toss }],
  },
  {
    assets: ['bouncing-balls'], nu: 0, acts: [],
    motions: [{ id: 'redrop', name: '다시 떨어뜨리기', desc: '5초마다 공을 처음 높이로 되돌려 다시 떨어뜨리고, 튄 최고 높이를 기록합니다.', code: M.redrop }],
  },
  {
    assets: ['friction-ramp'], nu: 1, acts: ['ramp_angle'],
    motions: [
      { id: 'slow', name: '천천히 기울이기 (마찰 계수 측정)', desc: '경사를 조금씩 올리며 상자마다 미끄러지기 시작하는 각도와 μ ≈ tanθ 를 기록합니다.', code: M.rampSlow },
      { id: 'swing', name: '올렸다 내리기', desc: '경사를 0 ~ 35° 로 천천히 반복해서 움직입니다.', code: M.rampSwing },
      { id: 'step', name: '한 번에 30°', desc: '경사를 단번에 30°로 올립니다.', code: M.rampStep },
    ],
  },
  {
    assets: ['materials-showcase'], nu: 1, acts: ['turntable_speed'],
    motions: [
      { id: 'slow', name: '천천히 돌리기', desc: '턴테이블을 일정한 속도로 천천히 돌려 재질을 여러 방향에서 봅니다.', code: M.turnSlow },
      { id: 'swing', name: '왕복 회전', desc: '좌우로 번갈아 돌립니다.', code: M.turnSwing },
      { id: 'ramp', name: '점점 빠르게', desc: '점점 빠르게 돌리다가 멈춥니다.', code: M.turnRamp },
    ],
  },
  {
    assets: ['simple-pendulum'], nu: 1, acts: ['torque'],
    motions: [
      { id: 'big', name: '크게 흔들기 (120°)', desc: '작은 토크(최대 3 N·m)로 에너지를 모아 진폭 120°까지 키우고 유지합니다.', code: M.pendBig },
      { id: 'damp', name: '빨리 멈추기 (능동 감쇠)', desc: '속도에 반대되는 토크를 줘서 흔들림을 빠르게 없앱니다.', code: M.pendDamp },
      { id: 'keep', name: '진폭 30° 유지', desc: '에너지를 조절해 같은 크기로 계속 흔들리게 합니다.', code: M.pendKeep },
    ],
  },
  {
    assets: ['double-pendulum'], nu: 2, acts: ['shoulder_torque', 'elbow_torque'],
    motions: [
      { id: 'resonance', name: '공진으로 흔들기 (혼돈)', desc: '고유 진동수 근처로 흔들어 크게 진동시키고, 놓아서 혼돈 운동을 관찰합니다.', code: M.dpResonance },
      { id: 'hold', name: '아래로 멈추기 (PD)', desc: '두 관절을 PD 제어로 아래 정지 자세로 모읍니다.', code: M.dpHold },
      { id: 'wave', name: '손 흔들기', desc: '두 관절이 서로 다른 주기로 부드럽게 움직입니다.', code: M.dpWave },
    ],
  },
  {
    assets: ['cart-pole'], nu: 1, acts: ['cart_force'],
    motions: [
      { id: 'balance', name: '균형 잡기 (LQR)', desc: '카트를 움직여 막대를 똑바로 세운 채로 유지합니다.', code: M.cpBalance },
      { id: 'move', name: '균형 잡고 이동', desc: '막대를 세운 채 카트를 목표 위치로 차례로 옮깁니다.', code: M.cpMove },
      { id: 'swingup', name: '흔들어 올리기 + 균형', desc: '매달린 막대를 카트로 흔들어 올린 뒤 균형을 잡습니다.', code: M.cpSwingUp },
    ],
  },
  {
    assets: ['four-bar-linkage'], nu: 1, acts: ['crank_speed'],
    motions: [
      { id: 'const', name: '일정 속도 회전', desc: '크랭크를 일정 속도로 돌려 로커의 왕복 운동과 커플러 곡선을 봅니다.', code: M.velConst('crank_speed', 2) },
      { id: 'ramp', name: '가속 · 감속', desc: '점점 빠르게 돌렸다가 다시 멈춥니다.', code: M.velRamp('crank_speed', 7) },
      { id: 'reverse', name: '정방향 ↔ 역방향', desc: '3초마다 방향을 바꿉니다.', code: M.velReverse('crank_speed', 3) },
    ],
  },
  {
    assets: ['slider-crank'], nu: 1, acts: ['crank_speed'],
    motions: [
      { id: 'const', name: '일정 속도 회전', desc: '크랭크를 일정 속도로 돌려 피스톤 왕복 운동을 봅니다.', code: M.velConst('crank_speed', 3) },
      { id: 'ramp', name: '가속 · 감속', desc: '엔진 회전수를 올렸다 내리듯 가속·감속합니다.', code: M.velRamp('crank_speed', 9) },
      { id: 'reverse', name: '정방향 ↔ 역방향', desc: '3초마다 방향을 바꿉니다.', code: M.velReverse('crank_speed', 4) },
    ],
  },
  {
    assets: ['gear-train'], nu: 1, acts: ['input_speed'],
    motions: [
      { id: 'const', name: '일정 속도 회전', desc: '입력축을 일정 속도로 돌려 기어비에 따른 출력 속도를 봅니다.', code: M.velConst('input_speed', 2) },
      { id: 'ramp', name: '가속 · 감속', desc: '입력 속도를 천천히 올렸다 내립니다.', code: M.velRamp('input_speed', 4) },
      { id: 'reverse', name: '정방향 ↔ 역방향', desc: '3초마다 방향을 바꿉니다.', code: M.velReverse('input_speed', 3) },
    ],
  },
  {
    assets: ['newtons-cradle'], nu: 1, acts: ['kick_first'],
    motions: [
      { id: 'one', name: '공 1개 들어 놓기', desc: '왼쪽 공 1개를 들었다 놓습니다. 반대쪽 1개가 튀어 나갑니다.', code: M.ncLift(1) },
      { id: 'two', name: '공 2개 들어 놓기', desc: '왼쪽 공 2개를 들었다 놓습니다. 반대쪽 2개가 튀어 나갑니다.', code: M.ncLift(2) },
      { id: 'three', name: '공 3개 들어 놓기', desc: '왼쪽 공 3개를 들었다 놓습니다.', code: M.ncLift(3) },
      { id: 'keep', name: '계속 흔들기', desc: '첫 공이 돌아올 때마다 살짝 밀어 진동을 유지합니다.', code: M.ncKeep },
    ],
  },
  {
    assets: ['spring-damper'], nu: 3, acts: ['push_under', 'push_critical', 'push_over'],
    motions: [
      { id: 'impulse', name: '동시에 치기 (충격 응답)', desc: '세 상자를 같은 힘으로 짧게 쳐서 감쇠에 따른 차이를 비교합니다.', code: M.sdImpulse },
      { id: 'step', name: '누르고 놓기 (계단 응답)', desc: '일정한 힘으로 눌렀다가 놓습니다.', code: M.sdStep },
      { id: 'sweep', name: '주파수 스윕 (공진)', desc: '흔드는 주파수를 천천히 올려 공진을 관찰합니다.', code: M.sdSweep },
    ],
  },
  {
    assets: ['pulley-tendon'], nu: 1, acts: ['lift_light_mass'],
    motions: [
      { id: 'lift', name: '끌어올렸다 놓기', desc: '가벼운 추를 끌어올렸다가 놓기를 반복합니다.', code: M.plLift },
      { id: 'hold', name: '높이 유지 (PD)', desc: '가벼운 추를 원하는 높이에 멈춰 세웁니다.', code: M.plHold },
    ],
  },
  {
    assets: ['planar-arm-2link'], nu: 2, acts: ['shoulder_pos', 'elbow_pos'],
    motions: [
      { id: 'circle', name: '원 그리기 (IK)', desc: '역기구학으로 손끝이 원을 그리게 합니다.', code: M.armCircle },
      { id: 'eight', name: '8자 그리기', desc: '손끝으로 8자 곡선을 그립니다.', code: M.armEight },
      { id: 'reach', name: '목표점 가리키기', desc: '네 목표점을 차례로 가리킵니다.', code: M.armReach },
    ],
  },
  {
    assets: ['diff-drive-robot'], nu: 2, acts: ['left_speed', 'right_speed'],
    motions: [
      { id: 'square', name: '정사각형 주행', desc: '한 변 1 m 정사각형을 그리며 달립니다 (위치·방향 피드백).', code: M.ddSquare },
      { id: 'eight', name: '8자 주행', desc: '왼쪽 원과 오른쪽 원을 번갈아 그립니다.', code: M.ddEight },
      { id: 'push', name: '장애물 밀어내기', desc: '상자들을 차례로 찾아가 밀어 냅니다.', code: M.ddPush },
      { id: 'keys', name: '키보드 운전', desc: '3D 뷰를 한 번 클릭한 뒤 키보드로 운전합니다.', keys: 'W/S 전진·후진, A/D 회전, Shift 빠르게', code: M.ddKeys },
    ],
  },
  {
    assets: ['quadruped'], nu: 8, acts: ['front_left_hip_pos', 'back_right_knee_pos'],
    motions: [
      { id: 'trot', name: '앞으로 걷기 (트롯)', desc: '대각선 두 다리씩 함께 움직여 앞으로 걷습니다.', code: M.quadGait(1, 0, '앞으로 걷습니다.') },
      { id: 'back', name: '뒤로 걷기', desc: '같은 걸음으로 뒤로 걷습니다.', code: M.quadGait(-1, 0, '뒤로 걷습니다.') },
      { id: 'turn', name: '제자리 회전', desc: '모든 다리를 같은 방향으로 저어 제자리에서 왼쪽으로 돕니다.', code: M.quadGait(0, 0.4, '제자리에서 왼쪽으로 돕니다.') },
      { id: 'circle', name: '원 그리며 걷기', desc: '앞으로 걸으면서 천천히 왼쪽으로 돕니다.', code: M.quadGait(1, 0.25, '앞으로 걸으면서 왼쪽으로 돌아 원을 그립니다.') },
      { id: 'keys', name: '키보드 조종', desc: '3D 뷰를 한 번 클릭한 뒤 키보드로 조종합니다.', keys: 'W/S 전진·후진, A/D 회전', code: M.quadKeys },
      { id: 'sit', name: '앉았다 일어서기', desc: '무릎을 굽혔다 펴며 몸을 낮췄다 올립니다.', code: M.quadSit },
      { id: 'wave', name: '다리 들어 인사', desc: '한 다리씩 차례로 들어 흔듭니다.', code: M.quadWave },
    ],
  },
  {
    assets: ['planar-biped'], nu: 6, acts: ['left_hip_pos', 'right_ankle_pos'],
    motions: [
      { id: 'squat', name: '스쿼트', desc: '발바닥을 평평하게 유지하며 앉았다 일어섭니다.', code: M.bipSquat },
      { id: 'bow', name: '인사하기', desc: '몸통을 앞으로 숙였다 폅니다. 발목으로 균형을 잡습니다.', code: M.bipBow },
    ],
  },
  {
    assets: ['arm-6dof-gripper'], nu: 7, acts: ['base_yaw', 'shoulder', 'wrist_roll', 'gripper'],
    motions: [
      { id: 'stack', name: '블록 쌓기', desc: '빨강 블록을 초록 위에, 파랑 블록을 빨강 위에 쌓습니다 (역기구학).', code: M.armPick("[['red_block', 'green_block'], ['blue_block', 'red_block']]", '블록 쌓기: 빨강을 초록 위에, 파랑을 빨강 위에 쌓습니다.') },
      { id: 'move', name: '블록 옮겨 놓기', desc: '세 블록을 테이블의 다른 자리로 하나씩 옮깁니다.', code: M.armPick("[['red_block', [0.36, -0.18, 0.225]], ['green_block', [0.54, -0.18, 0.225]], ['blue_block', [0.36, 0.18, 0.225]]]", '세 블록을 테이블의 다른 자리로 하나씩 옮깁니다.') },
      { id: 'tour', name: '관절 둘러보기', desc: '관절을 하나씩 차례로 움직여 각 관절의 회전축을 보여 줍니다.', code: M.armTour },
    ],
  },
  {
    assets: ['parallel-gripper'], nu: 4, acts: ['move_x', 'move_y', 'move_z', 'grip'],
    motions: [
      { id: 'pick', name: '집어서 쟁반에 옮기기', desc: '큐브와 캔을 차례로 집어 쟁반 위에 내려놓습니다.', code: M.gripPick },
      { id: 'scan', name: '지그재그 훑기', desc: '작업 영역 전체를 지그재그로 훑습니다.', code: M.gripScan },
      { id: 'clap', name: '집게 열고 닫기', desc: '제자리에서 집게를 열고 닫습니다.', code: M.gripClap },
    ],
  },
  {
    assets: ['box-pyramid'], nu: 1, acts: ['swing_torque'],
    motions: [
      { id: 'rebuild', name: '다시 쌓고 부수기', desc: '10초마다 피라미드를 다시 쌓고 철거 공을 다시 놓습니다.', code: M.wbRebuild },
      { id: 'pump', name: '공진으로 크게 휘두르기', desc: '속도 방향으로 토크를 줘서 점점 크게 휘두릅니다.', code: M.wbPump },
      { id: 'hold', name: '들어 올렸다 놓기', desc: '공을 들어 올려 붙잡았다가 놓기를 반복합니다.', code: M.wbHold },
    ],
  },
  {
    assets: ['ball-pit'], nu: 1, acts: ['stir_speed'],
    motions: [
      { id: 'stir', name: '젓기', desc: '막대를 일정한 속도로 돌려 공을 젓습니다.', code: M.bpStir },
      { id: 'alt', name: '방향 바꿔 젓기', desc: '3초마다 젓는 방향을 바꿉니다.', code: M.bpAlt },
      { id: 'ramp', name: '점점 빠르게', desc: '천천히 시작해 최대 속도까지 올렸다가 멈춥니다.', code: M.bpRamp },
    ],
  },
  {
    assets: ['domino-chain'], nu: 1, acts: ['push'],
    motions: [
      { id: 'push', name: '밀기 + 시간 재기', desc: '첫 도미노를 밀고 마지막 도미노가 쓰러지기까지의 시간을 잽니다.', code: M.domPush },
      { id: 'slow', name: '천천히 밀기', desc: '아주 천천히 밀어 넘깁니다.', code: M.domSlow },
    ],
  },
  {
    assets: ['rope-chain'], nu: 1, acts: ['shake_position'],
    motions: [
      { id: 'slow', name: '천천히 흔들기', desc: '로프 위쪽 끝을 천천히 좌우로 흔듭니다.', code: M.ropeSlow },
      { id: 'wave', name: '파동 만들기', desc: '빠르게 작게 흔들어 로프를 따라 내려가는 파동을 만듭니다.', code: M.ropeWave },
      { id: 'snap', name: '채찍질', desc: '한쪽으로 휙 옮겼다가 되돌아옵니다.', code: M.ropeSnap },
    ],
  },
  {
    assets: ['cloth-flex'], nu: 1, acts: ['lift_ball'],
    motions: [
      { id: 'lift', name: '공 올렸다 내리기', desc: '천 아래의 공을 천천히 올렸다 내립니다.', code: M.clothLift },
      { id: 'poke', name: '튕기기', desc: '공을 빠르게 밀어 올려 천을 튕깁니다.', code: M.clothPoke },
    ],
  },
  {
    assets: ['wind-viscosity'], nu: 1, acts: ['winch_lift'],
    motions: [
      { id: 'gust', name: '돌풍 (바람 바꾸기)', desc: '스크립트로 바람 세기와 방향을 바꿔 돌풍을 만듭니다.', code: M.windGust },
      { id: 'winch', name: '윈치 오르내리기', desc: '매달린 물체를 천천히 올렸다 내립니다.', code: M.windWinch },
    ],
  },
  {
    assets: ['spinning-top'], nu: 1, acts: ['rotor_motor'],
    motions: [
      { id: 'spin', name: '로터 가속', desc: '짐벌 안의 로터를 최대 토크로 가속합니다.', code: M.topSpin },
      { id: 'brake', name: '가속 ↔ 브레이크', desc: '5초 가속, 5초 브레이크를 반복합니다.', code: M.topBrake },
    ],
  },
  {
    assets: ['hfield-terrain', 'obstacle-course'], nu: 2, acts: ['rover_left_speed', 'rover_right_speed'],
    motions: [
      { id: 'go', name: '직진', desc: '앞으로 계속 달립니다.', code: M.roverGo },
      { id: 'zigzag', name: '지그재그', desc: '좌우로 굽이치며 달립니다.', code: M.roverZig },
      { id: 'keys', name: '키보드 운전', desc: '3D 뷰를 한 번 클릭한 뒤 키보드로 운전합니다.', keys: 'W/S 전진·후진, A/D 회전, Shift 빠르게', code: M.roverKeys },
    ],
  },
  {
    assets: ['table-room'], nu: 2, acts: ['open_drawer', 'open_door'],
    motions: [
      { id: 'both', name: '문 열고 서랍 열기', desc: '문 열기 → 서랍 열기 → 서랍 닫기 → 문 닫기를 반복합니다.', code: M.roomBoth },
      { id: 'drawer', name: '서랍 열고 닫기', desc: '서랍을 천천히 열었다 닫습니다.', code: M.roomDrawer },
      { id: 'door', name: '문 열고 닫기', desc: '문을 열었다 닫습니다.', code: M.roomDoor },
    ],
  },
  // <<robot-library-sets
  {
    assets: ['microduck'], nu: 14, acts: ['left_hip_yaw', 'left_hip_roll', 'left_hip_pitch', 'left_knee', 'left_ankle', 'neck_pitch', 'head_pitch', 'head_yaw', 'head_roll', 'right_hip_yaw', 'right_hip_roll', 'right_hip_pitch', 'right_knee', 'right_ankle'],
    motions: [
      { id: 'demo', name: '자동 데모', desc: '서기 → 둘러보기 → 끄덕이기 → 앉았다 일어서기 → 좌우 흔들기 → 제자리 걸음 → 걷기 → 좌·우로 돌며 걷기를 반복합니다.', code: RB['microduck'] },
      { id: 'walk', name: '앞으로 걷기', desc: '몸통을 좌우로 흔들어 체중을 옮기며 발을 번갈아 들고 앞으로 걷습니다. 몸통 방향(yaw)을 재서 엉덩이 yaw 로 곧게 걷도록 붙잡습니다.', code: duckPlan('microduck', `  { dur: 2, act: 'stand', label: '서기' },
  { dur: 1000, act: 'walk', v: 1, label: '앞으로 걷기' },`, false) },
      { id: 'turn', name: '제자리 돌기', desc: '걸음을 걸으며 엉덩이 yaw 로 방향을 틀어 왼쪽으로, 다시 오른쪽으로 제자리에서 돕니다.', code: duckPlan('microduck', `  { dur: 2, act: 'stand', label: '서기' },
  { dur: 16, act: 'walk', v: 0, turn: 1, label: '왼쪽으로 제자리 돌기' },
  { dur: 16, act: 'walk', v: 0, turn: -1, label: '오른쪽으로 제자리 돌기' },`, true) },
      { id: 'back', name: '앞뒤로 걷기', desc: '앞으로 걷다가 작은 보폭으로 뒤로 걷기를 반복합니다.', code: duckPlan('microduck', `  { dur: 2, act: 'stand', label: '서기' },
  { dur: 10, act: 'walk', v: 1, label: '앞으로' },
  { dur: 10, act: 'walk', v: -0.4, label: '뒤로' },`, true) },
      { id: 'step', name: '제자리 걸음', desc: '앞으로 나아가지 않고 발만 번갈아 듭니다.', code: duckPlan('microduck', `  { dur: 2, act: 'stand', label: '서기' },
  { dur: 1000, act: 'step', label: '제자리 걸음' },`, false) },
      { id: 'squat', name: '앉았다 일어서기', desc: '두 발을 바닥에 둔 채 무릎을 굽혀 몸을 낮췄다가 일어섭니다 (발 위치 → 관절 각 표로 발바닥을 수평으로 유지).', code: duckPlan('microduck', `  { dur: 1000, act: 'squat', label: '앉았다 일어서기' },`, false) },
      { id: 'sway', name: '좌우 체중 이동', desc: '엉덩이 roll 로 몸통을 좌우로 옮깁니다. 걷기의 첫 단계입니다.', code: duckPlan('microduck', `  { dur: 1000, act: 'sway', label: '좌우 체중 이동' },`, false) },
      { id: 'look', name: '둘러보기', desc: '목과 머리를 좌우·위아래로 움직이며 주위를 둘러봅니다.', code: duckPlan('microduck', `  { dur: 1000, act: 'look', label: '둘러보기' },`, false) },
      { id: 'nod', name: '끄덕이기·갸웃', desc: '고개를 끄덕이고 갸웃거립니다.', code: duckPlan('microduck', `  { dur: 1000, act: 'nod', label: '끄덕이기·갸웃' },`, false) },
      { id: 'stand', name: '서 있기', desc: '기본 자세로 서 있습니다. Ctrl+드래그로 몸통을 밀어 보세요.', code: duckPlan('microduck', `  { dur: 1000, act: 'stand', label: '서 있기' },`, false) },
      { id: 'keys', name: '키보드 조종', desc: '3D 뷰를 한 번 클릭한 뒤 키보드로 걷게 합니다.', keys: 'W/S 앞·뒤로 걷기, A/D 왼쪽·오른쪽으로 돌기, I/K 고개 들기·숙이기, J/L 고개 좌우, Space 앉기', code: duckPlan('microduck', `  { dur: 1000, act: 'stand' },`, false, true) },
    ],
  },
  {
    assets: ['xgoduck'], nu: 14, acts: ['left_hip_yaw', 'left_hip_roll', 'left_hip_pitch', 'left_knee', 'left_ankle', 'neck_pitch', 'head_pitch', 'head_yaw', 'head_roll', 'right_hip_yaw', 'right_hip_roll', 'right_hip_pitch', 'right_knee', 'right_ankle'],
    motions: [
      { id: 'demo', name: '자동 데모', desc: '서기 → 둘러보기 → 끄덕이기 → 앉았다 일어서기 → 좌우 흔들기 → 제자리 걸음 → 걷기 → 좌·우로 돌며 걷기를 반복합니다.', code: RB['xgoduck'] },
      { id: 'walk', name: '앞으로 걷기', desc: '몸통을 좌우로 흔들어 체중을 옮기며 발을 번갈아 들고 앞으로 걷습니다. 몸통 방향(yaw)을 재서 엉덩이 yaw 로 곧게 걷도록 붙잡습니다.', code: duckPlan('xgoduck', `  { dur: 2, act: 'stand', label: '서기' },
  { dur: 1000, act: 'walk', v: 1, label: '앞으로 걷기' },`, false) },
      { id: 'turn', name: '제자리 돌기', desc: '걸음을 걸으며 엉덩이 yaw 로 방향을 틀어 왼쪽으로, 다시 오른쪽으로 제자리에서 돕니다.', code: duckPlan('xgoduck', `  { dur: 2, act: 'stand', label: '서기' },
  { dur: 16, act: 'walk', v: 0, turn: 1, label: '왼쪽으로 제자리 돌기' },
  { dur: 16, act: 'walk', v: 0, turn: -1, label: '오른쪽으로 제자리 돌기' },`, true) },
      { id: 'back', name: '앞뒤로 걷기', desc: '앞으로 걷다가 작은 보폭으로 뒤로 걷기를 반복합니다.', code: duckPlan('xgoduck', `  { dur: 2, act: 'stand', label: '서기' },
  { dur: 10, act: 'walk', v: 1, label: '앞으로' },
  { dur: 10, act: 'walk', v: -0.4, label: '뒤로' },`, true) },
      { id: 'step', name: '제자리 걸음', desc: '앞으로 나아가지 않고 발만 번갈아 듭니다.', code: duckPlan('xgoduck', `  { dur: 2, act: 'stand', label: '서기' },
  { dur: 1000, act: 'step', label: '제자리 걸음' },`, false) },
      { id: 'squat', name: '앉았다 일어서기', desc: '두 발을 바닥에 둔 채 무릎을 굽혀 몸을 낮췄다가 일어섭니다 (발 위치 → 관절 각 표로 발바닥을 수평으로 유지).', code: duckPlan('xgoduck', `  { dur: 1000, act: 'squat', label: '앉았다 일어서기' },`, false) },
      { id: 'sway', name: '좌우 체중 이동', desc: '엉덩이 roll 로 몸통을 좌우로 옮깁니다. 걷기의 첫 단계입니다.', code: duckPlan('xgoduck', `  { dur: 1000, act: 'sway', label: '좌우 체중 이동' },`, false) },
      { id: 'look', name: '둘러보기', desc: '목과 머리를 좌우·위아래로 움직이며 주위를 둘러봅니다.', code: duckPlan('xgoduck', `  { dur: 1000, act: 'look', label: '둘러보기' },`, false) },
      { id: 'nod', name: '끄덕이기·갸웃', desc: '고개를 끄덕이고 갸웃거립니다.', code: duckPlan('xgoduck', `  { dur: 1000, act: 'nod', label: '끄덕이기·갸웃' },`, false) },
      { id: 'stand', name: '서 있기', desc: '기본 자세로 서 있습니다. Ctrl+드래그로 몸통을 밀어 보세요.', code: duckPlan('xgoduck', `  { dur: 1000, act: 'stand', label: '서 있기' },`, false) },
      { id: 'keys', name: '키보드 조종', desc: '3D 뷰를 한 번 클릭한 뒤 키보드로 걷게 합니다.', keys: 'W/S 앞·뒤로 걷기, A/D 왼쪽·오른쪽으로 돌기, I/K 고개 들기·숙이기, J/L 고개 좌우, Space 앉기', code: duckPlan('xgoduck', `  { dur: 1000, act: 'stand' },`, false, true) },
    ],
  },
  {
    assets: ['wonderduck'], nu: 14, acts: ['left_hip_yaw', 'left_hip_roll', 'left_hip_pitch', 'left_knee', 'left_ankle', 'neck_pitch', 'head_pitch', 'head_yaw', 'head_roll', 'right_hip_yaw', 'right_hip_roll', 'right_hip_pitch', 'right_knee', 'right_ankle'],
    motions: [
      { id: 'demo', name: '자동 데모', desc: '서기 → 둘러보기 → 끄덕이기 → 앉았다 일어서기 → 좌우 흔들기 → 제자리 걸음 → 걷기 → 좌·우로 돌며 걷기를 반복합니다.', code: RB['wonderduck'] },
      { id: 'walk', name: '앞으로 걷기', desc: '몸통을 좌우로 흔들어 체중을 옮기며 발을 번갈아 들고 앞으로 걷습니다. 몸통 방향(yaw)을 재서 엉덩이 yaw 로 곧게 걷도록 붙잡습니다.', code: duckPlan('wonderduck', `  { dur: 2, act: 'stand', label: '서기' },
  { dur: 1000, act: 'walk', v: 1, label: '앞으로 걷기' },`, false) },
      { id: 'turn', name: '제자리 돌기', desc: '걸음을 걸으며 엉덩이 yaw 로 방향을 틀어 왼쪽으로, 다시 오른쪽으로 제자리에서 돕니다.', code: duckPlan('wonderduck', `  { dur: 2, act: 'stand', label: '서기' },
  { dur: 16, act: 'walk', v: 0, turn: 1, label: '왼쪽으로 제자리 돌기' },
  { dur: 16, act: 'walk', v: 0, turn: -1, label: '오른쪽으로 제자리 돌기' },`, true) },
      { id: 'back', name: '앞뒤로 걷기', desc: '앞으로 걷다가 작은 보폭으로 뒤로 걷기를 반복합니다.', code: duckPlan('wonderduck', `  { dur: 2, act: 'stand', label: '서기' },
  { dur: 10, act: 'walk', v: 1, label: '앞으로' },
  { dur: 10, act: 'walk', v: -0.4, label: '뒤로' },`, true) },
      { id: 'step', name: '제자리 걸음', desc: '앞으로 나아가지 않고 발만 번갈아 듭니다.', code: duckPlan('wonderduck', `  { dur: 2, act: 'stand', label: '서기' },
  { dur: 1000, act: 'step', label: '제자리 걸음' },`, false) },
      { id: 'squat', name: '앉았다 일어서기', desc: '두 발을 바닥에 둔 채 무릎을 굽혀 몸을 낮췄다가 일어섭니다 (발 위치 → 관절 각 표로 발바닥을 수평으로 유지).', code: duckPlan('wonderduck', `  { dur: 1000, act: 'squat', label: '앉았다 일어서기' },`, false) },
      { id: 'sway', name: '좌우 체중 이동', desc: '엉덩이 roll 로 몸통을 좌우로 옮깁니다. 걷기의 첫 단계입니다.', code: duckPlan('wonderduck', `  { dur: 1000, act: 'sway', label: '좌우 체중 이동' },`, false) },
      { id: 'look', name: '둘러보기', desc: '목과 머리를 좌우·위아래로 움직이며 주위를 둘러봅니다.', code: duckPlan('wonderduck', `  { dur: 1000, act: 'look', label: '둘러보기' },`, false) },
      { id: 'nod', name: '끄덕이기·갸웃', desc: '고개를 끄덕이고 갸웃거립니다.', code: duckPlan('wonderduck', `  { dur: 1000, act: 'nod', label: '끄덕이기·갸웃' },`, false) },
      { id: 'stand', name: '서 있기', desc: '기본 자세로 서 있습니다. Ctrl+드래그로 몸통을 밀어 보세요.', code: duckPlan('wonderduck', `  { dur: 1000, act: 'stand', label: '서 있기' },`, false) },
      { id: 'keys', name: '키보드 조종', desc: '3D 뷰를 한 번 클릭한 뒤 키보드로 걷게 합니다.', keys: 'W/S 앞·뒤로 걷기, A/D 왼쪽·오른쪽으로 돌기, I/K 고개 들기·숙이기, J/L 고개 좌우, Space 앉기', code: duckPlan('wonderduck', `  { dur: 1000, act: 'stand' },`, false, true) },
    ],
  },
  {
    assets: ['tiki-mini'], nu: 2, acts: ['left_wheel', 'right_wheel'],
    motions: [
      { id: 'square', name: '사각형 주행', desc: '0.6 m 사각형의 꼭짓점을 차례로 따라갑니다 (방향 오차로 회전, 방향이 맞을수록 빨리 전진).', code: RB['tiki-mini/square'] },
      { id: 'fig8', name: '8자 주행', desc: '8자 모양의 경로점 24개를 따라 달립니다.', code: RB['tiki-mini/fig8'] },
      { id: 'patrol', name: '순찰', desc: '방 안을 한 바퀴 도는 경로를 반복합니다.', code: RB['tiki-mini/patrol'] },
      { id: 'avoid', name: 'LiDAR 장애물 피하기', desc: '12방향 거리 센서(rangefinder)로 앞이 막히면 더 트인 쪽으로 돌고, 트이면 다시 달립니다.', code: RB['tiki-mini/avoid'] },
      { id: 'keys', name: '키보드 운전', desc: '3D 뷰를 한 번 클릭한 뒤 키보드로 운전합니다.', keys: 'W/S 전진·후진, A/D 회전, Shift 빠르게', code: RB['tiki-mini/keys'] },
    ],
  },
  {
    assets: ['myagv-plus', 'myagv-pro'], nu: 4, acts: ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'],
    motions: [
      { id: 'demo', name: '메카넘 데모', desc: '앞·뒤, 왼쪽·오른쪽 옆걸음, 대각선, 제자리 회전, 돌면서 전진을 차례로 보여 줍니다.', code: RB['myagv/demo'] },
      { id: 'square', name: '사각형 (방향 고정 / 돌면서)', desc: '차체 방향은 그대로 둔 채 사각형을 그리고, 다음엔 꼭짓점마다 방향을 바꾸며 사각형을 그립니다 (위치 되먹임).', code: RB['myagv/square'] },
      { id: 'circle', name: '원 주행 3가지', desc: '반지름 0.5 m 원을 방향 고정 / 가운데 바라보기 / 진행 방향 보기로 돕니다.', code: RB['myagv/circle'] },
      { id: 'avoid', name: 'LiDAR 장애물 피하기', desc: '12방향 거리 센서로 앞이 막히면 옆으로 비키며 돌고, 트이면 다시 달립니다.', code: RB['myagv/avoid'] },
      { id: 'keys', name: '키보드 운전', desc: '3D 뷰를 한 번 클릭한 뒤 키보드로 운전합니다.', keys: 'W/S 앞·뒤, A/D 왼쪽·오른쪽 옆걸음, Q/E 회전, Shift 빠르게', code: RB['myagv/keys'] },
    ],
  },
  {
    assets: ['so-arm101'], nu: 6, acts: ['shoulder_pan', 'shoulder_lift', 'elbow_flex', 'wrist_flex', 'wrist_roll', 'gripper'],
    motions: [
      { id: 'pick', name: '집어서 옮기기', desc: '빨간 큐브와 파란 큐브를 차례로 집어 노란 쟁반에 올려놓습니다 (그리퍼 끝 목표 위치를 IK 로 미리 풀어 둔 관절 자세).', code: RB['so-arm101/pick'] },
      { id: 'wave', name: '손 흔들기', desc: '팔을 들어 손목을 흔들고 인사합니다.', code: RB['so-arm101/wave'] },
      { id: 'circle', name: '원 그리기', desc: '그리퍼 끝으로 높이 6 cm 에서 반지름 6 cm 원을 세 번 그립니다 (IK 경로점 16개 사이를 직선 보간).', code: RB['so-arm101/circle'] },
      { id: 'poses', name: '자세 둘러보기', desc: '처음 자세, 0 자세, 왼쪽·오른쪽, 위로 뻗기, 바닥 가까이를 차례로 취합니다.', code: RB['so-arm101/poses'] },
      { id: 'keys', name: '키보드 조종', desc: '3D 뷰를 한 번 클릭한 뒤 키를 누르고 있으면 관절이 움직입니다.', keys: 'Q/A 몸통 회전, W/S 어깨, E/D 팔꿈치, R/F 손목 굽힘, T/G 손목 회전, Y/H 그리퍼 열기/닫기, Shift 빠르게, Space 처음 자세', code: RB['so-arm101/keys'] },
    ],
  },
  // robot-library-sets>>
];

/** 모델에 맞는 동작 목록 (액추에이터 개수와 이름으로 판별) */
export function motionsFor(m: any, actName: (i: number) => string, source = ''): Motion[] {
  const names = new Set<string>();
  for (let i = 0; i < m.nu; i++) names.add(actName(i));
  // 'asset:<id>' (라이브러리 내장 XML) 또는 '…/hosted/<id>/scene.xml' (라이브러리 파일 묶음)
  const id = source.startsWith('asset:') ? source.slice(6) : (/\/hosted\/([^/]+)\//.exec(source)?.[1] ?? '');
  // 라이브러리에서 연 모델은 그 에셋의 동작부터 (액추에이터 이름이 같은 오리 로봇 3종 구분)
  for (const s of MOTION_SETS) if (id && s.assets.includes(id) && s.nu === m.nu && s.acts.every((a) => names.has(a))) return s.motions;
  for (const s of MOTION_SETS) {
    if (s.nu !== m.nu) continue;
    if (s.nu === 0 ? s.assets.includes(id) : s.acts.every((a) => names.has(a))) return s.motions;
  }
  return [];
}
