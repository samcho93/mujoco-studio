"""
로봇 거북이(방사거북 외형) MJCF 생성기.

동영상 분석으로 추정한 치수(단안 영상이라 절대 크기는 추정치)를 아래 PARAMS에서
바꾼 뒤 실행하면 robot_tortoise.xml 이 다시 만들어집니다.

    python build_tortoise.py
"""
import math
from pathlib import Path

import numpy as np
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from grass_field import GRASS_ASSET, TORTOISE_PRINTS, patch_xml, tortoise_patches  # noqa: E402
_HF_ASSET, _HF_GEOMS = patch_xml(tortoise_patches(), res=0.12, edge=0.8, friction="1.0 0.02 0.002", material="grass_soft")

# ---------------------------------------------------------------------------
# 치수 (단위: m, kg) — 영상 속 풀·낙엽 크기를 기준으로 한 추정값
# ---------------------------------------------------------------------------
PARAMS = dict(
    shell_half_len=0.36,     # 등껍질 반길이 (전체 길이 ≈ 0.72 m)
    shell_half_wid=0.28,     # 등껍질 반폭
    shell_height=0.26,       # 테두리 위 돔 높이 (방사거북 특유의 높은 돔)
    plastron_depth=0.07,     # 테두리 아래 배껍질 두께
    stand_height=0.20,       # 서 있을 때 등껍질 테두리 높이
    shell_mass=13.5,
    # 앞다리: 앞쪽으로 뻗은 위팔 + 수직 아래팔 (코끼리형 기둥)
    front_shoulder=(0.20, 0.19, -0.03),
    front_yaw_deg=30.0,      # 위팔이 앞-바깥쪽으로 벌어진 각
    upper_arm_len=0.20,
    forearm_len=0.10,
    # 뒷다리: 앞다리를 거울처럼 뒤집은 구조. 고무 덮개에서 뒤-바깥쪽으로 거의 수평하게
    # 뻗은 넓적다리 → 무릎에서 꺾여 수직으로 내려오는 굵은 기둥(코끼리 발).
    hind_hip=(-0.22, 0.17, -0.03),
    hind_yaw_deg=150.0,      # 넓적다리 방향 (180 = 정뒤, 150 = 뒤-바깥 30°)
    thigh_len=0.13,
    leg_mass=(0.7, 0.6),     # (위쪽 마디, 아래쪽 마디)
)

SKIN = "0.80 0.62 0.34 1"       # 다리·머리 피부 (황갈색)
SKIN_DARK = "0.55 0.40 0.20 1"
RUBBER = "0.18 0.18 0.20 1"     # 관절 고무 주름 덮개
SHELL = "0.16 0.19 0.12 1"      # 등껍질 바탕 (짙은 올리브)
YELLOW = "0.93 0.72 0.18 1"     # 방사 무늬


def f(x):
    return f"{x:.4g}"


def v3(v):
    return " ".join(f(x) for x in v)


def quat_from_z(normal, ray_angle=0.0):
    """geom의 z축을 normal에 맞추고, 접평면에서 ray_angle만큼 돌린 쿼터니언."""
    z = np.asarray(normal, float)
    z /= np.linalg.norm(z)
    ref = np.array([0.0, 0.0, 1.0]) if abs(z[2]) < 0.95 else np.array([1.0, 0.0, 0.0])
    x = np.cross(ref, z)
    x /= np.linalg.norm(x)
    y = np.cross(z, x)
    c, s = math.cos(ray_angle), math.sin(ray_angle)
    x, y = c * x + s * y, -s * x + c * y
    m = np.stack([x, y, z], axis=1)  # columns
    tr = m.trace()
    if tr > 0:
        S = math.sqrt(tr + 1.0) * 2
        q = [0.25 * S, (m[2, 1] - m[1, 2]) / S, (m[0, 2] - m[2, 0]) / S, (m[1, 0] - m[0, 1]) / S]
    elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
        S = math.sqrt(1.0 + m[0, 0] - m[1, 1] - m[2, 2]) * 2
        q = [(m[2, 1] - m[1, 2]) / S, 0.25 * S, (m[0, 1] + m[1, 0]) / S, (m[0, 2] + m[2, 0]) / S]
    elif m[1, 1] > m[2, 2]:
        S = math.sqrt(1.0 + m[1, 1] - m[0, 0] - m[2, 2]) * 2
        q = [(m[0, 2] - m[2, 0]) / S, (m[0, 1] + m[1, 0]) / S, 0.25 * S, (m[1, 2] + m[2, 1]) / S]
    else:
        S = math.sqrt(1.0 + m[2, 2] - m[0, 0] - m[1, 1]) * 2
        q = [(m[1, 0] - m[0, 1]) / S, (m[0, 2] + m[2, 0]) / S, (m[1, 2] + m[2, 1]) / S, 0.25 * S]
    return np.array(q) / np.linalg.norm(q)


