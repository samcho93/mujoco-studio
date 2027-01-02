// MJCF 에디터 🤖 AI 창: Claude 답의 수정 블록을 읽어 지금 파일에 적용한다.
//
// 답 형식 (둘 중 하나)
//   ```mjcf-edit                 찾아 바꾸기 블록 여러 개 (앞에서부터 차례로 적용)
//   <<<<<<< FIND
//   (지금 파일에 정확히 한 번 나오는 원문)
//   =======
//   (바꿀 내용 — 비우면 지움)
//   >>>>>>> REPLACE
//   ```
//   ```xml                       파일 전체를 새로 씀
//   <mujoco> … </mujoco>
//   ```

export interface AiEdit { find: string; replace: string }
export type AiBlock = { kind: 'edits'; edits: AiEdit[] } | { kind: 'full'; text: string };

const FENCE = /```([\w-]*)[^\n]*\n([\s\S]*?)```/g;
const PAIR = /<{5,9} ?FIND[^\n]*\n([\s\S]*?)\n?={5,9}[^\n]*\n([\s\S]*?)\n?>{5,9} ?REPLACE/g;

/** 답에서 적용할 블록을 꺼내 문자열로 돌려준다 (mjcf-edit 블록들을 모두 모으고, 없으면 마지막 xml 블록) */
export function extractAiBlock(answer: string): string | null {
  const edits: string[] = []; let xml: string | null = null;
  let m: RegExpExecArray | null;
  FENCE.lastIndex = 0;
  while ((m = FENCE.exec(answer))) {
    const l = m[1].toLowerCase();
    if (l === 'mjcf-edit' || l === 'edit' || (/<{5,9} ?FIND/.test(m[2]) && />{5,9} ?REPLACE/.test(m[2]))) edits.push(m[2]);
    else if (l === 'xml' || l === 'mjcf' || (!l && /^\s*<(\?xml|mujoco)/.test(m[2]))) xml = m[2];
  }
  if (edits.length) return '@edits\n' + edits.join('\n');
  if (xml != null) return '@full\n' + xml;
  return null;
}

export function parseAiBlock(block: string): AiBlock | { error: string } {
  if (block.startsWith('@full\n')) {
    const text = block.slice(6);
    if (!/<mujoco[\s>]/.test(text)) return { error: '새 파일 전체에 <mujoco> 요소가 없습니다' };
    return { kind: 'full', text };
  }
  const body = block.replace(/^@edits\n/, '').replace(/\r\n/g, '\n');
  const edits: AiEdit[] = [];
  let m: RegExpExecArray | null;
  PAIR.lastIndex = 0;
  while ((m = PAIR.exec(body))) edits.push({ find: m[1], replace: m[2] });
  if (!edits.length) return { error: '수정 블록(<<<<<<< FIND … ======= … >>>>>>> REPLACE)을 찾지 못했습니다' };
  return { kind: 'edits', edits };
}

const norm = (l: string) => l.trim();

/** find 를 text 에서 찾는다: 정확히 일치 → 줄마다 앞뒤 공백을 무시하고 일치. 한 번만 나와야 한다 */
function locate(text: string, find: string): { start: number; end: number; indentFix?: string } | { error: string } {
  const exact = text.split(find).length - 1;
  if (exact === 1) { const s = text.indexOf(find); return { start: s, end: s + find.length }; }
  if (exact > 1) return { error: `${exact}번 나옵니다 — 앞뒤 줄을 더 넣어 한 곳만 가리키게 해야 합니다` };
  // 들여쓰기·끝 공백이 달라도 줄 단위로 찾기
  const fl = find.split('\n').map(norm);
  while (fl.length && !fl[0]) fl.shift();
  while (fl.length && !fl[fl.length - 1]) fl.pop();
  if (!fl.length) return { error: '찾을 내용이 비어 있습니다' };
  const lines = text.split('\n');
  const offs: number[] = []; let o = 0;
  for (const l of lines) { offs.push(o); o += l.length + 1; }
  const hits: number[] = [];
  for (let i = 0; i + fl.length <= lines.length; i++) {
    let ok = true;
    for (let k = 0; k < fl.length; k++) if (norm(lines[i + k]) !== fl[k]) { ok = false; break; }
    if (ok) hits.push(i);
  }
  if (hits.length === 1) {
    const i = hits[0], j = i + fl.length - 1;
    return { start: offs[i], end: offs[j] + lines[j].length, indentFix: /^[ \t]*/.exec(lines[i])![0] };
  }
  if (hits.length > 1) return { error: `${hits.length}번 나옵니다 — 앞뒤 줄을 더 넣어 한 곳만 가리키게 해야 합니다` };
  return { error: '지금 파일에서 찾지 못했습니다' };
}

