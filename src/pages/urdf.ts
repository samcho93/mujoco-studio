import type { Page } from '../main';
import { h, clear, helpBtn, toast, checkbox, num, select, panel } from '../ui/dom';
import { SimView } from '../ui/simview';
import { CodeEditor, formatXML } from '../ui/codeEditor';
import { compileXML, saveLastXML, modelStats, mj } from '../core/mujoco';
import { workspace, findMainCandidates } from '../core/workspace';
import { readDataTransfer, pickFiles, FileMap, download, zipFiles, safeName, formatBytes } from '../core/files';
import { takePendingUrdf, go } from '../core/actions';
import { convertToSTL, stlNeedsConversion, MAX_FACES } from '../core/meshconv';
import { userLibrary } from '../core/library';

interface Opts {
  floor: boolean; light: boolean; floating: boolean; height: number;
  actuators: 'none' | 'motor' | 'position' | 'velocity'; kp: number; kv: number;
  keepVisual: boolean; hideCollision: boolean; fusestatic: boolean; balanceinertia: boolean;
  timestep: number; implicit: boolean;
}
const defaults: Opts = { floor: true, light: true, floating: false, height: 0, actuators: 'position', kp: 100, kv: 10, keepVisual: true, hideCollision: true, fusestatic: false, balanceinertia: true, timestep: 0.002, implicit: true };

const MJ_MESH = /\.(stl|obj|msh)$/i;
const CONVERTIBLE = /\.(dae|ply|glb|gltf|3mf)$/i;

