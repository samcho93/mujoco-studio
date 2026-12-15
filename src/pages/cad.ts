import type { Page } from '../main';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { h, clear, helpBtn, toast, checkbox, num, select, panel, fmt } from '../ui/dom';
import { Viewport } from '../core/viewport';
import { loadMeshFile, geometryToSTL, meshStats } from '../core/meshconv';
import { readDataTransfer, pickFiles, FileMap, download, zipFiles, safeName } from '../core/files';
import { compileXML } from '../core/mujoco';
import { workspace } from '../core/workspace';
import { go, takePendingCad } from '../core/actions';
import { formatXML } from '../ui/codeEditor';

type JointType = 'fixed' | 'hinge' | 'slide' | 'ball' | 'free';
type Coll = 'mesh' | 'box' | 'sphere' | 'capsule' | 'cylinder' | 'none';

interface Part { id: number; name: string; file: string; geo: THREE.BufferGeometry; color: THREE.Color; mesh: THREE.Mesh; link: number; box: THREE.Box3 }
interface Link {
  id: number; name: string; parent: number; joint: JointType; axis: [number, number, number]; anchor: [number, number, number];
  limited: boolean; range: [number, number]; massMode: 'density' | 'mass'; density: number; mass: number; collision: Coll;
  damping: number; color: THREE.Color;
}

const UNITS: Record<string, number> = { mm: 0.001, cm: 0.01, m: 1, inch: 0.0254 };
const LINK_COLORS = [0x4f8cff, 0xff8f3d, 0x33d17a, 0xc061cb, 0xf5c211, 0x26c6da, 0xff6b6b, 0x9aa5b1, 0x8bc34a, 0xe91e63];

