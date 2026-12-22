// Builds three.js objects from a compiled MjModel and updates them from MjData.
import * as THREE from 'three';
import { Viewport, disposeObject } from './viewport';
import { GEOM, mj, MjModel, MjData, Names } from './mujoco';
import { parseTracks, TrackVisual } from './tracks';
import { SkinSet } from './skins';
import { FlexSet } from './flexes';

export interface PickHit { geomId: number; bodyId: number; point: THREE.Vector3; isPlane: boolean; flexId?: number }
import { parsePrints, PrintLayer } from './prints';

export interface ViewOptions {
  shadows: boolean;
  wireframe: boolean;
  transparent: boolean;
  frames: boolean;
  com: boolean;
  jointAxes: boolean;
  contacts: boolean;
  sites: boolean;
  groups: boolean[];
}

export const defaultViewOptions = (): ViewOptions => ({
  shadows: true, wireframe: false, transparent: false, frames: false, com: false, jointAxes: false,
  contacts: false, sites: false, groups: [true, true, true, false, false, false],
});

const _m4 = new THREE.Matrix4();

function setPose(obj: THREE.Object3D, pos: ArrayLike<number>, pi: number, mat: ArrayLike<number>, mi: number) {
  // MuJoCo matrices are row-major 3x3
  _m4.set(
    mat[mi], mat[mi + 1], mat[mi + 2], pos[pi],
    mat[mi + 3], mat[mi + 4], mat[mi + 5], pos[pi + 1],
    mat[mi + 6], mat[mi + 7], mat[mi + 8], pos[pi + 2],
    0, 0, 0, 1,
  );
  obj.matrix.copy(_m4);
  obj.matrixWorldNeedsUpdate = true;
}

export class MjScene {
  readonly group = new THREE.Group();
  geoms: (THREE.Object3D | null)[] = [];
  private geomGroup: number[] = [];
  private sites: THREE.Object3D[] = [];
  private siteGroup: number[] = [];
  private frames: THREE.AxesHelper[] = [];
  private coms: THREE.Mesh[] = [];
  private jointArrows: THREE.ArrowHelper[] = [];
  private contactPts: THREE.InstancedMesh | null = null;
  private contactLines: THREE.LineSegments | null = null;
  private perturbLine: THREE.Line;
  private textures: THREE.Texture[] = [];
  private tracks: TrackVisual[] = [];
  private skins: SkinSet | null = null;
  private flexes: FlexSet | null = null;
  private hlFlex = new Set<number>();
  /** 바닥 발자국 레이어 (<custom><text name="studio:prints">) */
  prints: PrintLayer | null = null;
  private trackHidden = new Set<number>();
  private selectedBody = -1;
  opts: ViewOptions;
  model: MjModel;
  extent = 1;
  maxContacts = 200;

