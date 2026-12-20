# MuJoCo Studio 컨트롤러 스크립트 작성 안내

스튜디오에서 여는 **모든 MJCF 모델**에 쓸 수 있는 컨트롤러 스크립트(`.js`) 작성법입니다. 로봇 팔, 바퀴 로봇, 보행 로봇, 드론, 액추에이터가 없는 장면까지 같은 규칙을 씁니다. 이 문서와 MJCF 파일만 있으면 스크립트를 쓰고 검증할 수 있습니다.
실행기 소스는 `src/core/scriptRuntime.ts`, 실제 예제는 `src/data/starters.ts`(짧은 것)와 `src/data/motions.ts`(보행·비행 등 긴 것)에 있습니다.

## 1. 작업 순서

1. **모델 정보 보기.** 액추에이터·관절·센서·바디의 이름, 종류, 범위, 시작값이 나옵니다. 이름을 추측하지 말고 여기서 확인합니다.

   ```powershell
   node tools/run-script.mjs model.xml
   ```

2. **관절 부호 확인.** 축 방향만 보고 정하지 말고, 액추에이터를 하나씩 조금 움직여 어느 쪽으로 가는지 확인합니다.
3. **스크립트 작성.** 아래 규칙과 틀을 씁니다.
4. **실행해서 확인.** 앱과 같은 실행기와 MuJoCo WASM으로 돌립니다.

   ```powershell
   node tools/run-script.mjs model.xml scripts/my_motion.js --seconds 20 --trace 1
   ```

   - `--trace 1`: 1초마다 위치·기울기·입력을 출력
   - `--keys w,shift`: 그 키를 처음부터 끝까지 누른 상태로 실행
   - `--root 폴더`: 메시나 include 파일이 XML보다 위쪽 폴더에 있을 때, 그것까지 들어 있는 폴더

5. **앱에서 눈으로 확인.** 수치가 정상이어도 움직임이 어색할 수 있습니다.

## 2. 기본 형태

```js
// @name 손 흔들기
// @desc 어깨를 든 채 팔꿈치를 1.5초 주기로 흔듭니다.
function control(model, data, t) {
  sim.set('shoulder_servo', -1.0);
  sim.set('elbow_servo', 0.6 * Math.sin(2 * Math.PI * t / 1.5));
}
```

- **`function control(model, data, t)`는 필수**입니다. 물리 스텝마다 `mj_step` 직전에 한 번 호출되고, `t`는 시뮬레이션 시간(초)입니다.
- `sim`은 자동으로 주어지는 도우미입니다. 인덱스 대신 **MJCF 이름**으로 다룹니다.
- 머리 주석은 앱의 동작 버튼에 쓰입니다: `@name` 버튼 이름, `@desc` 설명, `@keys` 키 안내(키보드를 쓸 때만).
- 일반 JavaScript이며 strict 모드로 실행됩니다. `import`, `export`, 최상위 `await`는 쓸 수 없습니다.
- `mj_forward`, `mj_jac` 같은 MuJoCo 함수는 부를 수 없습니다. 역기구학이나 야코비안은 직접 계산하거나 미리 재어 상수로 넣습니다.

### 상태(변수) 다루기

- 스텝 사이에 기억할 값은 `control` **바깥**에 `let`으로 둡니다.
- 시뮬레이션을 리셋하면(시간이 줄어들면) 스크립트가 처음부터 다시 만들어져 바깥 변수도 초기화됩니다. 리셋 처리를 따로 쓸 필요가 없습니다.
- 바깥 코드가 실행될 때는 `data`가 아직 없습니다. `sim.qpos`, `sim.sensor`, `sim.pos`, `sim.get`, `sim.set`은 `control` **안에서만** 씁니다. `sim.lo`, `sim.hi`, `sim.hasAct`, `sim.dt`는 바깥에서도 됩니다.
- 시간 간격이 필요하면 `sim.dt`(= timestep)를 씁니다.
- `data.qpos` 같은 배열을 바깥 변수에 저장해 두고 계속 쓰지 않습니다. 매번 `data.qpos[i]`로 읽습니다.

## 3. sim 도우미

