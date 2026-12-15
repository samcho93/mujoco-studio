"""궤도형(크롤러) 구동부 MJCF 생성기.

원본: Tripo 생성 GLB (단일 메시 490만 삼각형, 텍스처 아틀라스) 를 정점 분석해 치수를 측정하고
프리미티브로 재구성했다. (GLB 좌표 Y-up, Z=길이, X=폭 → MJCF x=전방, y=왼쪽, z=위)

측정값 (GLB 1 m 길이로 정규화된 단위 그대로 사용):
  · 전체: 길이 1.00, 폭 0.843, 높이 0.346
  · 궤도: |x| 0.30~0.42 (폭 0.12, 중심 ±0.36), 높이 0~0.27 → 양 끝 반원 반지름 0.135
  · 사이드 프레임 판: |x| 0.25~0.30
  · 상부 알루미늄 사각 프레임: 높이 ≈0.29~0.317, 폭 ±0.27, 길이 ±0.47, 가운데 가로대 1개
  · 프레임 아래 메쉬 데크, 뒤쪽에 구동 모터 2개(±0.145) → 뒤 스프로킷 구동

구조:
  · chassis (free joint)
  · 좌/우 각각 바퀴 5개 (스프로킷·로드휠 3·아이들러), 같은 쪽 바퀴는 equality joint 로 함께 회전
    = 궤도 벨트의 동작을 근사. 바퀴 반지름 0.135 = 벨트 바깥면.
  · 액추에이터: 좌/우 스프로킷 속도 서보 (left_drive, right_drive) → 차동(스키드) 조향
  · 센서: 차체 위치/속도/자이로, 좌우 스프로킷 각속도
"""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from grass_field import GRASS_ASSET, Terrain, patch_xml  # noqa: E402

P = dict(
    length=1.00, track_w=0.12, track_y=0.36, wheel_r=0.135,
    frame_y=0.27, frame_h=0.30, tube=0.016,
    chassis_mass=18.0, wheel_mass=0.6, motor_mass=1.5,
    drive_kv=25.0, max_speed=12.0,  # rad/s (≈1.6 m/s)
)


def f(x):
    return f"{x:.4g}"


def track_custom(R, xe, ty, tw, extra_hide=""):
    """studio:track 선언 (좌/우). 벨트 바깥면은 러그 끝이 바퀴 접지면(반지름 R)과 맞도록 R-0.008."""
    lines = []
    for name, s in (("left", 1), ("right", -1)):
        treads = ",".join(f"{name}_{r}_tread" for r in ("idler", "road1", "road2", "sprocket"))
        lines.append(f'    <text name="studio:track:{name}" data="body=chassis joint={name}_sprocket_spin '
                     f'x0={f(-xe)} x1={f(xe)} zc={f(R)} r={f(R - 0.008)} y={f(ty * s)} width={f(tw + 0.004)} '
                     f'pitch=0.034 thick=0.016 lug=0.008 color=0.06,0.06,0.065 lugcolor=0.13,0.13,0.14 '
                     f'hide={name}_belt,{name}_lug,{treads}{extra_hide}"/>')
    return "\n".join(lines)


