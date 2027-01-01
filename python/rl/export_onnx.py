# -*- coding: utf-8 -*-
"""학습한 PPO 정책(model.zip + vecnormalize.pkl)을 ONNX 로 내보낸다.

    python export_onnx.py runs/<폴더>            # → policy.onnx

ONNX 그래프 = 관측 정규화 → 정책 신경망(평균 행동) → [-1, 1] 자르기.
입력 'obs' [1, 관측 수], 출력 'action' [1, 행동 수]. 과제 명세(env.json)를 메타데이터 'mjstudio_env' 로 함께 넣어
MuJoCo Studio 가 정책 파일 하나만으로 관측·행동을 맞출 수 있게 한다.
"""
from __future__ import annotations

import argparse
import json
import os
import pickle
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass


def build_onnx(policy, obs_mean, obs_var, epsilon: float, clip: float, spec: dict):
    """정책 신경망 + 관측 정규화 통계 → (ONNX 바이트, PyTorch 모듈). 학습 중 실시간 보기에서도 쓴다."""
    import io

    import numpy as np
    import onnx
    import torch

    mean = torch.tensor(np.asarray(obs_mean), dtype=torch.float32)
    std = torch.tensor(np.sqrt(np.asarray(obs_var) + epsilon), dtype=torch.float32)
    clip = float(clip)
    pol = policy

    class Policy(torch.nn.Module):
        def __init__(self):
            super().__init__()
            self.features = pol.features_extractor
            self.mlp = pol.mlp_extractor
            self.head = pol.action_net
            self.register_buffer("mean", mean)
            self.register_buffer("std", std)

        def forward(self, obs):
            x = torch.clamp((obs - self.mean) / self.std, -clip, clip)
            x = self.features(x)
            x = self.mlp.forward_actor(x)
            return torch.clamp(self.head(x), -1.0, 1.0)

    net = Policy()
    was_training = pol.training
    net.eval()
    dummy = torch.zeros(1, mean.shape[0])
    kw = dict(input_names=["obs"], output_names=["action"], opset_version=17, do_constant_folding=True)
    buf = io.BytesIO()
    try:
        with torch.no_grad():
            try:
                torch.onnx.export(net, (dummy,), buf, dynamo=False, **kw)
            except TypeError:
                torch.onnx.export(net, (dummy,), buf, **kw)
    finally:
        pol.train(was_training)
    m = onnx.load_from_string(buf.getvalue())
    del m.metadata_props[:]
    e = m.metadata_props.add()
    e.key, e.value = "mjstudio_env", json.dumps(spec, ensure_ascii=False)
    return m.SerializeToString(), net


def export(run_dir: str, spec_path: str, out_path: str) -> str:
    import numpy as np
    import torch
    from stable_baselines3 import PPO

    model = PPO.load(os.path.join(run_dir, "model.zip"), device="cpu")
    with open(os.path.join(run_dir, "vecnormalize.pkl"), "rb") as f:
        vn = pickle.load(f)
    with open(spec_path, encoding="utf-8") as f:
        spec = json.load(f)
    data, net = build_onnx(model.policy, vn.obs_rms.mean, vn.obs_rms.var, vn.epsilon, vn.clip_obs, spec)
    with open(out_path, "wb") as f:
        f.write(data)
    n = int(np.asarray(vn.obs_rms.mean).shape[0])

    # 확인: PyTorch 와 ONNX(onnxruntime) 결과 비교
    try:
        import onnxruntime as ort
        x = np.random.default_rng(0).normal(size=(1, n)).astype(np.float32)
        with torch.no_grad():
            y1 = net(torch.from_numpy(x)).numpy()
        y2 = ort.InferenceSession(data, providers=["CPUExecutionProvider"]).run(None, {"obs": x})[0]
        print(f"ONNX 확인: 최대 오차 {np.abs(y1 - y2).max():.2e}")
    except ImportError:
        pass
    print("ONNX 저장:", out_path, f"(관측 {n}, 행동 {model.action_space.shape[0]})")
    return out_path


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("run", help="runs/<폴더> (model.zip, vecnormalize.pkl 이 있는 곳)")
    ap.add_argument("--spec", default=os.path.join(HERE, "env.json"))
    ap.add_argument("--out", default=os.path.join(HERE, "policy.onnx"))
    a = ap.parse_args()
    export(a.run, a.spec, a.out)
