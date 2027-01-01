# -*- coding: utf-8 -*-
"""학습 실시간 보기: 학습하는 동안 최신 정책과 진행 상황을 MuJoCo Studio 에 알려 준다.

train.py 가 자동으로 켠다 (끄려면 --live-port 0).
    http://127.0.0.1:8765/status       진행 상황 JSON
    http://127.0.0.1:8765/policy.onnx  최신 정책 (과제 명세 포함)
    http://127.0.0.1:8765/env.json     과제 명세

MuJoCo Studio → 🧠 강화학습 → 🎓 학습 탭 → '📡 학습 실시간 보기' 에서 연결하면
새 정책이 나올 때마다 3D 화면의 로봇이 그 정책으로 바뀌고, 학습 곡선이 그려진다.
이 컴퓨터(127.0.0.1)에서만 접속할 수 있다.
"""
from __future__ import annotations

import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from stable_baselines3.common.callbacks import BaseCallback

from export_onnx import build_onnx


class LiveServer:
    def __init__(self, port: int, spec: dict, total: int):
        self.spec_bytes = json.dumps(spec, ensure_ascii=False).encode("utf-8")
        self.lock = threading.Lock()
        self.policy = b""
        self.status = {
            "app": "mjstudio-rl", "version": 0, "policy_steps": 0, "timesteps": 0, "total": int(total),
            "fps": 0, "ep_rew_mean": None, "ep_len_mean": None, "history": [], "done": False,
            "started": time.time(), "name": spec.get("name", ""),
        }
        srv = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *a):  # 조용히
                pass

            def _head(self, code: int, ctype: str, n: int):
                self.send_response(code)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(n))
                self.send_header("Cache-Control", "no-store")
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Private-Network", "true")
                self.end_headers()

            def do_OPTIONS(self):
                self.send_response(204)
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "*")
                self.send_header("Access-Control-Allow-Private-Network", "true")
                self.end_headers()

            def do_GET(self):
                path = self.path.split("?")[0]
                with srv.lock:
                    if path == "/status":
                        body, ctype = json.dumps(srv.status, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8"
                    elif path == "/policy.onnx" and srv.policy:
                        body, ctype = srv.policy, "application/octet-stream"
                    elif path == "/env.json":
                        body, ctype = srv.spec_bytes, "application/json; charset=utf-8"
                    else:
                        body, ctype = b"not found", "text/plain"
                        self._head(404, ctype, len(body))
                        self.wfile.write(body)
                        return
                self._head(200, ctype, len(body))
                self.wfile.write(body)

        self.httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
        self.httpd.daemon_threads = True
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def update(self, **kw):
        with self.lock:
            self.status.update(kw)

    def set_policy(self, data: bytes, steps: int):
        with self.lock:
            self.policy = data
            self.status["version"] += 1
            self.status["policy_steps"] = int(steps)

    def close(self):
        try:
            self.httpd.shutdown()
            self.httpd.server_close()
        except Exception:
            pass


def start_server(port: int, spec: dict, total: int) -> LiveServer | None:
    if port <= 0:
        return None
    try:
        return LiveServer(port, spec, total)
    except OSError as e:
        print(f"[실시간 보기] 포트 {port} 를 열지 못해 끕니다 ({e}). 다른 학습이 돌고 있으면 --live-port 8766 처럼 바꾸세요.")
        return None


class LiveCallback(BaseCallback):
    """롤아웃마다 진행 상황을, every 초마다 최신 정책(ONNX)을 LiveServer 에 올린다."""

    def __init__(self, server: LiveServer, spec: dict, every: float = 20.0):
        super().__init__()
        self.server, self.spec, self.every = server, spec, max(2.0, float(every))
        self.last = 0.0
        self.t0 = time.time()
        self.n0 = 0
        self.history: list[list[float]] = []

    def _on_training_start(self):
        self.t0, self.n0 = time.time(), self.num_timesteps

    def _on_step(self) -> bool:
        return True

    def _on_rollout_end(self):
        buf = self.model.ep_info_buffer
        rew = float(sum(e["r"] for e in buf) / len(buf)) if buf else None
        ln = float(sum(e["l"] for e in buf) / len(buf)) if buf else None
        if rew is not None:
            self.history.append([int(self.num_timesteps), round(rew, 4), round(ln, 2)])
            if len(self.history) > 600:  # 오래된 점은 솎아 낸다
                self.history = self.history[::2]
        fps = (self.num_timesteps - self.n0) / max(1e-6, time.time() - self.t0)
        self.server.update(timesteps=int(self.num_timesteps), fps=round(fps), ep_rew_mean=rew, ep_len_mean=ln, history=self.history)
        if time.time() - self.last >= self.every:
            self.publish()

    def publish(self):
        self.last = time.time()
        try:
            vn = self.model.get_vec_normalize_env()
            if vn is None:
                import numpy as np
                n = self.model.observation_space.shape[0]
                data, _ = build_onnx(self.model.policy, np.zeros(n), np.ones(n), 0.0, 1e9, self.spec)
            else:
                data, _ = build_onnx(self.model.policy, vn.obs_rms.mean, vn.obs_rms.var, vn.epsilon, vn.clip_obs, self.spec)
            self.server.set_policy(data, self.num_timesteps)
        except Exception as e:  # 실시간 보기 때문에 학습이 멈추면 안 된다
            print(f"[실시간 보기] 정책 내보내기 실패: {e}")
