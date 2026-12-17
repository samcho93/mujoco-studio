import type { Page } from '../main';
import { h, clear, helpBtn, toast, confirmDlg, prompt, modal } from '../ui/dom';
import { BUILTIN_ASSETS, ASSET_CATEGORIES, BuiltinAsset } from '../data/assets';
import { workspace } from '../core/workspace';
import { go, saveToLibraryDialog } from '../core/actions';
import { userLibrary, LibraryItem, ONLINE_MODELS, MENAGERIE_BASE, MUJOCO_BASE, fetchModelTree } from '../core/library';
import { pickFiles, download, zipFiles, unzip, safeName, formatBytes } from '../core/files';
import { Viewport } from '../core/viewport';
import { MjScene } from '../core/mjscene';
import { compileXML, mj } from '../core/mujoco';
import { idb } from '../core/db';
import { MOTION_SETS } from '../data/motions';
const motionCount = (id: string) => MOTION_SETS.find((m) => m.assets.includes(id))?.motions.length ?? 0;

// ---------- thumbnail renderer (shared offscreen viewport) ----------
let thumbVp: Viewport | null = null;
let thumbHost: HTMLElement | null = null;
const thumbQueue: { key: string; xml: string; files?: Map<string, Uint8Array>; img: HTMLImageElement }[] = [];
let thumbBusy = false;
const memThumbs = new Map<string, string>();

function requestThumb(key: string, xml: string, img: HTMLImageElement, files?: Map<string, Uint8Array>) {
  const cached = memThumbs.get(key);
  if (cached) { img.src = cached; return; }
  thumbQueue.push({ key, xml, files, img });
  pumpThumbs();
}
async function pumpThumbs() {
  if (thumbBusy) return;
  thumbBusy = true;
  try {
    while (thumbQueue.length) {
      const job = thumbQueue.shift()!;
      const stored = await idb.get<string>('kv', 'thumb:' + job.key).catch(() => undefined);
      if (stored) { memThumbs.set(job.key, stored); job.img.src = stored; continue; }
      if (!thumbVp) {
        thumbHost = h('div', { style: 'position:fixed;left:-10000px;top:0;width:320px;height:200px' });
        document.body.appendChild(thumbHost);
        thumbVp = new Viewport(thumbHost);
      }
      const r = compileXML(job.xml, job.files ?? new Map());
      if (!r.model) continue;
      const M = mj();
      const d = new M.MjData(r.model);
      if (r.model.nkey) M.mj_resetDataKeyframe(r.model, d, 0);
      M.mj_forward(r.model, d);
      const sc = new MjScene(thumbVp, r.model);
      sc.update(d);
      const b = sc.computeBounds();
      thumbVp.setBounds(b);
      thumbVp.fit(b);
      thumbVp.controls.update();
      thumbVp.renderer.render(thumbVp.scene, thumbVp.camera);
      const url = thumbVp.renderer.domElement.toDataURL('image/jpeg', 0.82);
      memThumbs.set(job.key, url);
      job.img.src = url;
      idb.put('kv', 'thumb:' + job.key, url).catch(() => {});
      sc.dispose(); d.delete(); r.model.delete();
      await new Promise((res) => setTimeout(res, 10));
    }
  } finally { thumbBusy = false; }
}

