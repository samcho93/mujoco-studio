// MuJoCo Studio 데스크톱 앱 (Electron)
// vite build 결과(dist/)를 app:// 전용 프로토콜로 띄웁니다. file:// 로 열면 ES 모듈·WASM·fetch 가 막히고
// 저장소(localStorage·IndexedDB) 출처도 불안정해서, 웹 사이트와 같은 조건이 되도록 표준·보안 스킴으로 등록합니다.
const { app, BrowserWindow, protocol, shell, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const DIST = path.join(__dirname, '..', 'dist');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.obj': 'text/plain', '.stl': 'application/octet-stream',
  '.msh': 'application/octet-stream', '.bin': 'application/octet-stream', '.glb': 'model/gltf-binary', '.woff2': 'font/woff2',
};

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

if (!app.requestSingleInstanceLock()) app.quit();

function serve(req) {
  const url = new URL(req.url);
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  let file = path.normalize(path.join(DIST, rel));
  if (!file.startsWith(DIST)) return new Response('forbidden', { status: 403 });
  // electron-builder 는 *.obj 를 (C 오브젝트 파일로 보고) asar 에서 빼므로, 패키지에서는 resources/dist-extra 에 따로 둠
  if (!fs.existsSync(file) && app.isPackaged) {
    const extra = path.normalize(path.join(process.resourcesPath, 'dist-extra', rel));
    if (extra.startsWith(path.join(process.resourcesPath, 'dist-extra'))) file = extra;
  }
  try {
    const data = fs.readFileSync(file);
    return new Response(data, { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' } });
  } catch {
    return new Response('not found', { status: 404 });
  }
}

let win = null;
function createWindow() {
  win = new BrowserWindow({
    width: 1480, height: 920, minWidth: 900, minHeight: 600,
    title: 'MuJoCo Studio', backgroundColor: '#0d1117',
    icon: path.join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  // 새 창(target=_blank, window.open)은 기본 브라우저로
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url); }
  });
  win.loadURL('app://studio/index.html' + (process.env.MJS_SMOKE ? '#/playground' : ''));

  // 자동 점검: MJS_SMOKE=1 로 실행하면 첫 화면과 MuJoCo 로딩을 확인하고 결과를 출력한 뒤 종료
  if (process.env.MJS_SMOKE) {
    const errors = [];
    win.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
    win.webContents.once('did-finish-load', () => setTimeout(async () => {
      const r = await win.webContents.executeJavaScript(`(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        await sleep(5000);
        const asset = ${JSON.stringify(process.env.MJS_SMOKE_ASSET || '')};   // 라이브러리 모델 하나를 열어 동작 첫 버튼 실행
        let motion = '';
        if (asset) {
          location.hash = '#/library'; await sleep(2500);
          const card = [...document.querySelectorAll('.asset-card')].find((c) => c.textContent.includes(asset));
          [...card.querySelectorAll('button')].find((b) => b.textContent.includes('시뮬레이션')).click(); await sleep(4000);
          const btn = document.querySelector('.motion-btn'); motion = btn?.querySelector('b')?.textContent || '';
          btn?.click(); await sleep(6000);
          motion += ' / ' + (document.querySelector('.motion-log')?.textContent || '');
        }
        const ai = await fetch('http://127.0.0.1:47321/status').then((r) => r.json()).then((j) => (j.ok ? 'connected' : 'bridge without claude'), (e) => 'no bridge (' + e.message + ')');   // AI 연결 다리(있으면)
        return { ai, motion, title: document.title, status: document.querySelector('.sim-status')?.textContent || '', canvas: !!document.querySelector('canvas'), ver: document.body.textContent.match(/MuJoCo [0-9.]+ \\(WASM\\)/)?.[0] || '' };
      })()`);
      if (process.env.MJS_SMOKE.endsWith('.png')) fs.writeFileSync(process.env.MJS_SMOKE, (await win.webContents.capturePage()).toPNG());
      console.log('SMOKE', JSON.stringify({ ...r, errors }));
      app.quit();
    }, 1500).unref?.());
  }
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  protocol.handle('app', serve);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: '파일', submenu: [{ role: 'reload', label: '새로 고침' }, { type: 'separator' }, { role: 'quit', label: '끝내기' }] },
    { label: '보기', submenu: [{ role: 'resetZoom', label: '원래 크기' }, { role: 'zoomIn', label: '확대' }, { role: 'zoomOut', label: '축소' }, { type: 'separator' }, { role: 'togglefullscreen', label: '전체 화면' }, { role: 'toggleDevTools', label: '개발자 도구' }] },
    { label: '도움말', submenu: [{ label: '웹 버전 열기', click: () => shell.openExternal('https://samcho93.github.io/mujoco-studio/') }, { label: 'GitHub 저장소', click: () => shell.openExternal('https://github.com/samcho93/mujoco-studio') }] },
  ]));
  createWindow();
});
app.on('window-all-closed', () => app.quit());
