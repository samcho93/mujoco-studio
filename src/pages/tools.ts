import type { Page } from '../main';
import * as THREE from 'three';
import { h, clear, add, helpBtn, num, select, fmt, toast, panel } from '../ui/dom';
import { workspace } from '../core/workspace';
import { compileWorkspace, kvTable } from './common';
import { Names, modelStats, JNT_NAMES } from '../core/mujoco';
import { pickFiles } from '../core/files';
import { loadMeshFile, meshStats } from '../core/meshconv';
import { highlightXML } from '../ui/markdown';

const TOOLS: { id: string; icon: string; title: string; desc: string; build: () => HTMLElement }[] = [
  { id: 'inertia', icon: '⚖️', title: '관성 계산기', desc: '기본 형상의 질량·관성 텐서 → <inertial>', build: inertiaTool },
  { id: 'rotation', icon: '🔄', title: '회전 변환기', desc: 'Euler ↔ 쿼터니언 ↔ axis-angle ↔ 행렬', build: rotationTool },
  { id: 'units', icon: '📏', title: '단위 변환', desc: '길이·각도·질량·토크', build: unitTool },
  { id: 'color', icon: '🎨', title: '색상 → rgba', desc: '색상 선택기 → MJCF rgba', build: colorTool },
  { id: 'analyze', icon: '🩺', title: '모델 분석기', desc: '현재 모델 요약과 잠재 문제 진단', build: analyzeTool },
  { id: 'mesh', icon: '🧊', title: '메시 분석기', desc: '메시 부피·질량·관성·크기', build: meshTool },
];

export const toolsPage: Page = {
  id: 'tools', title: '도구 모음', icon: '🧰', help: 'tools', desc: '계산기·변환기·분석기',
  mount(el, arg) {
    let cur = TOOLS.find((t) => t.id === arg) ?? TOOLS[0];
    const nav = h('div', { class: 'tool-nav' });
    const body = h('div', { class: 'tool-body' });
    el.append(h('div', { class: 'tools-layout' }, h('div', { class: 'side left' }, h('div', { class: 'panel-head' }, h('h4', null, '도구'), helpBtn('tools')), nav), body));
    const render = () => {
      clear(nav);
      for (const t of TOOLS) nav.appendChild(h('a', { href: `#/tools/${t.id}`, class: 'tool-link' + (t === cur ? ' active' : ''), onclick: (e: Event) => { e.preventDefault(); cur = t; history.replaceState(null, '', `#/tools/${t.id}`); render(); } },
        h('span', null, t.icon), h('div', null, h('b', null, t.title), h('div', { class: 'small muted' }, t.desc))));
      clear(body).append(h('h2', null, `${cur.icon} ${cur.title} `, helpBtn('tools')), cur.build());
    };
    render();
  },
};

function out(xml: string) {
  return h('div', { class: 'code-block' }, h('button', { class: 'copy-btn', onclick: () => navigator.clipboard?.writeText(xml).then(() => toast('복사했습니다', 'ok', 1000)) }, '복사'), h('pre', { html: highlightXML(xml) }));
}

