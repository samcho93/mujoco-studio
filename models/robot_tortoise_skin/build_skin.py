"""메시 거북이 + 로봇 거북이 관절 → MJCF.

segment.py 로 만든 부위별 메시(assets/*.msh, tortoise_skin.png)를 로봇 거북이와 같은
관절·액추에이터 구성(15개 위치 서보, 이름·순서 동일)에 입힌다. 그래서 robot_tortoise/walk.py
와 플레이그라운드 "로봇 거북이 걷기" 스크립트를 그대로 쓸 수 있다.

    python build_skin.py      → scene.xml (바닥 포함, meshdir=assets)
"""
import math
from pathlib import Path

import numpy as np
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from grass_field import GRASS_ASSET, TORTOISE_PRINTS, patch_xml, tortoise_patches  # noqa: E402
_HF_ASSET, _HF_GEOMS = patch_xml(tortoise_patches(), res=0.12, edge=0.8, friction="1.0 0.02 0.002", material="grass_soft")

from rig import RIG, STAND_Z, yaw_of

HERE = Path(__file__).parent
Z = STAND_Z
BALLAST_X = 0.20   # 배터리 위치 (무게중심 조절)
BALLAST_M = 8.0    # 배터리 질량 (등껍질 총 14 kg 중)


def f(x):
    return f"{x:.4g}"


def v3(v):
    return " ".join(f(x) for x in v)


def rotz(v, a):
    c, s = math.cos(a), math.sin(a)
    return (c * v[0] - s * v[1], s * v[0] + c * v[1], v[2])


def leg(name, kind):
    L = RIG[name]
    yaw = yaw_of(name)
    sh = np.array(L["shoulder"]) - (0, 0, Z)
    el_w, ft_w = np.array(L["elbow"]), np.array(L["foot"])
    up = rotz(el_w - np.array(L["shoulder"]), -yaw)          # 어깨→팔꿈치 (다리 좌표)
    foot = rotz(ft_w - el_w, -yaw)                              # 팔꿈치→발 (다리 좌표)
    fz = foot[2] + 0.03                                         # 발 타원체 중심 (바닥 +3cm)
    j1, j2, j3 = ("yaw", "pitch", "elbow") if kind == "front" else ("yaw", "pitch", "knee")
    b1, b2 = (f"{name}_upper", f"{name}_fore") if kind == "front" else (f"{name}_thigh", f"{name}_shank")
    return f"""
      <body name="{b1}" pos="{v3(sh)}" euler="0 0 {f(math.degrees(yaw))}">
        <joint name="{name}_{j1}" class="leg" axis="0 0 1" range="-35 35"/>
        <joint name="{name}_{j2}" class="leg" axis="0 1 0" range="-45 25"/>
        <geom class="col" type="capsule" fromto="0 0 0 {v3(up)}" size="0.04" mass="0.7"/>
        <body name="{b2}" pos="{v3(up)}">
          <joint name="{name}_{j3}" class="leg" axis="0 1 0" range="-40 60"/>
          <geom class="col" type="capsule" fromto="0 0 0 {f(foot[0] * 0.8)} {f(foot[1] * 0.8)} {f(fz + 0.065)}" size="0.045" mass="0.6"/>
          <geom name="{name}_foot" class="foot" type="ellipsoid" size="0.062 0.058 0.03" pos="{f(foot[0])} {f(foot[1])} {f(fz)}"/>
          <site name="{name}_foot_site" type="ellipsoid" pos="{f(foot[0])} {f(foot[1])} {f(fz)}" size="0.07 0.066 0.04" rgba="1 0.2 0.2 0.2" group="4"/>
        </body>
      </body>"""