| 분류 | 함수 | 설명 |
|---|---|---|
| 액추에이터 | `sim.set('이름', 값)` | 입력 쓰기. ctrlrange가 있으면 그 안으로 자름 |
| | `sim.setFrac('이름', 0~1)` | ctrlrange 비율로 쓰기 (0 = 최소, 1 = 최대) |
| | `sim.get('이름')` `sim.lo('이름')` `sim.hi('이름')` | 현재 입력, ctrlrange 최소·최대 |
| | `sim.hasAct('이름')` | 있으면 `true` |
| 관절 | `sim.qpos('관절')` `sim.qvel('관절')` | 위치·속도. hinge(rad)와 slide(m)용 |
| 센서 | `sim.sensor('센서')` `sim.sensorv('센서')` | 첫 값 / 배열 전체 |
| 바디 | `sim.pos('바디')` | 월드 위치 `[x, y, z]` |
| | `sim.yaw('바디')` | 수평 방향각(rad, +x 기준 반시계) |
| | `sim.vel('바디')` | 월드 속도. free 관절이 달린 바디만 되고, 나머지는 `[0, 0, 0]` |
| | `sim.local('바디', [x, y, z])` | 월드 좌표 점을 그 바디 좌표계로 변환 |
| 키보드 | `sim.key('w')` | 지금 눌려 있는지. Shift는 `sim.key('shift')` |
| | `sim.keyUsed` | 시작한 뒤 아무 키나 누른 적이 있는지 |
| 계산 | `sim.clamp(x, a, b)` `sim.lerp(a, b, k)` `sim.wrap(각도)` | 자르기, 보간, 각도를 -π~π로 |
| | `sim.smooth(k)` | 0~1을 부드러운 S자 곡선으로 |
| | `sim.plan(t, [{dur, …}], 반복)` | 순서표. 현재 구간의 내용에 `index`, `tt`(구간 안 시간), `k`(0~1)를 더해 돌려줌 |
| 기타 | `sim.log(...)` | 동작 패널에 메시지 표시 (최근 60줄) |
| | `sim.dt` `sim.model` `sim.data` | timestep, 모델, 데이터 |

없는 이름을 쓰면 오류가 나고 스크립트가 멈춥니다. 이름이 없는 요소는 `sim`에 번호를 넘겨도 되지만, MJCF에 이름을 붙이는 편이 안전합니다.

### 원시 배열이 필요할 때

- **free 관절:** `qpos` 7칸은 `x y z` + 쿼터니언 `w x y z`, `qvel` 6칸은 월드 기준 선속도 + **몸통 기준** 각속도입니다. 주소는 `const a = model.jnt_qposadr[sim.joint('root')]`, `const v = model.jnt_dofadr[sim.joint('root')]`처럼 구합니다. free 관절 때문에 `qpos`와 `qvel`의 번호가 서로 어긋납니다.
- **바디 자세:** `data.xmat`은 바디마다 9칸(행 우선)이고, 몸통의 위쪽 축은 `[xmat[9*b+2], xmat[9*b+5], xmat[9*b+8]]`입니다(`b = sim.body('이름')`).

## 4. 액추에이터 종류별 쓰는 법

같은 `sim.set`이라도 값의 뜻이 다릅니다. 모델 정보 출력에서 종류를 먼저 확인합니다.

| 종류 | 값의 뜻 | 쓰는 법 |
|---|---|---|
| `position` | 목표 각도(rad) 또는 위치(m) | 목표를 부드럽게 바꿔 주면 서보가 따라감 |
| `velocity` | 목표 속도(rad/s, m/s) | 바퀴는 `속도 / 반지름` |
| `motor` | 힘·토크(N, N·m, gear가 곱해짐) | 스크립트가 직접 PD 제어를 해야 함 |

`motor`로 관절 각도를 맞추는 PD 제어 (진자 모델 예):

```js
// @name 각도 유지
// @desc 진자를 0.5 rad 에 붙잡아 둡니다.
const KP = 8, KD = 0.6, TARGET = 0.5;
function control(model, data, t) {
  sim.set('torque', KP * (TARGET - sim.qpos('pivot')) - KD * sim.qvel('pivot'));
}
```

중력 때문에 목표보다 조금 처질 수 있습니다. 줄이려면 `KP`를 키우거나 중력을 버티는 토크를 더합니다.

## 5. 자주 쓰는 틀

### 순서대로 자세 바꾸기 (position 서보)

```js
// @name 자세 순서
// @desc 자세 세 개를 2초씩 부드럽게 오갑니다.
const POSES = [
  { dur: 2, name: '펴기', q: { shoulder_servo: 0.0, elbow_servo: 0.0 } },
  { dur: 2, name: '들기', q: { shoulder_servo: -1.2, elbow_servo: 1.0 } },
  { dur: 2, name: '접기', q: { shoulder_servo: -0.6, elbow_servo: -1.4 } },
];
let idx = -1, from = {};
function control(model, data, t) {
  const p = sim.plan(t, POSES);
  if (p.index !== idx) {                       // 구간이 바뀔 때: 지금 입력값에서 출발
    idx = p.index;
    for (const a in p.q) from[a] = sim.get(a);
    sim.log(p.name);
  }
  const k = sim.smooth(p.k * 1.5);             // 앞 2/3 동안 움직이고 나머지는 멈춤
  for (const a in p.q) sim.set(a, sim.lerp(from[a], p.q[a], k));
}
```

