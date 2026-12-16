// Position-tracking XML parser + text-preserving edit helpers for the visual MJCF editor.
// Every element remembers where it lives in the source text so that the 3D view, the outline
// tree and the code editor can all point at the same characters, and edits touch only the
// characters they need to (comments and formatting elsewhere stay as written).
import * as THREE from 'three';

export interface XAttr { name: string; value: string; start: number; end: number; vStart: number; vEnd: number }
export interface XNode {
  tag: string;
  attrs: XAttr[];
  start: number;        // index of '<'
  tagEnd: number;       // index just after the start tag's '>'
  closeStart: number;   // index of '</tag>' (== tagEnd for self-closing)
  end: number;          // index just after the element
  selfClosing: boolean;
  parent: XNode | null;
  children: XNode[];
  depth: number;
  id: number;           // pre-order index
}
export interface XDoc { text: string; root: XNode | null; nodes: XNode[]; error?: string }

const NAME = /[A-Za-z_:][\w:.-]*/y;

export function parseXML(text: string): XDoc {
  const nodes: XNode[] = [];
  let root: XNode | null = null;
  const stack: XNode[] = [];
  let i = 0;
  const n = text.length;
  const fail = (msg: string): XDoc => ({ text, root, nodes, error: msg });
  while (i < n) {
    const lt = text.indexOf('<', i);
    if (lt < 0) break;
    if (text.startsWith('<!--', lt)) { const e = text.indexOf('-->', lt + 4); if (e < 0) return fail('닫히지 않은 주석'); i = e + 3; continue; }
    if (text.startsWith('<![CDATA[', lt)) { const e = text.indexOf(']]>', lt); if (e < 0) return fail('CDATA'); i = e + 3; continue; }
    if (text.startsWith('<?', lt)) { const e = text.indexOf('?>', lt); if (e < 0) return fail('선언'); i = e + 2; continue; }
    if (text.startsWith('<!', lt)) { const e = text.indexOf('>', lt); if (e < 0) return fail('DOCTYPE'); i = e + 1; continue; }
    if (text[lt + 1] === '/') {
      const gt = text.indexOf('>', lt);
      if (gt < 0) return fail('닫는 태그');
      const name = text.slice(lt + 2, gt).trim();
      const top = stack.pop();
      if (!top || top.tag !== name) return fail(`</${name}> 가 맞지 않습니다`);
      top.closeStart = lt; top.end = gt + 1;
      i = gt + 1;
      continue;
    }
    NAME.lastIndex = lt + 1;
    const m = NAME.exec(text);
    if (!m) { i = lt + 1; continue; }
    const node: XNode = { tag: m[0], attrs: [], start: lt, tagEnd: 0, closeStart: 0, end: 0, selfClosing: false, parent: stack[stack.length - 1] ?? null, children: [], depth: stack.length, id: nodes.length };
    let j = lt + 1 + m[0].length;
    for (;;) {
      while (j < n && /\s/.test(text[j])) j++;
      if (j >= n) return fail('끝나지 않은 태그');
      if (text[j] === '/' && text[j + 1] === '>') { node.selfClosing = true; j += 2; break; }
      if (text[j] === '>') { j++; break; }
      NAME.lastIndex = j;
      const an = NAME.exec(text);
      if (!an) return fail('속성 구문');
      const aStart = j;
      j += an[0].length;
      while (/\s/.test(text[j])) j++;
      if (text[j] !== '=') return fail('속성 구문');
      j++;
      while (/\s/.test(text[j])) j++;
      const q = text[j];
      if (q !== '"' && q !== "'") return fail('속성 따옴표');
      const ve = text.indexOf(q, j + 1);
      if (ve < 0) return fail('속성 따옴표');
      node.attrs.push({ name: an[0], value: unescapeXml(text.slice(j + 1, ve)), start: aStart, end: ve + 1, vStart: j + 1, vEnd: ve });
      j = ve + 1;
    }
    node.tagEnd = j;
    if (node.selfClosing) { node.closeStart = j; node.end = j; }
    nodes.push(node);
    if (node.parent) node.parent.children.push(node); else if (!root) root = node;
    if (!node.selfClosing) stack.push(node);
    i = j;
  }
  if (stack.length) return fail(`<${stack[stack.length - 1].tag}> 가 닫히지 않았습니다`);
  return { text, root, nodes };
}

