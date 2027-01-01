# -*- coding: utf-8 -*-
"""MuJoCo Studio 강화학습 환경 (Gymnasium).

MuJoCo Studio 의 🧠 강화학습 화면에서 정의한 과제(env.json)를 그대로 읽어
관측·행동·보상·종료를 브라우저(src/core/rl.ts)와 같은 식으로 계산한다.
식을 바꾸면 두 파일을 함께 고쳐야 한다 — check_env.py 로 일치 여부를 확인할 수 있다.

    from studio_env import StudioEnv
    env = StudioEnv("env.json")
"""
from __future__ import annotations

import json
import math
import os

import gymnasium as gym
import mujoco
import numpy as np

AXIS = {"x": (1.0, 0.0), "-x": (-1.0, 0.0), "y": (0.0, 1.0), "-y": (0.0, -1.0)}


def _find(model, objtype, name: str) -> int:
    if not name:
        return -1
    if name.startswith("#") and name[1:].isdigit():
        return int(name[1:])
    return mujoco.mj_name2id(model, objtype, name)


def _has_limbs(m, b: int) -> bool:
    """바디 b 아래(자신 제외)에 hinge·slide 관절이 있는지"""
    for j in range(m.njnt):
        jb = m.jnt_bodyid[j]
        if jb != b and m.body_rootid[jb] == b and m.jnt_type[j] in (mujoco.mjtJoint.mjJNT_SLIDE, mujoco.mjtJoint.mjJNT_HINGE):
            return True
    return False


def _free_root(m) -> int:
    """free joint 가 달린 첫 최상위 바디 중 관절 달린 몸 (브라우저 rl.ts freeRoot 와 같음)"""
    for b in range(1, m.nbody):
        if m.body_rootid[b] == b and m.body_jntnum[b] > 0 and m.jnt_type[m.body_jntadr[b]] == mujoco.mjtJoint.mjJNT_FREE and _has_limbs(m, b):
            return b
    return -1


def _rl_joints(m) -> list[int]:
    return [j for j in range(m.njnt) if m.jnt_type[j] in (mujoco.mjtJoint.mjJNT_SLIDE, mujoco.mjtJoint.mjJNT_HINGE)]