def build():
    L, R, ty, tw = P["length"], P["wheel_r"], P["track_y"], P["track_w"]
    xe = L / 2 - R  # 끝 바퀴 위치
    wheel_x = [xe, xe / 3, -xe / 3, -xe]  # 앞(아이들러) ... 뒤(스프로킷)
    fy, fh, t = P["frame_y"], P["frame_h"], P["tube"]

    def side(name, s):
        y = ty * s
        out = [f"""
      <!-- {('왼쪽' if s > 0 else '오른쪽')} 궤도 -->
      <geom class="vis" type="box" size="{f(xe)} 0.006 0.095" pos="0 {f((ty - tw/2 - 0.03) * s)} {f(R)}" rgba="0.55 0.57 0.6 1"/>
      <geom name="{name}_belt_top" class="belt" type="box" size="{f(xe)} {f(tw/2)} 0.009" pos="0 {f(y)} {f(2*R - 0.009)}"/>
      <geom name="{name}_belt_bottom" class="belt" type="box" size="{f(xe)} {f(tw/2)} 0.009" pos="0 {f(y)} 0.009"/>"""]
        for i in range(-12, 13):
            out.append(f'      <geom name="{name}_lug_t{i + 12}" class="lug" type="box" size="0.012 {f(tw/2+0.002)} 0.006" pos="{f(i * xe / 12)} {f(y)} {f(2*R + 0.004)}"/>')
            out.append(f'      <geom name="{name}_lug_b{i + 12}" class="lug" type="box" size="0.012 {f(tw/2+0.002)} 0.004" pos="{f(i * xe / 12)} {f(y)} 0.004"/>')
        for k, x in enumerate(wheel_x):
            role = "idler" if k == 0 else ("sprocket" if k == len(wheel_x) - 1 else f"road{k}")
            sp = "" if role != "sprocket" else f"""
          <geom class="vis" type="cylinder" size="{f(R*0.55)} 0.012" pos="0 {f(-0.075*s)} 0" zaxis="0 1 0" rgba="0.25 0.25 0.27 1"/>"""
            out.append(f"""      <body name="{name}_{role}" pos="{f(x)} {f(y)} {f(R)}">
        <joint name="{name}_{role}_spin" class="wheel"/>
        <geom name="{name}_{role}_tread" class="tread" type="cylinder" size="{f(R)} {f(tw/2)}" zaxis="0 1 0"/>
        <geom class="vis" type="cylinder" size="{f(R*0.5)} {f(tw/2+0.003)}" zaxis="0 1 0" rgba="0.2 0.2 0.22 1"/>
        <geom class="vis" type="box" size="{f(R*0.45)} {f(tw/2+0.006)} 0.01" rgba="0.45 0.46 0.48 1"/>
        <geom class="vis" type="box" size="0.01 {f(tw/2+0.006)} {f(R*0.45)}" rgba="0.45 0.46 0.48 1"/>{sp}
      </body>""")
        return "\n".join(out)

    frame = [
        # 상부 사각 프레임
        f'<geom class="alu" type="box" size="{f(L/2-0.03)} {f(t)} {f(t)}" pos="0 {f(fy)} {f(fh)}"/>',
        f'<geom class="alu" type="box" size="{f(L/2-0.03)} {f(t)} {f(t)}" pos="0 {f(-fy)} {f(fh)}"/>',
    ] + [f'<geom class="alu" type="box" size="{f(t)} {f(fy)} {f(t)}" pos="{f(x)} 0 {f(fh)}"/>' for x in (L/2-0.03, -(L/2-0.03), 0.05)] + [
        # 수직 기둥
        *[f'<geom class="alu" type="box" size="{f(t)} {f(t)} 0.07" pos="{f(x)} {f(y)} {f(fh-0.075)}"/>'
          for x in (0.4, -0.4) for y in (fy, -fy)],
        # 하부 데크 (메쉬판)
        f'<geom name="deck" class="alu" type="box" size="{f(L/2-0.08)} {f(fy-0.01)} 0.006" pos="0 0 0.17" rgba="0.55 0.57 0.6 1" mass="2"/>',
        # 사이드 프레임 판
        *[f'<geom class="alu" type="box" size="{f(xe+0.03)} 0.006 0.08" pos="0 {f(s*(fy+0.01))} 0.18"/>' for s in (1, -1)],
        # 차축 / 연결봉
        *[f'<geom class="vis" type="cylinder" size="0.008 {f(ty)}" pos="{f(x)} 0 {f(R)}" zaxis="0 1 0" rgba="0.15 0.15 0.15 1"/>' for x in (wheel_x[0], wheel_x[-1])],
        # 뒤쪽 구동 모터 2개 + 스위치 박스
        *[f'<geom class="motor" type="box" size="0.075 0.055 0.05" pos="{f(-xe+0.04)} {f(s*0.145)} {f(fh-0.02)}" mass="{f(P["motor_mass"])}"/>' for s in (1, -1)],
        *[f'<geom class="vis" type="cylinder" size="0.012 0.03" pos="{f(-xe+0.02)} {f(s*0.145)} {f(fh+0.06)}" rgba="0.8 0.8 0.82 1"/>' for s in (1, -1)],
    ]

    mjcf = f"""<mujoco model="tracked_drive">
  <!-- 궤도형(크롤러) 구동부 : GLB 분석 → 프리미티브 재구성. 같은 쪽 바퀴는 equality 로 연동(궤도 벨트 근사),
       left_drive / right_drive 속도 서보로 차동 조향. -->
  <compiler angle="degree" autolimits="true"/>
  <option timestep="0.002" integrator="implicitfast" cone="elliptic" impratio="5"/>

  <default>
    <geom contype="0" conaffinity="0" density="0"/>
    <default class="vis"><geom group="2"/></default>
    <default class="alu"><geom group="2" rgba="0.78 0.8 0.83 1" mass="0.5"/></default>
    <default class="motor"><geom group="2" rgba="0.08 0.08 0.09 1"/></default>
    <default class="belt"><geom group="2" rgba="0.07 0.07 0.07 1"/></default>
    <default class="lug"><geom group="2" rgba="0.12 0.12 0.12 1"/></default>
    <default class="tread">
      <geom contype="1" conaffinity="0" group="2" rgba="0.06 0.06 0.065 1" friction="1.2 0.01 0.001" mass="{f(P["wheel_mass"])}" condim="4"/>
    </default>
    <default class="wheel"><joint axis="0 1 0" damping="0.02" armature="0.01"/></default>
  </default>

  <worldbody>
    <body name="chassis" pos="0 0 0.002">
      <freejoint/>
      <inertial pos="0 0 0.2" mass="{f(P["chassis_mass"])}" diaginertia="1.1 1.6 2.4"/>
      <camera name="chase" pos="-1.8 0 0.9" xyaxes="0 -1 0 0.42 0 0.91" mode="trackcom"/>
      <site name="imu" pos="0 0 0.25"/>
      {chr(10).join('      ' + g for g in frame).strip()}
{side("left", 1)}
{side("right", -1)}
    </body>
  </worldbody>

  <equality>
"""
    for name in ("left", "right"):
        for role in ("idler", "road1", "road2"):
            mjcf += f'    <joint joint1="{name}_{role}_spin" joint2="{name}_sprocket_spin" polycoef="0 1 0 0 0" solref="0.005 1"/>\n'
    mjcf += f"""  </equality>

  <!-- 움직이는 궤도 벨트: MuJoCo Studio 렌더러가 스프로킷 각도에 맞춰 러그를 경로를 따라 움직여 그림
       (물리와 무관, 다른 뷰어에서는 무시되고 위의 정적인 벨트·러그 geom 이 보임) -->
  <custom>
{track_custom(R, xe, ty, tw)}
  </custom>

  <actuator>
    <velocity name="left_drive" joint="left_sprocket_spin" kv="{f(P["drive_kv"])}" ctrlrange="{-P["max_speed"]} {P["max_speed"]}" forcerange="-60 60"/>
    <velocity name="right_drive" joint="right_sprocket_spin" kv="{f(P["drive_kv"])}" ctrlrange="{-P["max_speed"]} {P["max_speed"]}" forcerange="-60 60"/>
  </actuator>

  <sensor>
    <framepos name="chassis_pos" objtype="body" objname="chassis"/>
    <velocimeter name="chassis_vel" site="imu"/>
    <gyro name="chassis_gyro" site="imu"/>
    <jointvel name="left_speed" joint="left_sprocket_spin"/>
    <jointvel name="right_speed" joint="right_sprocket_spin"/>
  </sensor>
</mujoco>
"""
    return mjcf


