// Lightweight code editor: textarea over a highlighted <pre>, with line numbers.
import { h } from './dom';
import { highlightXML, highlightJS } from './markdown';
import { escapeHtml } from './dom';

export class CodeEditor {
  readonly el: HTMLElement;
  readonly ta: HTMLTextAreaElement;
  private pre: HTMLElement;
  private gutter: HTMLElement;
  private errLine = -1;
  private hl: HTMLElement;
  private hlTag: HTMLElement;
  private hlLines: [number, number, number] | null = null; // first, last, last line of start tag
  onChange?: (v: string) => void;
  onSave?: () => void;
  onCursor?: () => void;
  lang: 'xml' | 'js' | 'text' = 'xml';

  constructor(parent: HTMLElement, value = '', lang: 'xml' | 'js' | 'text' = 'xml') {
    this.lang = lang;
    this.gutter = h('div', { class: 'ce-gutter' });
    this.pre = h('pre', { class: 'ce-pre', 'aria-hidden': 'true' });
    this.ta = h('textarea', { class: 'ce-ta', spellcheck: false, autocapitalize: 'off', autocomplete: 'off', wrap: 'off' }) as HTMLTextAreaElement;
    this.ta.value = value;
    this.hl = h('div', { class: 'ce-hl' });
    this.hlTag = h('div', { class: 'ce-hl tag' });
    const scroller = h('div', { class: 'ce-scroll' }, this.hl, this.hlTag, this.pre, this.ta);
    this.el = h('div', { class: 'code-editor' }, this.gutter, scroller);
    parent.appendChild(this.el);
    this.ta.addEventListener('input', () => { this.render(); this.onChange?.(this.ta.value); });
    this.ta.addEventListener('scroll', () => this.sync());
    // 마우스 휠: Shift+휠 = 좌우 스크롤, 줄 번호 칸 위에서도 스크롤 (gutter 는 스크롤 영역이 아니라 휠이 바깥 패널로 새어 나감)
    const onWheel = (e: WheelEvent) => {
      const ta = this.ta, k = e.deltaMode === 1 ? 19 : e.deltaMode === 2 ? ta.clientHeight : 1;
      let dx = e.deltaX * k, dy = e.deltaY * k;
      if (e.shiftKey && !dx) { dx = dy; dy = 0; }
      const maxY = ta.scrollHeight - ta.clientHeight, maxX = ta.scrollWidth - ta.clientWidth;
      const canY = (dy < 0 && ta.scrollTop > 0) || (dy > 0 && ta.scrollTop < maxY);
      const canX = (dx < 0 && ta.scrollLeft > 0) || (dx > 0 && ta.scrollLeft < maxX);
      if (!canY && !canX) return;                       // 끝까지 갔으면 바깥 패널이 스크롤되게 둠
      e.preventDefault();
      ta.scrollTop += dy; ta.scrollLeft += dx;
    };
    this.gutter.addEventListener('wheel', onWheel, { passive: false });
    this.ta.addEventListener('wheel', onWheel, { passive: false });
    this.ta.addEventListener('keydown', (e) => this.key(e));
    this.ta.addEventListener('keyup', () => this.onCursor?.());
    this.ta.addEventListener('click', () => this.onCursor?.());
    this.render();
  }

  get value() { return this.ta.value; }
  set value(v: string) { if (v !== this.ta.value) { this.ta.value = v; this.render(); } }

  setLang(l: 'xml' | 'js' | 'text') { if (l !== this.lang) { this.lang = l; this.render(); } }
  setError(line: number) { this.errLine = line; this.renderGutter(); }

  get cursor() { return this.ta.selectionStart; }
  /** Replace the whole text but keep scroll position and (clamped) caret. */
  replaceKeep(v: string) {
    if (v === this.ta.value) return;
    const st = this.ta.scrollTop, sl = this.ta.scrollLeft, c = this.ta.selectionStart;
    this.ta.value = v;
    this.ta.setSelectionRange(Math.min(c, v.length), Math.min(c, v.length));
    this.render();
    this.ta.scrollTop = st; this.ta.scrollLeft = sl;
    this.sync();
  }

