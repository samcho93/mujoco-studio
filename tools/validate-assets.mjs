// Validates every built-in asset in src/data/assets.ts against the real MuJoCo WASM build.
// Usage: node tools/validate-assets.mjs [--seconds 3] [--only id1,id2]
// Requires Node >= 22.18 / 23.6 (native TypeScript type stripping) to import the .ts file directly.
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const args = process.argv.slice(2);
const argVal = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const SIM_SECONDS = Number(argVal('--seconds', '3'));
const ONLY = argVal('--only', '')?.split(',').filter(Boolean) ?? [];

// Import the TS module: copy to a temp .mts so Node strips types as ESM regardless of package "type".
const src = path.join(root, 'src', 'data', 'assets.ts');
const tmp = path.join(os.tmpdir(), `mujoco-assets-${process.pid}.mts`);
fs.copyFileSync(src, tmp);
let assetsMod;
try {
  assetsMod = await import(pathToFileURL(tmp).href);
} finally {
  fs.rmSync(tmp, { force: true });
}
const { BUILTIN_ASSETS, ASSET_CATEGORIES } = assetsMod;

const mujoco = await (await import('@mujoco/mujoco')).default();

const WARN_NAMES = ['INERTIA', 'CONTACTFULL', 'CNSTRFULL', 'VGEOMFULL', 'BADQPOS', 'BADQVEL', 'BADQACC', 'BADCTRL'];
const SERIOUS = new Set(['CONTACTFULL', 'CNSTRFULL', 'BADQPOS', 'BADQVEL', 'BADQACC', 'BADCTRL']);

let failures = 0;
const problems = [];

// --- metadata checks ---
const ids = new Set();
const catIds = new Set(ASSET_CATEGORIES.map((c) => c.id));
for (const a of BUILTIN_ASSETS) {
  if (ids.has(a.id)) problems.push(`duplicate id: ${a.id}`);
  ids.add(a.id);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.id)) problems.push(`id not kebab-case: ${a.id}`);
  if (!catIds.has(a.category)) problems.push(`${a.id}: unknown category ${a.category}`);
  for (const k of ['name', 'nameEn', 'description', ...(a.hosted ? [] : ['xml'])]) if (!a[k]) problems.push(`${a.id}: empty ${k}`);
  if (/file=/.test(a.xml)) problems.push(`${a.id}: references an external file`);
}

const allFinite = (arr) => { for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) return false; return true; };

const rows = [];
for (const a of BUILTIN_ASSETS) {
  if (ONLY.length && !ONLY.includes(a.id)) continue;
  if (a.hosted) continue; // 사이트 호스팅 파일 묶음 모델은 models/ 의 Python 생성기에서 검증
  const row = { id: a.id, nbody: '-', ngeom: '-', nq: '-', nu: '-', nsensor: '-', nkey: '-', msPerSimSec: '-', status: 'OK', note: '' };
  let model, data;
  try {
    model = mujoco.MjModel.from_xml_string(a.xml);
    data = new mujoco.MjData(model);
    Object.assign(row, { nbody: model.nbody, ngeom: model.ngeom, nq: model.nq, nu: model.nu, nsensor: model.nsensor, nkey: model.nkey });

    // every keyframe must load and step a little without blowing up
    for (let k = 0; k < model.nkey; k++) {
      mujoco.mj_resetDataKeyframe(model, data, k);
      for (let i = 0; i < 250; i++) mujoco.mj_step(model, data);
      if (!allFinite(data.qpos)) throw new Error(`NaN/Inf after keyframe ${k}`);
    }
    mujoco.mj_resetData(model, data);

    const steps = Math.round(SIM_SECONDS / model.opt.timestep);
    const range = model.actuator_ctrlrange;
    const limited = model.actuator_ctrllimited;
    const t0 = performance.now();
    for (let s = 0; s < steps; s++) {
      // first half: 30% into the ctrl range, second half: release to 0 (clamped)
      for (let i = 0; i < model.nu; i++) {
        const lo = limited[i] ? range[2 * i] : -1, hi = limited[i] ? range[2 * i + 1] : 1;
        const v = s < steps / 2 ? lo + 0.3 * (hi - lo) : Math.min(hi, Math.max(lo, 0));
        data.ctrl[i] = v;
      }
      mujoco.mj_step(model, data);
    }
    const ms = performance.now() - t0;
    row.msPerSimSec = (ms / SIM_SECONDS).toFixed(1);

    if (!allFinite(data.qpos) || !allFinite(data.qvel)) throw new Error('NaN/Inf in qpos/qvel');
    // MuJoCo silently resets mjData on divergence (BADQACC/BADQVEL) -> time would not match
    if (Math.abs(data.time - steps * model.opt.timestep) > 1e-6) throw new Error(`simulation was reset at t<${SIM_SECONDS}s (instability)`);
    const warns = [];
    const nw = data.warning.size();
    for (let i = 0; i < nw; i++) {
      const w = data.warning.get(i);
      if (w && w.number > 0) warns.push(`${WARN_NAMES[i] ?? i}x${w.number}`);
      w?.delete?.();
    }
    if (warns.length) {
      row.note = warns.join(' ');
      if (warns.some((w) => SERIOUS.has(w.split('x')[0]))) row.status = 'WARN';
    }
    if (ms / SIM_SECONDS > 1000) { row.status = 'SLOW'; }
  } catch (e) {
    row.status = 'FAIL';
    row.note = String(e?.message ?? e).split('\n')[0];
  } finally {
    data?.delete();
    model?.delete();
  }
  if (row.status !== 'OK') failures++;
  rows.push(row);
}

const cols = ['id', 'nbody', 'ngeom', 'nq', 'nu', 'nsensor', 'nkey', 'msPerSimSec', 'status', 'note'];
const widths = cols.map((c) => Math.max(c.length, ...rows.map((r) => String(r[c]).length)));
const line = (vals) => vals.map((v, i) => String(v).padEnd(widths[i])).join('  ');
console.log(line(cols));
console.log(widths.map((w) => '-'.repeat(w)).join('  '));
for (const r of rows) console.log(line(cols.map((c) => r[c])));
console.log(`\n${rows.length} models checked, ${failures} with problems; ${BUILTIN_ASSETS.length} assets, ${ids.size} unique ids.`);
if (problems.length) { console.log('Metadata problems:\n  ' + problems.join('\n  ')); }
process.exit(failures || problems.length ? 1 : 0);
