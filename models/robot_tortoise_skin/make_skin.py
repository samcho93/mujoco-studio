"""거북이 GLB → 관절을 따라 휘는 하나의 스킨 메시 (MuJoCo <skin>).

    python make_skin.py <tortoise.glb> [out_dir]

부위별로 잘라 붙인 강체 메시는 다리·목이 움직이면 이음매가 벌어지거나 조각이 삐져나온다.
여기서는 원본을 하나의 연결된 메시로 단순화하고, 정점마다 따라갈 몸체(뼈)의 가중치를 준다.
  · 등껍질·몸통 → shell, 머리·목 → neck, 다리 기둥 → 각 다리의 아래 마디(fore / shank)
  · 부위 경계에서 band 폭 안의 정점은 두 뼈를 섞어 따라가므로(선형 블렌드 스키닝) 이음매가 늘어날 뿐 찢어지지 않는다.
텍스처는 xatlas 로 UV 를 새로 펴고 원본 텍스처 색을 구워 넣는다 (원본 UV 는 단순화하면 깨진다).

출력: assets/_skin.npz (정점·UV·면·부위 가중치), assets/tortoise_skin.png
뼈 바인드 자세(bindpos/quat)는 build_skin.py 가 모델을 컴파일해서 채운 뒤 tortoise.skn 을 쓴다.
"""
import sys
from pathlib import Path
import numpy as np
import trimesh, fast_simplification, xatlas
from PIL import Image
from scipy.spatial import cKDTree

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE))
from rig import RIG  # noqa: E402
from segment import label_vertices  # noqa: E402

TARGET_FACES = 60000
TEX = 2048
BAND_LEG = 0.05      # 다리 ↔ 몸통 섞는 폭 (m)
BAND_HEAD = 0.05     # 목 ↔ 몸통 섞는 폭
# 라벨 → 따라갈 몸체 이름
BONE = {"body": "shell", "head": "neck", "front_l": "front_l_fore", "front_r": "front_r_fore",
        "hind_l": "hind_l_shank", "hind_r": "hind_r_shank"}


def weights(V, lab, names):
    """부위 라벨 → 정점별 뼈 가중치 (n, len(names)).
    등껍질(몸통) 정점은 항상 shell 만 따라간다 (등껍질 가장자리가 다리에 끌려 내려가지 않게).
    대신 다리·목 쪽 정점이 몸통 경계에서 band 거리 안이면 경계에 가까울수록 shell 을 더 따라가,
    경계에서는 몸통과 똑같이 움직이고 band 밖에서는 자기 뼈만 따라간다 → 이음매가 늘어날 뿐 벌어지지 않음."""
    n, k = len(V), len(names)
    W = np.zeros((n, k))
    W[np.arange(n), lab] = 1.0
    body_tree = cKDTree(V[lab == 0])
    d0, _ = body_tree.query(V, workers=-1)
    X, Y, Z = V.T
    for i in range(1, k):
        name = names[i]
        if name == "head":
            band, zone = BAND_HEAD, X < 0.30 + 0.06               # 목 뿌리 쪽만
        else:
            band, zone = BAND_LEG, Z > RIG[name]["cut_z"] - 0.07   # 다리 윗부분(등껍질 아래 이음매)만
        t = np.clip(d0 / band, 0, 1)
        t = t * t * (3 - 2 * t)                                    # smoothstep: 경계 0 → band 1
        sel = (lab == i) & zone
        W[sel, 0] = 1 - t[sel]
        W[sel, i] = t[sel]
    return W


