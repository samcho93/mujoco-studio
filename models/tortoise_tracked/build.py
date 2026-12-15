"""궤도 거북이: 로봇 거북이(실사 메시) 배 아래에 단 궤도 구동부로 달리고, 다리는 땅에 닿지 않고 걷는 흉내만 낸다.

    python build.py   → scene.xml (+ public/hosted/tortoise-tracked-v3 사본)

· 거북이 몸·다리·목·스킨 메시는 robot_tortoise_skin 과 같다 (액추에이터 0..14 = 다리·목 위치 서보 15개).
· 몸을 DROP 만큼 낮추고 다리 서보의 0점을 살짝 접은 자세로 옮겨 발이 지면 위 약 1 cm에 떠 있다. 다리·발 충돌도 끈다.
· 궤도 구동부(높이 약 6.5 cm, 길이 43 cm, 폭 ±11 cm)는 등껍질 몸체에 고정, 위쪽 절반이 배 속에 들어가 아래 절반만 보인다.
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

DROP = 0.035                 # 몸을 3.5 cm 낮춤 → 배 바닥이 지면 위 약 3.3 cm, 궤도 위쪽 절반이 배에 가려짐
R = 0.031                    # 바퀴(=궤도 접지면) 반지름 → 궤도 높이 약 6.5 cm
X0, X1 = -0.28, 0.15         # 궤도 뒤·앞 끝 (배 길이의 절반 이상, 배 바닥이 평평한 구간)
TY, TW = 0.085, 0.05         # 궤도 중심 y, 폭 → 바깥 끝 |y| = 0.11 (배 가장자리 안쪽)
NW = 5                       # 한쪽 바퀴 수 (앞 아이들러, 로드휠 3, 뒤 스프로킷)
WHEEL_M, BODY_M = 0.1, 1.2   # 바퀴 질량, 구동부 몸체(모터·배터리) 질량 — 등껍질에서 빼서 총 20 kg 유지
MAXW = 11                    # 최대 궤도 속도 rad/s (≈ 0.34 m/s)
TUCK = {"pitch": -0.28, "bend": 0.1}   # 다리를 살짝 접어 발이 지면 위 약 1 cm에 뜨는 기본 자세 (서보 0 = 이 자세)
KP, KV = 300, 15
BUMP = 0.35                  # 잔디 요철 높이 배율 (배 아래 틈 3.3 cm로 넘을 수 있는 정도)


def f(x):
    return f"{x:.4g}"


def track_xml(z_shell):
    """shell 몸체 좌표로 된 궤도 구동부 (바퀴 중심 높이 = 지면 + R)."""
    zc = R - z_shell                                     # 바퀴 중심 (shell 로컬)
    xs = [X1 - R - k * (X1 - X0 - 2 * R) / (NW - 1) for k in range(NW)]
    roles = ["idler"] + [f"road{k}" for k in range(1, NW - 1)] + ["sprocket"]
    out = [f"""
      <!-- 배 아래 궤도 구동부: 가운데 모터·배터리 상자 + 좌우 궤도 -->
      <geom name="drive_box" type="box" size="{f((X1 - X0) / 2 - 0.02)} {f(TY - TW / 2 - 0.006)} 0.022" pos="{f((X1 + X0) / 2)} 0 {f(zc + 0.012)}"
            rgba="0.13 0.13 0.14 1" contype="0" conaffinity="0" group="1" mass="{f(BODY_M)}"/>"""]
    for name, s in (("left", 1), ("right", -1)):
        y = TY * s
        for role, x in zip(roles, xs):
            big = role in ("idler", "sprocket")
            out.append(f"""      <body name="{name}_{role}" pos="{f(x)} {f(y)} {f(zc)}">
        <joint name="{name}_{role}_spin" axis="0 1 0" damping="0.02" armature="0.005"/>
        <geom name="{name}_{role}_tread" type="cylinder" size="{f(R)} {f(TW / 2)}" zaxis="0 1 0" contype="1" conaffinity="0"
              condim="4" friction="1.2 0.01 0.001" group="1" rgba="0.08 0.08 0.085 1" mass="{f(WHEEL_M)}"/>
        <geom type="cylinder" size="{f(R - 0.016)} {f(TW / 2 + 0.002)}" zaxis="0 1 0" contype="0" conaffinity="0" group="1" mass="0"
              rgba="{'0.2 0.2 0.22 1' if big else '0.16 0.16 0.17 1'}"/>
        <geom type="box" size="{f((R - 0.016) * 0.8)} {f(TW / 2 + 0.004)} 0.004" contype="0" conaffinity="0" group="1" mass="0" rgba="0.3 0.3 0.32 1"/>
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
    drive_m = BODY_M + 2 * NW * WHEEL_M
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
                   for s in ("left", "right") for r in ["idler"] + [f"road{k}" for k in range(1, NW - 1)])
    xml = xml.replace("  <actuator>", f"  <equality>\n{eq}\n  </equality>\n\n  <actuator>", 1)
    xml = xml.replace("  </actuator>", f"""    <!-- 15, 16: 배 아래 궤도 (속도 서보, rad/s · 바퀴 반지름 {R} m) -->
    <velocity name="left_drive" joint="left_sprocket_spin" kv="4" ctrlrange="-{MAXW} {MAXW}" forcerange="-9 9"/>
    <velocity name="right_drive" joint="right_sprocket_spin" kv="4" ctrlrange="-{MAXW} {MAXW}" forcerange="-9 9"/>
  </actuator>""", 1)
    xml = xml.replace("  </sensor>", """    <jointvel name="left_speed" joint="left_sprocket_spin"/>
    <jointvel name="right_speed" joint="right_sprocket_spin"/>
    <gyro name="body_gyro" site="imu"/>
  </sensor>""", 1)
    # 발자국 선언 제거 (발이 땅에 닿지 않음), 움직이는 궤도 벨트 선언 추가
    xml = re.sub(r'\s*<custom>\s*<text name="studio:prints"[^>]*/>\s*</custom>', '', xml)
    belts = "\n".join(
        f'    <text name="studio:track:{s}" data="body=shell joint={s}_sprocket_spin x0={f(X0 + R)} x1={f(X1 - R)} zc={f(zc)} '
        f'r={f(R - 0.01)} y={f(TY * sg)} width={f(TW + 0.004)} pitch=0.022 thick=0.008 lug=0.006 '
        f'color=0.07,0.07,0.075 lugcolor=0.12,0.12,0.13 hide=' + ",".join(f"{s}_{r}_tread" for r in ["idler"] + [f"road{k}" for k in range(1, NW - 1)] + ["sprocket"]) + '"/>'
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
    site = HERE.parents[1] / "public" / "hosted" / "tortoise-tracked-v3"
    (site / "assets").mkdir(parents=True, exist_ok=True)
    shutil.copy(HERE / "scene.xml", site / "scene.xml")
    for p in (HERE / "assets").glob("*"):
        shutil.copy(p, site / "assets" / p.name)
    print("wrote scene.xml (+ public/hosted/tortoise-tracked-v3)")