### 키보드 조종 (키를 누르기 전에는 자동 데모)

```js
// @name 운전
// @desc 자동으로 달리다가, 키를 누르면 직접 운전합니다.
// @keys W/S 전진·후진, A/D 회전, Shift 빠르게
const R = 0.07, W = 0.26;                      // 바퀴 반지름, 바퀴 간격 (m)
let v = 0, w = 0, manual = false;
function control(model, data, t) {
  const on = (k) => (sim.key(k) ? 1 : 0);
  if (on('w') || on('s') || on('a') || on('d')) manual = true;
  const gain = sim.key('shift') ? 2 : 1;
  const tv = manual ? (on('w') - on('s')) * 0.4 * gain : 0.3;
  const tw = manual ? (on('a') - on('d')) * 2.0 : 0.6 * Math.sin(t);
  const k = 1 - Math.exp(-sim.dt / 0.2);       // 0.2초에 걸쳐 따라감
  v += (tv - v) * k; w += (tw - w) * k;
  sim.set('left_motor', (v - w * W / 2) / R);
  sim.set('right_motor', (v + w * W / 2) / R);
}
```

- 전환 조건에는 `sim.keyUsed` 대신 **조종 키만** 검사합니다. `keyUsed`는 화면 단축키(F, T 등)를 눌러도 `true`가 됩니다.
- 플레이그라운드가 이미 쓰는 키는 피합니다: `Space` 재생, `→` 한 스텝, `Backspace` 리셋, `F` 화면 맞춤, `T` 따라가기.
- 앱에서는 3D 뷰를 한 번 클릭해야 키가 들어갑니다(입력창에 커서가 있으면 무시).

## 6. 꼭 지킬 것

- **첫 순간에 튀지 않게 합니다.** `t = 0`의 목표는 시작 자세와 같아야 합니다. 사인파는 `sim.smooth(t / 1.5)`를 곱해 서서히 키웁니다.
- **리셋은 0번 키프레임에서 시작합니다**(없으면 기본 자세). 서 있어야 하는 로봇은 키프레임에 `qpos`와 그 자세를 유지하는 `ctrl`을 함께 넣습니다. 스크립트를 정지하면 입력이 키프레임의 `ctrl`(없으면 0)로 돌아갑니다.
- **외력은 `data.xfrc_applied`로 줍니다.** 바디마다 6칸이며 월드 기준 힘 3개(N)와 토크 3개(N·m)이고, 바디의 질량중심에 작용합니다. 주소는 `6 * sim.body('이름')`입니다. 앱이 매 스텝 0으로 비우므로 **힘을 주는 동안 매 스텝 다시 씁니다**. 안 쓰면 저절로 사라집니다.
- **`data.qpos`를 매 스텝 직접 쓰지 않습니다.** 물리를 무시하고 순간 이동하게 됩니다. 시작할 때 한 번 밀어 주는 정도는 `data.qvel`로 합니다.
- **센서와 바디 위치는 한 스텝 전 값입니다.** `sensordata`, `xpos`, `xmat`은 직전 스텝에서 계산된 것입니다. 보통은 문제없지만, 아주 빠른 제어에는 `qpos`와 `qvel`을 씁니다.
- **매 스텝 도는 코드라 가벼워야 합니다.** timestep이 0.002면 1초에 500번 불립니다. `sim.log`는 상태가 바뀔 때만 부릅니다.
- 무작위가 필요하면 `Math.random()`도 되지만, 같은 결과를 다시 보려면 시드가 있는 난수를 직접 만듭니다.

## 7. 모델 종류별 요령

| 모델 | 보통의 구동 | 시작점 |
|---|---|---|
| 로봇 팔·그리퍼 | `position` | 자세 순서표(5절). 손끝 위치는 site에 `framepos` 센서를 달아 `sim.sensorv`로 읽음 |
| 바퀴·궤도 | `velocity` | 차동 구동(5절). 직진은 출발 방향을 기억해 `sim.wrap(목표 - sim.yaw('몸통'))`에 비례한 회전을 더함 |
| 보행 로봇 | `position` | 먼저 가만히 서 있는지 확인하고, 작은 보폭부터 키움 |
| 드론 | `motor` (추력) | 높이 유지부터 만들고, 자세 → 위치 순서로 넓힘 |
| 진자·도립진자 | `motor` | PD 제어(4절) |
| 액추에이터 없음 | 없음 | 초기 속도(`qvel`)나 외력(`xfrc_applied`) |