def refine_labels(V, F, lab, names):
    """위치로 정한 라벨 중, 그 부위의 '끝'(발 / 코끝)과 메시로 이어진 덩어리만 남긴다.
    다리 원기둥 범위에 걸린 등껍질 가장자리 조각 같은 것은 몸통(0)으로 되돌린다."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    lab = lab.copy()
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])
    for i in range(1, len(names)):
        idx = np.nonzero(lab == i)[0]
        if not len(idx):
            continue
        loc = -np.ones(len(V), int); loc[idx] = np.arange(len(idx))
        ee = e[(lab[e[:, 0]] == i) & (lab[e[:, 1]] == i)]
        g = coo_matrix((np.ones(len(ee)), (loc[ee[:, 0]], loc[ee[:, 1]])), shape=(len(idx), len(idx)))
        _, comp = connected_components(g, directed=False)
        tip = np.argmax(V[idx, 0]) if names[i] == "head" else np.argmin(V[idx, 2])   # 코끝 / 발바닥
        drop = idx[comp != comp[tip]]
        lab[drop] = 0
        print(f"  {names[i]}: keep {int((comp == comp[tip]).sum())}, back to body {len(drop)}")
    return lab


def bake(sv, sf, vt, ft, V0, vcol, size):
    """새 UV(vt, ft) 위의 각 텍셀 → 3D 점 → 가장 가까운 원본 정점 색."""
    tree = cKDTree(V0)
    img = np.zeros((size, size, 3), np.uint8)
    filled = np.zeros((size, size), bool)
    P = vt[ft] * size                                    # (nf, 3, 2) 픽셀 좌표 (x, y=아래로)
    T = sv[sf]                                           # (nf, 3, 3)
    xs_all, ys_all, pts_all = [], [], []
    for j in range(len(ft)):
        p = P[j]
        x0, y0 = np.floor(p.min(0)).astype(int); x1, y1 = np.ceil(p.max(0)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, size - 1), min(y1, size - 1)
        gy, gx = np.mgrid[y0:y1 + 1, x0:x1 + 1]
        q = np.stack([gx.ravel() + 0.5, gy.ravel() + 0.5], 1)
        a, b, c = p
        m = np.array([[b[0] - a[0], c[0] - a[0]], [b[1] - a[1], c[1] - a[1]]])
        det = np.linalg.det(m)
        if abs(det) < 1e-12:
            continue
        l = np.linalg.solve(m, (q - a).T)
        w = np.stack([1 - l[0] - l[1], l[0], l[1]], 1)
        ok = (w > -0.02).all(1)                          # 가장자리 반 픽셀 여유
        if not ok.any():
            continue
        w = np.clip(w[ok], 0, None); w /= w.sum(1, keepdims=True)
        xs_all.append(gx.ravel()[ok]); ys_all.append(gy.ravel()[ok]); pts_all.append(w @ T[j])
    xs = np.concatenate(xs_all); ys = np.concatenate(ys_all); pts = np.concatenate(pts_all)
    _, idx = tree.query(pts, workers=-1)
    img[ys, xs] = vcol[idx]; filled[ys, xs] = True
    # 차트 바깥 여백을 이웃 색으로 채워 밉맵 번짐(이음매 선) 방지
    for _ in range(8):
        acc = np.zeros((size, size, 3)); cnt = np.zeros((size, size))
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            sh = np.roll(np.roll(img, dy, 0), dx, 1).astype(float); fm = np.roll(np.roll(filled, dy, 0), dx, 1)
            acc += sh * fm[..., None]; cnt += fm
        grow = (~filled) & (cnt > 0)
        img[grow] = (acc[grow] / cnt[grow][:, None]).astype(np.uint8); filled |= grow
    return img


def main(glb, out):
    out.mkdir(parents=True, exist_ok=True)
    g = list(trimesh.load(glb, force="scene").geometry.values())[0]
    gv = np.asarray(g.vertices, np.float64)
    V = np.stack([gv[:, 2], gv[:, 0], gv[:, 1]], 1)          # → MJCF 축 (segment.py 와 같음)
    F = np.asarray(g.faces, np.int64)
    UV = np.asarray(g.visual.uv, np.float64)
    tex = np.asarray(g.visual.material.baseColorTexture.convert("RGB"))
    H, Wt = tex.shape[:2]
    vcol = tex[np.clip(((1 - UV[:, 1]) * H).astype(int), 0, H - 1), np.clip((UV[:, 0] * Wt).astype(int), 0, Wt - 1)]
    # UV 이음매로 갈라진 정점을 합쳐 하나의 연결된 면으로
    _, inv = np.unique(np.round(V, 5), axis=0, return_inverse=True)
    inv = inv.ravel(); mv = np.zeros((inv.max() + 1, 3)); mv[inv] = V
    mf = inv[F]; mf = mf[(mf[:, 0] != mf[:, 1]) & (mf[:, 1] != mf[:, 2]) & (mf[:, 0] != mf[:, 2])]
    sv, sf = fast_simplification.simplify(mv, mf, target_reduction=max(0, 1 - TARGET_FACES / len(mf)), agg=7)
    tm = trimesh.Trimesh(sv, sf, process=True)
    trimesh.repair.fix_normals(tm, multibody=True)
    sv, sf = np.asarray(tm.vertices), np.asarray(tm.faces)
    print("simplified", len(sv), "verts", len(sf), "faces")
    lab, names = label_vertices(sv)
    lab = refine_labels(sv, sf, lab, names)
    W = weights(sv, lab, names)
    print("blended verts", int((W.max(1) < 0.999).sum()))
    vmap, ft, vt = xatlas.parametrize(sv.astype(np.float32), sf.astype(np.uint32))
    vt = vt.copy(); vt[:, 1] = 1 - vt[:, 1]                  # xatlas v 위쪽 → 이미지 아래쪽 행 기준으로
    print("uv charts: verts", len(sv), "→", len(vmap))
    img = bake(sv, sf, vt, ft, V, vcol, TEX)
    Image.fromarray(img).save(out / "tortoise_skin.png", optimize=True)
    np.savez_compressed(out / "_skin.npz", vert=sv[vmap], uv=vt, face=ft.astype(np.int32),
                        weight=W[vmap], names=np.array(names), bones=np.array([BONE[n] for n in names]))
    print("wrote", out / "_skin.npz", out / "tortoise_skin.png")


if __name__ == "__main__":
    main(sys.argv[1], Path(sys.argv[2]) if len(sys.argv) > 2 else HERE / "assets")