def dome_points(a, b, c, rings=10, segs=28, sign=1.0, flare=1.03):
    pts = []
    for i in range(rings + 1):
        th = (math.pi / 2) * i / rings
        r = math.cos(th) * (flare if i == 0 else 1.0)
        for j in range(segs if i < rings else 1):
            ph = 2 * math.pi * j / segs
            pts.append((a * r * math.cos(ph), b * r * math.sin(ph), sign * c * math.sin(th)))
    return " ".join(f(x) for p in pts for x in p)


def surface(a, b, c, az, el):
    """돔(반타원체) 표면의 점과 바깥 법선."""
    p = np.array([a * math.cos(el) * math.cos(az), b * math.cos(el) * math.sin(az), c * math.sin(el)])
    n = np.array([p[0] / a**2, p[1] / b**2, p[2] / c**2])
    return p, n / np.linalg.norm(n)


def star(name, a, b, c, az, el, size, rays=7, ray_len=None):
    """방사거북 무늬: 노란 중심(areola) + 바깥으로 뻗는 노란 줄."""
    p, n = surface(a, b, c, az, el)
    out = []
    q = quat_from_z(n)
    out.append(f'<geom name="{name}" class="pattern" type="ellipsoid" size="{f(size)} {f(size * 0.8)} 0.004" '
               f'pos="{v3(p + n * 0.003)}" quat="{v3(q)}"/>')
    rl = ray_len or size * 1.25
    for k in range(rays):
        ang = 2 * math.pi * k / rays + 0.3
        qk = quat_from_z(n, ang)
        # 접평면에서 ang 방향으로 rl/2 만큼 떨어진 곳에 가는 박스
        zx = np.cross([0, 0, 1] if abs(n[2]) < 0.95 else [1, 0, 0], n)
        zx /= np.linalg.norm(zx)
        zy = np.cross(n, zx)
        d = math.cos(ang) * zx + math.sin(ang) * zy
        pos = p + n * 0.003 + d * (size * 0.75 + rl / 2)
        out.append(f'<geom class="pattern" type="box" size="{f(rl / 2)} {f(size * 0.30)} 0.003" pos="{v3(pos)}" quat="{v3(qk)}"/>')
    return out


