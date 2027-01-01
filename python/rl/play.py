# -*- coding: utf-8 -*-
"""학습한 정책(policy.onnx)을 MuJoCo 데스크톱 뷰어로 본다.

    python play.py                 # policy.onnx
    python play.py --random        # 무작위 행동 (과제가 제대로 정의됐는지 확인용)
    python play.py --episodes 3 --no-random   # 랜덤화 없이
"""
from __future__ import annotations

import argparse
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--spec", default=os.path.join(HERE, "env.json"))
    ap.add_argument("--policy", default=os.path.join(HERE, "policy.onnx"))
    ap.add_argument("--episodes", type=int, default=5)
    ap.add_argument("--random", action="store_true", help="정책 대신 무작위 행동")
    ap.add_argument("--no-random", action="store_true", help="초기 노이즈·도메인 랜덤화 끄기")
    args = ap.parse_args()

    import numpy as np
    from studio_env import StudioEnv

    env = StudioEnv(args.spec, render_mode="human", randomize=not args.no_random)
    if args.random:
        act = lambda o: env.action_space.sample()
    else:
        import onnxruntime as ort
        sess = ort.InferenceSession(args.policy, providers=["CPUExecutionProvider"])
        act = lambda o: sess.run(None, {"obs": o[None].astype(np.float32)})[0][0]
    for ep in range(args.episodes):
        obs, _ = env.reset()
        done = False
        t_next = time.perf_counter()
        while not done:
            obs, r, term, trunc, info = env.step(act(obs))
            done = term or trunc
            t_next += env.ctrl_dt
            time.sleep(max(0.0, t_next - time.perf_counter()))
        print(f"에피소드 {ep + 1}: 보상 합 {env.ret:.2f}, {env.steps} 스텝, 끝난 이유 {info['reason']}")
    env.close()


if __name__ == "__main__":
    main()
