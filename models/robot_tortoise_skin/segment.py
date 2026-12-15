"""거북이 GLB(Tripo, 단일 메시)를 부위별로 나누고 단순화해 MuJoCo용 .msh + 텍스처 PNG로 저장.

    python segment.py <tortoise.glb> [out_dir]

좌표: GLB (Y-up, +Z = 머리) → MJCF (x = 앞, y = 왼쪽, z = 위)
부위: body(등껍질+몸통), head(목+머리), front_l/front_r/hind_l/hind_r(다리 기둥)
각 부위의 정점은 rig.py 의 몸체(body) 원점 기준 좌표로 저장된다.
"""
import sys, struct, json
from pathlib import Path
import numpy as np
import trimesh, fast_simplification
from PIL import Image

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
from rig import RIG, part_origin  # noqa: E402

TARGET = dict(body=30000, head=7000, front_l=5000, front_r=5000, hind_l=4000, hind_r=4000)
TEX_SIZE = 2048


def axis_point(axis, z):
    """다리 축(높이별 중심점 목록)을 높이 z에서 보간."""
    a = np.asarray(axis)
    return np.stack([np.interp(z, a[:, 2], a[:, 0]), np.interp(z, a[:, 2], a[:, 1])], 1)


def label_vertices(V):
    X, Y, Z = V.T
    lab = np.zeros(len(V), np.int8)  # 0 = body
    names = ["body", "head", "front_l", "front_r", "hind_l", "hind_r"]
    # 머리·목: 등껍질 앞 가장자리 밖으로 나온 부분
    head = (X > 0.30) & (np.abs(Y) < 0.11) & (Z > 0.10) & (Z < 0.29)
    lab[head] = 1
    for i, leg in enumerate(["front_l", "front_r", "hind_l", "hind_r"]):
        s = 1 if leg.endswith("_l") else -1
        L = RIG[leg]
        ax = [(p[0], p[1] * s, p[2]) for p in L["axis"]]
        c = axis_point(ax, Z)
        dist = np.hypot(X - c[:, 0], Y - c[:, 1])
        m = (Z < L["cut_z"]) & (dist < L["radius"]) & (Y * s > L["inner_y"])
        lab[m] = 2 + i
    return lab, names


def write_msh(path, v, uv, f):
    # MuJoCo .msh: int32 nvert, nnormal, ntexcoord, nface | float vert | float normal | float texcoord | int face
    with open(path, "wb") as fh:
        fh.write(struct.pack("<4i", len(v), 0, len(uv), len(f)))
        fh.write(np.asarray(v, "<f4").tobytes())
        fh.write(np.asarray(uv, "<f4").tobytes())
        fh.write(np.asarray(f, "<i4").tobytes())


def main(glb, out):
    out.mkdir(parents=True, exist_ok=True)
    sc = trimesh.load(glb, force="scene")
    g = list(sc.geometry.values())[0]
    gv = np.asarray(g.vertices, np.float64)
    V = np.stack([gv[:, 2], gv[:, 0], gv[:, 1]], 1)          # → MJCF 축
    F = np.asarray(g.faces, np.int64)
    UV = np.asarray(g.visual.uv, np.float64)
    lab, names = label_vertices(V)
    fl = lab[F]
    # 면 라벨: 세 정점 중 다수결 (동률이면 첫 정점)
    flab = np.where((fl[:, 1] == fl[:, 2]) & (fl[:, 0] != fl[:, 1]), fl[:, 1], fl[:, 0])
    stats = {}
    for k, name in enumerate(names):
        fsel = F[flab == k]
        used = np.unique(fsel)
        remap = -np.ones(len(V), np.int64); remap[used] = np.arange(len(used))
        pv, pf, puv = V[used], remap[fsel], UV[used]
        red = max(0.0, 1 - TARGET[name] / len(pf))
        sv, sf, coll = fast_simplification.simplify(pv, pf, target_reduction=red, agg=7, return_collapses=True)
        _, _, mapping = fast_simplification.replay_simplification(pv, pf, coll)
        # 출력 정점 UV: 그 정점으로 합쳐진 원래 정점 중 위치가 가장 가까운 것의 UV
        suv = np.zeros((len(sv), 2))
        best = np.full(len(sv), np.inf)
        d = np.linalg.norm(pv - sv[mapping], axis=1)
        order = np.argsort(-d)  # 먼 것부터 써서 가까운 것이 마지막에 남게
        suv[mapping[order]] = puv[order]
        org = part_origin(name)
        lv = sv - org
        uvo = np.stack([suv[:, 0], 1 - suv[:, 1]], 1)  # 이미지 위→아래
        write_msh(out / f"{name}.msh", lv, uvo, sf)
        stats[name] = dict(src_faces=int(len(pf)), faces=int(len(sf)), verts=int(len(sv)),
                           bmin=np.round(sv.min(0), 3).tolist(), bmax=np.round(sv.max(0), 3).tolist())
        print(name, stats[name])
    tex = g.visual.material.baseColorTexture.convert("RGB").resize((TEX_SIZE, TEX_SIZE), Image.LANCZOS)
    tex.save(out / "tortoise_skin.png", optimize=True)
    # 충돌용 등껍질 볼록 껍질 점
    hull = trimesh.Trimesh(V[lab == 0][::20]).convex_hull
    hull = hull.simplify_quadric_decimation(face_count=300) if len(hull.faces) > 300 else hull
    np.save(out / "_shell_hull.npy", np.asarray(hull.vertices) - part_origin("body"))
    (out / "_segments.json").write_text(json.dumps(stats, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], Path(sys.argv[2]) if len(sys.argv) > 2 else HERE / "assets")
