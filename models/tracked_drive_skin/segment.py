"""궤도형 구동부 GLB(Tripo, 단일 메시)를 MuJoCo용 .msh + 텍스처로 변환.

    python segment.py <drive.glb> [out_dir]

좌표: GLB (Y-up, 길이=Z, 모터가 +Z 쪽) → MJCF (x = 앞(모터 반대쪽), y = 왼쪽, z = 위)
부위: chassis(프레임·데크·모터·궤도 벨트, 차체에 고정), wheel_l / wheel_r(가운데 창으로 보이는 로드휠, 회전)
"""
import sys, struct, json
from pathlib import Path
import numpy as np
import trimesh, fast_simplification
from PIL import Image

HERE = Path(__file__).parent
CHASSIS_Z = 0.002                 # build_drive.py 의 chassis 몸체 높이
WHEEL = dict(x=0.0, z=0.135, r=0.078, y=(0.30, 0.43))   # 가운데 로드휠 (측정값)
TARGET = dict(chassis=32000, wheel_l=1500, wheel_r=1500, belt_l=5000, belt_r=5000)
BELT = dict(x=0.365, zc=0.135, r=0.135, band=0.04, ymin=0.295)   # 궤도 벨트 = 경로 바깥 4cm 띠
TEX_SIZE = 2048


def write_msh(path, v, uv, f, n=None):
    # MuJoCo .msh: int32 nvert, nnormal, ntexcoord, nface | vert | normal | texcoord | face
    n = np.zeros((0, 3)) if n is None else n
    with open(path, "wb") as fh:
        fh.write(struct.pack("<4i", len(v), len(n), len(uv), len(f)))
        fh.write(np.asarray(v, "<f4").tobytes())
        fh.write(np.asarray(n, "<f4").tobytes())
        fh.write(np.asarray(uv, "<f4").tobytes())
        fh.write(np.asarray(f, "<i4").tobytes())