const unescapeXml = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const escapeAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export const attr = (nd: XNode, name: string) => nd.attrs.find((a) => a.name === name)?.value;
export const nums = (s: string | undefined, def: number[] = []) => (s == null ? def : s.trim().split(/\s+/).filter(Boolean).map(Number));

/** Innermost element whose source range contains `off`. */
export function nodeAt(doc: XDoc, off: number): XNode | null {
  let best: XNode | null = null;
  for (const nd of doc.nodes) if (nd.start <= off && off < Math.max(nd.end, nd.tagEnd)) best = nd; // pre-order => last match is innermost
  return best;
}

export function ancestors(nd: XNode): XNode[] {
  const out: XNode[] = [];
  for (let p = nd.parent; p; p = p.parent) out.push(p);
  return out;
}
export const inside = (nd: XNode, tag: string) => ancestors(nd).some((a) => a.tag === tag);

export function lineStart(text: string, off: number) { return text.lastIndexOf('\n', off - 1) + 1; }
export function indentAt(text: string, off: number) { return /^[ \t]*/.exec(text.slice(lineStart(text, off)))![0]; }
export function lineOf(text: string, off: number) { let n = 1; for (let i = text.indexOf('\n'); i >= 0 && i < off; i = text.indexOf('\n', i + 1)) n++; return n; }

// ---------------------------------------------------------------- edits
export interface Edit { text: string; at: number }

/** Set (or with value null, remove) one attribute; nothing else in the text changes. */
export function setAttr(text: string, nd: XNode, name: string, value: string | null): string {
  const a = nd.attrs.find((x) => x.name === name);
  if (a) {
    if (value === null) {
      let s = a.start;
      while (s > 0 && /[ \t]/.test(text[s - 1])) s--;
      return text.slice(0, s) + text.slice(a.end);
    }
    return text.slice(0, a.vStart) + escapeAttr(value) + text.slice(a.vEnd);
  }
  if (value === null) return text;
  let p = nd.tagEnd - (nd.selfClosing ? 2 : 1);
  while (p > nd.start && /\s/.test(text[p - 1])) p--;
  return text.slice(0, p) + ` ${name}="${escapeAttr(value)}"` + text.slice(p);
}

/** Apply several attribute changes to one element (descending offset order keeps indices valid). */
export function setAttrs(text: string, doc: XDoc, nd: XNode, changes: Record<string, string | null>): string {
  // re-parse between edits so offsets stay right
  let t = text;
  let cur = nd;
  for (const [k, v] of Object.entries(changes)) {
    t = setAttr(t, cur, k, v);
    const d2 = parseXML(t);
    cur = d2.nodes.find((x) => x.start === nd.start) ?? cur;
  }
  void doc;
  return t;
}

const indentBlock = (code: string, ind: string) => code.split('\n').map((l) => (l.trim() ? ind + l : l)).join('\n');

/** Insert a snippet as the last child of `parent`. Returns the new text and where the snippet's first element starts. */
export function insertChild(text: string, parent: XNode, snippet: string): Edit {
  const pInd = indentAt(text, parent.start);
  const cInd = pInd + '  ';
  if (parent.selfClosing) {
    let p = parent.tagEnd - 2;
    while (/\s/.test(text[p - 1])) p--;
    const head = text.slice(parent.start, p) + '>';
    const body = '\n' + indentBlock(snippet, cInd) + '\n' + pInd + `</${parent.tag}>`;
    return { text: text.slice(0, parent.start) + head + body + text.slice(parent.end), at: parent.start + head.length + 1 + cInd.length };
  }
  const cs = parent.closeStart;
  const ls = lineStart(text, cs);
  if (text.slice(ls, cs).trim() === '') {
    const ins = indentBlock(snippet, cInd) + '\n';
    return { text: text.slice(0, ls) + ins + text.slice(ls), at: ls + cInd.length };
  }
  const ins = '\n' + indentBlock(snippet, cInd) + '\n' + pInd;
  return { text: text.slice(0, cs) + ins + text.slice(cs), at: cs + 1 + cInd.length };
}