def build(P=PARAMS):
    a, b, c = P["shell_half_len"], P["shell_half_wid"], P["shell_height"]
    H = P["stand_height"]
    m_up, m_lo = P["leg_mass"]

    # ---- 등껍질 무늬 (척추판 5 + 늑판 4x2 + 가장자리 22) ----
    pattern = []
    for i, x in enumerate([-0.62, -0.31, 0.0, 0.31, 0.62]):          # 척추판: 정수리 라인
        el = math.radians(78 - abs(x) * 30)
        pattern += star(f"vertebral_{i}", a, b, c, math.radians(0 if x >= 0 else 180) if abs(x) > 0.01 else 0.0,
                        el if abs(x) > 0.01 else math.radians(89), 0.035)
    for side in (1, -1):
        for i, az in enumerate([35, 72, 108, 145]):                     # 늑판: 옆면
            pattern += star(f"costal_{'l' if side > 0 else 'r'}{i}", a, b, c, math.radians(az) * side,
                            math.radians(42), 0.032)
    for k in range(22):                                                 # 가장자리판: 테두리 노란 삼각
        az = 2 * math.pi * (k + 0.5) / 22
        p, n = surface(a * 1.025, b * 1.025, c, az, math.radians(6))
        pattern.append(f'<geom class="pattern" type="box" size="0.012 0.012 0.003" pos="{v3(p + n * 0.004)}" '
                       f'quat="{v3(quat_from_z(n, math.pi / 4))}"/>')
    # 척추판 가장 위쪽 한 개는 정수리
    pattern_xml = "\n        ".join(pattern)

    fs = P["front_shoulder"]
    hh = P["hind_hip"]
    ua, fa = P["upper_arm_len"], P["forearm_len"]
    tl = P["thigh_len"]

    def front_leg(side):
        s = 1 if side == "l" else -1
        yaw = P["front_yaw_deg"] * s
        # 발바닥이 지면(z=0)에 닿도록 아래팔 길이로 높이 보정
        elbow_z = -0.02
        foot_z = -(H + fs[2] + elbow_z) + 0.03
        return f"""
      <!-- 앞다리 ({'왼쪽' if s > 0 else '오른쪽'}): 앞-바깥으로 뻗은 위팔 + 수직 아래팔 -->
      <body name="front_{side}_upper" pos="{f(fs[0])} {f(fs[1] * s)} {f(fs[2])}" euler="0 0 {f(yaw)}">
        <joint name="front_{side}_yaw" class="leg" axis="0 0 1" range="-35 35"/>
        <joint name="front_{side}_pitch" class="leg" axis="0 1 0" range="-45 25"/>
        <geom name="front_{side}_sleeve" class="vis" type="cylinder" size="0.058 0.035" pos="0.03 0 0" zaxis="1 0 0" rgba="{RUBBER}"/>
        <geom name="front_{side}_upper_geom" class="limb" type="capsule" fromto="0 0 0 {f(ua)} 0 {f(elbow_z)}" size="0.045" mass="{f(m_up)}"/>
        <body name="front_{side}_fore" pos="{f(ua)} 0 {f(elbow_z)}">
          <joint name="front_{side}_elbow" class="leg" axis="0 1 0" range="-40 60"/>
          <geom name="front_{side}_fore_geom" class="limb" type="capsule" fromto="0 0 0 0 0 {f(foot_z + 0.03)}" size="0.052" mass="{f(m_lo)}"/>
          <geom name="front_{side}_scales" class="vis" type="ellipsoid" size="0.058 0.06 0.05" pos="0.005 0 {f(foot_z / 2)}" rgba="{SKIN_DARK}"/>
          <geom name="front_{side}_foot" class="foot" type="ellipsoid" size="0.06 0.055 0.03" pos="0.012 0 {f(foot_z)}"/>
          <geom class="vis" type="box" size="0.012 0.008 0.01" pos="0.07 0.025 {f(foot_z - 0.012)}" rgba="0.9 0.85 0.7 1"/>
          <geom class="vis" type="box" size="0.012 0.008 0.01" pos="0.072 0 {f(foot_z - 0.012)}" rgba="0.9 0.85 0.7 1"/>
          <geom class="vis" type="box" size="0.012 0.008 0.01" pos="0.07 -0.025 {f(foot_z - 0.012)}" rgba="0.9 0.85 0.7 1"/>
          <site name="front_{side}_foot_site" type="ellipsoid" pos="0.012 0 {f(foot_z)}" size="0.068 0.063 0.04" rgba="1 0.2 0.2 0.2" group="4"/>
        </body>
      </body>"""

    def hind_leg(side):
        s = 1 if side == "l" else -1
        yaw = P["hind_yaw_deg"] * s
        knee_z = -0.02
        foot_z = -(H + hh[2] + knee_z) + 0.03
        return f"""
      <!-- 뒷다리 ({'왼쪽' if s > 0 else '오른쪽'}): 뒤-바깥으로 거의 수평하게 뻗은 넓적다리 + 무릎에서 꺾인 수직 기둥 -->
      <body name="hind_{side}_thigh" pos="{f(hh[0])} {f(hh[1] * s)} {f(hh[2])}" euler="0 0 {f(yaw)}">
        <joint name="hind_{side}_yaw" class="leg" axis="0 0 1" range="-35 35"/>
        <joint name="hind_{side}_pitch" class="leg" axis="0 1 0" range="-45 25"/>
        <geom name="hind_{side}_sleeve" class="vis" type="cylinder" size="0.06 0.04" pos="0.035 0 0" zaxis="1 0 0" rgba="{RUBBER}"/>
        <geom name="hind_{side}_thigh_geom" class="limb" type="capsule" fromto="0 0 0 {f(tl)} 0 {f(knee_z)}" size="0.05" mass="{f(m_up)}"/>
        <body name="hind_{side}_shank" pos="{f(tl)} 0 {f(knee_z)}">
          <joint name="hind_{side}_knee" class="leg" axis="0 1 0" range="-40 60"/>
          <geom name="hind_{side}_column" class="limb" type="capsule" fromto="0 0 0.01 0 0 {f(foot_z + 0.04)}" size="0.062" mass="{f(m_lo)}"/>
          <geom name="hind_{side}_ankle" class="vis" type="cylinder" size="0.066 0.025" pos="0 0 {f(foot_z + 0.04)}" rgba="{SKIN_DARK}"/>
          <geom name="hind_{side}_foot" class="foot" type="ellipsoid" size="0.068 0.066 0.03" pos="0 0 {f(foot_z)}"/>
          <geom class="vis" type="box" size="0.01 0.008 0.01" pos="0.062 0.02 {f(foot_z - 0.01)}" rgba="0.9 0.85 0.7 1"/>
          <geom class="vis" type="box" size="0.01 0.008 0.01" pos="0.062 -0.02 {f(foot_z - 0.01)}" rgba="0.9 0.85 0.7 1"/>
          <site name="hind_{side}_foot_site" type="ellipsoid" pos="0 0 {f(foot_z)}" size="0.076 0.074 0.04" rgba="1 0.2 0.2 0.2" group="4"/>
        </body>
      </body>"""

    legs = front_leg("l") + front_leg("r") + hind_leg("l") + hind_leg("r")

    acts = []
    for leg in ("front_l", "front_r"):
        for j in ("yaw", "pitch", "elbow"):
            acts.append(f'<position name="{leg}_{j}_act" joint="{leg}_{j}" class="servo"/>')
    for leg in ("hind_l", "hind_r"):
        for j in ("yaw", "pitch", "knee"):
            acts.append(f'<position name="{leg}_{j}_act" joint="{leg}_{j}" class="servo"/>')
    for j, kp in (("neck_yaw", 40), ("neck_pitch", 40)):
        acts.append(f'<position name="{j}_act" joint="{j}" kp="{kp}" kv="2" ctrlrange="-0.6 0.6" forcerange="-20 20"/>')
    acts.append('<position name="neck_extend_act" joint="neck_extend" kp="400" kv="20" ctrlrange="-0.07 0.02" forcerange="-60 60"/>')

    sensors = []
    for leg in ("front_l", "front_r", "hind_l", "hind_r"):
        sensors.append(f'<touch name="{leg}_contact" site="{leg}_foot_site"/>')

    xml = f"""<mujoco model="robot_tortoise">
  <!--
    로봇 거북이 (방사거북 외형) — 동영상(KakaoTalk_20261215_092848608.mp4) 분석으로 만든 모델.
    · 등껍질: 높은 반타원체 돔(볼록 메시) + 배껍질 + 방사형 노란 무늬(시각 전용)
    · 앞다리 2개: 어깨 yaw/pitch + 팔꿈치 (위팔은 앞-바깥으로 뻗고 아래팔은 수직 기둥)
    · 뒷다리 2개: 고관절 yaw/pitch + 무릎 (뒤-바깥으로 거의 수평한 넓적다리 + 꺾여 내려오는 기둥, 앞다리의 거울형)
    · 목: yaw/pitch + 넣고 빼기(slide) — 영상의 목 주름 덮개
    · 액추에이터: 위치 서보 15개, 발 접촉 센서 4개
    치수는 단안 영상에서 추정한 값입니다. build_tortoise.py 의 PARAMS로 조정하세요.
    walk.py 로 영상과 같은 느린 측면순서(lateral-sequence) 걸음을 재생할 수 있습니다.
  -->
  <compiler angle="degree" autolimits="true"/>
  <option timestep="0.002" integrator="implicitfast"/>

  <default>
    <default class="leg">
      <joint type="hinge" damping="3" armature="0.05" frictionloss="0.2"/>
    </default>
    <default class="servo">
      <position kp="300" kv="15" ctrlrange="-1.4 1.4" forcerange="-80 80"/>
    </default>
    <default class="limb">
      <geom rgba="{SKIN}" contype="1" conaffinity="1" condim="3"/>
    </default>
    <default class="foot">
      <geom rgba="{SKIN_DARK}" friction="1.2 0.02 0.002" condim="4" mass="0.15"/>
    </default>
    <default class="vis">
      <geom contype="0" conaffinity="0" group="1" density="0"/>
    </default>
    <default class="pattern">
      <geom contype="0" conaffinity="0" group="1" density="0" rgba="{YELLOW}"/>
    </default>
  </default>

  <asset>
    <mesh name="carapace" vertex="{dome_points(a, b, c)}"/>
    <mesh name="plastron" vertex="{dome_points(a * 0.88, b * 0.86, P['plastron_depth'], rings=4, sign=-1.0, flare=1.0)}"/>
  </asset>

  <worldbody>
    <body name="shell" pos="0 0 {f(H)}">
      <freejoint name="root"/>
      <!-- 등껍질 (돔) + 배껍질 -->
      <geom name="carapace" type="mesh" mesh="carapace" rgba="{SHELL}" mass="{f(P['shell_mass'] * 0.75)}"/>
      <geom name="plastron" type="mesh" mesh="plastron" rgba="0.62 0.50 0.28 1" mass="{f(P['shell_mass'] * 0.25)}"/>
      <geom name="rim" class="vis" type="ellipsoid" size="{f(a * 1.035)} {f(b * 1.035)} 0.02" pos="0 0 0.005" rgba="0.55 0.45 0.15 1"/>
      <site name="imu" pos="0 0 0" size="0.01"/>
      <camera name="follow" mode="trackcom" pos="1.1 -1.2 0.7" xyaxes="0.74 0.67 0 -0.25 0.28 0.93"/>
      <!-- 방사 무늬 -->
      <body name="pattern">
        {pattern_xml}
      </body>

      <!-- 목과 머리: 영상처럼 고무 주름 덮개 안에서 돌리고 넣고 뺄 수 있음 -->
      <body name="neck" pos="{f(a * 0.88)} 0 0.005">
        <joint name="neck_extend" type="slide" axis="1 0 0" range="-0.07 0.02" damping="20"/>
        <joint name="neck_yaw" axis="0 0 1" range="-35 35" damping="1" armature="0.01"/>
        <joint name="neck_pitch" axis="0 1 0" range="-30 30" damping="1" armature="0.01"/>
        <geom name="collar" class="vis" type="cylinder" size="0.065 0.035" pos="0.01 0 0" zaxis="1 0 0" rgba="{RUBBER}"/>
        <geom name="neck_geom" class="limb" type="capsule" fromto="0 0 0 0.10 0 0.02" size="0.046" mass="0.3"/>
        <body name="head" pos="0.14 0 0.035">
          <geom name="head_geom" class="limb" type="ellipsoid" size="0.085 0.058 0.05" mass="0.4"/>
          <geom name="head_scales" class="vis" type="ellipsoid" size="0.07 0.058 0.032" pos="-0.008 0 0.026" rgba="{SKIN_DARK}"/>
          <geom name="beak" class="vis" type="ellipsoid" size="0.028 0.034 0.022" pos="0.068 0 -0.016" rgba="0.70 0.55 0.30 1"/>
          <geom name="eye_l" class="vis" type="sphere" size="0.01" pos="0.042 0.043 0.02" rgba="0.08 0.06 0.03 1"/>
          <geom name="eye_r" class="vis" type="sphere" size="0.01" pos="0.042 -0.043 0.02" rgba="0.08 0.06 0.03 1"/>
          <site name="head_site" pos="0.08 0 0" size="0.01"/>
        </body>
      </body>
{legs}
    </body>
  </worldbody>

  <contact>
    <!-- 다리 위쪽 마디와 등껍질은 고무 덮개로 이어져 서로 충돌하지 않음 -->
    <exclude body1="shell" body2="front_l_upper"/>
    <exclude body1="shell" body2="front_r_upper"/>
    <exclude body1="shell" body2="hind_l_thigh"/>
    <exclude body1="shell" body2="hind_r_thigh"/>
    <exclude body1="shell" body2="hind_l_shank"/>
    <exclude body1="shell" body2="hind_r_shank"/>
    <exclude body1="shell" body2="front_l_fore"/>
    <exclude body1="shell" body2="front_r_fore"/>
    <exclude body1="shell" body2="neck"/>
    <exclude body1="shell" body2="head"/>
  </contact>

  <actuator>
    {chr(10).join('    ' + x for x in acts).strip()}
  </actuator>

  <sensor>
    {chr(10).join('    ' + x for x in sensors).strip()}
    <framequat name="body_orientation" objtype="site" objname="imu"/>
    <framepos name="body_position" objtype="site" objname="imu"/>
    <velocimeter name="body_velocity" site="imu"/>
  </sensor>

  <keyframe>
    <key name="stand" qpos="0 0 {f(H)} 1 0 0 0 {' '.join(['0'] * 15)}"/>
  </keyframe>
</mujoco>
"""
    return xml


