"""궤도 거북이: 로봇 거북이(실사 메시) 배 아래에 숨긴 소형 궤도 구동부로 달리고, 다리는 땅에 닿지 않고 걷는 흉내만 낸다.

    python build.py   → scene.xml (+ public/hosted/tortoise-tracked-v1 사본)

· 거북이 몸·다리·목·스킨 메시는 robot_tortoise_skin 과 같다 (액추에이터 0..14 = 다리·목 위치 서보 15개).
· 몸을 DROP 만큼 낮추고 다리 서보의 0점을 접은 자세로 옮겨 발이 지면에서 떠 있다. 다리·발 충돌도 끈다.
· 궤도 구동부(높이 2 cm, 폭 ±8.3 cm)는 등껍질 몸체에 고정, 배 바닥(지면 위 약 2.2 cm) 아래에 숨어
  밖에서 보면 배에 가려 보이지 않는다.
· 액추에이터 15 = left_drive, 16 = right_drive (궤도 속도 서보, rad/s). 같은 쪽 바퀴는 equality 로 연동.
"""
import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).parent
SKIN = HERE.parent / "robot_tortoise_skin"
sys.path.insert(0, str(SKIN))
import build_skin  # noqa: E402

DROP = 0.047                 # 몸을 낮추는 높이 → 배 바닥이 지면에서 약 2.2 cm
R = 0.0095                   # 바퀴 반지름 (궤도 전체 높이 ≈ 2 cm < 배 아래 틈)
X0, X1 = -0.24, 0.15         # 궤도 뒤·앞 끝 (배 바닥이 평평한 구간 안)
TY, TW = 0.065, 0.035        # 궤도 중심 y, 폭 → 바깥 끝 |y| ≈ 0.083 (배 가장자리보다 한참 안쪽)
WHEEL_M, BODY_M = 0.06, 1.0  # 바퀴 질량, 구동부 몸체(모터·배터리) 질량 — 등껍질에서 빼서 총 20 kg 유지
MAXW = 35                    # 최대 궤도 속도 rad/s (≈ 0.33 m/s)
TUCK = {"pitch": -0.45, "bend": 0.3}   # 다리를 접어 드는 기본 자세 (서보 0 = 이 자세)
KP, KV = 300, 15
BUMP = 0.3                   # 잔디 요철 높이 배율 (배 아래 틈이 2 cm라 원래 8.6 cm 둔덕은 못 넘음)


def f(x):
    return f"{x:.4g}"


def track_xml(z_shell):
    """shell 몸체 좌표로 된 궤도 구동부 (바퀴 중심 높이 = 지면 + R)."""
    zc = R - z_shell                                     # 바퀴 중심 (shell 로컬)
    xs = [X1 - R, X1 - R - (X1 - X0 - 2 * R) / 3, X0 + R + (X1 - X0 - 2 * R) / 3, X0 + R]
    roles = ["idler", "road1", "road2", "sprocket"]
    out = [f"""
      <!-- 숨은 궤도 구동부: 배 아래 판 + 모터 (시각 전용, 배에 가려 밖에서 안 보임) -->
      <geom name="drive_box" type="box" size="{f((X1 - X0) / 2 - 0.01)} {f(TY - TW / 2 - 0.004)} 0.008" pos="{f((X1 + X0) / 2)} 0 {f(zc + 0.001)}"
            rgba="0.12 0.12 0.13 1" contype="0" conaffinity="0" group="1" mass="{f(BODY_M)}"/>"""]
    for name, s in (("left", 1), ("right", -1)):
        y = TY * s
        for role, x in zip(roles, xs):
            out.append(f"""      <body name="{name}_{role}" pos="{f(x)} {f(y)} {f(zc)}">
        <joint name="{name}_{role}_spin" axis="0 1 0" damping="0.01" armature="0.002"/>
        <geom name="{name}_{role}_tread" type="cylinder" size="{f(R)} {f(TW / 2)}" zaxis="0 1 0" contype="1" conaffinity="0"
              condim="4" friction="1.2 0.01 0.001" group="1" rgba="0.08 0.08 0.085 1" mass="{f(WHEEL_M)}"/>
      </body>""")
    return "\n".join(out), zc