  private lineOf(off: number) { let n = 1; const v = this.ta.value; for (let i = v.indexOf('\n'); i >= 0 && i < off; i = v.indexOf('\n', i + 1)) n++; return n; }
  /** Highlight the source range [start,end) (an element); tagEnd marks the end of its start tag. */
  highlight(range: { start: number; end: number; tagEnd: number } | null, reveal = false) {
    if (!range) { this.hlLines = null; this.placeHl(); this.renderGutter(); return; }
    const a = this.lineOf(range.start), b = this.lineOf(Math.max(range.start, range.end - 1)), t = this.lineOf(Math.max(range.start, range.tagEnd - 1));
    this.hlLines = [a, b, t];
    this.placeHl();
    this.renderGutter();
    if (reveal) this.reveal(a, b);
  }
  private reveal(a: number, b: number) {
    const lh = 19, top = (a - 1) * lh, bot = b * lh + 12, vh = this.ta.clientHeight;
    const st = this.ta.scrollTop;
    if (top >= st + 4 && bot <= st + vh - 4) return;
    this.ta.scrollTop = Math.max(0, (bot - top < vh * 0.8) ? top - (vh - (bot - top)) / 2 : top - 30);
    this.sync();
  }
  private placeHl() {
    const L = this.hlLines;
    this.hl.style.display = this.hlTag.style.display = L ? '' : 'none';
    if (!L) return;
    const lh = 19, pad = 6;
    this.hl.style.top = `${pad + (L[0] - 1) * lh}px`;
    this.hl.style.height = `${(L[1] - L[0] + 1) * lh}px`;
    this.hlTag.style.top = `${pad + (L[0] - 1) * lh}px`;
    this.hlTag.style.height = `${(L[2] - L[0] + 1) * lh}px`;
  }

