// MuJoCo Studio ↔ Claude Code 연결 다리 (이 컴퓨터 안에서만 동작).
// 플레이그라운드·MJCF 에디터의 🤖 AI 창이 여기로 요청을 보내면, 설치된 Claude Code CLI(`claude -p`)를 도구 없이 실행해
// 컨트롤러 스크립트, 동작 만들기 데이터, MJCF 수정안을 만들고, 답을 실시간으로 돌려줍니다.
//
//   node tools/ai-bridge.mjs            (MuJoCoStudio.bat 가 자동으로 띄움)
//   환경 변수: MJS_AI_PORT (기본 47321), MJS_AI_MODEL (예: sonnet, opus — 기본은 Claude Code 설정)
//
// 안전장치
// - 127.0.0.1 에서만 듣습니다 (다른 컴퓨터에서 접속 불가).
// - 허용한 출처(localhost 개발 서버, 데스크톱 앱 app://studio, 배포 사이트)의 웹 페이지만 요청할 수 있습니다.
// - Claude Code 는 모든 도구를 끈 채(--tools "") 빈 작업 폴더에서 실행됩니다: 파일을 읽거나 명령을 실행할 수 없고 글만 씁니다.
import http from 'node:http';
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.MJS_AI_PORT || 47321);
const DEFAULT_MODEL = process.env.MJS_AI_MODEL || '';
const WORK = path.join(os.tmpdir(), 'mujoco-studio-ai');
fs.mkdirSync(WORK, { recursive: true });

const ALLOWED = [/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/, /^app:\/\/studio$/, /^https:\/\/samcho93\.github\.io$/];
const originOk = (o) => !o || ALLOWED.some((r) => r.test(o));
const isWin = process.platform === 'win32';

