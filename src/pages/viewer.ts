import type { Page } from '../main';
import { h, clear, panel, fmt, helpBtn, toast } from '../ui/dom';
import { SimView } from '../ui/simview';
import { workspace } from '../core/workspace';
import { compileWorkspace, errorBanner, bodyTree, TreeNode, jointDesc, geomDesc, kvTable, vec } from './common';
import { Names, modelStats, mj, MjModel, GEOM_NAMES, JNT_NAMES } from '../core/mujoco';
import { go, setThumbProvider } from '../core/actions';

export const viewerPage: Page = {
  id: 'viewer', title: '뷰어', icon: '🔍', help: 'viewer', desc: '모델 구조 탐색과 기구학 확인',
  mount(el) {
    const left = h('div', { class: 'side left' });
    const right = h('div', { class: 'side right' });
    const center = h('div', { class: 'center' });
    const bottom = h('div', { class: 'bottom-dock' });
    const msg = h('div', { class: 'msg-host' });
    el.append(h('div', { class: 'three-col' }, left, h('div', { class: 'center-col' }, msg, center, bottom), right));
    const view = new SimView(center, { physics: false, helpId: 'view-controls' });
    setThumbProvider(() => thumb(view));
    let model: MjModel | null = null;

    const load = (keepCam = false) => {
      clear(msg); clear(left); clear(right); clear(bottom);
      const r = compileWorkspace();
      if (r.error) { msg.appendChild(errorBanner(r.error)); view.setModel(null); return; }
      view.setModel(r.model, keepCam);
      model = view.model;
      if (!model) return;
      buildLeft(); buildRight(-1); buildBottom();
    };

    const buildLeft = () => {
      const m = model!;
      const st = modelStats(m);
      const tree = h('div', { class: 'tree' });
      const renderNode = (n: TreeNode, depth: number): HTMLElement => {
        const names = new Names(m);
        const row = h('div', { class: 'tree-row', 'data-body': String(n.id), style: `padding-left:${depth * 14 + 6}px` },
          h('span', { class: 'tw' }, n.children.length ? '▾' : '·'), h('span', { class: 'ti body' }, '⬢'), h('span', null, n.name),
          n.joints.length ? h('span', { class: 'badge' }, n.joints.map((j) => JNT_NAMES[m.jnt_type[j]]).join(',')) : null);
        row.onclick = () => select(n.id);
        const kids = h('div', { class: 'tree-kids' });
        for (const j of n.joints) kids.appendChild(h('div', { class: 'tree-row leaf', style: `padding-left:${(depth + 1) * 14 + 6}px`, onclick: () => select(n.id) }, h('span', { class: 'ti jnt' }, '↻'), names.joint(j), h('span', { class: 'muted' }, ` ${JNT_NAMES[m.jnt_type[j]]}`)));
        for (const g of n.geoms) kids.appendChild(h('div', { class: 'tree-row leaf', style: `padding-left:${(depth + 1) * 14 + 6}px`, onclick: () => select(n.id) }, h('span', { class: 'ti geom' }, '◆'), names.geom(g), h('span', { class: 'muted' }, ` ${GEOM_NAMES[m.geom_type[g]]}`)));
        for (const c of n.children) kids.appendChild(renderNode(c, depth + 1));
        const tw = row.querySelector('.tw') as HTMLElement;
        tw.onclick = (e) => { e.stopPropagation(); kids.classList.toggle('collapsed'); tw.textContent = kids.classList.contains('collapsed') ? '▸' : '▾'; };
        return h('div', null, row, kids);
      };
      tree.appendChild(renderNode(bodyTree(m), 0));
      left.append(
        panel('모델 정보', 'viewer', kvTable([
          ['이름', workspace.name], ['자유도 nq / nv', `${st.nq} / ${st.nv}`], ['액추에이터 nu', st.nu],
          ['바디 / 관절', `${st.nbody} / ${st.njnt}`], ['geom / 메시', `${st.ngeom} / ${st.nmesh}`],
          ['센서 / 텐던', `${st.nsensor} / ${st.ntendon}`], ['총 질량', fmt(st.totalMass) + ' kg'],
          ['timestep', st.timestep + ' s'], ['크기(extent)', fmt(st.extent) + ' m'],
        ]), h('div', { class: 'row gap wrap' },
          h('button', { class: 'btn small', onclick: () => go('playground') }, '▶ 시뮬레이션'),
          h('button', { class: 'btn small', onclick: () => go('editor') }, '📝 편집'),
          h('button', { class: 'btn small', onclick: () => go('tools/analyze') }, '🩺 분석'))),
        panel('모델 트리', 'viewer', tree));
    };

    const select = (b: number) => {
      view.scene?.select(b);
      for (const r of Array.from(left.querySelectorAll('.tree-row[data-body]'))) r.classList.toggle('sel', (r as HTMLElement).dataset.body === String(b));
      buildRight(b);
    };
    view.onSelect = (b) => {
      select(b);
      left.querySelector(`.tree-row[data-body="${b}"]`)?.scrollIntoView({ block: 'nearest' });
    };

    const buildRight = (b: number) => {
      clear(right);
      const m = model!;
      if (b < 0) {
        right.appendChild(panel('속성', 'viewer', h('p', { class: 'muted' }, '3D 화면이나 트리에서 바디를 클릭하면 속성이 표시됩니다.')));
        return;
      }
      const names = new Names(m);
      const d = view.data!;
      const rows: any[] = [
        ['이름', names.body(b)], ['ID', b], ['부모', names.body(m.body_parentid[b])],
        ['질량', fmt(m.body_mass[b]) + ' kg'], ['하위 트리 질량', fmt(m.body_subtreemass[b]) + ' kg'],
        ['관성(대각)', vec(m.body_inertia, b, 3, 4)], ['위치(부모 기준)', vec(m.body_pos, b, 3)],
        ['방향 quat(w x y z)', vec(m.body_quat, b, 4)], ['월드 위치', vec(d.xpos, b, 3)], ['COM(로컬)', vec(m.body_ipos, b, 3)],
      ];
      right.appendChild(panel('바디', 'concept-body-geom-joint', kvTable(rows)));
      const ja = m.body_jntadr[b], jn = m.body_jntnum[b];
      for (let j = ja; j < ja + jn; j++) right.appendChild(panel('관절: ' + names.joint(j), 'concept-body-geom-joint', kvTable(jointDesc(m, j))));
      const ga = m.body_geomadr[b], gn = m.body_geomnum[b];
      for (let g = ga; g < ga + gn; g++) right.appendChild(panel('Geom: ' + names.geom(g), 'concept-contacts', kvTable(geomDesc(m, g))));
    };

    const buildBottom = () => {
      const m = model!;
      const names = new Names(m);
      const sliders = h('div', { class: 'slider-grid' });
      const inputs: { j: number; inp: HTMLInputElement; val: HTMLElement }[] = [];
      for (let j = 0; j < m.njnt; j++) {
        const t = m.jnt_type[j];
        if (t !== 2 && t !== 3) continue;
        const adr = m.jnt_qposadr[j];
        let lo: number, hi: number;
        if (m.jnt_limited[j]) { lo = m.jnt_range[j * 2]; hi = m.jnt_range[j * 2 + 1]; }
        else if (t === 3) { lo = -Math.PI; hi = Math.PI; }
        else { lo = -m.stat.extent; hi = m.stat.extent; }
        const inp = h('input', { type: 'range', min: String(lo), max: String(hi), step: String((hi - lo) / 1000), value: String(view.data!.qpos[adr]) }) as HTMLInputElement;
        const val = h('span', { class: 'sv' }, fmt(view.data!.qpos[adr]));
        inp.oninput = () => {
          view.data!.qpos[adr] = parseFloat(inp.value);
          val.textContent = t === 3 ? `${fmt(+inp.value)} (${(+inp.value * 180 / Math.PI).toFixed(1)}°)` : fmt(+inp.value);
          view.forward();
        };
        inputs.push({ j, inp, val });
        sliders.appendChild(h('div', { class: 'slider-row', tip: `${JNT_NAMES[t]} 관절 · 범위 ${fmt(lo)} ~ ${fmt(hi)}` }, h('label', null, names.joint(j)), inp, val));
      }
      const keys = h('div', { class: 'row gap wrap' });
      for (let k = 0; k < m.nkey; k++) keys.appendChild(h('button', { class: 'btn small', onclick: () => { view.resetToKey(k); sync(); } }, '🔑 ' + names.key(k)));
      const sync = () => inputs.forEach(({ j, inp, val }) => { const v = view.data!.qpos[m.jnt_qposadr[j]]; inp.value = String(v); val.textContent = fmt(v); });
      bottom.append(h('div', { class: 'dock-head' }, h('h4', null, '관절 슬라이더 (기구학)'), helpBtn('viewer'),
        h('span', { class: 'muted small' }, '물리 없이 자세만 변경합니다 — hinge/slide 관절'),
        h('div', { class: 'grow' }), keys,
        h('button', { class: 'btn small', onclick: () => { mj().mj_resetData(m, view.data!); view.forward(); sync(); } }, '↺ 영자세')),
        inputs.length ? sliders : h('p', { class: 'muted small' }, '조작 가능한 hinge/slide 관절이 없습니다.'));
    };

    load();
    const off = workspace.on((reason) => { if (reason !== 'rename') load(reason === 'edit'); });
    const key = (e: KeyboardEvent) => { if ((e.target as HTMLElement).tagName === 'INPUT') return; if (e.key === 'f' || e.key === 'F') view.fit(); };
    window.addEventListener('keydown', key);
    return () => { off(); view.dispose(); window.removeEventListener('keydown', key); setThumbProvider(null); };
  },
};

export function thumb(view: SimView): string | undefined {
  try {
    const cv = view.vp.renderer.domElement;
    view.vp.renderer.render(view.vp.scene, view.vp.camera);
    const t = document.createElement('canvas');
    t.width = 320; t.height = 200;
    const g = t.getContext('2d')!;
    const ar = cv.width / cv.height, tr = 320 / 200;
    let sw = cv.width, sh = cv.height, sx = 0, sy = 0;
    if (ar > tr) { sw = cv.height * tr; sx = (cv.width - sw) / 2; } else { sh = cv.width / tr; sy = (cv.height - sh) / 2; }
    g.drawImage(cv, sx, sy, sw, sh, 0, 0, 320, 200);
    return t.toDataURL('image/jpeg', 0.8);
  } catch { toast('썸네일 생성 실패', 'warn'); return undefined; }
}