def grass_patches():
    """잔디광장의 울퉁불퉁한 구역 (models/grass_field.py).
    템플릿 주행 경로(x축 차선의 턱·경사로, 원점 남서쪽 2 m 사각형)는 평탄하게 비워 둔다."""
    T = Terrain(7)
    return patch_xml([
        ("grass_rough", 2.4, 2.4, 2.0, 1.0, T.noise(0.15, 0.035), "잔요철 잔디 (~3.5 cm)"),
        ("grass_mounds", -1.6, 3.0, 1.8, 1.4, T.mounds(9, (0.35, 0.7), 0.14), "완만한 둔덕 (최고 14 cm)"),
        ("grass_washboard", 2.4, -2.6, 2.0, 1.0, T.washboard(0.6, 0.05, 0.01), "빨래판 둔턱 (5 cm, 파장 0.6 m)"),
        ("grass_bumpy", 7.0, 0.0, 1.8, 2.0, T.add(T.noise(0.4, 0.08), T.noise(0.12, 0.025)), "경사로 너머 울퉁불퉁 (~10 cm)"),
    ])


_HF_ASSET, _HF_GEOMS = grass_patches()

SCENE_EXTRA = f"""
  <statistic center="1 0 0.3" extent="3.5"/>
  <visual><headlight diffuse="0.6 0.6 0.6" ambient="0.35 0.35 0.35"/><global azimuth="-140" elevation="-22"/></visual>
  <asset>
{GRASS_ASSET}
{_HF_ASSET}
  </asset>
  <worldbody>
    <light pos="0 0 4" dir="0 0 -1" directional="true"/>
    <!-- 잔디광장: 평면 + 군데군데 울퉁불퉁한 구역(hfield) -->
    <geom name="floor" type="plane" size="0 0 0.05" material="grass" contype="1" conaffinity="1" condim="3"/>
{_HF_GEOMS}
    <!-- 장애물: 경사로, 턱, 흩어진 블록 -->
    <geom name="ramp" type="box" size="0.6 0.6 0.02" pos="3 0 0.12" euler="0 -12 0" rgba="0.6 0.5 0.35 1" contype="1" conaffinity="1"/>
    <geom name="ramp_top" type="box" size="0.5 0.6 0.13" pos="4.05 0 0.13" rgba="0.6 0.5 0.35 1" contype="1" conaffinity="1"/>
    <geom name="step" type="box" size="0.15 0.8 0.04" pos="1.6 0 0.04" rgba="0.5 0.52 0.55 1" contype="1" conaffinity="1"/>
    <geom type="box" size="0.05 0.05 0.03" pos="1.0 0.35 0.03" rgba="0.8 0.4 0.2 1" contype="1" conaffinity="1"/>
    <geom type="box" size="0.05 0.05 0.03" pos="1.1 -0.3 0.03" rgba="0.8 0.4 0.2 1" contype="1" conaffinity="1"/>
  </worldbody>
"""


def _merge(robot):
    # 로봇 MJCF 하나에 바닥·장애물을 합친 단일 파일 (라이브러리용)
    pre, post = robot.split("  <worldbody>\n", 1)
    extra = SCENE_EXTRA
    ext_wb = extra[extra.index("  <worldbody>\n") + len("  <worldbody>\n"): extra.index("  </worldbody>")]
    ext_head = extra[: extra.index("  <worldbody>")]
    return pre + ext_head.lstrip("\n") + "  <worldbody>\n" + ext_wb + post


if __name__ == "__main__":
    here = Path(__file__).parent
    robot = build()
    (here / "tracked_drive.xml").write_text(robot, encoding="utf-8")
    (here / "tracked_drive_full.xml").write_text(_merge(robot), encoding="utf-8")
    print("wrote tracked_drive.xml, tracked_drive_full.xml")