/** Insert a snippet right after `nd` as a sibling. */
export function insertAfter(text: string, nd: XNode, snippet: string): Edit {
  const ind = indentAt(text, nd.start);
  const ins = '\n' + indentBlock(snippet, ind);
  return { text: text.slice(0, nd.end) + ins + text.slice(nd.end), at: nd.end + 1 + ind.length };
}

/** The element's source range expanded to whole lines when it sits alone on them. */
export function wholeRange(text: string, nd: XNode): [number, number] {
  let s = nd.start, e = nd.end;
  const ls = lineStart(text, s);
  let le = text.indexOf('\n', e); if (le < 0) le = text.length;
  if (text.slice(ls, s).trim() === '' && text.slice(e, le).trim() === '') { s = ls; e = Math.min(text.length, le + 1); }
  return [s, e];
}

export function removeNode(text: string, nd: XNode): string {
  const [s, e] = wholeRange(text, nd);
  return text.slice(0, s) + text.slice(e);
}

/** Source text of an element re-indented to column 0. */
export function nodeSource(text: string, nd: XNode): string {
  const ind = indentAt(text, nd.start);
  return text.slice(nd.start, nd.end).split('\n').map((l) => (l.startsWith(ind) ? l.slice(ind.length) : l.trimStart())).join('\n');
}

/** Move `nd` to become the last child of `target`. */
export function moveNode(text: string, nd: XNode, target: XNode): Edit | null {
  if (target === nd || ancestors(target).includes(nd)) return null;
  const src = nodeSource(text, nd);
  const [s, e] = wholeRange(text, nd);
  const removed = text.slice(0, s) + text.slice(e);
  const doc = parseXML(removed);
  const shift = target.start > s ? e - s : 0;
  const t2 = doc.nodes.find((x) => x.start === target.start - shift && x.tag === target.tag);
  if (!t2) return null;
  return insertChild(removed, t2, src);
}

// ---------------------------------------------------------------- names
export function existingNames(doc: XDoc): Set<string> {
  const s = new Set<string>();
  for (const nd of doc.nodes) { const v = attr(nd, 'name'); if (v) s.add(v); }
  return s;
}
export function uniqueName(doc: XDoc, base: string): string {
  const used = existingNames(doc);
  const stem = base.replace(/_?\d+$/, '') || 'item';
  if (!used.has(base)) return base;
  for (let k = 2; ; k++) if (!used.has(`${stem}${k}`)) return `${stem}${k}`;
}

// ---------------------------------------------------------------- 3D ↔ source mapping
export const TAGGED = ['body', 'geom', 'site'] as const;
export const TAG_PREFIX = '__ed';

/** Returns a copy of the text where every unnamed body/geom/site in the worldbody gets a hidden
 *  `__ed<N>` name (N = node id) so that compiled-model ids can be traced back to source nodes. */
export function tagForMapping(doc: XDoc): string {
  let t = doc.text;
  const targets = doc.nodes.filter((nd) => (TAGGED as readonly string[]).includes(nd.tag) && !attr(nd, 'name') && inside(nd, 'worldbody') && !inside(nd, 'default'));
  for (let k = targets.length - 1; k >= 0; k--) {
    const nd = targets[k];
    const p = nd.start + 1 + nd.tag.length;
    t = t.slice(0, p) + ` name="${TAG_PREFIX}${nd.id}"` + t.slice(p);
  }
  return t;
}
/** Resolve a compiled element name back to its source node. */
export function nodeForName(doc: XDoc, tag: string, name: string): XNode | null {
  const m = new RegExp(`^${TAG_PREFIX}(\\d+)`).exec(name);
  if (m) return doc.nodes[+m[1]] ?? null;
  if (!name) return null;
  return doc.nodes.find((nd) => nd.tag === tag && attr(nd, 'name') === name && inside(nd, 'worldbody')) ?? null;
}
export const isHiddenName = (s: string) => s.startsWith(TAG_PREFIX);

