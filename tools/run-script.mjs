// MJCF 파일 하나 + 컨트롤러 스크립트(.js) 하나를 실제 MuJoCo WASM 으로 돌려 봅니다 (앱과 같은 실행기 사용).
// Usage:
//   node tools/run-script.mjs model.xml                      모델 정보만 (액추에이터·관절·센서·바디 이름과 범위)
//   node tools/run-script.mjs model.xml script.js [--seconds 20] [--trace 1] [--keys w,shift] [--root 폴더]
// --keys 는 처음부터 끝까지 누르고 있을 키, --root 는 메시·include 파일까지 들어 있는 폴더 (기본: XML 이 있는 폴더)
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pos = [], opt = { seconds: '20', trace: '0', keys: '', root: '' };
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) { pos.push(a); continue; }
  if (!(a.slice(2) in opt)) { console.error('모르는 옵션: ' + a); process.exit(2); }
  opt[a.slice(2)] = process.argv[++i] ?? '';
}
if (!pos[0]) { console.error('사용법: node tools/run-script.mjs model.xml [script.js] [--seconds 20] [--trace 1] [--keys w,shift] [--root 폴더]'); process.exit(2); }
const SECONDS = Number(opt.seconds), TRACE = Number(opt.trace);
if (!(SECONDS > 0) || !(TRACE >= 0)) { console.error('--seconds 는 0보다 큰 수, --trace 는 0 이상의 수여야 합니다'); process.exit(2); }

const listeners = {};
globalThis.window ??= { addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); } };
const tmp = path.join(os.tmpdir(), `mjs-run-${process.pid}.mts`);
fs.copyFileSync(path.join(repo, 'src/core/scriptRuntime.ts'), tmp);
let rt;
try { rt = await import(pathToFileURL(tmp).href); } finally { fs.rmSync(tmp, { force: true }); }
const mujoco = await (await import('@mujoco/mujoco')).default();

// XML 이 있는 폴더의 모델 파일을 WASM 파일 시스템에 복사 (include·메시·텍스처)
const xml = path.resolve(pos[0]), root = path.resolve(opt.root || path.dirname(xml));
const rel = path.relative(root, xml).replace(/\\/g, '/');
if (rel.startsWith('..') || path.isAbsolute(rel)) { console.error('XML 이 --root 폴더 안에 있어야 합니다'); process.exit(2); }
mujoco.FS.mkdir('/w');
const copy = (dir, to) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name), q = `${to}/${e.name}`;
    if (e.isDirectory()) { mujoco.FS.mkdir(q); copy(p, q); }
    else if (/\.(xml|mjcf|urdf|obj|stl|msh|skn|png|hf|bin|ktx)$/i.test(e.name)) mujoco.FS.writeFile(q, fs.readFileSync(p));
  }
};
copy(root, '/w');
let m;
try { m = mujoco.MjModel.from_xml_path('/w/' + rel); } catch (e) { console.error('모델 컴파일 실패: ' + (e.message ?? e)); process.exit(1); }
if (!m) { console.error('모델 컴파일 실패'); process.exit(1); }
const d = new mujoco.MjData(m);
if (m.nkey) mujoco.mj_resetDataKeyframe(m, d, 0); else mujoco.mj_resetData(m, d);   // 앱의 리셋과 같음
mujoco.mj_forward(m, d);

const td = new TextDecoder();
const nm = (adr) => { let e = adr; while (m.names[e]) e++; return td.decode(new Uint8Array(m.names.slice(adr, e))) || '(이름 없음)'; };
const f3 = (x) => Number(x).toFixed(3);
const JT = ['free', 'ball', 'slide', 'hinge'];

if (!pos[1]) {
  console.log(`timestep ${m.opt.timestep}  nq ${m.nq}  nv ${m.nv}  nu ${m.nu}  keyframe ${m.nkey}`);
  console.log('\n액추에이터 — sim.set(이름, 값)');
  for (let i = 0; i < m.nu; i++) {
    // gain 과 bias 로 종류 추정: position = -kp 가 관절 위치에, velocity = -kv 가 속도에 걸림
    const g = m.actuator_gainprm, b = m.actuator_biasprm, gn = g.length / m.nu, bn = b.length / m.nu;
    const kind = b[i * bn + 1] ? `position형 (kp ${f3(g[i * gn])})` : b[i * bn + 2] ? `velocity형 (kv ${f3(g[i * gn])})` : `motor형 (gain ${f3(g[i * gn])})`;
    const tr = m.actuator_trntype[i] === 0 ? ' → 관절 ' + nm(m.name_jntadr[m.actuator_trnid[2 * i]]) : '';
    console.log(`  ${i} ${nm(m.name_actuatoradr[i])}  ${kind}${tr}  ctrlrange ${m.actuator_ctrllimited[i] ? `${f3(m.actuator_ctrlrange[2 * i])} ~ ${f3(m.actuator_ctrlrange[2 * i + 1])}` : '없음'}  시작값 ${f3(d.ctrl[i])}`);
  }
  console.log('\n관절 — sim.qpos(이름), sim.qvel(이름)');
  for (let j = 0; j < m.njnt; j++) {
    const a = m.jnt_qposadr[j], t = m.jnt_type[j], n = [7, 4, 1, 1][t];
    console.log(`  ${j} ${nm(m.name_jntadr[j])}  ${JT[t]}  qpos[${a}${n > 1 ? '..' + (a + n - 1) : ''}] qvel[${m.jnt_dofadr[j]}..]  축 ${[0, 1, 2].map((k) => f3(m.jnt_axis[3 * j + k])).join(' ')}  범위 ${m.jnt_limited[j] ? `${f3(m.jnt_range[2 * j])} ~ ${f3(m.jnt_range[2 * j + 1])}` : '없음'}  시작값 ${Array.from({ length: n }, (_, k) => f3(d.qpos[a + k])).join(' ')}`);
  }
  console.log('\n센서 — sim.sensor(이름), sim.sensorv(이름)');
  for (let s = 0; s < m.nsensor; s++) console.log(`  ${s} ${nm(m.name_sensoradr[s])}  값 ${m.sensor_dim[s]}개`);
  console.log('\n바디 — sim.pos(이름), sim.yaw(이름)');
  for (let b = 1; b < m.nbody; b++) console.log(`  ${b} ${nm(m.name_bodyadr[b])}  부모 ${nm(m.name_bodyadr[m.body_parentid[b]])}  질량 ${f3(m.body_mass[b])}  시작 위치 ${[0, 1, 2].map((k) => f3(d.xpos[3 * b + k])).join(' ')}`);
  process.exit(0);
}

