import type { Page } from '../main';
import { h, helpBtn } from '../ui/dom';
import { startTour, openHelp } from '../ui/help';
import { workspace } from '../core/workspace';
import { BUILTIN_ASSETS } from '../data/assets';
import { go, openDialog } from '../core/actions';

const TOOLS = [
  { id: 'viewer', icon: '🔍', title: '뷰어', text: '모델 구조(바디·관절·geom)를 트리로 살펴보고, 관절 슬라이더로 기구학을 확인합니다.', help: 'viewer' },
  { id: 'playground', icon: '🎮', title: '플레이그라운드', text: '실제 MuJoCo 물리로 시뮬레이션. 액추에이터 조작, 그래프, 컨트롤러 스크립트, 마우스로 끌기.', help: 'playground' },
  { id: 'editor', icon: '📝', title: 'MJCF 에디터', text: '3D에서 클릭·드래그로 편집(이동·회전·크기 기즈모) + 선택한 요소의 XML 위치 하이라이트 + 구조 트리 + 속성 패널.', help: 'editor' },
  { id: 'urdf', icon: '🔄', title: 'URDF → MJCF', text: 'ROS URDF와 메시를 MuJoCo 엔진의 공식 파서로 정확하게 MJCF로 변환합니다.', help: 'urdf' },
  { id: 'cad', icon: '📐', title: 'CAD 임포트', text: 'STEP/IGES/STL/OBJ 등 기구 도면을 불러와 링크·관절을 지정하고 MJCF를 생성합니다.', help: 'cad' },
  { id: 'library', icon: '📚', title: '에셋 라이브러리', text: '직접 제작한 내장 모델, 내 컬렉션, MuJoCo Menagerie 온라인 가져오기.', help: 'library' },
  { id: 'tools', icon: '🧰', title: '도구 모음', text: '관성 계산기, 회전 변환기, 단위 변환, 모델 분석기, 메시 분석기.', help: 'tools' },
  { id: 'help', icon: '❓', title: '도움말 센터', text: '모든 기능 설명, MuJoCo 핵심 개념, MJCF 레퍼런스, 문제 해결 가이드.', help: 'welcome' },
];

export const homePage: Page = {
  id: 'home', title: '홈', icon: '🏠', help: 'welcome', desc: '시작 화면 — 모든 도구 바로가기',
  mount(el) {
    const picks = ['arm-6dof-gripper', 'double-pendulum', 'cart-pole', 'quadruped', 'domino-chain', 'hfield-terrain'].map((id) => BUILTIN_ASSETS.find((a) => a.id === id)).filter(Boolean).slice(0, 6) as typeof BUILTIN_ASSETS;
    const samples = picks.length >= 3 ? picks : BUILTIN_ASSETS.slice(0, 6);
    el.append(
      h('div', { class: 'hero' },
        h('div', null,
          h('h1', null, 'MuJoCo Studio'),
          h('p', { class: 'lead' }, 'MuJoCo 모델링·변환·시뮬레이션을 위한 올인원 웹 도구. 설치 없이 브라우저에서 공식 MuJoCo 엔진(WebAssembly)이 그대로 동작합니다.'),
          h('div', { class: 'hero-btns' },
            h('button', { class: 'btn primary lg', onclick: () => startTour() }, '🧭 가이드 투어'),
            h('button', { class: 'btn lg', onclick: () => openHelp('quickstart') }, '⚡ 5분 빠른 시작'),
            h('button', { class: 'btn lg', onclick: openDialog }, '📂 모델 파일 열기'))),
        h('div', { class: 'hero-card' },
          h('div', { class: 'muted small' }, '현재 워크스페이스'),
          h('div', { class: 'hero-proj' }, workspace.hasModel ? workspace.name : '비어 있음'),
          h('div', { class: 'muted small' }, `${workspace.files.size}개 파일 · 메인: ${workspace.main}`),
          h('div', { class: 'row gap' },
            h('button', { class: 'btn', onclick: () => go('viewer') }, '뷰어'),
            h('button', { class: 'btn', onclick: () => go('playground') }, '시뮬레이션'),
            h('button', { class: 'btn', onclick: () => go('editor') }, '편집')))),
      h('h2', { class: 'sec-title' }, '도구', helpBtn('welcome')),
      h('div', { class: 'tool-grid' }, ...TOOLS.map((t) =>
        h('a', { class: 'tool-card', href: `#/${t.id}` },
          h('div', { class: 'tool-ic' }, t.icon),
          h('div', null, h('h3', null, t.title), h('p', null, t.text)),
          h('button', { class: 'help-btn corner', 'data-help': t.help, tip: `${t.title} 사용법`, onclick: (e: Event) => e.preventDefault() }, '?')))),
      h('h2', { class: 'sec-title' }, '바로 시뮬레이션해 보기'),
      h('div', { class: 'sample-row' }, ...samples.map((a) =>
        h('button', { class: 'sample', onclick: () => { workspace.loadXML(a.name, a.xml, 'asset:' + a.id); go('playground'); } },
          h('b', null, a.name), h('span', null, a.description)))),
      h('div', { class: 'tips' },
        h('div', { class: 'tip-card' }, '💡 ', h('b', null, '파일 끌어다 놓기'), ' — MJCF, URDF, zip, 폴더, STL/STEP 파일을 창 아무 곳에나 놓으면 알맞은 도구로 열립니다.'),
        h('div', { class: 'tip-card' }, '💡 ', h('b', null, 'F1 / ?'), ' — 어느 화면에서든 현재 기능의 도움말을 엽니다. 각 패널의 ', h('span', { class: 'help-btn inline' }, '?'), ' 버튼도 눌러보세요.'),
        h('div', { class: 'tip-card' }, '💡 ', h('b', null, '자동 저장'), ' — 워크스페이스는 브라우저에 자동 저장되어, 새로고침해도 유지됩니다.')),
    );
  },
};
