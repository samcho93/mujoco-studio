"""
로봇 거북이 걷기 데모 — 영상처럼 느린 측면순서(lateral-sequence) 걸음.

한 번에 다리 하나만 들고(나머지 셋은 지면 지지), 순서는
왼뒤 → 왼앞 → 오른뒤 → 오른앞, 한 주기 약 4초(영상에서 측정).

    python walk.py            # MuJoCo 뷰어로 보기
    python walk.py --headless # 화면 없이 20초 시뮬레이션하고 결과 출력
"""
import math
import sys
from pathlib import Path

import mujoco
import numpy as np

HERE = Path(__file__).parent

# ---- 걸음 파라미터 ----
PERIOD = 4.0          # 한 주기(초)
SWING = 0.25          # 한 다리가 공중에 있는 비율 (나머지 75%는 지지)
OFFSET = {"hind_l": 0.0, "front_l": 0.25, "hind_r": 0.5, "front_r": 0.75}
FRONT_STRIDE = 0.30   # 앞다리 어깨 yaw 진폭(rad)
FRONT_LIFT = 0.40     # 앞다리 들기: 어깨 pitch(-) + 팔꿈치(+) 보정
HIND_STRIDE = 0.35    # 뒷다리 무릎 진폭(rad): 수직 기둥을 앞뒤로 흔들어 보폭을 만듦
HIND_YAW = 0.15       # 뒷다리 고관절 yaw 보조 진폭(rad)
HIND_LIFT = 0.40      # 뒷다리 들기: 고관절 pitch(-)로 넓적다리를 들고 무릎(+)으로 기둥 수직 유지


def leg_phase(t, leg):
    """(앞뒤 위치 -1..1, 들기 0..1)"""
    u = ((t / PERIOD) + OFFSET[leg]) % 1.0
    if u < SWING:                       # 공중: 뒤→앞, 사인 곡선으로 들어 올림
        s = u / SWING
        return -math.cos(math.pi * s), math.sin(math.pi * s)
    s = (u - SWING) / (1.0 - SWING)    # 지지: 앞→뒤로 일정하게 밀기 (몸이 앞으로 감)
    return 1.0 - 2.0 * s, 0.0


def gait_ctrl(model, t):
    ctrl = np.zeros(model.nu)

    def put(name, v):
        ctrl[model.actuator(name).id] = v

    ramp = min(1.0, t / 1.5)            # 처음 1.5초는 서서히 시작
    for leg in ("front_l", "front_r"):
        side = 1.0 if leg.endswith("_l") else -1.0
        fwd, lift = leg_phase(t, leg)
        put(f"{leg}_yaw_act", -side * FRONT_STRIDE * fwd * ramp)   # 발을 앞으로 = -side*yaw
        put(f"{leg}_pitch_act", -FRONT_LIFT * lift * ramp)          # pitch(-) = 위팔 들기
        put(f"{leg}_elbow_act", FRONT_LIFT * lift * ramp)           # 아래팔은 수직 유지
    for leg in ("hind_l", "hind_r"):
        side = 1.0 if leg.endswith("_l") else -1.0
        fwd, lift = leg_phase(t, leg)
        put(f"{leg}_yaw_act", -side * HIND_YAW * fwd * ramp)          # 보조: 발 앞뒤
        put(f"{leg}_pitch_act", -HIND_LIFT * lift * ramp)              # 넓적다리 들기
        put(f"{leg}_knee_act", (HIND_STRIDE * fwd + HIND_LIFT * lift) * ramp)  # 기둥 앞뒤 + 수직 유지
    # 머리: 영상처럼 천천히 두리번거리고 살짝 끄덕임
    put("neck_yaw_act", 0.25 * math.sin(2 * math.pi * t / 9.0))
    put("neck_pitch_act", 0.10 * math.sin(2 * math.pi * t / PERIOD))
    put("neck_extend_act", 0.0)
    return ctrl


def main():
    model = mujoco.MjModel.from_xml_path(str(HERE / "scene.xml"))
    data = mujoco.MjData(model)
    mujoco.mj_resetDataKeyframe(model, data, model.key("stand").id)

    if "--headless" in sys.argv:
        start = data.qpos[:3].copy()
        min_up = 1.0
        while data.time < 20.0:
            data.ctrl[:] = gait_ctrl(model, data.time)
            mujoco.mj_step(model, data)
            up = data.xmat[model.body("shell").id].reshape(3, 3)[2, 2]
            min_up = min(min_up, up)
        d = data.qpos[:3] - start
        print(f"20초 이동: x={d[0]:+.3f} m, y={d[1]:+.3f} m, 높이 z={data.qpos[2]:.3f} m")
        print(f"평균 속도 {d[0] / 20 * 100:.1f} cm/s, 최소 직립도(cos) {min_up:.3f}")
        return

    from mujoco import viewer as mj_viewer
    with mj_viewer.launch_passive(model, data) as v:
        v.cam.type = mujoco.mjtCamera.mjCAMERA_TRACKING
        v.cam.trackbodyid = model.body("shell").id
        v.cam.distance, v.cam.azimuth, v.cam.elevation = 1.8, -140, -25
        import time
        while v.is_running():
            t0 = time.time()
            data.ctrl[:] = gait_ctrl(model, data.time)
            mujoco.mj_step(model, data)
            v.sync()
            dt = model.opt.timestep - (time.time() - t0)
            if dt > 0:
                time.sleep(dt)


if __name__ == "__main__":
    main()