// ---------------- inertia ----------------
function inertiaTool() {
  const s = { shape: 'box', mode: 'mass', mass: 1, density: 1000, x: 0.1, y: 0.1, z: 0.1, r: 0.05, r2: 0.03, len: 0.2 };
  const res = h('div');
  const form = h('div', { class: 'form-grid' });
  const calc = () => {
    let vol = 0, I = [0, 0, 0];
    const { x, y, z, r, r2, len } = s;
    switch (s.shape) {
      case 'box': vol = x * y * z; I = [(y * y + z * z) / 12, (x * x + z * z) / 12, (x * x + y * y) / 12]; break;
      case 'sphere': vol = (4 / 3) * Math.PI * r ** 3; I = [0.4 * r * r, 0.4 * r * r, 0.4 * r * r]; break;
      case 'cylinder': vol = Math.PI * r * r * len; I = [(3 * r * r + len * len) / 12, (3 * r * r + len * len) / 12, r * r / 2]; break;
      case 'tube': vol = Math.PI * (r * r - r2 * r2) * len; I = [(3 * (r * r + r2 * r2) + len * len) / 12, (3 * (r * r + r2 * r2) + len * len) / 12, (r * r + r2 * r2) / 2]; break;
      case 'capsule': {
        const vc = Math.PI * r * r * len, vs = (4 / 3) * Math.PI * r ** 3;
        vol = vc + vs;
        const mc = vc / vol, ms = vs / vol;
        const Iz = mc * r * r / 2 + ms * 0.4 * r * r;
        const Ix = mc * (3 * r * r + len * len) / 12 + ms * (0.4 * r * r + len * len / 4 + 3 * len * r / 8);
        I = [Ix, Ix, Iz];
        break;
      }
    }
    const mass = s.mode === 'mass' ? s.mass : vol * s.density;
    const d = I.map((v) => v * mass);
    const size = s.shape === 'box' ? `${fmt(x / 2, 4)} ${fmt(y / 2, 4)} ${fmt(z / 2, 4)}` : s.shape === 'sphere' ? fmt(r, 4) : `${fmt(r, 4)} ${fmt(len / 2, 4)}`;
    const gtype = s.shape === 'tube' ? 'cylinder' : s.shape;
    add(clear(res), kvTable([['부피', `${vol.toExponential(4)} m³`], ['질량', `${fmt(mass, 4)} kg`], ['Ixx, Iyy, Izz', d.map((v) => v.toExponential(4)).join(', ') + ' kg·m²'], ['밀도', `${fmt(mass / vol, 1)} kg/m³`]]),
      h('h4', null, 'MJCF'), out(`<inertial pos="0 0 0" mass="${+mass.toPrecision(6)}" diaginertia="${d.map((v) => +v.toPrecision(5)).join(' ')}"/>\n<!-- 같은 형상의 geom: -->\n<geom type="${gtype}" size="${size}" mass="${+mass.toPrecision(6)}"/>`),
      h('p', { class: 'small muted' }, '좌표계: 형상의 중심 기준, 원기둥/캡슐의 축 = Z. 단위: m, kg. 속 빈 원기둥은 MuJoCo에 직접 형상이 없으므로 <inertial>로 지정하세요.'));
  };
  const rebuild = () => {
    clear(form);
    const n = (label: string, key: keyof typeof s, tip?: string) => h('div', { class: 'field-row', tip }, h('span', null, label), num(s[key] as number, (v) => { (s as any)[key] = v; calc(); }, { width: '110px' }));
    form.append(
      h('div', { class: 'field-row' }, h('span', null, '형상'), select([{ value: 'box', label: '직육면체' }, { value: 'sphere', label: '구' }, { value: 'cylinder', label: '원기둥' }, { value: 'capsule', label: '캡슐' }, { value: 'tube', label: '속 빈 원기둥(파이프)' }], s.shape, (v) => { s.shape = v; rebuild(); })),
      h('div', { class: 'field-row' }, h('span', null, '기준'), select([{ value: 'mass', label: '질량 입력' }, { value: 'density', label: '밀도 입력' }], s.mode, (v) => { s.mode = v; rebuild(); })),
      s.mode === 'mass' ? n('질량 (kg)', 'mass') : n('밀도 (kg/m³)', 'density', '알루미늄 2700, 강철 7850, PLA 1240, 물 1000'),
      ...(s.shape === 'box' ? [n('X 길이 (m)', 'x'), n('Y 길이 (m)', 'y'), n('Z 길이 (m)', 'z')] : s.shape === 'sphere' ? [n('반지름 (m)', 'r')] : s.shape === 'tube' ? [n('바깥 반지름', 'r'), n('안쪽 반지름', 'r2'), n('길이 (m)', 'len')] : [n('반지름 (m)', 'r'), n(s.shape === 'capsule' ? '원통부 길이 (m)' : '길이 (m)', 'len')]));
    calc();
  };
  rebuild();
  return h('div', { class: 'tool-2col' }, panel('입력', 'concept-inertia', form), panel('결과', 'concept-inertia', res));
}