**보행 로봇:** 네 발이면 한 번에 한 다리씩 들고, 들기 조금 전에 몸을 나머지 세 다리 쪽으로 옮깁니다. 그러지 않으면 무게중심이 지지 삼각형의 변 근처에 놓여 뒤뚱거립니다. 관절 각도 대신 발 위치를 목표로 주고 역기구학으로 풀면 전진·회전·곡선을 한 방식으로 처리할 수 있습니다. 예제: `motions.ts`의 `land_tortoise`.

**드론:** 높이만 유지하는 가장 작은 예입니다 (Skydio X2 모델). 자세 제어가 없어 밀리면 되돌아오지 못합니다. 위치와 자세까지 다루는 전체 예제는 `motions.ts`의 `drone_x2`입니다.

```js
// @name 높이 유지
// @desc 1 m 높이로 올라가 떠 있습니다.
const MASS = 1.325, G = 9.81, MOTORS = ['thrust1', 'thrust2', 'thrust3', 'thrust4'];
function control(model, data, t) {
  const z = sim.pos('x2')[2], vz = sim.vel('x2')[2];
  const target = sim.lerp(0.3, 1.0, sim.smooth(t / 3));   // 시작 높이 0.3 m 에서 천천히
  const F = MASS * (G + 6 * (target - z) - 4 * vz);       // 총 추력 = 중력 + PD
  for (const a of MOTORS) sim.set(a, F / 4);
}
```

**액추에이터가 없는 장면:** 바디에 힘을 줘서 움직입니다 (떨어지는 물체 템플릿).

```js
// @name 상자 밀기
// @desc 2초마다 0.5초 동안 상자를 +x 로 밉니다 (더 세게 밀면 구릅니다).
function control(model, data, t) {
  if (t > 1 && t % 2 < 0.5) data.xfrc_applied[6 * sim.body('box')] = 44;   // 월드 x 방향 힘(N)
}
```

## 8. 검증 기준

`run-script.mjs` 결과에서 다음을 확인합니다.

- `결과: OK`이고 요청한 시간을 끝까지 돌았는지 (순서표가 있으면 한 바퀴 이상 돌립니다)
- 이동 거리·방향, 높이, 최대 기울기가 의도와 맞는지 (free 관절 모델)
- "한계에 걸린 시간"이 크지 않은지. 크면 서보가 목표를 못 따라가거나 목표가 범위를 벗어난 것입니다. 일부러 한계값을 쓰는 동작이면 괜찮습니다.

키보드 스크립트는 `--keys w`, `--keys a`처럼 키마다 돌려 방향을 확인합니다.

## 9. 앱에 넣기

- **내 스크립트로 쓰기:** 모델 폴더의 `scripts/`에 `.js`로 저장합니다. 앱의 **🗂 폴더**로 모델 폴더를 열면 플레이그라운드 제어 탭의 **📜 내 스크립트**에 버튼이 생깁니다. 또는 MJCF 에디터에서 **파일 → + 새 스크립트**로 만들어 코드를 붙여 넣습니다.
- **잠깐 시험하기:** 플레이그라운드의 **스크립트** 탭에 붙여 넣고 **적용**을 누릅니다.
- **라이브러리 모델의 🎬 동작으로 넣기 (앱 코드 수정):** `src/data/assets.ts`에 모델을, `src/data/motions.ts`의 `MOTION_SETS`에 `{ assets, nu, acts, motions }`를 추가합니다. 모델은 액추에이터 개수(`nu`)와 이름(`acts`)으로 찾으므로 둘 다 정확해야 합니다. 코드가 템플릿 문자열 안에 들어가므로 스크립트에 백틱과 `${`를 쓰지 않습니다. 그다음 `node tools/validate-motions.mjs --only 모델id`로 확인합니다.

## 10. 다른 세션에 맡길 때 쓰는 요청문

```text
docs/SCRIPT_GUIDE.md 를 먼저 읽고 그 규칙대로 컨트롤러 스크립트를 작성해줘.
- 모델: <MJCF 파일 경로>
- 원하는 동작: <예: 앞으로 걷기, 제자리 회전, 키보드 조종>
- 결과 파일: <모델 폴더>/scripts/<이름>.js (동작마다 파일 하나)
- node tools/run-script.mjs 로 모델 정보를 확인하고, 완성한 스크립트도 이 도구로 20초 이상 돌려 결과 수치를 알려줘.
- MJCF 를 고쳐야 하면 먼저 이유를 말해줘.
```