export const cadPage: Page = {
  id: 'cad', title: 'CAD 임포트', icon: '📐', help: 'cad', desc: 'STEP/STL 등 기구 도면 → MJCF',
  mount(el) {
    const vpHost = h('div', { class: 'center' });
    const partsEl = h('div', { class: 'parts-list' });
    const linksEl = h('div', { class: 'links-list' });
    const linkEd = h('div');
    const status = h('div', { class: 'muted small' });
    let unit = localStorage.getItem('cadUnit') || 'mm';
    let upAxis = localStorage.getItem('cadUp') || 'z';
    let raw: { name: string; file: string; geo: THREE.BufferGeometry; color?: [number, number, number] }[] = [];
    let parts: Part[] = [];
    let links: Link[] = [];
    let activeLink = 0;
    const selected = new Set<number>();
    let pickAnchor = false;
    let colorBy: 'part' | 'link' = 'link';
    const gopts = { floor: true, dropToFloor: true, actuators: true, kp: 50, selfCollide: false, gravity: true, name: 'cad_model' };

    const dz = h('div', { class: 'dropzone small', 'data-own-drop': '1' }, h('b', null, '📐 CAD/메시 파일 끌어다 놓기'),
      h('div', { class: 'muted small' }, 'STEP · IGES · STL · OBJ · PLY · glTF/GLB · 3MF · DAE (여러 개 가능)'),
      h('button', { class: 'btn small', onclick: async () => addFiles(await pickFiles({ multiple: true, accept: '.step,.stp,.iges,.igs,.brep,.stl,.obj,.ply,.glb,.gltf,.3mf,.dae' })) }, '파일 선택'));
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('over'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('over'));
    dz.addEventListener('drop', async (e) => { e.preventDefault(); dz.classList.remove('over'); if (e.dataTransfer) addFiles(await readDataTransfer(e.dataTransfer)); });

    const unitSel = select(Object.keys(UNITS).map((u) => ({ value: u, label: u })), unit, (v) => { unit = v; localStorage.setItem('cadUnit', v); rebuildParts(); });
    const upSel = select([{ value: 'z', label: 'Z-up (그대로)' }, { value: 'y', label: 'Y-up → Z-up 변환' }], upAxis, (v) => { upAxis = v; localStorage.setItem('cadUp', v); rebuildParts(); });

    const pickBtn = h('button', { class: 'btn small', tip: '켜면 3D 화면에서 클릭한 표면 지점이 현재 링크의 관절 기준점이 됩니다' }, '🎯 클릭으로 기준점');
    pickBtn.onclick = () => { pickAnchor = !pickAnchor; pickBtn.classList.toggle('primary', pickAnchor); toast(pickAnchor ? '3D 화면에서 기준점이 될 표면을 클릭하세요' : '기준점 지정 모드 해제', 'info', 1500); };

    el.append(h('div', { class: 'three-col' },
      h('div', { class: 'side left wide' },
        panel('1. 파일 불러오기', 'cad', dz,
          h('div', { class: 'field-row', tip: 'CAD 파일의 길이 단위. STEP/IGES는 mm로 읽어오므로 mm를 유지하세요. MuJoCo는 미터(m)를 씁니다' }, h('span', null, '단위'), unitSel),
          h('div', { class: 'field-row', tip: 'MuJoCo는 Z축이 위입니다. SolidWorks 등 Y-up 도면은 변환하세요' }, h('span', null, '좌표계'), upSel),
          status),
        panel('2. 파트 → 링크 지정', 'cad',
          h('p', { class: 'small muted' }, '파트를 클릭(Shift/Ctrl로 다중 선택)한 뒤 링크에 배정하세요. 하나의 링크 = 하나의 강체(바디).'),
          h('div', { class: 'row gap wrap' },
            h('button', { class: 'btn small primary', tip: '선택한 파트들로 새 링크(바디)를 만듭니다', onclick: newLinkFromSel }, '+ 선택으로 새 링크'),
            h('button', { class: 'btn small', tip: '선택한 파트를 현재 활성 링크로 옮깁니다', onclick: assignSel }, '→ 활성 링크로'),
            h('button', { class: 'btn small', tip: '모든 파트를 각각 별도 링크로 만듭니다', onclick: linkPerPart }, '파트마다 링크'),
            h('button', { class: 'btn small', onclick: () => { selected.clear(); refresh(); } }, '선택 해제')),
          partsEl)),
      h('div', { class: 'center-col' },
        h('div', { class: 'transport' }, h('b', null, '3D 어셈블리'), helpBtn('cad'), pickBtn,
          select([{ value: 'link', label: '링크별 색상' }, { value: 'part', label: '파트 원래 색상' }], colorBy, (v) => { colorBy = v; refresh(); }),
          h('button', { class: 'btn small', tip: '화면 맞춤', onclick: () => vp.fit(sceneBox()) }, '⤢'),
          h('div', { class: 'grow' }), h('span', { class: 'muted small' }, '파란 구 = 관절 기준점, 화살표 = 관절 축')),
        vpHost),
      h('div', { class: 'side right wide' },
        panel('3. 링크 & 관절', 'concept-body-geom-joint', linksEl, linkEd),
        panel('4. MJCF 생성', 'cad', buildGlobal()))));

    const vp = new Viewport(vpHost);
    vp.grid.visible = true;
    const partGroup = new THREE.Group();
    vp.root.add(partGroup);
    const anchorMarker = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0x2f6bff, depthTest: false }));
    anchorMarker.renderOrder = 20;
    const axisArrow = new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 1, 0x33d17a);
    (axisArrow.line.material as THREE.Material).depthTest = false;
    (axisArrow.cone.material as THREE.Material).depthTest = false;
    axisArrow.renderOrder = 21;
    vp.scene.add(anchorMarker, axisArrow);

    function sceneBox() {
      const b = new THREE.Box3();
      for (const p of parts) b.union(p.box);
      if (b.isEmpty()) b.set(new THREE.Vector3(-0.5, -0.5, 0), new THREE.Vector3(0.5, 0.5, 0.5));
      return b;
    }

    async function addFiles(f: FileMap) {
      for (const [name, data] of f) {
        if (!/\.(step|stp|iges|igs|brep|stl|obj|ply|glb|gltf|3mf|dae)$/i.test(name)) continue;
        status.textContent = `${name} 읽는 중…`;
        try {
          const ps = await loadMeshFile(name, data, (s) => (status.textContent = s));
          for (const p of ps) raw.push({ name: p.name, file: name, geo: p.geometry, color: p.color });
          const simp = ps.filter((p) => p.simplified);
          if (simp.length) toast(`${name}: 면이 많은 파트 ${simp.length}개를 자동 단순화했습니다 (${simp.map((p) => `${p.simplified![0].toLocaleString()}→${p.simplified![1].toLocaleString()}`).join(', ')}). MuJoCo STL은 면 200,000개까지만 읽을 수 있습니다`, 'warn', 9000);
          toast(`${name}: 파트 ${ps.length}개`, 'ok');
        } catch (e: any) { toast(`${name}: ${e.message}`, 'error', 5000); }
      }
      status.textContent = `파트 ${raw.length}개 로드됨`;
      if (!gopts.name || gopts.name === 'cad_model') gopts.name = safeName([...f.keys()][0]?.split('/').pop()?.replace(/\.\w+$/, '') ?? 'cad_model');
      rebuildParts();
      vp.fit(sceneBox());
    }

    function rebuildParts() {
      for (const p of parts) { partGroup.remove(p.mesh); p.geo.dispose(); (p.mesh.material as THREE.Material).dispose(); }
      const s = UNITS[unit];
      const prevLink = new Map(parts.map((p) => [p.id, p.link]));
      parts = raw.map((r, i) => {
        const g = (r.geo.index ? r.geo.toNonIndexed() : r.geo.clone());
        for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
        g.scale(s, s, s);
        if (upAxis === 'y') g.rotateX(Math.PI / 2);
        g.computeVertexNormals();
        g.computeBoundingBox();
        const color = r.color ? new THREE.Color(r.color[0], r.color[1], r.color[2]) : new THREE.Color(0xb8c0cc);
        const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide }));
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.partId = i;
        partGroup.add(mesh);
        return { id: i, name: r.name, file: r.file, geo: g, color, mesh, link: prevLink.get(i) ?? 0, box: g.boundingBox!.clone() };
      });
      if (!links.length) links.push(newLink('base', -1, 'fixed'));
      const b = sceneBox();
      vp.setBounds(b);
      const sz = b.getSize(new THREE.Vector3()).length();
      anchorMarker.scale.setScalar(sz * 0.012);
      refresh();
    }

    function newLink(name: string, parent: number, joint: JointType): Link {
      const id = links.length ? Math.max(...links.map((l) => l.id)) + 1 : 0;
      return { id, name, parent, joint, axis: [0, 0, 1], anchor: [0, 0, 0], limited: joint !== 'fixed', range: [-90, 90], massMode: 'density', density: 2700, mass: 1, collision: 'mesh', damping: 0.5, color: new THREE.Color(LINK_COLORS[id % LINK_COLORS.length]) };
    }
    const linkById = (id: number) => links.find((l) => l.id === id)!;
    function linkBox(l: Link) { const b = new THREE.Box3(); for (const p of parts) if (p.link === l.id) b.union(p.box); return b; }
    function setAnchor(l: Link, mode: 'center' | 'min' | 'max' | 'bottom') {
      const b = linkBox(l);
      if (b.isEmpty()) return;
      const c = b.getCenter(new THREE.Vector3());
      const v = mode === 'center' ? c : mode === 'min' ? b.min : mode === 'max' ? b.max : new THREE.Vector3(c.x, c.y, b.min.z);
      l.anchor = [v.x, v.y, v.z];
    }

    function newLinkFromSel() {
      if (!selected.size) { toast('먼저 파트를 선택하세요 (3D 화면 또는 목록 클릭)', 'warn'); return; }
      const parent = activeLink;
      const l = newLink(`link${links.length}`, parent, 'hinge');
      links.push(l);
      for (const id of selected) parts[id].link = l.id;
      setAnchor(l, 'center');
      selected.clear();
      activeLink = l.id;
      refresh();
      toast(`"${l.name}" 링크를 만들었습니다 — 오른쪽에서 관절 종류·축·기준점을 설정하세요`, 'ok');
    }
    function assignSel() {
      if (!selected.size) { toast('먼저 파트를 선택하세요', 'warn'); return; }
      for (const id of selected) parts[id].link = activeLink;
      selected.clear(); cleanupLinks(); refresh();
    }
    function linkPerPart() {
      const base = links[0];
      links = [base];
      parts.forEach((p, i) => {
        if (i === 0) { p.link = base.id; return; }
        const l = newLink(safeName(p.name).slice(0, 24) || `link${i}`, base.id, 'fixed');
        links.push(l);
        p.link = l.id;
        setAnchor(l, 'center');
      });
      refresh();
    }
    function cleanupLinks() {
      // keep base; drop empty links that have no children
      links = links.filter((l, i) => i === 0 || parts.some((p) => p.link === l.id) || links.some((c) => c.parent === l.id));
      if (!links.find((l) => l.id === activeLink)) activeLink = links[0].id;
    }

    // ---------- 3D picking ----------
    const dom = vp.renderer.domElement;
    let down: { x: number; y: number } | null = null;
    dom.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
    dom.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || e.button !== 0) { down = null; return; }
      down = null;
      const hits = vp.raycast(e, parts.map((p) => p.mesh));
      if (pickAnchor) {
        if (hits.length) { const l = linkById(activeLink); const p = hits[0].point; l.anchor = [p.x, p.y, p.z]; pickAnchor = false; pickBtn.classList.remove('primary'); refresh(); toast('기준점을 지정했습니다', 'ok', 1200); }
        return;
      }
      if (!hits.length) { if (!e.shiftKey && !e.ctrlKey) { selected.clear(); refresh(); } return; }
      const id = hits[0].object.userData.partId as number;
      if (e.shiftKey || e.ctrlKey) { if (selected.has(id)) selected.delete(id); else selected.add(id); }
      else { selected.clear(); selected.add(id); activeLink = parts[id].link; }
      refresh();
    });

    // ---------- rendering of lists ----------
    function refresh() {
      // materials
      for (const p of parts) {
        const m = p.mesh.material as THREE.MeshStandardMaterial;
        m.color.copy(colorBy === 'link' ? linkById(p.link)?.color ?? p.color : p.color);
        m.emissive.set(selected.has(p.id) ? 0x3355ff : 0x000000);
        m.emissiveIntensity = selected.has(p.id) ? 0.6 : 0;
        m.transparent = !selected.has(p.id) && p.link !== activeLink && selected.size > 0;
        m.opacity = m.transparent ? 0.45 : 1;
      }
      const al = linkById(activeLink);
      if (al) {
        anchorMarker.position.set(...al.anchor);
        anchorMarker.visible = parts.length > 0;
        const ax = new THREE.Vector3(...al.axis);
        axisArrow.visible = (al.joint === 'hinge' || al.joint === 'slide') && ax.lengthSq() > 0;
        if (axisArrow.visible) {
          const L = sceneBox().getSize(new THREE.Vector3()).length() * 0.15;
          axisArrow.position.set(...al.anchor);
          axisArrow.setDirection(ax.normalize());
          axisArrow.setLength(L, L * 0.2, L * 0.1);
          axisArrow.setColor(al.joint === 'hinge' ? 0x33d17a : 0x4f8cff);
        }
      }
      renderParts(); renderLinks(); renderLinkEditor();
    }

    function renderParts() {
      clear(partsEl);
      if (!parts.length) { partsEl.appendChild(h('p', { class: 'muted small' }, '아직 파트가 없습니다.')); return; }
      for (const p of parts) {
        const l = linkById(p.link);
        const row = h('div', { class: 'part-row' + (selected.has(p.id) ? ' sel' : '') },
          h('i', { class: 'sw', style: `background:#${p.color.getHexString()}` }),
          h('span', { class: 'pn', tip: `${p.file} · ${(p.geo.getAttribute('position').count / 3) | 0} 삼각형` }, p.name),
          h('span', { class: 'chip', style: `border-color:#${l?.color.getHexString()}` }, l?.name ?? '?'));
        row.onclick = (e) => {
          if (e.shiftKey || e.ctrlKey) { if (selected.has(p.id)) selected.delete(p.id); else selected.add(p.id); }
          else { selected.clear(); selected.add(p.id); activeLink = p.link; }
          refresh();
        };
        partsEl.appendChild(row);
      }
    }

    function renderLinks() {
      clear(linksEl);
      const walk = (parent: number, depth: number) => {
        for (const l of links.filter((x) => x.parent === parent)) {
          const n = parts.filter((p) => p.link === l.id).length;
          linksEl.appendChild(h('div', { class: 'link-row' + (l.id === activeLink ? ' sel' : ''), style: `padding-left:${8 + depth * 14}px`, onclick: () => { activeLink = l.id; refresh(); } },
            h('i', { class: 'sw', style: `background:#${l.color.getHexString()}` }), h('b', null, l.name),
            h('span', { class: 'muted small' }, ` ${l.parent < 0 ? '월드' : ''} ${l.joint} · 파트 ${n}`)));
          walk(l.id, depth + 1);
        }
      };
      walk(-1, 0);
    }

    function renderLinkEditor() {
      clear(linkEd);
      const l = linkById(activeLink);
      if (!l) return;
      const isBase = links[0].id === l.id;
      const r = () => refresh();
      const parentOpts = [{ value: '-1', label: '월드 (world)' }, ...links.filter((x) => x.id !== l.id && !isDescendant(x.id, l.id)).map((x) => ({ value: String(x.id), label: x.name }))];
      const nameInp = h('input', { class: 'input', value: l.name }) as HTMLInputElement;
      nameInp.onchange = () => { l.name = safeName(nameInp.value) || l.name; r(); };
      const axisRow = h('div', { class: 'field-row' }, h('span', null, '축'),
        ...(['X', 'Y', 'Z'] as const).map((a, i) => h('button', { class: 'btn small' + (l.axis.every((v, k) => (k === i ? Math.abs(v) === 1 : v === 0)) ? ' primary' : ''), onclick: () => { l.axis = [0, 0, 0]; l.axis[i] = 1; r(); } }, a)),
        h('button', { class: 'btn small', tip: '축 방향 반전', onclick: () => { l.axis = l.axis.map((v) => -v) as any; r(); } }, '±'));
      const axisNums = h('div', { class: 'field-row' }, h('span', null, '축 벡터'), ...[0, 1, 2].map((k) => num(+l.axis[k].toFixed(4), (v) => { l.axis[k] = v; r(); }, { width: '62px' })));
      const anchorNums = h('div', { class: 'field-row', tip: '관절 기준점(=바디 원점)의 월드 좌표 (m)' }, h('span', null, '기준점'), ...[0, 1, 2].map((k) => num(+l.anchor[k].toFixed(5), (v) => { l.anchor[k] = v; r(); }, { width: '72px' })));
      const anchorBtns = h('div', { class: 'row gap wrap' },
        h('button', { class: 'btn small', onclick: () => { setAnchor(l, 'center'); r(); } }, '중심'),
        h('button', { class: 'btn small', onclick: () => { setAnchor(l, 'bottom'); r(); } }, '바닥 중심'),
        h('button', { class: 'btn small', onclick: () => { setAnchor(l, 'min'); r(); } }, '최소 모서리'),
        h('button', { class: 'btn small', onclick: () => { setAnchor(l, 'max'); r(); } }, '최대 모서리'),
        h('button', { class: 'btn small', onclick: () => pickBtn.click() }, '🎯 클릭'));
      linkEd.append(h('div', { class: 'link-editor' },
        h('div', { class: 'field-row' }, h('span', null, '이름'), nameInp),
        !isBase ? h('div', { class: 'field-row', tip: '이 링크가 연결될 부모 링크' }, h('span', null, '부모'), select(parentOpts, String(l.parent), (v) => { l.parent = +v; r(); })) : h('div', { class: 'muted small' }, '베이스 링크 (월드에 연결)'),
        h('div', { class: 'field-row', tip: 'fixed=고정, hinge=회전, slide=직선, ball=구면, free=자유(6자유도, 월드 직속 링크만)' }, h('span', null, '관절'),
          select([{ value: 'fixed', label: 'fixed (고정)' }, { value: 'hinge', label: 'hinge (회전)' }, { value: 'slide', label: 'slide (직선)' }, { value: 'ball', label: 'ball (구면)' }, { value: 'free', label: 'free (자유)' }], l.joint, (v) => { l.joint = v as JointType; r(); })),
        l.joint === 'hinge' || l.joint === 'slide' ? [axisRow, axisNums,
          checkbox('범위 제한', l.limited, (v) => { l.limited = v; r(); }),
          l.limited ? h('div', { class: 'field-row' }, h('span', null, l.joint === 'hinge' ? '범위 (°)' : '범위 (m)'), num(l.range[0], (v) => { l.range[0] = v; }, { width: '70px' }), num(l.range[1], (v) => { l.range[1] = v; }, { width: '70px' })) : null,
          h('div', { class: 'field-row', tip: '관절 감쇠 (N·m·s/rad) — 진동을 줄입니다' }, h('span', null, '감쇠'), num(l.damping, (v) => (l.damping = v), { width: '70px' }))] : null,
        l.joint !== 'fixed' || !isBase ? [anchorNums, anchorBtns] : null,
        h('div', { class: 'field-row', tip: '질량 계산 방식: 재질 밀도 × 메시 부피, 또는 직접 질량 입력' }, h('span', null, '질량'),
          select([{ value: 'density', label: '밀도로 계산' }, { value: 'mass', label: '직접 입력' }], l.massMode, (v) => { l.massMode = v as any; r(); }),
          l.massMode === 'density'
            ? select([{ value: '2700', label: '알루미늄 2700' }, { value: '7850', label: '강철 7850' }, { value: '1240', label: 'PLA 1240' }, { value: '1050', label: 'ABS 1050' }, { value: '1000', label: '물/기본 1000' }, { value: '8960', label: '구리 8960' }, { value: '600', label: '목재 600' }, { value: String(l.density), label: `사용자 ${l.density}` }], String(l.density), (v) => { l.density = +v; r(); })
            : num(l.mass, (v) => (l.mass = v), { width: '80px' })),
        h('div', { class: 'field-row', tip: '충돌 형상. mesh는 MuJoCo가 볼록 껍질(convex hull)로 충돌을 계산합니다. 단순 형상이 더 빠르고 안정적입니다' }, h('span', null, '충돌'),
          select([{ value: 'mesh', label: '메시 (convex hull)' }, { value: 'box', label: '박스' }, { value: 'cylinder', label: '원기둥' }, { value: 'capsule', label: '캡슐' }, { value: 'sphere', label: '구' }, { value: 'none', label: '없음 (시각만)' }], l.collision, (v) => { l.collision = v as Coll; r(); })),
        !isBase ? h('button', { class: 'btn small danger', onclick: () => { for (const p of parts) if (p.link === l.id) p.link = l.parent >= 0 ? l.parent : links[0].id; for (const c of links) if (c.parent === l.id) c.parent = l.parent; links = links.filter((x) => x !== l); activeLink = links[0].id; r(); } }, '링크 삭제 (파트는 부모로)') : null));
    }
    function isDescendant(id: number, of: number): boolean { let cur = linkById(id); while (cur && cur.parent >= 0) { if (cur.parent === of) return true; cur = linkById(cur.parent); } return false; }

    function buildGlobal() {
      const nameInp = h('input', { class: 'input', value: gopts.name }) as HTMLInputElement;
      nameInp.onchange = () => (gopts.name = safeName(nameInp.value));
      return h('div', null,
        h('div', { class: 'field-row' }, h('span', null, '모델 이름'), nameInp),
        checkbox('바닥 추가', gopts.floor, (v) => (gopts.floor = v)),
        checkbox('바닥 위에 놓기 (최저점 z=0)', gopts.dropToFloor, (v) => (gopts.dropToFloor = v), '모델 전체를 위/아래로 옮겨 가장 낮은 점이 z=0이 되게 합니다'),
        checkbox('액추에이터 자동 생성 (position)', gopts.actuators, (v) => (gopts.actuators = v), 'hinge/slide 관절마다 position 서보를 만듭니다'),
        h('div', { class: 'field-row' }, h('span', null, '서보 kp'), num(gopts.kp, (v) => (gopts.kp = v), { width: '80px' })),
        checkbox('링크끼리 충돌 허용', gopts.selfCollide, (v) => (gopts.selfCollide = v), '끄면(권장) 어셈블리 내부 파트끼리는 충돌하지 않고 바닥·다른 물체와만 충돌합니다. 맞물린 CAD 파트가 서로 밀어내는 폭발을 막습니다'),
        h('div', { class: 'row gap wrap', style: 'margin-top:8px' },
          h('button', { class: 'btn primary', onclick: () => generate('playground') }, '▶ 생성 → 플레이그라운드'),
          h('button', { class: 'btn', onclick: () => generate('editor') }, '📝 생성 → 에디터'),
          h('button', { class: 'btn', onclick: () => generate('zip') }, '⬇ zip')));
    }

    // ---------- MJCF generation ----------
    /** MuJoCo 메시로 쓸 수 없는 형상: 서로 다른 꼭짓점 4개 미만이거나 면적이 0 */
    function isDegenerate(g: THREE.BufferGeometry): boolean {
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      const keys = new Set<string>();
      const q = (v: number) => Math.round(v * 1e7); // 0.1µm 단위로 병합
      for (let i = 0; i < pos.count && keys.size < 4; i++) keys.add(`${q(pos.getX(i))},${q(pos.getY(i))},${q(pos.getZ(i))}`);
      if (keys.size < 4) return true;
      const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      let area = 0;
      for (let t = 0; t + 2 < pos.count; t += 3) {
        a.fromBufferAttribute(pos, t); b.fromBufferAttribute(pos, t + 1); c.fromBufferAttribute(pos, t + 2);
        area += b.sub(a).cross(c.sub(a)).length() / 2;
        if (area > 1e-12) return false;
      }
      return true;
    }

    /** 평평한(두께≈0) 형상인지: 공분산의 최소 고유값으로 최적 평면에서의 두께를 구해 비교 */
    function isFlat(g: THREE.BufferGeometry): boolean {
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      const n = pos.count;
      if (n < 4) return true;
      let mx = 0, my = 0, mz = 0;
      for (let i = 0; i < n; i++) { mx += pos.getX(i); my += pos.getY(i); mz += pos.getZ(i); }
      mx /= n; my /= n; mz /= n;
      let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
      for (let i = 0; i < n; i++) {
        const x = pos.getX(i) - mx, y = pos.getY(i) - my, z = pos.getZ(i) - mz;
        xx += x * x; xy += x * y; xz += x * z; yy += y * y; yz += y * z; zz += z * z;
      }
      // 대칭 3x3 행렬의 최소 고유값 (해석해)
      const a = [xx / n, xy / n, xz / n, yy / n, yz / n, zz / n];
      const p1 = a[1] ** 2 + a[2] ** 2 + a[4] ** 2;
      const q = (a[0] + a[3] + a[5]) / 3;
      const p2 = (a[0] - q) ** 2 + (a[3] - q) ** 2 + (a[5] - q) ** 2 + 2 * p1;
      const pp = Math.sqrt(p2 / 6);
      if (pp < 1e-30) return true;
      const B = [(a[0] - q) / pp, a[1] / pp, a[2] / pp, (a[3] - q) / pp, a[4] / pp, (a[5] - q) / pp];
      const detB = B[0] * (B[3] * B[5] - B[4] * B[4]) - B[1] * (B[1] * B[5] - B[4] * B[2]) + B[2] * (B[1] * B[4] - B[3] * B[2]);
      const phi = Math.acos(Math.min(1, Math.max(-1, detB / 2))) / 3;
      const eMax = q + 2 * pp * Math.cos(phi);
      const eMin = q + 2 * pp * Math.cos(phi + (2 * Math.PI) / 3);
      const thick = Math.sqrt(Math.max(0, eMin)), size = Math.sqrt(Math.max(0, eMax));
      return thick < Math.max(1e-7, size * 1e-4);
    }

    function generate(target: 'playground' | 'editor' | 'zip') {
      if (!parts.length) { toast('먼저 CAD 파일을 불러오세요', 'warn'); return; }
      // 평평한 파트는 미리 감지하고, MuJoCo가 볼록 껍질/부피 계산을 거부한 메시는 이름을 모아 다시 생성합니다
      const forced = new Set<string>();
      const dropped = new Set<string>();
      for (let attempt = 0; attempt < 80; attempt++) {
        const res = buildMJCF(forced, dropped);
        const r = compileXML(res.out, res.files, 'model.xml');
        if (!r.error) {
          try { r.model.delete(); } catch { /* ignore */ }
          finish(target, res);
          return;
        }
        // 1) 평면·부피 문제 → 시각 전용(shell)으로, 그래도 실패하면 제외
        const m = /mesh '([^']+)' has coplanar vertices/.exec(r.error) ?? /mesh volume is too small: ?([^\s.]+)/.exec(r.error) ?? /mesh '([^']+)'.*(?:convex hull|qhull)/i.exec(r.error);
        if (m && res.meshNames.has(m[1]) && !dropped.has(m[1])) { (forced.has(m[1]) ? dropped : forced).add(m[1]); continue; }
        // 2) 그 밖의 메시 오류(꼭짓점 4개 미만 등): 오류가 가리키는 메시를 제외하고 다시 생성
        const el = /Element name '([^']+)'/.exec(r.error);
        if (el && res.meshNames.has(el[1]) && !dropped.has(el[1])) { dropped.add(el[1]); continue; }
        toast('생성된 MJCF 컴파일 실패: ' + r.error, 'error', 8000); console.error(r.error, res.out);
        return;
      }
      toast('생성된 MJCF 컴파일 실패: 문제 메시가 너무 많습니다', 'error', 8000);
    }

    function finish(target: 'playground' | 'editor' | 'zip', res: { out: string; files: FileMap; flat: string[]; meshNames: Set<string>; skipped: string[]; emitted: number }) {
      const { files } = res;
      if (res.skipped.length) toast(`너무 작거나 퇴화된 파트 ${res.skipped.length}개(꼭짓점 4개 미만·면적 0 등)는 MuJoCo 메시로 만들 수 없어 제외했습니다: ${res.skipped.slice(0, 4).join(', ')}${res.skipped.length > 4 ? ' …' : ''}`, 'warn', 9000);
      if (res.flat.length) toast(`평평한(두께 0) 파트 ${res.flat.length}개는 볼록 껍질을 만들 수 없어 시각 전용 메시로 두고, 충돌은 얇은 박스로 대신했습니다: ${res.flat.slice(0, 4).join(', ')}${res.flat.length > 4 ? ' …' : ''}`, 'warn', 9000);
      if (target === 'zip') { download(`${gopts.name}.zip`, zipFiles(files, gopts.name), 'application/zip'); return; }
      workspace.load({ name: gopts.name, main: 'model.xml', files, source: 'cad' });
      toast(`MJCF 생성 완료 — 링크 ${links.length}개, 메시 ${res.emitted}개`, 'ok');
      go(target);
    }

    function buildMJCF(forced: Set<string>, dropped: Set<string>) {
      const files: FileMap = new Map();
      const flatNames: string[] = [];
      const skipped: string[] = [];
      let emitted = 0;
      const all = sceneBox();
      const dz = gopts.dropToFloor ? -all.min.z : 0;
      const A = (l: Link) => new THREE.Vector3(l.anchor[0], l.anchor[1], l.anchor[2] + dz);
      const f = (v: number) => +v.toFixed(6);
      const v3 = (v: THREE.Vector3 | number[]) => (Array.isArray(v) ? v : [v.x, v.y, v.z]).map(f).join(' ');
      const usedMesh = new Set<string>();
      const meshAssets: string[] = [];
      const lines: string[] = [];
      const ROBOT = gopts.selfCollide ? '' : ' contype="2" conaffinity="1"';
      const emitLink = (l: Link, parentAnchor: THREE.Vector3, depth: number) => {
        const ind = '  '.repeat(depth);
        const anchor = links[0].id === l.id && l.joint === 'fixed' ? new THREE.Vector3(0, 0, 0) : A(l);
        const pos = anchor.clone().sub(parentAnchor);
        lines.push(`${ind}<body name="${l.name}" pos="${v3(pos)}">`);
        // joint
        if (l.joint === 'free' && l.parent < 0) lines.push(`${ind}  <freejoint name="${l.name}_free"/>`);
        else if (l.joint === 'hinge' || l.joint === 'slide') {
          const ax = new THREE.Vector3(...l.axis).normalize();
          const rng = l.limited ? ` range="${f(l.range[0])} ${f(l.range[1])}"` : '';
          lines.push(`${ind}  <joint name="${l.name}_joint" type="${l.joint}" axis="${v3(ax)}"${rng} damping="${f(l.damping)}"/>`);
        } else if (l.joint === 'ball') lines.push(`${ind}  <joint name="${l.name}_joint" type="ball" damping="${f(l.damping)}"/>`);
        // geometry in link-local coordinates
        const myParts = parts.filter((p) => p.link === l.id);
        const localGeos: THREE.BufferGeometry[] = [];
        for (const p of myParts) {
          const g = p.geo.clone();
          g.translate(0, 0, dz);
          g.translate(-anchor.x, -anchor.y, -anchor.z);
          for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
          let mname = safeName(`${l.name}_${p.name}`).slice(0, 60);
          let k = 1; while (usedMesh.has(mname)) mname = `${safeName(`${l.name}_${p.name}`).slice(0, 56)}_${k++}`;
          usedMesh.add(mname); // 제외해도 이름은 소비해서 재생성 시 이름이 바뀌지 않게
          if (dropped.has(mname) || isDegenerate(g)) { skipped.push(mname); continue; }
          localGeos.push(g);
          emitted++;
          files.set(`meshes/${mname}.stl`, geometryToSTL(g));
          const flat = forced.has(mname) || isFlat(g);
          // 평평한 메시: 볼록 껍질·부피를 계산할 수 없으므로 inertia="shell" + 시각 전용
          meshAssets.push(`    <mesh name="${mname}" file="${mname}.stl"${flat ? ' inertia="shell"' : ''}/>`);
          const rgba = `${f(p.color.r)} ${f(p.color.g)} ${f(p.color.b)} 1`;
          const coll = l.collision === 'mesh' && !flat ? ROBOT : ' contype="0" conaffinity="0" group="1"';
          lines.push(`${ind}  <geom name="${mname}" type="mesh" mesh="${mname}" rgba="${rgba}"${coll} density="0"/>`);
          if (flat) {
            flatNames.push(mname);
            if (l.collision === 'mesh') { // 충돌은 얇은 박스로 대체
              g.computeBoundingBox();
              const pb = g.boundingBox!;
              const hs = pb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
              hs.set(Math.max(hs.x, 5e-4), Math.max(hs.y, 5e-4), Math.max(hs.z, 5e-4));
              lines.push(`${ind}  <geom name="${mname}_col" type="box" size="${v3(hs)}" pos="${v3(pb.getCenter(new THREE.Vector3()))}" rgba="1 0.5 0 0.3" group="3"${ROBOT} density="0"/>`);
            }
          }
        }
        if (localGeos.length) {
          const merged = localGeos.length === 1 ? localGeos[0] : mergeGeometries(localGeos, false)!;
          const st = meshStats(merged);
          merged.computeBoundingBox();
          const bb = merged.boundingBox!;
          const bsize = bb.getSize(new THREE.Vector3());
          let vol = st.volume;
          let com = st.centroid.clone();
          let I = st.inertiaPerDensity.slice();
          const boxVol = Math.max(1e-12, bsize.x * bsize.y * bsize.z);
          const bad = !isFinite(vol) || vol < boxVol * 1e-3 || !bb.containsPoint(com);
          if (bad) { // open mesh -> approximate as solid box
            vol = boxVol * 0.5;
            com = bb.getCenter(new THREE.Vector3());
            I = [(bsize.y ** 2 + bsize.z ** 2) / 12 * vol, (bsize.x ** 2 + bsize.z ** 2) / 12 * vol, (bsize.x ** 2 + bsize.y ** 2) / 12 * vol];
          }
          const mass = l.massMode === 'mass' ? l.mass : vol * l.density;
          const scale = mass / Math.max(1e-12, vol);
          let d = I.map((x) => Math.max(1e-9, x * scale));
          // enforce triangle inequality
          for (let k = 0; k < 3; k++) { const s = d[(k + 1) % 3] + d[(k + 2) % 3]; if (d[k] > s) d[k] = s * 0.999; }
          lines.push(`${ind}  <inertial pos="${v3(com)}" mass="${f(Math.max(1e-6, mass))}" diaginertia="${d.map((x) => x.toExponential(4)).join(' ')}"/>`);
          // primitive collision
          if (l.collision !== 'mesh' && l.collision !== 'none') {
            const c = bb.getCenter(new THREE.Vector3());
            const hs = bsize.clone().multiplyScalar(0.5);
            let geom = '';
            if (l.collision === 'box') geom = `type="box" size="${v3(hs)}" pos="${v3(c)}"`;
            else if (l.collision === 'sphere') geom = `type="sphere" size="${f(Math.max(hs.x, hs.y, hs.z))}" pos="${v3(c)}"`;
            else {
              // align with longest axis
              const ax = hs.x >= hs.y && hs.x >= hs.z ? 'x' : hs.y >= hs.z ? 'y' : 'z';
              const len = hs[ax], rad = ax === 'x' ? Math.max(hs.y, hs.z) : ax === 'y' ? Math.max(hs.x, hs.z) : Math.max(hs.x, hs.y);
              const zax = ax === 'x' ? '1 0 0' : ax === 'y' ? '0 1 0' : '0 0 1';
              const half = l.collision === 'capsule' ? Math.max(1e-4, len - rad) : len;
              geom = `type="${l.collision}" size="${f(rad)} ${f(half)}" pos="${v3(c)}" zaxis="${zax}"`;
            }
            lines.push(`${ind}  <geom name="${l.name}_collision" ${geom} rgba="1 0.5 0 0.3" group="3"${ROBOT}/>`);
          }
        } else lines.push(`${ind}  <inertial pos="0 0 0" mass="0.001" diaginertia="1e-6 1e-6 1e-6"/>`);
        for (const c of links.filter((x) => x.parent === l.id)) emitLink(c, anchor, depth + 1);
        lines.push(`${ind}</body>`);
      };
      for (const root of links.filter((l) => l.parent < 0)) emitLink(root, new THREE.Vector3(), 2);
      // actuators
      const acts: string[] = [];
      if (gopts.actuators) for (const l of links) if (l.joint === 'hinge' || l.joint === 'slide') {
        const rng = l.limited ? `${f(l.range[0])} ${f(l.range[1])}` : l.joint === 'hinge' ? '-180 180' : '-1 1';
        acts.push(`    <position name="${l.name}_servo" joint="${l.name}_joint" kp="${gopts.kp}" kv="${f(gopts.kp / 10)}" ctrlrange="${rng}"/>`);
      }
      const floorColl = gopts.selfCollide ? '' : ' contype="1" conaffinity="2"';
      const ext = all.getSize(new THREE.Vector3()).length();
      const xml = `<mujoco model="${gopts.name}">
  <!-- MuJoCo Studio CAD 임포트로 생성됨. 각도 단위: degree -->
  <compiler angle="degree" meshdir="meshes"/>
  <option timestep="0.002" integrator="implicitfast"/>
  <statistic extent="${f(Math.max(0.2, ext))}" center="${v3(all.getCenter(new THREE.Vector3()).setZ((all.max.z - all.min.z) / 2))}"/>
  <asset>
    <texture name="grid" type="2d" builtin="checker" rgb1=".2 .3 .4" rgb2=".1 .15 .2" width="512" height="512" mark="edge" markrgb=".8 .8 .8"/>
    <material name="grid" texture="grid" texrepeat="5 5" texuniform="true" reflectance=".2"/>
${meshAssets.join('\n')}
  </asset>
  <worldbody>
    <light pos="0 0 ${f(Math.max(2, ext * 2))}" dir="0 0 -1"/>
${gopts.floor ? `    <geom name="floor" type="plane" size="0 0 0.05" material="grid"${floorColl}/>\n` : ''}${lines.join('\n')}
  </worldbody>
${acts.length ? `  <actuator>\n${acts.join('\n')}\n  </actuator>\n` : ''}</mujoco>
`;
      let out = xml;
      try { out = formatXML(xml); } catch { /* keep */ }
      files.set('model.xml', new TextEncoder().encode(out));
      return { out, files, flat: flatNames, meshNames: usedMesh, skipped, emitted };
    }

    const pending = takePendingCad();
    if (pending) addFiles(pending);
    else {
      refresh();
      partsEl.appendChild(h('p', { class: 'small' }, h('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); loadDemo(); } }, '데모 어셈블리 불러오기'), ' (박스로 만든 간단한 2관절 팔)'));
    }
    function loadDemo() {
      const mk = (name: string, g: THREE.BufferGeometry, x: number, y: number, z: number, col: [number, number, number]) => { g = g.toNonIndexed(); g.translate(x, y, z); raw.push({ name, file: 'demo', geo: g, color: col }); };
      unit = 'mm'; (unitSel as HTMLSelectElement).value = 'mm';
      upAxis = 'z'; (upSel as HTMLSelectElement).value = 'z';
      mk('base_plate', new THREE.BoxGeometry(200, 200, 20), 0, 0, 10, [0.4, 0.45, 0.5]);
      mk('column', new THREE.CylinderGeometry(30, 30, 200, 32).rotateX(Math.PI / 2), 0, 0, 120, [0.3, 0.5, 0.8]);
      mk('upper_arm', new THREE.BoxGeometry(250, 40, 40), 125, 0, 240, [0.9, 0.55, 0.15]);
      mk('elbow_pin', new THREE.CylinderGeometry(25, 25, 60, 24), 250, 0, 240, [0.6, 0.6, 0.6]);
      mk('forearm', new THREE.BoxGeometry(200, 30, 30), 350, 0, 240, [0.2, 0.7, 0.4]);
      mk('gripper', new THREE.SphereGeometry(25, 24, 16), 460, 0, 240, [0.85, 0.2, 0.3]);
      rebuildParts();
      // links: base(plate) fixed; column+upper arm hinge z at base; forearm+pin+gripper hinge y at elbow
      const s = 0.001;
      const l1 = newLink('shoulder', links[0].id, 'hinge'); l1.axis = [0, 0, 1]; l1.anchor = [0, 0, 20 * s]; l1.range = [-170, 170]; links.push(l1);
      const l2 = newLink('elbow', l1.id, 'hinge'); l2.axis = [0, 1, 0]; l2.anchor = [250 * s, 0, 240 * s]; l2.range = [-120, 120]; links.push(l2);
      parts.forEach((p) => { p.link = p.name === 'base_plate' ? links[0].id : p.name === 'column' || p.name === 'upper_arm' ? l1.id : l2.id; });
      activeLink = l2.id;
      gopts.name = 'demo_arm';
      refresh();
      vp.fit(sceneBox());
      toast('데모 어셈블리: 링크 3개(base, shoulder, elbow)가 이미 설정되어 있습니다. [생성 → 플레이그라운드]를 눌러보세요', 'info', 6000);
    }

    return () => vp.dispose();
  },
};

void fmt;