def build():
    import mujoco
    xml = build_skin.build(skin=True)
    z_shell = build_skin.Z - DROP
    xml = xml.replace('<mujoco model="robot_tortoise_skin">', '<mujoco model="tortoise_tracked">', 1)
    xml, n = re.subn(r'<body name="shell" pos="0 0 [0-9.]+">', f'<body name="shell" pos="0 0 {f(z_shell)}">', xml)
    assert n == 1
    # 낮은 궤도가 넘을 수 있게 잔디 요철을 낮춤 (모양은 그대로)
    xml, n = re.subn(r'(<hfield name="grass_field" [^>]*size="\S+ \S+ )([0-9.]+)', lambda mm: mm.group(1) + f(float(mm.group(2)) * BUMP), xml)
    assert n == 1
    # 구동부 질량만큼 등껍질을 가볍게 → 총 20 kg
    drive_m = BODY_M + 8 * WHEEL_M
    xml, n = re.subn(r'(<geom name="shell_col" [^>]*mass=")([0-9.]+)"', lambda mm: mm.group(1) + f(float(mm.group(2)) - drive_m) + '"', xml)
    assert n == 1
    # 다리·발은 땅에 닿지 않음: 충돌 끔 (모양·질량은 그대로)
    xml = xml.replace('<default class="foot"><geom ', '<default class="foot"><geom contype="0" conaffinity="0" ', 1)
    xml, n = re.subn(r'<geom class="col" type="capsule"', '<geom class="col" type="capsule" contype="0" conaffinity="0"', xml)
    assert n == 8, n
    # 다리 서보의 0점을 '접은 자세'로: 목표각 = ctrl + 오프셋 (affine bias). 걸음 스크립트는 그대로 쓰면 됨
    def tucked(mm):
        name, joint, kind = mm.group(1), mm.group(2), mm.group(3)
        off = TUCK["pitch"] if kind == "pitch" else TUCK["bend"]
        return (f'<general name="{name}" joint="{joint}" class="servo" gainprm="{KP}" biastype="affine" '
                f'biasprm="{f(KP * off)} -{KP} -{KV}"/>')
    xml, n = re.subn(r'<position name="(\w+_(?:pitch|elbow|knee)_act)" joint="(\w+_(pitch|elbow|knee))" class="servo"/>', tucked, xml)
    assert n == 8, n
    track, zc = track_xml(z_shell)
    xml = xml.replace('      <site name="imu"', track + '\n      <site name="imu"', 1)
    eq = "\n".join(f'    <joint joint1="{s}_{r}_spin" joint2="{s}_sprocket_spin" polycoef="0 1 0 0 0" solref="0.005 1"/>'
                   for s in ("left", "right") for r in ("idler", "road1", "road2"))
    xml = xml.replace("  <actuator>", f"  <equality>\n{eq}\n  </equality>\n\n  <actuator>", 1)
    xml = xml.replace("  </actuator>", f"""    <!-- 15, 16: 배 아래 숨은 궤도 (속도 서보, rad/s · 바퀴 반지름 {R} m) -->
    <velocity name="left_drive" joint="left_sprocket_spin" kv="3" ctrlrange="-{MAXW} {MAXW}" forcerange="-3 3"/>
    <velocity name="right_drive" joint="right_sprocket_spin" kv="3" ctrlrange="-{MAXW} {MAXW}" forcerange="-3 3"/>
  </actuator>""", 1)
    xml = xml.replace("  </sensor>", """    <jointvel name="left_speed" joint="left_sprocket_spin"/>
    <jointvel name="right_speed" joint="right_sprocket_spin"/>
    <gyro name="body_gyro" site="imu"/>
  </sensor>""", 1)
    # 발자국 선언 제거 (발이 땅에 닿지 않음), 움직이는 궤도 벨트 선언 추가
    xml = re.sub(r'\s*<custom>\s*<text name="studio:prints"[^>]*/>\s*</custom>', '', xml)
    belts = "\n".join(
        f'    <text name="studio:track:{s}" data="body=shell joint={s}_sprocket_spin x0={f(X0 + R)} x1={f(X1 - R)} zc={f(zc)} '
        f'r={f(R - 0.002)} y={f(TY * sg)} width={f(TW + 0.003)} pitch=0.012 thick=0.004 lug=0.002 '
        f'color=0.07,0.07,0.075 lugcolor=0.12,0.12,0.13 hide=' + ",".join(f"{s}_{r}_tread" for r in ("idler", "road1", "road2", "sprocket")) + '"/>'
        for s, sg in (("left", 1), ("right", -1)))
    xml = xml.replace("</mujoco>", f"""
  <custom>
{belts}
  </custom>
</mujoco>""", 1)
    # 키프레임: 낮춘 몸 + 접은 다리로 다시 계산
    xml = re.sub(r'\s*<keyframe>.*?</keyframe>', '', xml, flags=re.S)
    m = mujoco.MjModel.from_xml_string(xml.replace('file="', 'file="' + str(HERE / "assets").replace("\\", "/") + '/').replace('meshdir="assets"', '').replace('texturedir="assets"', ''))
    q = m.qpos0.copy()
    for a in range(15):
        bp = m.actuator_biasprm[a]
        if bp[0]:
            q[m.jnt_qposadr[m.actuator_trnid[a, 0]]] = bp[0] / KP
    xml = xml.replace("</mujoco>", f"""
  <keyframe>
    <key name="stand" qpos="{' '.join(f(x) for x in q)}"/>
  </keyframe>
</mujoco>""", 1)
    return xml


if __name__ == "__main__":
    (HERE / "assets").mkdir(exist_ok=True)
    for p in SKIN.glob("assets/*"):
        if not p.name.startswith("_") and p.suffix != ".msh":
            shutil.copy(p, HERE / "assets" / p.name)
    xml = build()
    (HERE / "scene.xml").write_text(xml, encoding="utf-8")
    site = HERE.parents[1] / "public" / "hosted" / "tortoise-tracked-v1"
    (site / "assets").mkdir(parents=True, exist_ok=True)
    shutil.copy(HERE / "scene.xml", site / "scene.xml")
    for p in (HERE / "assets").glob("*"):
        shutil.copy(p, site / "assets" / p.name)
    print("wrote scene.xml (+ public/hosted/tortoise-tracked-v1)")