// ---------------- rotation ----------------
function rotationTool() {
  const st = { ex: 0, ey: 0, ez: 90, deg: true, order: 'XYZ' as THREE.EulerOrder };
  const q = new THREE.Quaternion();
  const res = h('div');
  const inputs = h('div');
  const fromEuler = () => { const k = st.deg ? Math.PI / 180 : 1; q.setFromEuler(new THREE.Euler(st.ex * k, st.ey * k, st.ez * k, st.order)); show(); };
  const show = () => {
    const e = new THREE.Euler().setFromQuaternion(q, st.order);
    const k = st.deg ? 180 / Math.PI : 1;
    const m = new THREE.Matrix4().makeRotationFromQuaternion(q).elements; // column-major
    const R = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];
    const ang = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
    const s = Math.sqrt(Math.max(0, 1 - q.w * q.w)) || 1;
    const ax = [q.x / s, q.y / s, q.z / s].map((v) => (q.w < 0 ? -v : v));
    const f = (v: number) => +v.toFixed(6);
    const quat = `${f(q.w)} ${f(q.x)} ${f(q.y)} ${f(q.z)}`;
    add(clear(res), kvTable([
      ['쿼터니언 (w x y z)', quat], ['Euler ' + st.order, `${f(e.x * k)} ${f(e.y * k)} ${f(e.z * k)} ${st.deg ? '°' : 'rad'}`],
      ['axis-angle', `축 (${ax.map(f).join(', ')}) / ${f(ang * k)} ${st.deg ? '°' : 'rad'}`],
      ['회전행렬', `${R.slice(0, 3).map(f).join('  ')}\n${R.slice(3, 6).map(f).join('  ')}\n${R.slice(6).map(f).join('  ')}`],
    ]), h('h4', null, 'MJCF 속성 (모두 같은 회전)'), out(
      `quat="${quat}"\neuler="${f(st.ex)} ${f(st.ey)} ${f(st.ez)}"   <!-- compiler angle="${st.deg ? 'degree' : 'radian'}" eulerseq="${st.order.toLowerCase()}" 필요 -->\naxisangle="${ax.map(f).join(' ')} ${f(ang * k)}"\nxyaxes="${f(R[0])} ${f(R[3])} ${f(R[6])} ${f(R[1])} ${f(R[4])} ${f(R[7])}"\nzaxis="${f(R[2])} ${f(R[5])} ${f(R[8])}"`),
      h('p', { class: 'small muted' }, '⚠️ MuJoCo 쿼터니언은 w가 맨 앞(w x y z)입니다. ROS/three.js/scipy는 x y z w 순서이니 주의하세요. MJCF의 euler 기본 순서는 "xyz"(소문자=회전 축이 이동하는 intrinsic)입니다.'));
  };
  const qin = h('input', { class: 'input', placeholder: 'w x y z  (예: 0.7071 0 0 0.7071)', style: 'width:100%' }) as HTMLInputElement;
  qin.onchange = () => { const v = qin.value.trim().split(/[\s,]+/).map(Number); if (v.length === 4 && v.every(isFinite)) { q.set(v[1], v[2], v[3], v[0]).normalize(); const e = new THREE.Euler().setFromQuaternion(q, st.order); const k = st.deg ? 180 / Math.PI : 1; st.ex = +(e.x * k).toFixed(6); st.ey = +(e.y * k).toFixed(6); st.ez = +(e.z * k).toFixed(6); build(); show(); } else toast('w x y z 4개 숫자를 입력하세요', 'warn'); };
  const build = () => {
    clear(inputs).append(
      h('div', { class: 'field-row' }, h('span', null, '각도 단위'), select([{ value: 'deg', label: '도(°)' }, { value: 'rad', label: '라디안' }], st.deg ? 'deg' : 'rad', (v) => { const k = v === 'deg' ? 180 / Math.PI : Math.PI / 180; st.ex *= k; st.ey *= k; st.ez *= k; st.deg = v === 'deg'; build(); fromEuler(); })),
      h('div', { class: 'field-row' }, h('span', null, 'Euler 순서'), select(['XYZ', 'XZY', 'YXZ', 'YZX', 'ZXY', 'ZYX'].map((o) => ({ value: o, label: o })), st.order, (v) => { st.order = v as THREE.EulerOrder; fromEuler(); })),
      h('div', { class: 'field-row' }, h('span', null, 'Euler X Y Z'), num(st.ex, (v) => { st.ex = v; fromEuler(); }, { width: '80px' }), num(st.ey, (v) => { st.ey = v; fromEuler(); }, { width: '80px' }), num(st.ez, (v) => { st.ez = v; fromEuler(); }, { width: '80px' })),
      h('label', { class: 'lbl' }, '또는 쿼터니언 입력 (MuJoCo 순서 w x y z) 후 Enter'), qin);
  };
  build(); fromEuler();
  return h('div', { class: 'tool-2col' }, panel('입력', 'concept-coordinates', inputs), panel('결과', 'concept-coordinates', res));
}

