// Tiny DOM helpers, toasts, modals and tooltips.
type Child = Node | string | number | null | undefined | false | Child[];
type Props = Record<string, any> & { class?: string; style?: string | Partial<CSSStyleDeclaration>; tip?: string; help?: string };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K];
export function h(tag: string, props?: Props | null, ...children: Child[]): HTMLElement;
export function h(tag: string, props: Props | null = null, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') {
        if (typeof v === 'string') el.setAttribute('style', v);
        else Object.assign(el.style, v);
      } else if (k === 'tip') el.dataset.tip = v;
      else if (k === 'help') el.dataset.help = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k in el && typeof v !== 'string') (el as any)[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el: HTMLElement, children: Child[]) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }
}

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T | null;
export const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => Array.from(root.querySelectorAll(sel)) as T[];

export function clear(el: HTMLElement) { while (el.firstChild) el.firstChild.remove(); return el; }

// ---------- toast ----------
let toastHost: HTMLElement | null = null;
export function toast(msg: string, kind: 'info' | 'ok' | 'warn' | 'error' = 'info', ms = 3200) {
  if (!toastHost) { toastHost = h('div', { class: 'toasts' }); document.body.appendChild(toastHost); }
  const t = h('div', { class: `toast ${kind}` }, msg);
  toastHost.appendChild(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
}

// ---------- modal ----------
export function modal(opts: { title: string; body: Node | string; actions?: { label: string; primary?: boolean; danger?: boolean; onClick?: () => boolean | void | Promise<boolean | void> }[]; wide?: boolean; help?: string }) {
  const back = h('div', { class: 'modal-back' });
  const close = () => back.remove();
  const body = typeof opts.body === 'string' ? h('div', { html: opts.body }) : opts.body;
  const box = h('div', { class: 'modal' + (opts.wide ? ' wide' : '') },
    h('div', { class: 'modal-head' }, h('h3', null, opts.title),
      opts.help ? helpBtn(opts.help) : null,
      h('button', { class: 'icon-btn', onclick: close, tip: '닫기' }, '✕')),
    h('div', { class: 'modal-body' }, body),
    h('div', { class: 'modal-foot' }, ...(opts.actions ?? [{ label: '닫기' }]).map((a) =>
      h('button', {
        class: 'btn' + (a.primary ? ' primary' : '') + (a.danger ? ' danger' : ''),
        onclick: async () => { const r = await a.onClick?.(); if (r !== false) close(); },
      }, a.label))),
  );
  back.appendChild(box);
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  document.body.appendChild(back);
  return { close, box };
}

export function prompt(title: string, label: string, value = ''): Promise<string | null> {
  return new Promise((resolve) => {
    const inp = h('input', { class: 'input', value, style: 'width:100%' }) as HTMLInputElement;
    let done = false;
    const m = modal({
      title,
      body: h('div', null, h('label', { class: 'lbl' }, label), inp),
      actions: [
        { label: '취소', onClick: () => { done = true; resolve(null); } },
        { label: '확인', primary: true, onClick: () => { done = true; resolve(inp.value); } },
      ],
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { done = true; resolve(inp.value); m.close(); } });
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
    const obs = new MutationObserver(() => { if (!document.body.contains(m.box)) { obs.disconnect(); if (!done) resolve(null); } });
    obs.observe(document.body, { childList: true });
  });
}

export function confirmDlg(title: string, text: string, okLabel = '확인', danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    modal({ title, body: h('p', null, text), actions: [
      { label: '취소', onClick: () => resolve(false) },
      { label: okLabel, primary: !danger, danger, onClick: () => resolve(true) },
    ] });
  });
}

// ---------- help button (wired by help.ts via event) ----------
export function helpBtn(docId: string, label = '?') {
  return h('button', { class: 'help-btn', 'data-help': docId, tip: '이 기능에 대한 도움말 보기' }, label);
}

// ---------- tooltips ----------
export function installTooltips() {
  const tip = h('div', { class: 'tooltip' });
  document.body.appendChild(tip);
  let cur: HTMLElement | null = null;
  let timer: any = null;
  const hide = () => { tip.classList.remove('show'); cur = null; clearTimeout(timer); };
  document.addEventListener('mouseover', (e) => {
    const t = (e.target as HTMLElement).closest?.('[data-tip]') as HTMLElement | null;
    if (t === cur) return;
    hide();
    if (!t) return;
    cur = t;
    timer = setTimeout(() => {
      if (!cur) return;
      tip.textContent = cur.dataset.tip!;
      const r = cur.getBoundingClientRect();
      tip.classList.add('show');
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      let x = r.left + r.width / 2 - tw / 2;
      let y = r.bottom + 8;
      if (y + th > innerHeight - 4) y = r.top - th - 8;
      x = Math.max(6, Math.min(innerWidth - tw - 6, x));
      tip.style.left = x + 'px';
      tip.style.top = y + 'px';
    }, 380);
  });
  document.addEventListener('mousedown', hide);
  document.addEventListener('scroll', hide, true);
}

// ---------- form controls ----------
export function field(label: string, input: HTMLElement, tip?: string) {
  return h('label', { class: 'field', tip }, h('span', null, label), input);
}
export function num(value: number, onChange: (v: number) => void, opts: { step?: number; min?: number; max?: number; width?: string } = {}) {
  const i = h('input', { type: 'number', class: 'input num', value: String(value), step: String(opts.step ?? 'any') }) as HTMLInputElement;
  if (opts.min !== undefined) i.min = String(opts.min);
  if (opts.max !== undefined) i.max = String(opts.max);
  if (opts.width) i.style.width = opts.width;
  i.addEventListener('change', () => { const v = parseFloat(i.value); if (!isNaN(v)) onChange(v); });
  return i;
}
export function select<T extends string>(options: { value: T; label: string }[], value: T, onChange: (v: T) => void) {
  const s = h('select', { class: 'input' }, ...options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label))) as HTMLSelectElement;
  s.addEventListener('change', () => onChange(s.value as T));
  return s;
}
export function checkbox(label: string, checked: boolean, onChange: (v: boolean) => void, tip?: string) {
  const c = h('input', { type: 'checkbox', checked }) as HTMLInputElement;
  c.addEventListener('change', () => onChange(c.checked));
  return h('label', { class: 'check', tip }, c, h('span', null, label));
}

export function panel(title: string, helpId: string | null, ...body: Child[]) {
  return h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h4', null, title), helpId ? helpBtn(helpId) : null),
    h('div', { class: 'panel-body' }, ...body));
}

export function fmt(v: number, d = 3) {
  if (!isFinite(v)) return String(v);
  if (Math.abs(v) >= 1e4 || (Math.abs(v) < 1e-3 && v !== 0)) return v.toExponential(2);
  return v.toFixed(d);
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

/** Append children (null/false-safe). */
export function add<T extends HTMLElement>(el: T, ...children: Child[]): T { append(el, children); return el; }

/** 분할 막대 드래그: 포인터 이동량(dx, dy)을 넘겨 줌 */
export function dragSplit(handle: HTMLElement, onMove: (dx: number, dy: number) => void, onEnd: () => void) {
  handle.onpointerdown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    let x = e.clientX, y = e.clientY;
    const mv = (ev: PointerEvent) => { onMove(ev.clientX - x, ev.clientY - y); x = ev.clientX; y = ev.clientY; };
    const up = () => { handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); onEnd(); };
    handle.addEventListener('pointermove', mv);
    handle.addEventListener('pointerup', up);
  };
}