export const urdfPage: Page = {
  id: 'urdf', title: 'URDF → MJCF', icon: '🔄', help: 'urdf', desc: 'ROS URDF를 MuJoCo MJCF로 변환',
  mount(el) {
    let files: FileMap = new Map();
    let main = '';
    const opts: Opts = { ...defaults, ...JSON.parse(localStorage.getItem('urdfOpts') || '{}') };
    const saveOpts = () => localStorage.setItem('urdfOpts', JSON.stringify(opts));
    let result: { xml: string; files: FileMap; name: string } | null = null;

    const dropZone = h('div', { class: 'dropzone', 'data-own-drop': '1' },
      h('div', { class: 'big' }, '🤖'), h('b', null, 'URDF 파일과 메시를 여기에 끌어다 놓기'),
      h('div', { class: 'muted small' }, '.urdf + 메시 파일들, 로봇 패키지 폴더 전체, 또는 zip'),
      h('div', { class: 'row gap center' },
        h('button', { class: 'btn small', onclick: async () => setInput(await pickFiles({ multiple: true })) }, '파일 선택'),
        h('button', { class: 'btn small', onclick: async () => setInput(await pickFiles({ directory: true })) }, '폴더 선택')));
    dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('over'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('over'));
    dropZone.addEventListener('drop', async (e) => { e.preventDefault(); dropZone.classList.remove('over'); if (e.dataTransfer) setInput(await readDataTransfer(e.dataTransfer)); });

    const inputInfo = h('div', { class: 'input-info' });
    const logEl = h('div', { class: 'conv-log' });
    const outHost = h('div', { class: 'ed-host short' });
    const previewHost = h('div', { class: 'center' });
    const summary = h('div');
    const outBtns = h('div', { class: 'row gap wrap' },
      h('button', { class: 'btn primary', onclick: () => useResult('playground') }, '▶ 플레이그라운드에서 열기'),
      h('button', { class: 'btn', onclick: () => useResult('editor') }, '📝 에디터에서 열기'),
      h('button', { class: 'btn', onclick: downloadZip }, '⬇ zip 다운로드'),
      h('button', { class: 'btn', onclick: () => result && download('model.xml', outEd.value, 'application/xml') }, '⬇ XML만'),
      h('button', { class: 'btn', onclick: saveLib }, '⭐ 컬렉션에 저장'));

    const optPanel = () => panel('변환 옵션', 'urdf',
      checkbox('바닥 추가', opts.floor, (v) => { opts.floor = v; changed(); }, '체커 무늬 바닥 평면(plane)을 추가합니다'),
      checkbox('조명·하늘 추가', opts.light, (v) => { opts.light = v; changed(); }, '조명과 배경 그라데이션 텍스처를 추가합니다'),
      checkbox('베이스 자유롭게(freejoint)', opts.floating, (v) => { opts.floating = v; changed(); }, '루트 링크에 free 관절을 추가 — 보행 로봇·드론 등 이동형 로봇. 끄면 베이스가 월드에 고정됩니다(로봇팔)'),
      h('div', { class: 'field-row', tip: '베이스의 초기 높이(m). 이동형 로봇이 바닥에 박히지 않도록 설정' }, h('span', null, '초기 높이 (m)'), num(opts.height, (v) => { opts.height = v; changed(); }, { step: 0.05, width: '80px' })),
      h('div', { class: 'field-row', tip: '각 hinge/slide 관절에 자동으로 액추에이터를 생성합니다' }, h('span', null, '액추에이터'),
        select([{ value: 'none', label: '없음' }, { value: 'position', label: 'position (서보)' }, { value: 'motor', label: 'motor (토크)' }, { value: 'velocity', label: 'velocity (속도)' }], opts.actuators, (v) => { opts.actuators = v; changed(); })),
      h('div', { class: 'field-row', tip: 'position 액추에이터 비례 게인 kp / velocity 게인 kv' }, h('span', null, 'kp / kv'), num(opts.kp, (v) => { opts.kp = v; changed(); }, { width: '70px' }), num(opts.kv, (v) => { opts.kv = v; changed(); }, { width: '70px' })),
      checkbox('시각(visual) 메시 유지', opts.keepVisual, (v) => { opts.keepVisual = v; changed(); }, 'MuJoCo 기본값은 visual 요소를 버립니다(discardvisual=true). 켜면 visual 메시를 충돌 없는 그룹 1 geom으로 유지합니다'),
      checkbox('충돌 geom 숨기기 (그룹 3)', opts.hideCollision, (v) => { opts.hideCollision = v; changed(); }, 'visual을 유지할 때, 충돌용 geom을 그룹 3으로 옮겨 기본 화면에서 숨깁니다'),
      checkbox('고정 링크 병합 (fusestatic)', opts.fusestatic, (v) => { opts.fusestatic = v; changed(); }, 'fixed 관절로 연결된 링크를 부모에 합칩니다 — 바디 수가 줄어 빨라지지만 링크 이름이 사라집니다'),
      checkbox('관성 보정 (balanceinertia)', opts.balanceinertia, (v) => { opts.balanceinertia = v; changed(); }, '삼각부등식을 위반하는 잘못된 관성 텐서를 자동 보정합니다 (CAD에서 내보낸 URDF에 흔함)'),
      h('div', { class: 'field-row' }, h('span', null, 'timestep'), num(opts.timestep, (v) => { opts.timestep = v; changed(); }, { step: 0.0005, width: '80px' })),
      checkbox('implicitfast 적분기', opts.implicit, (v) => { opts.implicit = v; changed(); }, '강성 있는 서보(position)와 감쇠가 큰 모델에서 안정적인 적분기를 사용합니다'),
      h('button', { class: 'btn primary', style: 'width:100%;margin-top:8px', onclick: convert }, '🔄 변환 실행'));

    const left = h('div', { class: 'side left wide' }, panel('1. 입력', 'urdf', dropZone, inputInfo), optPanel());
    const outEdWrap = h('div', null, outHost);
    const right = h('div', { class: 'side right wide' }, panel('3. 결과 MJCF', 'concept-urdf-vs-mjcf', summary, outBtns, outEdWrap), panel('변환 로그', 'faq-troubleshooting', logEl));
    el.append(h('div', { class: 'three-col' }, left, h('div', { class: 'center-col' }, h('div', { class: 'step-title' }, '2. 미리보기 ', helpBtn('urdf')), previewHost), right));
    const view = new SimView(previewHost, { physics: true, perturb: true, compactToolbar: true });
    const outEd = new CodeEditor(outHost, '<!-- 변환 결과가 여기에 표시됩니다 -->');

    let autoTimer: any;
    function changed() { saveOpts(); if (main) { clearTimeout(autoTimer); autoTimer = setTimeout(convert, 300); } }

    function log(kind: 'ok' | 'warn' | 'err' | 'info', msg: string) { logEl.appendChild(h('div', { class: `log ${kind}` }, msg)); }

    function setInput(f: FileMap, preferMain?: string) {
      if (!f.size) return;
      files = f;
      const cands = [...f.keys()].filter((p) => /\.urdf$/i.test(p) || (/\.xml$/i.test(p) && /<robot[\s>]/.test(new TextDecoder().decode(f.get(p)!.subarray(0, 4000)))));
      if (!cands.length) {
        const any = findMainCandidates(f);
        toast(any.length ? 'URDF가 아닌 MJCF 파일 같습니다 — 뷰어로 열어보세요' : 'URDF 파일을 찾지 못했습니다', 'warn');
        return;
      }
      main = preferMain && cands.includes(preferMain) ? preferMain : cands[0];
      renderInput(cands);
      convert();
    }

    function renderInput(cands: string[]) {
      clear(inputInfo);
      const meshes = [...files.keys()].filter((p) => MJ_MESH.test(p) || CONVERTIBLE.test(p));
      const sel = select(cands.map((c) => ({ value: c, label: c })), main, (v) => { main = v; convert(); });
      inputInfo.append(
        h('div', { class: 'field-row' }, h('span', null, 'URDF'), sel),
        h('div', { class: 'muted small' }, `파일 ${files.size}개 · 메시 ${meshes.length}개 · ${formatBytes([...files.values()].reduce((s, d) => s + d.length, 0))}`));
    }

    /** Find a workspace file for a URDF mesh reference. */
    function resolveMesh(ref: string): string | null {
      const clean = ref.replace(/^package:\/\/[^/]+\//, '').replace(/^file:\/\//, '').replace(/^model:\/\/[^/]+\//, '').replace(/\\/g, '/').replace(/^\.?\//, '');
      const keys = [...files.keys()];
      const lower = clean.toLowerCase();
      let hit = keys.find((k) => k.toLowerCase() === lower) ?? keys.find((k) => k.toLowerCase().endsWith('/' + lower));
      if (hit) return hit;
      // progressively shorter suffixes
      const parts = lower.split('/');
      for (let i = 1; i < parts.length; i++) {
        const suf = parts.slice(i).join('/');
        hit = keys.find((k) => k.toLowerCase() === suf || k.toLowerCase().endsWith('/' + suf));
        if (hit) return hit;
      }
      return null;
    }

    async function convert() {
      if (!main) { toast('먼저 URDF 파일을 넣으세요', 'warn'); return; }
      clear(logEl);
      const t0 = performance.now();
      const text = new TextDecoder().decode(files.get(main)!);
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      if (doc.querySelector('parsererror')) { log('err', 'URDF XML 구문 오류: ' + doc.querySelector('parsererror')!.textContent); return; }
      const robot = doc.documentElement;
      const robotName = robot.getAttribute('name') || main.split('/').pop()!.replace(/\.\w+$/, '');
      log('info', `로봇 "${robotName}" — 링크 ${doc.querySelectorAll('link').length}개, 관절 ${doc.querySelectorAll('joint').length}개`);

      // 1) resolve & rename meshes
      const vfsFiles: FileMap = new Map();
      const outMeshes: FileMap = new Map();
      const used = new Map<string, string>();
      const usedNames = new Set<string>();
      let missing = 0, converted = 0;
      for (const m of Array.from(doc.querySelectorAll('mesh'))) {
        const ref = m.getAttribute('filename') || '';
        if (used.has(ref)) { m.setAttribute('filename', used.get(ref)!); continue; }
        const path = resolveMesh(ref);
        if (!path) { log('warn', `메시를 찾지 못함: ${ref}`); missing++; continue; }
        let data = files.get(path)!;
        let fname = path.split('/').pop()!;
        if (CONVERTIBLE.test(fname) || (/\.stl$/i.test(fname) && stlNeedsConversion(data))) {
          try { data = await convertToSTL(fname, data); fname = fname.replace(/\.\w+$/, '.stl'); converted++; }
          catch (e: any) { log('err', `${fname} 변환 실패: ${e.message}`); missing++; continue; }
        } else if (!MJ_MESH.test(fname)) { log('warn', `지원하지 않는 메시 형식: ${fname}`); missing++; continue; }
        let unique = fname, k = 1;
        while (usedNames.has(unique.toLowerCase())) unique = fname.replace(/(\.\w+)$/, `_${k++}$1`);
        usedNames.add(unique.toLowerCase());
        used.set(ref, unique);
        m.setAttribute('filename', unique);
        vfsFiles.set(unique, data);
        outMeshes.set('meshes/' + unique, data);
      }
      if (converted) log('ok', `${converted}개 메시를 MuJoCo용 이진 STL로 자동 변환했습니다 (DAE/PLY/GLB, ASCII STL, 면 ${MAX_FACES.toLocaleString()}개 초과 메시는 단순화)`);
      if (missing) {
        log('warn', `${missing}개 메시를 사용할 수 없어 해당 geom을 제거했습니다`);
        for (const m of Array.from(doc.querySelectorAll('mesh'))) if (!vfsFiles.has(m.getAttribute('filename') || '')) m.closest('visual, collision')?.remove();
      }

      // 2) mujoco extension tag
      let mjTag = Array.from(robot.children).find((c) => c.tagName === 'mujoco');
      if (!mjTag) { mjTag = doc.createElement('mujoco'); robot.insertBefore(mjTag, robot.firstChild); }
      let comp = Array.from(mjTag.children).find((c) => c.tagName === 'compiler');
      if (!comp) { comp = doc.createElement('compiler'); mjTag.appendChild(comp); }
      comp.setAttribute('discardvisual', String(!opts.keepVisual));
      comp.setAttribute('fusestatic', String(opts.fusestatic));
      comp.setAttribute('balanceinertia', String(opts.balanceinertia));
      comp.setAttribute('strippath', 'false');
      comp.removeAttribute('meshdir');

      // 3) floating base
      if (opts.floating) {
        const children = new Set(Array.from(doc.querySelectorAll('joint > child')).map((c) => c.getAttribute('link')));
        const root = Array.from(doc.querySelectorAll('robot > link')).find((l) => !children.has(l.getAttribute('name')));
        if (root && root.getAttribute('name') !== 'world') {
          const w = doc.createElement('link'); w.setAttribute('name', '__studio_world');
          const j = doc.createElement('joint'); j.setAttribute('name', 'floating_base'); j.setAttribute('type', 'floating');
          j.innerHTML = `<parent link="__studio_world"/><child link="${root.getAttribute('name')}"/><origin xyz="0 0 ${opts.height}" rpy="0 0 0"/>`;
          robot.append(w, j);
          log('info', `루트 링크 "${root.getAttribute('name')}"에 freejoint를 추가했습니다`);
        } else log('warn', '루트 링크가 world라서 freejoint를 추가할 수 없습니다');
      }
      const urdfText = new XMLSerializer().serializeToString(doc);

      // 4) compile with MuJoCo's URDF parser
      const r = compileXML(urdfText, vfsFiles, 'robot.urdf');
      if (r.error) { log('err', 'MuJoCo 컴파일 실패: ' + r.error); return; }
      const raw = saveLastXML(r.model);
      try { r.model.delete(); } catch { /* ignore */ }
      if (!raw) { log('err', 'MJCF 저장 실패'); return; }

      // 5) post-process MJCF
      const md = new DOMParser().parseFromString(raw, 'application/xml');
      const mroot = md.documentElement;
      const el = (tag: string, attrs: Record<string, string>) => { const e = md.createElement(tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
      const child = (parent: Element, tag: string) => { let c = Array.from(parent.children).find((x) => x.tagName === tag); if (!c) { c = md.createElement(tag); parent.appendChild(c); } return c; };
      const compiler = child(mroot, 'compiler');
      if (outMeshes.size) compiler.setAttribute('meshdir', 'meshes');
      compiler.setAttribute('autolimits', 'true');
      mroot.removeChild(compiler); mroot.insertBefore(compiler, mroot.firstChild);
      const option = el('option', { timestep: String(opts.timestep) });
      if (opts.implicit) option.setAttribute('integrator', 'implicitfast');
      compiler.after(option);
      const worldbody = child(mroot, 'worldbody');
      if (opts.hideCollision && opts.keepVisual) {
        let n = 0;
        for (const g of Array.from(md.querySelectorAll('worldbody geom'))) if (g.getAttribute('contype') !== '0') { g.setAttribute('group', '3'); n++; }
        if (n) log('info', `충돌 geom ${n}개를 그룹 3으로 옮겼습니다 (툴바 G3 버튼으로 표시)`);
      }
      if (opts.floor || opts.light) {
        const asset = child(mroot, 'asset');
        if (opts.light) asset.appendChild(el('texture', { name: '__sky', type: 'skybox', builtin: 'gradient', rgb1: '0.3 0.5 0.7', rgb2: '0 0 0', width: '512', height: '3072' }));
        if (opts.floor) {
          asset.appendChild(el('texture', { name: '__grid', type: '2d', builtin: 'checker', rgb1: '0.2 0.3 0.4', rgb2: '0.1 0.2 0.3', width: '512', height: '512', mark: 'edge', markrgb: '0.8 0.8 0.8' }));
          asset.appendChild(el('material', { name: '__grid', texture: '__grid', texrepeat: '5 5', texuniform: 'true', reflectance: '0.2' }));
          worldbody.insertBefore(el('geom', { name: 'floor', type: 'plane', size: '0 0 0.05', material: '__grid' }), worldbody.firstChild);
        }
        if (opts.light) worldbody.insertBefore(el('light', { name: 'top', pos: '0 0 3', dir: '0 0 -1' }), worldbody.firstChild);
        mroot.removeChild(asset);
        mroot.insertBefore(asset, worldbody);
      }
      // actuators
      if (opts.actuators !== 'none') {
        const act = child(mroot, 'actuator');
        let n = 0;
        for (const j of Array.from(md.querySelectorAll('worldbody joint'))) {
          const type = j.getAttribute('type') || 'hinge';
          if (type !== 'hinge' && type !== 'slide') continue;
          const name = j.getAttribute('name');
          if (!name) continue;
          const range = j.getAttribute('range');
          const frc = j.getAttribute('actuatorfrcrange');
          const a = md.createElement(opts.actuators);
          a.setAttribute('name', 'act_' + name);
          a.setAttribute('joint', name);
          if (opts.actuators === 'position') { a.setAttribute('kp', String(opts.kp)); a.setAttribute('kv', String(Math.max(0, opts.kv / 10))); if (range && j.getAttribute('limited') !== 'false') a.setAttribute('ctrlrange', range); else a.setAttribute('ctrlrange', type === 'hinge' ? '-3.1416 3.1416' : '-1 1'); }
          else if (opts.actuators === 'velocity') { a.setAttribute('kv', String(opts.kv)); a.setAttribute('ctrlrange', '-5 5'); }
          else { a.setAttribute('ctrlrange', frc ?? '-10 10'); }
          if (frc && opts.actuators !== 'motor') a.setAttribute('forcerange', frc);
          act.appendChild(a);
          n++;
        }
        if (n) log('ok', `${opts.actuators} 액추에이터 ${n}개를 생성했습니다`);
        if (!n) mroot.removeChild(act);
      }
      let xml = new XMLSerializer().serializeToString(md);
      try { xml = formatXML(xml); } catch { /* keep */ }

      // 6) validate final MJCF
      const v = compileXML(xml, outMeshes, 'model.xml');
      if (v.error) { log('err', '후처리된 MJCF 컴파일 실패: ' + v.error); outEd.value = xml; return; }
      const st = modelStats(v.model);
      view.setModel(v.model);
      view.running = false;
      outEd.value = xml;
      const files2: FileMap = new Map([['model.xml', new TextEncoder().encode(xml)], ...outMeshes]);
      result = { xml, files: files2, name: robotName };
      clear(summary).append(h('table', { class: 'kv' },
        h('tr', null, h('th', null, '바디 / 관절'), h('td', null, `${st.nbody} / ${st.njnt}`)),
        h('tr', null, h('th', null, '자유도 / 액추에이터'), h('td', null, `${st.nv} / ${st.nu}`)),
        h('tr', null, h('th', null, 'geom / 메시'), h('td', null, `${st.ngeom} / ${st.nmesh}`)),
        h('tr', null, h('th', null, '총 질량'), h('td', null, st.totalMass.toFixed(3) + ' kg'))));
      log('ok', `✔ 변환 완료 (${(performance.now() - t0).toFixed(0)} ms). 미리보기에서 ▶ 없이도 Ctrl+드래그로 확인할 수 있고, 플레이그라운드에서 시뮬레이션할 수 있습니다.`);
      void mj;
    }

    function current() {
      if (!result) { toast('먼저 변환을 실행하세요', 'warn'); return null; }
      const f = new Map(result.files);
      f.set('model.xml', new TextEncoder().encode(outEd.value));
      return { ...result, files: f };
    }
    function useResult(page: string) {
      const r = current(); if (!r) return;
      workspace.load({ name: r.name, main: 'model.xml', files: r.files, source: 'urdf' });
      go(page);
    }
    function downloadZip() {
      const r = current(); if (!r) return;
      download(`${safeName(r.name)}_mjcf.zip`, zipFiles(r.files, safeName(r.name)), 'application/zip');
    }
    async function saveLib() {
      const r = current(); if (!r) return;
      await userLibrary.addFiles(r.name, r.files, ['URDF 변환']);
      toast('내 컬렉션에 저장했습니다', 'ok');
    }

    const pending = takePendingUrdf();
    if (pending) setInput(pending.files, pending.main);
    else {
      inputInfo.appendChild(h('div', { class: 'muted small' }, '예제가 필요하면: ',
        h('a', { href: '#', onclick: (e: Event) => { e.preventDefault(); setInput(new Map([['sample_arm.urdf', new TextEncoder().encode(SAMPLE_URDF)]])); } }, '샘플 URDF로 시험해 보기')));
    }
    return () => { view.dispose(); clearTimeout(autoTimer); };
  },
};

const SAMPLE_URDF = `<?xml version="1.0"?>
<robot name="sample_arm">
  <material name="blue"><color rgba="0.2 0.4 0.8 1"/></material>
  <material name="orange"><color rgba="0.9 0.5 0.1 1"/></material>
  <link name="base_link">
    <inertial><mass value="2.0"/><inertia ixx="0.01" iyy="0.01" izz="0.01" ixy="0" ixz="0" iyz="0"/></inertial>
    <visual><geometry><cylinder radius="0.1" length="0.05"/></geometry><material name="blue"/></visual>
    <collision><geometry><cylinder radius="0.1" length="0.05"/></geometry></collision>
  </link>
  <link name="link1">
    <inertial><origin xyz="0 0 0.15"/><mass value="1.0"/><inertia ixx="0.008" iyy="0.008" izz="0.001" ixy="0" ixz="0" iyz="0"/></inertial>
    <visual><origin xyz="0 0 0.15"/><geometry><box size="0.06 0.06 0.3"/></geometry><material name="orange"/></visual>
    <collision><origin xyz="0 0 0.15"/><geometry><box size="0.06 0.06 0.3"/></geometry></collision>
  </link>
  <link name="link2">
    <inertial><origin xyz="0 0 0.125"/><mass value="0.6"/><inertia ixx="0.004" iyy="0.004" izz="0.0005" ixy="0" ixz="0" iyz="0"/></inertial>
    <visual><origin xyz="0 0 0.125"/><geometry><cylinder radius="0.025" length="0.25"/></geometry><material name="blue"/></visual>
    <collision><origin xyz="0 0 0.125"/><geometry><cylinder radius="0.025" length="0.25"/></geometry></collision>
  </link>
  <link name="tool">
    <inertial><mass value="0.1"/><inertia ixx="0.0001" iyy="0.0001" izz="0.0001" ixy="0" ixz="0" iyz="0"/></inertial>
    <visual><geometry><sphere radius="0.04"/></geometry><material name="orange"/></visual>
    <collision><geometry><sphere radius="0.04"/></geometry></collision>
  </link>
  <joint name="base_yaw" type="revolute">
    <parent link="base_link"/><child link="link1"/><origin xyz="0 0 0.025"/><axis xyz="0 0 1"/>
    <limit lower="-3.14" upper="3.14" effort="20" velocity="2"/>
  </joint>
  <joint name="shoulder" type="revolute">
    <parent link="link1"/><child link="link2"/><origin xyz="0 0 0.3"/><axis xyz="0 1 0"/>
    <limit lower="-1.8" upper="1.8" effort="15" velocity="2"/>
  </joint>
  <joint name="tool_fixed" type="fixed">
    <parent link="link2"/><child link="tool"/><origin xyz="0 0 0.27"/>
  </joint>
</robot>`;
