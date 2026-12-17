// MJCF 에디터 "새로 만들기"의 시작 템플릿. 모두 외부 파일 없이 컴파일되는 MJCF + (선택) 내 스크립트(scripts/*.js).

export interface Starter { id: string; name: string; desc: string; icon: string; xml: string; scripts?: Record<string, string> }

const FLOOR = `  <asset>
    <texture name="grid" type="2d" builtin="checker" rgb1=".2 .3 .4" rgb2=".1 .15 .2" width="512" height="512"/>
    <material name="grid" texture="grid" texrepeat="4 4" texuniform="true"/>
  </asset>`;

export const STARTERS: Starter[] = [
  {
    id: 'empty', name: '빈 장면', icon: '⬜', desc: '바닥과 조명만 있는 장면. 3D 뷰의 ＋ 추가 메뉴로 도형·바디를 넣어 가며 만듭니다.',
    xml: `<mujoco model="new_model">
  <compiler angle="radian"/>
  <option timestep="0.002"/>
${FLOOR}
  <worldbody>
    <light pos="0 0 3" dir="0 0 -1"/>
    <geom name="floor" type="plane" size="0 0 0.05" material="grid"/>
  </worldbody>
</mujoco>
`,
  },
  {
    id: 'drop', name: '떨어지는 물체', icon: '📦', desc: '바닥 위로 상자·공·캡슐이 떨어지는 장면. free joint 와 접촉을 실험합니다.',
    xml: `<mujoco model="drop_test">
  <compiler angle="radian"/>
  <option timestep="0.002"/>
${FLOOR}
  <worldbody>
    <light pos="0 0 3" dir="0 0 -1"/>
    <geom name="floor" type="plane" size="0 0 0.05" material="grid"/>
    <body name="box" pos="-0.3 0 0.6">
      <freejoint/>
      <geom type="box" size="0.08 0.08 0.08" rgba=".9 .45 .2 1"/>
    </body>
    <body name="ball" pos="0 0 0.9">
      <freejoint/>
      <geom type="sphere" size="0.07" rgba=".25 .6 .9 1"/>
    </body>
    <body name="pill" pos="0.3 0 1.2" euler="0 0.7 0">
      <freejoint/>
      <geom type="capsule" size="0.04 0.1" rgba=".35 .8 .45 1"/>
    </body>
  </worldbody>
</mujoco>
`,
  },
  {
    id: 'pendulum', name: '진자 + 모터', icon: '🕰', desc: '힌지 관절 하나에 모터와 센서가 달린 진자. 스크립트로 흔들기를 실험합니다.',
    xml: `<mujoco model="motor_pendulum">
  <compiler angle="radian"/>
  <option timestep="0.002"/>
${FLOOR}
  <worldbody>
    <light pos="0 0 3" dir="0 0 -1"/>
    <geom name="floor" type="plane" size="0 0 0.05" material="grid"/>
    <geom name="post" type="cylinder" fromto="0 0.1 0 0 0.1 1.05" size="0.02" rgba=".5 .5 .55 1"/>
    <body name="arm" pos="0 0 1">
      <joint name="pivot" type="hinge" axis="0 1 0" damping="0.02"/>
      <geom name="rod" type="capsule" fromto="0 0 0 0 0 -0.4" size="0.012" rgba=".8 .8 .85 1"/>
      <geom name="bob" type="sphere" pos="0 0 -0.4" size="0.05" rgba=".9 .3 .2 1"/>
    </body>
  </worldbody>
  <actuator>
    <motor name="torque" joint="pivot" ctrlrange="-2 2"/>
  </actuator>
  <sensor>
    <jointpos name="angle" joint="pivot"/>
    <jointvel name="speed" joint="pivot"/>
  </sensor>
</mujoco>
`,
    scripts: {
      'scripts/swing.js': `// @name 흔들기
// @desc 속도 방향으로 토크를 줘서 진폭을 약 70° 까지 키우고 유지합니다.
let peak = 0, lastW = 0;
function control(model, data, t) {
  const q = sim.qpos('pivot'), w = sim.qvel('pivot');
  if (Math.sign(w) !== Math.sign(lastW)) peak = Math.abs(q);   // 방향이 바뀌는 순간의 각도 = 진폭
  lastW = w;
  if (Math.abs(q) > 1.6) sim.set('torque', -2 * Math.sign(w));  // 너무 크면 제동
  else sim.set('torque', peak < 1.2 ? 1.0 * Math.sign(w || 1) : 0);
  if (t < 0.01) data.qvel[0] = 0.5;                              // 처음에 살짝 밀어 줌
}
`,
    },
  },
  {
    id: 'arm', name: '2관절 로봇 팔', icon: '🦾', desc: '어깨·팔꿈치에 position 서보가 달린 평면 로봇 팔과 움직임 예제 스크립트.',
    xml: `<mujoco model="two_link_arm">
  <compiler angle="radian"/>
  <option timestep="0.002"/>
  <default>
    <joint damping="0.5" armature="0.01"/>
  </default>
${FLOOR}
  <worldbody>
    <light pos="0 0 3" dir="0 0 -1"/>
    <geom name="floor" type="plane" size="0 0 0.05" material="grid"/>
    <geom name="base" type="cylinder" size="0.06 0.3" pos="0 0 0.3" rgba=".25 .25 .3 1"/>
    <body name="upper" pos="0 0 0.68">
      <joint name="shoulder" type="hinge" axis="0 1 0" range="-2.5 2.5"/>
      <geom type="capsule" fromto="0 0 0 0.35 0 0" size="0.035" rgba=".9 .55 .2 1"/>
      <body name="lower" pos="0.35 0 0">
        <joint name="elbow" type="hinge" axis="0 1 0" range="-2.5 2.5"/>
        <geom type="capsule" fromto="0 0 0 0.3 0 0" size="0.03" rgba=".3 .6 .9 1"/>
        <site name="tip" pos="0.3 0 0" size="0.02" rgba="1 .2 .2 1"/>
      </body>
    </body>
  </worldbody>
  <actuator>
    <position name="shoulder_servo" joint="shoulder" kp="80" ctrlrange="-2.5 2.5"/>
    <position name="elbow_servo" joint="elbow" kp="40" ctrlrange="-2.5 2.5"/>
  </actuator>
  <sensor>
    <framepos name="tip_pos" objtype="site" objname="tip"/>
  </sensor>
</mujoco>
`,
    scripts: {
      'scripts/wave.js': `// @name 손 흔들기
// @desc 어깨를 들어 올린 채 팔꿈치를 좌우로 흔듭니다.
function control(model, data, t) {
  sim.set('shoulder_servo', -1.0);
  sim.set('elbow_servo', 0.6 * Math.sin(2 * Math.PI * t / 1.5));
}
`,
      'scripts/sequence.js': `// @name 순서대로 자세 바꾸기
// @desc 순서표(sim.plan)로 자세 세 개를 2초씩 부드럽게 오갑니다.
const POSES = [
  { dur: 2, s: 0.0, e: 0.0 },
  { dur: 2, s: -1.2, e: 1.0 },
  { dur: 2, s: -0.6, e: -1.4 },
];
let from = { s: 0, e: 0 }, idx = -1;
function control(model, data, t) {
  const p = sim.plan(t, POSES);
  if (p.index !== idx) { idx = p.index; from = { s: sim.get('shoulder_servo'), e: sim.get('elbow_servo') }; }
  const k = sim.smooth(p.k * 1.5);
  sim.set('shoulder_servo', sim.lerp(from.s, p.s, k));
  sim.set('elbow_servo', sim.lerp(from.e, p.e, k));
}
`,
    },
  },
  {
    id: 'rover', name: '바퀴 로봇 (키보드 운전)', icon: '🚗', desc: '두 바퀴 차동 구동 로봇. W/S/A/D 로 운전하는 예제 스크립트가 들어 있습니다.',
    xml: `<mujoco model="two_wheel_rover">
  <compiler angle="radian"/>
  <option timestep="0.002"/>
${FLOOR}
  <worldbody>
    <light pos="0 0 3" dir="0 0 -1"/>
    <geom name="floor" type="plane" size="0 0 0.05" material="grid"/>
    <body name="chassis" pos="0 0 0.07">
      <freejoint/>
      <geom type="box" size="0.15 0.1 0.025" rgba=".2 .6 .9 1"/>
      <geom name="caster" type="sphere" size="0.025" pos="-0.12 0 -0.045" condim="1" rgba=".7 .7 .7 1"/>
      <body name="wheel_l" pos="0.05 0.13 0">
        <joint name="left" type="hinge" axis="0 1 0" damping="0.01"/>
        <geom type="cylinder" size="0.07 0.015" euler="1.5708 0 0" rgba=".15 .15 .15 1"/>
      </body>
      <body name="wheel_r" pos="0.05 -0.13 0">
        <joint name="right" type="hinge" axis="0 1 0" damping="0.01"/>
        <geom type="cylinder" size="0.07 0.015" euler="1.5708 0 0" rgba=".15 .15 .15 1"/>
      </body>
    </body>
  </worldbody>
  <actuator>
    <velocity name="left_motor" joint="left" kv="1" ctrlrange="-12 12" forcerange="-3 3"/>
    <velocity name="right_motor" joint="right" kv="1" ctrlrange="-12 12" forcerange="-3 3"/>
  </actuator>
</mujoco>
`,
    scripts: {
      'scripts/drive.js': `// @name 키보드 운전
// @desc 3D 뷰를 한 번 클릭한 뒤 키보드로 운전합니다.
// @keys W/S 전진·후진, A/D 회전
const R = 0.07, W = 0.26;                 // 바퀴 반지름, 바퀴 간격 (m)
let v = 0, w = 0, last = 0;
function control(model, data, t) {
  const dt = t - last; last = t;
  const tv = ((sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0)) * 0.4;   // m/s
  const tw = ((sim.key('a') ? 1 : 0) - (sim.key('d') ? 1 : 0)) * 2.0;   // rad/s
  const k = 1 - Math.exp(-dt / 0.2);
  v += (tv - v) * k; w += (tw - w) * k;
  sim.set('left_motor', (v - w * W / 2) / R);
  sim.set('right_motor', (v + w * W / 2) / R);
}
`,
      'scripts/square.js': `// @name 네모 그리기
// @desc 2초 직진, 0.9초 제자리 회전을 반복해 네모를 그립니다.
function control(model, data, t) {
  const turning = (t % 2.9) > 2;
  sim.set('left_motor', turning ? -4 : 5);
  sim.set('right_motor', turning ? 4 : 5);
}
`,
    },
  },
];

