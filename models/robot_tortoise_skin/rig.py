"""메시 거북이의 관절 배치 (MJCF 좌표, 왼쪽 기준 — 오른쪽은 y 부호 반전).

값은 GLB 정점 분석(높이별 다리 중심선, 발 위치, 등껍질 가장자리)에서 측정했다.
"""
import math

STAND_Z = 0.20  # 서 있을 때 shell 몸체 원점 높이 (메시 바닥 = 지면)

RIG = {
    # 앞다리: 어깨(등껍질 안) → 팔꿈치(등껍질 가장자리 아래) → 발. 보이는 부분은 팔꿈치 아래 기둥.
    "front_l": dict(shoulder=(0.125, 0.10, 0.19), elbow=(0.262, 0.188, 0.18), foot=(0.322, 0.212, 0.0),
                    axis=[(0.326, 0.211, 0.0), (0.30, 0.216, 0.06), (0.29, 0.195, 0.11),
                          (0.272, 0.188, 0.15), (0.25, 0.19, 0.20)],
                    cut_z=0.205, radius=0.085, inner_y=0.135),
    # 뒷다리: 고관절(등껍질 안) → 무릎(뒤 가장자리 아래) → 발.
    "hind_l": dict(shoulder=(-0.16, 0.13, 0.18), elbow=(-0.282, 0.235, 0.15), foot=(-0.27, 0.245, 0.0),
                   axis=[(-0.27, 0.245, 0.0), (-0.27, 0.24, 0.06), (-0.28, 0.235, 0.12), (-0.285, 0.235, 0.16)],
                   cut_z=0.155, radius=0.08, inner_y=0.16),
    "neck": (0.30, 0.0, 0.215),
}
for k in ("front", "hind"):
    L = RIG[k + "_l"]
    RIG[k + "_r"] = dict(L, **{p: (L[p][0], -L[p][1], L[p][2]) for p in ("shoulder", "elbow", "foot")})


def yaw_of(leg):
    L = RIG[leg]
    dx, dy = L["elbow"][0] - L["shoulder"][0], L["elbow"][1] - L["shoulder"][1]
    return math.atan2(dy, dx)


def part_origin(name):
    """각 메시 부위가 붙는 몸체의 휴지 자세 월드 위치 (회전 없음 — 몸체 회전은 MJCF에서 보정)."""
    if name == "body":
        return (0.0, 0.0, STAND_Z)
    if name == "head":
        return RIG["neck"]
    return RIG[name]["elbow"]
