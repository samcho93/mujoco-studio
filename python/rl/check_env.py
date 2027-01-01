# -*- coding: utf-8 -*-
"""브라우저(MuJoCo Studio)와 이 Python 환경이 같은 관측·보상을 내는지 확인한다.

reference.json 은 내보낼 때 브라우저가 만든 기준 궤적이다 (노이즈·랜덤화 없이, 정해진 사인파 행동).
같은 행동을 Python 환경에 넣어 관측과 보상을 비교한다.

    python check_env.py
"""
from __future__ import annotations

import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    import numpy as np
    import mujoco
    from studio_env import StudioEnv

    spec = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "env.json")
    ref_path = os.path.join(os.path.dirname(os.path.abspath(spec)), "reference.json")
    with open(ref_path, encoding="utf-8") as f:
        ref = json.load(f)
    if ref.get("mujoco") and ref["mujoco"] != mujoco.mj_versionString():
        print(f"참고: 브라우저 MuJoCo {ref['mujoco']}, Python MuJoCo {mujoco.mj_versionString()} — 버전이 다르면 시간이 갈수록 조금씩 달라질 수 있습니다")
    env = StudioEnv(spec, randomize=False)
    obs, _ = env.reset(options={"deterministic": True})
    ro = [np.array(o) for o in ref["observations"]]
    if len(obs) != len(ro[0]):
        print(f"❌ 관측 길이가 다릅니다: Python {len(obs)}, 브라우저 {len(ro[0])}")
        sys.exit(1)
    worst_o = [float(np.abs(obs - ro[0]).max())]
    worst_r = []
    for t, a in enumerate(ref["actions"]):
        obs, r, term, trunc, _ = env.step(np.array(a), rand=False)
        worst_o.append(float(np.abs(obs - ro[t + 1]).max()))
        worst_r.append(abs(r - ref["rewards"][t]))
        if term:
            break
    n = len(worst_r)
    early = max(worst_o[: min(len(worst_o), 11)] + worst_r[:10])
    print(f"{n} 스텝 비교: 관측 최대 오차 {max(worst_o):.2e}, 보상 최대 오차 {max(worst_r):.2e} (처음 10 스텝 {early:.2e})")
    # 식이 다르면 첫 관측부터 크게 어긋난다. 접촉이 많은 모델은 WASM 과 네이티브의 부동소수점 차이가
    # 스텝마다 조금씩 쌓이므로(1e-3 안팎) 처음 10 스텝이 1e-2 안이면 같은 환경으로 본다.
    if worst_o[0] < 1e-6 and early < 1e-2:
        print("[통과] 브라우저와 Python 환경이 일치합니다" + (" (작은 차이는 브라우저 WASM 과 네이티브 계산의 반올림 차이)" if early >= 1e-6 else ""))
    else:
        step = next(i for i, v in enumerate(worst_o) if v >= 1e-2) if max(worst_o) >= 1e-2 else 0
        print(f"[실패] 값이 다릅니다 (스텝 {step}) - env.json 과 모델 파일이 내보낸 그대로인지, MuJoCo 버전이 같은지 확인하세요")
        sys.exit(1)


if __name__ == "__main__":
    main()