// ---------------- units ----------------
function unitTool() {
  const groups: Record<string, Record<string, number>> = {
    '길이': { m: 1, cm: 0.01, mm: 0.001, inch: 0.0254, ft: 0.3048 },
    '각도': { rad: 1, deg: Math.PI / 180, rev: 2 * Math.PI },
    '질량': { kg: 1, g: 0.001, lb: 0.45359237, oz: 0.028349523 },
    '토크': { 'N·m': 1, 'N·cm': 0.01, 'N·mm': 0.001, 'kgf·cm': 0.0980665, 'lbf·in': 0.112984829, 'ozf·in': 0.00706155 },
    '힘': { N: 1, kgf: 9.80665, lbf: 4.448222 },
    '각속도': { 'rad/s': 1, 'deg/s': Math.PI / 180, rpm: (2 * Math.PI) / 60 },
  };
  const box = h('div', { class: 'unit-grid' });
  for (const [g, units] of Object.entries(groups)) {
    const keys = Object.keys(units);
    let from = keys[0], to = keys[1], val = 1;
    const outEl = h('b', { class: 'mono' });
    const upd = () => { outEl.textContent = fmt((val * units[from]) / units[to], 6) + ' ' + to; };
    box.appendChild(panel(g, null, h('div', { class: 'field-row' }, num(val, (v) => { val = v; upd(); }, { width: '100px' }),
      select(keys.map((k) => ({ value: k, label: k })), from, (v) => { from = v; upd(); }), h('span', null, '→'),
      select(keys.map((k) => ({ value: k, label: k })), to, (v) => { to = v; upd(); })), outEl));
    upd();
  }
  return h('div', null, h('p', { class: 'muted' }, 'MuJoCo는 SI 단위(m, kg, s, N, rad)를 사용합니다. 단, MJCF의 각도 속성은 compiler angle 설정(기본: degree)을 따릅니다.'), box);
}

// ---------------- color ----------------
function colorTool() {
  const pick = h('input', { type: 'color', value: '#4f8cff', class: 'color-big' }) as HTMLInputElement;
  let alpha = 1;
  const res = h('div');
  const upd = () => {
    const c = new THREE.Color(pick.value);
    const v = `${+c.r.toFixed(3)} ${+c.g.toFixed(3)} ${+c.b.toFixed(3)} ${alpha}`;
    add(clear(res), h('div', { class: 'swatch-big', style: `background:${pick.value};opacity:${alpha}` }), out(`rgba="${v}"\n<material name="my_color" rgba="${v}" specular="0.5" shininess="0.5"/>`));
  };
  pick.oninput = upd;
  const presets = ['#d94a4a', '#e8873a', '#f2c94c', '#3fb27f', '#3a86d9', '#7b5cd6', '#9aa5b1', '#2b2f36', '#f5f5f5'];
  upd();
  return h('div', { class: 'tool-2col' }, panel('색상 선택', null, pick,
    h('div', { class: 'row gap wrap' }, ...presets.map((p) => h('button', { class: 'swatch', style: `background:${p}`, onclick: () => { pick.value = p; upd(); } }))),
    h('div', { class: 'field-row' }, h('span', null, '알파(투명도)'), num(alpha, (v) => { alpha = Math.max(0, Math.min(1, v)); upd(); }, { step: 0.1, min: 0, max: 1, width: '80px' }))), panel('MJCF', null, res));
}

