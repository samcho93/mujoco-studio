// Minimal markdown renderer for help docs (headings, lists, code, tables, tips, links).
import { escapeHtml } from './dom';

function inline(s: string): string {
  let out = escapeHtml(s);
  const codes: string[] = [];
  out = out.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  out = out.replace(/\[([^\]]+)\]\(#doc:([\w-]+)\)/g, '<a href="#" data-doc="$2">$1</a>');
  out = out.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1 ↗</a>');
  out = out.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[+i]}</code>`);
  return out;
}

export function highlightXML(src: string): string {
  // single pass so inserted markup is never re-matched
  const re = /(<!--[\s\S]*?-->)|(<\/?)([\w:.-]+)|([\w:.-]+)(=)("[^"]*"|'[^']*')/g;
  let out = '';
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    out += escapeHtml(src.slice(last, m.index));
    if (m[1]) out += `<span class="x-com">${escapeHtml(m[1])}</span>`;
    else if (m[2]) out += `${escapeHtml(m[2])}<span class="x-tag">${m[3]}</span>`;
    else out += `<span class="x-attr">${m[4]}</span>=<span class="x-str">${escapeHtml(m[6])}</span>`;
    last = re.lastIndex;
  }
  return out + escapeHtml(src.slice(last));
}

const JS_KW = new Set(['function', 'const', 'let', 'var', 'return', 'if', 'else', 'for', 'while', 'do', 'of', 'in', 'new', 'break', 'continue', 'switch', 'case', 'default', 'true', 'false', 'null', 'undefined', 'typeof', 'this', 'try', 'catch', 'throw']);
/** 간단한 JS 구문 강조: 주석·문자열·키워드·숫자 (토큰 단위라 HTML 엔티티를 깨뜨리지 않음) */
export function highlightJS(src: string): string {
  const re = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\\n])*'?|"(?:\\.|[^"\\\n])*"?|`(?:\\.|[^`\\])*`?)|\b(\d+\.?\d*(?:e-?\d+)?)\b|\b([A-Za-z_$][\w$]*)\b/g;
  let out = '', last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    out += escapeHtml(src.slice(last, m.index));
    const t = escapeHtml(m[0]);
    if (m[1]) out += `<span class="x-com">${t}</span>`;
    else if (m[2]) out += `<span class="x-str">${t}</span>`;
    else if (m[3]) out += `<span class="x-num">${t}</span>`;
    else if (JS_KW.has(m[4])) out += `<span class="x-tag">${t}</span>`;
    else if (m[4] === 'sim' || m[4] === 'Math') out += `<span class="x-attr">${t}</span>`;
    else out += t;
    last = re.lastIndex;
  }
  return out + escapeHtml(src.slice(last));
}

export function renderMarkdown(md: string): string {
  const lines = md.replace(/\r/g, '').split('\n');
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      const lang = line.slice(3).trim();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++;
      const code = buf.join('\n');
      const html = lang === 'xml' ? highlightXML(code) : lang === 'js' || lang === 'javascript' ? highlightJS(code) : escapeHtml(code);
      out.push(`<div class="code-block"><button class="copy-btn" data-copy>복사</button><pre><code class="lang-${lang}">${html}</code></pre></div>`);
      continue;
    }
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
      const lvl = m[1].length + 1;
      out.push(`<h${lvl}>${inline(m[2])}</h${lvl}>`);
      i++;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      const text = buf.join(' ');
      const kind = text.startsWith('⚠️') ? 'warn' : text.startsWith('ℹ️') ? 'info' : 'tip';
      out.push(`<div class="callout ${kind}">${inline(text)}</div>`);
      continue;
    }
    if (/^\|/.test(line)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\|/.test(lines[i])) {
        const r = lines[i++].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        if (r.every((c) => /^:?-{2,}:?$/.test(c))) continue;
        rows.push(r);
      }
      const [head, ...body] = rows;
      out.push(`<table class="md-table"><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) buf.push(lines[i++].replace(/^\s*[-*]\s+/, ''));
      out.push(`<ul>${buf.map((b) => `<li>${inline(b)}</li>`).join('')}</ul>`);
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) buf.push(lines[i++].replace(/^\s*\d+\.\s+/, ''));
      out.push(`<ol>${buf.map((b) => `<li>${inline(b)}</li>`).join('')}</ol>`);
      continue;
    }
    if (line.trim() === '') { i++; continue; }
    const buf: string[] = [];
    while (i < lines.length && lines[i].trim() !== '' && !/^(#{1,3}\s|```|>|\||\s*[-*]\s|\s*\d+\.\s)/.test(lines[i])) buf.push(lines[i++]);
    out.push(`<p>${inline(buf.join(' '))}</p>`);
  }
  return out.join('\n');
}