/** 줄 단위로 찾았을 때: 바꿀 내용의 들여쓰기를 원래 위치에 맞춘다 */
function reindent(rep: string, indent: string): string {
  const ls = rep.split('\n');
  while (ls.length && !ls[0].trim()) ls.shift();
  while (ls.length && !ls[ls.length - 1].trim()) ls.pop();
  if (!ls.length) return '';
  const base = /^[ \t]*/.exec(ls[0])![0];
  return ls.map((l, i) => (l.startsWith(base) ? indent + l.slice(base.length) : (i === 0 ? indent : '') + l)).join('\n');
}

/** 블록을 text 에 적용. 실패하면 어느 수정이 왜 안 되는지 알려 준다 */
export function applyAiBlock(text: string, block: string): { text: string; count: number } | { error: string } {
  const b = parseAiBlock(block);
  if ('error' in b) return b;
  if (b.kind === 'full') return { text: text.includes('\r\n') ? b.text.replace(/\r?\n/g, '\r\n') : b.text, count: 1 };
  const crlf = text.includes('\r\n');
  let t = crlf ? text.replace(/\r\n/g, '\n') : text;
  for (let i = 0; i < b.edits.length; i++) {
    const e = b.edits[i];
    const at = locate(t, e.find);
    if ('error' in at) {
      const head = e.find.trim().split('\n')[0].slice(0, 80);
      return { error: `수정 ${i + 1}/${b.edits.length}의 FIND 내용(${head}…)이 ${at.error}` };
    }
    const rep = at.indentFix != null ? reindent(e.replace, at.indentFix) : e.replace;
    let end = at.end;
    // 줄 전체를 지우면 남는 빈 줄도 지움
    if (!rep.trim() && (at.start === 0 || t[at.start - 1] === '\n') && t[end] === '\n') end++;
    t = t.slice(0, at.start) + rep + t.slice(end);
  }
  return { text: crlf ? t.replace(/\n/g, '\r\n') : t, count: b.edits.length };
}

export interface DiffLine { op: ' ' | '+' | '-'; text: string; a?: number; b?: number }

/** 줄 단위 차이 (공통 앞뒤는 잘라 내고 가운데만 LCS) */
export function lineDiff(a: string, b: string): DiffLine[] {
  const A = a.replace(/\r\n/g, '\n').split('\n'), B = b.replace(/\r\n/g, '\n').split('\n');
  let p = 0; while (p < A.length && p < B.length && A[p] === B[p]) p++;
  let s = 0; while (s < A.length - p && s < B.length - p && A[A.length - 1 - s] === B[B.length - 1 - s]) s++;
  const a2 = A.slice(p, A.length - s), b2 = B.slice(p, B.length - s);
  const out: DiffLine[] = [];
  for (let i = 0; i < p; i++) out.push({ op: ' ', text: A[i], a: i + 1, b: i + 1 });
  const n = a2.length, m = b2.length;
  if (n * m > 4e6) {                                   // 너무 크면 통째로 빼고 넣은 것으로
    a2.forEach((t, i) => out.push({ op: '-', text: t, a: p + i + 1 }));
    b2.forEach((t, j) => out.push({ op: '+', text: t, b: p + j + 1 }));
  } else {
    const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a2[i] === b2[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a2[i] === b2[j]) { out.push({ op: ' ', text: a2[i], a: p + i + 1, b: p + j + 1 }); i++; j++; }
      else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) { out.push({ op: '-', text: a2[i], a: p + i + 1 }); i++; }
      else { out.push({ op: '+', text: b2[j], b: p + j + 1 }); j++; }
    }
  }
  for (let k = 0; k < s; k++) out.push({ op: ' ', text: A[A.length - s + k], a: A.length - s + k + 1, b: B.length - s + k + 1 });
  return out;
}

/** 바뀐 줄 근처만 남긴다 (ctx 줄 문맥). 생략한 곳은 null */
export function diffHunks(d: DiffLine[], ctx = 2): (DiffLine | null)[] {
  const keep = new Uint8Array(d.length);
  d.forEach((l, i) => { if (l.op !== ' ') for (let k = Math.max(0, i - ctx); k <= Math.min(d.length - 1, i + ctx); k++) keep[k] = 1; });
  const out: (DiffLine | null)[] = [];
  let gap = false;
  d.forEach((l, i) => { if (keep[i]) { out.push(l); gap = false; } else if (!gap) { out.push(null); gap = true; } });
  return out;
}

export function diffStat(d: DiffLine[]) {
  let add = 0, del = 0;
  for (const l of d) { if (l.op === '+') add++; else if (l.op === '-') del++; }
  return { add, del };
}
