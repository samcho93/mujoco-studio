// Shared helpers for model pages.
import { compileXML, CompileResult, Names, JNT_NAMES, GEOM_NAMES, MjModel } from '../core/mujoco';
import { workspace } from '../core/workspace';
import { h, fmt } from '../ui/dom';
import { go } from '../core/actions';

export function compileWorkspace(): CompileResult {
  if (!workspace.hasModel) return { model: null, error: null, warnings: [], ms: 0 };
  return compileXML(workspace.xml, workspace.files, workspace.main);
}

export function errorBanner(err: string) {
  return h('div', { class: 'error-banner' },
    h('b', null, '⚠ 모델 컴파일 오류'),
    h('pre', null, err),
    h('div', { class: 'row gap' },
      h('button', { class: 'btn small', onclick: () => go('editor') }, 'MJCF 에디터에서 수정'),
      h('button', { class: 'btn small', 'data-help': 'faq-troubleshooting' }, '문제 해결 도움말')));
}

export interface TreeNode { id: number; name: string; children: TreeNode[]; joints: number[]; geoms: number[]; sites: number[] }

export function bodyTree(model: MjModel): TreeNode {
  const n = new Names(model);
  const nodes: TreeNode[] = [];
  for (let b = 0; b < model.nbody; b++) nodes.push({ id: b, name: n.body(b), children: [], joints: [], geoms: [], sites: [] });
  for (let b = 1; b < model.nbody; b++) nodes[model.body_parentid[b]].children.push(nodes[b]);
  for (let j = 0; j < model.njnt; j++) nodes[model.jnt_bodyid[j]].joints.push(j);
  for (let g = 0; g < model.ngeom; g++) nodes[model.geom_bodyid[g]].geoms.push(g);
  for (let s = 0; s < model.nsite; s++) nodes[model.site_bodyid[s]].sites.push(s);
  return nodes[0];
}

export function vec(a: ArrayLike<number>, i: number, n: number, d = 3) {
  const out: string[] = [];
  for (let k = 0; k < n; k++) out.push(fmt(a[i * n + k], d));
  return out.join('  ');
}

export function jointDesc(model: MjModel, j: number) {
  const names = new Names(model);
  const t = model.jnt_type[j];
  const lim = model.jnt_limited[j];
  const unit = t === 3 ? 'rad' : t === 2 ? 'm' : '';
  const dof = model.jnt_dofadr[j];
  return [
    ['이름', names.joint(j)],
    ['종류', JNT_NAMES[t]],
    ['축(로컬)', vec(model.jnt_axis, j, 3)],
    ['기준점(로컬)', vec(model.jnt_pos, j, 3)],
    ['범위', lim ? `${fmt(model.jnt_range[j * 2])} ~ ${fmt(model.jnt_range[j * 2 + 1])} ${unit}` : '제한 없음'],
    ['qpos 주소', String(model.jnt_qposadr[j])],
    ['감쇠(damping)', fmt(model.dof_damping?.[dof] ?? 0)],
    ['강성(stiffness)', fmt(model.jnt_stiffness[j])],
    ['아마추어(armature)', fmt(model.dof_armature?.[dof] ?? 0)],
  ];
}

export function geomDesc(model: MjModel, g: number) {
  const names = new Names(model);
  const t = model.geom_type[g];
  return [
    ['이름', names.geom(g)],
    ['종류', GEOM_NAMES[t]],
    ['크기(size)', vec(model.geom_size, g, 3)],
    ['위치(로컬)', vec(model.geom_pos, g, 3)],
    ['마찰(friction)', vec(model.geom_friction, g, 3, 4)],
    ['contype / conaffinity', `${model.geom_contype[g]} / ${model.geom_conaffinity[g]}`],
    ['condim', String(model.geom_condim[g])],
    ['group', String(model.geom_group[g])],
    ['rgba', vec(model.geom_rgba, g, 4, 2)],
  ];
}

export function kvTable(rows: (string | number)[][]) {
  return h('table', { class: 'kv' }, ...rows.map(([k, v]) => h('tr', null, h('th', null, String(k)), h('td', null, String(v)))));
}
