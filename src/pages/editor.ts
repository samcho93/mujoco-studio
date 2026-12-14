import type { Page } from '../main';
import { h, clear, add, helpBtn, toast, prompt, confirmDlg, checkbox, modal } from '../ui/dom';
import { SimView } from '../ui/simview';
import { CodeEditor, formatXML } from '../ui/codeEditor';
import { workspace } from '../core/workspace';
import { compileXML, modelStats, saveLastXML } from '../core/mujoco';
import { pickFiles, formatBytes, download } from '../core/files';
import { go, exportZip } from '../core/actions';
import { findElement } from '../data/mjcfRef';
import { highlightXML } from '../ui/markdown';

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

export const editorPage: Page = {
  id: 'editor', title: 'MJCF 에디터', icon: '📝', help: 'editor', desc: '코드 편집 + 실시간 미리보기',
  mount(el) {
    const files = h('div', { class: 'file-list' });
    const edHost = h('div', { class: 'ed-host' });
    const consoleEl = h('div', { class: 'console' });
    const refEl = h('div', { class: 'ref-panel' });
    const previewHost = h('div', { class: 'center' });
    const statusEl = h('span', { class: 'muted small' });
    let current = workspace.main;
    let autoApply = localStorage.getItem('edAuto') !== '0';
    let dirty = false;

    const snippetSel = h('select', { class: 'input', tip: '커서 위치에 MJCF 코드 조각을 삽입합니다' }, h('option', { value: '' }, '➕ 스니펫 삽입…'),
      ...[...new Set(SNIPPETS.map((s) => s.group))].map((g) => h('optgroup', { label: g }, ...SNIPPETS.map((s, i) => (s.group === g ? h('option', { value: String(i) }, s.label) : null))))) as HTMLSelectElement;
    const toolbar = h('div', { class: 'ed-toolbar' },
      h('button', { class: 'btn primary small', tip: '컴파일해서 미리보기에 반영 (Ctrl+S)', onclick: () => apply(true) }, '✔ 적용'),
      checkbox('자동 적용', autoApply, (v) => { autoApply = v; localStorage.setItem('edAuto', v ? '1' : '0'); }, '입력을 멈추면 자동으로 컴파일합니다'),
      h('button', { class: 'btn small', tip: 'XML 들여쓰기 정리', onclick: () => { try { ed.value = formatXML(ed.value); onEdit(); } catch (e: any) { toast(e.message, 'error'); } } }, '⇥ 포맷'),
      snippetSel,
      h('button', { class: 'btn small', tip: 'MuJoCo가 해석한 결과를 표준 MJCF로 다시 저장 (include 병합, 기본값 정리 — mj_saveLastXML)', onclick: canonical }, '♻ 정규화'),
      h('div', { class: 'grow' }),
      h('button', { class: 'btn small', onclick: () => { apply(true); go('playground'); } }, '▶ 플레이그라운드'),
      h('button', { class: 'btn small', tip: '현재 파일만 다운로드', onclick: () => download(current.split('/').pop()!, ed.value, 'application/xml') }, '⬇ 파일'),
      h('button', { class: 'btn small', tip: '프로젝트 전체를 zip으로', onclick: () => { apply(false); exportZip(); } }, '⬇ zip'),
      helpBtn('editor'));
    snippetSel.onchange = () => { const i = parseInt(snippetSel.value); if (!isNaN(i)) { ed.insertSnippet(SNIPPETS[i].code); } snippetSel.value = ''; };

    el.append(h('div', { class: 'editor-layout' },
      h('div', { class: 'side left narrow' }, h('div', { class: 'panel-head' }, h('h4', null, '파일'), helpBtn('workspace')), files,
        h('div', { class: 'row gap wrap pad' },
          h('button', { class: 'btn small', tip: '메시/텍스처/XML 파일 추가', onclick: addFiles }, '+ 추가'),
          h('button', { class: 'btn small', tip: '새 XML 파일 (include 용)', onclick: newFile }, '+ 새 XML'))),
      h('div', { class: 'ed-main' }, toolbar, edHost, h('div', { class: 'console-wrap' }, h('div', { class: 'console-head' }, h('b', null, '콘솔'), statusEl), consoleEl)),
      h('div', { class: 'ed-right' }, previewHost, h('div', { class: 'ref-wrap' }, h('div', { class: 'panel-head' }, h('h4', null, '요소 레퍼런스'), helpBtn('mjcf-cheatsheet')), refEl))));

    const ed = new CodeEditor(edHost, workspace.readText(current));
    const view = new SimView(previewHost, { physics: false, compactToolbar: true });
    let timer: any;
    const onEdit = () => {
      dirty = true;
      statusEl.textContent = '수정됨';
      clearTimeout(timer);
      if (autoApply) timer = setTimeout(() => apply(false), 800);
    };
    ed.onChange = onEdit;
    ed.onSave = () => apply(true);
    ed.onCursor = () => showRef();

    function log(kind: 'ok' | 'err' | 'info', text: string, line?: number) {
      clear(consoleEl);
      const row = h('div', { class: `log ${kind}` }, h('pre', null, text));
      if (line) { row.classList.add('click'); row.title = `${line}번째 줄로 이동`; row.onclick = () => ed.gotoLine(line); }
      consoleEl.appendChild(row);
    }

    let selfEmit = false;
    function apply(explicit: boolean) {
      clearTimeout(timer);
      if (/\.(xml|mjcf|urdf)$/i.test(current)) {
        selfEmit = true;
        workspace.writeFile(current, ed.value, true);
        workspace.emit('edit');
        selfEmit = false;
      }
      dirty = false;
      // quick XML syntax check for nicer messages
      const doc = new DOMParser().parseFromString(ed.value, 'application/xml');
      const pe = doc.querySelector('parsererror');
      if (pe && current === workspace.main) {
        const txt = pe.textContent || 'XML 구문 오류';
        const line = /line[^\d]*(\d+)/i.exec(txt)?.[1];
        ed.setError(line ? +line : -1);
        log('err', 'XML 구문 오류: ' + txt.replace(/\s+/g, ' ').slice(0, 400), line ? +line : undefined);
        statusEl.textContent = '구문 오류';
        return;
      }
      const r = compileXML(workspace.xml, workspace.files, workspace.main);
      if (r.error) {
        const line = /line (\d+)/i.exec(r.error)?.[1];
        ed.setError(line && current === workspace.main ? +line : -1);
        log('err', r.error, line && current === workspace.main ? +line : undefined);
        statusEl.textContent = '컴파일 오류';
        if (explicit) toast('컴파일 오류 — 콘솔을 확인하세요', 'error', 2000);
        return;
      }
      ed.setError(-1);
      view.setModel(r.model, true);
      const st = modelStats(view.model);
      log('ok', `✔ 컴파일 성공 (${r.ms.toFixed(0)} ms) — 바디 ${st.nbody}, 관절 ${st.njnt}, geom ${st.ngeom}, 액추에이터 ${st.nu}, 센서 ${st.nsensor}, 자유도 ${st.nv}, 총 질량 ${st.totalMass.toFixed(3)} kg`);
      statusEl.textContent = '적용됨';
      if (explicit) toast('적용했습니다', 'ok', 1000);
    }

    function canonical() {
      apply(false);
      if (!view.model) { toast('먼저 컴파일 오류를 해결하세요', 'warn'); return; }
      const x = saveLastXML(view.model);
      if (!x) { toast('정규화에 실패했습니다', 'error'); return; }
      confirmDlg('MJCF 정규화', 'MuJoCo가 해석한 결과(기본값 반영, include 병합)로 메인 파일을 교체합니다. 주석은 사라집니다. 계속할까요?', '교체').then((ok) => {
        if (!ok) return;
        current = workspace.main;
        ed.value = x;
        apply(true);
        renderFiles();
      });
    }

    function showRef() {
      const t = ed.tagAtCursor();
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

    function renderFiles() {
      clear(files);
      const paths = [...workspace.files.keys()].sort((a, b) => (a === workspace.main ? -1 : b === workspace.main ? 1 : a.localeCompare(b)));
      for (const p of paths) {
        const isText = /\.(xml|mjcf|urdf|txt|obj)$/i.test(p) && !/\.obj$/i.test(p);
        const row = h('div', { class: 'file-row' + (p === current ? ' sel' : ''), tip: p },
          h('span', { class: 'fi' }, p === workspace.main ? '⭐' : isText ? '📄' : /\.(png|jpg)$/i.test(p) ? '🖼' : '🧊'),
          h('span', { class: 'fn' }, p),
          h('span', { class: 'fs' }, formatBytes(workspace.files.get(p)!.length)));
        row.onclick = () => {
          if (!isText) { toast(`${p} 는 바이너리 파일입니다 (${formatBytes(workspace.files.get(p)!.length)})`, 'info'); return; }
          if (dirty) apply(false);
          current = p;
          ed.value = workspace.readText(p);
          renderFiles();
        };
        row.oncontextmenu = (e) => { e.preventDefault(); fileMenu(p); };
        const more = h('button', { class: 'icon-btn small', tip: '파일 메뉴' }, '⋯');
        more.onclick = (e) => { e.stopPropagation(); fileMenu(p); };
        row.appendChild(more);
        files.appendChild(row);
      }
      if (!paths.length) files.appendChild(h('p', { class: 'muted small pad' }, '파일 없음'));
    }

    function fileMenu(p: string) {
      let m: { close: () => void } = { close: () => {} };
      const menu = h('div', { class: 'menu-list' },
        /\.(xml|mjcf)$/i.test(p) && p !== workspace.main ? h('button', { class: 'btn small', onclick: () => { workspace.setMain(p); current = p; ed.value = workspace.readText(p); renderFiles(); apply(false); m.close(); } }, '⭐ 메인 파일로 지정') : null,
        h('button', { class: 'btn small', onclick: async () => { m.close(); const n = await prompt('이름 변경', '새 경로', p); if (n && n !== p) { workspace.renameFile(p, n); if (current === p) current = n; renderFiles(); } } }, '✎ 이름 변경'),
        h('button', { class: 'btn small', onclick: () => { download(p.split('/').pop()!, workspace.files.get(p)!); m.close(); } }, '⬇ 다운로드'),
        p !== workspace.main ? h('button', { class: 'btn small danger', onclick: async () => { m.close(); if (await confirmDlg('파일 삭제', `${p} 을(를) 워크스페이스에서 삭제할까요?`, '삭제', true)) { workspace.removeFile(p); if (current === p) { current = workspace.main; ed.value = workspace.xml; } renderFiles(); apply(false); } } }, '🗑 삭제') : null);
      m = modal({ title: p, body: menu });
    }

    async function addFiles() {
      const f = await pickFiles({ multiple: true });
      if (!f.size) return;
      const dir = await prompt('파일 추가', '저장할 폴더 (비우면 최상위, 예: meshes)', /\.(stl|obj|msh)$/i.test([...f.keys()][0]) ? 'meshes' : '');
      if (dir === null) return;
      for (const [p, d] of f) workspace.writeFile((dir ? dir.replace(/\/?$/, '/') : '') + p, d, true);
      workspace.emit('files');
      renderFiles();
      toast(`${f.size}개 파일을 추가했습니다. MJCF에서 경로로 참조하세요.`, 'ok');
    }
    async function newFile() {
      const n = await prompt('새 XML 파일', '파일 경로', 'parts.xml');
      if (!n) return;
      workspace.writeFile(n, `<mujoco>\n  <!-- 메인 파일에서 <include file="${n}"/> 로 포함하세요 -->\n</mujoco>\n`);
      current = n;
      ed.value = workspace.readText(n);
      renderFiles();
    }

    renderFiles();
    if (!workspace.hasModel) {
      ed.value = SNIPPETS.find((s) => s.label.startsWith('빈 장면'))!.code;
      workspace.writeFile('model.xml', ed.value, true);
      workspace.main = 'model.xml';
    }
    apply(false);
    refEl.appendChild(h('p', { class: 'muted small' }, '코드에서 태그(예: <geom>) 위에 커서를 두면 해당 요소의 설명과 속성 목록이 여기에 표시됩니다.'));

    const off = workspace.on((reason) => {
      if (selfEmit || reason === 'rename') return;
      if (reason === 'load') { current = workspace.main; ed.value = workspace.xml; apply(false); }
      renderFiles();
    });
    return () => { if (dirty) { workspace.writeFile(current, ed.value, true); workspace.emit('edit'); } off(); view.dispose(); clearTimeout(timer); };
  },
};