// ---------------------------------------------------------------- orientation
export interface Compiler { degree: boolean; eulerseq: string }
export function compilerOf(doc: XDoc): Compiler {
  const c = doc.nodes.find((nd) => nd.tag === 'compiler' && nd.parent === doc.root);
  return { degree: (c && attr(c, 'angle')) !== 'radian', eulerseq: (c && attr(c, 'eulerseq')) || 'xyz' };
}
export const ORIENT_ATTRS = ['quat', 'axisangle', 'euler', 'xyaxes', 'zaxis'];

/** Local orientation of an element as written in the source (identity if none). */
export function readOrient(nd: XNode, c: Compiler): THREE.Quaternion {
  const q = new THREE.Quaternion();
  const ang = (a: number) => (c.degree ? THREE.MathUtils.degToRad(a) : a);
  const v = (k: string) => nums(attr(nd, k));
  if (attr(nd, 'quat')) { const [w, x, y, z] = v('quat'); q.set(x, y, z, w).normalize(); }
  else if (attr(nd, 'axisangle')) { const [x, y, z, a] = v('axisangle'); q.setFromAxisAngle(new THREE.Vector3(x, y, z).normalize(), ang(a)); }
  else if (attr(nd, 'euler')) { const e = v('euler'); const o = threeOrder(c.eulerseq); if (o) q.setFromEuler(new THREE.Euler(ang(e[o.idx[0]]), ang(e[o.idx[1]]), ang(e[o.idx[2]]), o.order)); }
  else if (attr(nd, 'xyaxes')) {
    const a = v('xyaxes');
    const x = new THREE.Vector3(a[0], a[1], a[2]).normalize();
    const y = new THREE.Vector3(a[3], a[4], a[5]);
    y.addScaledVector(x, -y.dot(x)).normalize();
    const z = x.clone().cross(y);
    q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  } else if (attr(nd, 'zaxis')) { const [x, y, z] = v('zaxis'); q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(x, y, z).normalize()); }
  return q;
}

/** MuJoCo eulerseq → three.js Euler order. Intrinsic (lowercase) maps directly; extrinsic is the reverse.
 *  idx maps three's (x,y,z) components back to the positions in the source's euler triple. */
function threeOrder(seq: string): { order: THREE.EulerOrder; idx: number[] } | null {
  const lower = seq.toLowerCase();
  if (new Set(lower).size !== 3 || !/^[xyz]{3}$/.test(lower)) return null;
  const intrinsic = seq === lower;
  const s = intrinsic ? lower : [...lower].reverse().join('');
  // euler="a b c" gives angle a about seq[0], b about seq[1], c about seq[2]
  const idx = ['x', 'y', 'z'].map((ax) => lower.indexOf(ax));
  return { order: s.toUpperCase() as THREE.EulerOrder, idx };
}

export const fmtN = (v: number) => { const r = +v.toFixed(4); return String(Object.is(r, -0) ? 0 : r); };
export const fmtV = (a: ArrayLike<number>) => Array.from(a, fmtN).join(' ');

/** Attribute changes that write orientation `q`, keeping the author's style (euler stays euler). */
export function orientAttrs(nd: XNode, q: THREE.Quaternion, c: Compiler): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const k of ORIENT_ATTRS) if (attr(nd, k) !== undefined) out[k] = null;
  const ident = Math.abs(Math.abs(q.w) - 1) < 1e-7;
  const o = threeOrder(c.eulerseq);
  if (ident) return out;
  if (attr(nd, 'euler') !== undefined && o) {
    const e = new THREE.Euler().setFromQuaternion(q, o.order);
    const a = [e.x, e.y, e.z].map((r) => (c.degree ? THREE.MathUtils.radToDeg(r) : r));
    const triple = [0, 0, 0];
    o.idx.forEach((pos, axis) => { triple[pos] = a[axis]; });
    out.euler = triple.map((x) => fmtN(c.degree ? Math.round(x * 100) / 100 : x)).join(' ');
  } else out.quat = fmtV([q.w, q.x, q.y, q.z]);
  return out;
}