// ---- 시스템 프롬프트: 스크립트 작성 안내서 + 모드별 답 형식 ----
const guide = () => { try { return fs.readFileSync(path.join(repo, 'docs/SCRIPT_GUIDE.md'), 'utf8'); } catch { return ''; } };
const COMMON = `너는 MuJoCo Studio(브라우저 MuJoCo 시뮬레이터)의 플레이그라운드 안에 들어 있는 동작 제작 도우미다.
사용자는 한국어로 요청하고, 너도 한국어로 짧고 분명하게 답한다. 도구는 쓸 수 없다. 사용자가 보낸 모델 정보(MJCF 원문, 액추에이터 표, 관절, 센서)와 현재 코드만 근거로 삼는다.
없는 액추에이터·관절·센서 이름을 지어내지 않는다. 값은 ctrlrange 안에서 고른다. 요청이 모델로 불가능하면 그렇게 말하고 가능한 대안을 제시한다.
답의 맨 앞에 무엇을 만들었는지 1~3줄로 설명하고, 그 다음에 형식에 맞는 코드 블록을 정확히 하나만 낸다. 코드 블록 뒤에는 필요하면 사용 방법(키 등)을 짧게 덧붙인다.
사용자가 질문만 하면(만들어 달라는 요청이 아니면) 코드 블록 없이 답해도 된다.
앱이 네 답을 받아 시뮬레이션으로 몇 초 돌려 보고, 오류가 나면 오류 메시지를 다시 보낸다. 그때는 원인을 한 줄로 말하고 고친 전체 코드를 다시 낸다.`;
const MJCF_COMMON = `너는 MuJoCo Studio(브라우저 MuJoCo 시뮬레이터)의 MJCF 에디터 안에 들어 있는 모델 편집 도우미다.
사용자는 한국어로 요청하고, 너도 한국어로 짧고 분명하게 답한다. 도구는 쓸 수 없다. 사용자가 보낸 지금 파일 원문, 프로젝트 파일 목록, 컴파일 결과, 선택한 요소만 근거로 삼는다.
요청대로 모델(MJCF)을 고친다: 형상·크기·색·질량 바꾸기, 바디·관절·액추에이터·센서 추가/삭제, 다리·팔 늘리기, 관절 범위·감쇠·마찰, 옵션, 키프레임 등.
규칙
- MuJoCo 3.x(4.1) MJCF 로 유효해야 한다. 요소·속성 이름을 지어내지 않는다.
- 파일 목록에 없는 메시·텍스처 파일을 쓰지 않는다. 새 형상은 기본 도형(box, sphere, capsule, cylinder, ellipsoid)으로 만든다.
- <compiler angle> 를 확인한다: 없으면 기본은 degree 다. euler·axisangle·관절 range 값을 그 단위로 쓴다. pos 는 부모 바디 기준이다.
- 이름은 겹치지 않게 짓고, 이름을 바꾸거나 지우면 그 이름을 쓰는 actuator·sensor·tendon·equality·contact·keyframe 도 함께 고친다.
- 관절이나 바디를 더하고 빼면 <keyframe> 의 qpos/ctrl 길이도 맞춘다(모르겠으면 키프레임을 지운다고 말한다).
- 요청에 없는 부분은 건드리지 않는다. 모델로 불가능하거나 모호하면 그렇게 말하고, 가장 그럴듯한 해석으로 만든 뒤 가정한 점을 밝힌다.
답의 맨 앞에 무엇을 바꿨는지 1~4줄로 설명하고, 그 다음에 아래 형식의 코드 블록을 정확히 하나만 낸다. 질문만 하면(고쳐 달라는 요청이 아니면) 코드 블록 없이 답한다.
앱이 네 수정을 지금 파일에 적용해 컴파일해 보고, 실패하면 오류를 다시 보낸다. 그때는 원인을 한 줄로 말하고 수정 전 원문 기준의 고친 수정 블록 전체를 다시 낸다.`;
const MJCF_FORMAT = `## 답 형식: 찾아 바꾸기 블록
\`\`\`mjcf-edit 블록 하나 안에 아래 단위를 필요한 만큼 차례로 넣는다:
<<<<<<< FIND
(지금 파일에서 그대로 복사한 연속된 줄들 — 파일 안에서 딱 한 곳에만 나오도록 앞뒤 줄을 충분히 넣는다)
=======
(그 자리에 들어갈 새 줄들 — 비우면 지운다)
>>>>>>> REPLACE
- FIND 는 한 글자도 바꾸지 말고 원문 그대로 복사한다(들여쓰기 포함). 생략 표시(...)를 쓰지 않는다.
- 단위들은 앞에서부터 차례로 적용되며 서로 겹치면 안 된다. 어떤 요소 안에 새 요소를 넣을 때는 그 근처의 기존 줄을 FIND 로 잡고, REPLACE 에 그 줄과 새 줄을 함께 쓴다.
- 파일 대부분을 바꾸거나 새 모델을 처음부터 만들 때만, 대신 \`\`\`xml 블록에 파일 전체를 넣는다(생략 금지).`;
const MODES = {
  script: `## 답 형식: 컨트롤러 스크립트
\`\`\`js 블록 하나에 완전한 스크립트 전체를 넣는다 (부분 수정·생략 금지). 맨 위에 // @name, // @desc, (키를 쓰면) // @keys 머리 주석을 단다.
function control(model, data, t) 를 정의하고 sim 도우미를 쓴다. import/require/fetch/DOM 접근 금지. 백틱(\`)과 \${ 는 쓰지 않는다.
아래는 이 앱의 스크립트 작성 안내서다. 이 규칙을 따른다.

${guide()}`,
  builder: `## 답 형식: 🧩 동작 만들기 데이터 (자세 타임라인 + 키보드 매핑)
\`\`\`json 블록 하나에 아래 구조의 JSON 을 넣는다 (주석 금지, 전체를 다시 낸다):
{ "name": "동작 이름",
  "loop": true,                       // 마지막 자세 뒤 첫 자세로 돌아가 반복할지
  "smooth": 0.15,                     // 'hold' 키 값이 따라가는 시간상수(초)
  "poses": [ { "name": "자세 이름", "move": 1.0, "hold": 0.5, "ease": "smooth", "v": [ ... ] } ],
  "keys":  [ { "key": "w", "act": 0, "mode": "hold", "v": 1.0 } ] }
- v 는 사용자가 준 ACTS 순서(액추에이터 번호 순서) 그대로, 길이가 액추에이터 수와 같은 숫자 배열이다. 각 값은 그 액추에이터의 ctrlrange 안이어야 한다.
- position 액추에이터의 값은 목표 관절값(rad 또는 m), motor/velocity 는 힘·속도 입력이다.
- move = 앞 자세에서 이 자세로 옮겨 가는 시간(초, 첫 자세는 시작 자세에서), hold = 머무는 시간(초), ease = "smooth" | "linear" | "step".
- keys: key 는 소문자 키 이름(e.key 소문자: "w", "arrowup", "shift"), act 는 액추에이터 번호, mode "hold" = 누르는 동안 v 를 더함(놓으면 돌아옴, 바퀴용), "rate" = 누르는 동안 초당 v 씩 쌓임(놓아도 유지, 관절용). 키 값은 타임라인 값에 더해진다.
- Space, f, t, backspace, arrowright 는 앱 단축키라 쓰지 않는다.
- 타임라인은 시간에 따른 목표값만 표현한다. 센서 되먹임(균형 잡기, 드론 자세 제어 등)이 필요한 요청이면 "스크립트 탭의 AI 창에서 만들어야 한다"고 말한다.
참고용 스크립트 안내서 (sim 도우미, 액추에이터 종류, 모델 유형별 요령):

${guide()}`,
};