// ---------------- analyzer ----------------
function analyzeTool() {
  const box = h('div');
  if (!workspace.hasModel) { box.appendChild(h('p', { class: 'muted' }, '워크스페이스에 모델이 없습니다.')); return box; }
  const r = compileWorkspace();
  if (r.error) { box.appendChild(h('div', { class: 'error-banner' }, h('b', null, '컴파일 오류'), h('pre', null, r.error))); return box; }
  const m = r.model;
  const st = modelStats(m);
  const names = new Names(m);
  const issues: { lvl: 'warn' | 'info' | 'err'; text: string }[] = [];
  for (let b = 1; b < m.nbody; b++) {
    const jn = m.body_jntnum[b];
    if (m.body_mass[b] < 1e-6 && jn > 0) issues.push({ lvl: 'err', text: `바디 "${names.body(b)}": 관절이 있는데 질량이 0에 가깝습니다 — 시뮬레이션이 불안정해집니다. geom에 크기/밀도를 주거나 <inertial>을 추가하세요.` });
    const I = [m.body_inertia[b * 3], m.body_inertia[b * 3 + 1], m.body_inertia[b * 3 + 2]];
    if (m.body_mass[b] > 0 && Math.max(...I) / Math.max(1e-12, Math.min(...I)) > 1e4) issues.push({ lvl: 'warn', text: `바디 "${names.body(b)}": 관성 비율이 매우 큽니다(${(Math.max(...I) / Math.max(1e-12, Math.min(...I))).toExponential(1)}). 수치적으로 강성이 커질 수 있습니다.` });
  }
  for (let j = 0; j < m.njnt; j++) {
    const t = m.jnt_type[j];
    if ((t === 2 || t === 3) && !m.jnt_limited[j] && m.nu > 0) issues.push({ lvl: 'info', text: `관절 "${names.joint(j)}" (${JNT_NAMES[t]}): 범위 제한이 없습니다.` });
    const dof = m.jnt_dofadr[j];
    if ((t === 2 || t === 3) && (m.dof_damping?.[dof] ?? 0) === 0 && (m.dof_armature?.[dof] ?? 0) === 0) issues.push({ lvl: 'info', text: `관절 "${names.joint(j)}": damping과 armature가 0입니다. 약간의 감쇠(0.01~1)는 안정성을 높입니다.` });
  }
  if (m.opt.timestep > 0.01) issues.push({ lvl: 'warn', text: `timestep ${m.opt.timestep}s 가 큽니다. 보통 0.001~0.005 를 권장합니다.` });
  let ngeomColl = 0;
  for (let g = 0; g < m.ngeom; g++) if (m.geom_contype[g] || m.geom_conaffinity[g]) ngeomColl++;
  if (!ngeomColl) issues.push({ lvl: 'warn', text: '충돌하는 geom이 하나도 없습니다 (contype/conaffinity 모두 0).' });
  let hasPlane = false;
  for (let g = 0; g < m.ngeom; g++) if (m.geom_type[g] === 0) hasPlane = true;
  if (!hasPlane) issues.push({ lvl: 'info', text: '바닥 평면(plane)이 없습니다. 고정형 로봇이 아니라면 바닥을 추가하세요.' });
  for (let i = 0; i < m.nu; i++) if (!m.actuator_ctrllimited[i]) issues.push({ lvl: 'info', text: `액추에이터 "${names.actuator(i)}": ctrlrange가 없습니다.` });
  const maxFaces = Math.max(0, ...Array.from(m.mesh_facenum as Int32Array));
  if (maxFaces > 50000) issues.push({ lvl: 'warn', text: `삼각형이 ${maxFaces}개인 메시가 있습니다. 시각용은 괜찮지만, 충돌용은 단순화(수천 개 이하)를 권장합니다.` });
  if (!issues.length) issues.push({ lvl: 'info', text: '특별한 문제를 찾지 못했습니다 👍' });
  box.append(
    h('div', { class: 'tool-2col' },
      panel('요약', 'viewer', kvTable([['모델', workspace.name], ['nq / nv / nu', `${st.nq} / ${st.nv} / ${st.nu}`], ['바디 / 관절 / geom', `${st.nbody} / ${st.njnt} / ${st.ngeom}`], ['메시 / 텍스처 / 재질', `${st.nmesh} / ${st.ntex} / ${st.nmat}`], ['센서 / 텐던 / equality', `${st.nsensor} / ${st.ntendon} / ${st.neq}`], ['키프레임 / 카메라 / 조명', `${st.nkey} / ${st.ncam} / ${st.nlight}`], ['총 질량', fmt(st.totalMass) + ' kg'], ['timestep', st.timestep + ' s'], ['적분기', ['Euler', 'RK4', 'implicit', 'implicitfast'][m.opt.integrator] ?? '?'], ['컴파일 시간', r.ms.toFixed(1) + ' ms']])),
      panel('진단', 'faq-troubleshooting', h('div', { class: 'issues' }, ...issues.map((i) => h('div', { class: `log ${i.lvl}` }, (i.lvl === 'err' ? '⛔ ' : i.lvl === 'warn' ? '⚠️ ' : 'ℹ️ ') + i.text))))),
  );
  const tbl = h('table', { class: 'kv' }, h('tr', null, h('th', null, '바디'), h('th', null, '질량 (kg)'), h('th', null, '관절'), h('th', null, 'geom')));
  for (let b = 1; b < m.nbody; b++) tbl.appendChild(h('tr', null, h('td', null, names.body(b)), h('td', { class: 'mono' }, fmt(m.body_mass[b])), h('td', null, String(m.body_jntnum[b])), h('td', null, String(m.body_geomnum[b]))));
  box.appendChild(panel('바디별 질량', 'concept-inertia', tbl));
  m.delete();
  return box;
}