def build(skin=True):
    skin = SKIN_XML if skin else ""
    hull = np.load(HERE / "assets" / "_shell_hull.npy")
    neck = np.array(RIG["neck"]) - (0, 0, Z)
    legs = "".join(leg(n, n.split("_")[0]) for n in ("front_l", "front_r", "hind_l", "hind_r"))
    acts = []
    for n in ("front_l", "front_r"):
        acts += [f'<position name="{n}_{j}_act" joint="{n}_{j}" class="servo"/>' for j in ("yaw", "pitch", "elbow")]
    for n in ("hind_l", "hind_r"):
        acts += [f'<position name="{n}_{j}_act" joint="{n}_{j}" class="servo"/>' for j in ("yaw", "pitch", "knee")]
    acts += ['<position name="neck_yaw_act" joint="neck_yaw" kp="40" kv="2" ctrlrange="-0.6 0.6" forcerange="-20 20"/>',
             '<position name="neck_pitch_act" joint="neck_pitch" kp="40" kv="2" ctrlrange="-0.6 0.6" forcerange="-20 20"/>',
             '<position name="neck_extend_act" joint="neck_extend" kp="400" kv="20" ctrlrange="-0.07 0.02" forcerange="-60 60"/>']
    touch = [f'<touch name="{n}_contact" site="{n}_foot_site"/>' for n in ("front_l", "front_r", "hind_l", "hind_r")]
    excl = [f'<exclude body1="shell" body2="{b}"/>' for b in
            ("front_l_upper", "front_r_upper", "front_l_fore", "front_r_fore",
             "hind_l_thigh", "hind_r_thigh", "hind_l_shank", "hind_r_shank", "neck")]
    nl = "\n    "
    return f"""<mujoco model="robot_tortoise_skin">
  <!--
    메시 거북이 (Tripo GLB, 490만 삼각형) 를 부위별로 나눠(segment.py) 로봇 거북이 관절에 입힌 모델.
    · 보이는 몸: 등껍질+몸통 / 목+머리 / 다리 기둥 4개 (텍스처 메시, 시각 전용)
    · 충돌: 등껍질 볼록 껍질 + 다리 캡슐 + 발 타원체 (그룹 3, 기본 숨김)
    · 관절·액추에이터: 로봇 거북이와 같은 이름·순서 (위치 서보 15개) → 같은 걷기 스크립트 사용
    메시에 뼈대(스킨)가 없어 부위를 잘라 붙였으므로, 다리를 크게 움직이면 이음매가 보일 수 있습니다.
  -->
  <compiler angle="degree" autolimits="true" meshdir="assets" texturedir="assets"/>
  <option timestep="0.002" integrator="implicitfast"/>
  <statistic center="0 0 0.25" extent="1.2"/>
  <visual>
    <headlight diffuse="0.6 0.6 0.6" ambient="0.4 0.4 0.4" specular="0 0 0"/>
    <global azimuth="-130" elevation="-20"/>
    <quality shadowsize="4096"/>
  </visual>

  <default>
    <default class="leg"><joint type="hinge" damping="3" armature="0.05" frictionloss="0.2"/></default>
    <default class="servo"><position kp="300" kv="15" ctrlrange="-1.4 1.4" forcerange="-80 80"/></default>
    <default class="skin"><geom type="mesh" material="skin" contype="0" conaffinity="0" group="1" density="0"/></default>
    <default class="col"><geom contype="1" conaffinity="1" condim="3" group="3" rgba="0.9 0.5 0.2 0.4"/></default>
    <default class="foot"><geom friction="1.2 0.02 0.002" condim="4" mass="0.15" group="3" rgba="0.9 0.5 0.2 0.4"/></default>
  </default>

  <asset>
    <texture type="skybox" builtin="gradient" rgb1="0.75 0.85 0.95" rgb2="0.95 0.95 0.9" width="512" height="512"/>
{GRASS_ASSET}
{_HF_ASSET}
    <texture name="skin" type="2d" file="tortoise_skin.png"/>
    <material name="skin" texture="skin" specular="0.2" shininess="0.3"/>
    <mesh name="shell_hull" vertex="{' '.join(f(x) for x in hull.ravel())}"/>
  </asset>

  <worldbody>
    <light pos="2 -2 2" dir="-0.7 0.55 -0.45" directional="true" castshadow="true" diffuse="0.9 0.9 0.82"/>
    <geom name="ground" type="plane" size="0 0 0.05" material="grass_soft" friction="1.0 0.02 0.002"/>
{_HF_GEOMS}
    <body name="shell" pos="0 0 {f(Z)}">
      <freejoint name="root"/>
      <geom name="shell_col" class="col" type="mesh" mesh="shell_hull" mass="{f(13.5 - BALLAST_M)}"/>
      <!-- 내부 배터리·제어보드: 무게중심을 네 발 가운데로 (시각·충돌 없음) -->
      <geom name="battery" type="box" size="0.1 0.12 0.03" pos="{f(BALLAST_X)} 0 0.0" mass="{f(BALLAST_M)}" contype="0" conaffinity="0" group="4" rgba="0.2 0.3 0.8 0.5"/>
      <site name="imu" pos="0 0 0" size="0.01"/>
      <camera name="follow" mode="trackcom" pos="1.1 -1.2 0.7" xyaxes="0.74 0.67 0 -0.25 0.28 0.93"/>
      <body name="neck" pos="{v3(neck)}">
        <joint name="neck_extend" type="slide" axis="1 0 0" range="-0.07 0.02" damping="20"/>
        <joint name="neck_yaw" axis="0 0 1" range="-35 35" damping="1" armature="0.01"/>
        <joint name="neck_pitch" axis="0 1 0" range="-30 30" damping="1" armature="0.01"/>
        <geom name="head_col" class="col" type="ellipsoid" size="0.09 0.055 0.05" pos="0.12 0 0.005" mass="0.7"/>
        <site name="head_site" pos="0.2 0 0" size="0.01"/>
      </body>
{legs}
    </body>
  </worldbody>
{skin}
  <contact>
    {nl.join(excl)}
  </contact>

  <actuator>
    {nl.join(acts)}
  </actuator>

  <sensor>
    {nl.join(touch)}
    <framequat name="body_orientation" objtype="site" objname="imu"/>
    <framepos name="body_position" objtype="site" objname="imu"/>
    <velocimeter name="body_velocity" site="imu"/>
  </sensor>

  <keyframe>
    <key name="stand" qpos="0 0 {f(Z)} 1 0 0 0 {' '.join(['0'] * 15)}"/>
  </keyframe>
</mujoco>
"""


