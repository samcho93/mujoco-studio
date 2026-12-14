// File I/O helpers: drag & drop (incl. folders), zip, downloads
import { unzipSync, zipSync } from 'fflate';

export type FileMap = Map<string, Uint8Array>;

export async function readFileList(list: FileList | File[]): Promise<FileMap> {
  const out: FileMap = new Map();
  for (const f of Array.from(list)) {
    const path = ((f as any).webkitRelativePath || f.name).replace(/\\/g, '/');
    await addFile(out, path, f);
  }
  return stripCommonRoot(out);
}

async function addFile(out: FileMap, path: string, f: File) {
  const buf = new Uint8Array(await f.arrayBuffer());
  if (/\.zip$/i.test(path)) {
    for (const [p, d] of unzip(buf)) out.set(p, d);
  } else out.set(path, buf);
}

export function unzip(buf: Uint8Array): FileMap {
  const raw = unzipSync(buf);
  const out: FileMap = new Map();
  for (const [p, d] of Object.entries(raw)) {
    if (p.endsWith('/') || p.startsWith('__MACOSX') || /(^|\/)\./.test(p)) continue;
    out.set(p, d);
  }
  return stripCommonRoot(out);
}

/** If every path shares the same first folder, strip it. */
export function stripCommonRoot(files: FileMap): FileMap {
  const paths = [...files.keys()];
  if (paths.length === 0) return files;
  const first = paths[0].split('/');
  if (first.length < 2) return files;
  const root = first[0] + '/';
  if (!paths.every((p) => p.startsWith(root) && p.split('/').length > 1)) return files;
  const out: FileMap = new Map();
  for (const [p, d] of files) out.set(p.slice(root.length), d);
  return stripCommonRoot(out);
}

/** Read DataTransfer items including directories (Chrome/Edge/Firefox). */
export async function readDataTransfer(dt: DataTransfer): Promise<FileMap> {
  const out: FileMap = new Map();
  const entries: any[] = [];
  for (const item of Array.from(dt.items)) {
    const e = (item as any).webkitGetAsEntry?.();
    if (e) entries.push(e);
  }
  if (entries.length === 0) return readFileList(dt.files);
  const walk = async (entry: any, prefix: string): Promise<void> => {
    if (entry.isFile) {
      const f: File = await new Promise((res, rej) => entry.file(res, rej));
      await addFile(out, prefix + entry.name, f);
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      let batch: any[];
      do {
        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
        for (const c of batch) await walk(c, prefix + entry.name + '/');
      } while (batch.length > 0);
    }
  };
  for (const e of entries) await walk(e, '');
  return stripCommonRoot(out);
}

export function pickFiles(opts: { accept?: string; multiple?: boolean; directory?: boolean } = {}): Promise<FileMap> {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    if (opts.accept) inp.accept = opts.accept;
    inp.multiple = opts.multiple ?? true;
    if (opts.directory) (inp as any).webkitdirectory = true;
    inp.onchange = async () => resolve(inp.files ? await readFileList(inp.files) : new Map());
    inp.click();
  });
}

export function download(name: string, data: Uint8Array | string | Blob, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data as any], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function zipFiles(files: FileMap, root = ''): Uint8Array {
  const obj: Record<string, Uint8Array> = {};
  for (const [p, d] of files) obj[(root ? root + '/' : '') + p] = d;
  return zipSync(obj, { level: 6 });
}

export function safeName(s: string) {
  return s.replace(/[^\w\-가-힣.]+/g, '_').replace(/^_+|_+$/g, '') || 'model';
}

export function formatBytes(n: number) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}