export const libraryPage: Page = {
  id: 'library', title: '에셋 라이브러리', icon: '📚', help: 'library', desc: '내장 모델·내 컬렉션·온라인 모델',
  mount(el, arg) {
    let tab = arg === 'mine' || arg === 'online' ? arg : 'builtin';
    let q = '';
    let cat = 'all';
    const body = h('div', { class: 'lib-body' });
    const tabs = h('div', { class: 'tabs big' });
    const search = h('input', { class: 'input search', placeholder: '🔍 이름·설명·태그 검색', oninput: (e: any) => { q = e.target.value.toLowerCase(); render(); } }) as HTMLInputElement;
    el.append(h('div', { class: 'lib-head' }, h('h2', null, '에셋 라이브러리 ', helpBtn('library')), tabs, h('div', { class: 'grow' }), search), body);
    const setTab = (t: string) => { tab = t; history.replaceState(null, '', `#/library/${t}`); render(); };
    for (const [id, label] of [['builtin', `📦 기본 에셋 (${BUILTIN_ASSETS.length})`], ['mine', '⭐ 내 컬렉션'], ['online', '🌐 온라인 (Menagerie)']]) tabs.appendChild(h('button', { class: 'tab', 'data-tab': id, onclick: () => setTab(id) }, label));

    const openAsset = (a: BuiltinAsset, page: string) => {
      if (a.hosted) { fetchOnline(new URL(a.hosted.dir, location.href).href, a.hosted.main, a.name, page, h('span')); return; }
      workspace.loadXML(a.name, a.xml, 'asset:' + a.id); go(page);
    };

    function render() {
      for (const b of Array.from(tabs.children)) b.classList.toggle('active', (b as HTMLElement).dataset.tab === tab);
      clear(body);
      if (tab === 'builtin') renderBuiltin();
      else if (tab === 'mine') renderMine();
      else renderOnline();
    }

    function renderBuiltin() {
      const cats = h('div', { class: 'chips' }, h('button', { class: 'chip' + (cat === 'all' ? ' on' : ''), onclick: () => { cat = 'all'; render(); } }, '전체'),
        ...ASSET_CATEGORIES.map((c) => h('button', { class: 'chip' + (cat === c.id ? ' on' : ''), tip: c.desc, onclick: () => { cat = c.id; render(); } }, `${c.label} (${BUILTIN_ASSETS.filter((a) => a.category === c.id).length})`)));
      const list = BUILTIN_ASSETS.filter((a) => (cat === 'all' || a.category === cat) && (!q || `${a.name} ${a.nameEn} ${a.description} ${a.tags.join(' ')} ${a.features.join(' ')}`.toLowerCase().includes(q)));
      const grid = h('div', { class: 'card-grid' });
      for (const a of list) {
        const img = h('img', { class: 'thumb', alt: a.name }) as HTMLImageElement;
        if (a.hosted) img.src = a.hosted.thumb;
        else requestThumb('b:' + a.id + ':' + a.xml.length, a.xml, img);
        grid.appendChild(h('div', { class: 'asset-card' }, img,
          h('div', { class: 'ac-body' },
            h('div', { class: 'ac-title' }, h('b', null, a.name), h('span', { class: 'muted small' }, a.nameEn)),
            h('p', null, a.description),
            h('div', { class: 'tags' }, ...a.tags.map((t) => h('span', { class: 'tag' }, t))),
            h('div', { class: 'feat small muted', tip: '이 모델에서 배울 수 있는 MJCF 기능' }, '🧩 ' + a.features.join(' · ')),
            motionCount(a.id) ? h('div', { class: 'small', tip: '플레이그라운드 제어 탭의 🎬 동작 버튼으로 바로 실행할 수 있는 연속 동작' }, `🎬 동작 ${motionCount(a.id)}개: ` + MOTION_SETS.find((m) => m.assets.includes(a.id))!.motions.map((m) => m.name).join(' · ')) : null,
            a.hosted ? h('div', { class: 'small muted', tip: '처음 열 때 한 번 받고, 이후에는 브라우저 캐시에서 바로 엽니다' }, `⬇ 메시·텍스처 파일 ${a.hosted.size} (처음 한 번 다운로드)`) : null),
          h('div', { class: 'ac-actions' },
            h('button', { class: 'btn small primary', onclick: () => openAsset(a, 'playground') }, '▶ 시뮬레이션'),
            h('button', { class: 'btn small', onclick: () => openAsset(a, 'viewer') }, '🔍 뷰어'),
            h('button', { class: 'btn small', onclick: () => openAsset(a, 'editor') }, '📝 코드'))));
      }
      body.append(h('p', { class: 'muted' }, 'MuJoCo Studio에 직접 제작해 포함한 모델입니다. 대부분 외부 파일 없이 순수 MJCF로 작성되어 학습용 예제로 쓰기 좋습니다. (⬇ 표시 모델은 메시·텍스처 파일을 함께 받습니다)'), cats,
        list.length ? grid : h('p', { class: 'muted' }, '검색 결과가 없습니다.'));
    }

    async function renderMine() {
      const bar = h('div', { class: 'row gap wrap' },
        h('button', { class: 'btn primary', onclick: () => { saveToLibraryDialog(); setTimeout(render, 1500); } }, '⭐ 현재 프로젝트 저장'),
        h('button', { class: 'btn', onclick: addFromFiles }, '📂 파일/zip에서 추가'),
        h('button', { class: 'btn', onclick: addFromFolder }, '🗂 폴더에서 추가'),
        h('div', { class: 'grow' }),
        h('button', { class: 'btn', tip: '내 컬렉션 전체를 하나의 zip으로 백업', onclick: backup }, '💾 전체 백업'),
        h('button', { class: 'btn', tip: '백업 zip에서 복원', onclick: restore }, '♻ 복원'));
      body.append(h('p', { class: 'muted' }, '직접 수집한 모델을 브라우저(IndexedDB)에 보관합니다. 서버로 전송되지 않습니다. 다른 PC로 옮기려면 전체 백업을 사용하세요.'), bar);
      const items = await userLibrary.list();
      const list = items.filter((it) => !q || `${it.name} ${it.tags.join(' ')} ${it.note}`.toLowerCase().includes(q));
      const tagSet = [...new Set(items.flatMap((i) => i.tags))];
      if (tagSet.length) body.appendChild(h('div', { class: 'chips' }, ...tagSet.map((t) => h('button', { class: 'chip', onclick: () => { search.value = t; q = t.toLowerCase(); render(); } }, '#' + t))));
      if (!list.length) { body.appendChild(h('div', { class: 'empty' }, h('div', { class: 'big' }, '🗃'), h('p', null, items.length ? '검색 결과가 없습니다.' : '아직 저장한 모델이 없습니다. 상단의 ⭐ 저장 버튼이나 위의 버튼으로 추가하세요.'))); return; }
      const grid = h('div', { class: 'card-grid' });
      for (const it of list) {
        const img = h('img', { class: 'thumb', alt: it.name }) as HTMLImageElement;
        const files = new Map(Object.entries(it.files));
        if (it.thumb) img.src = it.thumb;
        else requestThumb('u:' + it.id + ':' + it.updated, new TextDecoder().decode(files.get(it.main)!), img, files);
        const size = Object.values(it.files).reduce((s, d) => s + d.length, 0);
        grid.appendChild(h('div', { class: 'asset-card' }, img,
          h('div', { class: 'ac-body' },
            h('div', { class: 'ac-title' }, h('b', null, it.name)),
            it.note ? h('p', null, it.note) : null,
            h('div', { class: 'tags' }, ...it.tags.map((t) => h('span', { class: 'tag' }, t))),
            h('div', { class: 'small muted' }, `${Object.keys(it.files).length}개 파일 · ${formatBytes(size)} · ${new Date(it.updated).toLocaleDateString()}`)),
          h('div', { class: 'ac-actions' },
            h('button', { class: 'btn small primary', onclick: () => openItem(it, 'playground') }, '▶'),
            h('button', { class: 'btn small', onclick: () => openItem(it, 'viewer') }, '🔍'),
            h('button', { class: 'btn small', onclick: () => openItem(it, 'editor') }, '📝'),
            h('button', { class: 'btn small', tip: '이름·태그·메모 편집', onclick: () => editItem(it) }, '✎'),
            h('button', { class: 'btn small', tip: 'zip 다운로드', onclick: () => download(`${safeName(it.name)}.zip`, zipFiles(files, safeName(it.name)), 'application/zip') }, '⬇'),
            h('button', { class: 'btn small danger', tip: '삭제', onclick: async () => { if (await confirmDlg('삭제', `"${it.name}"을(를) 내 컬렉션에서 삭제할까요?`, '삭제', true)) { await userLibrary.del(it.id); render(); } } }, '🗑'))));
      }
      body.appendChild(grid);
    }
    function openItem(it: LibraryItem, page: string) { workspace.load({ name: it.name, main: it.main, files: it.files, source: 'library:' + it.id }); go(page); }
    function editItem(it: LibraryItem) {
      const name = h('input', { class: 'input', value: it.name, style: 'width:100%' }) as HTMLInputElement;
      const tags = h('input', { class: 'input', value: it.tags.join(', '), style: 'width:100%' }) as HTMLInputElement;
      const note = h('textarea', { class: 'input', rows: 3, style: 'width:100%' }, it.note) as HTMLTextAreaElement;
      modal({ title: '항목 편집', body: h('div', { class: 'form-col' }, h('label', { class: 'lbl' }, '이름'), name, h('label', { class: 'lbl' }, '태그'), tags, h('label', { class: 'lbl' }, '메모'), note),
        actions: [{ label: '취소' }, { label: '저장', primary: true, onClick: async () => { it.name = name.value; it.tags = tags.value.split(',').map((s) => s.trim()).filter(Boolean); it.note = note.value; await userLibrary.put(it); render(); } }] });
    }
    async function addFromFiles() {
      const f = await pickFiles({ multiple: true, accept: '.xml,.mjcf,.zip,.stl,.obj,.msh,.png' });
      if (!f.size) return;
      const n = await prompt('컬렉션에 추가', '이름', [...f.keys()][0].split('/').pop()!.replace(/\.\w+$/, ''));
      if (n === null) return;
      const r = await userLibrary.addFiles(n, f);
      if (!r) toast('MJCF(XML) 파일이 없습니다. URDF라면 먼저 URDF 변환기로 변환하세요', 'warn'); else { toast('추가했습니다', 'ok'); render(); }
    }
    async function addFromFolder() {
      const f = await pickFiles({ directory: true });
      if (!f.size) return;
      const n = await prompt('컬렉션에 추가', '이름', 'my_model');
      if (n === null) return;
      const r = await userLibrary.addFiles(n, f);
      if (!r) toast('MJCF(XML) 파일이 없습니다', 'warn'); else { toast('추가했습니다', 'ok'); render(); }
    }
    async function backup() {
      const items = await userLibrary.list();
      if (!items.length) { toast('백업할 항목이 없습니다', 'warn'); return; }
      const all = new Map<string, Uint8Array>();
      const meta = items.map((it) => ({ id: it.id, name: it.name, tags: it.tags, note: it.note, main: it.main, created: it.created, updated: it.updated, thumb: it.thumb }));
      all.set('collection.json', new TextEncoder().encode(JSON.stringify(meta, null, 1)));
      for (const it of items) for (const [p, d] of Object.entries(it.files)) all.set(`${it.id}/${p}`, d);
      download(`mujoco-studio-collection-${new Date().toISOString().slice(0, 10)}.zip`, zipFiles(all), 'application/zip');
    }
    async function restore() {
      const f = await pickFiles({ accept: '.zip', multiple: false });
      // readFileList already unzipped the archive
      const metaRaw = f.get('collection.json');
      if (!metaRaw) { toast('MuJoCo Studio 컬렉션 백업 파일이 아닙니다', 'error'); return; }
      const meta = JSON.parse(new TextDecoder().decode(metaRaw));
      let n = 0;
      for (const m of meta) {
        const files: Record<string, Uint8Array> = {};
        for (const [p, d] of f) if (p.startsWith(m.id + '/')) files[p.slice(m.id.length + 1)] = d;
        await userLibrary.put({ ...m, files });
        n++;
      }
      toast(`${n}개 항목을 복원했습니다`, 'ok');
      render();
      void unzip;
    }

    function renderOnline() {
      const status = h('div', { class: 'muted small' });
      const urlInp = h('input', { class: 'input', style: 'flex:1', placeholder: 'https://raw.githubusercontent.com/<user>/<repo>/<branch>/path/scene.xml 또는 github.com/.../blob/... 주소' }) as HTMLInputElement;
      const kinds = [...new Set(ONLINE_MODELS.map((m) => m.kind))];
      body.append(
        h('div', { class: 'callout info' }, 'ℹ️ 아래 모델은 Google DeepMind의 ', h('a', { href: 'https://github.com/google-deepmind/mujoco_menagerie', target: '_blank' }, 'MuJoCo Menagerie ↗'),
          ' 및 MuJoCo 공식 저장소에서 메시까지 자동으로 내려받습니다(인터넷 필요). 각 모델의 라이선스는 원 저장소를 따릅니다. 가져온 뒤 ⭐ 저장으로 내 컬렉션에 보관하면 오프라인에서도 쓸 수 있습니다.'),
        h('div', { class: 'row gap' }, urlInp, h('button', { class: 'btn primary', onclick: () => fetchUrl(urlInp.value) }, 'URL에서 가져오기'), helpBtn('library-online')),
        status);
      const grid = h('div', { class: 'card-grid compact' });
      for (const m of ONLINE_MODELS.filter((m) => !q || `${m.name} ${m.maker} ${m.kind} ${m.desc}`.toLowerCase().includes(q))) {
        grid.appendChild(h('div', { class: 'asset-card online' },
          h('div', { class: 'ac-body' },
            h('div', { class: 'ac-title' }, h('b', null, m.name), h('span', { class: 'tag' }, m.kind)),
            h('div', { class: 'small muted' }, m.maker), h('p', null, m.desc), h('code', { class: 'small' }, m.path)),
          h('div', { class: 'ac-actions' },
            h('button', { class: 'btn small primary', onclick: () => fetchOnline(m.repo === 'menagerie' ? MENAGERIE_BASE : MUJOCO_BASE, m.path, m.name, 'playground', status) }, '⬇ 가져와서 시뮬레이션'),
            h('button', { class: 'btn small', onclick: () => fetchOnline(m.repo === 'menagerie' ? MENAGERIE_BASE : MUJOCO_BASE, m.path, m.name, 'viewer', status) }, '뷰어'))));
      }
      body.append(h('div', { class: 'small muted' }, '분류: ' + kinds.join(' · ')), grid);
    }

    async function fetchUrl(url: string) {
      url = url.trim();
      if (!url) return;
      let m = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|tree)\/([^/]+)\/(.+)$/.exec(url);
      if (m) url = `https://raw.githubusercontent.com/${m[1]}/${m[2]}/${m[3]}/${m[4]}`;
      const mm = /^(https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[^/]+\/)(.+)$/.exec(url);
      const base = mm ? mm[1] : url.slice(0, url.lastIndexOf('/') + 1);
      const rel = mm ? mm[2] : url.slice(url.lastIndexOf('/') + 1);
      if (!/\.(xml|mjcf)$/i.test(rel)) { toast('MJCF(.xml) 파일 주소를 입력하세요', 'warn'); return; }
      await fetchOnline(base, rel, rel.split('/').pop()!.replace(/\.xml$/i, ''), 'viewer', body.querySelector('.muted.small') as HTMLElement);
    }

    async function fetchOnline(base: string, path: string, name: string, page: string, status: HTMLElement) {
      const prog = h('div', { class: 'progress' }, h('div', { class: 'bar' }));
      const label = h('div', { class: 'small' }, '준비 중…');
      const stat = h('div', { class: 'small muted' }, '');
      const ac = new AbortController();
      const dlg = modal({
        title: `${name} 가져오는 중`,
        body: h('div', null, label, prog, stat,
          h('p', { class: 'small muted' }, '응답이 12초 이상 멈춘 파일은 자동으로 다시 받고, 계속 실패하면 미러(jsDelivr)에서 받습니다. 한 번 받은 파일은 브라우저에 캐시되어 다음부터는 바로 열립니다.')),
        actions: [{ label: '취소', onClick: () => { ac.abort(); } }],
      });
      const t0 = performance.now();
      try {
        const res = await fetchModelTree(base, path, (p) => {
          if (!dlg.box.isConnected && !ac.signal.aborted) ac.abort(); // ✕/바깥 클릭으로 닫아도 취소
          label.textContent = `${p.msg} (${p.done}/${p.total})`;
          (prog.firstChild as HTMLElement).style.width = `${Math.round((p.done / Math.max(1, p.total)) * 100)}%`;
          const sec = (performance.now() - t0) / 1000;
          stat.textContent = `${formatBytes(p.bytes)} · ${sec.toFixed(0)}초${p.retries ? ` · 재시도 ${p.retries}회` : ''}`;
        }, ac.signal);
        if (ac.signal.aborted || !dlg.box.isConnected) { toast('가져오기를 취소했습니다', 'warn'); return; }
        label.textContent = '모델 불러오는 중…';
        await new Promise((r) => setTimeout(r, 30)); // 화면 갱신 후 컴파일
        dlg.close();
        workspace.load({ name, main: res.main, files: res.files, source: base + path });
        toast(`${name}: 파일 ${res.files.size}개를 가져왔습니다 (${((performance.now() - t0) / 1000).toFixed(1)}초)`, 'ok');
        go(page);
      } catch (e: any) {
        dlg.close();
        if (e?.name === 'AbortError') { toast('가져오기를 취소했습니다', 'warn'); status.textContent = '취소됨'; return; }
        toast('가져오기 실패: ' + e.message, 'error', 8000);
        status.textContent = '실패: ' + e.message;
      }
    }

    render();
    return () => {};
  },
};
