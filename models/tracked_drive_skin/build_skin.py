"""궤도형 구동부 실사 메시 MJCF 생성기.

물리는 models/tracked_drive/build_drive.py 와 완전히 같고(질량·바퀴·액추에이터·센서·장면 동일),
보이는 모습만 segment.py 로 만든 텍스처 메시로 바꾼다.
  · 프리미티브 시각 geom → 그룹 5 (기본 숨김, 질량은 그대로 유지)
  · 충돌 바퀴(tread) → 그룹 3 (기본 숨김)
  · chassis.msh: 프레임·데크·모터·궤도 벨트 (차체에 고정)
  · wheel_l/r.msh: 가운데 창으로 보이는 로드휠. 시각용 몸체+힌지를 스프로킷과 equality 로 묶어 함께 돈다.

    python build_skin.py   → scene.xml (+ public/hosted/tracked-drive-skin-v3 사본)
"""
import json
import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "tracked_drive"))
import build_drive  # noqa: E402

SITE = HERE.parents[1] / "public" / "hosted" / "tracked-drive-skin-v3"


def build():
    seg = json.loads((HERE / "assets" / "_segments.json").read_text())
    xml = build_drive._merge(build_drive.build())
    xml = xml.replace('<mujoco model="tracked_drive">', '<mujoco model="tracked_drive_skin">', 1)
    xml = xml.replace('<compiler angle="degree" autolimits="true"/>',
                      '<compiler angle="degree" autolimits="true" meshdir="assets" texturedir="assets"/>', 1)
    # 프리미티브 시각 요소 숨기기 (질량 유지)
    for cls in ("vis", "alu", "motor", "belt", "lug"):
        xml = re.sub(rf'(<default class="{cls}"><geom group=")2(")', r"\g<1>5\2", xml)
    xml = xml.replace('contype="1" conaffinity="0" group="2"', 'contype="1" conaffinity="0" group="3"', 1)
    assert xml.count('group="5"') == 5
    # 메시·텍스처 에셋
    xml = xml.replace("  </asset>", """    <texture name="drive_skin" type="2d" file="drive_skin.png"/>
    <material name="drive_skin" texture="drive_skin" specular="0.3" shininess="0.4"/>
    <mesh name="chassis_skin" file="chassis.msh" inertia="shell"/>
    <mesh name="wheel_l_skin" file="wheel_l.msh" inertia="shell"/>
    <mesh name="wheel_r_skin" file="wheel_r.msh" inertia="shell"/>
    <mesh name="belt_l_skin" file="belt_l.msh" inertia="shell"/>
    <mesh name="belt_r_skin" file="belt_r.msh" inertia="shell"/>
  </asset>""", 1)
    skin = """      <!-- 실사 메시 (시각 전용) -->
      <geom name="chassis_skin" type="mesh" mesh="chassis_skin" material="drive_skin" contype="0" conaffinity="0" group="1" density="0"/>
      <!-- 정적인 궤도 벨트 메시: 다른 뷰어용. MuJoCo Studio 에서는 숨기고 움직이는 벨트(studio:track)를 그림 -->
      <geom name="left_belt_skin" type="mesh" mesh="belt_l_skin" material="drive_skin" contype="0" conaffinity="0" group="1" density="0"/>
      <geom name="right_belt_skin" type="mesh" mesh="belt_r_skin" material="drive_skin" contype="0" conaffinity="0" group="1" density="0"/>
"""
    for side, s in (("left", "l"), ("right", "r")):
        cy = seg[f"wheel_{s}"]["center_y"]
        skin += f"""      <body name="{side}_wheel_skin" pos="0 {cy} 0.135">
        <joint name="{side}_wheel_skin_spin" axis="0 1 0" damping="0.001"/>
        <inertial pos="0 0 0" mass="0.01" diaginertia="1e-5 1e-5 1e-5"/>
        <geom type="mesh" mesh="wheel_{s}_skin" material="drive_skin" contype="0" conaffinity="0" group="1" density="0"/>
      </body>
"""
    xml = xml.replace('      <site name="imu"', skin + '      <site name="imu"', 1)
    eq = "".join(f'    <joint joint1="{side}_wheel_skin_spin" joint2="{side}_sprocket_spin" polycoef="0 1 0 0 0" solref="0.005 1"/>\n'
                 for side in ("left", "right"))
    xml = xml.replace("  </equality>", eq + "  </equality>", 1)
    # 움직이는 벨트 색을 원본 벨트 색(중앙값)에 맞춤
    col = seg["belt_l"]["color"]
    band = ",".join(f"{c * 0.8:.3f}" for c in col)
    lug = ",".join(f"{min(1, c * 1.25):.3f}" for c in col)
    xml, n = re.subn(r"color=[0-9.,]+ lugcolor=[0-9.,]+", f"color={band} lugcolor={lug}", xml)
    assert n == 2
    return xml


if __name__ == "__main__":
    (HERE / "scene.xml").write_text(build(), encoding="utf-8")
    (SITE / "assets").mkdir(parents=True, exist_ok=True)
    shutil.copy(HERE / "scene.xml", SITE / "scene.xml")
    for p in (HERE / "assets").glob("*"):
        if not p.name.startswith("_"):
            shutil.copy(p, SITE / "assets" / p.name)
    print("wrote scene.xml (+ public/hosted/tracked-drive-skin-v3)")