  constructor(readonly vp: Viewport, model: MjModel, opts: ViewOptions = defaultViewOptions()) {
    this.model = model;
    this.opts = opts;
    this.extent = Math.max(0.05, model.stat.extent || 1);
    this.build();
    const lg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.perturbLine = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xffcc33, depthTest: false }));
    this.perturbLine.renderOrder = 999;
    this.perturbLine.visible = false;
    this.group.add(this.perturbLine);
    vp.root.add(this.group);
    this.applyOptions();
  }

  // ---------- building ----------
  private texCache = new Map<number, THREE.Texture | null>();
  private texture(texid: number): THREE.Texture | null {
    if (this.texCache.has(texid)) return this.texCache.get(texid)!;
    const m = this.model;
    let tex: THREE.Texture | null = null;
    try {
      if (m.tex_type[texid] === 0) {
        const w = m.tex_width[texid], h = m.tex_height[texid], nc = m.tex_nchannel[texid];
        const adr = m.tex_adr[texid];
        const src: Uint8Array = m.tex_data;
        const rgba = new Uint8Array(w * h * 4);
        for (let i = 0; i < w * h; i++) {
          rgba[i * 4] = src[adr + i * nc];
          rgba[i * 4 + 1] = src[adr + i * nc + (nc > 1 ? 1 : 0)];
          rgba[i * 4 + 2] = src[adr + i * nc + (nc > 2 ? 2 : 0)];
          rgba[i * 4 + 3] = nc === 4 ? src[adr + i * nc + 3] : 255;
        }
        const t = new THREE.DataTexture(rgba, w, h, THREE.RGBAFormat);
        t.colorSpace = THREE.SRGBColorSpace;
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.magFilter = THREE.LinearFilter;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.generateMipmaps = true;
        t.anisotropy = 8;
        t.flipY = false;
        t.needsUpdate = true;
        tex = t;
        this.textures.push(t);
      }
    } catch { tex = null; }
    this.texCache.set(texid, tex);
    return tex;
  }

  /** g = geom id. 스킨처럼 geom 이 아닌 경우 g = -1 과 matid·rgba 를 직접 준다. */
  private material(g: number, skin?: { matid: number; rgba: number[] }): THREE.MeshStandardMaterial {
    const m = this.model;
    const matid = skin ? skin.matid : m.geom_matid[g];
    let rgba: number[];
    let tex: THREE.Texture | null = null;
    let repeat = [1, 1];
    let uniform = false;
    let rough = 0.65, metal = 0.0;
    if (matid >= 0) {
      const r = m.mat_rgba;
      rgba = [r[matid * 4], r[matid * 4 + 1], r[matid * 4 + 2], r[matid * 4 + 3]];
      const texids = m.mat_texid;
      const nrole = texids.length / Math.max(1, m.nmat);
      const tid = nrole >= 2 ? (texids[matid * nrole + 1] >= 0 ? texids[matid * nrole + 1] : texids[matid * nrole + 8] ?? -1) : texids[matid];
      if (tid >= 0) tex = this.texture(tid);
      repeat = [m.mat_texrepeat[matid * 2], m.mat_texrepeat[matid * 2 + 1]];
      uniform = !!m.mat_texuniform[matid];
      const spec = m.mat_specular?.[matid] ?? 0.5;
      const shin = m.mat_shininess?.[matid] ?? 0.5;
      rough = Math.max(0.15, 1 - shin * 0.8 - spec * 0.1);
      metal = Math.min(0.8, (m.mat_reflectance?.[matid] ?? 0) * 1.2);
    } else if (skin) {
      rgba = skin.rgba;
    } else {
      const r = m.geom_rgba;
      rgba = [r[g * 4], r[g * 4 + 1], r[g * 4 + 2], r[g * 4 + 3]];
    }
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color().setRGB(rgba[0], rgba[1], rgba[2], THREE.SRGBColorSpace),
      roughness: rough, metalness: metal,
      transparent: rgba[3] < 0.999, opacity: rgba[3],
      side: THREE.FrontSide,
    });
    if (tex) {
      const t = tex.clone();
      t.needsUpdate = true;
      this.textures.push(t);
      const type = g >= 0 ? m.geom_type[g] : -1;
      if (type === GEOM.PLANE) {
        const sx = m.geom_size[g * 3] || this.extent * 5, sy = m.geom_size[g * 3 + 1] || this.extent * 5;
        if (uniform) t.repeat.set(repeat[0] * sx * 2, repeat[1] * sy * 2);
        else t.repeat.set(repeat[0], repeat[1]);
      } else if (type === GEOM.HFIELD && uniform && m.geom_dataid[g] >= 0) {
        // texuniform: 평면과 같은 밀도(미터당 repeat)로 맞춤
        const h = m.geom_dataid[g];
        t.repeat.set(repeat[0] * m.hfield_size[h * 4] * 2, repeat[1] * m.hfield_size[h * 4 + 1] * 2);
      } else t.repeat.set(repeat[0], repeat[1]);
      mat.map = t;
      if (type !== GEOM.PLANE) mat.color.set(0xffffff).multiply(new THREE.Color().setRGB(rgba[0], rgba[1], rgba[2]));
    }
    (mat as any).userData.baseOpacity = rgba[3];
    return mat;
  }

  private meshGeometry(meshId: number): THREE.BufferGeometry {
    const m = this.model;
    const vadr = m.mesh_vertadr[meshId];
    const fadr = m.mesh_faceadr[meshId], fnum = m.mesh_facenum[meshId];
    const nadr = m.mesh_normaladr?.[meshId] ?? -1;
    const vert: Float32Array = m.mesh_vert, face: Int32Array = m.mesh_face;
    const fn: Int32Array | undefined = m.mesh_facenormal;
    const normal: Float32Array | undefined = m.mesh_normal;
    const tcadr = m.mesh_texcoordadr?.[meshId] ?? -1;
    const ftc: Int32Array | undefined = m.mesh_facetexcoord;
    const tc: Float32Array | undefined = m.mesh_texcoord;
    const pos = new Float32Array(fnum * 9);
    const nrm = new Float32Array(fnum * 9);
    const uv = tcadr >= 0 && ftc && tc ? new Float32Array(fnum * 6) : null;
    let useNormals = nadr >= 0 && fn && normal && normal.length > 0;
    for (let f = 0; f < fnum; f++) {
      for (let k = 0; k < 3; k++) {
        const vi = vadr + face[(fadr + f) * 3 + k];
        pos[f * 9 + k * 3] = vert[vi * 3];
        pos[f * 9 + k * 3 + 1] = vert[vi * 3 + 1];
        pos[f * 9 + k * 3 + 2] = vert[vi * 3 + 2];
        if (useNormals) {
          const ni = nadr + fn![(fadr + f) * 3 + k];
          nrm[f * 9 + k * 3] = normal![ni * 3];
          nrm[f * 9 + k * 3 + 1] = normal![ni * 3 + 1];
          nrm[f * 9 + k * 3 + 2] = normal![ni * 3 + 2];
        }
        if (uv) {
          const ti = tcadr + ftc![(fadr + f) * 3 + k];
          uv[f * 6 + k * 2] = tc![ti * 2];
          uv[f * 6 + k * 2 + 1] = tc![ti * 2 + 1];
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (useNormals) geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    else geo.computeVertexNormals();
    if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geo;
  }

  private hfieldGeometry(hid: number): THREE.BufferGeometry {
    const m = this.model;
    const nrow = m.hfield_nrow[hid], ncol = m.hfield_ncol[hid], adr = m.hfield_adr[hid];
    const sx = m.hfield_size[hid * 4], sy = m.hfield_size[hid * 4 + 1], sz = m.hfield_size[hid * 4 + 2];
    const data: Float32Array = m.hfield_data;
    const pos = new Float32Array(nrow * ncol * 3);
    const uv = new Float32Array(nrow * ncol * 2);
    for (let r = 0; r < nrow; r++)
      for (let c = 0; c < ncol; c++) {
        const i = r * ncol + c;
        uv[i * 2] = c / (ncol - 1);
        uv[i * 2 + 1] = r / (nrow - 1);
        pos[i * 3] = (c / (ncol - 1)) * 2 * sx - sx;
        pos[i * 3 + 1] = (r / (nrow - 1)) * 2 * sy - sy;
        pos[i * 3 + 2] = data[adr + i] * sz;
      }
    const idx: number[] = [];
    for (let r = 0; r < nrow - 1; r++)
      for (let c = 0; c < ncol - 1; c++) {
        const a = r * ncol + c, b = a + 1, d = a + ncol, e = d + 1;
        idx.push(a, b, e, a, e, d);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    // 지형 음영: 힐셰이드(해 쪽을 향한 경사는 밝게, 반대쪽은 어둡게) + 오목한 곳 어둡게(앰비언트 오클루전 근사).
    // 위에서 비추는 조명만으로는 완만한 기복이 잘 안 보여서 높이 변화를 색으로도 보여 준다. 평탄부는 원래 색 그대로.
    const dx = (2 * sx) / (ncol - 1), dy = (2 * sy) / (nrow - 1);
    const H = (r: number, c: number) => data[adr + Math.min(nrow - 1, Math.max(0, r)) * ncol + Math.min(ncol - 1, Math.max(0, c))] * sz;
    const R = Math.max(1, Math.round(0.5 / Math.max(1e-6, dx)));   // 오목함 판정 반경 약 50 cm
    // 합산 테이블로 주변 평균을 빠르게
    const S = new Float64Array((nrow + 1) * (ncol + 1));
    for (let r = 0; r < nrow; r++)
      for (let c = 0; c < ncol; c++)
        S[(r + 1) * (ncol + 1) + c + 1] = H(r, c) + S[r * (ncol + 1) + c + 1] + S[(r + 1) * (ncol + 1) + c] - S[r * (ncol + 1) + c];
    const LX = 0.83, LY = -0.55;   // 해(뷰포트 sun) 쪽 수평 방향
    const col = new Float32Array(nrow * ncol * 3);
    for (let r = 0; r < nrow; r++)
      for (let c = 0; c < ncol; c++) {
        const r0 = Math.max(0, r - R), r1 = Math.min(nrow - 1, r + R), c0 = Math.max(0, c - R), c1 = Math.min(ncol - 1, c + R);
        const sum = S[(r1 + 1) * (ncol + 1) + c1 + 1] - S[r0 * (ncol + 1) + c1 + 1] - S[(r1 + 1) * (ncol + 1) + c0] + S[r0 * (ncol + 1) + c0];
        const mean = sum / ((r1 - r0 + 1) * (c1 - c0 + 1));
        const gx = (H(r, c + 1) - H(r, c - 1)) / (2 * dx), gy = (H(r + 1, c) - H(r - 1, c)) / (2 * dy);
        const hill = -(gx * LX + gy * LY) * 2.2;            // 경사 0.1 → ±22%
        const cav = (H(r, c) - mean) * 6;                     // 3 cm → ±18%
        const k = Math.min(1.45, Math.max(0.55, 1 + hill + cav));
        const i = r * ncol + c;
        col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
      }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  }

  private primitive(type: number, size: ArrayLike<number>, o: number): THREE.BufferGeometry | null {
    const s0 = size[o], s1 = size[o + 1], s2 = size[o + 2];
    switch (type) {
      case GEOM.PLANE: {
        const w = s0 > 0 ? s0 * 2 : this.extent * 10, h = s1 > 0 ? s1 * 2 : this.extent * 10;
        return new THREE.PlaneGeometry(w, h);
      }
      case GEOM.SPHERE: return new THREE.SphereGeometry(s0, 32, 20);
      case GEOM.ELLIPSOID: return new THREE.SphereGeometry(1, 32, 20).scale(s0, s1, s2);
      case GEOM.CAPSULE: return new THREE.CapsuleGeometry(s0, s1 * 2, 10, 28).rotateX(Math.PI / 2);
      case GEOM.CYLINDER: return new THREE.CylinderGeometry(s0, s0, s1 * 2, 36).rotateX(Math.PI / 2);
      case GEOM.BOX: return new THREE.BoxGeometry(s0 * 2, s1 * 2, s2 * 2);
    }
    return null;
  }

  private build() {
    const m = this.model;
    const ngeom = m.ngeom;
    let terrainNames: Names | undefined;
    for (let g = 0; g < ngeom; g++) {
      const type = m.geom_type[g];
      let geo: THREE.BufferGeometry | null = null;
      if (type === GEOM.MESH && m.geom_dataid[g] >= 0) geo = this.meshGeometry(m.geom_dataid[g]);
      else if (type === GEOM.HFIELD && m.geom_dataid[g] >= 0) geo = this.hfieldGeometry(m.geom_dataid[g]);
      else geo = this.primitive(type, m.geom_size, g * 3);
      if (!geo) { this.geoms.push(null); this.geomGroup.push(m.geom_group[g]); continue; }
      const mat = this.material(g);
      if (type === GEOM.HFIELD && geo.getAttribute('color')) mat.vertexColors = true;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrixAutoUpdate = false;
      // 플레이그라운드 바닥 설정이 깐 돌(studio_terrain_*)도 바닥 취급: 화면 맞춤 범위에서 빼고 그림자도 안 드리움
      const isPlane = type === GEOM.PLANE || type === GEOM.HFIELD || (m.geom_bodyid[g] === 0 && (terrainNames ??= new Names(m)).geom(g).startsWith('studio_terrain'));
      mesh.castShadow = !isPlane && mat.opacity > 0.5;
      mesh.receiveShadow = true;
      mesh.userData = { geomId: g, bodyId: m.geom_bodyid[g], isPlane };
      this.geoms.push(mesh);
      this.geomGroup.push(m.geom_group[g]);
      this.group.add(mesh);
    }
    // 스킨 (<deformable><skin>): 뼈 가중치로 휘는 메시
    if ((m.nskin ?? 0) > 0) {
      try {
        this.skins = new SkinSet(m, (matid, rgba) => this.material(-1, { matid, rgba }));
        this.group.add(this.skins.group);
      } catch (e) { console.warn('skin', e); this.skins = null; }
    }
    // 변형체 (<flex>/<flexcomp>): 천·케이블·연체
    if ((m.nflex ?? 0) > 0) {
      try {
        this.flexes = new FlexSet(m, (matid, rgba) => this.material(-1, { matid, rgba }));
        this.group.add(this.flexes.group);
      } catch (e) { console.warn('flex', e); this.flexes = null; }
    }
    // 바닥 발자국 (<custom><text name="studio:prints"> 선언)
    try {
      const ps = parsePrints(m);
      const gmesh = ps ? this.geoms[ps.ground] : null;
      if (ps && gmesh) {
        this.prints = new PrintLayer(ps, m, gmesh as THREE.Mesh);
        this.group.add(this.prints.overlay);
      }
    } catch (e) { console.warn('prints', e); this.prints = null; }
    // 움직이는 궤도 벨트 (<custom><text name="studio:track:..."> 선언)
    try {
      const specs = parseTracks(m);
      if (specs.length) {
        const nm = new Names(m);
        for (const sp of specs) {
          const tv = new TrackVisual(sp);
          this.tracks.push(tv);
          this.group.add(tv.group);
          for (let g = 0; g < ngeom; g++) {
            const gn = nm.get('geom', g);
            if (gn && sp.hide.some((h) => gn.startsWith(h))) this.trackHidden.add(g);
          }
        }
      }
    } catch (e) { console.warn('track visual', e); }
    // sites
    for (let s = 0; s < m.nsite; s++) {
      const geo = this.primitive(m.site_type[s], m.site_size, s * 3) ?? new THREE.SphereGeometry(m.site_size[s * 3] || 0.01, 12, 8);
      const r = m.site_rgba;
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(r[s * 4], r[s * 4 + 1], r[s * 4 + 2]), transparent: true, opacity: Math.min(0.6, r[s * 4 + 3]), depthWrite: false });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrixAutoUpdate = false;
      mesh.userData = { siteId: s, bodyId: m.site_bodyid[s] };
      this.sites.push(mesh);
      this.siteGroup.push(m.site_group[s]);
      this.group.add(mesh);
    }
    // body frames & COM markers
    const fs = this.extent * 0.08;
    const comGeo = new THREE.SphereGeometry(this.extent * 0.012, 12, 8);
    const comMat = new THREE.MeshBasicMaterial({ color: 0xff4d6d, depthTest: false });
    for (let b = 1; b < m.nbody; b++) {
      const ax = new THREE.AxesHelper(fs);
      ax.matrixAutoUpdate = false;
      (ax.material as THREE.Material).depthTest = false;
      ax.renderOrder = 10;
      this.frames.push(ax);
      this.group.add(ax);
      const c = new THREE.Mesh(comGeo, comMat);
      c.renderOrder = 11;
      this.coms.push(c);
      this.group.add(c);
    }
    for (let j = 0; j < m.njnt; j++) {
      const a = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), this.extent * 0.15, 0x33d17a, this.extent * 0.03, this.extent * 0.015);
      (a.line.material as THREE.Material).depthTest = false;
      (a.cone.material as THREE.Material).depthTest = false;
      a.renderOrder = 12;
      this.jointArrows.push(a);
      this.group.add(a);
    }
    const cg = new THREE.SphereGeometry(this.extent * 0.01, 8, 6);
    this.contactPts = new THREE.InstancedMesh(cg, new THREE.MeshBasicMaterial({ color: 0xffa600, depthTest: false }), this.maxContacts);
    this.contactPts.renderOrder = 13;
    this.contactPts.count = 0;
    this.group.add(this.contactPts);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.maxContacts * 6), 3));
    this.contactLines = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xff6b00, depthTest: false }));
    this.contactLines.renderOrder = 13;
    this.contactLines.frustumCulled = false;
    this.group.add(this.contactLines);
  }

  applyOptions() {
    const o = this.opts;
    this.vp.renderer.shadowMap.enabled = o.shadows;
    this.vp.sun.castShadow = o.shadows;
    this.geoms.forEach((g, i) => {
      if (!g) return;
      const grp = this.geomGroup[i];
      g.visible = (grp >= 0 && grp < 6 ? o.groups[grp] : true) && !this.trackHidden.has(i);
      const mat = (g as THREE.Mesh).material as THREE.MeshStandardMaterial;
      mat.wireframe = o.wireframe;
      const base = (mat as any).userData.baseOpacity ?? 1;
      const op = o.transparent && !g.userData.isPlane ? Math.min(base, 0.35) : base;
      mat.opacity = op;
      mat.transparent = op < 0.999;
      mat.depthWrite = op >= 0.999;
      mat.needsUpdate = true;
    });
    this.skins?.meshes.forEach((sk, i) => {
      const grp = this.skins!.groupOf(i);
      sk.visible = grp >= 0 && grp < 6 ? o.groups[grp] : true;
      const mat = sk.material as THREE.MeshStandardMaterial;
      mat.wireframe = o.wireframe;
      const base = (mat as any).userData.baseOpacity ?? 1;
      const op = o.transparent ? Math.min(base, 0.35) : base;
      mat.opacity = op; mat.transparent = op < 0.999; mat.depthWrite = op >= 0.999; mat.needsUpdate = true;
    });
    this.flexes?.items.forEach((it) => {
      const grp = this.flexes!.groupOf(it.id);
      it.obj.visible = grp >= 0 && grp < 6 ? o.groups[grp] : true;
      const mat = it.obj.material as THREE.MeshStandardMaterial;
      if ((mat as any).isMeshStandardMaterial) {
        mat.wireframe = o.wireframe;
        const base = (mat as any).userData.baseOpacity ?? 1;
        const op = o.transparent ? Math.min(base, 0.35) : base;
        mat.opacity = op; mat.transparent = op < 0.999; mat.depthWrite = op >= 0.999; mat.needsUpdate = true;
      }
    });
    this.sites.forEach((s, i) => {
      const grp = this.siteGroup[i];
      s.visible = o.sites && (grp >= 0 && grp < 6 ? o.groups[grp] || grp <= 1 : true);
    });
    this.frames.forEach((f) => (f.visible = o.frames));
    this.coms.forEach((c) => (c.visible = o.com));
    this.jointArrows.forEach((a) => (a.visible = o.jointAxes));
    if (this.contactPts) this.contactPts.visible = o.contacts;
    if (this.contactLines) this.contactLines.visible = o.contacts;
  }

  /** Scene bounds from current geom poses (ignores infinite planes). */
  computeBounds(): THREE.Box3 {
    const box = new THREE.Box3();
    this.group.updateMatrixWorld(true);
    for (const g of this.geoms) {
      if (!g || !g.visible) continue;
      if (g.userData.isPlane) continue;
      box.expandByObject(g);
    }
    for (const sk of this.skins?.meshes ?? []) {
      if (!sk.visible) continue;
      sk.geometry.computeBoundingBox();
      if (sk.geometry.boundingBox) box.union(sk.geometry.boundingBox);
    }
    if (box.isEmpty()) {
      const c = this.model.stat.center;
      const e = this.extent;
      box.setFromCenterAndSize(new THREE.Vector3(c[0], c[1], c[2]), new THREE.Vector3(e, e, e));
    }
    return box;
  }

  private _p = new THREE.Vector3();
  private _d = new THREE.Vector3();
  private _q = new THREE.Quaternion();
  private _y = new THREE.Vector3(0, 1, 0);
  private _mtx = new THREE.Matrix4();

  update(d: MjData) {
    const m = this.model;
    const gx = d.geom_xpos, gm = d.geom_xmat;
    for (let g = 0; g < this.geoms.length; g++) {
      const o = this.geoms[g];
      if (o) setPose(o, gx, g * 3, gm, g * 9);
    }
    if (this.poseOverride) {
      for (const [g, mtx] of this.poseOverride) {
        const o = this.geoms[g];
        if (o) { o.matrix.multiplyMatrices(mtx, o.matrix); o.matrixWorldNeedsUpdate = true; }
      }
    }
    if (this.opts.sites) {
      const sx = d.site_xpos, sm = d.site_xmat;
      for (let s = 0; s < this.sites.length; s++) setPose(this.sites[s], sx, s * 3, sm, s * 9);
    }
    if (this.opts.frames) {
      const xp = d.xpos, xm = d.xmat;
      for (let b = 1; b < m.nbody; b++) setPose(this.frames[b - 1], xp, b * 3, xm, b * 9);
    }
    if (this.opts.com) {
      const xi = d.xipos;
      for (let b = 1; b < m.nbody; b++) this.coms[b - 1].position.set(xi[b * 3], xi[b * 3 + 1], xi[b * 3 + 2]);
    }
    if (this.opts.jointAxes) {
      const xa = d.xanchor, xx = d.xaxis;
      for (let j = 0; j < this.jointArrows.length; j++) {
        const a = this.jointArrows[j];
        const t = m.jnt_type[j];
        a.visible = t === 2 || t === 3;
        a.position.set(xa[j * 3], xa[j * 3 + 1], xa[j * 3 + 2]);
        a.setDirection(this._d.set(xx[j * 3], xx[j * 3 + 1], xx[j * 3 + 2]).normalize());
        a.setColor(t === 2 ? 0x4f8cff : 0x33d17a);
      }
    }
    this.skins?.update(d);
    this.flexes?.update(d);
    this.prints?.update(d);
    if (this.tracks.length) {
      const xp = d.xpos, xm = d.xmat;
      for (const tv of this.tracks) tv.update(d, (o, b) => setPose(o, xp, b * 3, xm, b * 9));
    }
    this.applyBodyOverride();
    if (this.opts.contacts) this.updateContacts(d);
    this.highlight();
  }

  private updateContacts(d: MjData) {
    const n = Math.min(d.ncon, this.maxContacts);
    const pts = this.contactPts!, lines = this.contactLines!;
    const lp = lines.geometry.getAttribute('position') as THREE.BufferAttribute;
    if (n === 0) { pts.count = 0; lines.geometry.setDrawRange(0, 0); return; }
    const M = mj();
    let vec: any = null;
    let buf: any = null;
    try {
      vec = d.contact;
      buf = new M.DoubleBuffer(6);
      const scale = this.extent * 0.4 / Math.max(1e-6, this.model.stat.meanmass * 9.81 || 1);
      let k = 0;
      for (let i = 0; i < n; i++) {
        const c = vec.get(i);
        if (!c) continue;
        const p = c.pos, f = c.frame;
        this._mtx.makeTranslation(p[0], p[1], p[2]);
        pts.setMatrixAt(k, this._mtx);
        let fn = 0;
        try { M.mj_contactForce(this.model, d, i, buf); fn = buf.GetView()[0]; } catch { fn = 0; }
        const L = Math.min(this.extent * 0.6, Math.abs(fn) * scale);
        lp.setXYZ(k * 2, p[0], p[1], p[2]);
        lp.setXYZ(k * 2 + 1, p[0] + f[0] * L, p[1] + f[1] * L, p[2] + f[2] * L);
        c.delete?.();
        k++;
      }
      pts.count = k;
      pts.instanceMatrix.needsUpdate = true;
      lp.needsUpdate = true;
      lines.geometry.setDrawRange(0, k * 2);
    } catch (e) {
      pts.count = 0;
    } finally {
      vec?.delete?.();
      buf?.delete?.();
    }
  }

  // ---------- selection ----------
  select(bodyId: number) {
    this.selectedBody = bodyId;
  }
  /** Editor: world-space transform applied on top of the simulated pose of some geoms (live gizmo preview). */
  poseOverride: Map<number, THREE.Matrix4> | null = null;
  /** Editor: explicit set of highlighted geoms (overrides body selection highlight). */
  private hlGeoms: Set<number> | null = null;
  private hlVer = 0;
  /** Editor: world transform applied to skins/tracks driven by these bodies (live gizmo preview). */
  bodyOverride: { bodies: Set<number>; mtx: THREE.Matrix4 } | null = null;
  private applyBodyOverride() {
    const o = this.bodyOverride;
    if (this.skins) this.skins.meshes.forEach((m, i) => {
      const on = !!o && o.bodies.has(this.skins!.mainBody(i));
      if (!on && m.matrixAutoUpdate) return;
      m.matrixAutoUpdate = false;
      if (on) m.matrix.copy(o!.mtx); else m.matrix.identity();
      m.matrixWorldNeedsUpdate = true;
    });
    if (o) for (const tv of this.tracks) if (o.bodies.has(tv.spec.body)) { tv.group.matrix.premultiply(o.mtx); tv.group.matrixWorldNeedsUpdate = true; }
  }
  private hlBodies = new Set<number>();
  setHighlight(geoms: Iterable<number> | null, bodies: Iterable<number> = [], flexes: Iterable<number> = []) {
    this.hlFlex = new Set(flexes);
    this.hlGeoms = geoms ? new Set(geoms) : null;
    this.hlBodies = new Set(bodies);
    this.hlVer++;
  }
  /** Expand `box` by the non-geom visuals (skin parts, tracks) of the highlighted bodies. */
  expandByHighlightedExtras(box: THREE.Box3) {
    if (this.flexes) for (const it of this.flexes.items) if (this.hlFlex.has(it.id)) { it.obj.geometry.computeBoundingBox(); box.union(it.obj.geometry.boundingBox!); }
    if (!this.hlBodies.size) return box;
    if (this.skins) this.skins.meshes.forEach((_m, i) => this.skins!.boxFor(i, this.hlBodies, box));
    for (const tv of this.tracks) if (this.hlBodies.has(tv.spec.body)) { tv.group.updateMatrixWorld(true); box.expandByObject(tv.group); }
    return box;
  }
  get selected() { return this.selectedBody; }
  private lastHl = -2;
  private highlight() {
    const key = this.selectedBody * 100000 + this.hlVer;
    if (this.lastHl === key) return;
    this.lastHl = key;
    for (const g of this.geoms) {
      if (!g) continue;
      const mat = (g as THREE.Mesh).material as THREE.MeshStandardMaterial;
      const on = this.hlGeoms ? this.hlGeoms.has(g.userData.geomId) : g.userData.bodyId === this.selectedBody && this.selectedBody > 0;
      mat.emissive.set(on ? 0x2c5cff : 0x000000);
      mat.emissiveIntensity = on ? 0.55 : 0;
    }
    const tint = (o: THREE.Object3D, on: boolean) => o.traverse((c) => {
      const mt = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (mt && (mt as any).emissive) { mt.emissive.set(on ? 0x2c5cff : 0x000000); mt.emissiveIntensity = on ? 0.45 : 0; }
    });
    if (this.skins) this.skins.meshes.forEach((m, i) => tint(m, this.hlBodies.has(this.skins!.mainBody(i))));
    for (const tv of this.tracks) tint(tv.group, this.hlBodies.has(tv.spec.body));
    if (this.flexes) for (const it of this.flexes.items) tint(it.obj, this.hlFlex.has(it.id));
  }

  pick(ev: { clientX: number; clientY: number }): PickHit | null {
    const objs: THREE.Object3D[] = this.geoms.filter((g): g is THREE.Object3D => !!g && g.visible);
    const skinMeshes = this.skins && this.skins.group.visible ? this.skins.meshes.filter((m) => m.visible) : [];
    for (const m of skinMeshes) { m.geometry.computeBoundingSphere(); m.geometry.computeBoundingBox(); objs.push(m); }
    for (const tv of this.tracks) if (tv.group.visible) objs.push(...tv.group.children);
    if (this.flexes) for (const it of this.flexes.items) if (it.obj.visible && it.obj instanceof THREE.Mesh) objs.push(it.obj);
    const hits = this.vp.raycast(ev, objs);
    if (!hits.length) return null;
    const h = hits[0];
    const ud = h.object.userData;
    if (ud.skinId !== undefined) {
      const v = h.face ? h.face.a : -1;
      const body = v >= 0 ? this.skins!.bodyAtVertex(ud.skinId, v) : -1;
      return { geomId: -1, bodyId: body >= 0 ? body : this.skins!.mainBody(ud.skinId), point: h.point.clone(), isPlane: false };
    }
    if (ud.flexId !== undefined) {
      const v = h.face ? h.face.a : 0;
      return { geomId: -1, bodyId: this.flexes!.bodyAt(ud.flexId, v), flexId: ud.flexId as number, point: h.point.clone(), isPlane: false };
    }
    const tv = this.tracks.find((t) => t.group.children.includes(h.object));
    if (tv) return { geomId: -1, bodyId: tv.spec.body, point: h.point.clone(), isPlane: false };
    return { geomId: ud.geomId as number, bodyId: ud.bodyId as number, point: h.point.clone(), isPlane: !!ud.isPlane };
  }

  showPerturb(from: THREE.Vector3 | null, to?: THREE.Vector3) {
    if (!from || !to) { this.perturbLine.visible = false; return; }
    const a = this.perturbLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    a.setXYZ(0, from.x, from.y, from.z);
    a.setXYZ(1, to.x, to.y, to.z);
    a.needsUpdate = true;
    this.perturbLine.geometry.computeBoundingSphere();
    this.perturbLine.visible = true;
  }

  dispose() {
    this.vp.root.remove(this.group);
    disposeObject(this.group);
    for (const t of this.textures) t.dispose();
    this.skins?.dispose();
    this.flexes?.dispose();
    this.prints?.dispose();
  }
}