SKIN_XML = """
  <!-- 보이는 몸: 하나의 스킨 메시. 정점이 등껍질·목·다리 아래 마디(뼈)를 가중치로 섞어 따라가므로
       다리와 목이 움직여도 이음매가 찢어지지 않고 늘어난다. (make_skin.py → tortoise.skn) -->
  <deformable>
    <skin name="tortoise" file="tortoise.skn" material="skin"/>
  </deformable>
"""


def write_skn(xml_noskin):
    """바인드 자세 = 기본 자세(qpos0)에서 각 뼈 몸체의 월드 위치·방향. 정점은 같은 자세의 월드 좌표."""
    import struct
    import mujoco
    spec_dir = HERE / "_bind.xml"
    spec_dir.write_text(xml_noskin, encoding="utf-8")
    m = mujoco.MjModel.from_xml_path(str(spec_dir)); spec_dir.unlink()
    d = mujoco.MjData(m); mujoco.mj_forward(m, d)
    z = np.load(HERE / "assets" / "_skin.npz")
    vert, uv, face, W, bones = z["vert"], z["uv"], z["face"], z["weight"], z["bones"]
    with open(HERE / "assets" / "tortoise.skn", "wb") as fh:
        fh.write(struct.pack("<4i", len(vert), len(uv), len(face), len(bones)))
        fh.write(np.asarray(vert, "<f4").tobytes()); fh.write(np.asarray(uv, "<f4").tobytes())
        fh.write(np.asarray(face, "<i4").tobytes())
        for k, b in enumerate(bones):
            bid = m.body(str(b)).id
            ids = np.nonzero(W[:, k] > 1e-4)[0]
            fh.write(str(b).encode().ljust(40, b"\0"))
            fh.write(np.asarray(d.xpos[bid], "<f4").tobytes()); fh.write(np.asarray(d.xquat[bid], "<f4").tobytes())
            fh.write(struct.pack("<i", len(ids)))
            fh.write(np.asarray(ids, "<i4").tobytes()); fh.write(np.asarray(W[ids, k], "<f4").tobytes())


if __name__ == "__main__":
    import shutil
    write_skn(build(skin=False))
    (HERE / "scene.xml").write_text(build().replace("</mujoco>", TORTOISE_PRINTS + "</mujoco>"), encoding="utf-8")
    # 웹 Studio 라이브러리용 사본 (public/ → 사이트에 그대로 올라감)
    site = HERE.parents[1] / "public" / "hosted" / "tortoise-skin-v5"
    (site / "assets").mkdir(parents=True, exist_ok=True)
    shutil.copy(HERE / "scene.xml", site / "scene.xml")
    for p in (HERE / "assets").glob("*"):
        if not p.name.startswith("_") and p.suffix != ".msh":   # 옛 부위별 메시는 쓰지 않음
            shutil.copy(p, site / "assets" / p.name)
    print("wrote scene.xml (+ public/hosted/tortoise-skin-v5)")
