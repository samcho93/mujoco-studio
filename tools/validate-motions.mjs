// 에셋 라이브러리의 모델별 동작 스크립트(src/data/motions.ts)를 실제 MuJoCo WASM 으로 돌려 봅니다.
// Usage: node tools/validate-motions.mjs [--seconds 20] [--only asset-id[,..]] [--motion motion-id] [--trace 1]
// 출력: 동작마다 NaN 여부, 최상위 free 바디의 이동·회전·높이, 관절 범위, sim.log 메시지
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const args = process.argv.slice(2);
const argVal = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const SECONDS = Number(argVal('--seconds', '20'));
const ONLY = argVal('--only', '').split(',').filter(Boolean);
const MOTION = argVal('--motion', '');
const TRACE = Number(argVal('--trace', '0'));
const EVAL = argVal('--eval', '');

async function importTs(rel) {
  const tmp = path.join(os.tmpdir(), `mjs-${process.pid}-${path.basename(rel, '.ts')}.mts`);
  fs.copyFileSync(path.join(root, rel), tmp);
  try { return await import(pathToFileURL(tmp).href); } finally { fs.rmSync(tmp, { force: true }); }
}
globalThis.window ??= { addEventListener() {} };
const { BUILTIN_ASSETS } = await importTs('src/data/assets.ts');
const { MOTION_SETS } = await importTs('src/data/motions.ts');
const { compileControl, makeSim } = await importTs('src/core/scriptRuntime.ts');
const mujoco = await (await import('@mujoco/mujoco')).default();

const yawOfQ = (q, a) => Math.atan2(2 * (q[a] * q[a + 3] + q[a + 1] * q[a + 2]), 1 - 2 * (q[a + 2] ** 2 + q[a + 3] ** 2));
let fails = 0;
for (const set of MOTION_SETS) {
  for (const id of set.assets) {
    if (ONLY.length && !ONLY.includes(id)) continue;
    const a = BUILTIN_ASSETS.find((x) => x.id === id);
    if (!a) { console.log(`!! unknown asset ${id}`); fails++; continue; }
    // 호스팅 에셋: public/<dir> 의 파일을 WASM 가상 파일시스템에 복사해 두고 경로로 연다
    let hostedPath = '';
    if (a.hosted) {
      const src = path.join(root, 'public', a.hosted.dir), dst = '/h/' + id;
      if (!mujoco.FS.analyzePath(dst).exists) {
        if (!mujoco.FS.analyzePath('/h').exists) mujoco.FS.mkdir('/h');
        mujoco.FS.mkdir(dst);
        const copy = (p, q) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) { const pp = path.join(p, e.name), qq = q + '/' + e.name; if (e.isDirectory()) { mujoco.FS.mkdir(qq); copy(pp, qq); } else if (/\.(xml|obj|stl|msh|skn|png|hf|bin)$/i.test(e.name)) mujoco.FS.writeFile(qq, fs.readFileSync(pp)); } };
        copy(src, dst);
      }
      hostedPath = dst + '/' + a.hosted.main;
    }
    for (const mo of set.motions) {
      if (MOTION && mo.id !== MOTION) continue;
      const m = hostedPath ? mujoco.MjModel.from_xml_path(hostedPath) : mujoco.MjModel.from_xml_string(a.xml);
      const d = new mujoco.MjData(m);
      if (m.nkey) mujoco.mj_resetDataKeyframe(m, d, 0);
      mujoco.mj_forward(m, d);
      const logs = [];
      let status = 'OK';
      // 최상위 free 바디
      let fb = -1, qa = -1;
      for (let j = 0; j < m.njnt; j++) if (m.jnt_type[j] === 0 && m.body_parentid[m.jnt_bodyid[j]] === 0) { fb = m.jnt_bodyid[j]; qa = m.jnt_qposadr[j]; break; }
      const p0 = fb >= 0 ? [d.qpos[qa], d.qpos[qa + 1], d.qpos[qa + 2], yawOfQ(d.qpos, qa + 3)] : null;
      let zmin = Infinity, zmax = -Infinity, yawAcc = 0, lastYaw = p0?.[3] ?? 0;
      const hinge = [];
      for (let j = 0; j < Math.min(m.njnt, 8); j++) if (m.jnt_type[j] >= 2) hinge.push({ j, qa: m.jnt_qposadr[j], lo: Infinity, hi: -Infinity });
      try {
        const f = compileControl(mo.code, m, (s) => logs.push(`${d.time.toFixed(1)}s ${s}`));
        const es = makeSim(m); es._setData(d);
        const ev = EVAL ? new Function('sim', 'd', 'm', 'return ' + EVAL) : null;
        const steps = Math.round(SECONDS / m.opt.timestep);
        let nextTrace = 0;
        for (let s = 0; s < steps; s++) {
          d.xfrc_applied.fill(0);   // 앱과 같음: 외력은 매 스텝 새로 씀
          f(m, d, d.time);
          mujoco.mj_step(m, d);
          if (s % 20 === 0) {
            if (!Number.isFinite(d.qpos[0]) || !Number.isFinite(d.qvel[0])) { status = 'NaN'; break; }
            if (fb >= 0) { const z = d.qpos[qa + 2]; zmin = Math.min(zmin, z); zmax = Math.max(zmax, z); const y = yawOfQ(d.qpos, qa + 3); yawAcc += Math.atan2(Math.sin(y - lastYaw), Math.cos(y - lastYaw)); lastYaw = y; }
            for (const hj of hinge) { const q = d.qpos[hj.qa]; hj.lo = Math.min(hj.lo, q); hj.hi = Math.max(hj.hi, q); }
            if (TRACE && d.time >= nextTrace) {
              nextTrace += TRACE;
              const fp = fb >= 0 ? `pos ${d.qpos[qa].toFixed(2)},${d.qpos[qa + 1].toFixed(2)},${d.qpos[qa + 2].toFixed(3)} yaw ${(yawAcc * 57.3).toFixed(0)}°` : '';
              console.log(`     t=${d.time.toFixed(1)} ${fp} q=[${hinge.map((h) => d.qpos[h.qa].toFixed(2)).join(' ')}] ctrl=[${Array.from(d.ctrl).slice(0, 8).map((x) => x.toFixed(2)).join(' ')}]${ev ? ' | ' + JSON.stringify(ev(es, d, m), (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)) : ''}`);
            }
          }
        }
      } catch (e) { status = 'ERR ' + e.message; }
      if (status !== 'OK') fails++;
      let info = '';
      if (fb >= 0) info = `move ${(d.qpos[qa] - p0[0]).toFixed(2)},${(d.qpos[qa + 1] - p0[1]).toFixed(2)} turn ${(yawAcc * 57.3).toFixed(0)}° z ${zmin.toFixed(3)}..${zmax.toFixed(3)}`;
      if (hinge.length) info += ` joints ${hinge.slice(0, 4).map((h) => `${h.lo.toFixed(2)}..${h.hi.toFixed(2)}`).join(' ')}`;
      console.log(`${status === 'OK' ? 'ok' : '!!'} ${id} / ${mo.id} (${mo.name}): ${status} ${info}`);
      for (const l of logs.slice(0, 12)) console.log('     · ' + l);
      if (logs.length > 12) console.log(`     · … (${logs.length - 12} more)`);
      m.delete(); d.delete();
    }
  }
}
console.log(fails ? `\n${fails} problem(s)` : '\nall motions ran');
process.exit(fails ? 1 : 0);
