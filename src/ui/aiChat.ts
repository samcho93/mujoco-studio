// 🤖 AI 창: 로컬 Claude Code 연결 다리(tools/ai-bridge.mjs)에 요청을 보내 스크립트·동작을 만든다.
// 답의 코드 블록은 앱이 바로 시험 실행해 보고, 오류가 나면 (켜 두었으면) 오류를 다시 보내 고치게 한다.
import { h, clear, toast } from './dom';
import { renderMarkdown } from './markdown';

export type AiMode = 'script' | 'builder' | 'mjcf';
interface Msg { role: 'user' | 'assistant'; text: string; auto?: boolean; block?: string; check?: string | null; meta?: string; error?: boolean }

export interface AiChatOpts {
  mode: AiMode;
  /** 대화를 모델마다 따로 기억하기 위한 키 */
  key: string;
  /** 요청마다 보내는 모델·상태 설명 (MJCF, 액추에이터 표, 지금 코드 등) */
  context: () => string;
  /** 코드 블록 검사(시험 실행): 오류 메시지 또는 null */
  check: (block: string) => Promise<string | null>;
  /** 코드 블록 적용 (run = 바로 실행) */
  apply: (block: string, run: boolean) => void;
  examples: string[];
  /** 답에서 적용할 블록 꺼내기 (기본: script = js, builder = json 코드 블록) */
  extract?: (text: string) => string | null;
  /** 블록 한 줄 요약 (예: '+3 −1 줄') */
  summary?: (block: string) => string | null;
  /** 버튼·안내 문구 바꾸기 */
  labels?: { run?: string; only?: string; ok?: string; checking?: string; placeholder?: string; intro?: string };
}

const BRIDGE = () => localStorage.getItem('aiBridge') || 'http://127.0.0.1:47321';
const convs = new Map<string, Msg[]>();             // 탭을 다시 그려도 대화 유지 (새로고침하면 지워짐)
let status: { ok: boolean; claude?: string; at: number } | null = null;

async function ping(force = false): Promise<typeof status> {
  if (status && !force && Date.now() - status.at < 15000) return status;
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 1500);
    const r = await fetch(BRIDGE() + '/status', { signal: ctl.signal });
    clearTimeout(tm);
    const j = await r.json();
    status = { ok: !!j.ok && j.app === 'mujoco-studio-ai', claude: j.claude, at: Date.now() };
  } catch { status = { ok: false, at: Date.now() }; }
  return status;
}

/** 답에서 원하는 언어의 마지막 코드 블록 */
export function codeBlock(text: string, lang: 'js' | 'json'): string | null {
  const re = /```([\w-]*)[^\n]*\n([\s\S]*?)```/g;
  let m: RegExpExecArray | null, found: string | null = null;
  while ((m = re.exec(text))) {
    const l = m[1].toLowerCase();
    if (lang === 'js' ? /^(js|javascript)$/.test(l) || (!l && /function\s+control/.test(m[2])) : l === 'json' || (!l && m[2].trim().startsWith('{'))) found = m[2];
  }
  return found;
}

