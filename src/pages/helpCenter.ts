import type { Page } from '../main';
import { h, clear, add } from '../ui/dom';
import { allDocs, categories, docHTML, getDoc, searchDocs, startTour } from '../ui/help';
import { MJCF_ELEMENTS } from '../data/mjcfRef';
import { highlightXML } from '../ui/markdown';

export const helpPage: Page = {
  id: 'help', title: '도움말', icon: '❓', help: 'welcome', desc: '도움말 센터 — 모든 기능 설명과 MuJoCo 가이드',
  mount(el, arg) {
    const nav = h('div', { class: 'help-nav' });
    const content = h('div', { class: 'help-content help-page' });
    const search = h('input', { class: 'input', placeholder: '🔍 도움말 검색 (예: 관성, URDF, 폭발, 단축키)', style: 'width:100%' }) as HTMLInputElement;
    el.append(h('div', { class: 'help-layout' }, h('div', { class: 'side left wide' }, search,
      h('button', { class: 'btn small', style: 'margin:8px 0', onclick: () => startTour() }, '🧭 가이드 투어 다시 보기'), nav), content));

    let cur = arg || 'welcome';
    const renderNav = () => {
      clear(nav);
      for (const c of categories()) {
        nav.appendChild(h('div', { class: 'help-cat' }, `${c.icon} ${c.label}`));
        for (const d of allDocs().filter((x) => x.category === c.id)) nav.appendChild(h('a', { href: `#/help/${d.id}`, class: 'help-link' + (d.id === cur ? ' active' : '') }, d.title));
        if (c.id === 'mjcf') nav.appendChild(h('a', { href: '#/help/mjcf-elements', class: 'help-link' + (cur === 'mjcf-elements' ? ' active' : '') }, 'MJCF 요소 사전 (전체)'));
      }
    };
    const show = (id: string) => {
      cur = id;
      renderNav();
      clear(content);
      if (id === 'mjcf-elements') { content.appendChild(elementDict()); return; }
      const d = getDoc(id) ?? getDoc('welcome')!;
      content.appendChild(docHTML(d));
      content.scrollTop = 0;
    };
    search.oninput = () => {
      const q = search.value.trim();
      if (!q) { show(cur); return; }
      const res = searchDocs(q);
      const els = MJCF_ELEMENTS.filter((e) => e.name.includes(q.toLowerCase()) || e.desc.includes(q));
      add(clear(content), h("h2", null, `"${q}" 검색 결과`),
        ...res.map((d) => h('a', { href: `#/help/${d.id}`, class: 'search-hit' }, h('strong', null, d.title), h('span', null, d.summary))),
        els.length ? h('h3', null, 'MJCF 요소') : null,
        ...els.slice(0, 20).map((e) => h('a', { href: `#/help/mjcf-elements`, class: 'search-hit', onclick: () => setTimeout(() => document.getElementById('el-' + e.name + '-' + e.parents[0])?.scrollIntoView(), 50) }, h('strong', null, `<${e.name}>`), h('span', null, e.desc))),
        !res.length && !els.length ? h('p', { class: 'muted' }, '결과가 없습니다. 다른 단어로 검색해 보세요.') : null);
    };
    show(cur);
  },
};

function elementDict() {
  const box = h('div', { class: 'doc' }, h('div', { class: 'doc-cat' }, 'MJCF 레퍼런스'), h('h1', null, 'MJCF 요소 사전'),
    h('p', { class: 'doc-summary' }, `MuJoCo XML(MJCF)의 주요 요소 ${MJCF_ELEMENTS.length}개와 속성 설명입니다. MJCF 에디터에서는 커서 위치의 요소 설명이 자동으로 표시됩니다.`));
  const toc = h('div', { class: 'chips' });
  box.appendChild(toc);
  for (const e of MJCF_ELEMENTS) {
    const id = 'el-' + e.name + '-' + (e.parents[0] ?? '');
    toc.appendChild(h('a', { class: 'chip', href: '#', onclick: (ev: Event) => { ev.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }); } }, e.name));
    box.appendChild(h('section', { class: 'el-sec', id },
      h('h3', null, h('code', null, `<${e.name}>`), h('span', { class: 'muted small' }, e.parents.length ? '  부모: ' + e.parents.join(', ') : ''), e.docUrl ? h('a', { href: e.docUrl, target: '_blank', class: 'small', style: 'margin-left:8px' }, '공식 문서 ↗') : null),
      h('p', null, e.desc),
      e.attrs.length ? h('table', { class: 'md-table' }, h('thead', null, h('tr', null, h('th', null, '속성'), h('th', null, '형식'), h('th', null, '기본값'), h('th', null, '설명'))),
        h('tbody', null, ...e.attrs.map((a) => h('tr', null, h('td', null, h('code', null, a.name)), h('td', null, a.type), h('td', null, a.default ?? ''), h('td', null, a.desc, a.values ? h('div', { class: 'small muted' }, a.values.join(' | ')) : null))))) : null,
      e.snippet ? h('div', { class: 'code-block' }, h('button', { class: 'copy-btn', 'data-copy': '' }, '복사'), h('pre', null, h('code', { html: highlightXML(e.snippet) }))) : null));
  }
  return box;
}
