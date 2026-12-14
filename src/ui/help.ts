// Help system: contextual drawer, doc rendering, guided tour.
import { HELP_DOCS, HELP_CATEGORIES, TOUR_STEPS, HelpDoc } from '../data/helpDocs';
import { h, clear, toast } from './dom';
import { renderMarkdown } from './markdown';

const byId = new Map(HELP_DOCS.map((d) => [d.id, d]));
export const getDoc = (id: string) => byId.get(id);
export const allDocs = () => HELP_DOCS;
export const categories = () => HELP_CATEGORIES;

let drawer: HTMLElement;
let drawerBody: HTMLElement;
let drawerTitle: HTMLElement;
const history: string[] = [];
let currentPageHelp = 'welcome';

export function setPageHelp(id: string) { currentPageHelp = id; }

export function installHelp() {
  drawerTitle = h('h3', null, '도움말');
  drawerBody = h('div', { class: 'help-body' });
  const back = h('button', { class: 'icon-btn', tip: '이전 문서', onclick: () => { history.pop(); const p = history.pop(); if (p) openHelp(p); } }, '←');
  drawer = h('aside', { class: 'help-drawer' },
    h('div', { class: 'help-head' }, back, drawerTitle,
      h('button', { class: 'icon-btn', tip: '도움말 센터에서 열기', onclick: () => { const id = history[history.length - 1]; location.hash = `#/help/${id ?? ''}`; closeHelp(); } }, '⤢'),
      h('button', { class: 'icon-btn', tip: '닫기 (Esc)', onclick: closeHelp }, '✕')),
    h('input', { class: 'input help-search', placeholder: '도움말 검색…', oninput: (e: any) => renderSearch(e.target.value) }),
    drawerBody);
  document.body.appendChild(drawer);

  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const hb = t.closest('[data-help]') as HTMLElement | null;
    if (hb && hb.tagName === 'BUTTON') { e.preventDefault(); openHelp(hb.dataset.help!); return; }
    const dl = t.closest('a[data-doc]') as HTMLElement | null;
    if (dl) {
      e.preventDefault();
      if (dl.closest('.help-page')) location.hash = `#/help/${dl.dataset.doc}`;
      else openHelp(dl.dataset.doc!);
      return;
    }
    const cp = t.closest('[data-copy]') as HTMLElement | null;
    if (cp) {
      const code = cp.parentElement?.querySelector('code')?.textContent ?? '';
      navigator.clipboard?.writeText(code).then(() => toast('복사했습니다', 'ok', 1200));
    }
  });
  document.addEventListener('keydown', (e) => {
    const tag = (e.target as HTMLElement).tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement).isContentEditable;
    if (e.key === 'F1' || (e.key === '?' && !typing)) { e.preventDefault(); toggleHelp(); }
    else if (e.key === 'Escape' && drawer.classList.contains('open')) closeHelp();
  });
}

export function docHTML(d: HelpDoc) {
  const rel = (d.related ?? []).map((r) => byId.get(r)).filter(Boolean) as HelpDoc[];
  return h('div', { class: 'doc' },
    h('div', { class: 'doc-cat' }, HELP_CATEGORIES.find((c) => c.id === d.category)?.label ?? ''),
    h('h1', null, d.title),
    h('p', { class: 'doc-summary' }, d.summary),
    h('div', { class: 'md', html: renderMarkdown(d.body) }),
    rel.length ? h('div', { class: 'doc-related' }, h('h4', null, '관련 문서'),
      ...rel.map((r) => h('a', { href: '#', 'data-doc': r.id, class: 'chip' }, r.title))) : null,
  );
}

export function openHelp(id: string) {
  const d = byId.get(id) ?? byId.get('welcome');
  if (!d) { toast('도움말 문서를 찾을 수 없습니다: ' + id, 'warn'); return; }
  history.push(d.id);
  drawerTitle.textContent = d.title;
  clear(drawerBody).appendChild(docHTML(d));
  drawerBody.scrollTop = 0;
  drawer.classList.add('open');
}
export function closeHelp() { drawer.classList.remove('open'); }
export function toggleHelp() { if (drawer.classList.contains('open')) closeHelp(); else openHelp(currentPageHelp); }

export function searchDocs(q: string): HelpDoc[] {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const scored = HELP_DOCS.map((d) => {
    const title = d.title.toLowerCase(), sum = d.summary.toLowerCase(), body = d.body.toLowerCase(), kw = (d.keywords ?? []).join(' ').toLowerCase();
    let s = 0;
    for (const t of terms) {
      if (title.includes(t)) s += 10;
      if (kw.includes(t)) s += 6;
      if (sum.includes(t)) s += 4;
      if (body.includes(t)) s += 1 + Math.min(5, body.split(t).length - 1) * 0.3;
      else if (!title.includes(t) && !kw.includes(t) && !sum.includes(t)) s -= 100;
    }
    return { d, s };
  }).filter((x) => x.s > 0);
  return scored.sort((a, b) => b.s - a.s).map((x) => x.d);
}

function renderSearch(q: string) {
  if (!q.trim()) { const id = history[history.length - 1]; if (id) { const d = byId.get(id)!; clear(drawerBody).appendChild(docHTML(d)); } return; }
  const res = searchDocs(q);
  clear(drawerBody).appendChild(h('div', { class: 'search-results' },
    res.length ? res.map((d) => h('a', { href: '#', 'data-doc': d.id, class: 'search-hit' }, h('strong', null, d.title), h('span', null, d.summary)))
      : h('p', { class: 'muted' }, '검색 결과가 없습니다.')));
}

// ---------------- guided tour ----------------
export function startTour() {
  let i = 0;
  const overlay = h('div', { class: 'tour-overlay' });
  const hole = h('div', { class: 'tour-hole' });
  const card = h('div', { class: 'tour-card' });
  overlay.append(hole, card);
  document.body.appendChild(overlay);
  const end = () => { overlay.remove(); localStorage.setItem('tourDone', '1'); };
  const show = () => {
    const s = TOUR_STEPS[i];
    const t = document.querySelector(s.target) as HTMLElement | null;
    const r = t?.getBoundingClientRect() ?? new DOMRect(innerWidth / 2 - 100, innerHeight / 2 - 30, 200, 60);
    Object.assign(hole.style, { left: r.left - 6 + 'px', top: r.top - 6 + 'px', width: r.width + 12 + 'px', height: r.height + 12 + 'px' });
    clear(card).append(
      h('div', { class: 'tour-step' }, `${i + 1} / ${TOUR_STEPS.length}`),
      h('h4', null, s.title), h('p', null, s.text),
      h('div', { class: 'tour-btns' },
        h('button', { class: 'btn ghost', onclick: end }, '건너뛰기'),
        i > 0 ? h('button', { class: 'btn', onclick: () => { i--; show(); } }, '이전') : null,
        h('button', { class: 'btn primary', onclick: () => { if (i < TOUR_STEPS.length - 1) { i++; show(); } else end(); } }, i < TOUR_STEPS.length - 1 ? '다음' : '완료')));
    const cw = 320;
    let x = r.right + 16, y = r.top;
    if (x + cw > innerWidth - 10) { x = Math.max(10, r.left); y = r.bottom + 16; }
    y = Math.min(y, innerHeight - 220);
    Object.assign(card.style, { left: x + 'px', top: y + 'px' });
  };
  show();
}
