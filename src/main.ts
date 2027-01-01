import './style.css';
import { h, clear, installTooltips, toast } from './ui/dom';
import { installHelp, setPageHelp, startTour, openHelp } from './ui/help';
import { getMujoco } from './core/mujoco';
import { workspace } from './core/workspace';
import { readDataTransfer } from './core/files';
import { openFiles, openDialog, exportZip, saveToLibraryDialog, openFolderDialog } from './core/actions';
import { BUILTIN_ASSETS } from './data/assets';

export interface Page {
  id: string;
  title: string;
  icon: string;
  help: string;
  desc: string;
  mount: (el: HTMLElement, arg?: string) => (() => void) | void;
}

import { homePage } from './pages/home';
import { viewerPage } from './pages/viewer';
import { playgroundPage } from './pages/playground';
import { rlPage } from './pages/rl';
import { editorPage } from './pages/editor';
import { urdfPage } from './pages/urdf';
import { cadPage } from './pages/cad';
import { libraryPage } from './pages/library';
import { toolsPage } from './pages/tools';
import { helpPage } from './pages/helpCenter';

export const PAGES: Page[] = [homePage, viewerPage, playgroundPage, rlPage, editorPage, urdfPage, cadPage, libraryPage, toolsPage, helpPage];

const app = document.getElementById('app')!;
let cleanup: (() => void) | void;
const main = h('main', { class: 'page-host' });
const projName = h('span', { class: 'proj-name', tip: '현재 워크스페이스(프로젝트) 이름 — 클릭해서 이름 변경' });

function buildShell() {
  const nav = h('nav', { class: 'sidebar' },
    h('div', { class: 'brand' }, h('div', { class: 'logo' }), h('div', null, h('b', null, 'MuJoCo'), ' Studio')),
    ...PAGES.map((p) => h('a', { href: `#/${p.id}`, id: `nav-${p.id}`, class: 'nav-item', tip: p.desc }, h('span', { class: 'nav-ic' }, p.icon), h('span', null, p.title))),
    h('div', { class: 'nav-foot' }, h('div', { class: 'mj-ver', id: 'mj-ver' }, 'MuJoCo 로딩 중…')));
  const top = h('header', { class: 'topbar' },
    h('div', { class: 'proj' }, h('span', { class: 'muted' }, '프로젝트'), projName),
    h('div', { class: 'grow' }),
    h('button', { class: 'btn', id: 'topbar-open', tip: 'MJCF/URDF/zip/메시 파일 열기 (파일을 창에 끌어다 놓아도 됩니다)', onclick: openDialog }, '📂 열기'),
    h('button', { class: 'btn', tip: '폴더 전체 열기 (메시 폴더가 있는 로봇 패키지 등)', onclick: openFolderDialog }, '🗂 폴더'),
    h('button', { class: 'btn', id: 'topbar-save', tip: '현재 프로젝트를 내 컬렉션(에셋 라이브러리)에 저장', onclick: saveToLibraryDialog }, '⭐ 저장'),
    h('button', { class: 'btn', id: 'topbar-export', tip: '현재 프로젝트를 모든 파일과 함께 zip으로 내보내기', onclick: exportZip }, '⬇ 내보내기'),
    h('button', { class: 'btn primary', id: 'topbar-help', tip: '현재 화면 도움말 (F1)', onclick: () => openHelp(currentHelp) }, '? 도움말'));
  projName.onclick = async () => {
    const { prompt } = await import('./ui/dom');
    const n = await prompt('프로젝트 이름', '이름', workspace.name);
    if (n) { workspace.name = n; workspace.emit('rename'); }
  };
  const drop = h('div', { class: 'drop-overlay' }, h('div', null, h('div', { class: 'big' }, '📥'), '여기에 놓으면 워크스페이스로 불러옵니다', h('div', { class: 'muted' }, 'MJCF(.xml) · URDF · zip · 폴더 · STL/OBJ · STEP/IGES')));
  app.append(nav, h('div', { class: 'right' }, top, main), drop);

  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { dragDepth++; drop.classList.add('show'); } });
  window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) drop.classList.remove('show'); });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0;
    drop.classList.remove('show');
    if ((e.target as HTMLElement).closest?.('[data-own-drop]')) return;
    if (!e.dataTransfer) return;
    const files = await readDataTransfer(e.dataTransfer);
    const cur = location.hash.replace(/^#\/?/, '').split('/')[0];
    await openFiles(files, { then: cur === 'home' || cur === '' || cur === 'library' || cur === 'help' || cur === 'tools' ? 'viewer' : undefined });
  });
}

let currentHelp = 'welcome';
function route() {
  const [id, ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  const page = PAGES.find((p) => p.id === id) ?? PAGES[0];
  for (const a of Array.from(document.querySelectorAll('.nav-item'))) a.classList.toggle('active', a.id === `nav-${page.id}`);
  try { cleanup?.(); } catch (e) { console.error(e); }
  clear(main);
  const host = h('div', { class: `page page-${page.id}` });
  main.appendChild(host);
  currentHelp = page.help;
  setPageHelp(page.help);
  document.title = `${page.title} · MuJoCo Studio`;
  try {
    cleanup = page.mount(host, rest.join('/') || undefined);
  } catch (e: any) {
    console.error(e);
    host.appendChild(h('div', { class: 'error-box' }, '페이지 오류: ' + (e?.message ?? e)));
  }
}

function updateProjName() { projName.textContent = workspace.hasModel ? workspace.name : '(비어 있음)'; }

async function boot() {
  buildShell();
  installTooltips();
  installHelp();
  const loading = h('div', { class: 'boot' }, h('div', { class: 'spinner' }), h('div', null, 'MuJoCo 물리 엔진(WebAssembly) 로딩 중…'));
  main.appendChild(loading);
  try {
    const mj = await getMujoco();
    document.getElementById('mj-ver')!.textContent = `MuJoCo ${mj.mj_versionString()} (WASM)`;
  } catch (e: any) {
    loading.replaceWith(h('div', { class: 'error-box' }, 'MuJoCo WASM 로딩 실패: ' + (e?.message ?? e), h('p', null, '최신 Chrome/Edge/Firefox에서 열어 주세요. 도움말: 문제 해결 문서를 참고하세요.')));
    return;
  }
  const restored = await workspace.restore();
  if (!restored) {
    const first = BUILTIN_ASSETS.find((a) => a.category === 'robot') ?? BUILTIN_ASSETS[0];
    if (first) workspace.loadXML(first.name, first.xml, 'asset:' + first.id);
  }
  updateProjName();
  workspace.on(updateProjName);
  window.addEventListener('hashchange', route);
  route();
  if (!localStorage.getItem('tourDone') && (location.hash === '' || location.hash === '#/' || location.hash === '#/home')) {
    setTimeout(() => {
      toast('처음이신가요? 홈 화면의 "가이드 투어"로 둘러보세요. 언제든 F1을 누르면 도움말이 열립니다.', 'info', 6000);
    }, 800);
  }
}

export { startTour };
boot();
