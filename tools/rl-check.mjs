// 강화학습 환경 검증 도구 — 앱과 같은 코드(src/core/rl.ts, onnx.ts)를 Node 에서 실제 MuJoCo WASM 으로 돌린다.
//
//   node tools/rl-check.mjs asset:cart-pole --out 폴더 [--preset balance]     기본 명세(env.json)·기준 궤적(reference.json)·모델 내보내기
//   node tools/rl-check.mjs model.xml --out 폴더 [--spec env.json]
//   --gait 1   발을 자동으로 찾고 보행 보상(발 공중 시간·보행 박자)이 없으면 더함
//   node tools/rl-check.mjs asset:cart-pole --spec 폴더/env.json --onnx 폴더/policy.onnx [--episodes 10]   정책 평가
//
// 내보낸 폴더에서  python check_env.py  로 Python 환경과 값을 비교할 수 있다 (python/rl 의 파일을 복사해 둠).
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pos = [], opt = { out: '', preset: '', spec: '', onnx: '', episodes: '10', steps: '100', gait: '' };
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) { pos.push(a); continue; }
  if (!(a.slice(2) in opt)) { console.error('모르는 옵션: ' + a); process.exit(2); }
  opt[a.slice(2)] = process.argv[++i] ?? '';
}
if (!pos[0]) { console.error('사용법: node tools/rl-check.mjs <model.xml | asset:ID> [--out 폴더] [--preset walk|stand|balance|reach|custom] [--spec env.json] [--onnx policy.onnx]'); process.exit(2); }

async function importTs(rel) {
  const tmp = path.join(os.tmpdir(), `mjs-rl-${process.pid}-${path.basename(rel, '.ts')}.mts`);
  fs.copyFileSync(path.join(repo, rel), tmp);
  try { return await import(pathToFileURL(tmp).href); } finally { fs.rmSync(tmp, { force: true }); }
}
const rl = await importTs('src/core/rl.ts');
const M = await (await import('@mujoco/mujoco')).default();

let xml, srcDir = null, mainRel = 'model.xml';
if (pos[0].startsWith('asset:')) {
  const { BUILTIN_ASSETS } = await importTs('src/data/assets.ts');
  const a = BUILTIN_ASSETS.find((x) => x.id === pos[0].slice(6));
  if (!a?.xml) { console.error('라이브러리에 그런 내장 모델이 없습니다: ' + pos[0]); process.exit(2); }
  xml = a.xml;
} else {
  const p = path.resolve(pos[0]);
  xml = fs.readFileSync(p, 'utf8');
  srcDir = path.dirname(p);
  mainRel = path.basename(p);
}
M.FS.mkdir('/w');
if (srcDir) {
  const copy = (dir, to) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name), q = to + '/' + e.name;
      if (e.isDirectory()) { M.FS.mkdir(q); copy(p, q); } else M.FS.writeFile(q, fs.readFileSync(p));
    }
  };
  copy(srcDir, '/w');
} else M.FS.writeFile('/w/' + mainRel, xml);
const m = M.MjModel.from_xml_path('/w/' + mainRel);

let spec;
if (opt.spec) {
  const r = rl.sanitizeSpec(M, m, JSON.parse(fs.readFileSync(opt.spec, 'utf8')));
  for (const i of r.issues) console.warn('⚠ ' + i);
  spec = r.spec;
} else spec = rl.defaultSpec(M, m, opt.preset || undefined);
if (opt.gait && !spec.reward.some((t) => t.type === 'gait' || t.type === 'feet_air_time')) {
  spec.reward.push({ type: 'feet_air_time', weight: 1, target: 0.25 }, { type: 'gait', weight: 0.5 });
}
if ((!spec.feet || !spec.feet.length) && spec.reward.some((t) => t.type === 'gait' || t.type === 'feet_air_time')) {
  spec.feet = rl.detectFeet(M, m, spec);
  console.log('발 자동 찾기: ' + JSON.stringify(spec.feet));
}

const env = new rl.RlEnv(M, m, spec, undefined, 1);
console.log(`MuJoCo ${M.mj_versionString()} · 프리셋 ${spec.preset} · 관측 ${env.obsDim} · 행동 ${env.actDim} · 제어 ${(env.ctrlDt * 1000).toFixed(0)} ms · 최대 ${env.maxSteps} 스텝`);

const rnd = rl.mulberry32(7);
const randomAct = () => Array.from({ length: env.actDim }, () => 2 * rnd() - 1);
const zeroAct = () => new Array(env.actDim).fill(0);
for (const [label, f] of [['무작위 행동', randomAct], ['0 행동(기본 자세)', zeroAct]]) {
  const r = rl.evaluatePolicy(env, f, 10);
  console.log(`${label}: 평균 보상 ${r.meanReturn.toFixed(2)} ± ${r.stdReturn.toFixed(2)}, 평균 길이 ${r.meanLen.toFixed(0)}, ${Math.round(r.stepsPerSec)} 스텝/초, 끝 ${JSON.stringify(r.reasons)}`);
}

if (opt.onnx) {
  const { OnnxModel, policySpec } = await importTs('src/core/onnx.ts');
  const pol = OnnxModel.parse(new Uint8Array(fs.readFileSync(opt.onnx)));
  console.log(`정책: 입력 ${pol.inputName} [${pol.inputDims}] → 출력 ${pol.outputName} [${pol.outputDims}], 노드 ${pol.nodes.length}개 (${[...new Set(pol.nodes.map((n) => n.op))].join(', ')}), 명세 포함 ${policySpec(pol) ? '예' : '아니오'}`);
  const probe = Array.from({ length: env.obsDim }, (_, i) => Math.sin(i + 1));
  console.log('probe action: ' + JSON.stringify(Array.from(pol.run(probe)).map((v) => +v.toFixed(6))));
  const r = rl.evaluatePolicy(env, (o) => pol.run(o), Number(opt.episodes));
  console.log(`학습된 정책: 평균 보상 ${r.meanReturn.toFixed(2)} ± ${r.stdReturn.toFixed(2)}, 평균 길이 ${r.meanLen.toFixed(0)}, ${Math.round(r.stepsPerSec)} 스텝/초, 끝 ${JSON.stringify(r.reasons)}`);
}

if (opt.out) {
  const out = path.resolve(opt.out);
  fs.mkdirSync(path.join(out, 'model'), { recursive: true });
  if (srcDir) fs.cpSync(srcDir, path.join(out, 'model'), { recursive: true }); else fs.writeFileSync(path.join(out, 'model', mainRel), xml);
  const ref = rl.referenceRollout(env, Number(opt.steps));
  fs.writeFileSync(path.join(out, 'env.json'), JSON.stringify({ ...spec, model: 'model/' + mainRel }, null, 2));
  fs.writeFileSync(path.join(out, 'reference.json'), JSON.stringify({ mujoco: M.mj_versionString(), ...ref }));
  for (const f of fs.readdirSync(path.join(repo, 'python/rl'))) if (f.endsWith('.py')) fs.copyFileSync(path.join(repo, 'python/rl', f), path.join(out, f));
  console.log(`내보냄: ${out} (기준 궤적 ${ref.rewards.length} 스텝)`);
}
env.dispose();
