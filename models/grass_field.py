"""잔디광장 바닥 (공용): 잔디 평면 + 군데군데 울퉁불퉁한 구역(hfield).

각 구역은 평면 위에 얹는 hfield 이고 가장자리가 높이 0 으로 부드럽게 이어진다.
patch_xml(patches) → (asset XML, worldbody geom XML).  GRASS_ASSET 은 잔디 텍스처·재질.
"""
import numpy as np

GRASS_ASSET = """    <!-- 잔디: 초록 바탕에 밝은 잎 반점 (미터당 반복, 평면과 hfield 공통) -->
    <texture name="grass" type="2d" builtin="flat" rgb1="0.19 0.33 0.12" mark="random" random="0.5" markrgb="0.31 0.47 0.18" width="512" height="512"/>
    <material name="grass" texture="grass" texuniform="true" texrepeat="0.8 0.8" specular="0.05" shininess="0.05"/>
    <!-- 대비가 낮은 잔디: 전체가 울퉁불퉁한 바닥에서 음영(기복)이 잘 보이게 -->
    <texture name="grass_soft" type="2d" builtin="flat" rgb1="0.25 0.42 0.16" mark="random" random="0.3" markrgb="0.3 0.48 0.19" width="512" height="512"/>
    <material name="grass_soft" texture="grass_soft" texuniform="true" texrepeat="0.8 0.8" specular="0" shininess="0"/>
    <!-- 울퉁불퉁한 구역: 누렇게 웃자란 풀 (어디가 요철인지 눈에 띄게) -->
    <texture name="grass_wild" type="2d" builtin="flat" rgb1="0.27 0.33 0.12" mark="random" random="0.55" markrgb="0.45 0.47 0.2" width="512" height="512"/>
    <material name="grass_wild" texture="grass_wild" texuniform="true" texrepeat="0.8 0.8" specular="0.05" shininess="0.05"/>"""


def f(x):
    return f"{x:.4g}"


class Terrain:
    """높이 함수 모음 (X, Y = 구역 로컬 좌표 m, 반환 높이 m)"""

    def __init__(self, seed=7):
        self.rng = np.random.default_rng(seed)

    def noise(self, cell, amp):
        rng = self.rng

        def fn(X, Y):
            # 격자 노이즈를 smoothstep 보간 → 부드러운 요철 (0..amp)
            gx = np.arange(X.min() - cell, X.max() + 2 * cell, cell)
            gy = np.arange(Y.min() - cell, Y.max() + 2 * cell, cell)
            G = rng.uniform(-1, 1, (len(gy), len(gx)))
            fx = (X - gx[0]) / cell; fy = (Y - gy[0]) / cell
            ix = np.floor(fx).astype(int); iy = np.floor(fy).astype(int)
            tx = fx - ix; ty = fy - iy
            tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty)
            v = (G[iy, ix] * (1 - tx) * (1 - ty) + G[iy, ix + 1] * tx * (1 - ty)
                 + G[iy + 1, ix] * (1 - tx) * ty + G[iy + 1, ix + 1] * tx * ty)
            return amp * (v + 1) / 2
        return fn

    def mounds(self, n, r, top):
        rng = self.rng

        def fn(X, Y):   # 완만한 둔덕 n개, 최고 높이 top
            h = np.zeros_like(X)
            for _ in range(n):
                cx, cy = rng.uniform(X.min() * 0.75, X.max() * 0.75), rng.uniform(Y.min() * 0.75, Y.max() * 0.75)
                rr, a = rng.uniform(*r), rng.uniform(0.4, 1.0)
                h += a * np.exp(-((X - cx) ** 2 + (Y - cy) ** 2) / (2 * rr * rr))
            return h * (top / h.max())
        return fn

    def washboard(self, wavelength, height, jitter=0.0):
        nz = self.noise(wavelength / 2, jitter) if jitter else None

        def fn(X, Y):   # 빨래판 둔턱 (x 방향 주기)
            h = height / 2 * (1 - np.cos(2 * np.pi * X / wavelength))
            return h + (nz(X, Y) if nz else 0)
        return fn

    @staticmethod
    def add(*fns):
        return lambda X, Y: sum(fn(X, Y) for fn in fns)


