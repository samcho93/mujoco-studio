// App-wide actions shared by pages and the top bar.
import { workspace, findMainCandidates } from './workspace';
import { FileMap, download, zipFiles, safeName, pickFiles } from './files';
import { userLibrary } from './library';
import { h, modal, toast } from '../ui/dom';

export function go(route: string) { location.hash = '#/' + route; }

export async function openFiles(files: FileMap, opts: { name?: string; then?: string } = {}) {
  if (files.size === 0) return false;
  const cands = findMainCandidates(files);
  // pure mesh drop -> CAD import
  if (cands.length === 0) {
    if ([...files.keys()].some((p) => /\.(stl|obj|ply|glb|gltf|step|stp|iges|igs|3mf|dae)$/i.test(p))) {
      pendingCadFiles = files;
      go('cad');
      toast('메시/CAD 파일을 CAD 임포트로 보냈습니다', 'info');
      return true;
    }
    toast('XML/URDF 파일을 찾지 못했습니다', 'warn');
    return false;
  }
  const choose = (main: string) => {
    const isUrdf = /\.urdf$/i.test(main) || /<robot[\s>]/.test(new TextDecoder().decode(files.get(main)!.subarray(0, 3000)));
    if (isUrdf && opts.then !== 'keep') {
      pendingUrdf = { files, main };
      go('urdf');
      toast('URDF 파일입니다 — 변환기로 이동했습니다', 'info');
      return;
    }
    const name = opts.name ?? main.split('/').pop()!.replace(/\.(xml|mjcf|urdf)$/i, '');
    workspace.load({ name, main, files, source: 'upload' });
    toast(`"${name}" 을(를) 불러왔습니다 (${files.size}개 파일)`, 'ok');
    if (opts.then) go(opts.then);
  };
  if (cands.length > 1 && cands.filter((c) => /<mujoco|<robot/.test(new TextDecoder().decode(files.get(c)!.subarray(0, 3000)))).length > 1) {
    const sel = h('select', { class: 'input', style: 'width:100%' }, ...cands.map((c) => h('option', { value: c }, c))) as HTMLSelectElement;
    modal({
      title: '메인 파일 선택', body: h('div', null, h('p', null, '여러 개의 모델 파일이 있습니다. 불러올 메인 파일을 고르세요. (보통 scene.xml)'), sel),
      actions: [{ label: '취소' }, { label: '열기', primary: true, onClick: () => choose(sel.value) }],
    });
  } else choose(cands[0]);
  return true;
}

export let pendingUrdf: { files: FileMap; main: string } | null = null;
export let pendingCadFiles: FileMap | null = null;
export function takePendingUrdf() { const p = pendingUrdf; pendingUrdf = null; return p; }
export function takePendingCad() { const p = pendingCadFiles; pendingCadFiles = null; return p; }

export async function openDialog() {
  const files = await pickFiles({ accept: '.xml,.mjcf,.urdf,.zip,.stl,.obj,.msh,.png,.step,.stp,.iges,.igs,.ply,.glb,.gltf,.3mf,.dae', multiple: true });
  if (files.size) await openFiles(files);
}
export async function openFolderDialog() {
  const files = await pickFiles({ directory: true });
  if (files.size) await openFiles(files);
}

export function exportZip() {
  if (!workspace.hasModel) { toast('내보낼 모델이 없습니다', 'warn'); return; }
  const name = safeName(workspace.name);
  download(`${name}.zip`, zipFiles(workspace.files, name), 'application/zip');
  toast(`${name}.zip 을 다운로드했습니다`, 'ok');
}
export function exportXML() {
  if (!workspace.hasModel) return;
  download(workspace.main.split('/').pop()!, workspace.xml, 'application/xml');
}

export let thumbProvider: (() => string | undefined) | null = null;
export function setThumbProvider(f: (() => string | undefined) | null) { thumbProvider = f; }

export function saveToLibraryDialog() {
  if (!workspace.hasModel) { toast('저장할 모델이 없습니다', 'warn'); return; }
  const name = h('input', { class: 'input', value: workspace.name, style: 'width:100%' }) as HTMLInputElement;
  const tags = h('input', { class: 'input', placeholder: '예: 로봇팔, 테스트, 6축', style: 'width:100%' }) as HTMLInputElement;
  const note = h('textarea', { class: 'input', rows: 3, placeholder: '메모 (선택)', style: 'width:100%' }) as HTMLTextAreaElement;
  modal({
    title: '내 컬렉션에 저장', help: 'library',
    body: h('div', { class: 'form-col' },
      h('label', { class: 'lbl' }, '이름'), name, h('label', { class: 'lbl' }, '태그 (쉼표로 구분)'), tags, h('label', { class: 'lbl' }, '메모'), note,
      h('p', { class: 'muted small' }, `현재 워크스페이스의 파일 ${workspace.files.size}개가 브라우저(IndexedDB)에 저장됩니다.`)),
    actions: [{ label: '취소' }, {
      label: '저장', primary: true, onClick: async () => {
        const thumb = thumbProvider?.();
        await userLibrary.saveWorkspace(name.value || workspace.name, tags.value.split(',').map((s) => s.trim()).filter(Boolean), note.value, thumb);
        toast('내 컬렉션에 저장했습니다', 'ok');
      },
    }],
  });
}
