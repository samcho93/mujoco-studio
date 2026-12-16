// <flex>/<flexcomp> 렌더링: 변형체 정점(flexvert_xpos)으로 매 프레임 메시를 갱신한다.
//   dim 1 → 선(케이블), dim 2 → 삼각형 면(천), dim 3 → 사면체의 겉면(flex_shell)
import * as THREE from 'three';
import type { MjData, MjModel } from './mujoco';

interface FlexItem {
  id: number;
  vadr: number;
  vnum: number;
  obj: THREE.Mesh | THREE.LineSegments;
  pos: THREE.BufferAttribute;
}

export class FlexSet {
  readonly group = new THREE.Group();
  readonly items: FlexItem[] = [];

  constructor(private m: MjModel, material: (matid: number, rgba: number[]) => THREE.MeshStandardMaterial) {
    const n = m.nflex ?? 0;
    for (let f = 0; f < n; f++) {
      const dim = m.flex_dim[f];
      const vadr = m.flex_vertadr[f], vnum = m.flex_vertnum[f];
      const idx: number[] = [];
      if (dim === 3) {
        const sa = m.flex_shelldataadr[f], sn = m.flex_shellnum[f];
        for (let k = 0; k < sn * 3; k++) idx.push(m.flex_shell[sa + k]);
      } else {
        const ea = m.flex_elemdataadr[f], en = m.flex_elemnum[f], per = dim + 1;
        for (let k = 0; k < en * per; k++) idx.push(m.flex_elem[ea + k]);
      }
      if (!idx.length || vnum <= 0) continue;
      const geo = new THREE.BufferGeometry();
      const pos = new THREE.BufferAttribute(new Float32Array(vnum * 3), 3);
      pos.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('position', pos);
      geo.setIndex(idx);
      const rgba = [0, 1, 2, 3].map((i) => m.flex_rgba[f * 4 + i]);
      let obj: THREE.Mesh | THREE.LineSegments;
      if (dim === 1) {
        obj = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: new THREE.Color(rgba[0], rgba[1], rgba[2]) }));
      } else {
        const ta = m.flex_texcoordadr?.[f] ?? -1;
        if (ta >= 0 && m.flex_texcoord) geo.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from(m.flex_texcoord.subarray(ta * 2, (ta + vnum) * 2)), 2));
        const mat = material(m.flex_matid[f], rgba);
        mat.side = THREE.DoubleSide;
        obj = new THREE.Mesh(geo, mat);
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
      obj.frustumCulled = false;
      obj.userData.flexId = f;
      this.group.add(obj);
      this.items.push({ id: f, vadr, vnum, obj, pos });
    }
  }

  update(d: MjData) {
    const xp = d.flexvert_xpos as Float64Array | undefined;
    if (!xp) return;
    for (const it of this.items) {
      const a = it.pos.array as Float32Array;
      for (let k = 0; k < it.vnum * 3; k++) a[k] = xp[it.vadr * 3 + k];
      it.pos.needsUpdate = true;
      const g = it.obj.geometry;
      if (it.obj instanceof THREE.Mesh) g.computeVertexNormals();
      g.computeBoundingSphere();
      g.computeBoundingBox();
    }
  }

  /** Body that owns local vertex v of flex f. */
  bodyAt(f: number, v: number) {
    return this.m.flex_vertbodyid[this.m.flex_vertadr[f] + v];
  }

  groupOf(f: number) {
    return this.m.flex_group?.[f] ?? 0;
  }

  dispose() {
    this.group.traverse((o: any) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
  }
}