def bake(parts, V, vcol, out, cell=14):
    from scipy.spatial import cKDTree
    tree = cKDTree(V)
    nf = sum(len(p[2]) for p in parts)
    ncell = (nf + 1) // 2
    grid = int(np.ceil(np.sqrt(ncell)))
    size = grid * cell
    img = np.zeros((size, size, 3), np.uint8)
    # 칸 안의 두 삼각형: A = (0,0)(1,0)(0,1), B = (1,1)(0,1)(1,0)  (여백 1px)
    pad = 1.0 / cell
    cA = np.array([[pad, pad], [1 - 2 * pad, pad], [pad, 1 - 2 * pad]])
    cB = np.array([[1 - pad, 1 - pad], [2 * pad, 1 - pad], [1 - pad, 2 * pad]])
    # 칸 안 픽셀 → (삼각형 A/B, 무게중심 좌표)
    py, px = np.mgrid[0:cell, 0:cell]
    u = (px + 0.5) / cell; v = (py + 0.5) / cell
    isB = (u + v) > 1.0
    def bary(c, uu, vv):
        a, b, cc = c
        m = np.array([[b[0] - a[0], cc[0] - a[0]], [b[1] - a[1], cc[1] - a[1]]])
        inv = np.linalg.inv(m)
        l = np.einsum("ij,jk->ik", inv, np.stack([uu - a[0], vv - a[1]]))
        w = np.stack([1 - l[0] - l[1], l[0], l[1]], 1)
        w = np.clip(w, 0, None); return w / w.sum(1, keepdims=True)
    wA = bary(cA, u.ravel(), v.ravel()); wB = bary(cB, u.ravel(), v.ravel())
    W = np.where(isB.ravel()[:, None], wB, wA)
    fi = 0
    for name, sv, sf, org in parts:
        mesh = trimesh.Trimesh(sv, sf, process=False)
        vn = np.asarray(mesh.vertex_normals)
        nv = len(sf) * 3
        verts = sv[sf].reshape(-1, 3); norms = vn[sf].reshape(-1, 3)
        uvs = np.zeros((nv, 2))
        for j in range(len(sf)):
            c = (fi + j) // 2; side = (fi + j) % 2
            gx, gy = c % grid, c // grid
            corners = cB if side else cA
            uvs[3 * j:3 * j + 3] = (np.array([gx, gy]) + corners) * cell / size
        # 텍셀 굽기: 이 부위의 모든 칸 픽셀 위치 → 3D 점 → 가장 가까운 원본 정점 색
        jj = np.arange(len(sf))
        c = (fi + jj) // 2; side = (fi + jj) % 2
        P = []
        for sd in (0, 1):
            sel = jj[side == sd]
            if not len(sel): continue
            msk = (isB.ravel() == bool(sd))
            tri = sv[sf[sel]]                                  # (n,3,3)
            pts = np.einsum("pk,nkd->npd", W[msk], tri)        # (n, npix, 3)
            _, idx = tree.query(pts.reshape(-1, 3), workers=-1)
            col = vcol[idx].reshape(len(sel), -1, 3)
            cc = c[side == sd]
            ys = (cc // grid)[:, None] * cell + py.ravel()[msk][None]
            xs = (cc % grid)[:, None] * cell + px.ravel()[msk][None]
            img[ys, xs] = col
        fi += len(sf)
        write_msh(out / f"{name}.msh", verts - org, uvs, np.arange(nv).reshape(-1, 3), norms)
    Image.fromarray(img).save(out / "drive_skin.png", optimize=True)
    print("baked atlas", size, "px,", nf, "faces")


def main(glb, out):
    out.mkdir(parents=True, exist_ok=True)
    g = list(trimesh.load(glb, force="scene").geometry.values())[0]
    gv = np.asarray(g.vertices, np.float64)
    V = np.stack([-gv[:, 2], -gv[:, 0], gv[:, 1]], 1)
    F = np.asarray(g.faces, np.int64)
    UV = np.asarray(g.visual.uv, np.float64)
    X, Y, Z = V.T
    lab = np.zeros(len(V), np.int8)
    names = ["chassis", "wheel_l", "wheel_r", "belt_l", "belt_r"]
    # 벨트: 측면에서 본 경기장(stadium) 모양 경로의 바깥 띠
    ax = np.abs(X)
    od = np.where(ax <= BELT["x"], np.minimum(Z - CHASSIS_Z, 2 * BELT["r"] - (Z - CHASSIS_Z)),
                  BELT["r"] - np.hypot(ax - BELT["x"], Z - CHASSIS_Z - BELT["zc"]))
    for k, sgn in ((3, 1), (4, -1)):
        lab[(Y * sgn > BELT["ymin"]) & (od < BELT["band"])] = k
    for k, s in ((1, 1), (2, -1)):
        m = (Y * s > WHEEL["y"][0]) & (Y * s < WHEEL["y"][1]) & (np.hypot(X - WHEEL["x"], Z - WHEEL["z"]) < WHEEL["r"])
        lab[m] = k
    fl = lab[F]
    flab = np.where((fl[:, 1] == fl[:, 2]) & (fl[:, 0] != fl[:, 1]), fl[:, 1], fl[:, 0])
    stats = {}
    parts = []
    for k, name in enumerate(names):
        fsel = F[flab == k]
        used = np.unique(fsel)
        remap = -np.ones(len(V), np.int64); remap[used] = np.arange(len(used))
        pv, pf = V[used], remap[fsel]
        # 텍스처는 새로 구우므로 UV 이음매로 갈라진 정점을 합쳐 하나의 연결된 면으로 단순화 (갈라짐 방지)
        _, inv = np.unique(np.round(pv, 5), axis=0, return_inverse=True)
        inv = inv.ravel(); mv = np.zeros((inv.max() + 1, 3)); mv[inv] = pv
        mf = inv[pf]; mf = mf[(mf[:, 0] != mf[:, 1]) & (mf[:, 1] != mf[:, 2]) & (mf[:, 0] != mf[:, 2])]
        red = max(0.0, 1 - TARGET[name] / len(mf))
        sv, sf = fast_simplification.simplify(mv, mf, target_reduction=red, agg=7)
        tm = trimesh.Trimesh(sv, sf, process=True)
        trimesh.repair.fix_normals(tm, multibody=True)   # 뒤집힌 면 방향 통일
        sv, sf = np.asarray(tm.vertices), np.asarray(tm.faces)
        if not name.startswith("wheel"):
            org = np.array([0, 0, CHASSIS_Z])
        else:  # 바퀴 회전축 = 측정한 바퀴 중심 (월드 기준)
            org = np.array([WHEEL["x"], round(float(pv[:, 1].mean()), 4), WHEEL["z"] + CHASSIS_Z])
        parts.append((name, sv, sf, org))
        stats[name] = dict(src_faces=int(len(pf)), faces=int(len(sf)), center_y=round(float(org[1]), 4),
                           bmin=np.round(sv.min(0), 3).tolist(), bmax=np.round(sv.max(0), 3).tolist())
        print(name, stats[name])
    # 원본 텍스처 아틀라스는 조각이 너무 잘아서 단순화하면 이음매가 깨진다 →
    # 단순화한 삼각형마다 새 아틀라스 칸을 주고, 원본 정점 색(250만 개)에서 다시 구워 넣는다.
    tex = np.asarray(g.visual.material.baseColorTexture.convert("RGB"))
    th, tw, _ = tex.shape
    vcol = tex[np.clip(((1 - UV[:, 1]) * (th - 1)).astype(int), 0, th - 1), np.clip((UV[:, 0] * (tw - 1)).astype(int), 0, tw - 1)]
    for k, sgn in ((3, 1), (4, -1)):
        stats[names[k]]["color"] = np.round(np.median(vcol[lab == k], axis=0) / 255, 3).tolist()
    bake(parts, V, vcol, out)
    (out / "_segments.json").write_text(json.dumps(stats, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], Path(sys.argv[2]) if len(sys.argv) > 2 else HERE / "assets")