def patch_xml(patches, res=0.1, edge=0.4, friction=None, material="grass_wild"):
    """patches: [(이름, 중심x, 중심y, 반폭x, 반폭y, 높이함수, 설명)]"""
    asset, geoms = [], []
    fr = f' friction="{friction}"' if friction else ""
    for name, cx, cy, hx, hy, fn, desc in patches:
        nc, nr = int(round(2 * hx / res)) + 1, int(round(2 * hy / res)) + 1
        X, Y = np.meshgrid(np.linspace(-hx, hx, nc), np.linspace(-hy, hy, nr))
        h = fn(X, Y)
        e = min(edge, hx * 0.45, hy * 0.45)   # 가장자리에서 부드럽게 0 으로 (평면과 이어짐)
        w = np.clip((hx - np.abs(X)) / e, 0, 1) * np.clip((hy - np.abs(Y)) / e, 0, 1)
        h = np.maximum(h * (w * w * (3 - 2 * w)), 0)
        top = float(h.max())
        el = " ".join(f"{v:.3f}".rstrip("0").rstrip(".") or "0" for v in (h / top).ravel())
        asset.append(f'    <hfield name="{name}" nrow="{nr}" ncol="{nc}" size="{f(hx)} {f(hy)} {f(top)} 0.02" elevation="{el}"/>')
        # 평탄부가 잔디 평면과 겹쳐 깜빡이지 않도록 1 mm 띄움
        geoms.append(f'    <geom name="{name}" type="hfield" hfield="{name}" pos="{f(cx)} {f(cy)} 0.001" material="{material}" '
                     f'contype="1" conaffinity="1" condim="3"{fr}/>  <!-- {desc} -->')
    return "\n".join(asset), "\n".join(geoms)


def tortoise_patches():
    """로봇 거북이용: 광장 전체(12 × 12 m)가 울퉁불퉁한 잔디. 잔요철(~2.5 cm) + 완만한 기복(~7 cm).
    시작 위치(원점) 반경 0.6 m 는 기복을 30% 로 낮춰 처음 섰을 때 발이 파묻히지 않게 한다."""
    T = Terrain(11)
    base = T.add(T.noise(0.8, 0.065), T.noise(0.3, 0.02), T.noise(0.1, 0.008))

    def fn(X, Y):
        r = np.hypot(X, Y)
        k = np.clip((r - 0.6) / 0.8, 0, 1)
        return base(X, Y) * (0.3 + 0.7 * k * k * (3 - 2 * k))
    return [("grass_field", 0.0, 0.0, 6.0, 6.0, fn, "광장 전체 울퉁불퉁한 잔디 (~8 cm)")]


# 로봇 거북이 발자국: 발(타원체) 접촉 압력으로 잔디에 흔적 (MuJoCo Studio 렌더러, studio:prints).
# 20 kg 거북이 → 발 하나 정지 지지 약 50~70 N, 걸을 때 최대 약 110 N / 발바닥 π·6·5.5 cm² ≈ 0.0104 m² → 5~11 kPa.
TORTOISE_PRINTS = """
  <!-- 발자국: MuJoCo Studio 가 발-바닥 접촉력으로 압력(kPa)을 구해 잔디에 흔적을 그림 (물리와 무관, 다른 뷰어는 무시).
       min 이하 압력은 흔적 없음, kpa 에서 가장 진함(풀이 완전히 누움 → 흙이 보임). fade = 풀이 다시 서는 반감기(s), 0 = 영구 -->
  <custom>
    <text name="studio:prints" data="ground=grass_field geoms=front_l_foot,front_r_foot,hind_l_foot,hind_r_foot kpa=20 min=3 res=1024 color=0.36,0.47,0.2 soil=0.33,0.3,0.18 fade=0"/>
  </custom>
"""
