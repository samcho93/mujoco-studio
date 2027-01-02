// MJCF 에디터 — 그래픽 툴처럼 3D에서 클릭·드래그로 편집하고, 선택한 요소의 XML 위치를 함께 하이라이트한다.
// 레이아웃: [구조 트리 | 파일]  ·  [편집 툴바 + 3D 뷰]  ·  [속성/레퍼런스 + XML 코드 + 콘솔]
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { Page } from '../main';
import '../editor.css';
import { h, clear, add, helpBtn, toast, prompt, confirmDlg, checkbox, modal, dragSplit } from '../ui/dom';
import { SimView } from '../ui/simview';
import { CodeEditor, formatXML } from '../ui/codeEditor';
import { workspace } from '../core/workspace';
import { compileXML, modelStats, saveLastXML, Names, GEOM, GEOM_NAMES, MjModel } from '../core/mujoco';
import { pickFiles, formatBytes, download } from '../core/files';
import { go, exportZip } from '../core/actions';
import { findElement, MjcfAttr } from '../data/mjcfRef';
import { highlightXML } from '../ui/markdown';
import { STARTERS, NEW_SCRIPT } from '../data/starters';
import { checkSyntax } from '../core/scriptRuntime';
import { aiChat } from '../ui/aiChat';
import { extractAiBlock, applyAiBlock, lineDiff, diffHunks, diffStat } from '../core/mjcfEdit';
import {
  XDoc, XNode, parseXML, attr, nums, nodeAt, ancestors, inside, setAttrs, insertChild, insertAfter, removeNode, moveNode,
  nodeSource, uniqueName, tagForMapping, nodeForName, compilerOf, readOrient, orientAttrs, fmtN, fmtV, lineOf, TAG_PREFIX,
} from '../core/xmlsrc';

const SNIPPETS: { group: string; label: string; code: string }[] = [
  { group: '바디/관절', label: '바디 + hinge 관절', code: `<body name="link" pos="0 0 0.5">\n  <joint name="hinge" type="hinge" axis="0 1 0" range="-90 90" damping="0.1"/>\n  <geom type="capsule" fromto="0 0 0 0 0 -0.3" size="0.03" rgba=".8 .3 .3 1"/>\n</body>` },
  { group: '바디/관절', label: '바디 + slide 관절', code: `<body name="slider" pos="0 0 0.2">\n  <joint name="slide" type="slide" axis="1 0 0" range="-0.5 0.5"/>\n  <geom type="box" size="0.1 0.05 0.05" rgba=".3 .6 .9 1"/>\n</body>` },
  { group: '바디/관절', label: '자유 낙하 물체 (freejoint)', code: `<body name="ball" pos="0 0 1">\n  <freejoint/>\n  <geom type="sphere" size="0.05" rgba=".9 .7 .1 1" mass="0.2"/>\n</body>` },
  { group: '바디/관절', label: 'ball 관절', code: `<joint name="ball" type="ball" damping="0.05"/>` },
  { group: 'geom', label: '구 (sphere)', code: `<geom type="sphere" size="0.05" rgba=".8 .2 .2 1"/>` },
  { group: 'geom', label: '박스 (box)', code: `<geom type="box" size="0.1 0.1 0.1" rgba=".2 .6 .8 1"/>` },
  { group: 'geom', label: '캡슐 (fromto)', code: `<geom type="capsule" fromto="0 0 0 0.3 0 0" size="0.02"/>` },
  { group: 'geom', label: '원기둥', code: `<geom type="cylinder" size="0.05 0.1" rgba=".5 .5 .5 1"/>` },
  { group: 'geom', label: '메시 geom', code: `<geom type="mesh" mesh="part" rgba=".7 .7 .7 1"/>` },
  { group: '환경', label: '바닥 + 체커 재질 (asset 포함)', code: `<asset>\n  <texture name="grid" type="2d" builtin="checker" rgb1=".2 .3 .4" rgb2=".1 .15 .2" width="512" height="512" mark="edge" markrgb=".8 .8 .8"/>\n  <material name="grid" texture="grid" texrepeat="4 4" texuniform="true" reflectance=".2"/>\n</asset>\n<worldbody>\n  <geom name="floor" type="plane" size="0 0 0.05" material="grid"/>\n</worldbody>` },
  { group: '환경', label: '조명', code: `<light name="top" pos="0 0 3" dir="0 0 -1" diffuse=".8 .8 .8"/>` },
  { group: '환경', label: '카메라', code: `<camera name="front" pos="0 -2 1" xyaxes="1 0 0 0 0.5 1"/>` },
  { group: '에셋', label: '메시 파일', code: `<mesh name="part" file="part.stl" scale="0.001 0.001 0.001"/>` },
  { group: '에셋', label: '재질', code: `<material name="metal" rgba=".7 .7 .75 1" specular=".8" shininess=".6" reflectance=".2"/>` },
  { group: '액추에이터', label: 'motor (토크)', code: `<actuator>\n  <motor name="m1" joint="hinge" gear="1" ctrlrange="-1 1"/>\n</actuator>` },
  { group: '액추에이터', label: 'position (서보)', code: `<actuator>\n  <position name="p1" joint="hinge" kp="50" ctrlrange="-1.57 1.57"/>\n</actuator>` },
  { group: '액추에이터', label: 'velocity', code: `<actuator>\n  <velocity name="v1" joint="hinge" kv="5" ctrlrange="-10 10"/>\n</actuator>` },
  { group: '센서', label: '관절 위치/속도 센서', code: `<sensor>\n  <jointpos name="q" joint="hinge"/>\n  <jointvel name="qd" joint="hinge"/>\n</sensor>` },
  { group: '센서', label: 'IMU (가속도+자이로)', code: `<sensor>\n  <accelerometer name="acc" site="imu"/>\n  <gyro name="gyro" site="imu"/>\n</sensor>` },
  { group: '센서', label: '접촉 센서 (touch)', code: `<sensor>\n  <touch name="foot_touch" site="foot"/>\n</sensor>` },
  { group: '제약/텐던', label: 'equality connect (폐루프)', code: `<equality>\n  <connect body1="link_a" body2="link_b" anchor="0 0 0"/>\n</equality>` },
  { group: '제약/텐던', label: 'fixed 텐던 (관절 커플링)', code: `<tendon>\n  <fixed name="couple">\n    <joint joint="j1" coef="1"/>\n    <joint joint="j2" coef="-1"/>\n  </fixed>\n</tendon>` },
  { group: '제약/텐던', label: 'spatial 텐던', code: `<tendon>\n  <spatial name="rope" width="0.005">\n    <site site="s1"/>\n    <site site="s2"/>\n  </spatial>\n</tendon>` },
  { group: '설정', label: 'option (timestep/적분기)', code: `<option timestep="0.002" integrator="implicitfast" gravity="0 0 -9.81"/>` },
  { group: '설정', label: 'compiler (각도/메시 폴더)', code: `<compiler angle="radian" meshdir="meshes" autolimits="true"/>` },
  { group: '설정', label: 'default 클래스', code: `<default>\n  <joint damping="0.1" armature="0.01"/>\n  <geom friction="1 0.005 0.0001" rgba=".7 .7 .7 1"/>\n  <default class="visual">\n    <geom contype="0" conaffinity="0" group="2"/>\n  </default>\n</default>` },
  { group: '설정', label: '키프레임', code: `<keyframe>\n  <key name="home" qpos="0 0"/>\n</keyframe>` },
  { group: '템플릿', label: '빈 장면 (전체)', code: `<mujoco model="new_model">\n  <option timestep="0.002"/>\n  <asset>\n    <texture name="grid" type="2d" builtin="checker" rgb1=".2 .3 .4" rgb2=".1 .15 .2" width="512" height="512"/>\n    <material name="grid" texture="grid" texrepeat="4 4" texuniform="true"/>\n  </asset>\n  <worldbody>\n    <light pos="0 0 3"/>\n    <geom name="floor" type="plane" size="0 0 0.05" material="grid"/>\n    <body name="box" pos="0 0 0.5">\n      <freejoint/>\n      <geom type="box" size="0.1 0.1 0.1" rgba=".9 .4 .2 1"/>\n    </body>\n  </worldbody>\n</mujoco>` },
];

const ICON: Record<string, string> = {
  mujoco: '🗂', worldbody: '🌐', body: '🧱', geom: '⬛', joint: '🔗', freejoint: '🔓', site: '📍', camera: '🎥', light: '💡',
  frame: '⌗', inertial: '⚖', asset: '📦', mesh: '🧊', material: '🎨', texture: '🖼', default: '⚙', actuator: '⚡', sensor: '📡',
  tendon: '🪢', equality: '🔒', contact: '✳', keyframe: '🔑', option: '⏱', compiler: '🛠', visual: '👁', include: '📎', replicate: '⧉',
};
const GEOM_ICON: Record<string, string> = { box: '⬛', sphere: '⚪', capsule: '💊', cylinder: '🛢', ellipsoid: '🥚', plane: '▭', mesh: '🧊', hfield: '⛰' };
const SPATIAL = new Set(['body', 'geom', 'site', 'camera', 'light', 'frame']);
const MOVABLE = new Set(['body', 'geom', 'site', 'joint', 'freejoint', 'camera', 'light', 'frame', 'inertial', 'replicate']);
const CONTAINERS = new Set(['worldbody', 'body', 'frame']);
const PALETTE = ['.9 .45 .2 1', '.25 .6 .9 1', '.35 .8 .45 1', '.9 .75 .2 1', '.7 .4 .85 1', '.9 .3 .35 1', '.3 .8 .8 1'];
const SIZE_LABELS: Record<string, string[]> = {
  sphere: ['반지름'], capsule: ['반지름', '반길이'], cylinder: ['반지름', '반길이'], box: ['반폭 X', '반폭 Y', '반폭 Z'],
  ellipsoid: ['반경 X', '반경 Y', '반경 Z'], plane: ['반폭 X', '반폭 Y', '격자 간격'],
};

type Tool = 'select' | 'translate' | 'rotate' | 'scale';