const code = fs.readFileSync(pos[1], 'utf8');
const bad = rt.checkSyntax(code);
if (bad) { console.error('문법 오류: ' + bad.msg); process.exit(1); }
const meta = rt.scriptMeta(code, path.basename(pos[1], '.js'));
console.log(`${meta.name} — ${meta.desc || '(설명 없음)'}${meta.keys ? `  [${meta.keys}]` : ''}`);

let free = -1;
for (let j = 0; j < m.njnt; j++) if (m.jnt_type[j] === 0) { free = m.jnt_qposadr[j]; break; }
const tilt = () => Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (d.qpos[free + 4] ** 2 + d.qpos[free + 5] ** 2)))) * 180 / Math.PI;
const p0 = free >= 0 ? [d.qpos[free], d.qpos[free + 1]] : null;
let zmin = Infinity, zmax = -Infinity, tmax = 0, status = 'OK', next = 0;
const cmin = new Array(m.nu).fill(Infinity), cmax = new Array(m.nu).fill(-Infinity), sat = new Array(m.nu).fill(0);
const steps = Math.round(SECONDS / m.opt.timestep);
let done = 0;
try {
  const control = rt.compileControl(code, m, (s) => console.log(`  [${d.time.toFixed(2)}s] ${s}`));
  for (const key of opt.keys.split(',').filter(Boolean)) for (const fn of listeners.keydown ?? []) fn({ key: key === 'shift' ? 'Shift' : key, target: null });
  for (; done < steps; done++) {
    d.xfrc_applied.fill(0);            // 앱과 같음: 외력은 매 스텝 새로 씀
    control(m, d, d.time);
    for (let i = 0; i < m.nu; i++) {
      const c = d.ctrl[i]; cmin[i] = Math.min(cmin[i], c); cmax[i] = Math.max(cmax[i], c);
      if (!Number.isFinite(c)) throw new Error(`액추에이터 '${nm(m.name_actuatoradr[i])}' 입력이 ${c} 입니다`);
      if (m.actuator_ctrllimited[i] && (c <= m.actuator_ctrlrange[2 * i] || c >= m.actuator_ctrlrange[2 * i + 1])) sat[i]++;
    }
    const before = d.time;
    mujoco.mj_step(m, d);
    if (d.time <= before || !d.qpos.every(Number.isFinite) || !d.qvel.every(Number.isFinite)) { status = '불안정 (NaN 또는 MuJoCo 자동 리셋)'; break; }
    if (free >= 0) { const z = d.qpos[free + 2]; zmin = Math.min(zmin, z); zmax = Math.max(zmax, z); tmax = Math.max(tmax, tilt()); }
    if (TRACE && d.time >= next) {
      next += TRACE;
      console.log(`  t=${d.time.toFixed(1)}${free >= 0 ? `  위치 ${[0, 1, 2].map((k) => f3(d.qpos[free + k])).join(' ')}  기울기 ${tilt().toFixed(1)}°` : ''}  ctrl ${Array.from(d.ctrl).slice(0, 12).map((x) => x.toFixed(2)).join(' ')}`);
    }
  }
} catch (e) { status = '오류: ' + e.message; }

console.log(`\n결과: ${status}  (${(done * m.opt.timestep).toFixed(1)} / ${SECONDS} s)`);
if (free >= 0 && zmin < Infinity) console.log(`몸통: 이동 ${f3(d.qpos[free] - p0[0])}, ${f3(d.qpos[free + 1] - p0[1])} m  높이 ${f3(zmin)} ~ ${f3(zmax)}  최대 기울기 ${tmax.toFixed(1)}°`);
for (let i = 0; i < m.nu && done; i++) console.log(`  ${nm(m.name_actuatoradr[i])}: 입력 ${f3(cmin[i])} ~ ${f3(cmax[i])}${sat[i] ? `  한계에 걸린 시간 ${(100 * sat[i] / done).toFixed(0)}%` : ''}`);
process.exit(status === 'OK' ? 0 : 1);
