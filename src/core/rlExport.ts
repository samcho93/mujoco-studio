// 강화학습 학습 패키지(zip) 만들기: 모델 파일 + env.json + 기준 궤적 + Python 학습 스크립트
import envPy from '../../python/rl/studio_env.py?raw';
import trainPy from '../../python/rl/train.py?raw';
import exportPy from '../../python/rl/export_onnx.py?raw';
import playPy from '../../python/rl/play.py?raw';
import checkPy from '../../python/rl/check_env.py?raw';
import livePy from '../../python/rl/live.py?raw';
import readme from '../../python/rl/README.md?raw';
import trainBat from '../../python/rl/train.bat?raw';
import playBat from '../../python/rl/play.bat?raw';
import { RlEnv, referenceRollout, type RlSpec } from './rl';
import { mj, compileXML } from './mujoco';
import { workspace } from './workspace';
import { zipFiles, safeName } from './files';

const enc = new TextEncoder();
const crlf = (s: string) => s.replace(/\r?\n/g, '\r\n');

/** 학습 패키지 파일들 (경로 → 내용). 폴더 이름도 돌려줌 */
export function buildTrainingPackage(spec: RlSpec): { root: string; files: Map<string, Uint8Array> } {
  const M = mj();
  const r = compileXML(workspace.xml, workspace.files, workspace.main);
  if (!r.model) throw new Error(r.error ?? '모델 컴파일 실패');
  let ref;
  const env = new RlEnv(M, r.model, spec);
  try { ref = referenceRollout(env, 100); } finally { env.dispose(); r.model.delete(); }
  const files = new Map<string, Uint8Array>();
  for (const [p, d] of workspace.files) if (!p.startsWith('rl/')) files.set('model/' + p, d);
  const ver = M.mj_versionString();
  files.set('env.json', enc.encode(JSON.stringify({ ...spec, model: 'model/' + workspace.main, name: workspace.name }, null, 2)));
  files.set('reference.json', enc.encode(JSON.stringify({ mujoco: ver, ...ref })));
  files.set('studio_env.py', enc.encode(envPy));
  files.set('train.py', enc.encode(trainPy));
  files.set('export_onnx.py', enc.encode(exportPy));
  files.set('play.py', enc.encode(playPy));
  files.set('check_env.py', enc.encode(checkPy));
  files.set('live.py', enc.encode(livePy));
  files.set('README.md', enc.encode(readme));
  files.set('train.bat', enc.encode(crlf(trainBat)));
  files.set('play.bat', enc.encode(crlf(playBat)));
  // 브라우저와 같은 MuJoCo 버전으로 고정 (버전이 다르면 물리 결과가 조금씩 달라짐)
  files.set('requirements.txt', enc.encode(`mujoco==${ver}\ngymnasium>=1.0\nstable-baselines3>=2.3\nnumpy\nonnx\nonnxruntime\ntqdm\nrich\n`));
  return { root: safeName(workspace.name) + '_rl', files };
}

export function trainingZip(spec: RlSpec): { name: string; data: Uint8Array } {
  const { root, files } = buildTrainingPackage(spec);
  return { name: root + '.zip', data: zipFiles(files, root) };
}