export const editorPage: Page = {
  id: 'editor', title: 'MJCF 에디터', icon: '📝', help: 'editor', desc: '3D 그래픽 편집 + XML 동기 하이라이트',
  mount(el) {
    // ------------------------------------------------------------ state
    let current = workspace.main;
    let autoApply = localStorage.getItem('edAuto') !== '0';
    let dirty = false;
    let doc: XDoc = parseXML('');
    let sel: XNode | null = null;
    let tool: Tool = (localStorage.getItem('vedTool') as Tool) || 'translate';
    let space: 'world' | 'local' = (localStorage.getItem('vedSpace') as any) || 'world';
    let snap = localStorage.getItem('vedSnap') === '1';
    let pickUnit: 'geom' | 'body' = (localStorage.getItem('vedPick') as any) || 'geom';
    let geomNode: (XNode | null)[] = [];
    let bodyNode: (XNode | null)[] = [];
    let siteNode: (XNode | null)[] = [];
    let mapped = false;
    const collapsed = new Set<string>(JSON.parse(localStorage.getItem('vedCollapsed') || '["asset","default","actuator","sensor","tendon","equality","contact","keyframe","visual","extension","custom","deformable"]'));
    const undoStack: string[] = [];
    const redoStack: string[] = [];
    let rightW = +(localStorage.getItem('vedRightW') || 470);
    let codeH = +(localStorage.getItem('vedCodeH') || 0);

    // ------------------------------------------------------------ DOM
    const outlineEl = h('div', { class: 'ved-tree' });
    const filesEl = h('div', { class: 'file-list' });
    const outlineWrap = h('div', { class: 'ved-pane' }, outlineEl);
    const filesWrap = h('div', { class: 'ved-pane', style: 'display:none' }, filesEl,
      h('div', { class: 'row gap wrap pad' },
        h('button', { class: 'btn small', tip: '메시/텍스처/XML 파일 추가', onclick: addFiles }, '+ 추가'),
        h('button', { class: 'btn small', tip: '새 XML 파일 (include 용)', onclick: newFile }, '+ 새 XML'),
        h('button', { class: 'btn small', tip: '새 컨트롤러 스크립트 (scripts/*.js) — 플레이그라운드 제어 탭의 "내 스크립트" 버튼으로 실행됩니다', onclick: newScript }, '+ 새 스크립트')));
    const leftTabs = tabs(['구조', '파일'], (i) => { outlineWrap.style.display = i === 0 ? '' : 'none'; filesWrap.style.display = i === 1 ? '' : 'none'; });

    const inspEl = h('div', { class: 'ved-insp' });
    const refEl = h('div', { class: 'ref-panel' });
    const aiEl = h('div', { class: 'ved-ai', style: 'display:none' });
    let aiBuilt = false;
    const rightTabs = tabs(['속성', '레퍼런스', '🤖 AI'], (i) => {
      inspEl.style.display = i === 0 ? '' : 'none'; refEl.style.display = i === 1 ? '' : 'none'; aiEl.style.display = i === 2 ? '' : 'none';
      if (i === 2 && !aiBuilt) { aiBuilt = true; buildAi(); }
    });
    refEl.style.display = 'none';
    const edHost = h('div', { class: 'ed-host' });
    const consoleEl = h('div', { class: 'console' });
    const statusEl = h('span', { class: 'muted small' });
    const xmlEls: HTMLElement[] = [], jsEls: HTMLElement[] = [];
    const xmlOnly = (e: HTMLElement) => (xmlEls.push(e), e);
    const jsOnly = (e: HTMLElement) => (jsEls.push(e), e);
    const JS_SNIPPETS: { label: string; code: string }[] = [
      { label: '액추에이터에 쓰기', code: "sim.set('이름', 0.5);" },
      { label: '사인파 입력', code: "sim.set('이름', 0.5 * Math.sin(2 * Math.PI * t / 2));" },
      { label: '관절 PD 제어', code: "sim.set('모터', 20 * (목표 - sim.qpos('관절')) - 2 * sim.qvel('관절'));" },
      { label: '센서 읽기', code: "const v = sim.sensor('센서');" },
      { label: '바디 위치·방향', code: "const p = sim.pos('바디'), yaw = sim.yaw('바디');" },
      { label: '키보드 (W/S)', code: "const go = (sim.key('w') ? 1 : 0) - (sim.key('s') ? 1 : 0);" },
      { label: '1초마다 로그', code: "if (Math.floor(t) !== Math.floor(t - sim.dt)) sim.log('t =', t);" },
      { label: '순서표 (plan)', code: "const STEPS = [{ dur: 2, v: 0 }, { dur: 2, v: 1 }];\n// control 안에서:\nconst s = sim.plan(t, STEPS);   // s.v, s.k(0..1), s.index" },
      { label: '부드럽게 따라가기 (1차 필터)', code: "// 바깥에: let y = 0, last = 0;\nconst dt = t - last; last = t;\ny += (목표 - y) * (1 - Math.exp(-dt / 0.3));" },
    ];
    const jsSnippetSel = h('select', { class: 'input small', tip: '커서 위치에 sim 도우미 코드 조각을 삽입합니다' }, h('option', { value: '' }, '➕ 코드 조각…'),
      ...JS_SNIPPETS.map((s, i) => h('option', { value: String(i) }, s.label))) as HTMLSelectElement;
    jsSnippetSel.onchange = () => { const i = parseInt(jsSnippetSel.value); if (!isNaN(i)) ed.insert(JS_SNIPPETS[i].code); jsSnippetSel.value = ''; };
    const snippetSel = h('select', { class: 'input small', tip: '커서 위치에 MJCF 코드 조각을 삽입합니다' }, h('option', { value: '' }, '➕ 스니펫…'),
      ...[...new Set(SNIPPETS.map((s) => s.group))].map((g) => h('optgroup', { label: g }, ...SNIPPETS.map((s, i) => (s.group === g ? h('option', { value: String(i) }, s.label) : null))))) as HTMLSelectElement;
    const codeBar = h('div', { class: 'ed-toolbar' },
      helpBtn('editor'),
      h('button', { class: 'btn primary small', tip: '컴파일해서 3D에 반영 (Ctrl+S)', onclick: () => apply(true) }, '✔ 적용'),
      checkbox('자동', autoApply, (v) => { autoApply = v; localStorage.setItem('edAuto', v ? '1' : '0'); }, '입력을 멈추면 자동으로 컴파일합니다'),
      xmlOnly(h('button', { class: 'btn small', tip: 'XML 들여쓰기 정리', onclick: () => { try { commit(formatXML(ed.value)); } catch (e: any) { toast(e.message, 'error'); } } }, '⇥ 포맷')),
      xmlOnly(snippetSel),
      xmlOnly(h('button', { class: 'btn small', tip: 'MuJoCo가 해석한 결과를 표준 MJCF로 다시 저장 (include 병합, 기본값 정리 — mj_saveLastXML)', onclick: canonical }, '♻')),
      jsOnly(jsSnippetSel),
      jsOnly(h('button', { class: 'btn small primary', tip: '저장하고 플레이그라운드에서 이 스크립트를 바로 실행합니다 (리셋 후 시작)', onclick: runScriptInPlayground }, '▶ 플레이그라운드에서 실행')),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn small', tip: '현재 파일만 다운로드', onclick: () => download(current.split('/').pop()!, ed.value, isScript() ? 'text/javascript' : 'application/xml') }, '⬇'),
      h('button', { class: 'btn small', tip: '프로젝트 전체를 zip으로', onclick: () => { apply(false); exportZip(); } }, 'zip'));
    snippetSel.onchange = () => { const i = parseInt(snippetSel.value); if (!isNaN(i)) ed.insertSnippet(SNIPPETS[i].code); snippetSel.value = ''; };

    // edit toolbar over the 3D view
    const toolBtns = new Map<Tool, HTMLElement>();
    const toolBtn = (t: Tool, icon: string, label: string, key: string) => {
      const b = h('button', { class: 'vt-btn', tip: `${label} (${key})`, onclick: () => setTool(t) }, h('span', null, icon), h('small', null, label));
      toolBtns.set(t, b);
      return b;
    };
    const spaceBtn = h('button', { class: 'vt-btn', tip: '기즈모 좌표계: 월드 축 / 요소의 로컬 축 (X)', onclick: () => { space = space === 'world' ? 'local' : 'world'; localStorage.setItem('vedSpace', space); refreshToolbar(); updateGizmo(); } });
    const snapBtn = h('button', { class: 'vt-btn', tip: '스냅: 이동 1 cm · 회전 15° · 크기 10% 단위', onclick: () => { snap = !snap; localStorage.setItem('vedSnap', snap ? '1' : '0'); refreshToolbar(); applySnap(); } });
    const pickBtn = h('button', { class: 'vt-btn', tip: '클릭 선택 단위: 지오메트리(geom) / 바디 전체. Alt+클릭은 반대 단위로 선택 (B)', onclick: () => { pickUnit = pickUnit === 'geom' ? 'body' : 'geom'; localStorage.setItem('vedPick', pickUnit); refreshToolbar(); } });
    const addMenu = h('div', { class: 'ved-menu', style: 'display:none' });
    const addBtn = h('button', { class: 'vt-btn accent', tip: '도형·바디·관절·카메라·조명 추가 (선택한 바디 안에 추가)', onclick: (e: MouseEvent) => { e.stopPropagation(); toggleAddMenu(); } }, h('span', null, '＋'), h('small', null, '추가'));
    const undoBtn = h('button', { class: 'vt-btn', tip: '실행 취소 (Ctrl+Z)', onclick: () => undo() }, h('span', null, '↶'), h('small', null, '취소'));
    const redoBtn = h('button', { class: 'vt-btn', tip: '다시 실행 (Ctrl+Y)', onclick: () => redo() }, h('span', null, '↷'), h('small', null, '재실행'));
    const viewBar = h('div', { class: 'ved-toolbar' },
      toolBtn('select', '↖', '선택', 'Q'), toolBtn('translate', '✥', '이동', 'W'), toolBtn('rotate', '⟳', '회전', 'E'), toolBtn('scale', '⤡', '크기', 'R'),
      h('span', { class: 'vt-sep' }), spaceBtn, snapBtn, pickBtn,
      h('span', { class: 'vt-sep' }),
      h('div', { class: 'ved-menu-wrap' }, addBtn, addMenu),
      h('button', { class: 'vt-btn', tip: '선택 요소 복제 (Ctrl+D)', onclick: () => duplicateSel() }, h('span', null, '⧉'), h('small', null, '복제')),
      h('button', { class: 'vt-btn', tip: '선택 요소 삭제 (Delete)', onclick: () => deleteSel() }, h('span', null, '🗑'), h('small', null, '삭제')),
      h('button', { class: 'vt-btn', tip: '선택 요소로 카메라 이동 (F)', onclick: () => focusSel() }, h('span', null, '⌖'), h('small', null, '초점')),
      h('span', { class: 'vt-sep' }), undoBtn, redoBtn,
      h('div', { class: 'grow' }),
      h('button', { class: 'vt-btn', tip: '새 프로젝트를 템플릿에서 시작합니다 (현재 프로젝트를 닫음)', onclick: () => newProject() }, h('span', null, '📄'), h('small', null, '새로 만들기')),
      h('button', { class: 'vt-btn', tip: '현재 모델로 물리 시뮬레이션 (플레이그라운드)', onclick: () => { apply(true); go('playground'); } }, h('span', null, '▶'), h('small', null, '시뮬레이션')));
    const viewHost = h('div', { class: 'ved-view' });
    const hintEl = h('div', { class: 'ved-hint' });

    const splitV = h('div', { class: 'ved-split-v', tip: '드래그해서 오른쪽 패널 너비 조절' });
    const splitH = h('div', { class: 'ved-split-h', tip: '드래그해서 속성/코드 높이 조절' });
    const codeWrap = h('div', { class: 'ved-code' }, codeBar, edHost,
      h('div', { class: 'console-wrap' }, h('div', { class: 'console-head' }, h('b', null, '콘솔'), statusEl), consoleEl));
    const topWrap = h('div', { class: 'ved-top' }, rightTabs, h('div', { class: 'ved-top-body' }, inspEl, refEl, aiEl));
    const rightEl = h('div', { class: 'ved-right' }, topWrap, splitH, codeWrap);
    const layout = h('div', { class: 'ved-layout' },
      h('div', { class: 'ved-left' }, leftTabs, outlineWrap, filesWrap),
      h('div', { class: 'ved-center' }, viewBar, h('div', { class: 'ved-view-wrap' }, viewHost, hintEl)),
      splitV, rightEl);
    el.append(layout);
    rightEl.style.width = `${rightW}px`;
    if (codeH) codeWrap.style.flex = `0 0 ${codeH}px`;
    dragSplit(splitV, (dx) => { rightW = Math.max(340, Math.min(window.innerWidth * 0.6, rightW - dx)); rightEl.style.width = `${rightW}px`; }, () => localStorage.setItem('vedRightW', String(rightW)));
    dragSplit(splitH, (_dx, dy) => { const hNow = codeWrap.getBoundingClientRect().height - dy; codeH = Math.max(160, Math.min(rightEl.clientHeight - 120, hNow)); codeWrap.style.flex = `0 0 ${codeH}px`; }, () => localStorage.setItem('vedCodeH', String(codeH)));

    const ed = new CodeEditor(edHost, workspace.readText(current));
    const view = new SimView(viewHost, { physics: false, compactToolbar: true, noKeyframe: true });

    // ------------------------------------------------------------ gizmo
    const vp = view.vp;
    const proxy = new THREE.Object3D();
    vp.scene.add(proxy);
    const tc = new TransformControls(vp.camera, vp.renderer.domElement);
    const tcHelper = tc.getHelper();
    vp.scene.add(tcHelper);
    tc.setSize(0.9);
    const selBox = new THREE.Box3Helper(new THREE.Box3(), 0xffb02e);
    (selBox.material as THREE.LineBasicMaterial).depthTest = false;
    selBox.renderOrder = 999;
    selBox.visible = false;
    vp.scene.add(selBox);
    let drag: DragState | null = null;
    tc.addEventListener('dragging-changed', (e: any) => {
      vp.controls.enabled = !e.value;
      if (e.value) beginDrag(); else endDrag();
    });
    tc.addEventListener('objectChange', () => { if (drag) previewDrag(); });

    view.onPick = (hit, ev) => {
      if (tc.dragging || (tc as any).axis) return;
      if (!hit) { select(null, '3d'); return; }
      const wantBody = (pickUnit === 'body') !== ev.altKey;
      let nd: XNode | null = null;
      if (hit.flexId !== undefined) nd = flexNode(hit.flexId);
      if (!nd && wantBody && hit.bodyId > 0) nd = bodyNode[hit.bodyId] ?? null;
      if (!nd) nd = geomNode[hit.geomId] ?? null;
      if (!nd && hit.bodyId > 0) nd = bodyNode[hit.bodyId] ?? null;
      if (!nd) toast(mapped ? '이 요소는 include/replicate 등으로 생성되어 소스 위치를 찾을 수 없습니다' : '메인 XML 파일을 열어야 3D ↔ XML 연결이 동작합니다', 'info', 2200);
      select(nd, '3d');
    };
    vp.frameHooks.add(() => updateSelBox());

    // ------------------------------------------------------------ editing core
    let timer: any;
    const onEdit = () => {
      dirty = true;
      statusEl.textContent = '수정됨';
      clearTimeout(timer);
      if (autoApply) timer = setTimeout(() => apply(false), 700);
    };
    ed.onChange = onEdit;
    ed.onSave = () => apply(true);
    ed.onCursor = () => {
      if (dirty || !isMain() || doc.error) { showRef(); return; }
      const nd = nodeAt(doc, ed.cursor);
      if (nd !== sel) select(nd, 'code'); else showRef();
    };

    function isMain() { return current === workspace.main && /\.(xml|mjcf)$/i.test(current); }
    function isScript() { return /\.js$/i.test(current); }
    function syncFileMode() {
      const js = isScript();
      ed.setLang(js ? 'js' : 'xml');
      for (const e of xmlEls) e.style.display = js ? 'none' : '';
      for (const e of jsEls) e.style.display = js ? '' : 'none';
    }

    /** Replace the main XML with an edited version (one undo step) and recompile. Selects the element starting at `selectAt` if given. */
    function commit(text: string, selectAt?: number | null, pushUndo = true) {
      if (text === ed.value) return;
      if (pushUndo) { undoStack.push(ed.value); if (undoStack.length > 200) undoStack.shift(); redoStack.length = 0; }
      ed.replaceKeep(text);
      dirty = true;
      apply(false, selectAt);
      refreshToolbar();
    }
    function undo() { if (!undoStack.length) return; redoStack.push(ed.value); ed.replaceKeep(undoStack.pop()!); dirty = true; apply(false); refreshToolbar(); }
    function redo() { if (!redoStack.length) return; undoStack.push(ed.value); ed.replaceKeep(redoStack.pop()!); dirty = true; apply(false); refreshToolbar(); }

    function log(kind: 'ok' | 'err' | 'info', text: string, line?: number) {
      clear(consoleEl);
      const row = h('div', { class: `log ${kind}` }, h('pre', null, text));
      if (line) { row.classList.add('click'); row.title = `${line}번째 줄로 이동`; row.onclick = () => ed.gotoLine(line); }
      consoleEl.appendChild(row);
    }

    let selfEmit = false;
    function apply(explicit: boolean, selectAt?: number | null) {
      clearTimeout(timer);
      if (isScript()) {                                   // 스크립트: 저장 + 문법 검사만 (모델은 그대로)
        if (workspace.readText(current) !== ed.value) { selfEmit = true; workspace.writeFile(current, ed.value, true); workspace.emit('script'); selfEmit = false; }
        dirty = false;
        const err = checkSyntax(ed.value);
        ed.setError(err?.line ?? -1);
        if (err) { log('err', '스크립트 오류: ' + err.msg, err.line); statusEl.textContent = '스크립트 오류'; if (explicit) toast('스크립트 오류 — 콘솔을 확인하세요', 'error', 2000); }
        else { log('ok', `✔ 문법 확인 완료 — 저장됨 (${current}). 플레이그라운드 제어 탭의 "내 스크립트"에서 실행하거나 ▶ 플레이그라운드에서 실행을 누르세요.`); statusEl.textContent = '저장됨'; if (explicit) toast('저장했습니다', 'ok', 1000); }
        return;
      }
      const prevSel = sel ? { start: sel.start, tag: sel.tag, path: pathOf(sel) } : null;
      if (/\.(xml|mjcf|urdf)$/i.test(current)) {
        selfEmit = true;
        workspace.writeFile(current, ed.value, true);
        workspace.emit('edit');
        selfEmit = false;
      }
      dirty = false;
      doc = isMain() ? parseXML(ed.value) : parseXML('');
      // quick XML syntax check for nicer messages
      const dp = new DOMParser().parseFromString(ed.value, 'application/xml');
      const pe = dp.querySelector('parsererror');
      if (pe && current === workspace.main) {
        const txt = pe.textContent || 'XML 구문 오류';
        const line = /line[^\d]*(\d+)/i.exec(txt)?.[1];
        ed.setError(line ? +line : -1);
        log('err', 'XML 구문 오류: ' + txt.replace(/\s+/g, ' ').slice(0, 400), line ? +line : undefined);
        statusEl.textContent = '구문 오류';
        renderOutline();
        return;
      }
      const canTag = isMain() && !doc.error;
      let r = compileXML(canTag ? tagForMapping(doc) : workspace.xml, workspace.files, workspace.main);
      mapped = canTag && !r.error;
      if (r.error && canTag) { const r2 = compileXML(workspace.xml, workspace.files, workspace.main); if (!r2.error) r = r2; }
      if (r.error) {
        const msg = r.error.replace(new RegExp(`${TAG_PREFIX}(\\d+)`, 'g'), (_m, id) => { const nd = doc.nodes[+id]; return nd ? `<${nd.tag}> (${lineOf(doc.text, nd.start)}번째 줄)` : '이름 없음'; });
        const line = /line (\d+)/i.exec(msg)?.[1];
        ed.setError(line && current === workspace.main ? +line : -1);
        log('err', msg, line && current === workspace.main ? +line : undefined);
        statusEl.textContent = '컴파일 오류';
        if (explicit) toast('컴파일 오류 — 콘솔을 확인하세요', 'error', 2000);
        renderOutline();
        return;
      }
      ed.setError(-1);
      view.setModel(r.model, true);
      buildMapping(view.model);
      const st = modelStats(view.model);
      log('ok', `✔ 컴파일 성공 (${r.ms.toFixed(0)} ms) — 바디 ${st.nbody}, 관절 ${st.njnt}, geom ${st.ngeom}, 액추에이터 ${st.nu}, 센서 ${st.nsensor}, 자유도 ${st.nv}, 총 질량 ${st.totalMass.toFixed(3)} kg`);
      statusEl.textContent = '적용됨';
      if (explicit) toast('적용했습니다', 'ok', 1000);
      // restore selection
      let ns: XNode | null = null;
      if (selectAt != null) ns = doc.nodes.find((n) => n.start === selectAt) ?? nodeAt(doc, selectAt);
      else if (prevSel) ns = doc.nodes.find((n) => n.start === prevSel.start && n.tag === prevSel.tag) ?? byPath(prevSel.path, prevSel.tag);
      renderOutline();
      select(ns, selectAt != null ? 'edit' : 'refresh');
    }

    function buildMapping(m: MjModel | null) {
      geomNode = []; bodyNode = []; siteNode = [];
      if (!m || !mapped) return;
      const nm = new Names(m);
      for (let g = 0; g < m.ngeom; g++) geomNode.push(nodeForName(doc, 'geom', nm.get('geom', g)));
      for (let b = 0; b < m.nbody; b++) bodyNode.push(b === 0 ? doc.nodes.find((n) => n.tag === 'worldbody') ?? null : nodeForName(doc, 'body', nm.get('body', b)));
      for (let s = 0; s < m.nsite; s++) siteNode.push(nodeForName(doc, 'site', nm.get('site', s)));
    }

    const pathOf = (nd: XNode) => { const p: number[] = []; for (let c: XNode = nd; c.parent; c = c.parent) p.unshift(c.parent.children.indexOf(c)); return p; };
    const byPath = (p: number[], tag: string) => { let c = doc.root; for (const i of p) { c = c?.children[i] ?? null; if (!c) return null; } return c && c.tag === tag ? c : null; };

    // ------------------------------------------------------------ selection
    /** <flex>/<flexcomp> 요소 ↔ 컴파일된 flex id (이름으로 연결) */
    function flexNames(): string[] {
      const m = view.model;
      if (!m || !(m.nflex > 0)) return [];
      const nm = new Names(m);
      return Array.from({ length: m.nflex }, (_, f) => nm.at(m.name_flexadr[f]));
    }
    function flexesFor(nd: XNode): number[] {
      if (nd.tag !== 'flexcomp' && nd.tag !== 'flex') return [];
      const n = attr(nd, 'name');
      return n ? flexNames().flatMap((fn, f) => (fn === n ? [f] : [])) : [];
    }
    function flexNode(f: number): XNode | null {
      const n = flexNames()[f];
      if (!n || !doc.root) return null;
      let found: XNode | null = null;
      const walk = (x: XNode) => { if (found) return; if ((x.tag === 'flexcomp' || x.tag === 'flex') && attr(x, 'name') === n) { found = x; return; } x.children.forEach(walk); };
      walk(doc.root);
      return found;
    }
    function select(nd: XNode | null, source: '3d' | 'tree' | 'code' | 'edit' | 'refresh') {
      sel = nd;
      ed.highlight(nd ? { start: nd.start, end: nd.end, tagEnd: nd.tagEnd } : null, source !== 'code' && source !== 'refresh');
      const geoms = nd ? geomsFor(nd) : [];
      view.scene?.setHighlight(geoms, nd ? bodiesFor(nd) : [], nd ? flexesFor(nd) : []);
      selVer++;
      view.scene?.select(-1);
      markOutline(source !== 'tree');
      renderInspector();
      showRef();
      updateGizmo();
      hintEl.textContent = nd ? hintFor(nd, geoms.length) : '클릭: 요소 선택 · Alt+클릭: 바디/geom 전환 · W/E/R: 이동/회전/크기 · 드래그: 시점 회전';
    }

    function hintFor(nd: XNode, ng: number) {
      const line = lineOf(doc.text, nd.start);
      const nm = attr(nd, 'name');
      return `<${nd.tag}${nm ? ` name="${nm}"` : ''}> · ${line}번째 줄${ng ? ` · geom ${ng}개 하이라이트` : ''}${gizmoTarget(nd) || tool === 'select' ? '' : ' · 이 요소는 속성 패널에서 편집'}`;
    }

    /** Geoms (compiled ids) that visually belong to a source node. */
    function geomsFor(nd: XNode): number[] {
      if (!mapped || !view.model) return [];
      let target: XNode | null = nd;
      if (!inside(nd, 'worldbody') && nd.tag !== 'worldbody') {
        // actuator/sensor/equality … → the element they reference
        const refs = ['joint', 'site', 'body', 'body1', 'geom', 'geom1', 'objname', 'jointinparent'];
        target = null;
        for (const k of refs) {
          const v = attr(nd, k);
          if (!v) continue;
          target = doc.nodes.find((n) => inside(n, 'worldbody') && attr(n, 'name') === v) ?? null;
          if (target) break;
        }
        if (!target) return [];
      }
      if (target.tag === 'worldbody') return [];
      const tgt = target;
      const under = (gn: XNode | null, a: XNode) => !!gn && (gn === a || ancestors(gn).includes(a));
      const out: number[] = [];
      for (let g = 0; g < geomNode.length; g++) if (under(geomNode[g], tgt)) out.push(g);
      if (out.length) return out;
      // joints, sites, inertial … → the body they belong to
      const body = [tgt, ...ancestors(tgt)].find((a) => a.tag === 'body');
      if (!body) return [];
      for (let g = 0; g < geomNode.length; g++) if (under(geomNode[g], body)) out.push(g);
      return out;
    }

    /** Compiled body ids belonging to a source node (the body itself and all nested bodies, or a joint/site's own body). */
    function bodiesFor(nd: XNode): number[] {
      if (!mapped) return [];
      let target: XNode | null = nd;
      if (!inside(nd, 'worldbody')) return [];
      if (!['body', 'frame', 'replicate'].includes(nd.tag)) target = nd.tag === 'geom' ? null : ancestors(nd).find((a) => a.tag === 'body') ?? null;
      if (!target) return [];
      const out: number[] = [];
      bodyNode.forEach((bn, b) => { if (b > 0 && bn && (bn === target || ancestors(bn).includes(target!))) out.push(b); });
      return out;
    }

    const extraBox = new THREE.Box3();
    let selVer = 0, extraVer = -1;
    function updateSelBox() {
      const sc = view.scene;
      if (!sel || !sc) { selBox.visible = false; return; }
      const ids = geomsFor(sel);
      const box = selBox.box.makeEmpty();
      for (const g of ids) {
        const o = sc.geoms[g];
        if (!o || o.userData.isPlane || !o.visible) continue;
        o.updateMatrixWorld(true);
        box.expandByObject(o);
      }
      if (extraVer !== selVer) { extraBox.makeEmpty(); sc.expandByHighlightedExtras(extraBox); extraVer = selVer; }
      box.union(extraBox);
      selBox.visible = !box.isEmpty();
    }

    function focusSel() {
      if (!sel) { view.fit(); return; }
      updateSelBox();
      if (selBox.visible) vp.fit(selBox.box.clone().expandByScalar(0.05));
    }

    // ------------------------------------------------------------ gizmo logic
    interface GTarget { kind: 'body' | 'geom' | 'site'; id: number }
    interface DragState {
      t: GTarget; nd: XNode; p0: THREE.Vector3; q0: THREE.Quaternion; P0inv: THREE.Matrix4;
      Fp: THREE.Vector3; FR: THREE.Quaternion; geoms: number[];
    }
    function gizmoTarget(nd: XNode): GTarget | null {
      if (!mapped || !view.model || inside(nd, 'replicate')) return null;
      if (nd.tag === 'body') { const id = bodyNode.indexOf(nd); return id > 0 ? { kind: 'body', id } : null; }
      if (nd.tag === 'geom') { const id = geomNode.indexOf(nd); if (id < 0) return null; const ty = view.model.geom_type[id]; return ty === GEOM.PLANE || ty === GEOM.HFIELD ? null : { kind: 'geom', id }; }
      if (nd.tag === 'site') { const id = siteNode.indexOf(nd); return id >= 0 ? { kind: 'site', id } : null; }
      return null;
    }
    function worldPose(t: GTarget): { p: THREE.Vector3; q: THREE.Quaternion } {
      const d = view.data!;
      const [P, X] = t.kind === 'body' ? [d.xpos, d.xmat] : t.kind === 'geom' ? [d.geom_xpos, d.geom_xmat] : [d.site_xpos, d.site_xmat];
      return { p: new THREE.Vector3(P[t.id * 3], P[t.id * 3 + 1], P[t.id * 3 + 2]), q: quatFromMat(X, t.id * 9) };
    }
    /** World pose of the frame the element's pos/quat are written in (parent body ∘ enclosing <frame>s). */
    function parentFrame(t: GTarget, nd: XNode): { p: THREE.Vector3; q: THREE.Quaternion } {
      const m = view.model!, d = view.data!;
      const b = t.kind === 'body' ? m.body_parentid[t.id] : t.kind === 'geom' ? m.geom_bodyid[t.id] : m.site_bodyid[t.id];
      const p = new THREE.Vector3(d.xpos[b * 3], d.xpos[b * 3 + 1], d.xpos[b * 3 + 2]);
      const q = quatFromMat(d.xmat, b * 9);
      const frames: XNode[] = [];
      for (const a of ancestors(nd)) { if (a.tag === 'body' || a.tag === 'worldbody') break; if (a.tag === 'frame') frames.unshift(a); }
      const c = compilerOf(doc);
      for (const f of frames) {
        const fp = new THREE.Vector3(...(nums(attr(f, 'pos'), [0, 0, 0]) as [number, number, number]));
        p.add(fp.applyQuaternion(q));
        q.multiply(readOrient(f, c));
      }
      return { p, q };
    }

    function updateGizmo() {
      const t = sel ? gizmoTarget(sel) : null;
      if (!t || tool === 'select' || !view.data || (tool === 'scale' && !canScale(t))) { tc.detach(); tcHelper.visible = false; return; }
      const { p, q } = worldPose(t);
      proxy.position.copy(p); proxy.quaternion.copy(q); proxy.scale.set(1, 1, 1);
      proxy.updateMatrixWorld(true);
      tc.attach(proxy);
      tcHelper.visible = true;
      tc.setMode(tool);
      tc.setSpace(tool === 'scale' ? 'local' : space);
      applySnap();
    }
    function canScale(t: GTarget) {
      if (t.kind !== 'geom') return false;
      const ty = view.model!.geom_type[t.id];
      return ty !== GEOM.MESH && ty !== GEOM.HFIELD && ty !== GEOM.SDF;
    }
    function applySnap() {
      tc.setTranslationSnap(snap ? 0.01 : null);
      tc.setRotationSnap(snap ? THREE.MathUtils.degToRad(15) : null);
      tc.setScaleSnap(snap ? 0.1 : null);
    }

    function beginDrag() {
      const t = sel ? gizmoTarget(sel) : null;
      if (!t || !sel) { drag = null; return; }
      const { p, q } = worldPose(t);
      const F = parentFrame(t, sel);
      proxy.updateMatrixWorld(true);
      drag = { t, nd: sel, p0: p, q0: q, P0inv: proxy.matrixWorld.clone().invert(), Fp: F.p, FR: F.q, geoms: geomsFor(sel) };
    }
    function previewDrag() {
      if (!drag || !view.scene) return;
      proxy.updateMatrixWorld(true);
      const delta = proxy.matrixWorld.clone().multiply(drag.P0inv);
      const mp = new Map<number, THREE.Matrix4>();
      for (const g of drag.geoms) mp.set(g, delta);
      view.scene.poseOverride = mp;
      view.scene.bodyOverride = drag.t.kind === 'body' ? { bodies: new Set(bodiesFor(drag.nd)), mtx: delta } : null;
      const st = drag;
      const dp = proxy.position.clone().sub(st.p0);
      const ang = THREE.MathUtils.radToDeg(2 * Math.acos(Math.min(1, Math.abs(proxy.quaternion.clone().multiply(st.q0.clone().invert()).w))));
      hintEl.textContent = tool === 'translate' ? `이동 Δ = (${fmtN(dp.x)}, ${fmtN(dp.y)}, ${fmtN(dp.z)}) m` : tool === 'rotate' ? `회전 ${ang.toFixed(1)}°` : `크기 × (${proxy.scale.toArray().map((v) => v.toFixed(2)).join(', ')})`;
    }
    function endDrag() {
      const st = drag;
      drag = null;
      if (view.scene) { view.scene.poseOverride = null; view.scene.bodyOverride = null; }
      if (!st) return;
      const changes = dragChanges(st);
      if (!changes) { updateGizmo(); return; }
      commit(setAttrs(ed.value, doc, st.nd, changes), st.nd.start);
    }

    function dragChanges(st: DragState): Record<string, string | null> | null {
      const nd = st.nd, c = compilerOf(doc);
      const p1 = proxy.position.clone(), q1 = proxy.quaternion.clone(), s = proxy.scale.clone();
      const dq = q1.clone().multiply(st.q0.clone().invert());
      const rotated = Math.abs(Math.abs(dq.w) - 1) > 1e-9;
      const moved = p1.distanceTo(st.p0) > 1e-7 || rotated;
      const scaled = Math.abs(s.x - 1) + Math.abs(s.y - 1) + Math.abs(s.z - 1) > 1e-6;
      if (!moved && !scaled) return null;
      const FRinv = st.FR.clone().invert();
      const toWorld = (v: THREE.Vector3) => v.clone().applyQuaternion(st.FR).add(st.Fp);
      const toLocal = (w: THREE.Vector3) => w.clone().sub(st.Fp).applyQuaternion(FRinv);
      const xform = (w: THREE.Vector3) => w.clone().sub(st.p0).applyQuaternion(dq).add(p1);
      const out: Record<string, string | null> = {};
      const fromto = attr(nd, 'fromto');
      if (fromto && nd.tag === 'geom') {
        const f = nums(fromto);
        let a = toWorld(new THREE.Vector3(f[0], f[1], f[2])), b = toWorld(new THREE.Vector3(f[3], f[4], f[5]));
        if (scaled) {
          const cen = a.clone().add(b).multiplyScalar(0.5);
          a = cen.clone().addScaledVector(a.clone().sub(cen), s.z); b = cen.clone().addScaledVector(b.clone().sub(cen), s.z);
          const m = view.model!, g = st.t.id, sz = Array.from(m.geom_size.slice(g * 3, g * 3 + 3)) as number[];
          const ty = GEOM_NAMES[m.geom_type[g]];
          out.size = ty === 'box' || ty === 'ellipsoid' ? fmtV([sz[0] * s.x, sz[1] * s.y]) : fmtN(sz[0] * (s.x + s.y) / 2);
        }
        a = toLocal(xform(a)); b = toLocal(xform(b));
        out.fromto = fmtV([a.x, a.y, a.z, b.x, b.y, b.z]);
        return out;
      }
      if (scaled) {
        const sz = scaledSize(st.t.id, s);
        if (sz) out.size = sz;
      }
      if (moved) {
        const pos = new THREE.Vector3(...(nums(attr(nd, 'pos'), [0, 0, 0]) as [number, number, number]));
        const o1 = toLocal(xform(toWorld(pos)));
        out.pos = fmtV(o1.toArray());
        if (rotated) {
          const qOld = readOrient(nd, c);
          const qNew = FRinv.clone().multiply(dq).multiply(st.FR).multiply(qOld).normalize();
          Object.assign(out, orientAttrs(nd, qNew, c));
        }
      }
      return out;
    }
    function scaledSize(g: number, s: THREE.Vector3): string | null {
      const m = view.model!;
      const sz = Array.from(m.geom_size.slice(g * 3, g * 3 + 3)) as number[];
      const ty = GEOM_NAMES[m.geom_type[g]];
      const uni = [s.x, s.y, s.z].reduce((a, v) => (Math.abs(v - 1) > Math.abs(a - 1) ? v : a), 1);
      switch (ty) {
        case 'sphere': return fmtN(sz[0] * uni);
        case 'capsule': case 'cylinder': return fmtV([sz[0] * (s.x + s.y) / 2, sz[1] * s.z]);
        case 'box': case 'ellipsoid': return fmtV([sz[0] * s.x, sz[1] * s.y, sz[2] * s.z]);
        default: return null;
      }
    }

    function setTool(t: Tool) { tool = t; localStorage.setItem('vedTool', t); refreshToolbar(); updateGizmo(); }
    function refreshToolbar() {
      for (const [t, b] of toolBtns) b.classList.toggle('on', t === tool);
      clear(spaceBtn); add(spaceBtn, h('span', null, space === 'world' ? '🌐' : '◫'), h('small', null, space === 'world' ? '월드' : '로컬'));
      clear(snapBtn); add(snapBtn, h('span', null, '⌗'), h('small', null, '스냅')); snapBtn.classList.toggle('on', snap);
      clear(pickBtn); add(pickBtn, h('span', null, pickUnit === 'geom' ? '⬛' : '🧱'), h('small', null, pickUnit === 'geom' ? 'geom' : '바디'));
      undoBtn.toggleAttribute('disabled', !undoStack.length);
      redoBtn.toggleAttribute('disabled', !redoStack.length);
    }

    // ------------------------------------------------------------ structure edits
    function targetContainer(): XNode | null {
      if (!doc.root) return null;
      let c: XNode | null = sel;
      while (c && !CONTAINERS.has(c.tag)) c = c.parent;
      if (c && inside(c, 'replicate')) c = null;
      return c ?? doc.nodes.find((n) => n.tag === 'worldbody') ?? null;
    }
    function dropPos(parent: XNode, z: number): string {
      if (parent.tag !== 'worldbody') return '0 0 0';
      const t = vp.controls.target;
      return fmtV([t.x, t.y, z]);
    }
    let colorIdx = 0;
    const nextColor = () => PALETTE[colorIdx++ % PALETTE.length];

    const G1 = '지오메트리 (선택한 바디에 붙음)';
    const ADD_ITEMS: { group: string; label: string; icon: string; make: (p: XNode) => string | null }[] = [
      { group: G1, label: '상자', icon: '⬛', make: (p) => `<geom name="${uniqueName(doc, 'box1')}" type="box" size="0.1 0.1 0.1" pos="${dropPos(p, 0.1)}" rgba="${nextColor()}"/>` },
      { group: G1, label: '구', icon: '⚪', make: (p) => `<geom name="${uniqueName(doc, 'sphere1')}" type="sphere" size="0.08" pos="${dropPos(p, 0.08)}" rgba="${nextColor()}"/>` },
      { group: G1, label: '캡슐', icon: '💊', make: (p) => `<geom name="${uniqueName(doc, 'capsule1')}" type="capsule" size="0.04 0.1" pos="${dropPos(p, 0.14)}" rgba="${nextColor()}"/>` },
      { group: G1, label: '원기둥', icon: '🛢', make: (p) => `<geom name="${uniqueName(doc, 'cyl1')}" type="cylinder" size="0.06 0.08" pos="${dropPos(p, 0.08)}" rgba="${nextColor()}"/>` },
      { group: G1, label: '타원체', icon: '🥚', make: (p) => `<geom name="${uniqueName(doc, 'ellipsoid1')}" type="ellipsoid" size="0.12 0.07 0.05" pos="${dropPos(p, 0.05)}" rgba="${nextColor()}"/>` },
      { group: '바디', label: '자유 물체 (떨어지는 상자)', icon: '📦', make: (p) => `<body name="${uniqueName(doc, 'object1')}" pos="${p.tag === 'worldbody' ? dropPos(p, 0.5) : '0 0 0.3'}">\n  <freejoint/>\n  <geom type="box" size="0.06 0.06 0.06" rgba="${nextColor()}"/>\n</body>` },
      { group: '바디', label: '힌지 링크 (회전 관절)', icon: '🔗', make: (p) => `<body name="${uniqueName(doc, 'link1')}" pos="${p.tag === 'worldbody' ? dropPos(p, 0.6) : '0 0 0.25'}">\n  <joint name="${uniqueName(doc, 'hinge1')}" type="hinge" axis="0 1 0" damping="0.1"/>\n  <geom type="capsule" fromto="0 0 0 0 0 0.25" size="0.03" rgba="${nextColor()}"/>\n</body>` },
      { group: '바디', label: '슬라이드 링크 (직선 관절)', icon: '↔', make: (p) => `<body name="${uniqueName(doc, 'slider1')}" pos="${p.tag === 'worldbody' ? dropPos(p, 0.2) : '0.2 0 0'}">\n  <joint name="${uniqueName(doc, 'slide1')}" type="slide" axis="1 0 0" range="-0.3 0.3"/>\n  <geom type="box" size="0.08 0.05 0.04" rgba="${nextColor()}"/>\n</body>` },
      { group: '바디', label: '빈 바디', icon: '🧱', make: (p) => `<body name="${uniqueName(doc, 'body1')}" pos="${p.tag === 'worldbody' ? dropPos(p, 0.3) : '0 0 0'}">\n</body>` },
      { group: '기타', label: '관절 (hinge)', icon: '🔗', make: (p) => (p.tag === 'body' ? `<joint name="${uniqueName(doc, 'joint1')}" type="hinge" axis="0 0 1"/>` : null) },
      { group: '기타', label: 'site (센서 부착점)', icon: '📍', make: (p) => `<site name="${uniqueName(doc, 'site1')}" pos="${p.tag === 'worldbody' ? dropPos(p, 0.1) : '0 0 0'}" size="0.015" rgba="1 .3 .3 1"/>` },
      { group: '기타', label: '카메라', icon: '🎥', make: () => `<camera name="${uniqueName(doc, 'cam1')}" pos="0 -1.5 1" xyaxes="1 0 0 0 0.6 0.8"/>` },
      { group: '기타', label: '조명', icon: '💡', make: () => `<light name="${uniqueName(doc, 'light1')}" pos="0 0 2.5" dir="0 0 -1" diffuse=".6 .6 .6"/>` },
    ];
    function toggleAddMenu(show = addMenu.style.display === 'none') {
      addMenu.style.display = show ? '' : 'none';
      if (!show) return;
      clear(addMenu);
      const p = targetContainer();
      addMenu.appendChild(h('div', { class: 'ved-menu-head' }, p ? `추가 위치: <${p.tag}${attr(p, 'name') ? ` ${attr(p, 'name')}` : ''}>` : 'worldbody가 없습니다'));
      let g = '';
      for (const it of ADD_ITEMS) {
        if (it.group !== g) { g = it.group; addMenu.appendChild(h('div', { class: 'ved-menu-group' }, g)); }
        addMenu.appendChild(h('button', { class: 'ved-menu-item', onclick: (e: MouseEvent) => { e.stopPropagation(); toggleAddMenu(false); addItem(it.make); } }, h('span', null, it.icon), it.label));
      }
    }
    const closeMenu = () => { if (addMenu.style.display !== 'none') toggleAddMenu(false); };
    document.addEventListener('click', closeMenu);
    function addItem(make: (p: XNode) => string | null) {
      if (!guardMain()) return;
      const p = targetContainer();
      if (!p) { toast('worldbody가 없습니다', 'warn'); return; }
      const code = make(p);
      if (!code) { toast('관절은 바디 안에만 넣을 수 있습니다. 먼저 바디를 선택하세요', 'warn'); return; }
      const e = insertChild(ed.value, p, code);
      commit(e.text, e.at);
      if (tool === 'select') setTool('translate');
    }
    function guardMain() {
      if (!isMain()) { toast('시각 편집은 메인 XML 파일에서 동작합니다', 'warn'); return false; }
      if (dirty) apply(false);
      if (doc.error || !doc.root) { toast('XML 오류를 먼저 고치세요: ' + (doc.error ?? ''), 'warn'); return false; }
      return true;
    }
    function deleteSel() {
      if (!sel || !guardMain()) return;
      if (sel === doc.root || sel.tag === 'worldbody') { toast('이 요소는 삭제할 수 없습니다', 'warn'); return; }
      const target = sel;
      const nm = attr(target, 'name');
      const refs = nm ? doc.nodes.filter((n) => n !== target && n.attrs.some((a) => a.name !== 'name' && a.value === nm)).length : 0;
      const run = () => { const parent = target.parent; commit(removeNode(ed.value, target), parent ? parent.start : null); };
      if (refs) confirmDlg('요소 삭제', `"${nm}" 을(를) 참조하는 요소가 ${refs}개 있습니다. 삭제하면 컴파일 오류가 날 수 있습니다. 계속할까요?`, '삭제', true).then((ok) => { if (ok) run(); });
      else run();
    }
    function duplicateSel() {
      if (!sel || !guardMain()) return;
      if (sel === doc.root || sel.tag === 'worldbody') return;
      let src = nodeSource(ed.value, sel);
      const taken = new Set<string>();
      src = src.replace(/(\sname=")([^"]*)(")/g, (_m, a, n, b) => {
        let u = uniqueName(doc, n);
        for (let k = 2; taken.has(u); k++) u = `${n.replace(/_?\d+$/, '')}_${k}`;
        taken.add(u);
        return a + u + b;
      });
      // nudge the copy so it is visible next to the original
      const sd = parseXML(src);
      const first = sd.root;
      if (first && SPATIAL.has(first.tag)) {
        const ft = attr(first, 'fromto');
        if (ft) { const f = nums(ft); f[0] += 0.15; f[3] += 0.15; src = setAttrs(src, sd, first, { fromto: fmtV(f) }); }
        else { const p = nums(attr(first, 'pos'), [0, 0, 0]); p[0] += 0.15; src = setAttrs(src, sd, first, { pos: fmtV(p) }); }
      }
      const e = insertAfter(ed.value, sel, src);
      commit(e.text, e.at);
    }

    // ------------------------------------------------------------ outline tree
    const rowOf = new Map<XNode, HTMLElement>();
    let dragNode: XNode | null = null;
    function renderOutline() {
      clear(outlineEl);
      rowOf.clear();
      if (!isMain()) { outlineEl.appendChild(h('p', { class: 'muted small pad' }, '구조 트리와 3D 편집은 메인 XML 파일에서 동작합니다. 파일 탭에서 ⭐ 메인 파일을 여세요.')); return; }
      if (doc.error || !doc.root) { outlineEl.appendChild(h('p', { class: 'muted small pad' }, 'XML 구조를 읽을 수 없습니다: ' + (doc.error ?? '빈 문서'))); return; }
      const walk = (nd: XNode, depth: number) => {
        const key = keyOf(nd);
        const kids = nd.children;
        const isCol = collapsed.has(key);
        const caret = h('span', { class: 'tw-caret' }, kids.length ? (isCol ? '▸' : '▾') : '');
        caret.onclick = (e) => { e.stopPropagation(); if (isCol) collapsed.delete(key); else collapsed.add(key); localStorage.setItem('vedCollapsed', JSON.stringify([...collapsed])); renderOutline(); markOutline(false); };
        const ty = nd.tag === 'geom' ? geomType(nd) : '';
        const nm = attr(nd, 'name') || attr(nd, 'class') || attr(nd, 'file') || attr(nd, 'joint') || '';
        const row = h('div', { class: 'tw-row', style: `padding-left:${4 + depth * 13}px`, draggable: MOVABLE.has(nd.tag) && inside(nd, 'worldbody') ? 'true' : null },
          caret, h('span', { class: 'tw-ic' }, nd.tag === 'geom' ? GEOM_ICON[ty] ?? '⬛' : ICON[nd.tag] ?? '•'),
          h('span', { class: 'tw-tag' }, nd.tag), nm ? h('span', { class: 'tw-name' }, nm) : null, ty ? h('span', { class: 'tw-sub' }, ty) : null);
        row.onclick = () => select(nd, 'tree');
        row.ondblclick = () => { select(nd, 'tree'); focusSel(); };
        row.oncontextmenu = (e) => { e.preventDefault(); select(nd, 'tree'); rowMenu(nd); };
        row.ondragstart = (e) => { dragNode = nd; e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/plain', nd.tag); };
        row.ondragover = (e) => { if (dragNode && CONTAINERS.has(nd.tag) && dragNode !== nd && dragNode.parent !== nd && !ancestors(nd).includes(dragNode)) { e.preventDefault(); row.classList.add('drop'); } };
        row.ondragleave = () => row.classList.remove('drop');
        row.ondrop = (e) => {
          e.preventDefault(); row.classList.remove('drop');
          const dn = dragNode; dragNode = null;
          if (!dn || !guardMain()) return;
          const r = moveNode(ed.value, dn, nd);
          if (r) { commit(r.text, r.at); toast(`<${dn.tag}> 을(를) <${nd.tag}${attr(nd, 'name') ? ' ' + attr(nd, 'name') : ''}> 안으로 옮겼습니다 (pos는 새 부모 기준)`, 'ok', 2200); }
        };
        rowOf.set(nd, row);
        outlineEl.appendChild(row);
        if (!isCol) for (const k of kids) walk(k, depth + 1);
      };
      walk(doc.root, 0);
    }
    function keyOf(nd: XNode) { const nm = attr(nd, 'name'); return nd.parent === doc.root || nd === doc.root ? nd.tag : `${nd.tag}:${nm ?? pathOf(nd).join('.')}`; }
    function markOutline(scroll: boolean) {
      for (const r of rowOf.values()) r.classList.remove('sel');
      if (!sel) return;
      let row = rowOf.get(sel);
      if (!row) {
        let changed = false;
        for (const a of ancestors(sel)) if (collapsed.delete(keyOf(a))) changed = true;
        if (changed) { renderOutline(); row = rowOf.get(sel); }
      }
      if (!row) return;
      row.classList.add('sel');
      if (scroll) row.scrollIntoView({ block: 'nearest' });
    }
    function rowMenu(nd: XNode) {
      let m: { close: () => void } = { close: () => {} };
      const b = (label: string, fn: () => void, danger = false) => h('button', { class: 'btn small' + (danger ? ' danger' : ''), onclick: () => { m.close(); fn(); } }, label);
      const body = h('div', { class: 'menu-list' },
        CONTAINERS.has(nd.tag) ? b('＋ 이 안에 추가…', () => setTimeout(() => toggleAddMenu(true), 0)) : null,
        b('⧉ 복제', duplicateSel),
        b('⌖ 3D에서 보기', focusSel),
        b('📄 XML 위치로 이동', () => { ed.gotoLine(lineOf(doc.text, nd.start)); }),
        b('🗑 삭제', deleteSel, true));
      m = modal({ title: `<${nd.tag}${attr(nd, 'name') ? ` ${attr(nd, 'name')}` : ''}>`, body });
    }

    // ------------------------------------------------------------ inspector
    function renderInspector() {
      clear(inspEl);
      if (!sel) {
        add(inspEl, h('div', { class: 'ved-empty' },
          h('div', { class: 'big' }, '🖱'),
          h('p', null, '3D 뷰에서 물체를 클릭하거나, 왼쪽 구조 트리 또는 XML 코드에서 요소를 고르세요.'),
          h('ul', { class: 'small muted' },
            h('li', null, '선택하면 XML의 해당 줄이 노랗게 하이라이트됩니다.'),
            h('li', null, '이동/회전/크기 기즈모로 드래그하면 pos·quat·size가 XML에 바로 쓰입니다.'),
            h('li', null, '＋ 추가 메뉴로 도형·바디·관절을 넣고, 트리에서 끌어다 놓아 부모를 바꿀 수 있습니다.'))));
        return;
      }
      const nd = sel;
      const ref = findElement(nd.tag, nd.parent?.tag);
      const crumbs = [...ancestors(nd)].reverse().filter((a) => a !== doc.root);
      add(inspEl,
        h('div', { class: 'ved-crumbs' }, ...crumbs.map((a) => h('a', { onclick: () => select(a, 'tree') }, attr(a, 'name') || a.tag)), h('b', null, attr(nd, 'name') || nd.tag)),
        h('div', { class: 'ved-head' },
          h('span', { class: 'ved-tag' }, `<${nd.tag}>`),
          h('span', { class: 'muted small' }, `${lineOf(doc.text, nd.start)}번째 줄`),
          h('div', { class: 'grow' }),
          h('button', { class: 'icon-btn', tip: 'XML 위치로 커서 이동', onclick: () => ed.gotoLine(lineOf(doc.text, nd.start)) }, '📄'),
          h('button', { class: 'icon-btn', tip: '복제 (Ctrl+D)', onclick: () => duplicateSel() }, '⧉'),
          h('button', { class: 'icon-btn', tip: '삭제 (Delete)', onclick: () => deleteSel() }, '🗑')),
        ref ? h('p', { class: 'small muted ved-desc' }, ref.desc) : null);

      // transform
      if (SPATIAL.has(nd.tag) && !attr(nd, 'fromto')) {
        const c = compilerOf(doc);
        const pos = nums(attr(nd, 'pos'), [0, 0, 0]);
        const sec = section('변환', '부모 좌표계 기준 위치(m)와 회전(°, XYZ 순서). 라벨(X/Y/Z)을 좌우로 드래그하면 값이 연속으로 바뀝니다.');
        sec.appendChild(vecRow('위치', ['X', 'Y', 'Z'], pos, 0.01, (v) => ({ pos: fmtV(v) })));
        if (nd.tag !== 'light') {
          const e = new THREE.Euler().setFromQuaternion(readOrient(nd, c), 'XYZ');
          const deg = [e.x, e.y, e.z].map((r) => Math.round(THREE.MathUtils.radToDeg(r) * 100) / 100);
          sec.appendChild(vecRow('회전°', ['X', 'Y', 'Z'], deg, 1, (v) => orientAttrs(nd, new THREE.Quaternion().setFromEuler(new THREE.Euler(...v.map((d) => THREE.MathUtils.degToRad(d)) as [number, number, number], 'XYZ')), c)));
        }
        inspEl.appendChild(sec);
      } else if (attr(nd, 'fromto')) {
        const sec = section('변환', 'fromto = 시작점 x y z, 끝점 x y z (부모 좌표계). 기즈모로도 이동·회전·길이 조절이 됩니다.');
        const f = nums(attr(nd, 'fromto'));
        sec.appendChild(vecRow('시작', ['X', 'Y', 'Z'], f.slice(0, 3), 0.01, (v) => ({ fromto: fmtV([...v, ...nums(attr(sel!, 'fromto')).slice(3)]) })));
        sec.appendChild(vecRow('끝', ['X', 'Y', 'Z'], f.slice(3, 6), 0.01, (v) => ({ fromto: fmtV([...nums(attr(sel!, 'fromto')).slice(0, 3), ...v]) })));
        inspEl.appendChild(sec);
      }
      // geometry
      if (nd.tag === 'geom') {
        const ty = geomType(nd);
        const sec = section('형상', 'geom의 모양과 크기. MuJoCo의 size는 "반"(half) 치수입니다.');
        const tsel = h('select', { class: 'input small' }, ...[...new Set(['sphere', 'capsule', 'cylinder', 'box', 'ellipsoid', 'plane', 'mesh', ty])].map((t) => h('option', { value: t, selected: t === ty }, `${GEOM_ICON[t] ?? '•'} ${t}`))) as HTMLSelectElement;
        tsel.onchange = () => edit({ type: tsel.value });
        sec.appendChild(h('div', { class: 'ved-row' }, h('label', null, '타입'), tsel));
        let labels = SIZE_LABELS[ty];
        if (labels && attr(nd, 'fromto')) labels = ty === 'box' || ty === 'ellipsoid' ? labels.slice(0, 2) : labels.slice(0, 1);
        if (labels) {
          const gid = geomNode.indexOf(nd);
          const cur = nums(attr(nd, 'size'), gid >= 0 && view.model ? Array.from(view.model.geom_size.slice(gid * 3, gid * 3 + 3)) as number[] : []);
          sec.appendChild(vecRow('크기', labels, labels.map((_, i) => cur[i] ?? 0), 0.005, (v) => ({ size: fmtV(v) }), 0));
        }
        if (ty === 'mesh') {
          const meshes = doc.nodes.filter((n) => n.tag === 'mesh' && inside(n, 'asset')).map((n) => attr(n, 'name') || (attr(n, 'file') || '').replace(/^.*\//, '').replace(/\.\w+$/, ''));
          const ms = h('select', { class: 'input small' }, h('option', { value: '' }, '—'), ...meshes.map((m) => h('option', { value: m, selected: m === attr(nd, 'mesh') }, m))) as HTMLSelectElement;
          ms.onchange = () => edit({ mesh: ms.value || null });
          sec.appendChild(h('div', { class: 'ved-row' }, h('label', null, '메시'), ms));
        }
        sec.appendChild(colorRow(nd));
        const mats = doc.nodes.filter((n) => n.tag === 'material' && inside(n, 'asset')).map((n) => attr(n, 'name')!).filter(Boolean);
        if (mats.length) {
          const mt = h('select', { class: 'input small' }, h('option', { value: '' }, '(없음)'), ...mats.map((m) => h('option', { value: m, selected: m === attr(nd, 'material') }, m))) as HTMLSelectElement;
          mt.onchange = () => edit({ material: mt.value || null });
          sec.appendChild(h('div', { class: 'ved-row' }, h('label', null, '재질'), mt));
        }
        inspEl.appendChild(sec);
      } else if (nd.tag === 'site' || attr(nd, 'rgba') !== undefined) {
        const sec = section('표시', '');
        sec.appendChild(colorRow(nd));
        inspEl.appendChild(sec);
      }
      // all attributes
      const sec = section('속성', '이 요소에 적힌 모든 속성. 값을 바꾸고 Enter를 누르면 XML에 반영됩니다.');
      const table = h('div', { class: 'ved-attrs' });
      for (const a of nd.attrs) {
        const ra = ref?.attrs.find((x) => x.name === a.name);
        table.appendChild(h('div', { class: 'ved-attr', tip: ra ? `${ra.type}${ra.default !== undefined ? ` = ${ra.default}` : ''} — ${ra.desc}` : undefined },
          h('label', null, a.name), attrInput(a.name, a.value, ra),
          h('button', { class: 'icon-btn small', tip: '속성 삭제 (기본값으로)', onclick: () => edit({ [a.name]: null }) }, '✕')));
      }
      if (!nd.attrs.length) table.appendChild(h('p', { class: 'muted small' }, '속성 없음'));
      sec.appendChild(table);
      if (ref) {
        const rest = ref.attrs.filter((x) => !nd.attrs.some((a) => a.name === x.name));
        if (rest.length) {
          const as = h('select', { class: 'input small' }, h('option', { value: '' }, '＋ 속성 추가…'), ...rest.map((x) => h('option', { value: x.name }, `${x.name}${x.default !== undefined ? ` (= ${x.default})` : ''}`))) as HTMLSelectElement;
          as.onchange = () => { const x = rest.find((r) => r.name === as.value); if (x) edit({ [x.name]: x.default ?? x.values?.[0] ?? '' }); };
          sec.appendChild(as);
        }
      }
      inspEl.appendChild(sec);
    }

    /** geom type as compiled (covers types inherited from default classes), falling back to the attribute. */
    function geomType(nd: XNode): string {
      const gid = geomNode.indexOf(nd);
      if (gid >= 0 && view.model) return GEOM_NAMES[view.model.geom_type[gid]] ?? 'sphere';
      return attr(nd, 'type') || 'sphere';
    }
    function edit(changes: Record<string, string | null>) {
      if (!sel || !guardMain()) return;
      commit(setAttrs(ed.value, doc, sel, changes), sel.start);
    }
    function section(title: string, tip: string) {
      return h('div', { class: 'ved-sec' }, h('div', { class: 'ved-sec-h', tip: tip || undefined }, title));
    }
    function attrInput(name: string, value: string, ra?: MjcfAttr): HTMLElement {
      if (ra?.values) {
        const s = h('select', { class: 'input small' }, ...[...new Set([value, ...ra.values])].map((v) => h('option', { value: v, selected: v === value }, v))) as HTMLSelectElement;
        s.onchange = () => edit({ [name]: s.value });
        return s;
      }
      const i = h('input', { class: 'input small', value, spellcheck: false }) as HTMLInputElement;
      i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); i.blur(); } else if (e.key === 'Escape') { i.value = value; i.blur(); } };
      i.onchange = () => { if (i.value !== value) edit({ [name]: i.value }); };
      return i;
    }
    /** A row of numeric fields whose labels can be dragged to scrub the value (live, throttled). */
    function vecRow(label: string, labels: string[], vals: number[], step: number, toAttrs: (v: number[]) => Record<string, string | null>, min?: number) {
      const v = vals.slice();
      let undoPushed = false;
      let last = 0, pending: any = null;
      const push = (final: boolean) => {
        if (!sel) return;
        const now = performance.now();
        const run = () => {
          pending = null; last = performance.now();
          if (!sel) return;
          commit(setAttrs(ed.value, doc, sel, toAttrs(v)), sel.start, !undoPushed);
          undoPushed = !final;
        };
        clearTimeout(pending);
        if (final || now - last > 90) run(); else pending = setTimeout(run, 90 - (now - last));
      };
      const row = h('div', { class: 'ved-row vec' }, h('label', null, label));
      labels.forEach((l, k) => {
        const inp = h('input', { class: 'input small num', type: 'number', step: String(step), value: fmtN(v[k]) }) as HTMLInputElement;
        if (min !== undefined) inp.min = String(min);
        inp.onchange = () => { const x = parseFloat(inp.value); if (!isNaN(x)) { v[k] = x; undoPushed = false; push(true); } };
        const lab = h('span', { class: 'ved-scrub', tip: '좌우로 드래그해서 값 조절 (Shift: 10배, Alt: 0.1배)' }, l);
        lab.onpointerdown = (e) => {
          e.preventDefault();
          lab.setPointerCapture(e.pointerId);
          const x0 = e.clientX, start = v[k];
          undoPushed = false;
          const mv = (ev: PointerEvent) => {
            const f = ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1;
            let nv = start + (ev.clientX - x0) * step * 0.5 * f;
            if (min !== undefined) nv = Math.max(min, nv);
            nv = Math.round(nv / (step * 0.1)) * step * 0.1;
            v[k] = nv; inp.value = fmtN(nv);
            push(false);
          };
          const up = () => { lab.removeEventListener('pointermove', mv); lab.removeEventListener('pointerup', up); if (v[k] !== start) push(true); undoPushed = false; };
          lab.addEventListener('pointermove', mv);
          lab.addEventListener('pointerup', up);
        };
        row.appendChild(h('span', { class: 'ved-num' }, lab, inp));
      });
      return row;
    }
    function colorRow(nd: XNode) {
      const rgba = nums(attr(nd, 'rgba'), [0.5, 0.5, 0.5, 1]);
      const hex = '#' + rgba.slice(0, 3).map((c) => Math.round(Math.max(0, Math.min(1, c)) * 255).toString(16).padStart(2, '0')).join('');
      const ci = h('input', { type: 'color', class: 'ved-color', value: hex }) as HTMLInputElement;
      const al = h('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(rgba[3] ?? 1), class: 'ved-alpha', tip: '불투명도 (rgba의 a)' }) as HTMLInputElement;
      const write = () => {
        const c = new THREE.Color(ci.value);
        edit({ rgba: fmtV([c.r, c.g, c.b, +al.value].map((x) => Math.round(x * 100) / 100)) });
      };
      ci.onchange = write; al.onchange = write;
      return h('div', { class: 'ved-row' }, h('label', null, '색상'), ci, al, attr(nd, 'rgba') ? null : h('span', { class: 'muted small' }, '(기본값)'));
    }

    // ------------------------------------------------------------ 🤖 AI 로 고치기
    const AI_EX = [
      '다리를 지금보다 20% 길게 해줘',
      '몸통 색을 파란색으로 바꿔줘',
      '선택한 바디에 카메라를 달아줘',
      '모든 관절에 감쇠(damping)를 0.5 넣어줘',
      '바닥과 조명을 추가해줘',
      '관절마다 position 액추에이터를 달아줘',
    ];
    /** AI 의 수정을 지금 파일에 적용한 결과 (실패하면 오류 문장) */
    function aiResult(block: string): { text: string } | { error: string } {
      if (isScript()) return { error: '지금 연 파일이 스크립트입니다 — XML 파일을 열고 다시 시도하세요' };
      const r = applyAiBlock(ed.value, block);
      if ('error' in r) return r;
      if (r.text === ed.value) return { error: '바뀐 내용이 없습니다' };
      return { text: r.text };
    }
    async function aiCheck(block: string): Promise<string | null> {
      const r = aiResult(block);
      if ('error' in r) return r.error;
      const pe = new DOMParser().parseFromString(r.text, 'application/xml').querySelector('parsererror');
      if (pe) return 'XML 구문 오류: ' + (pe.textContent || '').replace(/\s+/g, ' ').slice(0, 300);
      if (!/\.(xml|mjcf)$/i.test(current)) return null;
      let c;
      if (current === workspace.main) c = compileXML(r.text, workspace.files, workspace.main);
      else { const f = new Map(workspace.files); f.set(current, new TextEncoder().encode(r.text)); c = compileXML(workspace.xml, f, workspace.main); }
      return c.error ? '컴파일 오류: ' + c.error.slice(0, 600) : null;
    }
    function aiApply(block: string) {
      const r = aiResult(block);
      if ('error' in r) { toast('적용하지 못했습니다: ' + r.error, 'error', 6000); return; }
      commit(r.text);
      toast('AI 수정을 적용했습니다 — 되돌리려면 ↶ 취소 (Ctrl+Z)', 'ok', 3000);
    }
    function aiDiff(block: string) {
      const r = aiResult(block);
      if ('error' in r) { toast(r.error, 'error', 6000); return; }
      const d = lineDiff(ed.value, r.text), st = diffStat(d);
      const pre = h('div', { class: 'ai-diff' });
      for (const l of diffHunks(d, 3)) {
        if (!l) { pre.appendChild(h('div', { class: 'gap' }, '⋯')); continue; }
        pre.appendChild(h('div', { class: l.op === '+' ? 'add' : l.op === '-' ? 'del' : '' },
          h('span', { class: 'ln' }, String(l.op === '+' ? l.b : l.a)), h('span', { class: 'op' }, l.op), l.text || ' '));
      }
      modal({ title: `바뀌는 부분 — ${current} (+${st.add} −${st.del} 줄)`, body: pre, wide: true,
        actions: [{ label: '닫기' }, { label: '✔ 적용', primary: true, onClick: () => aiApply(block) }] });
    }
    function aiContext(): string {
      const L: string[] = [];
      L.push(`프로젝트: ${workspace.name} · 메인 파일: ${workspace.main}`);
      L.push(`지금 연 파일: ${current}${current === workspace.main ? ' (메인)' : ' (메인이 include 하는 파일일 수 있음)'}`);
      const files = [...workspace.files.keys()];
      L.push('', `## 프로젝트 파일 (${files.length}개)`);
      L.push(files.slice(0, 300).map((f) => `${f} (${formatBytes(workspace.files.get(f)!.length)})`).join('\n') + (files.length > 300 ? `\n… 외 ${files.length - 300}개` : ''));
      if (view.model) { const st = modelStats(view.model); L.push('', `## 마지막 컴파일: 바디 ${st.nbody}, 관절 ${st.njnt}, geom ${st.ngeom}, 액추에이터 ${st.nu}, 센서 ${st.nsensor}, 자유도 ${st.nv}, 총 질량 ${st.totalMass.toFixed(3)} kg`); }
      const cons = consoleEl.textContent?.trim();
      if (cons && !cons.startsWith('✔')) L.push('', '## 콘솔 (지금 오류)', cons.slice(0, 1500));
      if (sel && isMain() && !dirty) L.push('', `## 사용자가 지금 선택한 요소 (<${sel.tag}${attr(sel, 'name') ? ` name="${attr(sel, 'name')}"` : ''}>, ${lineOf(doc.text, sel.start)}번째 줄) — "선택한 것"은 이것을 말함`, '```xml', nodeSource(doc.text, sel).slice(0, 6000), '```');
      L.push('', `## 지금 파일 원문 (${current})`, '```xml', ed.value, '```');
      return L.join('\n');
    }
    function buildAi() {
      add(aiEl, h('div', { class: 'ved-ai-body' },
        aiChat({
          mode: 'mjcf', key: 'm:' + workspace.name, examples: AI_EX,
          extract: extractAiBlock, check: aiCheck, context: aiContext,
          apply: (block, now) => (now ? aiApply(block) : aiDiff(block)),
          summary: (block) => { const r = aiResult(block); if ('error' in r) return null; const st = diffStat(lineDiff(ed.value, r.text)); return `+${st.add} −${st.del} 줄`; },
          labels: {
            run: '✔ 적용', only: '바뀌는 부분 보기', ok: '✓ 컴파일 통과', checking: '적용해서 컴파일해 보는 중…',
            placeholder: '예: 다리를 20% 길게, 몸통을 파란색으로 (Enter 보내기 · Shift+Enter 줄바꿈)',
            intro: '바꾸고 싶은 모양을 말로 설명하면 Claude가 지금 파일을 보고 수정안을 만듭니다. 앱이 먼저 적용·컴파일해 본 뒤 결과를 보여 주고, ✔ 적용을 눌러야 파일이 바뀝니다 (되돌리기: ↶ 취소). 3D 화면이나 구조에서 요소를 선택한 뒤 "선택한 것"이라고 말해도 됩니다.',
          },
        })));
    }

    function showRef() {
      let t: { tag: string; parent?: string } | null = sel ? { tag: sel.tag, parent: sel.parent?.tag } : null;
      if (!t || document.activeElement === ed.ta) t = ed.tagAtCursor() ?? t;
      if (!t) return;
      const e = findElement(t.tag, t.parent);
      clear(refEl);
      if (!e) { refEl.appendChild(h('p', { class: 'muted small' }, `<${t.tag}> 에 대한 레퍼런스가 없습니다.`)); return; }
      add(refEl,
        h('div', { class: 'ref-title' }, h('code', null, `<${e.name}>`), e.parents.length ? h('span', { class: 'muted small' }, ' 부모: ' + e.parents.join(', ')) : null),
        h('p', null, e.desc),
        e.docUrl ? h('a', { href: e.docUrl, target: '_blank', class: 'small' }, '공식 문서 ↗') : null,
        h('table', { class: 'kv ref' }, ...e.attrs.map((a) => h('tr', null,
          h('th', null, h('code', null, a.name)),
          h('td', null, h('span', { class: 'muted small' }, a.type + (a.default !== undefined ? ` = ${a.default}` : '')), h('div', null, a.desc),
            a.values ? h('div', { class: 'small muted' }, '값: ' + a.values.join(' | ')) : null)))),
        e.snippet ? h('div', { class: 'code-block' }, h('button', { class: 'copy-btn', onclick: () => ed.insertSnippet(e.snippet!) }, '삽입'), h('pre', { html: highlightXML(e.snippet) })) : null);
    }

    // ------------------------------------------------------------ files
    function canonical() {
      apply(false);
      const r = compileXML(workspace.xml, workspace.files, workspace.main);
      if (!r.model) { toast('먼저 컴파일 오류를 해결하세요', 'warn'); return; }
      const x = saveLastXML(r.model);
      try { r.model.delete?.(); } catch { /* ignore */ }
      if (!x) { toast('정규화에 실패했습니다', 'error'); return; }
      confirmDlg('MJCF 정규화', 'MuJoCo가 해석한 결과(기본값 반영, include 병합)로 메인 파일을 교체합니다. 주석은 사라집니다. 계속할까요?', '교체').then((ok) => {
        if (!ok) return;
        if (current !== workspace.main) { current = workspace.main; ed.value = workspace.xml; }
        commit(x);
        renderFiles();
      });
    }

    function openFile(p: string) {
      if (dirty) apply(false);
      current = p;
      ed.value = workspace.readText(p);
      undoStack.length = 0; redoStack.length = 0;
      syncFileMode();
      renderFiles();
      apply(false);
      refreshToolbar();
    }
    function renderFiles() {
      clear(filesEl);
      const paths = [...workspace.files.keys()].sort((a, b) => (a === workspace.main ? -1 : b === workspace.main ? 1 : a.localeCompare(b)));
      for (const p of paths) {
        const isText = /\.(xml|mjcf|urdf|txt|js)$/i.test(p);
        const row = h('div', { class: 'file-row' + (p === current ? ' sel' : ''), tip: p },
          h('span', { class: 'fi' }, p === workspace.main ? '⭐' : /\.js$/i.test(p) ? '📜' : isText ? '📄' : /\.(png|jpg)$/i.test(p) ? '🖼' : '🧊'),
          h('span', { class: 'fn' }, p),
          h('span', { class: 'fs' }, formatBytes(workspace.files.get(p)!.length)));
        row.onclick = () => {
          if (!isText) { toast(`${p} 는 바이너리 파일입니다 (${formatBytes(workspace.files.get(p)!.length)})`, 'info'); return; }
          openFile(p);
        };
        row.oncontextmenu = (e) => { e.preventDefault(); fileMenu(p); };
        const more = h('button', { class: 'icon-btn small', tip: '파일 메뉴' }, '⋯');
        more.onclick = (e) => { e.stopPropagation(); fileMenu(p); };
        row.appendChild(more);
        filesEl.appendChild(row);
      }
      if (!paths.length) filesEl.appendChild(h('p', { class: 'muted small pad' }, '파일 없음'));
    }
    function fileMenu(p: string) {
      let m: { close: () => void } = { close: () => {} };
      const menu = h('div', { class: 'menu-list' },
        /\.(xml|mjcf)$/i.test(p) && p !== workspace.main ? h('button', { class: 'btn small', onclick: () => { workspace.setMain(p); m.close(); openFile(p); } }, '⭐ 메인 파일로 지정') : null,
        h('button', { class: 'btn small', onclick: async () => { m.close(); const n = await prompt('이름 변경', '새 경로', p); if (n && n !== p) { workspace.renameFile(p, n); if (current === p) current = n; renderFiles(); } } }, '✎ 이름 변경'),
        h('button', { class: 'btn small', onclick: () => { download(p.split('/').pop()!, workspace.files.get(p)!); m.close(); } }, '⬇ 다운로드'),
        p !== workspace.main ? h('button', { class: 'btn small danger', onclick: async () => { m.close(); if (await confirmDlg('파일 삭제', `${p} 을(를) 워크스페이스에서 삭제할까요?`, '삭제', true)) { workspace.removeFile(p); if (current === p) openFile(workspace.main); else { renderFiles(); apply(false); } } } }, '🗑 삭제') : null);
      m = modal({ title: p, body: menu });
    }
    async function addFiles() {
      const f = await pickFiles({ multiple: true });
      if (!f.size) return;
      const dir = await prompt('파일 추가', '저장할 폴더 (비우면 최상위, 예: meshes)', /\.(stl|obj|msh)$/i.test([...f.keys()][0]) ? 'meshes' : /\.js$/i.test([...f.keys()][0]) ? 'scripts' : '');
      if (dir === null) return;
      for (const [p, d] of f) workspace.writeFile((dir ? dir.replace(/\/?$/, '/') : '') + p, d, true);
      const js = [...f.keys()].every((p) => /\.js$/i.test(p));
      workspace.emit(js ? 'script' : 'files');
      renderFiles();
      toast(js ? `스크립트 ${f.size}개를 추가했습니다. 플레이그라운드 제어 탭의 📜 내 스크립트에서 실행합니다.` : `${f.size}개 파일을 추가했습니다. MJCF에서 경로로 참조하세요.`, 'ok');
    }
    async function newScript() {
      const n = await prompt('새 스크립트', '이름 (scripts/ 폴더에 .js 로 저장)', 'my_motion');
      if (!n) return;
      const path = 'scripts/' + n.replace(/\.js$/i, '').replace(/[\\/:*?"<>|]+/g, '_') + '.js';
      if (workspace.files.has(path) && !(await confirmDlg('새 스크립트', `${path} 가 이미 있습니다. 덮어쓸까요?`, '덮어쓰기', true))) return;
      const m = view.model, nm = m ? new Names(m) : null;
      const acts = m && nm ? Array.from({ length: m.nu }, (_, i) => nm.actuator(i)) : [];
      workspace.writeFile(path, NEW_SCRIPT(acts).replace('// @name 내 동작', '// @name ' + n), true);
      workspace.emit('script');
      openFile(path);
      toast('스크립트를 만들었습니다. 고친 뒤 ▶ 플레이그라운드에서 실행을 누르세요', 'ok', 3000);
    }
    function runScriptInPlayground() {
      apply(false);
      const err = checkSyntax(ed.value);
      if (err) { toast('스크립트 오류를 먼저 고치세요: ' + err.msg, 'error', 3000); return; }
      sessionStorage.setItem('pgRunScript', current);
      go('playground');
    }
    function newProject() {
      let m: { close: () => void } = { close: () => {} };
      const pick = async (st: typeof STARTERS[number]) => {
        const hasWork = workspace.hasModel && workspace.files.size > 0;
        if (hasWork && !(await confirmDlg('새로 만들기', `현재 프로젝트 "${workspace.name}"을(를) 닫고 "${st.name}" 템플릿으로 새로 시작합니다. 지금 프로젝트를 남기려면 먼저 상단의 ⭐ 저장으로 내 컬렉션에 보관하세요. 계속할까요?`, '새로 만들기'))) return;
        m.close();
        const files = new Map<string, Uint8Array>([['model.xml', new TextEncoder().encode(st.xml)]]);
        for (const [p, c] of Object.entries(st.scripts ?? {})) files.set(p, new TextEncoder().encode(c));
        workspace.load({ name: st.id === 'empty' ? '새 프로젝트' : st.name, main: 'model.xml', files, source: 'new:' + st.id });
        toast(`"${st.name}" 로 새 프로젝트를 만들었습니다${st.scripts ? ' — 파일 탭에 예제 스크립트가 있습니다' : ''}`, 'ok', 3000);
      };
      const grid = h('div', { class: 'starter-grid' }, ...STARTERS.map((st) => h('button', { class: 'starter-card', onclick: () => pick(st) },
        h('span', { class: 'big' }, st.icon), h('b', null, st.name), h('small', null, st.desc),
        st.scripts ? h('small', { class: 'tag' }, `📜 스크립트 ${Object.keys(st.scripts).length}개`) : null)));
      m = modal({ title: '📄 새로 만들기', body: h('div', null, h('p', { class: 'muted small' }, '시작할 템플릿을 고르세요. 모델(MJCF)과 예제 스크립트가 함께 만들어집니다.'), grid) });
    }
    async function newFile() {
      const n = await prompt('새 XML 파일', '파일 경로', 'parts.xml');
      if (!n) return;
      workspace.writeFile(n, `<mujoco>\n  <!-- 메인 파일에서 <include file="${n}"/> 로 포함하세요 -->\n</mujoco>\n`);
      openFile(n);
    }

    // ------------------------------------------------------------ keyboard
    const onKey = (e: KeyboardEvent) => {
      if (!el.isConnected) return;
      const tg = e.target as HTMLElement;
      if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT' || tg.isContentEditable)) return;
      if (document.querySelector('.modal-back, .modal')) return;
      const k = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
      else if (mod && k === 'd') { e.preventDefault(); duplicateSel(); }
      else if (mod && k === 's') { e.preventDefault(); apply(true); }
      else if (mod || e.altKey) return;
      else if (k === 'q') setTool('select');
      else if (k === 'w') setTool('translate');
      else if (k === 'e') setTool('rotate');
      else if (k === 'r') setTool('scale');
      else if (k === 'x') spaceBtn.click();
      else if (k === 'b') pickBtn.click();
      else if (k === 'f') focusSel();
      else if (k === 'delete' || k === 'backspace') { e.preventDefault(); deleteSel(); }
      else if (k === 'escape') select(null, 'tree');
      else if (k === 'arrowup' && sel?.parent && sel.parent !== doc.root) { e.preventDefault(); select(sel.parent, 'tree'); }
    };
    document.addEventListener('keydown', onKey);

    // ------------------------------------------------------------ boot
    renderFiles();
    if (!workspace.hasModel) {
      ed.value = SNIPPETS.find((s) => s.label.startsWith('빈 장면'))!.code;
      workspace.writeFile('model.xml', ed.value, true);
      workspace.main = 'model.xml';
      current = 'model.xml';
    }
    refreshToolbar();
    syncFileMode();
    apply(false);
    if (!sel) select(null, 'refresh');
    const want = sessionStorage.getItem('edOpen');          // 플레이그라운드의 ✎ (내 스크립트 편집)
    if (want) { sessionStorage.removeItem('edOpen'); if (workspace.files.has(want)) { leftTabs.querySelectorAll<HTMLElement>('.tab')[1]?.click(); openFile(want); } }

    const off = workspace.on((reason) => {
      if (selfEmit || reason === 'rename') return;
      if (reason === 'load') { current = workspace.main; ed.value = workspace.xml; undoStack.length = 0; redoStack.length = 0; syncFileMode(); apply(false); }
      renderFiles();
    });
    return () => {
      if (dirty) { workspace.writeFile(current, ed.value, true); workspace.emit('edit'); }
      off(); clearTimeout(timer);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', closeMenu);
      tc.detach(); tc.dispose();
      view.dispose();
    };
  },
};

// ---------------------------------------------------------------- helpers
function quatFromMat(m: ArrayLike<number>, i: number) {
  const M = new THREE.Matrix4().set(m[i], m[i + 1], m[i + 2], 0, m[i + 3], m[i + 4], m[i + 5], 0, m[i + 6], m[i + 7], m[i + 8], 0, 0, 0, 0, 1);
  return new THREE.Quaternion().setFromRotationMatrix(M);
}
function tabs(labels: string[], onPick: (i: number) => void) {
  const bar = h('div', { class: 'ved-tabs' });
  const btns: HTMLElement[] = labels.map((l, i) => h('button', { class: 'tab' + (i === 0 ? ' active' : ''), onclick: () => { btns.forEach((b, j) => b.classList.toggle('active', j === i)); onPick(i); } }, l));
  add(bar, ...btns);
  return bar;
}