// ---- claude 실행 파일 찾기: Windows 에서는 npm 의 claude.cmd 대신 실제 claude.exe 를 직접 실행 (셸·한글 경로 문제 회피) ----
function resolveClaude() {
  if (process.env.MJS_CLAUDE) return process.env.MJS_CLAUDE;
  if (!isWin) return 'claude';
  const dirs = (process.env.PATH || '').split(path.delimiter).filter(Boolean);   // where.exe 는 한글 경로를 콘솔 코드페이지로 내보내 깨지므로 직접 찾음
  for (const d of dirs) { const p = path.join(d, 'claude.exe'); if (fs.existsSync(p)) return p; }
  for (const d of dirs) {
    if (!fs.existsSync(path.join(d, 'claude.cmd'))) continue;
    const cand = path.join(d, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
    if (fs.existsSync(cand)) return cand;
  }
  return '';
}
const CLAUDE = resolveClaude();
let claudeVersion = '';
if (CLAUDE) execFile(CLAUDE, ['--version'], { timeout: 30000, windowsHide: true }, (e, out) => { claudeVersion = e ? '' : String(out).trim(); });

function cors(req, res) {
  const o = req.headers.origin;
  if (o && originOk(o)) {
    res.setHeader('Access-Control-Allow-Origin', o);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'content-type');
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
}

const readBody = (req) => new Promise((ok, bad) => {
  let n = 0; const parts = [];
  req.on('data', (c) => { n += c.length; if (n > 2e6) { bad(new Error('요청이 너무 큽니다')); req.destroy(); } else parts.push(c); });
  req.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch (e) { bad(e); } });
  req.on('error', bad);
});