  private key(e: KeyboardEvent) {
    const ta = this.ta;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); this.onSave?.(); return; }
    if (e.key === 'Tab') {
      e.preventDefault();
      const s = ta.selectionStart, en = ta.selectionEnd, v = ta.value;
      if (s === en && !e.shiftKey) { this.insert('  '); return; }
      const ls = v.lastIndexOf('\n', s - 1) + 1;
      const block = v.slice(ls, en);
      const nb = e.shiftKey ? block.replace(/^ {1,2}/gm, '') : block.replace(/^/gm, '  ');
      ta.setRangeText(nb, ls, en, 'select');
      this.render(); this.onChange?.(ta.value);
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const s = ta.selectionStart, v = ta.value;
      const ls = v.lastIndexOf('\n', s - 1) + 1;
      const indent = /^\s*/.exec(v.slice(ls, s))![0];
      const prev = v.slice(ls, s).trim();
      const extra = /<[\w-]+[^/>]*>$/.test(prev) && !/<\//.test(prev) ? '  ' : '';
      this.insert('\n' + indent + extra);
    }
  }

  insert(text: string) {
    const ta = this.ta;
    ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
    this.render();
    this.onChange?.(ta.value);
    ta.focus();
  }

  /** Insert a multi-line snippet at the cursor with the current line's indentation. */
  insertSnippet(snippet: string) {
    const ta = this.ta, v = ta.value, s = ta.selectionStart;
    const ls = v.lastIndexOf('\n', s - 1) + 1;
    const indent = /^\s*/.exec(v.slice(ls))![0];
    const atLineStart = v.slice(ls, s).trim() === '';
    const lines = snippet.split('\n');
    const text = (atLineStart ? '' : '\n' + indent) + lines.map((l, i) => (i === 0 ? (atLineStart ? '' : '') + l : indent + l)).join('\n');
    if (atLineStart) ta.setRangeText(text, s, ta.selectionEnd, 'end');
    else ta.setRangeText(text, s, ta.selectionEnd, 'end');
    this.render();
    this.onChange?.(ta.value);
    ta.focus();
  }

  gotoLine(line: number) {
    const lines = this.ta.value.split('\n');
    let pos = 0;
    for (let i = 0; i < Math.min(line - 1, lines.length); i++) pos += lines[i].length + 1;
    this.ta.focus();
    this.ta.setSelectionRange(pos, pos + (lines[line - 1]?.length ?? 0));
    const lh = 19;
    this.ta.scrollTop = Math.max(0, (line - 5) * lh);
    this.sync();
  }

  /** Returns the tag name (and its parent tag) at the cursor. */
  tagAtCursor(): { tag: string; parent?: string } | null {
    const v = this.ta.value, s = this.ta.selectionStart;
    const open = v.lastIndexOf('<', s);
    if (open < 0) return null;
    const m = /^<\/?([\w:-]+)/.exec(v.slice(open, open + 60));
    if (!m) return null;
    // find parent: walk back through tags
    const stack: string[] = [];
    const re = /<(\/?)([\w:-]+)[^>]*?(\/?)>/g;
    const before = v.slice(0, open);
    let mm: RegExpExecArray | null;
    while ((mm = re.exec(before))) {
      if (mm[1]) stack.pop();
      else if (!mm[3] && !mm[0].startsWith('<?') && !mm[0].startsWith('<!')) stack.push(mm[2]);
    }
    return { tag: m[1], parent: stack[stack.length - 1] };
  }

  private render() {
    const v = this.ta.value;
    this.pre.innerHTML = (this.lang === 'xml' ? highlightXML(v) : this.lang === 'js' ? highlightJS(v) : escapeHtml(v)) + '\n';
    if (this.hlLines && this.hlLines[1] > v.split('\n').length) this.hlLines = null;
    this.renderGutter();
    this.sync();
  }
  private renderGutter() {
    const n = this.ta.value.split('\n').length;
    let s = '';
    const L = this.hlLines;
    for (let i = 1; i <= n; i++) s += i === this.errLine ? `<div class="err">${i}</div>` : L && i >= L[0] && i <= L[1] ? `<div class="hl">${i}</div>` : `<div>${i}</div>`;
    this.gutter.innerHTML = s;
  }
  private sync() {
    this.pre.style.transform = `translate(${-this.ta.scrollLeft}px, ${-this.ta.scrollTop}px)`;
    this.gutter.style.transform = `translateY(${-this.ta.scrollTop}px)`;
    this.hl.style.transform = this.hlTag.style.transform = `translateY(${-this.ta.scrollTop}px)`;
  }
}

/** Pretty-print XML (keeps comments). */
export function formatXML(xml: string): string {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('XML 구문 오류가 있어 포맷할 수 없습니다');
  const out: string[] = [];
  const decl = /^\s*<\?xml[^>]*\?>/.exec(xml)?.[0];
  if (decl) out.push(decl.trim());
  const walk = (n: Node, depth: number) => {
    const ind = '  '.repeat(depth);
    if (n.nodeType === 8) { out.push(`${ind}<!--${n.nodeValue}-->`); return; }
    if (n.nodeType === 3) { const t = n.nodeValue!.trim(); if (t) out.push(ind + escapeHtml(t)); return; }
    if (n.nodeType !== 1) return;
    const el = n as Element;
    const attrs = Array.from(el.attributes).map((a) => ` ${a.name}="${a.value.replace(/"/g, '&quot;')}"`).join('');
    const kids = Array.from(el.childNodes).filter((c) => c.nodeType === 1 || c.nodeType === 8 || (c.nodeType === 3 && c.nodeValue!.trim()));
    if (!kids.length) out.push(`${ind}<${el.tagName}${attrs}/>`);
    else if (kids.length === 1 && kids[0].nodeType === 3) out.push(`${ind}<${el.tagName}${attrs}>${escapeHtml(kids[0].nodeValue!.trim())}</${el.tagName}>`);
    else {
      out.push(`${ind}<${el.tagName}${attrs}>`);
      for (const k of kids) walk(k, depth + 1);
      out.push(`${ind}</${el.tagName}>`);
    }
  };
  for (const c of Array.from(doc.childNodes)) walk(c, 0);
  return out.join('\n') + '\n';
}