class StudioEnv(gym.Env):
    metadata = {"render_modes": ["human", "rgb_array"], "render_fps": 50}

    def __init__(self, spec_path: str = "env.json", render_mode: str | None = None, seed: int | None = None, randomize: bool = True):
        with open(spec_path, encoding="utf-8") as f:
            self.spec = json.load(f)
        s = self.spec
        base = os.path.dirname(os.path.abspath(spec_path))
        self.model = mujoco.MjModel.from_xml_path(os.path.join(base, s["model"]))
        self.data = mujoco.MjData(self.model)
        m = self.model
        self.randomize = randomize
        self.render_mode = render_mode
        self._renderer = None
        self._viewer = None

        self.body = _find(m, mujoco.mjtObj.mjOBJ_BODY, s.get("body", ""))
        self.site = _find(m, mujoco.mjtObj.mjOBJ_SITE, s.get("site", ""))
        self.root = _free_root(m)
        self.root_dof = int(m.jnt_dofadr[m.body_jntadr[self.root]]) if self.root >= 0 else -1
        joints = _rl_joints(m)
        self.jq = np.array([m.jnt_qposadr[j] for j in joints], dtype=int)
        self.jd = np.array([m.jnt_dofadr[j] for j in joints], dtype=int)
        a = s["action"]
        self.acts = np.array([_find(m, mujoco.mjtObj.mjOBJ_ACTUATOR, n) for n in a["actuators"]], dtype=int)
        if (self.acts < 0).any():
            raise ValueError("행동 목록에 모델에 없는 액추에이터가 있습니다")
        lim = m.actuator_ctrllimited[self.acts].astype(bool)
        rng = m.actuator_ctrlrange[self.acts]
        self.lo = np.where(lim, rng[:, 0], -1.0)
        self.hi = np.where(lim, rng[:, 1], 1.0)
        self.home = np.array(a.get("home", [0.0] * len(self.acts)), dtype=float)
        self.act_dim = len(self.acts)
        self.frame_skip = max(1, int(round(s["frame_skip"])))
        self.ctrl_dt = self.frame_skip * m.opt.timestep
        self.max_steps = max(1, int(round(s["episode_s"] / self.ctrl_dt)))
        r = s.get("random") or {}
        self.push_every = max(1, int(round(r["push_every"] / self.ctrl_dt))) if r.get("push_every", 0) > 0 else 0
        self.nominal = (m.geom_friction.copy(), m.body_mass.copy(), m.body_inertia.copy())
        self.np_random_ = np.random.default_rng(seed)

        self.last_action = np.zeros(self.act_dim)
        self.prev_action = np.zeros(self.act_dim)
        self.target = np.zeros(3)
        self.steps = 0
        self.ret = 0.0
        self.q_ref = np.zeros(len(self.jq))
        self._reset_nominal()
        self.prev_pos = self._pos()
        self.prev_yaw = self._yaw()
        obs_dim = len(self._observe())
        self.observation_space = gym.spaces.Box(-np.inf, np.inf, shape=(obs_dim,), dtype=np.float32)
        self.action_space = gym.spaces.Box(-1.0, 1.0, shape=(self.act_dim,), dtype=np.float32)

    # ---------- 조회 ----------
    def _pos(self):
        if self.body < 0:
            return np.zeros(3)
        return self.data.xpos[self.body].copy()

    def _yaw(self):
        if self.body < 0:
            return 0.0
        x = self.data.xmat[self.body]
        return math.atan2(x[3], x[0])

    def effector(self):
        if self.site >= 0:
            return self.data.site_xpos[self.site].copy()
        return self._pos()

    # ---------- 리셋 ----------
    def _reset_nominal(self):
        m, d, k = self.model, self.data, self.spec["init"]["key"]
        if 0 <= k < m.nkey:
            mujoco.mj_resetDataKeyframe(m, d, k)
        else:
            mujoco.mj_resetData(m, d)
        self.q_ref = d.qpos[self.jq].copy()

    def _apply_randomization(self, on: bool):
        m, r = self.model, self.spec.get("random") or {}
        f0, m0, i0 = self.nominal
        m.geom_friction[:] = f0
        m.body_mass[:] = m0
        m.body_inertia[:] = i0
        if not on:
            return
        g = self.np_random_
        if r.get("friction"):
            u = g.uniform(*r["friction"])
            m.geom_friction[:, 0] = f0[:, 0] * u
        if r.get("mass"):
            u = g.uniform(r["mass"][0], r["mass"][1], size=m.nbody)
            u[0] = 1.0
            m.body_mass[:] = m0 * u
            m.body_inertia[:] = i0 * u[:, None]

    def reset(self, *, seed=None, options=None):
        super().reset(seed=seed)
        if seed is not None:
            self.np_random_ = np.random.default_rng(seed)
        rand = self.randomize and not (options or {}).get("deterministic", False)
        s, m, d, g = self.spec, self.model, self.data, self.np_random_
        self._apply_randomization(rand)
        self._reset_nominal()
        if rand:
            d.qpos[self.jq] += g.uniform(-1, 1, len(self.jq)) * s["init"]["qpos_noise"]
            d.qvel[self.jd] += g.uniform(-1, 1, len(self.jd)) * s["init"]["qvel_noise"]
        d.ctrl[self.acts] = self.home
        t = s.get("target")
        if t:
            lo, hi = np.array(t["min"], float), np.array(t["max"], float)
            self.target = g.uniform(lo, hi) if rand else (lo + hi) / 2
        mujoco.mj_forward(m, d)
        self.steps = 0
        self.ret = 0.0
        self.last_action[:] = 0
        self.prev_action[:] = 0
        self.prev_pos = self._pos()
        self.prev_yaw = self._yaw()
        return self._observe().astype(np.float32), {}

    # ---------- 관측 ----------
    def _observe(self):
        m, d, b = self.model, self.data, self.body
        out = []
        for o in self.spec["obs"]:
            sc = o.get("scale", 1.0)
            t = o["type"]
            if t == "joint_pos":
                out.append((d.qpos[self.jq] - self.q_ref) * sc)
            elif t == "joint_vel":
                out.append(d.qvel[self.jd] * sc)
            elif t == "body_height":
                out.append([(d.xpos[b, 2] if b >= 0 else 0.0) * sc])
            elif t == "body_gravity":
                out.append(-d.xmat[b, 6:9] * sc if b >= 0 else np.array([0.0, 0.0, -sc]))
            elif t == "root_linvel":
                if self.root < 0:
                    out.append(np.zeros(3))
                else:
                    R = d.xmat[self.root].reshape(3, 3)
                    out.append(R.T @ d.qvel[self.root_dof:self.root_dof + 3] * sc)
            elif t == "root_angvel":
                out.append(d.qvel[self.root_dof + 3:self.root_dof + 6] * sc if self.root_dof >= 0 else np.zeros(3))
            elif t == "last_action":
                out.append(self.last_action * sc)
            elif t == "phase":
                T = o.get("period") or 1.0
                ph = 2 * math.pi * (self.steps * self.ctrl_dt) / T
                out.append([math.sin(ph) * sc, math.cos(ph) * sc])
            elif t == "sensors":
                out.append(d.sensordata * sc)
            elif t == "target_delta":
                out.append((self.target - self.effector()) * sc)
        return np.concatenate([np.asarray(x, dtype=float).ravel() for x in out]) if out else np.zeros(0)

    # ---------- 스텝 ----------
    def _apply_action(self, action):
        a = self.spec["action"]
        x = np.clip(np.nan_to_num(np.asarray(action, dtype=float)), -1.0, 1.0)
        self.prev_action[:] = self.last_action
        self.last_action[:] = x
        if a["mode"] == "range":
            c = self.lo + (x + 1) / 2 * (self.hi - self.lo)
        else:
            c = self.home + x * a["scale"] * (self.hi - self.lo) / 2
        self.data.ctrl[self.acts] = np.clip(c, self.lo, self.hi)
        self.prev_pos = self._pos()
        self.prev_yaw = self._yaw()

    def _evaluate(self):
        m, d, s, dt, b = self.model, self.data, self.spec, self.ctrl_dt, self.body
        self.steps += 1
        p = self._pos()
        v = (p - self.prev_pos) / dt
        cos_tilt = d.xmat[b, 8] if b >= 0 else 1.0
        ax, ay = AXIS.get(s.get("axis", "x"), AXIS["x"])
        terms: dict[str, float] = {}
        reward = 0.0
        for t in s["reward"]:
            k = t["type"]
            r = 0.0
            if k == "alive":
                r = 1.0
            elif k == "forward_vel":
                fv = v[0] * ax + v[1] * ay
                tg = t.get("target") or 0.0
                sg = t.get("sigma") or 0.25
                r = math.exp(-((fv - tg) / sg) ** 2) if tg > 0 else fv
            elif k == "lateral_vel":
                lv = -v[0] * ay + v[1] * ax
                r = -lv * lv
            elif k == "vertical_vel":
                r = -v[2] * v[2]
            elif k == "upright":
                r = cos_tilt
            elif k == "height":
                e = p[2] - (t.get("target") or 0.0)
                r = -e * e
            elif k == "yaw_rate":
                dy = self._yaw() - self.prev_yaw
                w = math.atan2(math.sin(dy), math.cos(dy)) / dt
                r = -w * w
            elif k == "pose":
                r = -float(np.sum((d.qpos[self.jq] - self.q_ref) ** 2))
            elif k == "action_l2":
                r = -float(np.sum(self.last_action ** 2))
            elif k == "action_rate":
                r = -float(np.sum((self.last_action - self.prev_action) ** 2))
            elif k == "joint_vel":
                r = -float(np.sum(d.qvel[self.jd] ** 2))
            elif k == "energy":
                r = -float(np.sum(np.abs(d.actuator_force * d.actuator_velocity)))
            elif k == "reach":
                dist = float(np.linalg.norm(self.effector() - self.target))
                sg = t.get("sigma") or 0.0
                r = math.exp(-(dist / sg) ** 2) if sg > 0 else -dist
            w = t["weight"] * r
            terms[k] = terms.get(k, 0.0) + w
            reward += w
        term = s["term"]
        bad = not np.all(np.isfinite(d.qpos))
        terminated, reason = False, ""
        if bad:
            terminated, reason = True, "nan"
        elif term.get("fall_height", 0) > 0 and b >= 0 and p[2] < term["fall_height"]:
            terminated, reason = True, "fall"
        elif term.get("max_tilt", 0) > 0 and b >= 0 and math.degrees(math.acos(max(-1.0, min(1.0, cos_tilt)))) > term["max_tilt"]:
            terminated, reason = True, "tilt"
        if terminated:
            reward += term.get("penalty", 0.0)
            if term.get("penalty", 0.0):
                terms["penalty"] = term["penalty"]
        if bad:
            reward = term.get("penalty", 0.0)
        truncated = (not terminated) and self.steps >= self.max_steps
        if truncated:
            reason = "time"
        self.ret += reward
        return reward, terms, terminated, truncated, reason

    def _maybe_push(self):
        r = self.spec.get("random") or {}
        if not self.push_every or r.get("push_v", 0) <= 0 or self.root_dof < 0 or self.steps == 0 or self.steps % self.push_every:
            return
        self.data.qvel[self.root_dof:self.root_dof + 2] += self.np_random_.uniform(-1, 1, 2) * r["push_v"]

    def step(self, action, rand: bool | None = None):
        self._apply_action(action)
        for _ in range(self.frame_skip):
            mujoco.mj_step(self.model, self.data)
        reward, terms, terminated, truncated, reason = self._evaluate()
        if self.randomize if rand is None else rand:
            self._maybe_push()
        obs = self._observe().astype(np.float32)
        if self.render_mode == "human":
            self.render()
        return obs, float(reward), terminated, truncated, {"terms": terms, "reason": reason}

    # ---------- 화면 ----------
    def render(self):
        if self.render_mode == "human":
            if self._viewer is None:
                import mujoco.viewer
                self._viewer = mujoco.viewer.launch_passive(self.model, self.data)
            self._viewer.sync()
            return None
        if self.render_mode == "rgb_array":
            if self._renderer is None:
                self._renderer = mujoco.Renderer(self.model, 480, 640)
            self._renderer.update_scene(self.data)
            return self._renderer.render()
        return None

    def close(self):
        if self._viewer is not None:
            self._viewer.close()
            self._viewer = None
        if self._renderer is not None:
            self._renderer.close()
            self._renderer = None