let seq = 0;
async function ask(req, res) {
  const b = await readBody(req);
  const mode = b.mode === 'builder' ? 'builder' : b.mode === 'mjcf' ? 'mjcf' : 'script';
  const model = typeof b.model === 'string' && /^[\w.\-[\]]{1,60}$/.test(b.model) ? b.model : DEFAULT_MODEL;
  const history = Array.isArray(b.history) ? b.history.slice(-12) : [];
  const prompt = [
    '# 지금 모델과 상태', String(b.context || '').slice(0, 400000), '',
    history.length ? '# 앞선 대화 (오래된 것부터)\n' + history.map((h) => `[${h.role === 'user' ? '사용자' : '도우미'}]\n${String(h.text).slice(0, 20000)}`).join('\n\n') + '\n' : '',
    '# 이번 요청', String(b.prompt || ''),
  ].join('\n');
  const id = ++seq;
  const sysFile = path.join(WORK, `system-${process.pid}-${id}.md`);
  fs.writeFileSync(sysFile, mode === 'mjcf' ? MJCF_COMMON + '\n\n' + MJCF_FORMAT : COMMON + '\n\n' + MODES[mode]);
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--tools', '', '--strict-mcp-config', '--no-session-persistence', '--system-prompt-file', sysFile];
  if (model) args.push('--model', model);
  res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache' });
  const send = (o) => { if (!res.writableEnded) res.write(JSON.stringify(o) + '\n'); };
  const t0 = Date.now();
  console.log(`[${new Date().toLocaleTimeString()}] #${id} ${mode} 요청 (${String(b.prompt || '').slice(0, 60).replace(/\s+/g, ' ')})`);
  const child = spawn(CLAUDE, args, { cwd: WORK, windowsHide: true, env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'mujoco-studio' } });
  child.stdin.end(prompt, 'utf8');
  let buf = '', full = '', errText = '', done = false;
  child.stdout.on('data', (c) => {
    buf += c.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let ev; try { ev = JSON.parse(line); } catch { continue; }
      if (ev.type === 'stream_event' && ev.event?.type === 'content_block_delta' && ev.event.delta?.type === 'text_delta') send({ t: 'delta', text: ev.event.delta.text });
      else if (ev.type === 'system' && ev.subtype === 'init') send({ t: 'start', model: ev.model });
      else if (ev.type === 'result') {
        done = true;
        full = typeof ev.result === 'string' ? ev.result : '';
        if (ev.is_error) send({ t: 'error', msg: full || ev.subtype || 'Claude Code 오류' });
        else send({ t: 'done', text: full, ms: Date.now() - t0, cost: ev.total_cost_usd });
      }
    }
  });
  child.stderr.on('data', (c) => { errText += c.toString('utf8'); });
  const cleanup = () => fs.rm(sysFile, { force: true }, () => {});
  child.on('close', (code) => {
    if (!done) send({ t: 'error', msg: (errText.trim().split('\n').slice(-3).join(' ') || `Claude Code 가 끝났습니다 (코드 ${code})`).slice(0, 500) });
    console.log(`[${new Date().toLocaleTimeString()}] #${id} ${done ? '완료' : '실패'} ${((Date.now() - t0) / 1000).toFixed(1)}초`);
    res.end(); cleanup();
  });
  child.on('error', (e) => { send({ t: 'error', msg: 'Claude Code 를 실행하지 못했습니다: ' + e.message }); res.end(); cleanup(); });
  res.on('close', () => { if (!res.writableFinished && child.exitCode === null) { killTree(child); console.log(`#${id} 사용자가 중지`); } });
}

function killTree(child) {
  if (isWin) execFile('taskkill', ['/pid', String(child.pid), '/t', '/f'], () => {});
  else child.kill('SIGTERM');
}

const server = http.createServer(async (req, res) => {
  const o = req.headers.origin;
  if (!originOk(o)) { res.writeHead(403); res.end('forbidden origin'); return; }
  cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  try {
    if (req.method === 'GET' && req.url === '/status') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: !!claudeVersion, app: 'mujoco-studio-ai', claude: claudeVersion, model: DEFAULT_MODEL || '(Claude Code 기본)' }));
      return;
    }
    if (req.method === 'POST' && req.url === '/ask') {
      if (!CLAUDE) { res.writeHead(503, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'Claude Code(claude)를 찾지 못했습니다' })); return; }
      if (!String(req.headers['content-type'] || '').includes('application/json')) { res.writeHead(415); res.end(); return; }
      await ask(req, res); return;
    }
    res.writeHead(404); res.end();
  } catch (e) {
    if (!res.headersSent) { res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: String(e.message || e) })); }
    else res.end();
  }
});
// 직접 실행(node tools/ai-bridge.mjs)인지, 개발 서버(vite.config.ts)가 같은 프로세스 안에서 불러온 것인지
const direct = !!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`[AI] 포트 ${PORT} 를 이미 쓰고 있습니다 — 이미 실행 중인 AI 연결을 그대로 씁니다.`);
    if (direct) process.exit(0);
    return;
  }
  if (direct) throw e;
  console.log(`[AI] 연결 서버를 시작하지 못했습니다: ${e.message}`);
});
server.listen(PORT, '127.0.0.1', () => {
  if (direct) console.log(`MuJoCo Studio AI 연결: http://127.0.0.1:${PORT}  (이 창을 닫으면 AI 창이 끊어집니다)`);
  setTimeout(() => console.log(claudeVersion ? `[AI] Claude Code ${claudeVersion} 연결됨${DEFAULT_MODEL ? `, 모델 ${DEFAULT_MODEL}` : ''}` : '[AI] Claude Code(claude)를 찾지 못했습니다. npm i -g @anthropic-ai/claude-code 로 설치하고 로그인하면 🤖 AI 창을 쓸 수 있습니다.'), 3000);
});
if (!direct) server.unref?.();   // 개발 서버가 끝나면 함께 끝남