// ---------------- mesh analyzer ----------------
function meshTool() {
  const res = h('div');
  let scale = 0.001, density = 1000;
  let last: { name: string; geo: THREE.BufferGeometry } | null = null;
  const show = () => {
    if (!last) return;
    const g = last.geo.clone().scale(scale, scale, scale);
    const s = meshStats(g);
    const size = s.box.getSize(new THREE.Vector3());
    const mass = s.volume * density;
    const I = s.inertiaPerDensity.map((v) => v * density);
    add(clear(res), kvTable([
      ['파일', last.name], ['삼각형 수', String(s.ntri)], ['크기 (m)', `${fmt(size.x, 4)} × ${fmt(size.y, 4)} × ${fmt(size.z, 4)}`],
      ['바운딩박스 최소', `${fmt(s.box.min.x, 4)} ${fmt(s.box.min.y, 4)} ${fmt(s.box.min.z, 4)}`],
      ['부피', `${s.volume.toExponential(4)} m³`], ['무게중심', `${fmt(s.centroid.x, 4)} ${fmt(s.centroid.y, 4)} ${fmt(s.centroid.z, 4)}`],
      ['질량 (밀도 기준)', `${fmt(mass, 4)} kg`], ['관성 (무게중심 축, 대각)', I.map((v) => v.toExponential(3)).join(', ')],
    ]), h('h4', null, 'MJCF'), out(`<mesh name="${last.name.replace(/\.\w+$/, '')}" file="${last.name}"${scale !== 1 ? ` scale="${scale} ${scale} ${scale}"` : ''}/>\n<geom type="mesh" mesh="${last.name.replace(/\.\w+$/, '')}" density="${density}"/>`),
      s.ntri > 20000 ? h('div', { class: 'callout warn' }, '⚠️ 삼각형이 많습니다. 충돌 계산에는 convex hull이 쓰이므로 괜찮지만, 로딩·렌더링이 느려질 수 있습니다.') : null,
      size.length() > 5 ? h('div', { class: 'callout warn' }, '⚠️ 크기가 수 미터 이상입니다. 단위가 mm라면 scale 0.001을 선택하세요.') : null,
      h('p', { class: 'small muted' }, '부피·관성은 메시가 닫혀 있다고(watertight) 가정한 값입니다. MuJoCo는 충돌 계산 시 메시의 볼록 껍질(convex hull)을 사용합니다.'));
  };
  const btn = h('button', { class: 'btn primary', onclick: async () => {
    const f = await pickFiles({ multiple: false, accept: '.stl,.obj,.ply,.glb,.gltf,.3mf,.dae,.step,.stp' });
    const [name, data] = [...f][0] ?? [];
    if (!name) return;
    try {
      const parts = await loadMeshFile(name, data);
      const { mergeGeometries } = await import('three/examples/jsm/utils/BufferGeometryUtils.js');
      const geos = parts.map((p) => (p.geometry.index ? p.geometry.toNonIndexed() : p.geometry));
      for (const g of geos) for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
      last = { name: name.split('/').pop()!, geo: geos.length === 1 ? geos[0] : mergeGeometries(geos, false)! };
      show();
    } catch (e: any) { toast(e.message, 'error'); }
  } }, '📂 메시 파일 선택');
  return h('div', { class: 'tool-2col' }, panel('입력', 'concept-meshes', btn,
    h('div', { class: 'field-row' }, h('span', null, '단위'), select([{ value: '0.001', label: 'mm → m (×0.001)' }, { value: '0.01', label: 'cm → m' }, { value: '1', label: 'm (그대로)' }, { value: '0.0254', label: 'inch → m' }], String(scale), (v) => { scale = +v; show(); })),
    h('div', { class: 'field-row' }, h('span', null, '밀도 (kg/m³)'), num(density, (v) => { density = v; show(); }, { width: '100px' }))), panel('결과', 'concept-meshes', res));
}