SCENE = """<mujoco model="robot_tortoise_scene">
  <!-- 잔디밭 장면: 이 파일을 열면 거북이가 바닥 위에 섭니다 -->
  <include file="robot_tortoise.xml"/>
  <statistic center="0 0 0.25" extent="1.2"/>
  <visual>
    <headlight diffuse="0.6 0.6 0.6" ambient="0.35 0.35 0.35" specular="0 0 0"/>
    <global azimuth="-130" elevation="-25"/>
  </visual>
  <asset>
    <texture type="skybox" builtin="gradient" rgb1="0.75 0.85 0.95" rgb2="0.95 0.95 0.9" width="512" height="512"/>
""" + GRASS_ASSET + "\n" + _HF_ASSET + """
  </asset>
  <worldbody>
    <light pos="2 -2 2" dir="-0.7 0.55 -0.45" directional="true" castshadow="true" diffuse="0.9 0.9 0.82"/>
    <geom name="ground" type="plane" size="0 0 0.05" material="grass_soft" friction="1.0 0.02 0.002"/>
""" + _HF_GEOMS + """
  </worldbody>
</mujoco>
"""

def full_scene():
    """include 없이 한 파일로 된 장면 (웹 Studio 라이브러리용)."""
    robot = build()
    head, rest = robot.split("<asset>", 1)
    extra_asset = """<asset>
    <texture type="skybox" builtin="gradient" rgb1="0.75 0.85 0.95" rgb2="0.95 0.95 0.9" width="512" height="512"/>
""" + GRASS_ASSET + "\n" + _HF_ASSET + """"""
    visual = """  <statistic center="0 0 0.25" extent="1.2"/>
  <visual>
    <headlight diffuse="0.6 0.6 0.6" ambient="0.35 0.35 0.35" specular="0 0 0"/>
    <global azimuth="-130" elevation="-25"/>
  </visual>
"""
    out = head.replace("  <default>", visual + "  <default>", 1) + extra_asset + rest
    out = out.replace("  <worldbody>\n", """  <worldbody>
    <light pos="2 -2 2" dir="-0.7 0.55 -0.45" directional="true" castshadow="true" diffuse="0.9 0.9 0.82"/>
    <geom name="ground" type="plane" size="0 0 0.05" material="grass_soft" friction="1.0 0.02 0.002"/>
""" + _HF_GEOMS + """
""", 1)
    return out


if __name__ == "__main__":
    here = Path(__file__).parent
    (here / "robot_tortoise.xml").write_text(build(), encoding="utf-8")
    (here / "scene.xml").write_text(SCENE.replace("</mujoco>", TORTOISE_PRINTS + "</mujoco>"), encoding="utf-8")
    (here / "robot_tortoise_full.xml").write_text(full_scene().replace("</mujoco>", TORTOISE_PRINTS + "</mujoco>"), encoding="utf-8")
    print("wrote robot_tortoise.xml, scene.xml, robot_tortoise_full.xml")