export function aiChat(o: AiChatOpts): HTMLElement {
  const msgs = convs.get(o.key) ?? (convs.set(o.key, []), convs.get(o.key)!);
  const lang = o.mode === 'script' ? 'js' : 'json';
  const extract = o.extract ?? ((t: string) => codeBlock(t, lang));
  const lb = o.labels ?? {};
  const statusEl = h('div', { class: 'ai-status small' });
  const list = h('div', { class: 'ai-msgs' });
  const input = h('textarea', { class: 'input ai-input', rows: 2, placeholder: lb.placeholder ?? (o.mode === 'script' ? '예: 키보드 WASD로 조종하는 스크립트 만들어줘 (Enter 보내기 · Shift+Enter 줄바꿈)' : '예: 물건을 집어 옆으로 옮기는 동작 만들어줘 (Enter 보내기 · Shift+Enter 줄바꿈)') }) as HTMLTextAreaElement;
  const sendBtn = h('button', { class: 'btn primary small' }, '보내기');
  const modelSel = h('select', { class: 'input', tip: 'Claude 모델 (기본: Claude Code 설정을 따름)' },
    ...[['', '기본 모델'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']].map(([v, l]) => h('option', { value: v, selected: (localStorage.getItem('aiModel') || '') === v }, l))) as HTMLSelectElement;
  modelSel.onchange = () => localStorage.setItem('aiModel', modelSel.value);
  const autoFix = h('input', { type: 'checkbox', checked: localStorage.getItem('aiAutoFix') !== '0' }) as HTMLInputElement;
  autoFix.onchange = () => localStorage.setItem('aiAutoFix', autoFix.checked ? '1' : '0');
  let busy: AbortController | null = null;
  let fixTries = 0;

  const showStatus = async (force = false) => {
    const s = await ping(force);
    clear(statusEl);
    if (s?.ok) statusEl.append(h('span', { class: 'badge on' }, '● 연결됨'), ' ', h('span', { class: 'muted' }, s.claude || 'Claude Code'));
    else statusEl.append(h('span', { class: 'badge' }, '○ 연결 안 됨'), ' ',
      h('span', { class: 'muted' }, h('b', null, 'MuJoCoStudio.bat'), '으로 실행하면 이 컴퓨터의 Claude Code와 연결됩니다. (또는 ', h('code', null, 'npm run dev'), ')'), ' ',
      h('button', { class: 'btn small', onclick: () => showStatus(true) }, '다시 확인'));
    sendBtn.toggleAttribute('disabled', !s?.ok && !busy);
  };

  const render = () => {
    clear(list);
    if (!msgs.length) {
      list.appendChild(h('div', { class: 'ai-empty muted small' },
        h('p', null, lb.intro ?? (o.mode === 'script' ? '원하는 동작을 말로 설명하면 Claude가 지금 모델(MJCF·액추에이터)을 보고 컨트롤러 스크립트를 만듭니다. 스크립트 탭의 지금 코드를 고쳐 달라고 해도 됩니다.'
          : '원하는 동작을 말로 설명하면 Claude가 자세 타임라인과 키보드 매핑을 만듭니다. 적용하면 아래 목록이 바뀌고, 그대로 고칠 수 있습니다.')),
        h('div', { class: 'ai-examples' }, ...o.examples.map((e) => h('button', { class: 'chip', onclick: () => { input.value = e; input.focus(); } }, e)))));
    }
    msgs.forEach((m, i) => {
      if (m.role === 'user') { list.appendChild(h('div', { class: 'ai-msg user' + (m.auto ? ' auto' : '') }, m.auto ? '🔧 ' : '', m.text)); return; }
      const body = h('div', { class: 'ai-md' });
      body.innerHTML = renderMarkdown(m.text || '…');
      const box = h('div', { class: 'ai-msg bot' + (m.error ? ' err' : '') }, body);
      if (m.block != null) {
        const chk = m.check === undefined ? h('span', { class: 'muted small' }, lb.checking ?? '시험 실행 중…')
          : m.check === null ? h('span', { class: 'ai-ok small' }, lb.ok ?? '✓ 시험 실행 통과') : h('span', { class: 'ai-bad small', tip: m.check }, '⚠ ' + m.check.slice(0, 140));
        box.appendChild(h('div', { class: 'row gap wrap ai-acts' },
          h('button', { class: 'btn small primary', onclick: () => o.apply(m.block!, true) }, lb.run ?? (o.mode === 'script' ? '▶ 넣고 실행' : '▶ 적용하고 실행')),
          h('button', { class: 'btn small', onclick: () => o.apply(m.block!, false) }, lb.only ?? (o.mode === 'script' ? '에디터에 넣기' : '적용만')),
          o.summary ? h('span', { class: 'muted small' }, o.summary(m.block) ?? '') : null,
          chk));
      }
      if (m.meta) box.appendChild(h('div', { class: 'muted small ai-meta' }, m.meta));
      if (i === msgs.length - 1 && busy) box.appendChild(h('div', { class: 'muted small ai-wait' }));
      list.appendChild(box);
    });
    list.scrollTop = list.scrollHeight;
  };

  const send = async (text: string, auto = false) => {
    text = text.trim();
    if (!text || busy) return;
    const s = await ping();
    if (!s?.ok) { await showStatus(true); if (!status?.ok) { toast('Claude Code에 연결되어 있지 않습니다', 'warn'); return; } }
    if (!auto) fixTries = 0;
    const history = msgs.filter((m) => !m.error).map((m) => ({ role: m.role, text: m.text }));
    msgs.push({ role: 'user', text, auto });
    const bot: Msg = { role: 'assistant', text: '' };
    msgs.push(bot);
    busy = new AbortController();
    sendBtn.textContent = '■ 중지'; sendBtn.removeAttribute('disabled');
    render();
    const t0 = Date.now();
    const tick = setInterval(() => { const w = list.querySelector('.ai-wait'); if (w) w.textContent = `Claude Code 작업 중… ${Math.round((Date.now() - t0) / 1000)}초`; }, 500);
    let pending = '';
    let redraw = 0;
    try {
      const r = await fetch(BRIDGE() + '/ask', {
        method: 'POST', signal: busy.signal, headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: o.mode, prompt: text, context: o.context(), history, model: modelSel.value || undefined }),
      });
      if (!r.ok || !r.body) throw new Error((await r.text().catch(() => '')) || `연결 다리 오류 ${r.status}`);
      const rd = r.body.getReader(), dec = new TextDecoder();
      for (;;) {
        const { value, done } = await rd.read();
        if (done) break;
        pending += dec.decode(value, { stream: true });
        let k;
        while ((k = pending.indexOf('\n')) >= 0) {
          const line = pending.slice(0, k); pending = pending.slice(k + 1);
          if (!line.trim()) continue;
          const ev = JSON.parse(line);
          if (ev.t === 'delta') { bot.text += ev.text; if (Date.now() - redraw > 120) { redraw = Date.now(); render(); } }
          else if (ev.t === 'done') { bot.text = ev.text || bot.text; bot.meta = `${(ev.ms / 1000).toFixed(0)}초${ev.cost ? ` · 약 $${ev.cost.toFixed(3)}` : ''}`; }
          else if (ev.t === 'error') { bot.text = (bot.text ? bot.text + '\n\n' : '') + '⚠ ' + ev.msg; bot.error = true; }
        }
      }
    } catch (e: any) {
      if (e.name === 'AbortError') { bot.text += (bot.text ? '\n\n' : '') + '■ 중지했습니다'; bot.error = true; }
      else { bot.text += (bot.text ? '\n\n' : '') + '⚠ ' + e.message; bot.error = true; status = null; }
    } finally {
      clearInterval(tick); busy = null; sendBtn.textContent = '보내기';
    }
    if (!bot.error) {
      const blk = extract(bot.text);
      if (blk != null) {
        bot.block = blk; render();
        bot.check = await o.check(blk);
        if (bot.check && autoFix.checked && fixTries < 2) {
          fixTries++; render();
          return send(`${o.mode === 'mjcf' ? '앱에서 이 수정을 적용해 컴파일했더니' : '앱에서 이 코드를 시험 실행했더니'} 문제가 있습니다:\n${bot.check}\n원인을 한 줄로 말하고, ${o.mode === 'mjcf' ? '지금 파일(수정 전 원문) 기준으로 고친 수정 블록 전체' : '고친 전체 코드'}를 다시 주세요.`, true);
        }
      }
    }
    render(); showStatus();
  };

  sendBtn.onclick = () => { if (busy) busy.abort(); else { const v = input.value; input.value = ''; send(v); } };
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!busy) { const v = input.value; input.value = ''; send(v); } }
  };
  const clearBtn = h('button', { class: 'btn small', tip: '대화를 지웁니다 (지금 코드·동작은 그대로)', onclick: () => { if (busy) return; msgs.length = 0; render(); } }, '대화 지우기');

  render(); showStatus();
  return h('div', { class: 'ai-chat' }, statusEl, list,
    h('div', { class: 'ai-compose' }, input, sendBtn),
    h('div', { class: 'row gap wrap small' }, modelSel,
      h('label', { class: 'check', tip: o.mode === 'mjcf' ? '답의 수정을 앱이 적용·컴파일해 보고 오류가 나면 자동으로 다시 고쳐 달라고 합니다 (최대 2번)' : '답의 코드를 앱이 몇 초 시험 실행해서 오류가 나면 자동으로 다시 고쳐 달라고 합니다 (최대 2번)' }, autoFix, h('span', null, '오류 나면 자동으로 고치기')),
      clearBtn));
}