/** 에디터 "+ 새 스크립트" 의 시작 코드 (현재 모델의 액추에이터 이름을 넣어 줌) */
export const NEW_SCRIPT = (acts: string[]) => `// @name 내 동작
// @desc 이 스크립트가 하는 일을 한 줄로 적으세요 (플레이그라운드 동작 버튼의 설명이 됩니다)
// @keys (키보드를 쓴다면 안내, 예: W/S 전진·후진)
//
// function control(model, data, t) 가 매 물리 스텝마다 호출됩니다. t = 시뮬레이션 시간(초).
// sim 도우미로 이름을 써서 다룰 수 있습니다:
//   sim.set('이름', 값)     액추에이터 제어 입력 (ctrlrange 안으로 자동으로 자름)
//   sim.qpos('관절') / sim.qvel('관절')    관절 위치·속도
//   sim.sensor('센서')  sim.sensorv('센서')  센서 값 (스칼라 / 배열)
//   sim.pos('바디')  sim.yaw('바디')  sim.local('바디', 점)   바디 위치·방향
//   sim.key('w')            키가 눌렸는지 (3D 뷰를 한 번 클릭한 뒤)
//   sim.log(...)            플레이그라운드 동작 패널에 메시지 표시
//   sim.clamp, sim.lerp, sim.smooth, sim.wrap, sim.plan(t, [{dur, ...}])
// 시뮬레이션을 리셋하면 스크립트도 처음부터 다시 시작합니다 (변수 초기화).
//
// 이 모델의 액추에이터:
${acts.length ? acts.map((a) => '//   ' + a).join('\n') : '//   (없음 — data.qvel 이나 data.xfrc_applied 로 직접 힘·속도를 줄 수 있습니다)'}

function control(model, data, t) {
${acts.length ? `  // 예: 첫 액추에이터를 2초 주기 사인파로 움직이기
  const lo = sim.lo('${acts[0]}'), hi = sim.hi('${acts[0]}');
  sim.set('${acts[0]}', (lo + hi) / 2 + (hi - lo) / 2 * 0.5 * Math.sin(2 * Math.PI * t / 2));` : '  // 여기에 제어 코드를 쓰세요'}
}
`;
