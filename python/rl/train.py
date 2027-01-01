# -*- coding: utf-8 -*-
"""PPO 로 정책을 학습하고 policy.onnx 로 내보낸다.

    python train.py                       # 기본 100만 스텝
    python train.py --steps 3000000 --envs 8
    python train.py --resume runs/최근폴더   # 이어서 학습

학습 중 진행 상황은 화면에 출력되고, runs/<시각>/ 폴더에 저장된다.
학습하는 동안 MuJoCo Studio 🧠 강화학습 → 🎓 학습 → '📡 학습 실시간 보기'로 연결하면 최신 정책이 3D 로 바로 보인다 (끄려면 --live-port 0).
끝나면 policy.onnx 가 이 폴더(env.json 옆)에 생긴다 → MuJoCo Studio 🧠 강화학습 화면의 '정책 불러오기'로 연다.
TensorBoard 가 설치되어 있으면:  tensorboard --logdir runs
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass


def main():
    ap = argparse.ArgumentParser(description="MuJoCo Studio 과제를 PPO 로 학습")
    ap.add_argument("--spec", default=os.path.join(HERE, "env.json"), help="과제 명세 (기본: env.json)")
    ap.add_argument("--steps", type=int, default=1_000_000, help="총 학습 스텝 수 (행동 횟수)")
    ap.add_argument("--envs", type=int, default=max(1, min(8, (os.cpu_count() or 2) - 1)), help="병렬 환경 수")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--lr", type=float, default=3e-4)
    ap.add_argument("--net", default="128,128", help="신경망 은닉층 크기 (쉼표로 구분)")
    ap.add_argument("--resume", default="", help="이어서 학습할 runs/ 폴더")
    ap.add_argument("--out", default=os.path.join(HERE, "policy.onnx"), help="내보낼 ONNX 파일")
    ap.add_argument("--live-port", type=int, default=8765, help="실시간 보기 포트 (0 = 끄기)")
    ap.add_argument("--live-every", type=float, default=20.0, help="실시간 보기에 정책을 올리는 간격 (초)")
    args = ap.parse_args()

    import numpy as np
    import torch
    from stable_baselines3 import PPO
    from stable_baselines3.common.callbacks import CallbackList, CheckpointCallback
    from stable_baselines3.common.env_util import make_vec_env
    from stable_baselines3.common.vec_env import SubprocVecEnv, DummyVecEnv, VecNormalize

    from studio_env import StudioEnv
    from export_onnx import export
    from live import LiveCallback, start_server

    torch.set_num_threads(1)
    spec = os.path.abspath(args.spec)
    probe = StudioEnv(spec)
    print(f"관측 {probe.observation_space.shape[0]}개, 행동 {probe.action_space.shape[0]}개, 제어 주기 {probe.ctrl_dt * 1000:.0f} ms, 에피소드 최대 {probe.max_steps} 스텝")
    probe.close()

    vec_cls = SubprocVecEnv if args.envs > 1 else DummyVecEnv
    venv = make_vec_env(StudioEnv, n_envs=args.envs, seed=args.seed, env_kwargs={"spec_path": spec}, vec_env_cls=vec_cls)

    if args.resume:
        run = os.path.abspath(args.resume)
        venv = VecNormalize.load(os.path.join(run, "vecnormalize.pkl"), venv)
        venv.training = True
        model = PPO.load(os.path.join(run, "model.zip"), env=venv, device="cpu")
    else:
        run = os.path.join(HERE, "runs", dt.datetime.now().strftime("%Y%m%d-%H%M%S"))
        venv = VecNormalize(venv, norm_obs=True, norm_reward=True, clip_obs=10.0, gamma=0.99)
        net = [int(x) for x in args.net.split(",") if x.strip()]
        n_steps = max(64, 4096 // args.envs)
        model = PPO(
            "MlpPolicy", venv, learning_rate=args.lr, n_steps=n_steps, batch_size=min(256, n_steps * args.envs),
            n_epochs=10, gamma=0.99, gae_lambda=0.95, clip_range=0.2, ent_coef=0.0, vf_coef=0.5, max_grad_norm=0.5,
            policy_kwargs=dict(net_arch=dict(pi=net, vf=net), log_std_init=-0.5, activation_fn=torch.nn.Tanh),
            verbose=1, seed=args.seed, device="cpu", tensorboard_log=_tb_dir(run),
        )
    os.makedirs(run, exist_ok=True)
    print("저장 폴더:", run)

    ckpt = CheckpointCallback(save_freq=max(1, 200_000 // args.envs), save_path=os.path.join(run, "checkpoints"), name_prefix="ppo", save_vecnormalize=True)
    callbacks = [ckpt]
    with open(spec, encoding="utf-8") as f:
        spec_dict = json.load(f)
    total = args.steps + (model.num_timesteps if args.resume else 0)
    live_srv = start_server(args.live_port, spec_dict, total)
    live = None
    if live_srv:
        live = LiveCallback(live_srv, spec_dict, args.live_every)
        callbacks.append(live)
        print(f"실시간 보기: http://127.0.0.1:{live_srv.port}  → MuJoCo Studio 🧠 강화학습 → 🎓 학습 → '📡 학습 실시간 보기'에서 연결")
    try:
        model.learn(total_timesteps=args.steps, callback=CallbackList(callbacks), reset_num_timesteps=not args.resume, progress_bar=_has_progress())
    except KeyboardInterrupt:
        print("\n중단 — 지금까지 학습한 정책을 저장합니다")
    if live:
        live.publish()
        live_srv.update(done=True)
    model.save(os.path.join(run, "model.zip"))
    venv.save(os.path.join(run, "vecnormalize.pkl"))
    venv.close()
    export(run, spec, args.out)
    print(f"완료: {args.out}")
    print("MuJoCo Studio → 🧠 강화학습 → 🎓 학습 탭 → '정책 불러오기'로 이 파일을 여세요. 데스크톱에서 보려면: python play.py")
    if live_srv:
        live_srv.close()


def _tb_dir(run):
    try:
        import tensorboard  # noqa: F401
        return os.path.join(run, "tb")
    except Exception:
        return None


def _has_progress():
    try:
        import tqdm  # noqa: F401
        import rich  # noqa: F401
        return True
    except Exception:
        return False


if __name__ == "__main__":
    main()
