// Built-in asset library for MuJoCo Studio.
// All models are original, fully self-contained MJCF (primitive geoms, builtin textures, inline meshes only).
// Validate with: node tools/validate-assets.mjs

export type AssetCategory = 'basic' | 'mechanism' | 'robot' | 'physics' | 'environment';

export interface BuiltinAsset {
  id: string;
  name: string;
  nameEn: string;
  category: AssetCategory;
  description: string;
  tags: string[];
  features: string[];
  xml: string;
  /** 사이트에 함께 올린 파일 묶음(메시·텍스처)으로 된 모델: public/<dir> 의 <main> 을 받아서 연다 */
  hosted?: { dir: string; main: string; size: string; thumb: string };
}

export const ASSET_CATEGORIES: { id: AssetCategory; label: string; desc: string }[] = [
  { id: 'basic', label: '기초 도형', desc: '기본 geom 유형, 마찰, 반발, 재질을 보여주는 입문용 장면' },
  { id: 'mechanism', label: '기구/메커니즘', desc: '진자, 링크 기구, 기어, 스프링, 도르래 등 고전 역학 메커니즘' },
  { id: 'robot', label: '로봇', desc: '로봇 팔, 그리퍼, 이동 로봇, 보행 로봇' },
  { id: 'physics', label: '물리 현상', desc: '도미노, 적층, 로프, 천, 유체 저항, 자이로 효과 등 물리 데모' },
  { id: 'environment', label: '환경/지형', desc: '높이맵 지형, 장애물 코스, 실내 장면' },
];

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** format a number compactly for XML */
function f(x: number): string {
  const r = Math.round(x * 10000) / 10000;
  return (Object.is(r, -0) ? 0 : r).toString();
}

/** deterministic pseudo-random generator (so the XML is stable) */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** quaternion for yaw (about z) followed by local pitch (about y) */
function quatYawPitch(yaw: number, pitch: number): string {
  const a = Math.cos(yaw / 2), b = Math.sin(yaw / 2);
  const c = Math.cos(pitch / 2), d = Math.sin(pitch / 2);
  return `${f(a * c)} ${f(-b * d)} ${f(a * d)} ${f(b * c)}`;
}

interface SceneOpts {
  model: string;
  timestep?: number;
  option?: string;
  optionBody?: string;
  compiler?: string;
  size?: string;
  defaults?: string;
  assets?: string;
  world: string;
  after?: string;
  center?: string;
  extent?: number;
  floorSize?: number;
  floor?: boolean;
  azimuth?: number;
  elevation?: number;
}

/** wraps a worldbody with the common scene: skybox, checker floor, lights, visual hints */
function scene(o: SceneOpts): string {
  const fs = o.floorSize ?? 5;
  const floor = o.floor === false
    ? ''
    : `    <geom name="floor" type="plane" size="${fs} ${fs} 0.05" material="grid" condim="3"/>\n`;
  return `<mujoco model="${o.model}">
  <compiler angle="radian" autolimits="true" ${o.compiler ?? ''}/>
  <option timestep="${o.timestep ?? 0.002}" ${o.option ?? ''}${o.optionBody ? `>${o.optionBody}</option>` : '/>'}
${o.size ? `  <size ${o.size}/>\n` : ''}  <statistic center="${o.center ?? '0 0 0.5'}" extent="${o.extent ?? 2}"/>
  <visual>
    <headlight ambient="0.3 0.3 0.3" diffuse="0.55 0.55 0.55" specular="0.1 0.1 0.1"/>
    <rgba haze="0.15 0.25 0.35 1"/>
    <global azimuth="${o.azimuth ?? 130}" elevation="${o.elevation ?? -25}" offwidth="1280" offheight="720"/>
    <quality shadowsize="4096"/>
  </visual>
  <asset>
    <texture name="skybox" type="skybox" builtin="gradient" rgb1="0.35 0.5 0.7" rgb2="0 0 0" width="512" height="3072"/>
    <texture name="grid" type="2d" builtin="checker" rgb1=".2 .3 .4" rgb2=".1 .15 .2" width="512" height="512" mark="edge" markrgb=".8 .8 .8"/>
    <material name="grid" texture="grid" texrepeat="${fs * 2} ${fs * 2}" texuniform="false" reflectance="0.2"/>
${o.assets ?? ''}
  </asset>
${o.defaults ? `  <default>\n${o.defaults}\n  </default>\n` : ''}  <worldbody>
    <light name="key_light" pos="0 -1 5" dir="0 0.2 -1" diffuse="0.8 0.8 0.8" specular="0.3 0.3 0.3" directional="true" castshadow="true"/>
    <light name="fill_light" pos="3 3 4" dir="-0.6 -0.6 -1" diffuse="0.25 0.25 0.3" castshadow="false"/>
${floor}${o.world}
  </worldbody>
${o.after ?? ''}
</mujoco>
`;
}

// ---------------------------------------------------------------------------
// reusable parts
// ---------------------------------------------------------------------------

/** 4-wheel skid-steer rover: returns the body XML plus tendons/actuators/sensors */
function rover(p: string, pos: string, rgba = '0.95 0.6 0.15 1') {
  const wheel = (n: string, x: number, y: number) => `
      <body name="${p}_wheel_${n}" pos="${f(x)} ${f(y)} -0.02">
        <joint name="${p}_${n}" type="hinge" axis="0 1 0" damping="0.01" armature="0.005"/>
        <geom name="${p}_tire_${n}" type="cylinder" size="0.07 0.025" euler="1.5708 0 0" rgba="0.12 0.12 0.12 1" mass="0.25" friction="1.2 0.02 0.001"/>
        <geom name="${p}_hub_${n}" type="cylinder" size="0.03 0.028" euler="1.5708 0 0" rgba="0.75 0.75 0.75 1" contype="0" conaffinity="0" mass="0.01"/>
      </body>`;
  const body = `
    <body name="${p}_chassis" pos="${pos}">
      <freejoint name="${p}_root"/>
      <geom name="${p}_body" type="box" size="0.18 0.1 0.035" rgba="${rgba}" mass="2"/>
      <geom name="${p}_cabin" type="box" size="0.07 0.07 0.03" pos="-0.03 0 0.06" rgba="0.2 0.25 0.3 1" mass="0.2"/>
      <geom name="${p}_lamp_l" type="sphere" size="0.015" pos="0.18 0.06 0.01" rgba="1 1 0.7 1" contype="0" conaffinity="0" mass="0.001"/>
      <geom name="${p}_lamp_r" type="sphere" size="0.015" pos="0.18 -0.06 0.01" rgba="1 1 0.7 1" contype="0" conaffinity="0" mass="0.001"/>
      <site name="${p}_imu" pos="0 0 0"/>
      <camera name="${p}_onboard" pos="-0.5 0 0.3" xyaxes="0 -1 0 0.4 0 1" mode="trackcom"/>${wheel('fl', 0.12, 0.14)}${wheel('rl', -0.12, 0.14)}${wheel('fr', 0.12, -0.14)}${wheel('rr', -0.12, -0.14)}
    </body>`;
  const tendon = `
    <fixed name="${p}_left_drive"><joint joint="${p}_fl" coef="1"/><joint joint="${p}_rl" coef="1"/></fixed>
    <fixed name="${p}_right_drive"><joint joint="${p}_fr" coef="1"/><joint joint="${p}_rr" coef="1"/></fixed>`;
  const actuator = `
    <velocity name="${p}_left_speed" tendon="${p}_left_drive" kv="1" ctrlrange="-30 30" forcerange="-6 6"/>
    <velocity name="${p}_right_speed" tendon="${p}_right_drive" kv="1" ctrlrange="-30 30" forcerange="-6 6"/>`;
  const sensor = `
    <framepos name="${p}_position" objtype="body" objname="${p}_chassis"/>
    <accelerometer name="${p}_accel" site="${p}_imu"/>
    <gyro name="${p}_gyro" site="${p}_imu"/>
    <jointvel name="${p}_fl_speed" joint="${p}_fl"/>
    <jointvel name="${p}_fr_speed" joint="${p}_fr"/>`;
  return { body, tendon, actuator, sensor };
}

/** ring made of capsules in a plane: plane 'xy' | 'xz' */
function ring(name: string, r: number, plane: 'xy' | 'xz', segs: number, rgba: string, thick = 0.008): string {
  let s = '';
  for (let i = 0; i < segs; i++) {
    const a0 = (2 * Math.PI * i) / segs, a1 = (2 * Math.PI * (i + 1)) / segs;
    const p0 = plane === 'xy' ? [r * Math.cos(a0), r * Math.sin(a0), 0] : [r * Math.cos(a0), 0, r * Math.sin(a0)];
    const p1 = plane === 'xy' ? [r * Math.cos(a1), r * Math.sin(a1), 0] : [r * Math.cos(a1), 0, r * Math.sin(a1)];
    s += `\n          <geom name="${name}_${i}" type="capsule" size="${thick}" fromto="${p0.map(f).join(' ')} ${p1.map(f).join(' ')}" rgba="${rgba}" contype="0" conaffinity="0" mass="0.01"/>`;
  }
  return s;
}

/** visual gear: disc + teeth (axis along local y) */
function gearGeoms(name: string, radius: number, teeth: number, phase: number, rgba: string): string {
  let s = `\n        <geom name="${name}_disc" type="cylinder" size="${f(radius)} 0.02" euler="1.5708 0 0" rgba="${rgba}"/>`;
  s += `\n        <geom name="${name}_hub" type="cylinder" size="0.02 0.035" euler="1.5708 0 0" rgba="0.8 0.8 0.85 1"/>`;
  for (let k = 0; k < teeth; k++) {
    const a = phase + (2 * Math.PI * k) / teeth;
    const x = (radius + 0.012) * Math.cos(a), z = (radius + 0.012) * Math.sin(a);
    // box with its local x pointing radially: rotation about y by -a
    s += `\n        <geom name="${name}_tooth${k}" type="box" size="0.018 0.018 ${f(Math.min(0.016, radius * 0.35))}" pos="${f(x)} 0 ${f(z)}" euler="0 ${f(-a)} 0" rgba="${rgba}"/>`;
  }
  return s;
}

// ---------------------------------------------------------------------------
// BASIC
// ---------------------------------------------------------------------------

const primitivesShowcase = scene({
  model: 'primitives_showcase',
  center: '0 0 0.5', extent: 2.2,
  assets: `
    <material name="red" rgba="0.9 0.25 0.2 1" specular="0.4" shininess="0.5"/>
    <material name="orange" rgba="0.95 0.6 0.15 1" specular="0.4" shininess="0.5"/>
    <material name="yellow" rgba="0.95 0.85 0.2 1" specular="0.4" shininess="0.5"/>
    <material name="green" rgba="0.3 0.8 0.35 1" specular="0.4" shininess="0.5"/>
    <material name="blue" rgba="0.25 0.5 0.95 1" specular="0.4" shininess="0.5"/>
    <material name="purple" rgba="0.65 0.35 0.9 1" specular="0.4" shininess="0.5"/>
    <material name="teal" rgba="0.2 0.75 0.75 1" specular="0.4" shininess="0.5"/>
    <material name="ramp" rgba="0.55 0.55 0.6 1"/>
    <mesh name="tetra" vertex="0 0 0  0.16 0 0  0.08 0.139 0  0.08 0.046 0.13"/>
    <mesh name="prism" vertex="-0.1 -0.08 0  0.1 -0.08 0  0 0.08 0  -0.1 -0.08 0.1  0.1 -0.08 0.1  0 0.08 0.1"/>`,
  world: `
    <geom name="ramp" type="box" size="0.6 0.9 0.02" pos="-0.9 0 0.25" euler="0 0.35 0" material="ramp"/>
    <body name="ball" pos="-1.1 -0.5 1.0">
      <freejoint name="ball_free"/>
      <geom name="sphere" type="sphere" size="0.1" material="red"/>
    </body>
    <body name="pill" pos="-1.1 0 1.2" euler="0.3 0.2 1.4">
      <freejoint name="pill_free"/>
      <geom name="capsule" type="capsule" size="0.06 0.12" material="orange"/>
    </body>
    <body name="egg" pos="-1.1 0.5 1.0" euler="0.5 0 0">
      <freejoint name="egg_free"/>
      <geom name="ellipsoid" type="ellipsoid" size="0.12 0.08 0.06" material="yellow"/>
    </body>
    <body name="can" pos="0.2 -0.5 1.3" euler="1.2 0.3 0">
      <freejoint name="can_free"/>
      <geom name="cylinder" type="cylinder" size="0.08 0.1" material="green"/>
    </body>
    <body name="crate" pos="0.2 0 1.6" euler="0.4 0.6 0.2">
      <freejoint name="crate_free"/>
      <geom name="box" type="box" size="0.1 0.08 0.06" material="blue"/>
    </body>
    <body name="pyramid" pos="0.2 0.5 1.4" euler="0.7 0.1 0.3">
      <freejoint name="pyramid_free"/>
      <geom name="tetrahedron" type="mesh" mesh="tetra" material="purple"/>
    </body>
    <body name="wedge" pos="0.7 0 1.8" euler="0.2 1.0 0">
      <freejoint name="wedge_free"/>
      <geom name="prism" type="mesh" mesh="prism" material="teal"/>
    </body>`,
  after: `
  <sensor>
    <framepos name="ball_pos" objtype="body" objname="ball"/>
    <framelinvel name="ball_vel" objtype="body" objname="ball"/>
    <framepos name="crate_pos" objtype="body" objname="crate"/>
  </sensor>`,
});

const frictionBoxes = [
  { n: 'ice', mu: 0.1, rgba: '0.7 0.9 1 1' },
  { n: 'steel', mu: 0.3, rgba: '0.6 0.65 0.7 1' },
  { n: 'wood', mu: 0.5, rgba: '0.75 0.55 0.3 1' },
  { n: 'rubber', mu: 0.8, rgba: '0.2 0.2 0.22 1' },
];
const frictionRamp = scene({
  model: 'friction_ramp',
  center: '0 0 0.4', extent: 2,
  world: `
    <geom name="pivot_base" type="box" size="0.05 0.55 0.075" pos="-0.8 0 0.075" rgba="0.4 0.4 0.45 1"/>
    <body name="ramp" pos="-0.8 0 0.17">
      <joint name="tilt" type="hinge" axis="0 -1 0" range="0 0.8" damping="200" armature="1"/>
      <geom name="ramp_plate" type="box" size="0.8 0.5 0.02" pos="0.8 0 0" rgba="0.85 0.85 0.9 1" mass="5" friction="0.05 0.005 0.0001"/>
      <geom name="ramp_stop" type="box" size="0.02 0.5 0.05" pos="0.02 0 0.05" rgba="0.6 0.3 0.3 1" mass="0.2"/>
    </body>
${frictionBoxes.map((b, i) => `    <body name="box_${b.n}" pos="0.4 ${f(-0.36 + i * 0.24)} 0.252">
      <freejoint name="box_${b.n}_free"/>
      <geom name="box_${b.n}_geom" type="box" size="0.06 0.06 0.06" rgba="${b.rgba}" friction="${b.mu} 0.005 0.0001" mass="0.5"/>
    </body>`).join('\n')}`,
  after: `
  <actuator>
    <position name="ramp_angle" joint="tilt" kp="3000" ctrlrange="0 0.8"/>
  </actuator>
  <sensor>
    <jointpos name="ramp_angle_sensor" joint="tilt"/>
${frictionBoxes.map((b) => `    <framepos name="${b.n}_pos" objtype="body" objname="box_${b.n}"/>`).join('\n')}
  </sensor>`,
});

const bounceBalls = [
  { n: 'superball', solref: '-20000 -2', solimp: '0.9 0.95 0.001', rgba: '0.95 0.2 0.3 1' },
  { n: 'tennis', solref: '-20000 -15', solimp: '0.9 0.95 0.001', rgba: '0.85 0.95 0.2 1' },
  { n: 'basketball', solref: '-20000 -40', solimp: '0.9 0.95 0.001', rgba: '0.95 0.55 0.15 1' },
  { n: 'clay', solref: '-20000 -280', solimp: '0.9 0.95 0.001', rgba: '0.6 0.45 0.35 1' },
  { n: 'jelly', solref: '0.08 0.3', solimp: '0.5 0.95 0.03', rgba: '0.4 0.9 0.6 0.8' },
];
const bouncingBalls = scene({
  model: 'bouncing_balls',
  center: '0 0 0.7', extent: 2,
  world: bounceBalls.map((b, i) => `
    <body name="${b.n}" pos="${f(-0.6 + i * 0.3)} 0 1.5">
      <freejoint name="${b.n}_free"/>
      <geom name="${b.n}_geom" type="sphere" size="0.08" rgba="${b.rgba}" priority="1" solref="${b.solref}" solimp="${b.solimp}" mass="0.2"/>
    </body>`).join(''),
  after: `
  <sensor>
${bounceBalls.map((b) => `    <framepos name="${b.n}_height" objtype="body" objname="${b.n}"/>`).join('\n')}
  </sensor>`,
});

const materialsShowcase = scene({
  model: 'materials_showcase',
  center: '0 0 0.5', extent: 1.8,
  assets: `
    <texture name="tex_checker" type="cube" builtin="checker" rgb1="0.9 0.9 0.9" rgb2="0.2 0.2 0.25" width="256" height="256"/>
    <texture name="tex_gradient" type="2d" builtin="gradient" rgb1="0.95 0.4 0.2" rgb2="0.2 0.3 0.9" width="256" height="256"/>
    <texture name="tex_noise" type="2d" builtin="flat" rgb1="0.45 0.35 0.25" mark="random" random="0.15" markrgb="0.8 0.7 0.5" width="256" height="256"/>
    <texture name="tex_cross" type="cube" builtin="checker" rgb1="0.2 0.6 0.3" rgb2="0.9 0.9 0.6" mark="cross" markrgb="1 1 1" width="128" height="128"/>
    <material name="mat_checker" texture="tex_checker"/>
    <material name="mat_gradient" texture="tex_gradient"/>
    <material name="mat_noise" texture="tex_noise" texrepeat="2 2"/>
    <material name="mat_cross" texture="tex_cross"/>
    <material name="mat_metal" rgba="0.75 0.77 0.8 1" specular="1" shininess="1" reflectance="0.6"/>
    <material name="mat_gold" rgba="0.95 0.75 0.25 1" specular="1" shininess="0.9" reflectance="0.3"/>
    <material name="mat_matte" rgba="0.8 0.3 0.3 1" specular="0" shininess="0"/>
    <material name="mat_glass" rgba="0.6 0.85 1 0.3" specular="0.8" shininess="0.9"/>
    <material name="mat_glow" rgba="0.3 1 0.6 1" emission="1"/>
    <material name="mat_plastic" rgba="0.2 0.45 0.95 1" specular="0.5" shininess="0.6"/>
    <material name="pedestal" rgba="0.25 0.25 0.28 1" specular="0.2"/>`,
  world: `
    <geom name="stage" type="cylinder" size="0.9 0.03" pos="0 0 0.03" material="pedestal"/>
    <body name="turntable" pos="0 0 0.08">
      <joint name="turntable_spin" type="hinge" axis="0 0 1" damping="0.5"/>
      <geom name="table_disc" type="cylinder" size="0.8 0.02" rgba="0.35 0.35 0.4 1" mass="5"/>
${[
    ['metal_sphere', 'sphere', '0.1', 'mat_metal'],
    ['gold_capsule', 'capsule', '0.06 0.08', 'mat_gold'],
    ['matte_box', 'box', '0.09 0.09 0.09', 'mat_matte'],
    ['glass_ellipsoid', 'ellipsoid', '0.12 0.08 0.1', 'mat_glass'],
    ['glow_cylinder', 'cylinder', '0.08 0.1', 'mat_glow'],
    ['plastic_sphere', 'sphere', '0.1', 'mat_plastic'],
    ['checker_box', 'box', '0.09 0.09 0.09', 'mat_checker'],
    ['gradient_sphere', 'sphere', '0.1', 'mat_gradient'],
    ['wood_box', 'box', '0.12 0.06 0.06', 'mat_noise'],
    ['cross_box', 'box', '0.08 0.08 0.08', 'mat_cross'],
  ].map(([n, t, s, m], i) => {
    const a = (2 * Math.PI * i) / 10;
    return `      <geom name="${n}" type="${t}" size="${s}" material="${m}" pos="${f(0.6 * Math.cos(a))} ${f(0.6 * Math.sin(a))} 0.14" mass="0.2"/>`;
  }).join('\n')}
      <geom name="center_piece" type="ellipsoid" size="0.15 0.15 0.25" pos="0 0 0.27" material="mat_metal" mass="1"/>
    </body>`,
  after: `
  <actuator>
    <velocity name="turntable_speed" joint="turntable_spin" kv="20" ctrlrange="-3 3"/>
  </actuator>
  <sensor>
    <jointvel name="turntable_rate" joint="turntable_spin"/>
    <jointpos name="turntable_angle" joint="turntable_spin"/>
  </sensor>`,
});

// ---------------------------------------------------------------------------
// MECHANISM
// ---------------------------------------------------------------------------

const frame = (h: number, w = 0.3) => `
    <geom name="post_left" type="cylinder" fromto="0 -${w} 0 0 -${w} ${h}" size="0.025" rgba="0.4 0.4 0.45 1"/>
    <geom name="post_right" type="cylinder" fromto="0 ${w} 0 0 ${w} ${h}" size="0.025" rgba="0.4 0.4 0.45 1"/>
    <geom name="crossbar" type="cylinder" fromto="0 -${w} ${h} 0 ${w} ${h}" size="0.02" rgba="0.5 0.5 0.55 1"/>`;

const simplePendulum = scene({
  model: 'simple_pendulum',
  center: '0 0 0.9', extent: 1.5,
  world: `${frame(1.25)}
    <body name="pendulum" pos="0 0 1.2">
      <joint name="swing" type="hinge" axis="0 1 0" damping="0.01"/>
      <geom name="rod" type="capsule" fromto="0 0 0 0 0 -0.6" size="0.01" rgba="0.8 0.8 0.85 1" mass="0.05"/>
      <geom name="bob" type="sphere" pos="0 0 -0.6" size="0.06" rgba="0.9 0.3 0.2 1" mass="1"/>
      <site name="bob_site" pos="0 0 -0.6" size="0.01"/>
    </body>`,
  after: `
  <actuator>
    <motor name="torque" joint="swing" gear="1" ctrlrange="-3 3"/>
  </actuator>
  <sensor>
    <jointpos name="angle" joint="swing"/>
    <jointvel name="angular_velocity" joint="swing"/>
    <framepos name="bob_position" objtype="site" objname="bob_site"/>
  </sensor>
  <keyframe>
    <key name="horizontal" qpos="1.5708"/>
    <key name="small_angle" qpos="0.2"/>
  </keyframe>`,
});

const doublePendulum = scene({
  model: 'double_pendulum',
  center: '0 0 1.2', extent: 1.8,
  defaults: `    <default class="link"><geom contype="0" conaffinity="0"/><joint type="hinge" axis="0 1 0" damping="0"/></default>`,
  world: `${frame(1.65)}
    <body name="upper_link" pos="0 0 1.6" childclass="link">
      <joint name="shoulder"/>
      <geom name="upper_rod" type="capsule" fromto="0 0 0 0 0 -0.5" size="0.02" rgba="0.25 0.55 0.95 1" mass="1"/>
      <body name="lower_link" pos="0 0 -0.5">
        <joint name="elbow"/>
        <geom name="lower_rod" type="capsule" fromto="0 0 0 0 0 -0.5" size="0.02" rgba="0.95 0.45 0.2 1" mass="1"/>
        <geom name="tip_mass" type="sphere" pos="0 0 -0.5" size="0.04" rgba="0.95 0.85 0.2 1" mass="0.2"/>
        <site name="tip" pos="0 0 -0.5" size="0.01"/>
      </body>
    </body>`,
  after: `
  <actuator>
    <motor name="shoulder_torque" joint="shoulder" ctrlrange="-5 5"/>
    <motor name="elbow_torque" joint="elbow" ctrlrange="-3 3"/>
  </actuator>
  <sensor>
    <jointpos name="shoulder_angle" joint="shoulder"/>
    <jointpos name="elbow_angle" joint="elbow"/>
    <jointvel name="shoulder_vel" joint="shoulder"/>
    <jointvel name="elbow_vel" joint="elbow"/>
    <framepos name="tip_position" objtype="site" objname="tip"/>
  </sensor>
  <keyframe>
    <key name="chaotic" qpos="2.2 0.6"/>
    <key name="near_upright" qpos="3.1 0.05"/>
  </keyframe>`,
});

const cartPole = scene({
  model: 'cart_pole',
  center: '0 0 1', extent: 2,
  world: `
    <geom name="rail" type="box" size="1.7 0.02 0.02" pos="0 0 1" rgba="0.5 0.5 0.55 1" contype="0" conaffinity="0"/>
    <geom name="rail_stand_l" type="cylinder" fromto="-1.7 0 0 -1.7 0 1" size="0.03" rgba="0.4 0.4 0.45 1"/>
    <geom name="rail_stand_r" type="cylinder" fromto="1.7 0 0 1.7 0 1" size="0.03" rgba="0.4 0.4 0.45 1"/>
    <body name="cart" pos="0 0 1">
      <joint name="slider" type="slide" axis="1 0 0" range="-1.5 1.5" damping="0.2"/>
      <geom name="cart_body" type="box" size="0.14 0.1 0.06" rgba="0.2 0.5 0.9 1" mass="1" contype="0" conaffinity="0"/>
      <body name="pole" pos="0 -0.12 0">
        <joint name="hinge" type="hinge" axis="0 1 0" damping="0.002"/>
        <geom name="pole_geom" type="capsule" fromto="0 0 0 0 0 0.7" size="0.02" rgba="0.95 0.7 0.2 1" mass="0.2" contype="0" conaffinity="0"/>
        <geom name="pole_tip" type="sphere" pos="0 0 0.7" size="0.035" rgba="0.9 0.3 0.2 1" mass="0.05" contype="0" conaffinity="0"/>
      </body>
    </body>`,
  after: `
  <actuator>
    <motor name="cart_force" joint="slider" gear="1" ctrlrange="-20 20"/>
  </actuator>
  <sensor>
    <jointpos name="cart_position" joint="slider"/>
    <jointpos name="pole_angle" joint="hinge"/>
    <jointvel name="cart_velocity" joint="slider"/>
    <jointvel name="pole_angular_velocity" joint="hinge"/>
  </sensor>
  <keyframe>
    <key name="slightly_tilted" qpos="0 0.15"/>
    <key name="hanging" qpos="0 3.1416"/>
  </keyframe>`,
});

const fourBar = scene({
  model: 'four_bar_linkage',
  option: 'integrator="implicitfast"',
  center: '0.3 0 1.1', extent: 1.2,
  defaults: `    <default class="bar"><geom type="capsule" contype="0" conaffinity="0" density="2000"/><joint type="hinge" axis="0 1 0" damping="0.02"/></default>`,
  world: `
    <geom name="ground_link" type="capsule" fromto="0 0.06 1 0.5 0.06 1" size="0.015" rgba="0.4 0.4 0.45 1" contype="0" conaffinity="0"/>
    <geom name="pillar_a" type="cylinder" fromto="0 0.06 0 0 0.06 1" size="0.02" rgba="0.35 0.35 0.4 1"/>
    <geom name="pillar_d" type="cylinder" fromto="0.5 0.06 0 0.5 0.06 1" size="0.02" rgba="0.35 0.35 0.4 1"/>
    <body name="crank" pos="0 0 1" childclass="bar">
      <joint name="crank_joint" armature="0.01"/>
      <geom name="crank_bar" fromto="0 0 0 0 0 0.2" size="0.018" rgba="0.95 0.35 0.25 1"/>
      <body name="coupler" pos="0 0 0.2">
        <joint name="coupler_joint"/>
        <geom name="coupler_bar" fromto="0 -0.04 0 0.6 -0.04 0.15" size="0.015" rgba="0.25 0.6 0.95 1"/>
        <geom name="coupler_arm" fromto="0.3 -0.04 0.075 0.35 -0.04 0.3" size="0.01" rgba="0.25 0.6 0.95 1"/>
        <site name="coupler_point" pos="0.35 -0.04 0.3" size="0.02" rgba="1 1 0.3 1"/>
      </body>
    </body>
    <body name="rocker" pos="0.5 0 1" childclass="bar">
      <joint name="rocker_joint"/>
      <geom name="rocker_bar" fromto="0 0.03 0 0.1 0.03 0.35" size="0.018" rgba="0.3 0.85 0.4 1"/>
    </body>`,
  after: `
  <equality>
    <connect name="loop_closure" body1="coupler" body2="rocker" anchor="0.6 0 0.15"/>
  </equality>
  <actuator>
    <velocity name="crank_speed" joint="crank_joint" kv="5" ctrlrange="-8 8"/>
  </actuator>
  <sensor>
    <jointpos name="crank_angle" joint="crank_joint"/>
    <jointpos name="rocker_angle" joint="rocker_joint"/>
    <jointvel name="rocker_rate" joint="rocker_joint"/>
    <framepos name="coupler_curve" objtype="site" objname="coupler_point"/>
  </sensor>`,
});

const sliderCrank = scene({
  model: 'slider_crank',
  option: 'integrator="implicitfast"',
  center: '0.3 0 1', extent: 1.2,
  defaults: `    <default class="part"><geom contype="0" conaffinity="0" density="2000"/></default>`,
  world: `
    <geom name="crank_stand" type="cylinder" fromto="0 0.08 0 0 0.08 1" size="0.03" rgba="0.35 0.35 0.4 1"/>
    <geom name="cylinder_housing" type="box" size="0.2 0.07 0.07" pos="0.55 0 1" rgba="0.7 0.75 0.8 0.25" contype="0" conaffinity="0"/>
    <geom name="housing_stand" type="box" size="0.05 0.05 0.465" pos="0.55 0 0.465" rgba="0.35 0.35 0.4 1"/>
    <body name="crank" pos="0 0 1" childclass="part">
      <joint name="crank_joint" type="hinge" axis="0 1 0" damping="0.05" armature="0.01"/>
      <geom name="flywheel" type="cylinder" size="0.2 0.015" pos="0 0.04 0" euler="1.5708 0 0" rgba="0.3 0.3 0.35 1"/>
      <geom name="flywheel_mark" type="box" size="0.02 0.017 0.08" pos="0 0.04 -0.1" rgba="0.95 0.8 0.2 1"/>
      <geom name="crank_arm" type="capsule" fromto="0 0 0 0 0 0.15" size="0.02" rgba="0.9 0.35 0.25 1"/>
      <body name="connecting_rod" pos="0 0 0.15">
        <joint name="rod_joint" type="hinge" axis="0 1 0"/>
        <geom name="rod_geom" type="capsule" fromto="0 -0.03 0 0.47697 -0.03 -0.15" size="0.015" rgba="0.25 0.6 0.95 1"/>
      </body>
    </body>
    <body name="piston" pos="0.47697 0 1" childclass="part">
      <joint name="piston_slide" type="slide" axis="1 0 0" range="-0.25 0.25" damping="0.5"/>
      <geom name="piston_head" type="cylinder" size="0.06 0.06" euler="0 1.5708 0" rgba="0.85 0.85 0.9 1"/>
    </body>`,
  after: `
  <equality>
    <connect name="wrist_pin" body1="connecting_rod" body2="piston" anchor="0.47697 0 -0.15"/>
  </equality>
  <actuator>
    <velocity name="crank_speed" joint="crank_joint" kv="5" ctrlrange="-10 10"/>
  </actuator>
  <sensor>
    <jointpos name="crank_angle" joint="crank_joint"/>
    <jointpos name="piston_position" joint="piston_slide"/>
    <jointvel name="piston_velocity" joint="piston_slide"/>
  </sensor>`,
});

const gearTrain = scene({
  model: 'gear_train',
  option: 'integrator="implicitfast"',
  center: '0.2 0 1.1', extent: 1.2,
  defaults: `    <default class="gear"><geom contype="0" conaffinity="0" density="1500"/><joint type="hinge" axis="0 1 0" damping="0.02" armature="0.01"/></default>`,
  world: `
    <geom name="back_plate" type="box" size="0.65 0.01 0.45" pos="0.25 0.08 1.1" rgba="0.3 0.32 0.36 1"/>
    <geom name="plate_leg" type="box" size="0.05 0.05 0.33" pos="0.25 0.08 0.33" rgba="0.3 0.32 0.36 1"/>
    <body name="input_gear" pos="0 0 1" childclass="gear">
      <joint name="input_spin"/>${gearGeoms('g1', 0.2, 16, 0, '0.9 0.4 0.2 1')}
    </body>
    <body name="idler_gear" pos="0.324 0 1" childclass="gear">
      <joint name="idler_spin"/>${gearGeoms('g2', 0.1, 8, Math.PI / 8, '0.25 0.6 0.95 1')}
    </body>
    <body name="output_gear" pos="0.324 0 1.274" childclass="gear">
      <joint name="output_spin"/>${gearGeoms('g3', 0.15, 12, 0, '0.3 0.85 0.4 1')}
    </body>
    <body name="dial" pos="0.75 0 1.274" childclass="gear">
      <joint name="dial_spin"/>
      <geom name="dial_face" type="cylinder" size="0.08 0.01" euler="1.5708 0 0" rgba="0.95 0.95 0.9 1"/>
      <geom name="dial_needle" type="box" size="0.006 0.012 0.07" pos="0 -0.015 0.04" rgba="0.9 0.1 0.1 1"/>
    </body>`,
  after: `
  <tendon>
    <fixed name="shaft_coupling"><joint joint="output_spin" coef="1"/><joint joint="dial_spin" coef="-1"/></fixed>
  </tendon>
  <equality>
    <joint name="mesh_1_2" joint1="idler_spin" joint2="input_spin" polycoef="0 -2 0 0 0"/>
    <joint name="mesh_2_3" joint1="output_spin" joint2="idler_spin" polycoef="0 -0.6667 0 0 0"/>
    <tendon name="dial_link" tendon1="shaft_coupling"/>
  </equality>
  <actuator>
    <velocity name="input_speed" joint="input_spin" kv="3" ctrlrange="-4 4"/>
  </actuator>
  <sensor>
    <jointvel name="input_rate" joint="input_spin"/>
    <jointvel name="idler_rate" joint="idler_spin"/>
    <jointvel name="output_rate" joint="output_spin"/>
    <tendonpos name="coupling_error" tendon="shaft_coupling"/>
  </sensor>`,
});

const cradleN = 5;
const newtonsCradle = scene({
  model: 'newtons_cradle',
  timestep: 0.0005,
  center: '0 0 0.8', extent: 1.4,
  defaults: `    <default class="ball"><geom type="sphere" size="0.05" density="7800" condim="1" priority="1" solref="-1000000 -2" solimp="0.9 0.95 0.001" rgba="0.8 0.82 0.86 1"/></default>
    <default class="string"><geom type="capsule" size="0.002" contype="0" conaffinity="0" mass="0.001" rgba="0.15 0.15 0.15 1"/></default>`,
  assets: `    <material name="chrome" rgba="0.8 0.82 0.86 1" specular="1" shininess="1" reflectance="0.5"/>`,
  world: `
    <geom name="base_plate" type="box" size="0.45 0.25 0.02" pos="0 0 0.02" rgba="0.15 0.15 0.18 1"/>
${[-1, 1].map((sx) => [-1, 1].map((sy) => `    <geom name="pillar_${sx > 0 ? 'p' : 'n'}${sy > 0 ? 'p' : 'n'}" type="cylinder" fromto="${0.4 * sx} ${0.2 * sy} 0.04 ${0.4 * sx} ${0.2 * sy} 1.2" size="0.012" rgba="0.6 0.6 0.65 1"/>`).join('\n')).join('\n')}
    <geom name="top_bar_front" type="cylinder" fromto="-0.4 -0.2 1.2 0.4 -0.2 1.2" size="0.012" rgba="0.6 0.6 0.65 1"/>
    <geom name="top_bar_back" type="cylinder" fromto="-0.4 0.2 1.2 0.4 0.2 1.2" size="0.012" rgba="0.6 0.6 0.65 1"/>
${Array.from({ length: cradleN }, (_, i) => `    <body name="ball_${i + 1}" pos="${f((i - (cradleN - 1) / 2) * 0.104)} 0 1.2">
      <joint name="swing_${i + 1}" type="hinge" axis="0 1 0" damping="0.0005"/>
      <geom name="string_${i + 1}a" class="string" fromto="0 -0.2 0 0 0 -0.7"/>
      <geom name="string_${i + 1}b" class="string" fromto="0 0.2 0 0 0 -0.7"/>
      <geom name="ball_${i + 1}_geom" class="ball" pos="0 0 -0.75" material="chrome"/>
    </body>`).join('\n')}`,
  after: `
  <actuator>
    <motor name="kick_first" joint="swing_1" ctrlrange="-5 5"/>
  </actuator>
  <sensor>
    <jointpos name="first_angle" joint="swing_1"/>
    <jointpos name="last_angle" joint="swing_${cradleN}"/>
    <jointvel name="first_rate" joint="swing_1"/>
    <jointvel name="last_rate" joint="swing_${cradleN}"/>
  </sensor>
  <keyframe>
    <key name="lift_one" qpos="0.6 0 0 0 0"/>
    <key name="lift_two" qpos="0.6 0.6 0 0 0"/>
    <key name="both_sides" qpos="0.5 0 0 0 -0.5"/>
  </keyframe>`,
});

const springs = [
  { n: 'under', c: 1, rgba: '0.95 0.35 0.25 1', label: 'underdamped' },
  { n: 'critical', c: 20, rgba: '0.95 0.8 0.2 1', label: 'critical' },
  { n: 'over', c: 80, rgba: '0.3 0.8 0.4 1', label: 'overdamped' },
];
const springDamper = scene({
  model: 'spring_damper',
  center: '0 0 1', extent: 1.5,
  world: `
    <geom name="ceiling" type="box" size="0.8 0.1 0.03" pos="0 0 1.8" rgba="0.4 0.4 0.45 1"/>
    <geom name="ceiling_post_l" type="cylinder" fromto="-0.8 0 0 -0.8 0 1.8" size="0.025" rgba="0.35 0.35 0.4 1"/>
    <geom name="ceiling_post_r" type="cylinder" fromto="0.8 0 0 0.8 0 1.8" size="0.025" rgba="0.35 0.35 0.4 1"/>
${springs.map((s, i) => `    <site name="anchor_${s.n}" pos="${f(-0.5 + i * 0.5)} 0 1.77" size="0.015"/>
    <body name="mass_${s.n}" pos="${f(-0.5 + i * 0.5)} 0 1.0">
      <joint name="spring_${s.n}" type="slide" axis="0 0 1" stiffness="100" damping="${s.c}" range="-0.8 0.6"/>
      <geom name="mass_${s.n}_geom" type="box" size="0.08 0.08 0.06" rgba="${s.rgba}" mass="1" contype="0" conaffinity="0"/>
      <site name="hook_${s.n}" pos="0 0 0.06" size="0.012"/>
    </body>`).join('\n')}`,
  after: `
  <tendon>
${springs.map((s) => `    <spatial name="coil_${s.n}" width="0.01" rgba="0.75 0.75 0.8 1"><site site="anchor_${s.n}"/><site site="hook_${s.n}"/></spatial>`).join('\n')}
  </tendon>
  <actuator>
${springs.map((s) => `    <motor name="push_${s.n}" joint="spring_${s.n}" ctrlrange="-40 40"/>`).join('\n')}
  </actuator>
  <sensor>
${springs.map((s) => `    <jointpos name="${s.label}_displacement" joint="spring_${s.n}"/>`).join('\n')}
${springs.map((s) => `    <jointvel name="${s.label}_velocity" joint="spring_${s.n}"/>`).join('\n')}
  </sensor>
  <keyframe>
    <key name="pulled_down" qpos="-0.4 -0.4 -0.4"/>
    <key name="lifted" qpos="0.3 0.3 0.3"/>
  </keyframe>`,
});

const pulleySystem = scene({
  model: 'pulley_atwood',
  center: '0 0 1.2', extent: 1.6,
  world: `
    <geom name="support_post" type="cylinder" fromto="0 0.15 0 0 0.15 2.05" size="0.03" rgba="0.35 0.35 0.4 1"/>
    <geom name="axle" type="cylinder" fromto="0 0.15 2 0 -0.05 2" size="0.015" rgba="0.6 0.6 0.65 1" contype="0" conaffinity="0"/>
    <geom name="pulley_wheel" type="cylinder" size="0.15 0.02" pos="0 0 2" euler="1.5708 0 0" rgba="0.85 0.55 0.2 1" contype="0" conaffinity="0"/>
    <site name="wrap_side" pos="0 0 2.3" size="0.01" rgba="0 0 0 0"/>
    <body name="light_mass" pos="-0.15 0 1.2">
      <joint name="light_lift" type="slide" axis="0 0 1" range="-1.1 0.55" damping="0.05"/>
      <geom name="light_block" type="box" size="0.07 0.07 0.06" rgba="0.3 0.6 0.95 1" mass="1"/>
      <site name="light_hook" pos="0 0 0.06" size="0.01"/>
    </body>
    <body name="heavy_mass" pos="0.15 0 1.2">
      <joint name="heavy_lift" type="slide" axis="0 0 1" range="-1.1 0.55" damping="0.05"/>
      <geom name="heavy_block" type="box" size="0.08 0.08 0.08" rgba="0.9 0.35 0.25 1" mass="1.2"/>
      <site name="heavy_hook" pos="0 0 0.08" size="0.01"/>
    </body>`,
  after: `
  <tendon>
    <spatial name="rope" limited="true" range="0 1.95" width="0.006" rgba="0.95 0.95 0.85 1">
      <site site="light_hook"/>
      <geom geom="pulley_wheel" sidesite="wrap_side"/>
      <site site="heavy_hook"/>
    </spatial>
  </tendon>
  <actuator>
    <motor name="lift_light_mass" joint="light_lift" ctrlrange="-30 30"/>
  </actuator>
  <sensor>
    <tendonpos name="rope_length" tendon="rope"/>
    <jointpos name="light_height" joint="light_lift"/>
    <jointpos name="heavy_height" joint="heavy_lift"/>
    <jointvel name="light_velocity" joint="light_lift"/>
  </sensor>`,
});

// ---------------------------------------------------------------------------
// ROBOT
// ---------------------------------------------------------------------------

const planarArm = scene({
  model: 'planar_arm_2link',
  center: '0.3 0 0.6', extent: 1.3,
  defaults: `    <default class="arm"><joint type="hinge" axis="0 1 0" damping="3" armature="0.02"/><geom type="capsule" density="400"/></default>`,
  world: `
    <geom name="pedestal" type="cylinder" fromto="0 0 0 0 0 0.52" size="0.06" rgba="0.3 0.3 0.35 1"/>
    <body name="upper_arm" pos="0 0 0.6" childclass="arm">
      <joint name="shoulder" range="-2.9 2.9"/>
      <geom name="shoulder_cap" type="cylinder" size="0.06 0.05" euler="1.5708 0 0" rgba="0.2 0.2 0.25 1"/>
      <geom name="upper_link" fromto="0 0 0 0.4 0 0" size="0.04" rgba="0.95 0.55 0.15 1"/>
      <body name="forearm" pos="0.4 0 0">
        <joint name="elbow" range="-2.6 2.6"/>
        <geom name="elbow_cap" type="cylinder" size="0.05 0.045" euler="1.5708 0 0" rgba="0.2 0.2 0.25 1"/>
        <geom name="fore_link" fromto="0 0 0 0.3 0 0" size="0.032" rgba="0.25 0.55 0.95 1"/>
        <site name="end_effector" pos="0.33 0 0" size="0.02" rgba="1 1 0.2 1"/>
      </body>
    </body>
    <body name="target" mocap="true" pos="0.5 0 0.9">
      <geom name="target_marker" type="sphere" size="0.03" rgba="0.2 1 0.3 0.5" contype="0" conaffinity="0"/>
    </body>`,
  after: `
  <actuator>
    <position name="shoulder_pos" joint="shoulder" kp="300" ctrlrange="-2.9 2.9"/>
    <position name="elbow_pos" joint="elbow" kp="150" ctrlrange="-2.6 2.6"/>
  </actuator>
  <sensor>
    <jointpos name="shoulder_angle" joint="shoulder"/>
    <jointpos name="elbow_angle" joint="elbow"/>
    <framepos name="ee_position" objtype="site" objname="end_effector"/>
    <actuatorfrc name="shoulder_torque" actuator="shoulder_pos"/>
  </sensor>
  <keyframe>
    <key name="raised" qpos="-0.8 0.9" ctrl="-0.8 0.9"/>
  </keyframe>`,
});

const armBoxes = [
  { n: 'red_block', y: -0.1, rgba: '0.9 0.25 0.2 1' },
  { n: 'green_block', y: 0, rgba: '0.3 0.85 0.35 1' },
  { n: 'blue_block', y: 0.1, rgba: '0.25 0.5 0.95 1' },
];
const armHome = [0, 0.754, -0.961, 1.778, 0, 0, 0, 0];
const arm6dof = scene({
  model: 'arm_6dof_gripper',
  center: '0.25 0 0.4', extent: 1.2,
  defaults: `    <default class="arm"><joint type="hinge" damping="12" armature="0.05"/><geom density="800" rgba="0.85 0.87 0.9 1"/></default>
    <default class="accent"><geom rgba="0.95 0.5 0.1 1"/></default>
    <default class="finger"><joint type="slide" damping="2" armature="0.01" range="0 0.028"/><geom type="box" friction="2 0.05 0.001" condim="4" rgba="0.2 0.2 0.22 1" density="800"/></default>`,
  world: `
    <geom name="table_top" type="box" size="0.15 0.25 0.02" pos="0.45 0 0.18" rgba="0.6 0.45 0.3 1"/>
    <geom name="table_leg" type="box" size="0.1 0.2 0.08" pos="0.45 0 0.08" rgba="0.45 0.33 0.22 1"/>
    <geom name="arm_base" type="cylinder" size="0.1 0.05" pos="0 0 0.05" rgba="0.2 0.2 0.25 1"/>
    <body name="turret" pos="0 0 0.1" childclass="arm" gravcomp="1">
      <joint name="j1_base_yaw" axis="0 0 1" range="-3.14 3.14" damping="25"/>
      <geom name="turret_geom" type="cylinder" fromto="0 0 0 0 0 0.12" size="0.07"/>
      <body name="upper_arm" pos="0 0 0.12" gravcomp="1">
        <joint name="j2_shoulder" axis="0 1 0" range="-1.75 1.75"/>
        <geom name="shoulder_hub" type="cylinder" size="0.055 0.06" euler="1.5708 0 0" class="accent"/>
        <geom name="upper_arm_geom" type="capsule" fromto="0 0 0 0 0 0.3" size="0.045"/>
        <body name="forearm" pos="0 0 0.3" gravcomp="1">
          <joint name="j3_elbow" axis="0 1 0" range="-2.6 2.6"/>
          <geom name="elbow_hub" type="cylinder" size="0.045 0.05" euler="1.5708 0 0" class="accent"/>
          <geom name="forearm_geom" type="capsule" fromto="0 0 0 0.25 0 0" size="0.035"/>
          <body name="wrist_pitch_link" pos="0.25 0 0" gravcomp="1">
            <joint name="j4_wrist_pitch" axis="0 1 0" range="-2.1 2.1"/>
            <geom name="wrist_hub" type="cylinder" size="0.035 0.04" euler="1.5708 0 0" class="accent"/>
            <geom name="wrist_geom" type="capsule" fromto="0 0 0 0.07 0 0" size="0.03"/>
            <body name="wrist_yaw_link" pos="0.07 0 0" gravcomp="1">
              <joint name="j5_wrist_yaw" axis="0 0 1" range="-1.6 1.6"/>
              <geom name="wrist_yaw_geom" type="sphere" size="0.032" class="accent"/>
              <body name="hand" pos="0.03 0 0" gravcomp="1">
                <joint name="j6_wrist_roll" axis="1 0 0" range="-3.14 3.14"/>
                <geom name="palm" type="box" size="0.015 0.05 0.02" pos="0.015 0 0" rgba="0.3 0.3 0.33 1"/>
                <site name="grip_site" pos="0.09 0 0" size="0.008" rgba="1 0.2 0.2 1"/>
                <body name="finger_left" pos="0.04 0.035 0" childclass="finger" gravcomp="1">
                  <joint name="finger_left_slide" axis="0 -1 0"/>
                  <geom name="finger_left_geom" size="0.03 0.006 0.014" pos="0.03 0 0"/>
                  <site name="finger_left_pad" type="box" size="0.03 0.008 0.015" pos="0.03 0 0" rgba="0 0 0 0"/>
                </body>
                <body name="finger_right" pos="0.04 -0.035 0" childclass="finger" gravcomp="1">
                  <joint name="finger_right_slide" axis="0 1 0"/>
                  <geom name="finger_right_geom" size="0.03 0.006 0.014" pos="0.03 0 0"/>
                  <site name="finger_right_pad" type="box" size="0.03 0.008 0.015" pos="0.03 0 0" rgba="0 0 0 0"/>
                </body>
              </body>
            </body>
          </body>
        </body>
      </body>
    </body>
${armBoxes.map((b) => `    <body name="${b.n}" pos="0.45 ${b.y} 0.226">
      <freejoint name="${b.n}_free"/>
      <geom name="${b.n}_geom" type="box" size="0.025 0.025 0.025" rgba="${b.rgba}" mass="0.05" friction="1.5 0.05 0.001"/>
    </body>`).join('\n')}`,
  after: `
  <equality>
    <joint name="finger_mirror" joint1="finger_right_slide" joint2="finger_left_slide" solref="0.005 1"/>
  </equality>
  <actuator>
    <position name="base_yaw" joint="j1_base_yaw" kp="150" ctrlrange="-3.14 3.14"/>
    <position name="shoulder" joint="j2_shoulder" kp="250" ctrlrange="-1.75 1.75"/>
    <position name="elbow" joint="j3_elbow" kp="180" ctrlrange="-2.6 2.6"/>
    <position name="wrist_pitch" joint="j4_wrist_pitch" kp="60" ctrlrange="-2.1 2.1"/>
    <position name="wrist_yaw" joint="j5_wrist_yaw" kp="30" ctrlrange="-1.6 1.6"/>
    <position name="wrist_roll" joint="j6_wrist_roll" kp="30" ctrlrange="-3.14 3.14"/>
    <position name="gripper" joint="finger_left_slide" kp="1000" ctrlrange="0 0.028" forcerange="-20 20"/>
  </actuator>
  <sensor>
    <jointpos name="base_yaw_angle" joint="j1_base_yaw"/>
    <jointpos name="shoulder_angle" joint="j2_shoulder"/>
    <jointpos name="elbow_angle" joint="j3_elbow"/>
    <jointpos name="wrist_pitch_angle" joint="j4_wrist_pitch"/>
    <jointpos name="gripper_opening" joint="finger_left_slide"/>
    <framepos name="gripper_position" objtype="site" objname="grip_site"/>
    <touch name="left_finger_touch" site="finger_left_pad"/>
    <touch name="right_finger_touch" site="finger_right_pad"/>
  </sensor>
  <keyframe>
    <key name="home" qpos="${armHome.join(' ')} ${armBoxes.map((b) => `0.45 ${b.y} 0.226 1 0 0 0`).join(' ')}" ctrl="0 0.754 -0.961 1.778 0 0 0"/>
  </keyframe>`,
});

const diffObstacles = [
  [1.0, 0.4, 0.1, '0.9 0.3 0.3 1'], [1.4, -0.5, 0.12, '0.3 0.8 0.4 1'],
  [-0.8, 0.9, 0.1, '0.3 0.5 0.95 1'], [0.3, -1.2, 0.15, '0.95 0.8 0.2 1'],
];
const diffDrive = scene({
  model: 'differential_drive_robot',
  option: 'integrator="implicitfast"',
  center: '0 0 0.2', extent: 2.5,
  floorSize: 4,
  world: `
    <body name="chassis" pos="0 0 0.08">
      <freejoint name="root"/>
      <geom name="chassis_plate" type="box" size="0.2 0.14 0.025" rgba="0.2 0.6 0.9 1" mass="3"/>
      <geom name="battery" type="box" size="0.08 0.08 0.03" pos="-0.05 0 0.055" rgba="0.15 0.15 0.18 1" mass="0.8"/>
      <geom name="lidar" type="cylinder" size="0.04 0.025" pos="0.1 0 0.06" rgba="0.9 0.9 0.9 1" mass="0.1"/>
      <geom name="caster" type="sphere" size="0.03" pos="-0.16 0 -0.05" rgba="0.7 0.7 0.7 1" condim="1" mass="0.05"/>
      <site name="imu" pos="0 0 0" size="0.01"/>
      <camera name="follow" pos="-0.8 0 0.5" xyaxes="0 -1 0 0.5 0 1" mode="trackcom"/>
      <body name="wheel_left" pos="0.06 0.17 0">
        <joint name="left_wheel" type="hinge" axis="0 1 0" damping="0.01" armature="0.005"/>
        <geom name="left_tire" type="cylinder" size="0.08 0.02" euler="1.5708 0 0" rgba="0.12 0.12 0.12 1" mass="0.3" friction="1.5 0.02 0.001"/>
      </body>
      <body name="wheel_right" pos="0.06 -0.17 0">
        <joint name="right_wheel" type="hinge" axis="0 1 0" damping="0.01" armature="0.005"/>
        <geom name="right_tire" type="cylinder" size="0.08 0.02" euler="1.5708 0 0" rgba="0.12 0.12 0.12 1" mass="0.3" friction="1.5 0.02 0.001"/>
      </body>
    </body>
${diffObstacles.map(([x, y, s, c], i) => `    <body name="obstacle_${i + 1}" pos="${x} ${y} ${s}">
      <freejoint name="obstacle_${i + 1}_free"/>
      <geom name="obstacle_${i + 1}_geom" type="box" size="${s} ${s} ${s}" rgba="${c}" mass="0.5"/>
    </body>`).join('\n')}
    <geom name="wall_north" type="box" size="2.5 0.05 0.15" pos="0 2.5 0.15" rgba="0.5 0.5 0.55 1"/>
    <geom name="wall_south" type="box" size="2.5 0.05 0.15" pos="0 -2.5 0.15" rgba="0.5 0.5 0.55 1"/>
    <geom name="wall_east" type="box" size="0.05 2.5 0.15" pos="2.5 0 0.15" rgba="0.5 0.5 0.55 1"/>
    <geom name="wall_west" type="box" size="0.05 2.5 0.15" pos="-2.5 0 0.15" rgba="0.5 0.5 0.55 1"/>`,
  after: `
  <actuator>
    <velocity name="left_speed" joint="left_wheel" kv="1" ctrlrange="-15 15" forcerange="-4 4"/>
    <velocity name="right_speed" joint="right_wheel" kv="1" ctrlrange="-15 15" forcerange="-4 4"/>
  </actuator>
  <sensor>
    <jointvel name="left_wheel_speed" joint="left_wheel"/>
    <jointvel name="right_wheel_speed" joint="right_wheel"/>
    <framepos name="robot_position" objtype="body" objname="chassis"/>
    <accelerometer name="imu_accel" site="imu"/>
    <gyro name="imu_gyro" site="imu"/>
  </sensor>`,
});

const legs = [
  { n: 'front_left', dx: 1, dy: 1 },
  { n: 'back_left', dx: -1, dy: 1 },
  { n: 'back_right', dx: -1, dy: -1 },
  { n: 'front_right', dx: 1, dy: -1 },
];
const quadruped = scene({
  model: 'quadruped',
  center: '0 0 0.3', extent: 2,
  floorSize: 6,
  defaults: `    <default class="leg"><joint type="hinge" damping="1" armature="0.02"/><geom type="capsule" density="400" rgba="0.85 0.65 0.2 1" friction="1.2 0.02 0.001"/></default>`,
  world: `
    <body name="torso" pos="0 0 0.42">
      <freejoint name="root"/>
      <geom name="torso_geom" type="sphere" size="0.14" density="500" rgba="0.25 0.45 0.85 1"/>
      <geom name="head" type="sphere" size="0.05" pos="0.15 0 0.05" rgba="0.95 0.95 0.95 1" mass="0.1"/>
      <site name="imu" pos="0 0 0" size="0.01"/>
      <camera name="tracking" pos="0 -2 1" xyaxes="1 0 0 0 0.45 0.9" mode="trackcom"/>
${legs.map(({ n, dx, dy }) => `      <body name="${n}_thigh" pos="${f(dx * 0.1)} ${f(dy * 0.1)} 0" childclass="leg">
        <joint name="${n}_hip" axis="0 0 1" range="-0.6 0.6"/>
        <geom name="${n}_thigh_geom" fromto="0 0 0 ${f(dx * 0.15)} ${f(dy * 0.15)} 0" size="0.04"/>
        <body name="${n}_shin" pos="${f(dx * 0.15)} ${f(dy * 0.15)} 0">
          <joint name="${n}_knee" axis="${dy} ${-dx} 0" range="-0.6 0.8"/>
          <geom name="${n}_shin_geom" fromto="0 0 0 ${f(dx * 0.08)} ${f(dy * 0.08)} -0.3" size="0.035"/>
          <geom name="${n}_foot" type="sphere" pos="${f(dx * 0.08)} ${f(dy * 0.08)} -0.3" size="0.04" rgba="0.2 0.2 0.2 1"/>
          <site name="${n}_foot_site" type="sphere" pos="${f(dx * 0.08)} ${f(dy * 0.08)} -0.3" size="0.05" rgba="0 0 0 0"/>
        </body>
      </body>`).join('\n')}
    </body>`,
  after: `
  <actuator>
${legs.map(({ n }) => `    <position name="${n}_hip_pos" joint="${n}_hip" kp="60" ctrlrange="-0.6 0.6"/>
    <position name="${n}_knee_pos" joint="${n}_knee" kp="80" ctrlrange="-0.6 0.8"/>`).join('\n')}
  </actuator>
  <sensor>
    <accelerometer name="torso_accel" site="imu"/>
    <gyro name="torso_gyro" site="imu"/>
    <framepos name="torso_position" objtype="body" objname="torso"/>
${legs.map(({ n }) => `    <touch name="${n}_contact" site="${n}_foot_site"/>`).join('\n')}
  </sensor>
  <keyframe>
    <key name="stand" qpos="0 0 0.38 1 0 0 0 0 0 0 0 0 0 0 0"/>
    <key name="crouch" qpos="0 0 0.3 1 0 0 0 0 0.5 0 0.5 0 0.5 0 0.5" ctrl="0 0.5 0 0.5 0 0.5 0 0.5"/>
  </keyframe>`,
});

const bipedLeg = (side: string, y: number, rgba: string) => `
      <body name="${side}_thigh" pos="0 ${y} 0" childclass="limb">
        <joint name="${side}_hip" range="-1.2 1.2"/>
        <geom name="${side}_thigh_geom" fromto="0 0 0 0 0 -0.45" size="0.045" rgba="${rgba}"/>
        <body name="${side}_shin" pos="0 0 -0.45">
          <joint name="${side}_knee" range="-2.4 0"/>
          <geom name="${side}_shin_geom" fromto="0 0 0 0 0 -0.4" size="0.04" rgba="${rgba}"/>
          <body name="${side}_foot" pos="0 0 -0.4">
            <joint name="${side}_ankle" range="-0.8 0.8"/>
            <geom name="${side}_foot_geom" fromto="-0.06 0 -0.04 0.16 0 -0.04" size="0.04" rgba="0.2 0.2 0.22 1" friction="1.5 0.02 0.001"/>
            <site name="${side}_sole" type="capsule" fromto="-0.06 0 -0.05 0.16 0 -0.05" size="0.045" rgba="0 0 0 0"/>
          </body>
        </body>
      </body>`;
const planarBiped = scene({
  model: 'planar_biped',
  center: '0 0 0.8', extent: 2,
  floorSize: 8,
  defaults: `    <default class="limb"><joint type="hinge" axis="0 1 0" damping="2" armature="0.02"/><geom type="capsule" density="800"/></default>`,
  world: `
    <body name="torso" pos="0 0 0.96">
      <joint name="root_x" type="slide" axis="1 0 0" damping="0" armature="0"/>
      <joint name="root_z" type="slide" axis="0 0 1" damping="0" armature="0"/>
      <joint name="root_pitch" type="hinge" axis="0 1 0" damping="0" armature="0"/>
      <geom name="torso_geom" type="capsule" fromto="0 0 0.02 0 0 0.42" size="0.07" rgba="0.3 0.55 0.9 1" density="600"/>
      <geom name="pelvis" type="capsule" fromto="0 -0.1 0 0 0.1 0" size="0.05" rgba="0.25 0.25 0.3 1" density="600"/>
      <geom name="head" type="sphere" size="0.09" pos="0 0 0.55" rgba="0.95 0.85 0.7 1" density="400"/>
      <site name="imu" pos="0 0 0.2" size="0.01"/>
      <camera name="side_view" pos="0 -3 0" xyaxes="1 0 0 0 0 1" mode="trackcom"/>${bipedLeg('left', 0.09, '0.95 0.55 0.2 1')}${bipedLeg('right', -0.09, '0.9 0.35 0.3 1')}
    </body>`,
  after: `
  <actuator>
    <position name="left_hip_pos" joint="left_hip" kp="250" ctrlrange="-1.2 1.2"/>
    <position name="left_knee_pos" joint="left_knee" kp="200" ctrlrange="-2.4 0"/>
    <position name="left_ankle_pos" joint="left_ankle" kp="80" ctrlrange="-0.8 0.8"/>
    <position name="right_hip_pos" joint="right_hip" kp="250" ctrlrange="-1.2 1.2"/>
    <position name="right_knee_pos" joint="right_knee" kp="200" ctrlrange="-2.4 0"/>
    <position name="right_ankle_pos" joint="right_ankle" kp="80" ctrlrange="-0.8 0.8"/>
  </actuator>
  <sensor>
    <jointpos name="torso_pitch" joint="root_pitch"/>
    <jointpos name="torso_height" joint="root_z"/>
    <jointpos name="left_hip_angle" joint="left_hip"/>
    <jointpos name="right_hip_angle" joint="right_hip"/>
    <touch name="left_foot_contact" site="left_sole"/>
    <touch name="right_foot_contact" site="right_sole"/>
    <accelerometer name="torso_accel" site="imu"/>
  </sensor>
  <keyframe>
    <key name="stand" qpos="0 0 0 0 0 0 0 0 0"/>
    <key name="squat" qpos="0 -0.1 0 -0.5 1 -0.5 -0.5 1 -0.5"/>
  </keyframe>`,
});

const parallelGripper = scene({
  model: 'parallel_gripper',
  center: '0 0 0.35', extent: 1.2,
  defaults: `    <default class="gantry"><joint type="slide" damping="60" armature="0.1"/></default>
    <default class="jaw"><joint type="slide" damping="5" armature="0.01" range="0 0.045"/><geom type="box" friction="2 0.05 0.001" rgba="0.2 0.2 0.22 1" mass="0.05"/></default>`,
  world: `
    <geom name="frame_l" type="box" size="0.02 0.6 0.02" pos="-0.6 0 1" rgba="0.5 0.5 0.55 1" contype="0" conaffinity="0"/>
    <geom name="frame_r" type="box" size="0.02 0.6 0.02" pos="0.6 0 1" rgba="0.5 0.5 0.55 1" contype="0" conaffinity="0"/>
${[[-0.6, -0.6], [-0.6, 0.6], [0.6, -0.6], [0.6, 0.6]].map(([x, y], i) => `    <geom name="frame_post_${i + 1}" type="cylinder" fromto="${x} ${y} 0 ${x} ${y} 1" size="0.02" rgba="0.45 0.45 0.5 1"/>`).join('\n')}
    <body name="carriage" pos="0 0 0.6" childclass="gantry" gravcomp="1">
      <joint name="gantry_x" axis="1 0 0" range="-0.45 0.45"/>
      <joint name="gantry_y" axis="0 1 0" range="-0.45 0.45"/>
      <joint name="gantry_z" axis="0 0 1" range="-0.52 0.3"/>
      <geom name="carriage_block" type="box" size="0.04 0.09 0.03" rgba="0.95 0.55 0.15 1" mass="1"/>
      <geom name="carriage_mast" type="cylinder" fromto="0 0 0.03 0 0 0.4" size="0.012" rgba="0.6 0.6 0.65 1" mass="0.1" contype="0" conaffinity="0"/>
      <site name="tcp" pos="0 0 -0.1" size="0.008" rgba="1 0.2 0.2 1"/>
      <body name="jaw_left" pos="0 0.06 -0.06" childclass="jaw" gravcomp="1">
        <joint name="jaw_left_slide" axis="0 -1 0"/>
        <geom name="jaw_left_geom" size="0.025 0.008 0.05"/>
        <site name="jaw_left_pad" type="box" size="0.025 0.01 0.05" rgba="0 0 0 0"/>
      </body>
      <body name="jaw_right" pos="0 -0.06 -0.06" childclass="jaw" gravcomp="1">
        <joint name="jaw_right_slide" axis="0 1 0"/>
        <geom name="jaw_right_geom" size="0.025 0.008 0.05"/>
        <site name="jaw_right_pad" type="box" size="0.025 0.01 0.05" rgba="0 0 0 0"/>
      </body>
    </body>
    <body name="cube" pos="0 0 0.03">
      <freejoint name="cube_free"/>
      <geom name="cube_geom" type="box" size="0.03 0.03 0.03" rgba="0.3 0.8 0.4 1" mass="0.1" friction="1.5 0.05 0.001"/>
    </body>
    <body name="can" pos="0.25 0.15 0.05">
      <freejoint name="can_free"/>
      <geom name="can_geom" type="cylinder" size="0.03 0.05" rgba="0.9 0.3 0.3 1" mass="0.1" friction="1.5 0.05 0.001"/>
    </body>
    <body name="ball" pos="-0.25 -0.15 0.035">
      <freejoint name="ball_free"/>
      <geom name="ball_geom" type="sphere" size="0.035" rgba="0.3 0.5 0.95 1" mass="0.08" friction="1.5 0.05 0.001"/>
    </body>
    <geom name="tray" type="box" size="0.12 0.12 0.01" pos="0.3 -0.3 0.01" rgba="0.6 0.45 0.3 1"/>`,
  after: `
  <tendon>
    <fixed name="grip_closure"><joint joint="jaw_left_slide" coef="1"/><joint joint="jaw_right_slide" coef="1"/></fixed>
  </tendon>
  <equality>
    <joint name="jaw_mirror" joint1="jaw_right_slide" joint2="jaw_left_slide"/>
  </equality>
  <actuator>
    <position name="move_x" joint="gantry_x" kp="600" ctrlrange="-0.45 0.45"/>
    <position name="move_y" joint="gantry_y" kp="600" ctrlrange="-0.45 0.45"/>
    <position name="move_z" joint="gantry_z" kp="800" ctrlrange="-0.52 0.3"/>
    <position name="grip" tendon="grip_closure" kp="300" ctrlrange="0 0.09" forcerange="-20 20"/>
  </actuator>
  <sensor>
    <jointpos name="height" joint="gantry_z"/>
    <tendonpos name="grip_amount" tendon="grip_closure"/>
    <touch name="left_jaw_touch" site="jaw_left_pad"/>
    <touch name="right_jaw_touch" site="jaw_right_pad"/>
    <framepos name="cube_position" objtype="body" objname="cube"/>
  </sensor>`,
});

// ---------------------------------------------------------------------------
// PHYSICS
// ---------------------------------------------------------------------------

function dominoPath(n: number) {
  const x0 = -1.0, L1 = 1.08, R = 0.5, gap = 0.09;
  const out: { x: number; y: number; yaw: number }[] = [];
  for (let i = 0; i < n; i++) {
    const s = i * gap;
    if (s < L1) out.push({ x: x0 + s, y: -R, yaw: 0 });
    else if (s < L1 + Math.PI * R) {
      const th = -Math.PI / 2 + (s - L1) / R;
      out.push({ x: x0 + L1 + R * Math.cos(th), y: R * Math.sin(th), yaw: th + Math.PI / 2 });
    } else {
      const d = s - L1 - Math.PI * R;
      out.push({ x: x0 + L1 - d, y: R, yaw: Math.PI });
    }
  }
  return out;
}
const dominos = dominoPath(36);
const dominoColors = ['0.95 0.3 0.25 1', '0.95 0.65 0.15 1', '0.95 0.9 0.25 1', '0.35 0.85 0.4 1', '0.25 0.6 0.95 1', '0.6 0.4 0.95 1'];
const dominoChain = scene({
  model: 'domino_chain',
  center: '0 0 0.1', extent: 1.8,
  elevation: -40,
  world: `
    <body name="pusher" pos="-1.12 -0.5 0.1">
      <joint name="pusher_slide" type="slide" axis="1 0 0" range="0 0.2" damping="5"/>
      <geom name="pusher_block" type="box" size="0.03 0.04 0.02" rgba="0.8 0.8 0.85 1" mass="0.3"/>
      <geom name="pusher_rod" type="cylinder" fromto="-0.03 0 0 -0.2 0 0" size="0.008" rgba="0.6 0.6 0.65 1" mass="0.02"/>
    </body>
${dominos.map((d, i) => `    <body name="domino_${i + 1}" pos="${f(d.x)} ${f(d.y)} 0.07" quat="${quatYawPitch(d.yaw, 0)}">
      <freejoint name="domino_${i + 1}_free"/>
      <geom name="domino_${i + 1}_geom" type="box" size="0.008 0.035 0.07" rgba="${dominoColors[i % dominoColors.length]}" density="650"/>
    </body>`).join('\n')}`,
  after: `
  <actuator>
    <position name="push" joint="pusher_slide" kp="40" ctrlrange="0 0.2"/>
  </actuator>
  <sensor>
    <jointpos name="pusher_position" joint="pusher_slide"/>
    <framepos name="first_domino" objtype="body" objname="domino_1"/>
    <framepos name="last_domino" objtype="body" objname="domino_${dominos.length}"/>
  </sensor>`,
});

const pyramidBoxes: { x: number; y: number; z: number }[] = [];
for (let row = 0; row < 6; row++) {
  const count = 6 - row;
  for (let k = 0; k < count; k++) {
    pyramidBoxes.push({ x: 0, y: (k - (count - 1) / 2) * 0.102, z: 0.05 + row * 0.1 });
  }
}
const pyramidColors = ['0.9 0.3 0.25 1', '0.95 0.6 0.2 1', '0.95 0.85 0.3 1', '0.35 0.8 0.4 1', '0.3 0.55 0.95 1', '0.65 0.4 0.9 1'];
const boxPyramid = scene({
  model: 'box_pyramid',
  center: '0 0 0.6', extent: 1.8,
  world: `
    <geom name="crane_post" type="cylinder" fromto="-0.25 0.6 0 -0.25 0.6 1.55" size="0.03" rgba="0.35 0.35 0.4 1"/>
    <geom name="crane_arm" type="cylinder" fromto="-0.25 0.6 1.55 -0.25 0 1.55" size="0.025" rgba="0.35 0.35 0.4 1"/>
    <body name="wrecking_ball" pos="-0.25 0 1.5">
      <joint name="swing" type="hinge" axis="0 1 0" damping="0.05"/>
      <geom name="cable" type="capsule" fromto="0 0 0 0 0 -1.17" size="0.008" rgba="0.2 0.2 0.2 1" mass="0.1" contype="0" conaffinity="0"/>
      <geom name="ball" type="sphere" pos="0 0 -1.3" size="0.13" rgba="0.25 0.25 0.28 1" mass="8"/>
    </body>
${pyramidBoxes.map((b, i) => `    <body name="block_${i + 1}" pos="${f(b.x)} ${f(b.y)} ${f(b.z)}">
      <freejoint name="block_${i + 1}_free"/>
      <geom name="block_${i + 1}_geom" type="box" size="0.05 0.05 0.05" rgba="${pyramidColors[Math.round(b.z * 10 - 0.5)]}" mass="0.3"/>
    </body>`).join('\n')}`,
  after: `
  <actuator>
    <motor name="swing_torque" joint="swing" ctrlrange="-80 80"/>
  </actuator>
  <sensor>
    <jointpos name="swing_angle" joint="swing"/>
    <jointvel name="swing_rate" joint="swing"/>
    <framepos name="top_block" objtype="body" objname="block_${pyramidBoxes.length}"/>
  </sensor>
  <keyframe>
    <key name="ready_to_swing" qpos="1.1 ${pyramidBoxes.map((b) => `${f(b.x)} ${f(b.y)} ${f(b.z)} 1 0 0 0`).join(' ')}"/>
  </keyframe>`,
});

const pitRand = rng(7);
const pitBalls: string[] = [];
const pitColors = ['0.95 0.3 0.3 1', '0.3 0.8 0.4 1', '0.3 0.55 0.95 1', '0.95 0.85 0.25 1', '0.85 0.45 0.9 1'];
{
  let k = 0;
  for (let iz = 0; iz < 4; iz++)
    for (let ix = 0; ix < 5; ix++)
      for (let iy = 0; iy < 5; iy++) {
        k++;
        const x = (ix - 2) * 0.16 + (pitRand() - 0.5) * 0.04;
        const y = (iy - 2) * 0.16 + (pitRand() - 0.5) * 0.04;
        // 가운데 기둥(stir_shaft) 위쪽에서 떨어지도록 중앙 열은 높게 배치
        const z = 0.35 + iz * 0.13 + pitRand() * 0.02 + (ix === 2 && iy === 2 ? 0.25 : 0);
        pitBalls.push(`    <body name="ball_${k}" pos="${f(x)} ${f(y)} ${f(z)}">
      <freejoint name="ball_${k}_free"/>
      <geom name="ball_${k}_geom" type="sphere" size="0.05" rgba="${pitColors[k % pitColors.length]}" mass="0.05"/>
    </body>`);
      }
}
const ballPit = scene({
  model: 'ball_pit',
  center: '0 0 0.3', extent: 1.5,
  world: `
    <geom name="wall_px" type="box" size="0.02 0.52 0.2" pos="0.5 0 0.2" rgba="0.8 0.8 0.85 0.35"/>
    <geom name="wall_nx" type="box" size="0.02 0.52 0.2" pos="-0.5 0 0.2" rgba="0.8 0.8 0.85 0.35"/>
    <geom name="wall_py" type="box" size="0.52 0.02 0.2" pos="0 0.5 0.2" rgba="0.8 0.8 0.85 0.35"/>
    <geom name="wall_ny" type="box" size="0.52 0.02 0.2" pos="0 -0.5 0.2" rgba="0.8 0.8 0.85 0.35"/>
    <body name="stirrer" pos="0 0 0">
      <joint name="stir" type="hinge" axis="0 0 1" damping="1"/>
      <geom name="stir_shaft" type="cylinder" fromto="0 0 0.005 0 0 0.5" size="0.025" rgba="0.6 0.6 0.65 1" mass="2"/>
      <geom name="paddle" type="box" size="0.4 0.015 0.07" pos="0 0 0.08" rgba="0.95 0.55 0.15 1" mass="2"/>
    </body>
${pitBalls.join('\n')}`,
  after: `
  <actuator>
    <velocity name="stir_speed" joint="stir" kv="40" ctrlrange="-6 6"/>
  </actuator>
  <sensor>
    <jointvel name="stirrer_rate" joint="stir"/>
    <framepos name="ball_1_position" objtype="body" objname="ball_1"/>
  </sensor>`,
});

const ropeN = 20;
function ropeChain(i: number): string {
  if (i > ropeN) return '';
  const ind = '  '.repeat(i + 2);
  const last = i === ropeN;
  return `
${ind}<body name="segment_${i}" pos="${i === 1 ? '0 0 -0.03' : '0.06 0 0'}">
${ind}  <joint name="link_${i}" type="ball" damping="0.01" armature="0.001"/>
${ind}  <geom name="segment_${i}_geom" type="capsule" fromto="0 0 0 0.06 0 0" size="0.012" rgba="${i % 2 ? '0.9 0.75 0.45 1' : '0.8 0.6 0.35 1'}" mass="0.02"/>${last ? `
${ind}  <geom name="end_weight" type="sphere" pos="0.075 0 0" size="0.04" rgba="0.85 0.25 0.2 1" mass="0.3"/>
${ind}  <site name="rope_tip" pos="0.075 0 0" size="0.01"/>` : ''}${ropeChain(i + 1)}
${ind}</body>`;
}
const rope = scene({
  model: 'rope_chain',
  center: '0.3 0 1.0', extent: 2.1,
  world: `
    <geom name="gantry_beam" type="box" size="1.45 0.03 0.03" pos="0 0 1.86" rgba="0.4 0.4 0.45 1" contype="0" conaffinity="0"/>
    <geom name="gantry_post_l" type="cylinder" fromto="-1.45 0 0 -1.45 0 1.86" size="0.025" rgba="0.35 0.35 0.4 1"/>
    <geom name="gantry_post_r" type="cylinder" fromto="1.45 0 0 1.45 0 1.86" size="0.025" rgba="0.35 0.35 0.4 1"/>
    <geom name="peg" type="cylinder" fromto="0.35 -0.3 1.2 0.35 0.3 1.2" size="0.03" rgba="0.3 0.6 0.95 1"/>
    <body name="anchor" pos="0 0 1.8">
      <joint name="shake" type="slide" axis="1 0 0" range="-0.6 0.6" damping="20"/>
      <geom name="anchor_block" type="box" size="0.04 0.04 0.03" rgba="0.95 0.55 0.15 1" mass="0.5" contype="0" conaffinity="0"/>${ropeChain(1)}
    </body>`,
  after: `
  <actuator>
    <position name="shake_position" joint="shake" kp="400" ctrlrange="-0.6 0.6"/>
  </actuator>
  <sensor>
    <jointpos name="anchor_position" joint="shake"/>
    <framepos name="tip_position" objtype="site" objname="rope_tip"/>
  </sensor>`,
});

const cloth = scene({
  model: 'cloth_flex',
  center: '0 0 0.7', extent: 1.4,
  world: `
    <geom name="post_l" type="cylinder" fromto="-0.3 0.33 0 -0.3 0.33 1.26" size="0.015" rgba="0.4 0.4 0.45 1"/>
    <geom name="post_r" type="cylinder" fromto="0.3 0.33 0 0.3 0.33 1.26" size="0.015" rgba="0.4 0.4 0.45 1"/>
    <body name="obstacle" pos="0 0 0.25">
      <joint name="obstacle_lift" type="slide" axis="0 0 1" range="0 0.6" damping="50"/>
      <geom name="obstacle_ball" type="sphere" size="0.18" rgba="0.3 0.6 0.95 1" mass="2"/>
    </body>
    <flexcomp name="cloth" type="grid" count="10 10 1" spacing="0.065 0.065 0.065" pos="0 0.035 1.25" radius="0.008" mass="0.3" dim="2" rgba="0.9 0.35 0.4 1">
      <edge equality="true" damping="0.01"/>
      <contact selfcollide="none" condim="3" solref="0.01 1"/>
      <pin id="90 99"/>
    </flexcomp>`,
  after: `
  <actuator>
    <position name="lift_ball" joint="obstacle_lift" kp="400" ctrlrange="0 0.6"/>
  </actuator>
  <sensor>
    <jointpos name="ball_height" joint="obstacle_lift"/>
  </sensor>`,
});

const windViscosity = scene({
  model: 'wind_and_drag',
  option: 'density="1.2" viscosity="0.00002" wind="1.5 0 0"',
  center: '0 0 1', extent: 2,
  world: `
    <geom name="wind_arrow_shaft" type="cylinder" fromto="-1.4 -0.8 1.6 -0.9 -0.8 1.6" size="0.015" rgba="0.6 0.85 1 0.6" contype="0" conaffinity="0"/>
    <geom name="wind_arrow_head" type="capsule" fromto="-0.9 -0.8 1.6 -0.85 -0.8 1.6" size="0.04" rgba="0.6 0.85 1 0.6" contype="0" conaffinity="0"/>
    <body name="winch" pos="0 0 0.05">
      <joint name="winch_height" type="slide" axis="0 0 1" range="0 0.8" damping="50"/>
      <geom name="winch_drum" type="box" size="0.06 0.06 0.05" rgba="0.4 0.4 0.45 1" mass="2"/>
      <site name="tether_base" pos="0 0 0.05" size="0.01"/>
    </body>
    <body name="balloon" pos="0 0 1.2" gravcomp="1.6">
      <freejoint name="balloon_free"/>
      <geom name="balloon_geom" type="sphere" size="0.15" rgba="0.95 0.25 0.3 0.9" mass="0.008"/>
      <site name="tether_top" pos="0 0 -0.15" size="0.008"/>
    </body>
    <body name="leaf" pos="0.4 0.4 1.8" euler="0.3 0.2 0">
      <freejoint name="leaf_free"/>
      <geom name="leaf_geom" type="box" size="0.06 0.04 0.002" rgba="0.4 0.8 0.3 1" mass="0.003" fluidshape="ellipsoid"/>
    </body>
    <body name="paper_ball" pos="0.4 0 1.8">
      <freejoint name="paper_ball_free"/>
      <geom name="paper_ball_geom" type="sphere" size="0.05" rgba="0.95 0.95 0.9 1" mass="0.005" fluidshape="ellipsoid"/>
    </body>
    <body name="steel_ball" pos="0.4 -0.4 1.8">
      <freejoint name="steel_ball_free"/>
      <geom name="steel_ball_geom" type="sphere" size="0.05" rgba="0.7 0.72 0.75 1" density="7800"/>
    </body>`,
  after: `
  <tendon>
    <spatial name="tether" limited="true" range="0 1.0" width="0.003" rgba="0.95 0.95 0.95 1">
      <site site="tether_base"/>
      <site site="tether_top"/>
    </spatial>
  </tendon>
  <actuator>
    <position name="winch_lift" joint="winch_height" kp="500" ctrlrange="0 0.8"/>
  </actuator>
  <sensor>
    <framepos name="balloon_position" objtype="body" objname="balloon"/>
    <framepos name="leaf_position" objtype="body" objname="leaf"/>
    <framepos name="paper_position" objtype="body" objname="paper_ball"/>
    <framepos name="steel_position" objtype="body" objname="steel_ball"/>
    <tendonpos name="tether_length" tendon="tether"/>
  </sensor>`,
});

const coneSegs = 12;
const coneVerts = [
  ...Array.from({ length: coneSegs }, (_, i) => {
    const a = (2 * Math.PI * i) / coneSegs;
    return `${f(0.055 * Math.cos(a))} ${f(0.055 * Math.sin(a))} 0`;
  }),
  '0 0 -0.055',
].join('  ');
const spinningTop = scene({
  model: 'spinning_top_gyroscope',
  option: 'integrator="RK4"',
  timestep: 0.001,
  center: '0.3 0 0.3', extent: 1.0,
  assets: `
    <mesh name="cone" vertex="${coneVerts}"/>
    <texture name="top_stripes" type="cube" builtin="checker" rgb1="0.95 0.3 0.25" rgb2="0.95 0.9 0.8" width="64" height="64"/>
    <material name="top_mat" texture="top_stripes" specular="0.5"/>`,
  world: `
    <body name="top" pos="0 0 0.07" quat="0.99719 0.07493 0 0">
      <freejoint name="top_free"/>
      <geom name="top_disc" type="cylinder" size="0.06 0.012" material="top_mat" density="2000"/>
      <geom name="top_cone" type="mesh" mesh="cone" rgba="0.95 0.75 0.2 1" density="1000"/>
      <geom name="top_stem" type="capsule" fromto="0 0 0 0 0 0.06" size="0.006" rgba="0.3 0.3 0.35 1"/>
      <geom name="top_tip" type="sphere" pos="0 0 -0.058" size="0.004" rgba="0.2 0.2 0.2 1" friction="0.4 0.005 0.0001"/>
      <site name="top_imu" pos="0 0 0" size="0.005"/>
    </body>
    <geom name="gimbal_stand" type="cylinder" fromto="0.6 0 0 0.6 0 0.22" size="0.02" rgba="0.35 0.35 0.4 1"/>
    <geom name="gimbal_foot" type="cylinder" size="0.12 0.01" pos="0.6 0 0.01" rgba="0.3 0.3 0.33 1"/>
    <body name="outer_ring" pos="0.6 0 0.45">
      <joint name="gimbal_yaw" type="hinge" axis="0 0 1" damping="0.002"/>
      <geom name="outer_pin" type="cylinder" fromto="0 0 -0.23 0 0 -0.2" size="0.01" rgba="0.6 0.6 0.65 1" contype="0" conaffinity="0" mass="0.02"/>${ring('outer_ring_seg', 0.2, 'xz', 16, '0.75 0.75 0.8 1')}
      <body name="inner_ring">
        <joint name="gimbal_pitch" type="hinge" axis="1 0 0" damping="0.002"/>
        <geom name="inner_axle_l" type="cylinder" fromto="-0.2 0 0 -0.16 0 0" size="0.006" rgba="0.6 0.6 0.65 1" contype="0" conaffinity="0" mass="0.01"/>
        <geom name="inner_axle_r" type="cylinder" fromto="0.16 0 0 0.2 0 0" size="0.006" rgba="0.6 0.6 0.65 1" contype="0" conaffinity="0" mass="0.01"/>
        <geom name="offset_weight" type="sphere" pos="0 0.16 0" size="0.02" rgba="0.9 0.3 0.25 1" contype="0" conaffinity="0" mass="0.05"/>${ring('inner_ring_seg', 0.16, 'xy', 16, '0.95 0.75 0.25 1')}
        <body name="rotor">
          <joint name="rotor_spin" type="hinge" axis="0 0 1" damping="0.0001"/>
          <geom name="rotor_disc" type="cylinder" size="0.12 0.015" rgba="0.25 0.5 0.95 1" contype="0" conaffinity="0" mass="0.8"/>
          <geom name="rotor_mark" type="box" size="0.1 0.01 0.017" rgba="0.95 0.95 0.95 1" contype="0" conaffinity="0" mass="0.001"/>
          <geom name="rotor_axle" type="cylinder" fromto="0 0 -0.16 0 0 0.16" size="0.005" rgba="0.6 0.6 0.65 1" contype="0" conaffinity="0" mass="0.01"/>
        </body>
      </body>
    </body>`,
  after: `
  <actuator>
    <motor name="rotor_motor" joint="rotor_spin" ctrlrange="-0.5 0.5"/>
  </actuator>
  <sensor>
    <gyro name="top_angular_velocity" site="top_imu"/>
    <framezaxis name="top_axis" objtype="xbody" objname="top"/>
    <jointpos name="precession_angle" joint="gimbal_yaw"/>
    <jointpos name="nutation_angle" joint="gimbal_pitch"/>
    <jointvel name="rotor_rate" joint="rotor_spin"/>
  </sensor>
  <keyframe>
    <key name="spinning" qpos="0 0 0.07 0.99719 0.07493 0 0 0 0 0" qvel="0 0 0 0 0 150 0 0 80"/>
    <key name="fast_spin" qpos="0 0 0.07 0.99719 0.07493 0 0 0 0 0" qvel="0 0 0 0 0 250 0 0 150"/>
  </keyframe>`,
});

// ---------------------------------------------------------------------------
// ENVIRONMENT
// ---------------------------------------------------------------------------

const HF_N = 48;
function terrainElevation(): string {
  const vals: number[] = [];
  for (let r = 0; r < HF_N; r++) {
    for (let c = 0; c < HF_N; c++) {
      const u = (c / (HF_N - 1)) * 2 - 1; // x in [-1,1]
      const v = (r / (HF_N - 1)) * 2 - 1; // y in [-1,1]
      const rad = Math.sqrt(u * u + v * v);
      const ramp = Math.min(1, Math.max(0, (rad - 0.18) / 0.5));
      const smooth = ramp * ramp * (3 - 2 * ramp);
      const hills = 0.5 + 0.25 * Math.sin(5.1 * u + 0.7) * Math.cos(4.3 * v - 0.4) + 0.15 * Math.sin(11 * u * v + 1.3) + 0.1 * Math.cos(9 * v);
      vals.push(Math.max(0, Math.min(1, hills)) * smooth + 0.12 * rad * rad);
    }
  }
  const mx = Math.max(...vals);
  return vals.map((x) => f(x / mx)).join(' ');
}
const terrainRover = rover('rover', '0 0 0.12');
const hfieldTerrain = scene({
  model: 'heightfield_terrain',
  option: 'integrator="implicitfast"',
  center: '0 0 0.3', extent: 4,
  floor: false,
  assets: `
    <hfield name="hills" nrow="${HF_N}" ncol="${HF_N}" size="4 4 0.6 0.1" elevation="${terrainElevation()}"/>
    <texture name="terrain_tex" type="2d" builtin="checker" rgb1="0.35 0.5 0.3" rgb2="0.3 0.42 0.25" width="512" height="512" mark="edge" markrgb="0.45 0.6 0.4"/>
    <material name="terrain_mat" texture="terrain_tex" texrepeat="16 16" texuniform="false"/>`,
  world: `
    <geom name="terrain" type="hfield" hfield="hills" material="terrain_mat" condim="3" friction="1 0.02 0.001"/>
    <geom name="fence_north" type="box" size="4.1 0.05 0.5" pos="0 4.05 0.4" rgba="0.6 0.75 0.9 0.25"/>
    <geom name="fence_south" type="box" size="4.1 0.05 0.5" pos="0 -4.05 0.4" rgba="0.6 0.75 0.9 0.25"/>
    <geom name="fence_east" type="box" size="0.05 4.1 0.5" pos="4.05 0 0.4" rgba="0.6 0.75 0.9 0.25"/>
    <geom name="fence_west" type="box" size="0.05 4.1 0.5" pos="-4.05 0 0.4" rgba="0.6 0.75 0.9 0.25"/>
    <geom name="ground_below" type="plane" size="6 6 0.05" pos="0 0 -0.1" rgba="0.2 0.25 0.2 1"/>${terrainRover.body}
${[[1.2, 0.5], [-1.0, 1.4], [0.6, -1.6], [-1.8, -0.8], [2.2, 1.8], [-0.4, -2.4]].map(([x, y], i) => `    <body name="boulder_${i + 1}" pos="${x} ${y} 1.2">
      <freejoint name="boulder_${i + 1}_free"/>
      <geom name="boulder_${i + 1}_geom" type="sphere" size="${f(0.08 + 0.03 * (i % 3))}" rgba="${['0.95 0.4 0.3 1', '0.3 0.6 0.95 1', '0.95 0.85 0.3 1'][i % 3]}" mass="0.5"/>
    </body>`).join('\n')}`,
  after: `
  <tendon>${terrainRover.tendon}
  </tendon>
  <actuator>${terrainRover.actuator}
  </actuator>
  <sensor>${terrainRover.sensor}
  </sensor>`,
});

const courseRover = rover('rover', '-2.2 0 0.12', '0.3 0.7 0.95 1');
const stairs = Array.from({ length: 6 }, (_, i) =>
  `    <geom name="stair_${i + 1}" type="box" size="0.12 0.5 ${f(0.02 * (i + 1))}" pos="${f(1.2 + i * 0.24)} 1.2 ${f(0.02 * (i + 1))}" rgba="${i % 2 ? '0.75 0.7 0.6 1' : '0.65 0.6 0.5 1'}"/>`).join('\n');
const bumps = Array.from({ length: 4 }, (_, i) =>
  `    <geom name="speed_bump_${i + 1}" type="cylinder" size="0.025 0.5" pos="${f(-1.5 + i * 0.45)} 0 0" euler="1.5708 0 0" rgba="0.95 0.8 0.2 1"/>`).join('\n');
const obstacleCourse = scene({
  model: 'obstacle_course',
  option: 'integrator="implicitfast"',
  center: '0 0 0.2', extent: 3.5,
  floorSize: 4,
  world: `${courseRover.body}
${bumps}
    <geom name="ramp_up" type="box" size="0.5 0.4 0.02" pos="0.6117 -0.2 0.0698" euler="0 -0.18 0" rgba="0.6 0.4 0.3 1"/>
    <geom name="platform" type="box" size="0.4 0.4 0.0895" pos="1.5 -0.2 0.0895" rgba="0.55 0.55 0.6 1"/>
    <geom name="ramp_down" type="box" size="0.5 0.4 0.02" pos="2.3883 -0.2 0.0698" euler="0 0.18 0" rgba="0.6 0.4 0.3 1"/>
${stairs}
    <geom name="seesaw_pivot" type="cylinder" size="0.06 0.45" pos="0 -1.6 0.06" euler="1.5708 0 0" rgba="0.4 0.4 0.45 1"/>
    <body name="seesaw" pos="0 -1.6 0.14">
      <joint name="seesaw_tilt" type="hinge" axis="0 1 0" range="-0.3 0.3" damping="2"/>
      <geom name="seesaw_plank" type="box" size="0.9 0.4 0.02" rgba="0.8 0.5 0.25 1" mass="3"/>
    </body>
${[[-0.4, 1.2], [-0.1, 1.5], [0.2, 1.0], [-0.6, 1.7]].map(([x, y], i) => `    <body name="cone_${i + 1}" pos="${x} ${y} 0.1">
      <freejoint name="cone_${i + 1}_free"/>
      <geom name="cone_${i + 1}_base" type="box" size="0.06 0.06 0.01" pos="0 0 -0.09" rgba="0.95 0.45 0.1 1" mass="0.05"/>
      <geom name="cone_${i + 1}_body" type="cylinder" size="0.035 0.09" rgba="0.95 0.45 0.1 1" mass="0.05"/>
    </body>`).join('\n')}
    <body name="soccer_ball" pos="-1.8 -1.0 0.12">
      <freejoint name="soccer_ball_free"/>
      <geom name="soccer_ball_geom" type="sphere" size="0.11" rgba="0.95 0.95 0.95 1" mass="0.4"/>
    </body>`,
  after: `
  <tendon>${courseRover.tendon}
  </tendon>
  <actuator>${courseRover.actuator}
  </actuator>
  <sensor>${courseRover.sensor}
    <jointpos name="seesaw_angle" joint="seesaw_tilt"/>
  </sensor>`,
});

const tableRoom = scene({
  model: 'table_room',
  center: '0 0 0.8', extent: 2.6,
  floorSize: 2.5,
  assets: `
    <texture name="wood_tex" type="2d" builtin="flat" rgb1="0.55 0.38 0.22" mark="random" random="0.2" markrgb="0.45 0.3 0.18" width="256" height="256"/>
    <material name="wood" texture="wood_tex" texrepeat="3 3" specular="0.2"/>
    <material name="wall" rgba="0.85 0.83 0.78 1" specular="0.05"/>
    <material name="ceramic" rgba="0.95 0.95 0.97 1" specular="0.6" shininess="0.8"/>
    <material name="cabinet" rgba="0.35 0.45 0.55 1" specular="0.3"/>`,
  world: `
    <light name="ceiling_lamp" pos="0 0 2.4" dir="0 0 -1" diffuse="0.6 0.58 0.5" cutoff="70" castshadow="true"/>
    <camera name="room_view" pos="2.2 -2.2 1.9" xyaxes="0.707 0.707 0 -0.35 0.35 0.87"/>
    <geom name="wall_back" type="box" size="2.5 0.05 1.25" pos="0 2.5 1.25" material="wall"/>
    <geom name="wall_left" type="box" size="0.05 2.5 1.25" pos="-2.5 0 1.25" material="wall"/>
    <geom name="table_top" type="box" size="0.7 0.45 0.025" pos="0 0 0.75" material="wood"/>
${[[-0.62, -0.38], [0.62, -0.38], [-0.62, 0.38], [0.62, 0.38]].map(([x, y], i) => `    <geom name="table_leg_${i + 1}" type="box" size="0.03 0.03 0.36" pos="${x} ${y} 0.36" material="wood"/>`).join('\n')}
    <body name="chair" pos="0 -0.8 0.25">
      <freejoint name="chair_free"/>
      <geom name="chair_seat" type="box" size="0.22 0.22 0.02" pos="0 0 0.2" material="wood" mass="2"/>
      <geom name="chair_back" type="box" size="0.22 0.02 0.25" pos="0 -0.2 0.45" material="wood" mass="1"/>
${[[-0.19, -0.19], [0.19, -0.19], [-0.19, 0.19], [0.19, 0.19]].map(([x, y], i) => `      <geom name="chair_leg_${i + 1}" type="box" size="0.02 0.02 0.11" pos="${x} ${y} 0.07" material="wood" mass="0.2"/>`).join('\n')}
    </body>
    <body name="mug" pos="-0.3 0.1 0.835">
      <freejoint name="mug_free"/>
      <geom name="mug_body" type="cylinder" size="0.04 0.055" material="ceramic" mass="0.25"/>
      <geom name="mug_handle" type="capsule" fromto="0.05 0 0.03 0.05 0 -0.03" size="0.012" material="ceramic" mass="0.02"/>
    </body>
    <body name="plate" pos="0.1 -0.15 0.786">
      <freejoint name="plate_free"/>
      <geom name="plate_geom" type="cylinder" size="0.11 0.008" material="ceramic" mass="0.3"/>
    </body>
    <body name="apple" pos="0.1 -0.15 0.84">
      <freejoint name="apple_free"/>
      <geom name="apple_geom" type="ellipsoid" size="0.04 0.04 0.036" rgba="0.85 0.12 0.1 1" mass="0.15"/>
      <geom name="apple_stem" type="capsule" fromto="0 0 0.035 0.005 0 0.05" size="0.003" rgba="0.35 0.25 0.1 1" mass="0.001"/>
    </body>
${[['book_red', '0.8 0.2 0.2 1', 0.83], ['book_blue', '0.2 0.35 0.8 1', 0.87], ['book_green', '0.2 0.6 0.3 1', 0.91]].map(([n, c, z], i) => `    <body name="${n}" pos="${f(0.45 + 0.01 * i)} 0.2 ${z}" euler="0 0 ${f(0.15 * i)}">
      <freejoint name="${n}_free"/>
      <geom name="${n}_geom" type="box" size="0.1 0.07 0.018" rgba="${c}" mass="0.4"/>
    </body>`).join('\n')}
    <body name="ball" pos="-0.5 -0.25 0.81">
      <freejoint name="ball_free"/>
      <geom name="ball_geom" type="sphere" size="0.035" rgba="0.95 0.8 0.2 1" mass="0.06"/>
    </body>
    <geom name="cabinet_left" type="box" size="0.02 0.25 0.4" pos="-2.0 1.6 0.4" material="cabinet"/>
    <geom name="cabinet_right" type="box" size="0.02 0.25 0.4" pos="-1.3 1.6 0.4" material="cabinet"/>
    <geom name="cabinet_top" type="box" size="0.37 0.25 0.02" pos="-1.65 1.6 0.82" material="cabinet"/>
    <geom name="cabinet_bottom" type="box" size="0.37 0.25 0.02" pos="-1.65 1.6 0.02" material="cabinet"/>
    <geom name="cabinet_shelf" type="box" size="0.33 0.25 0.01" pos="-1.65 1.6 0.4" material="cabinet"/>
    <geom name="cabinet_back" type="box" size="0.37 0.02 0.4" pos="-1.65 1.85 0.4" material="cabinet"/>
    <body name="drawer" pos="-1.65 1.58 0.6">
      <joint name="drawer_slide" type="slide" axis="0 -1 0" range="0 0.35" damping="10"/>
      <geom name="drawer_front" type="box" size="0.32 0.015 0.17" pos="0 -0.24 0" rgba="0.55 0.65 0.75 1" mass="0.5"/>
      <geom name="drawer_handle" type="capsule" fromto="-0.08 -0.27 0 0.08 -0.27 0" size="0.012" rgba="0.8 0.8 0.85 1" mass="0.05"/>
      <geom name="drawer_floor" type="box" size="0.31 0.22 0.008" pos="0 0 -0.15" rgba="0.45 0.55 0.65 1" mass="0.3"/>
      <geom name="drawer_side_l" type="box" size="0.008 0.22 0.05" pos="-0.3 0 -0.1" rgba="0.45 0.55 0.65 1" mass="0.1"/>
      <geom name="drawer_side_r" type="box" size="0.008 0.22 0.05" pos="0.3 0 -0.1" rgba="0.45 0.55 0.65 1" mass="0.1"/>
    </body>
    <body name="cabinet_door" pos="-1.98 1.33 0.21">
      <joint name="door_hinge" type="hinge" axis="0 0 1" range="-1.8 0" damping="2"/>
      <geom name="door_panel" type="box" size="0.165 0.012 0.17" pos="0.165 0 0" rgba="0.55 0.65 0.75 1" mass="0.6"/>
      <geom name="door_knob" type="sphere" size="0.015" pos="0.29 -0.03 0" rgba="0.8 0.8 0.85 1" mass="0.02"/>
    </body>`,
  after: `
  <actuator>
    <position name="open_drawer" joint="drawer_slide" kp="200" ctrlrange="0 0.35"/>
    <position name="open_door" joint="door_hinge" kp="20" ctrlrange="-1.8 0"/>
  </actuator>
  <sensor>
    <jointpos name="drawer_opening" joint="drawer_slide"/>
    <jointpos name="door_angle" joint="door_hinge"/>
    <framepos name="ball_position" objtype="body" objname="ball"/>
  </sensor>`,
});

// ---------------------------------------------------------------------------
// registry
// ---------------------------------------------------------------------------

// 궤도형 구동부: GLB(Tripo) 메시 분석으로 만든 모델 (models/tracked_drive/build_drive.py 로 생성)
const trackedDrive = `<mujoco model="tracked_drive">
  <!-- 궤도형(크롤러) 구동부 : GLB 분석 → 프리미티브 재구성. 같은 쪽 바퀴는 equality 로 연동(궤도 벨트 근사),
       left_drive / right_drive 속도 서보로 차동 조향. -->
  <compiler angle="degree" autolimits="true"/>
  <option timestep="0.002" integrator="implicitfast" cone="elliptic" impratio="5"/>

  <default>
    <geom contype="0" conaffinity="0" density="0"/>
    <default class="vis"><geom group="2"/></default>
    <default class="alu"><geom group="2" rgba="0.78 0.8 0.83 1" mass="0.5"/></default>
    <default class="motor"><geom group="2" rgba="0.08 0.08 0.09 1"/></default>
    <default class="belt"><geom group="2" rgba="0.07 0.07 0.07 1"/></default>
    <default class="lug"><geom group="2" rgba="0.12 0.12 0.12 1"/></default>
    <default class="tread">
      <geom contype="1" conaffinity="0" group="2" rgba="0.06 0.06 0.065 1" friction="1.2 0.01 0.001" mass="0.6" condim="4"/>
    </default>
    <default class="wheel"><joint axis="0 1 0" damping="0.02" armature="0.01"/></default>
  </default>

  <statistic center="1 0 0.3" extent="3.5"/>
  <visual><headlight diffuse="0.6 0.6 0.6" ambient="0.35 0.35 0.35"/><global azimuth="-140" elevation="-22"/></visual>
  <asset>
    <!-- 잔디: 초록 바탕에 밝은 잎 반점 (미터당 반복, 평면과 hfield 공통) -->
    <texture name="grass" type="2d" builtin="flat" rgb1="0.19 0.33 0.12" mark="random" random="0.5" markrgb="0.31 0.47 0.18" width="512" height="512"/>
    <material name="grass" texture="grass" texuniform="true" texrepeat="0.8 0.8" specular="0.05" shininess="0.05"/>
    <!-- 울퉁불퉁한 구역: 누렇게 웃자란 풀 (어디가 요철인지 눈에 띄게) -->
    <texture name="grass_wild" type="2d" builtin="flat" rgb1="0.27 0.33 0.12" mark="random" random="0.55" markrgb="0.45 0.47 0.2" width="512" height="512"/>
    <material name="grass_wild" texture="grass_wild" texuniform="true" texrepeat="0.8 0.8" specular="0.05" shininess="0.05"/>
    <hfield name="grass_rough" nrow="21" ncol="41" size="2 1 0.03489 0.02" elevation="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.006 0.018 0.015 0.065 0.068 0.036 0.055 0.049 0.011 0.111 0.116 0.031 0.074 0.084 0.071 0.109 0.119 0.111 0.059 0.064 0.128 0.117 0.117 0.127 0.097 0.078 0.052 0.041 0.062 0.132 0.084 0.059 0.037 0.095 0.107 0.081 0.056 0.024 0.004 0 0 0.028 0.083 0.081 0.185 0.201 0.187 0.162 0.135 0.084 0.291 0.294 0.096 0.303 0.329 0.197 0.333 0.363 0.314 0.202 0.213 0.359 0.41 0.427 0.425 0.301 0.223 0.122 0.158 0.247 0.463 0.287 0.215 0.188 0.293 0.331 0.336 0.204 0.086 0.014 0 0 0.053 0.155 0.326 0.322 0.367 0.636 0.181 0.097 0.315 0.101 0.046 0.104 0.633 0.751 0.557 0.413 0.383 0.443 0.662 0.623 0.291 0.446 0.52 0.579 0.373 0.337 0.439 0.594 0.679 0.77 0.294 0.3 0.79 0.208 0.168 0.637 0.474 0.202 0.013 0 0 0.11 0.331 0.442 0.597 0.556 0.364 0.208 0.209 0.367 0.2 0.18 0.289 0.783 0.863 0.597 0.425 0.357 0.338 0.78 0.801 0.42 0.762 0.799 0.561 0.501 0.563 0.801 0.764 0.729 0.668 0.437 0.496 0.895 0.46 0.456 0.882 0.357 0.143 0.055 0 0 0.116 0.357 0.479 0.668 0.63 0.421 0.283 0.27 0.373 0.235 0.208 0.27 0.633 0.735 0.664 0.521 0.409 0.231 0.7 0.758 0.455 0.772 0.798 0.555 0.49 0.584 0.916 0.736 0.653 0.595 0.511 0.539 0.7 0.42 0.444 0.793 0.33 0.161 0.083 0 0 0.111 0.345 0.607 0.654 0.721 0.975 0.5 0.351 0.4 0.254 0.164 0.051 0.171 0.396 0.918 0.862 0.654 0.113 0.478 0.573 0.481 0.567 0.613 0.661 0.399 0.478 0.964 0.596 0.51 0.63 0.635 0.52 0.184 0.094 0.153 0.413 0.569 0.39 0.128 0 0 0.128 0.381 0.485 0.775 0.7 0.287 0.155 0.112 0.119 0.209 0.23 0.198 0.196 0.315 0.66 0.354 0.305 0.468 0.329 0.371 0.628 0.289 0.23 0.402 0.68 0.744 0.65 0.705 0.706 0.652 0.628 0.508 0.19 0.377 0.364 0.137 0.526 0.414 0.145 0 0 0.106 0.324 0.466 0.801 0.688 0.116 0.213 0.241 0.222 0.222 0.264 0.384 0.373 0.396 0.473 0.255 0.289 0.605 0.366 0.346 0.529 0.276 0.241 0.395 0.778 0.833 0.609 0.668 0.685 0.677 0.679 0.6 0.374 0.444 0.357 0.036 0.486 0.383 0.12 0 0 0.026 0.123 0.53 0.756 0.674 0.315 0.723 0.849 0.8 0.303 0.295 0.769 0.855 0.707 0.198 0.478 0.592 0.641 0.619 0.478 0.097 0.516 0.656 0.634 0.777 0.821 0.806 0.452 0.431 0.724 0.832 0.877 0.896 0.352 0.127 0.027 0.414 0.27 0.034 0 0 0.054 0.221 0.55 0.378 0.304 0.364 0.334 0.421 0.7 0.663 0.606 0.48 0.499 0.492 0.452 0.346 0.32 0.35 0.39 0.394 0.365 0.267 0.36 0.724 0.665 0.589 0.432 0.218 0.301 0.755 0.435 0.325 0.331 0.189 0.121 0.067 0.542 0.345 0.04 0 0 0.062 0.261 0.606 0.314 0.249 0.468 0.214 0.269 0.681 0.783 0.735 0.495 0.463 0.463 0.497 0.26 0.213 0.319 0.41 0.429 0.39 0.197 0.277 0.699 0.644 0.581 0.456 0.185 0.226 0.615 0.386 0.295 0.267 0.28 0.294 0.32 0.644 0.394 0.066 0 0 0.058 0.277 0.748 0.509 0.464 0.713 0.257 0.261 0.73 0.766 0.792 0.828 0.716 0.597 0.372 0.144 0.183 0.52 0.698 0.613 0.191 0.247 0.337 0.538 0.696 0.789 0.899 0.327 0.141 0.185 0.642 0.762 0.647 0.703 0.795 1 0.808 0.459 0.132 0 0 0.086 0.354 0.669 0.675 0.603 0.515 0.36 0.357 0.501 0.298 0.386 0.842 0.647 0.528 0.384 0.414 0.488 0.671 0.53 0.529 0.667 0.73 0.668 0.427 0.331 0.427 0.798 0.778 0.612 0.158 0.587 0.749 0.781 0.848 0.737 0.351 0.272 0.239 0.149 0 0 0.098 0.361 0.517 0.732 0.674 0.387 0.457 0.442 0.33 0.195 0.274 0.636 0.524 0.455 0.369 0.536 0.61 0.655 0.391 0.448 0.876 0.905 0.814 0.526 0.26 0.296 0.668 0.763 0.627 0.142 0.436 0.592 0.744 0.723 0.566 0.138 0.213 0.22 0.134 0 0 0.105 0.304 0.161 0.729 0.736 0.218 0.628 0.589 0.068 0.369 0.36 0.033 0.242 0.314 0.313 0.616 0.653 0.456 0.161 0.301 0.999 0.919 0.899 0.919 0.422 0.286 0.395 0.271 0.201 0.125 0.057 0.155 0.505 0.222 0.137 0.177 0.578 0.383 0.076 0 0 0.067 0.206 0.365 0.634 0.64 0.455 0.484 0.523 0.605 0.729 0.609 0.142 0.172 0.178 0.165 0.721 0.89 0.818 0.35 0.392 0.98 0.54 0.445 0.615 0.481 0.524 0.782 0.269 0.135 0.267 0.406 0.383 0.18 0.201 0.255 0.391 0.635 0.415 0.108 0 0 0.041 0.138 0.341 0.467 0.438 0.373 0.403 0.445 0.532 0.693 0.618 0.243 0.18 0.189 0.277 0.552 0.663 0.703 0.304 0.335 0.82 0.403 0.318 0.494 0.405 0.471 0.75 0.327 0.221 0.339 0.521 0.469 0.137 0.213 0.292 0.443 0.464 0.258 0.06 0 0 0.031 0.109 0.234 0.208 0.134 0.084 0.303 0.303 0.083 0.363 0.419 0.299 0.2 0.244 0.47 0.179 0.125 0.258 0.101 0.16 0.484 0.339 0.318 0.403 0.209 0.209 0.402 0.365 0.345 0.323 0.437 0.41 0.217 0.211 0.244 0.347 0.253 0.111 0.014 0 0 0.004 0.015 0.068 0.04 0.041 0.118 0.094 0.077 0.054 0.104 0.112 0.085 0.095 0.085 0.048 0.065 0.075 0.086 0.105 0.094 0.044 0.068 0.084 0.106 0.083 0.067 0.041 0.083 0.086 0.052 0.059 0.076 0.12 0.061 0.05 0.081 0.065 0.031 0.007 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0"/>
    <hfield name="grass_mounds" nrow="29" ncol="37" size="1.8 1.4 0.14 0.02" elevation="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.002 0.007 0.016 0.021 0.026 0.032 0.038 0.042 0.046 0.048 0.048 0.047 0.044 0.04 0.036 0.032 0.029 0.026 0.025 0.024 0.023 0.022 0.022 0.021 0.019 0.017 0.015 0.012 0.01 0.008 0.007 0.003 0.001 0 0 0 0.002 0.009 0.027 0.059 0.078 0.099 0.121 0.142 0.16 0.173 0.181 0.183 0.178 0.168 0.155 0.14 0.127 0.115 0.108 0.103 0.101 0.1 0.099 0.097 0.092 0.085 0.076 0.066 0.055 0.046 0.037 0.03 0.015 0.006 0.001 0 0 0.004 0.022 0.059 0.115 0.152 0.192 0.234 0.274 0.309 0.336 0.351 0.354 0.346 0.328 0.304 0.279 0.255 0.237 0.225 0.221 0.221 0.223 0.223 0.219 0.209 0.194 0.173 0.15 0.126 0.103 0.083 0.066 0.037 0.015 0.003 0 0 0.008 0.039 0.094 0.152 0.201 0.254 0.309 0.362 0.409 0.444 0.465 0.47 0.46 0.439 0.41 0.379 0.352 0.332 0.323 0.322 0.328 0.335 0.34 0.337 0.324 0.301 0.27 0.234 0.196 0.161 0.129 0.102 0.067 0.031 0.007 0 0 0.009 0.043 0.103 0.167 0.219 0.277 0.337 0.395 0.446 0.484 0.508 0.514 0.505 0.484 0.455 0.425 0.4 0.384 0.38 0.385 0.398 0.412 0.422 0.421 0.408 0.381 0.343 0.299 0.252 0.206 0.165 0.13 0.085 0.039 0.009 0 0 0.01 0.046 0.111 0.179 0.235 0.297 0.361 0.423 0.477 0.519 0.545 0.553 0.545 0.525 0.497 0.469 0.446 0.434 0.435 0.448 0.468 0.49 0.506 0.51 0.497 0.468 0.425 0.372 0.314 0.258 0.206 0.162 0.106 0.048 0.011 0 0 0.01 0.049 0.118 0.19 0.249 0.315 0.382 0.447 0.505 0.549 0.577 0.588 0.581 0.562 0.536 0.509 0.49 0.482 0.488 0.507 0.535 0.565 0.589 0.598 0.589 0.559 0.511 0.451 0.383 0.315 0.252 0.198 0.129 0.058 0.014 0 0 0.011 0.052 0.124 0.2 0.262 0.331 0.402 0.47 0.53 0.578 0.608 0.62 0.615 0.597 0.572 0.547 0.53 0.525 0.536 0.561 0.596 0.634 0.666 0.683 0.678 0.65 0.6 0.533 0.456 0.376 0.302 0.236 0.153 0.069 0.016 0 0 0.012 0.055 0.131 0.21 0.275 0.347 0.421 0.492 0.556 0.606 0.638 0.652 0.649 0.632 0.608 0.584 0.568 0.565 0.578 0.608 0.649 0.695 0.735 0.76 0.762 0.738 0.686 0.614 0.528 0.438 0.352 0.275 0.178 0.08 0.019 0 0 0.012 0.058 0.137 0.221 0.289 0.364 0.441 0.516 0.583 0.635 0.67 0.686 0.683 0.667 0.644 0.62 0.604 0.602 0.617 0.649 0.695 0.747 0.795 0.828 0.837 0.816 0.766 0.689 0.596 0.496 0.399 0.312 0.202 0.09 0.021 0 0 0.013 0.061 0.144 0.232 0.303 0.381 0.463 0.541 0.611 0.666 0.703 0.721 0.719 0.703 0.68 0.656 0.639 0.637 0.652 0.686 0.734 0.791 0.844 0.884 0.898 0.881 0.831 0.753 0.654 0.546 0.44 0.344 0.222 0.099 0.023 0 0 0.014 0.064 0.151 0.243 0.317 0.399 0.484 0.567 0.64 0.698 0.737 0.756 0.755 0.739 0.715 0.69 0.673 0.67 0.685 0.719 0.769 0.828 0.884 0.927 0.945 0.93 0.879 0.798 0.695 0.581 0.469 0.367 0.237 0.105 0.024 0 0 0.014 0.066 0.157 0.253 0.33 0.416 0.505 0.591 0.667 0.728 0.769 0.789 0.788 0.773 0.748 0.723 0.705 0.701 0.716 0.75 0.8 0.859 0.916 0.959 0.976 0.959 0.907 0.823 0.716 0.6 0.484 0.379 0.245 0.109 0.025 0 0 0.015 0.068 0.162 0.261 0.341 0.43 0.522 0.611 0.69 0.753 0.796 0.816 0.816 0.8 0.775 0.75 0.732 0.729 0.745 0.78 0.83 0.888 0.942 0.98 0.992 0.97 0.913 0.826 0.717 0.6 0.485 0.38 0.246 0.11 0.026 0 0 0.015 0.069 0.165 0.266 0.348 0.439 0.534 0.625 0.706 0.77 0.813 0.834 0.833 0.818 0.793 0.769 0.753 0.752 0.771 0.807 0.858 0.913 0.963 0.994 0.997 0.966 0.902 0.811 0.701 0.584 0.471 0.37 0.24 0.107 0.025 0 0 0.015 0.069 0.166 0.268 0.351 0.443 0.538 0.63 0.712 0.776 0.819 0.839 0.839 0.823 0.8 0.778 0.765 0.768 0.79 0.83 0.881 0.935 0.978 1 0.992 0.951 0.878 0.782 0.671 0.556 0.448 0.352 0.228 0.103 0.024 0 0 0.014 0.068 0.164 0.265 0.349 0.44 0.535 0.626 0.707 0.77 0.812 0.831 0.83 0.815 0.793 0.774 0.765 0.773 0.8 0.844 0.897 0.948 0.985 0.997 0.978 0.926 0.844 0.743 0.631 0.52 0.417 0.327 0.213 0.096 0.023 0 0 0.014 0.067 0.16 0.26 0.341 0.431 0.524 0.613 0.691 0.752 0.791 0.809 0.807 0.792 0.772 0.756 0.751 0.764 0.796 0.843 0.897 0.947 0.978 0.982 0.952 0.89 0.802 0.697 0.586 0.479 0.383 0.3 0.195 0.088 0.021 0 0 0.013 0.064 0.154 0.25 0.329 0.416 0.506 0.591 0.665 0.722 0.758 0.774 0.771 0.756 0.737 0.723 0.722 0.739 0.774 0.823 0.878 0.924 0.951 0.948 0.911 0.842 0.75 0.645 0.537 0.436 0.346 0.27 0.176 0.08 0.019 0 0 0.013 0.061 0.147 0.238 0.314 0.397 0.482 0.562 0.631 0.683 0.716 0.728 0.723 0.708 0.69 0.678 0.678 0.697 0.733 0.782 0.834 0.877 0.899 0.891 0.85 0.779 0.688 0.586 0.484 0.39 0.308 0.24 0.156 0.071 0.017 0 0 0.012 0.057 0.137 0.224 0.295 0.373 0.452 0.526 0.59 0.637 0.665 0.674 0.667 0.651 0.633 0.621 0.622 0.64 0.674 0.719 0.766 0.804 0.821 0.81 0.769 0.701 0.615 0.52 0.428 0.343 0.27 0.21 0.137 0.062 0.015 0 0 0.011 0.052 0.127 0.207 0.273 0.345 0.418 0.486 0.543 0.584 0.607 0.613 0.605 0.588 0.569 0.557 0.557 0.571 0.6 0.639 0.679 0.71 0.723 0.711 0.672 0.61 0.533 0.45 0.369 0.295 0.232 0.18 0.117 0.053 0.013 0 0 0.01 0.048 0.116 0.189 0.249 0.314 0.38 0.441 0.491 0.526 0.545 0.548 0.538 0.52 0.502 0.488 0.485 0.496 0.518 0.549 0.58 0.604 0.613 0.601 0.566 0.513 0.448 0.378 0.309 0.248 0.195 0.152 0.099 0.045 0.011 0 0 0.009 0.042 0.103 0.169 0.222 0.28 0.338 0.392 0.435 0.465 0.48 0.48 0.469 0.451 0.433 0.418 0.413 0.419 0.434 0.456 0.479 0.496 0.501 0.489 0.46 0.417 0.364 0.308 0.253 0.203 0.16 0.125 0.082 0.037 0.009 0 0 0.005 0.023 0.063 0.124 0.163 0.206 0.248 0.287 0.318 0.339 0.348 0.347 0.337 0.323 0.308 0.296 0.29 0.291 0.299 0.311 0.324 0.333 0.334 0.325 0.306 0.277 0.242 0.205 0.17 0.137 0.109 0.085 0.047 0.019 0.004 0 0 0.002 0.01 0.029 0.062 0.082 0.103 0.125 0.144 0.159 0.169 0.173 0.172 0.166 0.158 0.15 0.143 0.139 0.138 0.141 0.145 0.149 0.152 0.152 0.147 0.138 0.126 0.11 0.094 0.078 0.063 0.051 0.04 0.02 0.007 0.002 0 0 0 0.002 0.007 0.016 0.021 0.027 0.032 0.037 0.041 0.043 0.044 0.044 0.042 0.04 0.038 0.036 0.034 0.034 0.034 0.035 0.036 0.036 0.036 0.034 0.032 0.029 0.026 0.022 0.019 0.015 0.012 0.01 0.004 0.002 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0"/>
    <hfield name="grass_washboard" nrow="21" ncol="41" size="2 1 0.05803 0.02" elevation="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.003 0.004 0.03 0.115 0.143 0.107 0.041 0.011 0.046 0.114 0.148 0.115 0.048 0.015 0.048 0.118 0.156 0.124 0.053 0.012 0.041 0.112 0.154 0.124 0.057 0.023 0.056 0.122 0.153 0.118 0.048 0.01 0.041 0.111 0.15 0.118 0.03 0.004 0.003 0 0 0.014 0.011 0.084 0.348 0.455 0.347 0.13 0.018 0.124 0.351 0.481 0.385 0.171 0.066 0.175 0.394 0.509 0.404 0.179 0.053 0.15 0.371 0.489 0.386 0.171 0.063 0.171 0.383 0.485 0.374 0.162 0.059 0.17 0.383 0.487 0.377 0.099 0.012 0.012 0 0 0.031 0.017 0.139 0.569 0.765 0.591 0.217 0.015 0.186 0.58 0.818 0.666 0.306 0.13 0.315 0.681 0.868 0.689 0.311 0.103 0.271 0.636 0.822 0.642 0.279 0.098 0.28 0.64 0.814 0.628 0.279 0.124 0.32 0.671 0.828 0.634 0.183 0.022 0.025 0 0 0.052 0.031 0.21 0.691 0.928 0.724 0.283 0.048 0.253 0.706 0.961 0.767 0.336 0.12 0.336 0.77 0.991 0.778 0.336 0.098 0.302 0.736 0.957 0.745 0.316 0.105 0.322 0.755 0.974 0.76 0.335 0.129 0.349 0.776 0.984 0.764 0.271 0.042 0.045 0 0 0.051 0.038 0.231 0.722 0.968 0.769 0.332 0.104 0.313 0.739 0.946 0.726 0.288 0.058 0.266 0.7 0.92 0.707 0.274 0.054 0.266 0.702 0.926 0.715 0.289 0.083 0.303 0.748 0.991 0.79 0.342 0.095 0.293 0.741 0.987 0.788 0.293 0.056 0.05 0 0 0.05 0.042 0.243 0.738 0.989 0.793 0.358 0.134 0.346 0.758 0.938 0.704 0.262 0.025 0.229 0.662 0.882 0.669 0.24 0.029 0.247 0.683 0.909 0.699 0.274 0.071 0.293 0.745 1 0.806 0.346 0.077 0.263 0.722 0.989 0.801 0.304 0.063 0.052 0 0 0.051 0.04 0.236 0.724 0.964 0.761 0.335 0.128 0.348 0.763 0.95 0.72 0.275 0.033 0.235 0.668 0.888 0.675 0.254 0.056 0.281 0.708 0.916 0.697 0.276 0.079 0.304 0.744 0.977 0.77 0.326 0.086 0.287 0.731 0.969 0.766 0.281 0.056 0.051 0 0 0.051 0.036 0.224 0.698 0.916 0.702 0.292 0.115 0.351 0.773 0.973 0.749 0.299 0.049 0.246 0.679 0.899 0.686 0.278 0.105 0.344 0.753 0.93 0.694 0.279 0.094 0.325 0.742 0.933 0.704 0.289 0.101 0.332 0.747 0.933 0.701 0.237 0.043 0.049 0 0 0.051 0.033 0.217 0.684 0.891 0.671 0.269 0.108 0.353 0.779 0.985 0.764 0.312 0.058 0.252 0.685 0.905 0.692 0.292 0.132 0.377 0.778 0.938 0.692 0.281 0.102 0.336 0.742 0.909 0.668 0.268 0.11 0.356 0.755 0.913 0.666 0.214 0.036 0.048 0 0 0.047 0.03 0.219 0.692 0.912 0.699 0.288 0.109 0.345 0.768 0.97 0.748 0.305 0.067 0.271 0.701 0.916 0.701 0.297 0.131 0.374 0.776 0.938 0.694 0.282 0.104 0.339 0.749 0.927 0.691 0.284 0.113 0.352 0.756 0.921 0.678 0.223 0.041 0.049 0 0 0.041 0.023 0.221 0.707 0.95 0.75 0.322 0.111 0.329 0.748 0.943 0.717 0.291 0.085 0.305 0.731 0.937 0.716 0.307 0.131 0.367 0.772 0.938 0.696 0.285 0.108 0.343 0.764 0.959 0.733 0.314 0.12 0.346 0.757 0.935 0.7 0.24 0.05 0.052 0 0 0.037 0.019 0.222 0.715 0.971 0.778 0.34 0.112 0.32 0.738 0.929 0.7 0.283 0.094 0.324 0.747 0.948 0.725 0.312 0.13 0.364 0.769 0.937 0.697 0.287 0.11 0.346 0.771 0.977 0.756 0.33 0.123 0.343 0.758 0.943 0.711 0.25 0.055 0.053 0 0 0.043 0.032 0.238 0.723 0.958 0.753 0.323 0.109 0.326 0.741 0.929 0.699 0.28 0.089 0.317 0.746 0.959 0.743 0.321 0.121 0.345 0.756 0.933 0.696 0.281 0.095 0.326 0.75 0.953 0.731 0.305 0.099 0.32 0.739 0.933 0.707 0.241 0.045 0.049 0 0 0.053 0.055 0.269 0.738 0.933 0.706 0.291 0.105 0.336 0.748 0.929 0.696 0.275 0.078 0.303 0.745 0.981 0.776 0.337 0.105 0.311 0.73 0.923 0.696 0.271 0.067 0.288 0.71 0.909 0.684 0.26 0.055 0.276 0.705 0.916 0.698 0.226 0.027 0.042 0 0 0.058 0.067 0.285 0.746 0.92 0.681 0.274 0.102 0.341 0.752 0.93 0.694 0.272 0.072 0.296 0.744 0.992 0.794 0.345 0.096 0.293 0.716 0.918 0.696 0.266 0.052 0.268 0.689 0.885 0.659 0.235 0.031 0.253 0.686 0.906 0.693 0.217 0.017 0.038 0 0 0.057 0.069 0.293 0.754 0.924 0.684 0.275 0.098 0.334 0.749 0.935 0.704 0.275 0.062 0.279 0.723 0.963 0.762 0.326 0.102 0.312 0.733 0.93 0.704 0.278 0.071 0.29 0.705 0.89 0.659 0.239 0.044 0.27 0.706 0.93 0.719 0.241 0.032 0.043 0 0 0.033 0.046 0.217 0.648 0.787 0.582 0.232 0.076 0.271 0.628 0.798 0.61 0.237 0.036 0.208 0.576 0.768 0.591 0.245 0.095 0.294 0.644 0.802 0.607 0.253 0.089 0.28 0.621 0.76 0.555 0.208 0.056 0.254 0.626 0.822 0.649 0.2 0.038 0.031 0 0 0.015 0.024 0.118 0.388 0.469 0.347 0.138 0.043 0.157 0.371 0.476 0.367 0.142 0.016 0.114 0.331 0.44 0.334 0.135 0.059 0.184 0.39 0.481 0.364 0.156 0.062 0.177 0.376 0.453 0.329 0.125 0.039 0.159 0.38 0.499 0.398 0.115 0.023 0.016 0 0 0.004 0.005 0.031 0.117 0.145 0.108 0.043 0.015 0.051 0.117 0.149 0.114 0.045 0.007 0.038 0.107 0.143 0.11 0.046 0.017 0.054 0.118 0.147 0.111 0.046 0.016 0.052 0.116 0.141 0.103 0.039 0.01 0.046 0.116 0.154 0.122 0.033 0.006 0.004 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0"/>
    <hfield name="grass_bumpy" nrow="41" ncol="37" size="1.8 2 0.09685 0.02" elevation="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.002 0.018 0.046 0.078 0.093 0.125 0.122 0.115 0.105 0.085 0.062 0.028 0.033 0.025 0.032 0.04 0.043 0.064 0.074 0.094 0.087 0.08 0.096 0.098 0.086 0.094 0.112 0.12 0.101 0.106 0.078 0.085 0.045 0.017 0.004 0 0 0.012 0.067 0.169 0.284 0.307 0.351 0.288 0.31 0.328 0.324 0.302 0.263 0.24 0.142 0.124 0.128 0.113 0.259 0.337 0.365 0.327 0.265 0.215 0.224 0.205 0.227 0.266 0.301 0.333 0.353 0.26 0.252 0.154 0.068 0.016 0 0 0.025 0.152 0.375 0.574 0.563 0.523 0.431 0.385 0.453 0.547 0.583 0.661 0.534 0.336 0.233 0.2 0.206 0.401 0.591 0.724 0.619 0.418 0.279 0.314 0.226 0.283 0.353 0.402 0.464 0.545 0.508 0.484 0.321 0.162 0.048 0 0 0.042 0.259 0.601 0.778 0.707 0.585 0.497 0.366 0.454 0.619 0.699 0.834 0.691 0.472 0.28 0.196 0.271 0.435 0.649 0.902 0.771 0.491 0.329 0.376 0.222 0.31 0.399 0.441 0.484 0.573 0.676 0.653 0.517 0.301 0.102 0 0 0.051 0.229 0.568 0.777 0.635 0.542 0.33 0.35 0.464 0.616 0.73 0.672 0.753 0.522 0.281 0.166 0.276 0.557 0.653 0.821 0.771 0.583 0.377 0.364 0.312 0.353 0.387 0.435 0.573 0.497 0.638 0.628 0.56 0.354 0.106 0 0 0.038 0.145 0.376 0.541 0.437 0.398 0.3 0.318 0.418 0.568 0.693 0.6 0.601 0.373 0.258 0.288 0.455 0.408 0.742 0.785 0.659 0.501 0.44 0.258 0.405 0.268 0.225 0.275 0.423 0.422 0.421 0.518 0.449 0.28 0.102 0 0 0.05 0.149 0.317 0.406 0.277 0.409 0.3 0.334 0.391 0.487 0.589 0.445 0.567 0.42 0.336 0.327 0.392 0.529 0.644 0.739 0.596 0.391 0.328 0.309 0.399 0.303 0.232 0.226 0.313 0.364 0.359 0.358 0.365 0.299 0.12 0 0 0.037 0.131 0.292 0.37 0.244 0.28 0.273 0.318 0.359 0.423 0.49 0.544 0.512 0.522 0.443 0.36 0.382 0.588 0.561 0.677 0.616 0.474 0.377 0.273 0.393 0.22 0.194 0.247 0.276 0.253 0.283 0.415 0.403 0.28 0.102 0 0 0.048 0.18 0.337 0.399 0.363 0.353 0.418 0.356 0.375 0.449 0.517 0.521 0.462 0.524 0.484 0.436 0.494 0.511 0.495 0.548 0.551 0.481 0.355 0.341 0.403 0.299 0.245 0.226 0.227 0.283 0.41 0.503 0.424 0.279 0.11 0 0 0.072 0.257 0.44 0.52 0.589 0.548 0.643 0.55 0.524 0.531 0.542 0.46 0.415 0.532 0.578 0.594 0.624 0.437 0.41 0.417 0.433 0.385 0.27 0.405 0.389 0.405 0.353 0.268 0.233 0.37 0.563 0.553 0.449 0.311 0.131 0 0 0.088 0.295 0.55 0.717 0.813 0.702 0.747 0.863 0.792 0.609 0.482 0.521 0.415 0.621 0.747 0.748 0.611 0.502 0.336 0.433 0.374 0.231 0.179 0.356 0.321 0.395 0.466 0.454 0.353 0.422 0.56 0.511 0.49 0.374 0.139 0 0 0.096 0.309 0.637 0.838 0.767 0.988 0.813 0.848 0.803 0.66 0.525 0.498 0.505 0.548 0.608 0.67 0.733 0.66 0.294 0.358 0.317 0.227 0.25 0.25 0.311 0.469 0.54 0.519 0.49 0.614 0.602 0.608 0.541 0.369 0.133 0 0 0.072 0.347 0.744 0.923 0.831 0.903 0.947 0.856 0.77 0.618 0.434 0.406 0.533 0.524 0.704 0.847 0.736 0.619 0.415 0.394 0.329 0.256 0.292 0.182 0.275 0.398 0.432 0.399 0.414 0.647 0.713 0.717 0.577 0.352 0.124 0 0 0.065 0.298 0.7 0.942 0.869 0.901 0.816 0.73 0.682 0.567 0.411 0.401 0.492 0.505 0.717 0.86 0.696 0.599 0.35 0.266 0.257 0.245 0.253 0.246 0.286 0.377 0.414 0.417 0.5 0.596 0.753 0.778 0.616 0.313 0.076 0 0 0.06 0.306 0.703 0.915 0.844 0.874 0.705 0.713 0.636 0.463 0.335 0.313 0.357 0.498 0.725 0.859 0.762 0.633 0.306 0.236 0.213 0.191 0.229 0.228 0.236 0.359 0.425 0.423 0.46 0.592 0.839 0.918 0.683 0.29 0.056 0 0 0.056 0.326 0.731 0.91 0.816 0.834 0.645 0.742 0.637 0.412 0.301 0.217 0.277 0.523 0.743 0.849 0.799 0.632 0.315 0.237 0.182 0.142 0.217 0.175 0.215 0.36 0.452 0.448 0.435 0.624 0.861 1 0.728 0.29 0.057 0 0 0.055 0.296 0.708 0.925 0.786 0.751 0.605 0.69 0.648 0.515 0.437 0.254 0.437 0.62 0.778 0.82 0.689 0.564 0.471 0.286 0.224 0.202 0.225 0.151 0.32 0.415 0.515 0.563 0.6 0.68 0.707 0.87 0.686 0.303 0.062 0 0 0.074 0.27 0.531 0.664 0.627 0.683 0.629 0.626 0.659 0.647 0.559 0.533 0.652 0.614 0.702 0.758 0.653 0.656 0.72 0.534 0.508 0.482 0.374 0.234 0.361 0.426 0.517 0.574 0.61 0.565 0.621 0.636 0.582 0.329 0.071 0 0 0.099 0.302 0.485 0.539 0.5 0.499 0.509 0.559 0.593 0.651 0.75 0.672 0.787 0.757 0.691 0.658 0.736 0.695 0.719 0.884 0.778 0.501 0.273 0.155 0.358 0.497 0.597 0.663 0.75 0.574 0.622 0.548 0.476 0.309 0.101 0 0 0.094 0.264 0.389 0.428 0.443 0.477 0.633 0.638 0.666 0.729 0.775 0.705 0.739 0.719 0.667 0.64 0.722 0.85 0.81 0.914 0.83 0.598 0.379 0.26 0.393 0.485 0.63 0.725 0.724 0.577 0.579 0.555 0.491 0.313 0.1 0 0 0.087 0.266 0.446 0.547 0.585 0.554 0.647 0.625 0.635 0.685 0.749 0.683 0.741 0.673 0.665 0.698 0.777 0.856 0.754 0.817 0.771 0.605 0.423 0.299 0.356 0.544 0.696 0.76 0.745 0.611 0.505 0.493 0.434 0.277 0.093 0 0 0.089 0.292 0.551 0.731 0.796 0.702 0.685 0.654 0.638 0.633 0.662 0.635 0.731 0.653 0.689 0.776 0.861 0.77 0.657 0.694 0.678 0.578 0.46 0.339 0.381 0.617 0.742 0.771 0.77 0.631 0.48 0.456 0.378 0.232 0.084 0 0 0.101 0.311 0.585 0.796 0.912 0.859 0.837 0.818 0.78 0.658 0.48 0.566 0.619 0.669 0.731 0.803 0.898 0.666 0.63 0.617 0.601 0.55 0.506 0.415 0.546 0.602 0.671 0.712 0.71 0.594 0.603 0.579 0.428 0.22 0.072 0 0 0.107 0.39 0.757 0.926 0.851 0.876 0.789 0.941 0.85 0.603 0.407 0.389 0.464 0.702 0.798 0.793 0.78 0.787 0.626 0.513 0.485 0.444 0.384 0.535 0.557 0.616 0.663 0.67 0.647 0.605 0.512 0.423 0.377 0.244 0.076 0 0 0.086 0.34 0.661 0.85 0.941 0.873 0.847 0.898 0.858 0.729 0.611 0.547 0.58 0.734 0.806 0.831 0.854 0.614 0.46 0.363 0.382 0.382 0.316 0.465 0.526 0.622 0.635 0.629 0.694 0.673 0.427 0.407 0.366 0.237 0.081 0 0 0.068 0.308 0.622 0.794 0.876 0.837 0.805 0.713 0.74 0.742 0.624 0.538 0.603 0.718 0.803 0.825 0.741 0.559 0.419 0.402 0.395 0.341 0.271 0.382 0.37 0.402 0.525 0.598 0.514 0.533 0.414 0.356 0.384 0.302 0.105 0 0 0.053 0.277 0.609 0.79 0.799 0.678 0.657 0.603 0.66 0.706 0.638 0.61 0.701 0.693 0.741 0.774 0.684 0.609 0.369 0.312 0.321 0.317 0.3 0.289 0.354 0.306 0.401 0.467 0.356 0.465 0.356 0.366 0.409 0.318 0.107 0 0 0.048 0.258 0.602 0.797 0.751 0.578 0.559 0.566 0.612 0.649 0.634 0.658 0.777 0.673 0.685 0.734 0.688 0.637 0.335 0.231 0.264 0.319 0.356 0.287 0.407 0.317 0.339 0.367 0.301 0.425 0.356 0.385 0.396 0.296 0.103 0 0 0.052 0.219 0.497 0.671 0.649 0.628 0.606 0.555 0.568 0.61 0.631 0.63 0.749 0.657 0.636 0.672 0.681 0.495 0.362 0.328 0.337 0.338 0.354 0.401 0.402 0.35 0.349 0.361 0.364 0.338 0.502 0.371 0.32 0.259 0.108 0 0 0.046 0.143 0.373 0.533 0.413 0.54 0.714 0.761 0.77 0.784 0.781 0.65 0.581 0.61 0.542 0.53 0.668 0.408 0.451 0.418 0.347 0.27 0.27 0.13 0.354 0.388 0.392 0.409 0.511 0.529 0.445 0.548 0.508 0.305 0.088 0 0 0.028 0.159 0.303 0.317 0.296 0.508 0.593 0.758 0.736 0.676 0.664 0.629 0.644 0.665 0.507 0.383 0.471 0.624 0.472 0.53 0.543 0.417 0.166 0.277 0.312 0.277 0.374 0.466 0.488 0.561 0.51 0.543 0.428 0.218 0.059 0 0 0.044 0.135 0.188 0.182 0.257 0.554 0.596 0.726 0.771 0.769 0.694 0.782 0.619 0.599 0.492 0.419 0.484 0.637 0.626 0.714 0.605 0.384 0.212 0.131 0.15 0.269 0.422 0.513 0.532 0.455 0.644 0.583 0.429 0.222 0.067 0 0 0.054 0.145 0.243 0.307 0.366 0.516 0.606 0.63 0.692 0.768 0.751 0.8 0.675 0.592 0.471 0.393 0.403 0.608 0.657 0.629 0.554 0.415 0.245 0.093 0.217 0.343 0.502 0.6 0.612 0.496 0.559 0.575 0.459 0.25 0.079 0 0 0.055 0.177 0.361 0.493 0.495 0.44 0.497 0.46 0.531 0.686 0.806 0.795 0.756 0.615 0.435 0.321 0.304 0.505 0.564 0.475 0.458 0.414 0.271 0.167 0.328 0.488 0.66 0.747 0.715 0.621 0.462 0.521 0.467 0.273 0.083 0 0 0.047 0.206 0.42 0.532 0.518 0.423 0.248 0.303 0.402 0.584 0.808 0.856 0.775 0.645 0.428 0.306 0.341 0.336 0.379 0.456 0.388 0.292 0.304 0.313 0.284 0.627 0.829 0.854 0.748 0.703 0.558 0.453 0.42 0.27 0.073 0 0 0.055 0.235 0.537 0.73 0.653 0.558 0.362 0.262 0.395 0.615 0.717 1 0.827 0.659 0.401 0.255 0.301 0.401 0.227 0.267 0.303 0.338 0.381 0.235 0.469 0.594 0.788 0.914 0.873 0.697 0.551 0.464 0.357 0.233 0.101 0 0 0.034 0.181 0.381 0.518 0.477 0.471 0.261 0.239 0.322 0.458 0.572 0.771 0.694 0.452 0.275 0.241 0.325 0.349 0.328 0.274 0.239 0.223 0.225 0.162 0.311 0.449 0.606 0.693 0.651 0.433 0.352 0.32 0.248 0.162 0.061 0 0 0.022 0.085 0.194 0.336 0.351 0.299 0.239 0.247 0.249 0.272 0.333 0.297 0.291 0.218 0.162 0.165 0.212 0.114 0.118 0.121 0.128 0.133 0.135 0.091 0.129 0.259 0.329 0.336 0.3 0.221 0.173 0.175 0.121 0.066 0.02 0 0 0.006 0.022 0.056 0.108 0.112 0.107 0.091 0.106 0.099 0.087 0.093 0.068 0.069 0.067 0.061 0.061 0.065 0.026 0.028 0.024 0.023 0.023 0.026 0.025 0.029 0.071 0.087 0.084 0.073 0.072 0.041 0.04 0.024 0.012 0.003 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0"/>
  </asset>
  <worldbody>
    <light pos="0 0 4" dir="0 0 -1" directional="true"/>
    <!-- 잔디광장: 평면 + 군데군데 울퉁불퉁한 구역(hfield) -->
    <geom name="floor" type="plane" size="0 0 0.05" material="grass" contype="1" conaffinity="1" condim="3"/>
    <geom name="grass_rough" type="hfield" hfield="grass_rough" pos="2.4 2.4 0.001" material="grass_wild" contype="1" conaffinity="1" condim="3"/>  <!-- 잔요철 잔디 (~3.5 cm) -->
    <geom name="grass_mounds" type="hfield" hfield="grass_mounds" pos="-1.6 3 0.001" material="grass_wild" contype="1" conaffinity="1" condim="3"/>  <!-- 완만한 둔덕 (최고 14 cm) -->
    <geom name="grass_washboard" type="hfield" hfield="grass_washboard" pos="2.4 -2.6 0.001" material="grass_wild" contype="1" conaffinity="1" condim="3"/>  <!-- 빨래판 둔턱 (5 cm, 파장 0.6 m) -->
    <geom name="grass_bumpy" type="hfield" hfield="grass_bumpy" pos="7 0 0.001" material="grass_wild" contype="1" conaffinity="1" condim="3"/>  <!-- 경사로 너머 울퉁불퉁 (~10 cm) -->
    <!-- 장애물: 경사로, 턱, 흩어진 블록 -->
    <geom name="ramp" type="box" size="0.6 0.6 0.02" pos="3 0 0.12" euler="0 -12 0" rgba="0.6 0.5 0.35 1" contype="1" conaffinity="1"/>
    <geom name="ramp_top" type="box" size="0.5 0.6 0.13" pos="4.05 0 0.13" rgba="0.6 0.5 0.35 1" contype="1" conaffinity="1"/>
    <geom name="step" type="box" size="0.15 0.8 0.04" pos="1.6 0 0.04" rgba="0.5 0.52 0.55 1" contype="1" conaffinity="1"/>
    <geom type="box" size="0.05 0.05 0.03" pos="1.0 0.35 0.03" rgba="0.8 0.4 0.2 1" contype="1" conaffinity="1"/>
    <geom type="box" size="0.05 0.05 0.03" pos="1.1 -0.3 0.03" rgba="0.8 0.4 0.2 1" contype="1" conaffinity="1"/>
    <body name="chassis" pos="0 0 0.002">
      <freejoint/>
      <inertial pos="0 0 0.2" mass="18" diaginertia="1.1 1.6 2.4"/>
      <camera name="chase" pos="-1.8 0 0.9" xyaxes="0 -1 0 0.42 0 0.91" mode="trackcom"/>
      <site name="imu" pos="0 0 0.25"/>
      <geom class="alu" type="box" size="0.47 0.016 0.016" pos="0 0.27 0.3"/>
      <geom class="alu" type="box" size="0.47 0.016 0.016" pos="0 -0.27 0.3"/>
      <geom class="alu" type="box" size="0.016 0.27 0.016" pos="0.47 0 0.3"/>
      <geom class="alu" type="box" size="0.016 0.27 0.016" pos="-0.47 0 0.3"/>
      <geom class="alu" type="box" size="0.016 0.27 0.016" pos="0.05 0 0.3"/>
      <geom class="alu" type="box" size="0.016 0.016 0.07" pos="0.4 0.27 0.225"/>
      <geom class="alu" type="box" size="0.016 0.016 0.07" pos="0.4 -0.27 0.225"/>
      <geom class="alu" type="box" size="0.016 0.016 0.07" pos="-0.4 0.27 0.225"/>
      <geom class="alu" type="box" size="0.016 0.016 0.07" pos="-0.4 -0.27 0.225"/>
      <geom name="deck" class="alu" type="box" size="0.42 0.26 0.006" pos="0 0 0.17" rgba="0.55 0.57 0.6 1" mass="2"/>
      <geom class="alu" type="box" size="0.395 0.006 0.08" pos="0 0.28 0.18"/>
      <geom class="alu" type="box" size="0.395 0.006 0.08" pos="0 -0.28 0.18"/>
      <geom class="vis" type="cylinder" size="0.008 0.36" pos="0.365 0 0.135" zaxis="0 1 0" rgba="0.15 0.15 0.15 1"/>
      <geom class="vis" type="cylinder" size="0.008 0.36" pos="-0.365 0 0.135" zaxis="0 1 0" rgba="0.15 0.15 0.15 1"/>
      <geom class="motor" type="box" size="0.075 0.055 0.05" pos="-0.325 0.145 0.28" mass="1.5"/>
      <geom class="motor" type="box" size="0.075 0.055 0.05" pos="-0.325 -0.145 0.28" mass="1.5"/>
      <geom class="vis" type="cylinder" size="0.012 0.03" pos="-0.345 0.145 0.36" rgba="0.8 0.8 0.82 1"/>
      <geom class="vis" type="cylinder" size="0.012 0.03" pos="-0.345 -0.145 0.36" rgba="0.8 0.8 0.82 1"/>

      <!-- 왼쪽 궤도 -->
      <geom class="vis" type="box" size="0.365 0.006 0.095" pos="0 0.27 0.135" rgba="0.55 0.57 0.6 1"/>
      <geom name="left_belt_top" class="belt" type="box" size="0.365 0.06 0.009" pos="0 0.36 0.261"/>
      <geom name="left_belt_bottom" class="belt" type="box" size="0.365 0.06 0.009" pos="0 0.36 0.009"/>
      <geom name="left_lug_t0" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.365 0.36 0.274"/>
      <geom name="left_lug_b0" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.365 0.36 0.004"/>
      <geom name="left_lug_t1" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.3346 0.36 0.274"/>
      <geom name="left_lug_b1" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.3346 0.36 0.004"/>
      <geom name="left_lug_t2" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.3042 0.36 0.274"/>
      <geom name="left_lug_b2" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.3042 0.36 0.004"/>
      <geom name="left_lug_t3" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.2737 0.36 0.274"/>
      <geom name="left_lug_b3" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.2737 0.36 0.004"/>
      <geom name="left_lug_t4" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.2433 0.36 0.274"/>
      <geom name="left_lug_b4" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.2433 0.36 0.004"/>
      <geom name="left_lug_t5" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.2129 0.36 0.274"/>
      <geom name="left_lug_b5" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.2129 0.36 0.004"/>
      <geom name="left_lug_t6" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.1825 0.36 0.274"/>
      <geom name="left_lug_b6" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.1825 0.36 0.004"/>
      <geom name="left_lug_t7" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.1521 0.36 0.274"/>
      <geom name="left_lug_b7" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.1521 0.36 0.004"/>
      <geom name="left_lug_t8" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.1217 0.36 0.274"/>
      <geom name="left_lug_b8" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.1217 0.36 0.004"/>
      <geom name="left_lug_t9" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.09125 0.36 0.274"/>
      <geom name="left_lug_b9" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.09125 0.36 0.004"/>
      <geom name="left_lug_t10" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.06083 0.36 0.274"/>
      <geom name="left_lug_b10" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.06083 0.36 0.004"/>
      <geom name="left_lug_t11" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.03042 0.36 0.274"/>
      <geom name="left_lug_b11" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.03042 0.36 0.004"/>
      <geom name="left_lug_t12" class="lug" type="box" size="0.012 0.062 0.006" pos="0 0.36 0.274"/>
      <geom name="left_lug_b12" class="lug" type="box" size="0.012 0.062 0.004" pos="0 0.36 0.004"/>
      <geom name="left_lug_t13" class="lug" type="box" size="0.012 0.062 0.006" pos="0.03042 0.36 0.274"/>
      <geom name="left_lug_b13" class="lug" type="box" size="0.012 0.062 0.004" pos="0.03042 0.36 0.004"/>
      <geom name="left_lug_t14" class="lug" type="box" size="0.012 0.062 0.006" pos="0.06083 0.36 0.274"/>
      <geom name="left_lug_b14" class="lug" type="box" size="0.012 0.062 0.004" pos="0.06083 0.36 0.004"/>
      <geom name="left_lug_t15" class="lug" type="box" size="0.012 0.062 0.006" pos="0.09125 0.36 0.274"/>
      <geom name="left_lug_b15" class="lug" type="box" size="0.012 0.062 0.004" pos="0.09125 0.36 0.004"/>
      <geom name="left_lug_t16" class="lug" type="box" size="0.012 0.062 0.006" pos="0.1217 0.36 0.274"/>
      <geom name="left_lug_b16" class="lug" type="box" size="0.012 0.062 0.004" pos="0.1217 0.36 0.004"/>
      <geom name="left_lug_t17" class="lug" type="box" size="0.012 0.062 0.006" pos="0.1521 0.36 0.274"/>
      <geom name="left_lug_b17" class="lug" type="box" size="0.012 0.062 0.004" pos="0.1521 0.36 0.004"/>
      <geom name="left_lug_t18" class="lug" type="box" size="0.012 0.062 0.006" pos="0.1825 0.36 0.274"/>
      <geom name="left_lug_b18" class="lug" type="box" size="0.012 0.062 0.004" pos="0.1825 0.36 0.004"/>
      <geom name="left_lug_t19" class="lug" type="box" size="0.012 0.062 0.006" pos="0.2129 0.36 0.274"/>
      <geom name="left_lug_b19" class="lug" type="box" size="0.012 0.062 0.004" pos="0.2129 0.36 0.004"/>
      <geom name="left_lug_t20" class="lug" type="box" size="0.012 0.062 0.006" pos="0.2433 0.36 0.274"/>
      <geom name="left_lug_b20" class="lug" type="box" size="0.012 0.062 0.004" pos="0.2433 0.36 0.004"/>
      <geom name="left_lug_t21" class="lug" type="box" size="0.012 0.062 0.006" pos="0.2737 0.36 0.274"/>
      <geom name="left_lug_b21" class="lug" type="box" size="0.012 0.062 0.004" pos="0.2737 0.36 0.004"/>
      <geom name="left_lug_t22" class="lug" type="box" size="0.012 0.062 0.006" pos="0.3042 0.36 0.274"/>
      <geom name="left_lug_b22" class="lug" type="box" size="0.012 0.062 0.004" pos="0.3042 0.36 0.004"/>
      <geom name="left_lug_t23" class="lug" type="box" size="0.012 0.062 0.006" pos="0.3346 0.36 0.274"/>
      <geom name="left_lug_b23" class="lug" type="box" size="0.012 0.062 0.004" pos="0.3346 0.36 0.004"/>
      <geom name="left_lug_t24" class="lug" type="box" size="0.012 0.062 0.006" pos="0.365 0.36 0.274"/>
      <geom name="left_lug_b24" class="lug" type="box" size="0.012 0.062 0.004" pos="0.365 0.36 0.004"/>
      <body name="left_idler" pos="0.365 0.36 0.135">
        <joint name="left_idler_spin" class="wheel"/>
        <geom name="left_idler_tread" class="tread" type="cylinder" size="0.135 0.06" zaxis="0 1 0"/>
        <geom class="vis" type="cylinder" size="0.0675 0.063" zaxis="0 1 0" rgba="0.2 0.2 0.22 1"/>
        <geom class="vis" type="box" size="0.06075 0.066 0.01" rgba="0.45 0.46 0.48 1"/>
        <geom class="vis" type="box" size="0.01 0.066 0.06075" rgba="0.45 0.46 0.48 1"/>
      </body>
      <body name="left_road1" pos="0.1217 0.36 0.135">
        <joint name="left_road1_spin" class="wheel"/>
        <geom name="left_road1_tread" class="tread" type="cylinder" size="0.135 0.06" zaxis="0 1 0"/>
        <geom class="vis" type="cylinder" size="0.0675 0.063" zaxis="0 1 0" rgba="0.2 0.2 0.22 1"/>
        <geom class="vis" type="box" size="0.06075 0.066 0.01" rgba="0.45 0.46 0.48 1"/>
        <geom class="vis" type="box" size="0.01 0.066 0.06075" rgba="0.45 0.46 0.48 1"/>
      </body>
      <body name="left_road2" pos="-0.1217 0.36 0.135">
        <joint name="left_road2_spin" class="wheel"/>
        <geom name="left_road2_tread" class="tread" type="cylinder" size="0.135 0.06" zaxis="0 1 0"/>
        <geom class="vis" type="cylinder" size="0.0675 0.063" zaxis="0 1 0" rgba="0.2 0.2 0.22 1"/>
        <geom class="vis" type="box" size="0.06075 0.066 0.01" rgba="0.45 0.46 0.48 1"/>
        <geom class="vis" type="box" size="0.01 0.066 0.06075" rgba="0.45 0.46 0.48 1"/>
      </body>
      <body name="left_sprocket" pos="-0.365 0.36 0.135">
        <joint name="left_sprocket_spin" class="wheel"/>
        <geom name="left_sprocket_tread" class="tread" type="cylinder" size="0.135 0.06" zaxis="0 1 0"/>
        <geom class="vis" type="cylinder" size="0.0675 0.063" zaxis="0 1 0" rgba="0.2 0.2 0.22 1"/>
        <geom class="vis" type="box" size="0.06075 0.066 0.01" rgba="0.45 0.46 0.48 1"/>
        <geom class="vis" type="box" size="0.01 0.066 0.06075" rgba="0.45 0.46 0.48 1"/>
          <geom class="vis" type="cylinder" size="0.07425 0.012" pos="0 -0.075 0" zaxis="0 1 0" rgba="0.25 0.25 0.27 1"/>
      </body>

      <!-- 오른쪽 궤도 -->
      <geom class="vis" type="box" size="0.365 0.006 0.095" pos="0 -0.27 0.135" rgba="0.55 0.57 0.6 1"/>
      <geom name="right_belt_top" class="belt" type="box" size="0.365 0.06 0.009" pos="0 -0.36 0.261"/>
      <geom name="right_belt_bottom" class="belt" type="box" size="0.365 0.06 0.009" pos="0 -0.36 0.009"/>
      <geom name="right_lug_t0" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.365 -0.36 0.274"/>
      <geom name="right_lug_b0" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.365 -0.36 0.004"/>
      <geom name="right_lug_t1" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.3346 -0.36 0.274"/>
      <geom name="right_lug_b1" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.3346 -0.36 0.004"/>
      <geom name="right_lug_t2" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.3042 -0.36 0.274"/>
      <geom name="right_lug_b2" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.3042 -0.36 0.004"/>
      <geom name="right_lug_t3" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.2737 -0.36 0.274"/>
      <geom name="right_lug_b3" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.2737 -0.36 0.004"/>
      <geom name="right_lug_t4" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.2433 -0.36 0.274"/>
      <geom name="right_lug_b4" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.2433 -0.36 0.004"/>
      <geom name="right_lug_t5" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.2129 -0.36 0.274"/>
      <geom name="right_lug_b5" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.2129 -0.36 0.004"/>
      <geom name="right_lug_t6" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.1825 -0.36 0.274"/>
      <geom name="right_lug_b6" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.1825 -0.36 0.004"/>
      <geom name="right_lug_t7" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.1521 -0.36 0.274"/>
      <geom name="right_lug_b7" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.1521 -0.36 0.004"/>
      <geom name="right_lug_t8" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.1217 -0.36 0.274"/>
      <geom name="right_lug_b8" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.1217 -0.36 0.004"/>
      <geom name="right_lug_t9" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.09125 -0.36 0.274"/>
      <geom name="right_lug_b9" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.09125 -0.36 0.004"/>
      <geom name="right_lug_t10" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.06083 -0.36 0.274"/>
      <geom name="right_lug_b10" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.06083 -0.36 0.004"/>
      <geom name="right_lug_t11" class="lug" type="box" size="0.012 0.062 0.006" pos="-0.03042 -0.36 0.274"/>
      <geom name="right_lug_b11" class="lug" type="box" size="0.012 0.062 0.004" pos="-0.03042 -0.36 0.004"/>
      <geom name="right_lug_t12" class="lug" type="box" size="0.012 0.062 0.006" pos="0 -0.36 0.274"/>
      <geom name="right_lug_b12" class="lug" type="box" size="0.012 0.062 0.004" pos="0 -0.36 0.004"/>
      <geom name="right_lug_t13" class="lug" type="box" size="0.012 0.062 0.006" pos="0.03042 -0.36 0.274"/>
      <geom name="right_lug_b13" class="lug" type="box" size="0.012 0.062 0.004" pos="0.03042 -0.36 0.004"/>
      <geom name="right_lug_t14" class="lug" type="box" size="0.012 0.062 0.006" pos="0.06083 -0.36 0.274"/>
      <geom name="right_lug_b14" class="lug" type="box" size="0.012 0.062 0.004" pos="0.06083 -0.36 0.004"/>
      <geom name="right_lug_t15" class="lug" type="box" size="0.012 0.062 0.006" pos="0.09125 -0.36 0.274"/>
      <geom name="right_lug_b15" class="lug" type="box" size="0.012 0.062 0.004" pos="0.09125 -0.36 0.004"/>
      <geom name="right_lug_t16" class="lug" type="box" size="0.012 0.062 0.006" pos="0.1217 -0.36 0.274"/>
      <geom name="right_lug_b16" class="lug" type="box" size="0.012 0.062 0.004" pos="0.1217 -0.36 0.004"/>
      <geom name="right_lug_t17" class="lug" type="box" size="0.012 0.062 0.006" pos="0.1521 -0.36 0.274"/>
      <geom name="right_lug_b17" class="lug" type="box" size="0.012 0.062 0.004" pos="0.1521 -0.36 0.004"/>
      <geom name="right_lug_t18" class="lug" type="box" size="0.012 0.062 0.006" pos="0.1825 -0.36 0.274"/>
      <geom name="right_lug_b18" class="lug" type="box" size="0.012 0.062 0.004" pos="0.1825 -0.36 0.004"/>
      <geom name="right_lug_t19" class="lug" type="box" size="0.012 0.062 0.006" pos="0.2129 -0.36 0.274"/>
      <geom name="right_lug_b19" class="lug" type="box" size="0.012 0.062 0.004" pos="0.2129 -0.36 0.004"/>
      <geom name="right_lug_t20" class="lug" type="box" size="0.012 0.062 0.006" pos="0.2433 -0.36 0.274"/>
      <geom name="right_lug_b20" class="lug" type="box" size="0.012 0.062 0.004" pos="0.2433 -0.36 0.004"/>
      <geom name="right_lug_t21" class="lug" type="box" size="0.012 0.062 0.006" pos="0.2737 -0.36 0.274"/>
      <geom name="right_lug_b21" class="lug" type="box" size="0.012 0.062 0.004" pos="0.2737 -0.36 0.004"/>
      <geom name="right_lug_t22" class="lug" type="box" size="0.012 0.062 0.006" pos="0.3042 -0.36 0.274"/>
      <geom name="right_lug_b22" class="lug" type="box" size="0.012 0.062 0.004" pos="0.3042 -0.36 0.004"/>
      <geom name="right_lug_t23" class="lug" type="box" size="0.012 0.062 0.006" pos="0.3346 -0.36 0.274"/>
      <geom name="right_lug_b23" class="lug" type="box" size="0.012 0.062 0.004" pos="0.3346 -0.36 0.004"/>
      <geom name="right_lug_t24" class="lug" type="box" size="0.012 0.062 0.006" pos="0.365 -0.36 0.274"/>
      <geom name="right_lug_b24" class="lug" type="box" size="0.012 0.062 0.004" pos="0.365 -0.36 0.004"/>
      <body name="right_idler" pos="0.365 -0.36 0.135">
        <joint name="right_idler_spin" class="wheel"/>
        <geom name="right_idler_tread" class="tread" type="cylinder" size="0.135 0.06" zaxis="0 1 0"/>
        <geom class="vis" type="cylinder" size="0.0675 0.063" zaxis="0 1 0" rgba="0.2 0.2 0.22 1"/>
        <geom class="vis" type="box" size="0.06075 0.066 0.01" rgba="0.45 0.46 0.48 1"/>
        <geom class="vis" type="box" size="0.01 0.066 0.06075" rgba="0.45 0.46 0.48 1"/>
      </body>
      <body name="right_road1" pos="0.1217 -0.36 0.135">
        <joint name="right_road1_spin" class="wheel"/>
        <geom name="right_road1_tread" class="tread" type="cylinder" size="0.135 0.06" zaxis="0 1 0"/>
        <geom class="vis" type="cylinder" size="0.0675 0.063" zaxis="0 1 0" rgba="0.2 0.2 0.22 1"/>
        <geom class="vis" type="box" size="0.06075 0.066 0.01" rgba="0.45 0.46 0.48 1"/>
        <geom class="vis" type="box" size="0.01 0.066 0.06075" rgba="0.45 0.46 0.48 1"/>
      </body>
      <body name="right_road2" pos="-0.1217 -0.36 0.135">
        <joint name="right_road2_spin" class="wheel"/>
        <geom name="right_road2_tread" class="tread" type="cylinder" size="0.135 0.06" zaxis="0 1 0"/>
        <geom class="vis" type="cylinder" size="0.0675 0.063" zaxis="0 1 0" rgba="0.2 0.2 0.22 1"/>
        <geom class="vis" type="box" size="0.06075 0.066 0.01" rgba="0.45 0.46 0.48 1"/>
        <geom class="vis" type="box" size="0.01 0.066 0.06075" rgba="0.45 0.46 0.48 1"/>
      </body>
      <body name="right_sprocket" pos="-0.365 -0.36 0.135">
        <joint name="right_sprocket_spin" class="wheel"/>
        <geom name="right_sprocket_tread" class="tread" type="cylinder" size="0.135 0.06" zaxis="0 1 0"/>
        <geom class="vis" type="cylinder" size="0.0675 0.063" zaxis="0 1 0" rgba="0.2 0.2 0.22 1"/>
        <geom class="vis" type="box" size="0.06075 0.066 0.01" rgba="0.45 0.46 0.48 1"/>
        <geom class="vis" type="box" size="0.01 0.066 0.06075" rgba="0.45 0.46 0.48 1"/>
          <geom class="vis" type="cylinder" size="0.07425 0.012" pos="0 0.075 0" zaxis="0 1 0" rgba="0.25 0.25 0.27 1"/>
      </body>
    </body>
  </worldbody>

  <equality>
    <joint joint1="left_idler_spin" joint2="left_sprocket_spin" polycoef="0 1 0 0 0" solref="0.005 1"/>
    <joint joint1="left_road1_spin" joint2="left_sprocket_spin" polycoef="0 1 0 0 0" solref="0.005 1"/>
    <joint joint1="left_road2_spin" joint2="left_sprocket_spin" polycoef="0 1 0 0 0" solref="0.005 1"/>
    <joint joint1="right_idler_spin" joint2="right_sprocket_spin" polycoef="0 1 0 0 0" solref="0.005 1"/>
    <joint joint1="right_road1_spin" joint2="right_sprocket_spin" polycoef="0 1 0 0 0" solref="0.005 1"/>
    <joint joint1="right_road2_spin" joint2="right_sprocket_spin" polycoef="0 1 0 0 0" solref="0.005 1"/>
  </equality>

  <!-- 움직이는 궤도 벨트: MuJoCo Studio 렌더러가 스프로킷 각도에 맞춰 러그를 경로를 따라 움직여 그림
       (물리와 무관, 다른 뷰어에서는 무시되고 위의 정적인 벨트·러그 geom 이 보임) -->
  <custom>
    <text name="studio:track:left" data="body=chassis joint=left_sprocket_spin x0=-0.365 x1=0.365 zc=0.135 r=0.127 y=0.36 width=0.124 pitch=0.034 thick=0.016 lug=0.008 color=0.06,0.06,0.065 lugcolor=0.13,0.13,0.14 hide=left_belt,left_lug,left_idler_tread,left_road1_tread,left_road2_tread,left_sprocket_tread"/>
    <text name="studio:track:right" data="body=chassis joint=right_sprocket_spin x0=-0.365 x1=0.365 zc=0.135 r=0.127 y=-0.36 width=0.124 pitch=0.034 thick=0.016 lug=0.008 color=0.06,0.06,0.065 lugcolor=0.13,0.13,0.14 hide=right_belt,right_lug,right_idler_tread,right_road1_tread,right_road2_tread,right_sprocket_tread"/>
  </custom>

  <actuator>
    <velocity name="left_drive" joint="left_sprocket_spin" kv="25" ctrlrange="-12.0 12.0" forcerange="-60 60"/>
    <velocity name="right_drive" joint="right_sprocket_spin" kv="25" ctrlrange="-12.0 12.0" forcerange="-60 60"/>
  </actuator>

  <sensor>
    <framepos name="chassis_pos" objtype="body" objname="chassis"/>
    <velocimeter name="chassis_vel" site="imu"/>
    <gyro name="chassis_gyro" site="imu"/>
    <jointvel name="left_speed" joint="left_sprocket_spin"/>
    <jointvel name="right_speed" joint="right_sprocket_spin"/>
  </sensor>
</mujoco>
`;

// 로봇 거북이: 실제 영상 분석으로 만든 모델 (models/robot_tortoise/build_tortoise.py 로 생성)
const robotTortoise = `<mujoco model="robot_tortoise">
  <!--
    로봇 거북이 (방사거북 외형) — 동영상(KakaoTalk_20261215_092848608.mp4) 분석으로 만든 모델.
    · 등껍질: 높은 반타원체 돔(볼록 메시) + 배껍질 + 방사형 노란 무늬(시각 전용)
    · 앞다리 2개: 어깨 yaw/pitch + 팔꿈치 (위팔은 앞-바깥으로 뻗고 아래팔은 수직 기둥)
    · 뒷다리 2개: 고관절 yaw/pitch + 무릎 (뒤-바깥으로 거의 수평한 넓적다리 + 꺾여 내려오는 기둥, 앞다리의 거울형)
    · 목: yaw/pitch + 넣고 빼기(slide) — 영상의 목 주름 덮개
    · 액추에이터: 위치 서보 15개, 발 접촉 센서 4개
    치수는 단안 영상에서 추정한 값입니다. build_tortoise.py 의 PARAMS로 조정하세요.
    walk.py 로 영상과 같은 느린 측면순서(lateral-sequence) 걸음을 재생할 수 있습니다.
  -->
  <compiler angle="degree" autolimits="true"/>
  <option timestep="0.002" integrator="implicitfast"/>

  <statistic center="0 0 0.25" extent="1.2"/>
  <visual>
    <headlight diffuse="0.6 0.6 0.6" ambient="0.35 0.35 0.35" specular="0 0 0"/>
    <global azimuth="-130" elevation="-25"/>
  </visual>
  <default>
    <default class="leg">
      <joint type="hinge" damping="3" armature="0.05" frictionloss="0.2"/>
    </default>
    <default class="servo">
      <position kp="300" kv="15" ctrlrange="-1.4 1.4" forcerange="-80 80"/>
    </default>
    <default class="limb">
      <geom rgba="0.80 0.62 0.34 1" contype="1" conaffinity="1" condim="3"/>
    </default>
    <default class="foot">
      <geom rgba="0.55 0.40 0.20 1" friction="1.2 0.02 0.002" condim="4" mass="0.15"/>
    </default>
    <default class="vis">
      <geom contype="0" conaffinity="0" group="1" density="0"/>
    </default>
    <default class="pattern">
      <geom contype="0" conaffinity="0" group="1" density="0" rgba="0.93 0.72 0.18 1"/>
    </default>
  </default>

  <asset>
    <texture type="skybox" builtin="gradient" rgb1="0.75 0.85 0.95" rgb2="0.95 0.95 0.9" width="512" height="512"/>
    <!-- 잔디: 초록 바탕에 밝은 잎 반점 (미터당 반복, 평면과 hfield 공통) -->
    <texture name="grass" type="2d" builtin="flat" rgb1="0.19 0.33 0.12" mark="random" random="0.5" markrgb="0.31 0.47 0.18" width="512" height="512"/>
    <material name="grass" texture="grass" texuniform="true" texrepeat="0.8 0.8" specular="0.05" shininess="0.05"/>
    <!-- 울퉁불퉁한 구역: 누렇게 웃자란 풀 (어디가 요철인지 눈에 띄게) -->
    <texture name="grass_wild" type="2d" builtin="flat" rgb1="0.27 0.33 0.12" mark="random" random="0.55" markrgb="0.45 0.47 0.2" width="512" height="512"/>
    <material name="grass_wild" texture="grass_wild" texuniform="true" texrepeat="0.8 0.8" specular="0.05" shininess="0.05"/>
    <hfield name="grass_rough" nrow="23" ncol="17" size="0.8 1.1 0.02497 0.02" elevation="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.011 0.023 0.076 0.131 0.043 0.013 0.038 0.061 0.077 0.107 0.167 0.134 0.048 0.008 0.002 0 0 0.012 0.126 0.3 0.332 0.165 0.142 0.074 0.112 0.104 0.19 0.486 0.307 0.092 0.104 0.024 0 0 0.053 0.219 0.334 0.273 0.161 0.283 0.371 0.327 0.358 0.428 0.48 0.362 0.161 0.305 0.097 0 0 0.109 0.16 0.154 0.149 0.104 0.437 0.71 0.566 0.656 0.684 0.348 0.436 0.4 0.395 0.153 0 0 0.027 0.042 0.216 0.359 0.285 0.858 0.71 0.569 0.582 0.641 0.657 0.789 0.832 0.202 0.072 0 0 0.145 0.13 0.183 0.309 0.225 1 0.208 0.219 0.301 0.281 0.121 0.871 0.606 0.165 0.062 0 0 0.03 0.248 0.525 0.538 0.34 0.671 0.362 0.191 0.229 0.332 0.411 0.911 0.195 0.063 0.061 0 0 0.111 0.376 0.427 0.313 0.412 0.204 0.65 0.598 0.623 0.675 0.649 0.435 0.558 0.183 0.043 0 0 0.128 0.306 0.392 0.391 0.41 0.392 0.535 0.704 0.685 0.623 0.644 0.471 0.594 0.209 0.077 0 0 0.091 0.24 0.486 0.604 0.456 0.779 0.439 0.603 0.573 0.481 0.513 0.694 0.463 0.173 0.112 0 0 0.032 0.365 0.701 0.705 0.651 0.896 0.763 0.444 0.486 0.569 0.405 0.703 0.41 0.137 0.093 0 0 0.089 0.312 0.291 0.19 0.575 0.816 0.714 0.779 0.65 0.597 0.825 0.108 0.759 0.293 0.044 0 0 0.04 0.289 0.464 0.425 0.53 0.523 0.202 0.442 0.685 0.677 0.209 0.019 0.111 0.215 0.129 0 0 0.065 0.188 0.44 0.612 0.524 0.343 0.233 0.633 0.784 0.682 0.363 0.304 0.505 0.448 0.109 0 0 0.043 0.128 0.354 0.574 0.627 0.449 0.165 0.375 0.533 0.622 0.657 0.661 0.519 0.485 0.135 0 0 0.034 0.109 0.298 0.536 0.753 0.69 0.179 0.083 0.317 0.649 0.879 0.93 0.428 0.424 0.153 0 0 0.104 0.139 0.354 0.693 0.825 0.861 0.482 0.206 0.513 0.89 0.849 0.922 0.546 0.374 0.098 0 0 0.125 0.322 0.441 0.584 0.909 0.166 0.464 0.245 0.549 0.822 0.478 0.332 0.167 0.282 0.094 0 0 0.073 0.348 0.68 0.828 0.857 0.698 0.462 0.456 0.433 0.398 0.353 0.058 0.545 0.176 0.022 0 0 0.039 0.096 0.133 0.209 0.394 0.35 0.439 0.308 0.33 0.314 0.064 0.018 0.269 0.077 0.009 0 0 0.013 0.025 0.025 0.042 0.106 0.05 0.113 0.082 0.09 0.084 0.01 0.055 0.08 0.033 0.008 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0"/>
    <hfield name="grass_mounds" nrow="17" ncol="23" size="1.1 0.8 0.06 0.02" elevation="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.004 0.019 0.048 0.074 0.077 0.075 0.068 0.058 0.045 0.033 0.023 0.014 0.008 0.005 0.002 0.001 0.001 0 0 0 0 0 0 0.019 0.086 0.199 0.291 0.305 0.302 0.279 0.241 0.193 0.142 0.097 0.062 0.037 0.021 0.011 0.006 0.003 0.001 0 0 0 0 0 0.048 0.198 0.412 0.554 0.592 0.598 0.568 0.502 0.408 0.304 0.209 0.134 0.08 0.046 0.025 0.013 0.006 0.003 0.001 0 0 0 0 0.073 0.287 0.547 0.678 0.742 0.772 0.756 0.685 0.568 0.429 0.297 0.191 0.116 0.068 0.038 0.02 0.01 0.005 0.002 0.001 0 0 0 0.075 0.298 0.576 0.727 0.818 0.878 0.886 0.825 0.698 0.535 0.375 0.245 0.151 0.09 0.051 0.028 0.014 0.007 0.003 0.001 0 0 0 0.073 0.292 0.573 0.739 0.853 0.942 0.976 0.929 0.801 0.626 0.447 0.298 0.188 0.115 0.067 0.037 0.019 0.01 0.004 0.001 0 0 0 0.067 0.272 0.543 0.714 0.841 0.947 1 0.97 0.853 0.682 0.5 0.343 0.224 0.14 0.084 0.047 0.025 0.012 0.005 0.001 0 0 0 0.059 0.243 0.493 0.658 0.786 0.897 0.959 0.944 0.849 0.697 0.529 0.376 0.254 0.163 0.099 0.057 0.031 0.015 0.007 0.002 0 0 0 0.05 0.209 0.432 0.585 0.706 0.812 0.875 0.874 0.802 0.679 0.533 0.393 0.273 0.18 0.111 0.064 0.035 0.018 0.008 0.002 0 0 0 0.041 0.175 0.368 0.507 0.617 0.714 0.776 0.784 0.735 0.639 0.518 0.393 0.28 0.187 0.117 0.068 0.037 0.019 0.008 0.002 0 0 0 0.032 0.142 0.306 0.428 0.528 0.615 0.673 0.689 0.657 0.583 0.483 0.374 0.27 0.183 0.115 0.067 0.037 0.019 0.008 0.002 0 0 0 0.025 0.113 0.248 0.352 0.439 0.516 0.57 0.589 0.568 0.512 0.429 0.336 0.245 0.167 0.106 0.062 0.034 0.017 0.007 0.002 0 0 0 0.014 0.066 0.162 0.258 0.325 0.386 0.429 0.447 0.435 0.394 0.334 0.263 0.193 0.131 0.083 0.049 0.027 0.014 0.005 0.001 0 0 0 0.005 0.025 0.069 0.122 0.156 0.186 0.208 0.218 0.213 0.194 0.165 0.13 0.096 0.066 0.042 0.024 0.013 0.007 0.002 0.001 0 0 0 0.001 0.005 0.015 0.028 0.036 0.043 0.049 0.051 0.05 0.046 0.039 0.031 0.023 0.016 0.01 0.006 0.003 0.002 0.001 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0"/>
    <hfield name="grass_washboard" nrow="17" ncol="23" size="1.1 0.8 0.03541 0.02" elevation="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.016 0.032 0.016 0.11 0.18 0.089 0.015 0.101 0.174 0.087 0.012 0.097 0.178 0.098 0.02 0.101 0.18 0.099 0.011 0.031 0.016 0 0 0.062 0.117 0.057 0.342 0.551 0.265 0.035 0.299 0.536 0.279 0.048 0.31 0.556 0.307 0.055 0.298 0.535 0.279 0.031 0.116 0.059 0 0 0.127 0.219 0.067 0.488 0.877 0.482 0.078 0.458 0.864 0.486 0.095 0.489 0.895 0.517 0.089 0.445 0.861 0.492 0.084 0.236 0.128 0 0 0.172 0.272 0.04 0.467 0.949 0.585 0.107 0.477 0.947 0.571 0.124 0.524 0.981 0.59 0.097 0.451 0.941 0.583 0.134 0.323 0.181 0 0 0.174 0.291 0.054 0.464 0.909 0.506 0.083 0.507 0.946 0.537 0.12 0.551 0.963 0.529 0.094 0.507 0.97 0.587 0.141 0.329 0.185 0 0 0.177 0.31 0.068 0.462 0.868 0.427 0.059 0.538 0.945 0.504 0.117 0.577 0.946 0.468 0.092 0.562 1 0.591 0.148 0.336 0.19 0 0 0.173 0.296 0.053 0.453 0.869 0.438 0.037 0.482 0.936 0.543 0.113 0.531 0.939 0.499 0.092 0.531 0.974 0.57 0.135 0.331 0.184 0 0 0.169 0.283 0.037 0.443 0.87 0.449 0.014 0.427 0.928 0.582 0.11 0.485 0.931 0.53 0.092 0.501 0.949 0.549 0.122 0.327 0.179 0 0 0.169 0.276 0.04 0.459 0.885 0.464 0.045 0.474 0.926 0.531 0.083 0.482 0.938 0.547 0.081 0.463 0.899 0.487 0.063 0.29 0.177 0 0 0.168 0.269 0.042 0.476 0.901 0.479 0.076 0.521 0.924 0.48 0.056 0.479 0.945 0.564 0.071 0.426 0.849 0.424 0.005 0.253 0.175 0 0 0.173 0.269 0.065 0.528 0.923 0.472 0.07 0.516 0.936 0.509 0.091 0.519 0.94 0.515 0.066 0.465 0.87 0.428 0.016 0.264 0.177 0 0 0.179 0.268 0.089 0.579 0.946 0.465 0.065 0.511 0.949 0.539 0.125 0.559 0.936 0.466 0.061 0.504 0.891 0.431 0.026 0.275 0.18 0 0 0.132 0.23 0.078 0.49 0.881 0.488 0.086 0.468 0.855 0.458 0.085 0.496 0.869 0.458 0.079 0.484 0.858 0.448 0.034 0.201 0.126 0 0 0.063 0.131 0.046 0.28 0.559 0.344 0.071 0.291 0.524 0.263 0.034 0.299 0.549 0.306 0.064 0.315 0.561 0.313 0.027 0.098 0.058 0 0 0.017 0.035 0.015 0.098 0.178 0.098 0.02 0.101 0.175 0.089 0.016 0.102 0.178 0.095 0.018 0.101 0.182 0.104 0.013 0.031 0.016 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0"/>
    <hfield name="grass_bumpy" nrow="23" ncol="17" size="0.8 1.1 0.04454 0.02" elevation="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.004 0.026 0.066 0.087 0.14 0.124 0.161 0.132 0.151 0.147 0.164 0.16 0.108 0.051 0.011 0 0 0.03 0.167 0.343 0.396 0.321 0.397 0.375 0.381 0.29 0.342 0.445 0.363 0.304 0.099 0.016 0 0 0.041 0.302 0.754 0.658 0.561 0.53 0.453 0.308 0.487 0.487 0.517 0.5 0.387 0.109 0.009 0 0 0.109 0.472 0.877 0.923 0.566 0.559 0.468 0.547 0.448 0.459 0.495 0.586 0.567 0.201 0.074 0 0 0.138 0.532 0.978 0.798 0.903 0.79 0.808 0.696 0.936 0.732 0.728 0.685 0.716 0.39 0.144 0 0 0.168 0.559 0.88 1 0.79 0.864 0.885 0.874 0.998 0.955 0.676 0.651 0.566 0.465 0.128 0 0 0.176 0.434 0.785 0.755 0.877 0.823 0.815 0.86 0.892 0.815 0.691 0.497 0.463 0.371 0.133 0 0 0.143 0.274 0.46 0.636 0.791 0.759 0.763 0.83 0.552 0.613 0.368 0.318 0.334 0.278 0.131 0 0 0.132 0.264 0.413 0.33 0.653 0.819 0.846 0.689 0.531 0.313 0.287 0.116 0.154 0.318 0.118 0 0 0.111 0.328 0.318 0.406 0.707 0.937 0.835 0.619 0.59 0.489 0.353 0.223 0.235 0.354 0.129 0 0 0.115 0.334 0.268 0.462 0.825 0.915 0.722 0.368 0.221 0.306 0.531 0.513 0.439 0.395 0.147 0 0 0.056 0.201 0.425 0.401 0.698 0.681 0.711 0.31 0.206 0.287 0.491 0.616 0.592 0.412 0.137 0 0 0.069 0.261 0.277 0.437 0.476 0.604 0.607 0.319 0.313 0.218 0.392 0.454 0.472 0.285 0.121 0 0 0.056 0.218 0.231 0.436 0.373 0.527 0.23 0.25 0.221 0.353 0.407 0.292 0.313 0.277 0.076 0 0 0.062 0.257 0.237 0.43 0.398 0.342 0.311 0.273 0.215 0.256 0.21 0.34 0.345 0.191 0.072 0 0 0.071 0.143 0.177 0.202 0.257 0.311 0.238 0.166 0.298 0.233 0.445 0.317 0.429 0.246 0.109 0 0 0.045 0.189 0.317 0.173 0.191 0.417 0.453 0.395 0.249 0.417 0.314 0.385 0.55 0.411 0.161 0 0 0.046 0.155 0.327 0.173 0.383 0.348 0.323 0.244 0.279 0.38 0.465 0.568 0.643 0.537 0.176 0 0 0.052 0.101 0.159 0.271 0.303 0.329 0.456 0.322 0.285 0.322 0.535 0.421 0.4 0.343 0.121 0 0 0.019 0.072 0.172 0.21 0.219 0.309 0.33 0.277 0.343 0.352 0.282 0.186 0.185 0.087 0.037 0 0 0.005 0.031 0.053 0.097 0.112 0.063 0.083 0.105 0.138 0.109 0.085 0.018 0.023 0.028 0.004 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0"/>
    <mesh name="carapace" vertex="0.3708 0 0 0.3615 0.06418 0 0.3341 0.1251 0 0.2899 0.1798 0 0.2312 0.2255 0 0.1609 0.2598 0 0.08251 0.2812 0 2.27e-17 0.2884 0 -0.08251 0.2812 0 -0.1609 0.2598 0 -0.2312 0.2255 0 -0.2899 0.1798 0 -0.3341 0.1251 0 -0.3615 0.06418 0 -0.3708 3.532e-17 0 -0.3615 -0.06418 0 -0.3341 -0.1251 0 -0.2899 -0.1798 0 -0.2312 -0.2255 0 -0.1609 -0.2598 0 -0.08251 -0.2812 0 -6.811e-17 -0.2884 0 0.08251 -0.2812 0 0.1609 -0.2598 0 0.2312 -0.2255 0 0.2899 -0.1798 0 0.3341 -0.1251 0 0.3615 -0.06418 0 0.3556 0 0.04067 0.3467 0.06154 0.04067 0.3204 0.12 0.04067 0.278 0.1724 0.04067 0.2217 0.2162 0.04067 0.1543 0.2492 0.04067 0.07912 0.2696 0.04067 2.177e-17 0.2766 0.04067 -0.07912 0.2696 0.04067 -0.1543 0.2492 0.04067 -0.2217 0.2162 0.04067 -0.278 0.1724 0.04067 -0.3204 0.12 0.04067 -0.3467 0.06154 0.04067 -0.3556 3.387e-17 0.04067 -0.3467 -0.06154 0.04067 -0.3204 -0.12 0.04067 -0.278 -0.1724 0.04067 -0.2217 -0.2162 0.04067 -0.1543 -0.2492 0.04067 -0.07912 -0.2696 0.04067 -6.532e-17 -0.2766 0.04067 0.07912 -0.2696 0.04067 0.1543 -0.2492 0.04067 0.2217 -0.2162 0.04067 0.278 -0.1724 0.04067 0.3204 -0.12 0.04067 0.3467 -0.06154 0.04067 0.3424 0 0.08034 0.3338 0.05926 0.08034 0.3085 0.1155 0.08034 0.2677 0.166 0.08034 0.2135 0.2082 0.08034 0.1486 0.2399 0.08034 0.07619 0.2596 0.08034 2.096e-17 0.2663 0.08034 -0.07619 0.2596 0.08034 -0.1486 0.2399 0.08034 -0.2135 0.2082 0.08034 -0.2677 0.166 0.08034 -0.3085 0.1155 0.08034 -0.3338 0.05926 0.08034 -0.3424 3.261e-17 0.08034 -0.3338 -0.05926 0.08034 -0.3085 -0.1155 0.08034 -0.2677 -0.166 0.08034 -0.2135 -0.2082 0.08034 -0.1486 -0.2399 0.08034 -0.07619 -0.2596 0.08034 -6.289e-17 -0.2663 0.08034 0.07619 -0.2596 0.08034 0.1486 -0.2399 0.08034 0.2135 -0.2082 0.08034 0.2677 -0.166 0.08034 0.3085 -0.1155 0.08034 0.3338 -0.05926 0.08034 0.3208 0 0.118 0.3127 0.05551 0.118 0.289 0.1082 0.118 0.2508 0.1555 0.118 0.2 0.1951 0.118 0.1392 0.2248 0.118 0.07138 0.2432 0.118 1.964e-17 0.2495 0.118 -0.07138 0.2432 0.118 -0.1392 0.2248 0.118 -0.2 0.1951 0.118 -0.2508 0.1555 0.118 -0.289 0.1082 0.118 -0.3127 0.05551 0.118 -0.3208 3.055e-17 0.118 -0.3127 -0.05551 0.118 -0.289 -0.1082 0.118 -0.2508 -0.1555 0.118 -0.2 -0.1951 0.118 -0.1392 -0.2248 0.118 -0.07138 -0.2432 0.118 -5.892e-17 -0.2495 0.118 0.07138 -0.2432 0.118 0.1392 -0.2248 0.118 0.2 -0.1951 0.118 0.2508 -0.1555 0.118 0.289 -0.1082 0.118 0.3127 -0.05551 0.118 0.2912 0 0.1528 0.2839 0.05041 0.1528 0.2624 0.09829 0.1528 0.2277 0.1412 0.1528 0.1816 0.1771 0.1528 0.1264 0.2041 0.1528 0.06481 0.2208 0.1528 1.783e-17 0.2265 0.1528 -0.06481 0.2208 0.1528 -0.1264 0.2041 0.1528 -0.1816 0.1771 0.1528 -0.2277 0.1412 0.1528 -0.2624 0.09829 0.1528 -0.2839 0.05041 0.1528 -0.2912 2.774e-17 0.1528 -0.2839 -0.05041 0.1528 -0.2624 -0.09829 0.1528 -0.2277 -0.1412 0.1528 -0.1816 -0.1771 0.1528 -0.1264 -0.2041 0.1528 -0.06481 -0.2208 0.1528 -5.35e-17 -0.2265 0.1528 0.06481 -0.2208 0.1528 0.1264 -0.2041 0.1528 0.1816 -0.1771 0.1528 0.2277 -0.1412 0.1528 0.2624 -0.09829 0.1528 0.2839 -0.05041 0.1528 0.2546 0 0.1838 0.2482 0.04406 0.1838 0.2293 0.0859 0.1838 0.199 0.1234 0.1838 0.1587 0.1548 0.1838 0.1104 0.1784 0.1838 0.05664 0.193 0.1838 1.559e-17 0.198 0.1838 -0.05664 0.193 0.1838 -0.1104 0.1784 0.1838 -0.1587 0.1548 0.1838 -0.199 0.1234 0.1838 -0.2293 0.0859 0.1838 -0.2482 0.04406 0.1838 -0.2546 2.425e-17 0.1838 -0.2482 -0.04406 0.1838 -0.2293 -0.0859 0.1838 -0.199 -0.1234 0.1838 -0.1587 -0.1548 0.1838 -0.1104 -0.1784 0.1838 -0.05664 -0.193 0.1838 -4.676e-17 -0.198 0.1838 0.05664 -0.193 0.1838 0.1104 -0.1784 0.1838 0.1587 -0.1548 0.1838 0.199 -0.1234 0.1838 0.2293 -0.0859 0.1838 0.2482 -0.04406 0.1838 0.2116 0 0.2103 0.2063 0.03662 0.2103 0.1906 0.07141 0.2103 0.1654 0.1026 0.2103 0.1319 0.1287 0.2103 0.09181 0.1483 0.2103 0.04709 0.1605 0.2103 1.296e-17 0.1646 0.2103 -0.04709 0.1605 0.2103 -0.09181 0.1483 0.2103 -0.1319 0.1287 0.2103 -0.1654 0.1026 0.2103 -0.1906 0.07141 0.2103 -0.2063 0.03662 0.2103 -0.2116 2.016e-17 0.2103 -0.2063 -0.03662 0.2103 -0.1906 -0.07141 0.2103 -0.1654 -0.1026 0.2103 -0.1319 -0.1287 0.2103 -0.09181 -0.1483 0.2103 -0.04709 -0.1605 0.2103 -3.887e-17 -0.1646 0.2103 0.04709 -0.1605 0.2103 0.09181 -0.1483 0.2103 0.1319 -0.1287 0.2103 0.1654 -0.1026 0.2103 0.1906 -0.07141 0.2103 0.2063 -0.03662 0.2103 0.1634 0 0.2317 0.1593 0.02829 0.2317 0.1473 0.05515 0.2317 0.1278 0.07926 0.2317 0.1019 0.09938 0.2317 0.07091 0.1145 0.2317 0.03637 0.1239 0.2317 1.001e-17 0.1271 0.2317 -0.03637 0.1239 0.2317 -0.07091 0.1145 0.2317 -0.1019 0.09938 0.2317 -0.1278 0.07926 0.2317 -0.1473 0.05515 0.2317 -0.1593 0.02829 0.2317 -0.1634 1.557e-17 0.2317 -0.1593 -0.02829 0.2317 -0.1473 -0.05515 0.2317 -0.1278 -0.07926 0.2317 -0.1019 -0.09938 0.2317 -0.07091 -0.1145 0.2317 -0.03637 -0.1239 0.2317 -3.002e-17 -0.1271 0.2317 0.03637 -0.1239 0.2317 0.07091 -0.1145 0.2317 0.1019 -0.09938 0.2317 0.1278 -0.07926 0.2317 0.1473 -0.05515 0.2317 0.1593 -0.02829 0.2317 0.1112 0 0.2473 0.1085 0.01925 0.2473 0.1002 0.03754 0.2473 0.08698 0.05395 0.2473 0.06936 0.06765 0.2473 0.04827 0.07796 0.2473 0.02475 0.08436 0.2473 6.812e-18 0.08652 0.2473 -0.02475 0.08436 0.2473 -0.04827 0.07796 0.2473 -0.06936 0.06765 0.2473 -0.08698 0.05395 0.2473 -0.1002 0.03754 0.2473 -0.1085 0.01925 0.2473 -0.1112 1.06e-17 0.2473 -0.1085 -0.01925 0.2473 -0.1002 -0.03754 0.2473 -0.08698 -0.05395 0.2473 -0.06936 -0.06765 0.2473 -0.04827 -0.07796 0.2473 -0.02475 -0.08436 0.2473 -2.044e-17 -0.08652 0.2473 0.02475 -0.08436 0.2473 0.04827 -0.07796 0.2473 0.06936 -0.06765 0.2473 0.08698 -0.05395 0.2473 0.1002 -0.03754 0.2473 0.1085 -0.01925 0.2473 0.05632 0 0.2568 0.0549 0.009747 0.2568 0.05074 0.019 0.2568 0.04403 0.02731 0.2568 0.03511 0.03425 0.2568 0.02443 0.03946 0.2568 0.01253 0.0427 0.2568 3.448e-18 0.0438 0.2568 -0.01253 0.0427 0.2568 -0.02443 0.03946 0.2568 -0.03511 0.03425 0.2568 -0.04403 0.02731 0.2568 -0.05074 0.019 0.2568 -0.0549 0.009747 0.2568 -0.05632 5.364e-18 0.2568 -0.0549 -0.009747 0.2568 -0.05074 -0.019 0.2568 -0.04403 -0.02731 0.2568 -0.03511 -0.03425 0.2568 -0.02443 -0.03946 0.2568 -0.01253 -0.0427 0.2568 -1.035e-17 -0.0438 0.2568 0.01253 -0.0427 0.2568 0.02443 -0.03946 0.2568 0.03511 -0.03425 0.2568 0.04403 -0.02731 0.2568 0.05074 -0.019 0.2568 0.0549 -0.009747 0.2568 2.204e-17 0 0.26"/>
    <mesh name="plastron" vertex="0.3168 0 -0 0.3089 0.05358 -0 0.2854 0.1045 -0 0.2477 0.1501 -0 0.1975 0.1883 -0 0.1375 0.217 -0 0.07049 0.2348 -0 1.94e-17 0.2408 -0 -0.07049 0.2348 -0 -0.1375 0.217 -0 -0.1975 0.1883 -0 -0.2477 0.1501 -0 -0.2854 0.1045 -0 -0.3089 0.05358 -0 -0.3168 2.949e-17 -0 -0.3089 -0.05358 -0 -0.2854 -0.1045 -0 -0.2477 -0.1501 -0 -0.1975 -0.1883 -0 -0.1375 -0.217 -0 -0.07049 -0.2348 -0 -5.82e-17 -0.2408 -0 0.07049 -0.2348 -0 0.1375 -0.217 -0 0.1975 -0.1883 -0 0.2477 -0.1501 -0 0.2854 -0.1045 -0 0.3089 -0.05358 -0 0.2927 0 -0.02679 0.2853 0.0495 -0.02679 0.2637 0.09653 -0.02679 0.2288 0.1387 -0.02679 0.1825 0.1739 -0.02679 0.127 0.2004 -0.02679 0.06513 0.2169 -0.02679 1.792e-17 0.2225 -0.02679 -0.06513 0.2169 -0.02679 -0.127 0.2004 -0.02679 -0.1825 0.1739 -0.02679 -0.2288 0.1387 -0.02679 -0.2637 0.09653 -0.02679 -0.2853 0.0495 -0.02679 -0.2927 2.724e-17 -0.02679 -0.2853 -0.0495 -0.02679 -0.2637 -0.09653 -0.02679 -0.2288 -0.1387 -0.02679 -0.1825 -0.1739 -0.02679 -0.127 -0.2004 -0.02679 -0.06513 -0.2169 -0.02679 -5.377e-17 -0.2225 -0.02679 0.06513 -0.2169 -0.02679 0.127 -0.2004 -0.02679 0.1825 -0.1739 -0.02679 0.2288 -0.1387 -0.02679 0.2637 -0.09653 -0.02679 0.2853 -0.0495 -0.02679 0.224 0 -0.0495 0.2184 0.03789 -0.0495 0.2018 0.07388 -0.0495 0.1751 0.1062 -0.0495 0.1397 0.1331 -0.0495 0.09719 0.1534 -0.0495 0.04985 0.166 -0.0495 1.372e-17 0.1703 -0.0495 -0.04985 0.166 -0.0495 -0.09719 0.1534 -0.0495 -0.1397 0.1331 -0.0495 -0.1751 0.1062 -0.0495 -0.2018 0.07388 -0.0495 -0.2184 0.03789 -0.0495 -0.224 2.085e-17 -0.0495 -0.2184 -0.03789 -0.0495 -0.2018 -0.07388 -0.0495 -0.1751 -0.1062 -0.0495 -0.1397 -0.1331 -0.0495 -0.09719 -0.1534 -0.0495 -0.04985 -0.166 -0.0495 -4.115e-17 -0.1703 -0.0495 0.04985 -0.166 -0.0495 0.09719 -0.1534 -0.0495 0.1397 -0.1331 -0.0495 0.1751 -0.1062 -0.0495 0.2018 -0.07388 -0.0495 0.2184 -0.03789 -0.0495 0.1212 0 -0.06467 0.1182 0.02051 -0.06467 0.1092 0.03998 -0.06467 0.09478 0.05745 -0.06467 0.07559 0.07205 -0.06467 0.0526 0.08302 -0.06467 0.02698 0.08984 -0.06467 7.423e-18 0.09215 -0.06467 -0.02698 0.08984 -0.06467 -0.0526 0.08302 -0.06467 -0.07559 0.07205 -0.06467 -0.09478 0.05745 -0.06467 -0.1092 0.03998 -0.06467 -0.1182 0.02051 -0.06467 -0.1212 1.129e-17 -0.06467 -0.1182 -0.02051 -0.06467 -0.1092 -0.03998 -0.06467 -0.09478 -0.05745 -0.06467 -0.07559 -0.07205 -0.06467 -0.0526 -0.08302 -0.06467 -0.02698 -0.08984 -0.06467 -2.227e-17 -0.09215 -0.06467 0.02698 -0.08984 -0.06467 0.0526 -0.08302 -0.06467 0.07559 -0.07205 -0.06467 0.09478 -0.05745 -0.06467 0.1092 -0.03998 -0.06467 0.1182 -0.02051 -0.06467 1.94e-17 0 -0.07"/>
  </asset>

  <worldbody>
    <light pos="1 -1 3" dir="-0.3 0.3 -1" directional="true" castshadow="true" diffuse="0.8 0.8 0.75"/>
    <geom name="ground" type="plane" size="0 0 0.05" material="grass" friction="1.0 0.02 0.002"/>
    <geom name="grass_rough" type="hfield" hfield="grass_rough" pos="1.9 0 0.001" material="grass_wild" contype="1" conaffinity="1" condim="3" friction="1.0 0.02 0.002"/>  <!-- 앞: 잔요철 잔디 (~2.5 cm) -->
    <geom name="grass_mounds" type="hfield" hfield="grass_mounds" pos="0 2 0.001" material="grass_wild" contype="1" conaffinity="1" condim="3" friction="1.0 0.02 0.002"/>  <!-- 왼쪽: 완만한 둔덕 (최고 6 cm) -->
    <geom name="grass_washboard" type="hfield" hfield="grass_washboard" pos="0 -2 0.001" material="grass_wild" contype="1" conaffinity="1" condim="3" friction="1.0 0.02 0.002"/>  <!-- 오른쪽: 빨래판 둔턱 (3 cm, 파장 0.4 m) -->
    <geom name="grass_bumpy" type="hfield" hfield="grass_bumpy" pos="-2 0 0.001" material="grass_wild" contype="1" conaffinity="1" condim="3" friction="1.0 0.02 0.002"/>  <!-- 뒤: 울퉁불퉁 (~5 cm) -->
    <body name="shell" pos="0 0 0.2">
      <freejoint name="root"/>
      <!-- 등껍질 (돔) + 배껍질 -->
      <geom name="carapace" type="mesh" mesh="carapace" rgba="0.16 0.19 0.12 1" mass="10.5"/>
      <geom name="plastron" type="mesh" mesh="plastron" rgba="0.62 0.50 0.28 1" mass="3.5"/>
      <geom name="rim" class="vis" type="ellipsoid" size="0.3726 0.2898 0.02" pos="0 0 0.005" rgba="0.55 0.45 0.15 1"/>
      <site name="imu" pos="0 0 0" size="0.01"/>
      <camera name="follow" mode="trackcom" pos="1.1 -1.2 0.7" xyaxes="0.74 0.67 0 -0.25 0.28 0.93"/>
      <!-- 방사 무늬 -->
      <body name="pattern">
        <geom name="vertebral_0" class="pattern" type="ellipsoid" size="0.035 0.028 0.004" pos="-0.1844 1.764e-17 0.2266" quat="0.6928 0.1418 -0.1418 -0.6928"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.1714 -0.04598 0.2321" quat="0.7885 0.119 -0.1613 -0.5815"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.1432 -0.01755 0.2442" quat="0.9627 0.03719 -0.197 -0.1818"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.1461 0.0241 0.2429" quat="0.9462 -0.05196 -0.1936 0.2539"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.1779 0.04759 0.2294" quat="0.7423 -0.1308 -0.1519 0.6393"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.2146 0.03525 0.2137" quat="0.3914 -0.1838 -0.08009 0.8981"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.2286 -0.003635 0.2077" quat="-0.03702 -0.2003 0.007576 0.979"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.2093 -0.03978 0.2159" quat="-0.4581 -0.1772 0.09374 0.866"/>
        <geom name="vertebral_1" class="pattern" type="ellipsoid" size="0.035 0.028 0.004" pos="-0.1316 1.258e-17 0.2451" quat="0.7005 0.09674 -0.09674 -0.7005"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.1179 -0.04598 0.249" quat="0.7973 0.08119 -0.1101 -0.5879"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.08845 -0.01755 0.2573" quat="0.9734 0.02538 -0.1344 -0.1838"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.09148 0.0241 0.2564" quat="0.9567 -0.03546 -0.1321 0.2568"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.1247 0.04759 0.2471" quat="0.7506 -0.08928 -0.1037 0.6465"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.1631 0.03525 0.2362" quat="0.3958 -0.1254 -0.05466 0.9081"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.1778 -0.003635 0.2321" quat="-0.03744 -0.1367 0.00517 0.9899"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.1576 -0.03978 0.2378" quat="-0.4632 -0.1209 0.06397 0.8756"/>
        <geom name="vertebral_2" class="pattern" type="ellipsoid" size="0.035 0.028 0.004" pos="0.006321 0 0.263" quat="0.7071 -0.004457 0.004457 -0.7071"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.02054 -0.04598 0.2628" quat="0.8048 -0.003741 0.005073 -0.5935"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.05113 -0.01755 0.2624" quat="0.9826 -0.001169 0.006193 -0.1855"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.04798 0.0241 0.2624" quat="0.9658 0.001634 0.006087 0.2592"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.01345 0.04759 0.2629" quat="0.7577 0.004113 0.004776 0.6526"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.02644 0.03525 0.2634" quat="0.3995 0.005778 0.002518 0.9167"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.04166 -0.003635 0.2636" quat="-0.03779 0.006298 -0.0002382 0.9993"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="-0.02076 -0.03978 0.2633" quat="-0.4676 0.005571 -0.002947 0.8839"/>
        <geom name="vertebral_3" class="pattern" type="ellipsoid" size="0.035 0.028 0.004" pos="0.1316 0 0.2451" quat="0.7005 -0.09674 0.09674 -0.7005"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.1453 -0.04598 0.2413" quat="0.7973 -0.08119 0.1101 -0.5879"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.1747 -0.01755 0.233" quat="0.9734 -0.02538 0.1344 -0.1838"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.1717 0.0241 0.2338" quat="0.9567 0.03546 0.1321 0.2568"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.1385 0.04759 0.2432" quat="0.7506 0.08928 0.1037 0.6465"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.1 0.03525 0.254" quat="0.3958 0.1254 0.05466 0.9081"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.08539 -0.003635 0.2581" quat="-0.03744 0.1367 -0.00517 0.9899"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.1055 -0.03978 0.2525" quat="-0.4632 0.1209 -0.06397 0.8756"/>
        <geom name="vertebral_4" class="pattern" type="ellipsoid" size="0.035 0.028 0.004" pos="0.1844 0 0.2266" quat="0.6928 0.1418 0.1418 0.6928"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.1714 0.04598 0.2321" quat="0.5815 0.1613 0.119 0.7885"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.1432 0.01755 0.2442" quat="0.1818 0.197 0.03719 0.9627"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.1461 -0.0241 0.2429" quat="-0.2539 0.1936 -0.05196 0.9462"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.1779 -0.04759 0.2294" quat="0.6393 -0.1519 0.1308 -0.7423"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.2146 -0.03525 0.2137" quat="0.8981 -0.08009 0.1838 -0.3914"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.2286 0.003635 0.2077" quat="0.979 0.007576 0.2003 0.03702"/>
        <geom class="pattern" type="box" size="0.02188 0.0105 0.003" pos="0.2093 0.03978 0.2159" quat="0.866 0.09374 0.1772 0.4581"/>
        <geom name="costal_l0" class="pattern" type="ellipsoid" size="0.032 0.0256 0.004" pos="0.2206 0.1207 0.1762" quat="0.3804 0.144 0.3235 0.8543"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.1853 0.1454 0.1848" quat="0.2485 0.1908 0.2983 0.9016"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.1871 0.1121 0.2034" quat="-0.1673 0.3013 0.186 0.9201"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.2142 0.08521 0.2014" quat="0.55 -0.3522 -0.03686 -0.7564"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.2461 0.08507 0.1805" quat="0.8237 -0.3333 0.1196 -0.4429"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.2589 0.1117 0.1564" quat="0.9343 -0.2484 0.2524 -0.04162"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.2428 0.1451 0.1472" quat="0.8598 -0.1143 0.3352 0.3679"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.2101 0.1601 0.1598" quat="0.615 0.04243 0.3516 0.7045"/>
        <geom name="costal_l1" class="pattern" type="ellipsoid" size="0.032 0.0256 0.004" pos="0.08319 0.2 0.1761" quat="0.1139 0.04757 0.3824 0.9157"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.0402 0.2014 0.1853" quat="-0.0242 0.1042 0.371 0.9225"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.06058 0.176 0.2052" quat="-0.422 0.2548 0.2891 0.8206"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.09799 0.1686 0.2032" quat="0.7363 -0.355 -0.1499 -0.5562"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.1243 0.1849 0.1807" quat="0.9047 -0.3849 0.01902 -0.1817"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.1196 0.2125 0.1548" quat="0.8939 -0.3385 0.1841 0.2289"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.08753 0.2307 0.1449" quat="0.7061 -0.2251 0.3128 0.5941"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.05219 0.2258 0.1585" quat="0.3784 -0.06711 0.3795 0.8416"/>
        <geom name="costal_l2" class="pattern" type="ellipsoid" size="0.032 0.0256 0.004" pos="-0.08319 0.2 0.1761" quat="-0.1139 -0.04757 0.3824 0.9157"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.1217 0.1808 0.1853" quat="-0.2495 0.01011 0.3852 0.8884"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.09169 0.1681 0.2052" quat="0.6102 -0.1762 -0.3427 -0.6922"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.05528 0.1794 0.2032" quat="0.8501 -0.3075 -0.2323 -0.3589"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.03988 0.2062 0.1807" quat="0.9216 -0.3778 -0.07587 0.04554"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.05711 0.2283 0.1548" quat="0.8106 -0.3733 0.09557 0.4409"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.09397 0.2291 0.1449" quat="0.539 -0.2949 0.2481 0.749"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.1227 0.2079 0.1585" quat="0.1607 -0.158 0.3515 0.9087"/>
        <geom name="costal_l3" class="pattern" type="ellipsoid" size="0.032 0.0256 0.004" pos="-0.2206 0.1207 0.1762" quat="-0.3804 -0.144 0.3235 0.8543"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.2415 0.08292 0.1848" quat="0.5038 0.09409 -0.3414 -0.7879"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.2085 0.08822 0.2034" quat="0.7958 -0.06336 -0.3484 -0.4913"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.1847 0.118 0.2014" quat="0.9301 -0.2083 -0.2864 -0.09735"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.1879 0.1497 0.1805" quat="0.8802 -0.3119 -0.1677 0.3159"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.2157 0.1596 0.1564" quat="0.656 -0.3538 -0.01576 0.6665"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.2473 0.1402 0.1472" quat="0.3019 -0.3256 0.1393 0.8851"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.2587 0.1061 0.1598" quat="-0.1121 -0.2329 0.2668 0.9285"/>
        <geom name="costal_r0" class="pattern" type="ellipsoid" size="0.032 0.0256 0.004" pos="0.2206 -0.1207 0.1762" quat="0.8543 0.3235 0.144 0.3804"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.2415 -0.08292 0.1848" quat="0.7879 0.3414 0.09409 0.5038"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.2085 -0.08822 0.2034" quat="0.4913 0.3484 -0.06336 0.7958"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.1847 -0.118 0.2014" quat="0.09735 0.2864 -0.2083 0.9301"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.1879 -0.1497 0.1805" quat="-0.3159 0.1677 -0.3119 0.8802"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.2157 -0.1596 0.1564" quat="0.6665 -0.01576 0.3538 -0.656"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.2473 -0.1402 0.1472" quat="0.8851 0.1393 0.3256 -0.3019"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.2587 -0.1061 0.1598" quat="0.9285 0.2668 0.2329 0.1121"/>
        <geom name="costal_r1" class="pattern" type="ellipsoid" size="0.032 0.0256 0.004" pos="0.08319 -0.2 0.1761" quat="0.9157 0.3824 0.04757 0.1139"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.1217 -0.1808 0.1853" quat="0.8884 0.3852 -0.01011 0.2495"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.09169 -0.1681 0.2052" quat="0.6922 0.3427 -0.1762 0.6102"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.05528 -0.1794 0.2032" quat="0.3589 0.2323 -0.3075 0.8501"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.03988 -0.2062 0.1807" quat="-0.04554 0.07587 -0.3778 0.9216"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.05711 -0.2283 0.1548" quat="-0.4409 -0.09557 -0.3733 0.8106"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.09397 -0.2291 0.1449" quat="0.749 0.2481 0.2949 -0.539"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="0.1227 -0.2079 0.1585" quat="0.9087 0.3515 0.158 -0.1607"/>
        <geom name="costal_r2" class="pattern" type="ellipsoid" size="0.032 0.0256 0.004" pos="-0.08319 -0.2 0.1761" quat="0.9157 0.3824 -0.04757 -0.1139"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.0402 -0.2014 0.1853" quat="0.9225 0.371 -0.1042 0.0242"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.06058 -0.176 0.2052" quat="0.8206 0.2891 -0.2548 0.422"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.09799 -0.1686 0.2032" quat="0.5562 0.1499 -0.355 0.7363"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.1243 -0.1849 0.1807" quat="0.1817 -0.01902 -0.3849 0.9047"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.1196 -0.2125 0.1548" quat="-0.2289 -0.1841 -0.3385 0.8939"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.08753 -0.2307 0.1449" quat="0.5941 0.3128 0.2251 -0.7061"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.05219 -0.2258 0.1585" quat="0.8416 0.3795 0.06711 -0.3784"/>
        <geom name="costal_r3" class="pattern" type="ellipsoid" size="0.032 0.0256 0.004" pos="-0.2206 -0.1207 0.1762" quat="0.8543 0.3235 -0.144 -0.3804"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.1853 -0.1454 0.1848" quat="0.9016 0.2983 -0.1908 -0.2485"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.1871 -0.1121 0.2034" quat="0.9201 0.186 -0.3013 0.1673"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.2142 -0.08521 0.2014" quat="0.7564 0.03686 -0.3522 0.55"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.2461 -0.08507 0.1805" quat="0.4429 -0.1196 -0.3333 0.8237"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.2589 -0.1117 0.1564" quat="0.04162 -0.2524 -0.2484 0.9343"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.2428 -0.1451 0.1472" quat="-0.3679 -0.3352 -0.1143 0.8598"/>
        <geom class="pattern" type="box" size="0.02 0.0096 0.003" pos="-0.2101 -0.1601 0.1598" quat="0.7045 0.3516 -0.04243 -0.615"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="0.3671 0.04134 0.02776" quat="0.2247 0.5782 0.304 0.7231"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="0.3372 0.1206 0.02774" quat="0.0958 0.5188 0.4011 0.7489"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="0.28 0.1899 0.0277" quat="-0.02026 0.4534 0.4786 0.7516"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="0.2002 0.2437 0.02767" quat="-0.12 0.3873 0.5374 0.7395"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="0.1043 0.2777 0.02765" quat="-0.2068 0.3214 0.5815 0.7182"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="1.048e-16 0.2894 0.02764" quat="-0.2858 0.2545 0.6145 0.6899"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="-0.1043 0.2777 0.02765" quat="-0.3615 0.1839 0.6385 0.6541"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="-0.2002 0.2437 0.02767" quat="-0.438 0.1061 0.6538 0.6078"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="-0.28 0.1899 0.0277" quat="0.5172 -0.01777 -0.659 -0.5458"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="-0.3372 0.1206 0.02774" quat="0.5973 0.08321 -0.6504 -0.4618"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="-0.3671 0.04134 0.02776" quat="0.6702 0.1939 -0.6238 -0.3524"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="-0.3671 -0.04134 0.02776" quat="0.7231 0.304 -0.5782 -0.2247"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="-0.3372 -0.1206 0.02774" quat="0.7489 0.4011 -0.5188 -0.0958"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="-0.28 -0.1899 0.0277" quat="0.7516 0.4786 -0.4534 0.02026"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="-0.2002 -0.2437 0.02767" quat="0.7395 0.5374 -0.3873 0.12"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="-0.1043 -0.2777 0.02765" quat="0.7182 0.5815 -0.3214 0.2068"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="-6.798e-17 -0.2894 0.02764" quat="0.6899 0.6145 -0.2545 0.2858"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="0.1043 -0.2777 0.02765" quat="0.6541 0.6385 -0.1839 0.3615"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="0.2002 -0.2437 0.02767" quat="0.6078 0.6538 -0.1061 0.438"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="0.28 -0.1899 0.0277" quat="0.5458 0.659 -0.01777 0.5172"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="0.3372 -0.1206 0.02774" quat="0.4618 0.6504 0.08321 0.5973"/>
        <geom class="pattern" type="box" size="0.012 0.012 0.003" pos="0.3671 -0.04134 0.02776" quat="0.3524 0.6238 0.1939 0.6702"/>
      </body>

      <!-- 목과 머리: 영상처럼 고무 주름 덮개 안에서 돌리고 넣고 뺄 수 있음 -->
      <body name="neck" pos="0.3168 0 0.005">
        <joint name="neck_extend" type="slide" axis="1 0 0" range="-0.07 0.02" damping="20"/>
        <joint name="neck_yaw" axis="0 0 1" range="-35 35" damping="1" armature="0.01"/>
        <joint name="neck_pitch" axis="0 1 0" range="-30 30" damping="1" armature="0.01"/>
        <geom name="collar" class="vis" type="cylinder" size="0.065 0.035" pos="0.01 0 0" zaxis="1 0 0" rgba="0.18 0.18 0.20 1"/>
        <geom name="neck_geom" class="limb" type="capsule" fromto="0 0 0 0.10 0 0.02" size="0.046" mass="0.3"/>
        <body name="head" pos="0.14 0 0.035">
          <geom name="head_geom" class="limb" type="ellipsoid" size="0.085 0.058 0.05" mass="0.4"/>
          <geom name="head_scales" class="vis" type="ellipsoid" size="0.07 0.058 0.032" pos="-0.008 0 0.026" rgba="0.55 0.40 0.20 1"/>
          <geom name="beak" class="vis" type="ellipsoid" size="0.028 0.034 0.022" pos="0.068 0 -0.016" rgba="0.70 0.55 0.30 1"/>
          <geom name="eye_l" class="vis" type="sphere" size="0.01" pos="0.042 0.043 0.02" rgba="0.08 0.06 0.03 1"/>
          <geom name="eye_r" class="vis" type="sphere" size="0.01" pos="0.042 -0.043 0.02" rgba="0.08 0.06 0.03 1"/>
          <site name="head_site" pos="0.08 0 0" size="0.01"/>
        </body>
      </body>

      <!-- 앞다리 (왼쪽): 앞-바깥으로 뻗은 위팔 + 수직 아래팔 -->
      <body name="front_l_upper" pos="0.2 0.19 -0.03" euler="0 0 30">
        <joint name="front_l_yaw" class="leg" axis="0 0 1" range="-35 35"/>
        <joint name="front_l_pitch" class="leg" axis="0 1 0" range="-45 25"/>
        <geom name="front_l_sleeve" class="vis" type="cylinder" size="0.058 0.035" pos="0.03 0 0" zaxis="1 0 0" rgba="0.18 0.18 0.20 1"/>
        <geom name="front_l_upper_geom" class="limb" type="capsule" fromto="0 0 0 0.2 0 -0.02" size="0.045" mass="0.7"/>
        <body name="front_l_fore" pos="0.2 0 -0.02">
          <joint name="front_l_elbow" class="leg" axis="0 1 0" range="-40 60"/>
          <geom name="front_l_fore_geom" class="limb" type="capsule" fromto="0 0 0 0 0 -0.09" size="0.052" mass="0.6"/>
          <geom name="front_l_scales" class="vis" type="ellipsoid" size="0.058 0.06 0.05" pos="0.005 0 -0.06" rgba="0.55 0.40 0.20 1"/>
          <geom name="front_l_foot" class="foot" type="ellipsoid" size="0.06 0.055 0.03" pos="0.012 0 -0.12"/>
          <geom class="vis" type="box" size="0.012 0.008 0.01" pos="0.07 0.025 -0.132" rgba="0.9 0.85 0.7 1"/>
          <geom class="vis" type="box" size="0.012 0.008 0.01" pos="0.072 0 -0.132" rgba="0.9 0.85 0.7 1"/>
          <geom class="vis" type="box" size="0.012 0.008 0.01" pos="0.07 -0.025 -0.132" rgba="0.9 0.85 0.7 1"/>
          <site name="front_l_foot_site" type="ellipsoid" pos="0.012 0 -0.12" size="0.068 0.063 0.04" rgba="1 0.2 0.2 0.2" group="4"/>
        </body>
      </body>
      <!-- 앞다리 (오른쪽): 앞-바깥으로 뻗은 위팔 + 수직 아래팔 -->
      <body name="front_r_upper" pos="0.2 -0.19 -0.03" euler="0 0 -30">
        <joint name="front_r_yaw" class="leg" axis="0 0 1" range="-35 35"/>
        <joint name="front_r_pitch" class="leg" axis="0 1 0" range="-45 25"/>
        <geom name="front_r_sleeve" class="vis" type="cylinder" size="0.058 0.035" pos="0.03 0 0" zaxis="1 0 0" rgba="0.18 0.18 0.20 1"/>
        <geom name="front_r_upper_geom" class="limb" type="capsule" fromto="0 0 0 0.2 0 -0.02" size="0.045" mass="0.7"/>
        <body name="front_r_fore" pos="0.2 0 -0.02">
          <joint name="front_r_elbow" class="leg" axis="0 1 0" range="-40 60"/>
          <geom name="front_r_fore_geom" class="limb" type="capsule" fromto="0 0 0 0 0 -0.09" size="0.052" mass="0.6"/>
          <geom name="front_r_scales" class="vis" type="ellipsoid" size="0.058 0.06 0.05" pos="0.005 0 -0.06" rgba="0.55 0.40 0.20 1"/>
          <geom name="front_r_foot" class="foot" type="ellipsoid" size="0.06 0.055 0.03" pos="0.012 0 -0.12"/>
          <geom class="vis" type="box" size="0.012 0.008 0.01" pos="0.07 0.025 -0.132" rgba="0.9 0.85 0.7 1"/>
          <geom class="vis" type="box" size="0.012 0.008 0.01" pos="0.072 0 -0.132" rgba="0.9 0.85 0.7 1"/>
          <geom class="vis" type="box" size="0.012 0.008 0.01" pos="0.07 -0.025 -0.132" rgba="0.9 0.85 0.7 1"/>
          <site name="front_r_foot_site" type="ellipsoid" pos="0.012 0 -0.12" size="0.068 0.063 0.04" rgba="1 0.2 0.2 0.2" group="4"/>
        </body>
      </body>
      <!-- 뒷다리 (왼쪽): 뒤-바깥으로 거의 수평하게 뻗은 넓적다리 + 무릎에서 꺾인 수직 기둥 -->
      <body name="hind_l_thigh" pos="-0.22 0.17 -0.03" euler="0 0 150">
        <joint name="hind_l_yaw" class="leg" axis="0 0 1" range="-35 35"/>
        <joint name="hind_l_pitch" class="leg" axis="0 1 0" range="-45 25"/>
        <geom name="hind_l_sleeve" class="vis" type="cylinder" size="0.06 0.04" pos="0.035 0 0" zaxis="1 0 0" rgba="0.18 0.18 0.20 1"/>
        <geom name="hind_l_thigh_geom" class="limb" type="capsule" fromto="0 0 0 0.13 0 -0.02" size="0.05" mass="0.7"/>
        <body name="hind_l_shank" pos="0.13 0 -0.02">
          <joint name="hind_l_knee" class="leg" axis="0 1 0" range="-40 60"/>
          <geom name="hind_l_column" class="limb" type="capsule" fromto="0 0 0.01 0 0 -0.08" size="0.062" mass="0.6"/>
          <geom name="hind_l_ankle" class="vis" type="cylinder" size="0.066 0.025" pos="0 0 -0.08" rgba="0.55 0.40 0.20 1"/>
          <geom name="hind_l_foot" class="foot" type="ellipsoid" size="0.068 0.066 0.03" pos="0 0 -0.12"/>
          <geom class="vis" type="box" size="0.01 0.008 0.01" pos="0.062 0.02 -0.13" rgba="0.9 0.85 0.7 1"/>
          <geom class="vis" type="box" size="0.01 0.008 0.01" pos="0.062 -0.02 -0.13" rgba="0.9 0.85 0.7 1"/>
          <site name="hind_l_foot_site" type="ellipsoid" pos="0 0 -0.12" size="0.076 0.074 0.04" rgba="1 0.2 0.2 0.2" group="4"/>
        </body>
      </body>
      <!-- 뒷다리 (오른쪽): 뒤-바깥으로 거의 수평하게 뻗은 넓적다리 + 무릎에서 꺾인 수직 기둥 -->
      <body name="hind_r_thigh" pos="-0.22 -0.17 -0.03" euler="0 0 -150">
        <joint name="hind_r_yaw" class="leg" axis="0 0 1" range="-35 35"/>
        <joint name="hind_r_pitch" class="leg" axis="0 1 0" range="-45 25"/>
        <geom name="hind_r_sleeve" class="vis" type="cylinder" size="0.06 0.04" pos="0.035 0 0" zaxis="1 0 0" rgba="0.18 0.18 0.20 1"/>
        <geom name="hind_r_thigh_geom" class="limb" type="capsule" fromto="0 0 0 0.13 0 -0.02" size="0.05" mass="0.7"/>
        <body name="hind_r_shank" pos="0.13 0 -0.02">
          <joint name="hind_r_knee" class="leg" axis="0 1 0" range="-40 60"/>
          <geom name="hind_r_column" class="limb" type="capsule" fromto="0 0 0.01 0 0 -0.08" size="0.062" mass="0.6"/>
          <geom name="hind_r_ankle" class="vis" type="cylinder" size="0.066 0.025" pos="0 0 -0.08" rgba="0.55 0.40 0.20 1"/>
          <geom name="hind_r_foot" class="foot" type="ellipsoid" size="0.068 0.066 0.03" pos="0 0 -0.12"/>
          <geom class="vis" type="box" size="0.01 0.008 0.01" pos="0.062 0.02 -0.13" rgba="0.9 0.85 0.7 1"/>
          <geom class="vis" type="box" size="0.01 0.008 0.01" pos="0.062 -0.02 -0.13" rgba="0.9 0.85 0.7 1"/>
          <site name="hind_r_foot_site" type="ellipsoid" pos="0 0 -0.12" size="0.076 0.074 0.04" rgba="1 0.2 0.2 0.2" group="4"/>
        </body>
      </body>
    </body>
  </worldbody>

  <contact>
    <!-- 다리 위쪽 마디와 등껍질은 고무 덮개로 이어져 서로 충돌하지 않음 -->
    <exclude body1="shell" body2="front_l_upper"/>
    <exclude body1="shell" body2="front_r_upper"/>
    <exclude body1="shell" body2="hind_l_thigh"/>
    <exclude body1="shell" body2="hind_r_thigh"/>
    <exclude body1="shell" body2="hind_l_shank"/>
    <exclude body1="shell" body2="hind_r_shank"/>
    <exclude body1="shell" body2="front_l_fore"/>
    <exclude body1="shell" body2="front_r_fore"/>
    <exclude body1="shell" body2="neck"/>
    <exclude body1="shell" body2="head"/>
  </contact>

  <actuator>
    <position name="front_l_yaw_act" joint="front_l_yaw" class="servo"/>
    <position name="front_l_pitch_act" joint="front_l_pitch" class="servo"/>
    <position name="front_l_elbow_act" joint="front_l_elbow" class="servo"/>
    <position name="front_r_yaw_act" joint="front_r_yaw" class="servo"/>
    <position name="front_r_pitch_act" joint="front_r_pitch" class="servo"/>
    <position name="front_r_elbow_act" joint="front_r_elbow" class="servo"/>
    <position name="hind_l_yaw_act" joint="hind_l_yaw" class="servo"/>
    <position name="hind_l_pitch_act" joint="hind_l_pitch" class="servo"/>
    <position name="hind_l_knee_act" joint="hind_l_knee" class="servo"/>
    <position name="hind_r_yaw_act" joint="hind_r_yaw" class="servo"/>
    <position name="hind_r_pitch_act" joint="hind_r_pitch" class="servo"/>
    <position name="hind_r_knee_act" joint="hind_r_knee" class="servo"/>
    <position name="neck_yaw_act" joint="neck_yaw" kp="40" kv="2" ctrlrange="-0.6 0.6" forcerange="-20 20"/>
    <position name="neck_pitch_act" joint="neck_pitch" kp="40" kv="2" ctrlrange="-0.6 0.6" forcerange="-20 20"/>
    <position name="neck_extend_act" joint="neck_extend" kp="400" kv="20" ctrlrange="-0.07 0.02" forcerange="-60 60"/>
  </actuator>

  <sensor>
    <touch name="front_l_contact" site="front_l_foot_site"/>
    <touch name="front_r_contact" site="front_r_foot_site"/>
    <touch name="hind_l_contact" site="hind_l_foot_site"/>
    <touch name="hind_r_contact" site="hind_r_foot_site"/>
    <framequat name="body_orientation" objtype="site" objname="imu"/>
    <framepos name="body_position" objtype="site" objname="imu"/>
    <velocimeter name="body_velocity" site="imu"/>
  </sensor>

  <keyframe>
    <key name="stand" qpos="0 0 0.2 1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0"/>
  </keyframe>
</mujoco>
`;

export const BUILTIN_ASSETS: BuiltinAsset[] = [
  // basic
  {
    id: 'primitives-showcase', name: '기본 도형 낙하', nameEn: 'Primitive Shapes Drop', category: 'basic',
    description: '구, 캡슐, 타원체, 원기둥, 박스, 인라인 메시(사면체·삼각기둥)가 경사로와 바닥으로 떨어집니다. Ctrl+드래그로 도형을 집어 던져 보세요.',
    tags: ['도형', 'geom', '낙하', 'mesh'],
    features: ['sphere/capsule/ellipsoid/cylinder/box geom', 'inline convex mesh', 'free joint', 'framepos sensor', 'framelinvel sensor'],
    xml: primitivesShowcase,
  },
  {
    id: 'friction-ramp', name: '마찰 경사로', nameEn: 'Friction Ramp', category: 'basic',
    description: '마찰계수가 다른 네 상자(얼음 0.1 ~ 고무 0.8)가 놓인 판을 기울입니다. ramp_angle 슬라이더를 천천히 올리며 어떤 상자부터 미끄러지는지 관찰하세요.',
    tags: ['마찰', 'friction', '경사면'],
    features: ['geom friction', 'hinge joint', 'position actuator', 'framepos sensor'],
    xml: frictionRamp,
  },
  {
    id: 'bouncing-balls', name: '튀는 공 (반발 계수)', nameEn: 'Bouncing Balls', category: 'basic',
    description: '같은 높이에서 떨어진 다섯 공이 solref/solimp 설정에 따라 다르게 튑니다. 그래프 패널에서 각 공의 높이(z)를 비교해 보세요.',
    tags: ['반발', 'restitution', 'solref', 'solimp', '접촉'],
    features: ['solref (direct stiffness/damping)', 'solimp', 'geom priority', 'framepos sensor'],
    xml: bouncingBalls,
  },
  {
    id: 'materials-showcase', name: '재질과 색상', nameEn: 'Materials & Colors', category: 'basic',
    description: '금속, 무광, 유리(투명), 발광, 체커/그라디언트/노이즈 텍스처 재질이 회전 무대 위에 놓여 있습니다. turntable_speed 슬라이더로 무대를 돌려 반사와 조명을 확인하세요.',
    tags: ['재질', 'material', 'texture', '렌더링'],
    features: ['material specular/shininess/reflectance/emission', 'builtin checker/gradient/flat texture', 'rgba alpha', 'velocity actuator'],
    xml: materialsShowcase,
  },
  // mechanism
  {
    id: 'simple-pendulum', name: '단진자', nameEn: 'Simple Pendulum', category: 'mechanism',
    description: '힌지 하나로 매달린 기본 진자입니다. 키프레임 "horizontal"로 시작해 각도 그래프를 보거나 torque 슬라이더로 직접 흔들어 보세요.',
    tags: ['진자', 'pendulum', 'hinge'],
    features: ['hinge joint', 'motor actuator', 'jointpos/jointvel sensor', 'keyframe'],
    xml: simplePendulum,
  },
  {
    id: 'double-pendulum', name: '이중 진자', nameEn: 'Double Pendulum', category: 'mechanism',
    description: '두 링크로 이루어진 혼돈계 진자입니다. "chaotic" 키프레임에서 시작해 초기값을 조금씩 바꾸면 궤적이 완전히 달라지는 것을 확인하세요.',
    tags: ['진자', '혼돈', 'chaos', 'hinge'],
    features: ['nested hinge joints', 'motor actuator', 'jointpos sensor', 'framepos sensor', 'keyframe'],
    xml: doublePendulum,
  },
  {
    id: 'cart-pole', name: '카트폴 (도립진자)', nameEn: 'Cart-Pole', category: 'mechanism',
    description: '레일 위 카트에 막대가 힌지로 연결된 고전 제어 문제입니다. cart_force 슬라이더로 막대가 쓰러지지 않게 균형을 잡아 보세요.',
    tags: ['도립진자', 'cartpole', '제어', 'slide'],
    features: ['slide joint', 'hinge joint', 'joint range', 'motor actuator', 'jointpos/jointvel sensor', 'keyframe'],
    xml: cartPole,
  },
  {
    id: 'four-bar-linkage', name: '4절 링크', nameEn: 'Four-Bar Linkage', category: 'mechanism',
    description: '크랭크-로커형 4절 링크로, 열린 체인을 equality connect 구속으로 닫았습니다. crank_speed를 올리고 노란 커플러 점의 궤적(coupler_curve)을 그래프로 보세요.',
    tags: ['링크', 'linkage', '폐루프', 'equality'],
    features: ['equality connect (closed loop)', 'hinge joint', 'velocity actuator', 'framepos sensor'],
    xml: fourBar,
  },
  {
    id: 'slider-crank', name: '슬라이더-크랭크', nameEn: 'Slider-Crank', category: 'mechanism',
    description: '엔진 피스톤처럼 회전 운동을 직선 왕복 운동으로 바꾸는 기구입니다. crank_speed를 조절하며 piston_position이 사인파와 어떻게 다른지 확인하세요.',
    tags: ['크랭크', '피스톤', 'slider-crank', 'equality'],
    features: ['equality connect', 'slide joint', 'hinge joint', 'velocity actuator', 'jointpos sensor'],
    xml: sliderCrank,
  },
  {
    id: 'gear-train', name: '기어 트레인', nameEn: 'Gear Train', category: 'mechanism',
    description: '세 기어가 equality joint(polycoef)로 기어비 2:1, 2:3으로 결합되고, 다이얼은 fixed tendon 구속으로 출력축에 연결됩니다. input_speed를 바꾸며 각 기어 속도를 비교하세요.',
    tags: ['기어', 'gear', '커플링', 'tendon'],
    features: ['equality joint (polycoef)', 'fixed tendon', 'equality tendon', 'velocity actuator', 'jointvel sensor'],
    xml: gearTrain,
  },
  {
    id: 'newtons-cradle', name: '뉴턴의 요람', nameEn: "Newton's Cradle", category: 'mechanism',
    description: '다섯 강철 구가 매달린 운동량 전달 장치입니다. "lift_one", "lift_two" 키프레임을 불러와 반대편에서 튀어나오는 공의 개수를 관찰하세요.',
    tags: ['운동량', '충돌', 'cradle', '진자'],
    features: ['hinge joint', 'stiff contact solref', 'condim=1 frictionless', 'motor actuator', 'keyframe'],
    xml: newtonsCradle,
  },
  {
    id: 'spring-damper', name: '스프링-댐퍼', nameEn: 'Spring-Damper', category: 'mechanism',
    description: '같은 스프링에 감쇠만 다른 세 질량(부족/임계/과감쇠)입니다. "pulled_down" 키프레임에서 놓아 세 응답 곡선을 그래프로 비교하세요.',
    tags: ['스프링', '감쇠', 'damping', '진동'],
    features: ['joint stiffness', 'joint damping', 'slide joint', 'spatial tendon (visual)', 'motor actuator', 'keyframe'],
    xml: springDamper,
  },
  {
    id: 'pulley-tendon', name: '도르래 (애트우드 기계)', nameEn: 'Pulley / Atwood Machine', category: 'mechanism',
    description: '공간 텐던이 원기둥 도르래를 감아 무게가 다른 두 추를 잇습니다. lift_light_mass 슬라이더로 가벼운 추를 당기며 rope_length가 일정하게 유지되는지 보세요.',
    tags: ['도르래', 'pulley', 'tendon', '로프'],
    features: ['spatial tendon', 'cylinder wrapping (sidesite)', 'tendon limit', 'slide joint', 'tendonpos sensor'],
    xml: pulleySystem,
  },
  // robot
  {
    id: 'planar-arm-2link', name: '2링크 평면 로봇팔', nameEn: '2-Link Planar Arm', category: 'robot',
    description: '어깨와 팔꿈치 두 관절의 수직 평면 로봇팔로, 위치 액추에이터로 제어합니다. 슬라이더로 끝점을 초록색 목표(mocap) 위치로 옮겨 보세요.',
    tags: ['로봇팔', 'arm', '위치제어', 'mocap'],
    features: ['position actuator', 'joint damping/armature', 'mocap body', 'framepos sensor', 'actuatorfrc sensor', 'keyframe'],
    xml: planarArm,
  },
  {
    id: 'arm-6dof-gripper', name: '6축 로봇팔 + 그리퍼', nameEn: '6-DOF Arm with Gripper', category: 'robot',
    description: '6자유도 관절형 로봇팔과 2지 그리퍼, 테이블 위 블록 세 개입니다. "home" 키프레임에서 시작해 관절 슬라이더와 gripper로 블록을 집어 올려 보세요.',
    tags: ['로봇팔', '그리퍼', 'manipulator', 'pick&place'],
    features: ['6 hinge joints', 'position actuator', 'gravcomp', 'equality joint (finger mirror)', 'touch sensor', 'keyframe'],
    xml: arm6dof,
  },
  {
    id: 'diff-drive-robot', name: '차동 구동 로봇', nameEn: 'Differential-Drive Robot', category: 'robot',
    description: '두 바퀴와 캐스터로 움직이는 이동 로봇입니다. left_speed/right_speed를 다르게 주어 회전하고 장애물 상자를 밀어 보세요.',
    tags: ['모바일', '바퀴', 'mobile robot', 'velocity'],
    features: ['free joint', 'velocity actuator', 'caster (condim=1)', 'accelerometer', 'gyro', 'tracking camera'],
    xml: diffDrive,
  },
  {
    id: 'quadruped', name: '4족 보행 로봇', nameEn: 'Quadruped', category: 'robot',
    description: '고관절과 무릎 8개 관절을 가진 개미형 4족 로봇입니다. 무릎 슬라이더로 몸을 낮추거나 "crouch" 키프레임을 적용하고 발 접촉 센서를 그래프로 확인하세요.',
    tags: ['보행', '4족', 'quadruped', 'legged'],
    features: ['free joint', '8 hinge joints', 'position actuator', 'touch sensor', 'accelerometer', 'gyro', 'keyframe'],
    xml: quadruped,
  },
  {
    id: 'planar-biped', name: '2D 이족 보행 로봇', nameEn: 'Planar Biped', category: 'robot',
    description: '시상면(x-z)에 구속된 7링크 이족 로봇으로 엉덩이·무릎·발목에 위치 액추에이터가 있습니다. 균형을 유지하며 "squat" 자세를 만들거나 한 발을 들어 보세요.',
    tags: ['이족', 'biped', 'walker', '보행'],
    features: ['planar root (slide x/z + hinge)', 'position actuator', 'touch sensor', 'accelerometer', 'keyframe'],
    xml: planarBiped,
  },
  {
    id: 'parallel-gripper', name: '평행 그리퍼 갠트리', nameEn: 'Parallel-Jaw Gripper', category: 'robot',
    description: 'XYZ 갠트리에 달린 평행 그리퍼로 큐브·캔·공을 집을 수 있습니다. move_z로 내려가 grip으로 잡은 뒤 들어 올려 트레이에 옮겨 보세요.',
    tags: ['그리퍼', 'gripper', 'gantry', 'grasp'],
    features: ['slide joints', 'fixed tendon actuator', 'equality joint', 'gravcomp', 'touch sensor'],
    xml: parallelGripper,
  },
  {
    id: 'robot-tortoise', name: '로봇 거북이 (방사거북)', nameEn: 'Robot Tortoise', category: 'robot',
    description: '실제 로봇 거북이 영상을 분석해 만든 4족 보행 모델입니다. 높은 돔 등껍질, 앞으로 뻗은 위팔과 기둥형 아래팔, 앞다리를 거울처럼 뒤집은 뒷다리(뒤로 거의 수평하게 뻗은 넓적다리 + 무릎에서 꺾인 기둥), 넣고 뺄 수 있는 목을 15개 위치 서보로 움직입니다. 플레이그라운드 → 스크립트 → "로봇 거북이 걷기" 템플릿으로 영상처럼 한 다리씩 걷게 해 보세요.',
    tags: ['거북이', 'tortoise', '4족', '보행', '영상 분석'],
    features: ['free joint', 'convex mesh (inline vertex)', '3-DOF legs (hip yaw/pitch + knee/elbow) + neck slide', 'position actuator', 'touch sensor', 'framequat/velocimeter', 'keyframe'],
    xml: robotTortoise,
  },
  {
    id: 'tracked-drive', name: '궤도형 구동부 (크롤러)', nameEn: 'Tracked Drive Unit', category: 'robot',
    description: '3D 모델(GLB)을 분석해 치수를 재고 프리미티브로 다시 만든 궤도형 구동부입니다. 알루미늄 사각 프레임, 메쉬 데크, 뒤쪽 구동 모터 2개, 좌우 고무 궤도를 갖췄습니다. 같은 쪽 바퀴 5개를 equality로 함께 돌려 궤도 벨트를 흉내내고, left_drive / right_drive 속도 서보로 차동(스키드) 조향합니다. 슬라이더로 직접 몰거나 스크립트 → "궤도 차량 주행" 템플릿으로 턱·경사로를 넘어 보세요.',
    tags: ['궤도', 'crawler', 'track', '구동부', '차동 조향', '모바일 로봇', 'GLB 분석'],
    features: ['free joint', 'equality joint coupling (track belt)', 'velocity actuator (skid steer)', 'condim 4 friction', 'velocimeter/gyro/jointvel sensor'],
    xml: trackedDrive,
  },
  {
    id: 'robot-tortoise-skin', name: '로봇 거북이 (실사 메시)', nameEn: 'Robot Tortoise (textured mesh)', category: 'robot',
    description: '실사 거북이 3D 메시(490만 삼각형 GLB)를 등껍질·머리·다리 기둥 6부위로 잘라 단순화하고, 로봇 거북이와 같은 관절(15개 위치 서보)에 입힌 모델입니다. 텍스처가 있는 메시라 사이트에서 파일 묶음을 받아 엽니다. 관절 이름과 순서가 같아 스크립트 → "로봇 거북이 걷기" 템플릿으로 그대로 걷습니다. 충돌은 등껍질 볼록 껍질·다리 캡슐·발 타원체(그룹 3)로 처리합니다.',
    tags: ['거북이', 'tortoise', '4족', '보행', '텍스처 메시', 'GLB'],
    features: ['textured mesh (.msh + PNG)', 'visual/collision geom split', 'free joint', 'position actuator', 'touch sensor', 'keyframe'],
    xml: '',
    hosted: { dir: 'hosted/tortoise-skin-v2/', main: 'scene.xml', size: '5.9 MB', thumb: 'hosted/tortoise-skin-v2/thumb.jpg' },
  },
  {
    id: 'tracked-drive-skin', name: '궤도형 구동부 (실사 메시)', nameEn: 'Tracked Drive Unit (textured mesh)', category: 'robot',
    description: '궤도형 구동부 3D 메시(490만 삼각형 GLB)를 단순화하고 텍스처를 새로 구워(baking) 입힌 모델입니다. 물리(질량·바퀴·궤도 equality·속도 서보·센서·장애물 장면)는 "궤도형 구동부"와 완전히 같아서 스크립트 → "궤도 차량: …" 주행 템플릿을 그대로 쓸 수 있습니다. 가운데 창으로 보이는 로드휠은 스프로킷과 함께 돕니다. 텍스처 메시라 사이트에서 파일 묶음을 받아 엽니다.',
    tags: ['궤도', 'crawler', 'track', '구동부', '텍스처 메시', 'GLB'],
    features: ['textured mesh (.msh + baked PNG)', 'visual/collision geom split', 'equality joint coupling', 'velocity actuator (skid steer)', 'velocimeter/gyro sensor'],
    xml: '',
    hosted: { dir: 'hosted/tracked-drive-skin-v3/', main: 'scene.xml', size: '9.1 MB', thumb: 'hosted/tracked-drive-skin-v3/thumb.jpg' },
  },
  // physics
  {
    id: 'domino-chain', name: '도미노', nameEn: 'Domino Chain', category: 'physics',
    description: 'U자 경로를 따라 늘어선 도미노 36개입니다. push 슬라이더를 올려 첫 도미노를 밀고 연쇄 반응을 지켜보세요.',
    tags: ['도미노', 'domino', '연쇄', '충돌'],
    features: ['many free bodies', 'box contacts', 'position actuator', 'framepos sensor'],
    xml: dominoChain,
  },
  {
    id: 'box-pyramid', name: '상자 피라미드와 철거 공', nameEn: 'Box Pyramid & Wrecking Ball', category: 'physics',
    description: '21개 상자로 쌓은 피라미드 옆에 철거용 진자 공이 있습니다. "ready_to_swing" 키프레임을 적용하면 공이 피라미드를 무너뜨립니다.',
    tags: ['적층', 'stacking', '충돌', '진자'],
    features: ['box stacking', 'free joint', 'hinge joint', 'motor actuator', 'keyframe'],
    xml: boxPyramid,
  },
  {
    id: 'ball-pit', name: '볼풀', nameEn: 'Ball Pit', category: 'physics',
    description: '투명 상자 안에 공 100개가 쏟아지고 가운데 회전 날개가 있습니다. stir_speed로 날개를 돌려 공들을 휘저어 보세요.',
    tags: ['입자', '다물체', 'ball pit', '접촉'],
    features: ['100 free bodies', 'sphere contacts', 'velocity actuator', 'transparent rgba'],
    xml: ballPit,
  },
  {
    id: 'rope-chain', name: '로프 (캡슐 체인)', nameEn: 'Rope (Capsule Chain)', category: 'physics',
    description: '볼 조인트로 이어진 캡슐 20개로 만든 로프가 수평에서 떨어져 막대에 걸립니다. shake_position 슬라이더로 매단 점을 흔들어 파동을 만들어 보세요.',
    tags: ['로프', 'rope', 'ball joint', '체인'],
    features: ['ball joint', 'deep body nesting', 'slide joint', 'position actuator', 'framepos sensor'],
    xml: rope,
  },
  {
    id: 'cloth-flex', name: '천 (flexcomp)', nameEn: 'Cloth (flexcomp)', category: 'physics',
    description: '두 모서리가 고정된 10×10 flex 천이 공 위로 늘어집니다. lift_ball 슬라이더로 공을 들어 올려 천이 밀려 올라가는 모습을 보세요.',
    tags: ['천', 'cloth', 'flex', '연체'],
    features: ['flexcomp grid (dim=2)', 'edge equality', 'pin', 'flex contact', 'position actuator'],
    xml: cloth,
  },
  {
    id: 'wind-viscosity', name: '바람과 공기 저항', nameEn: 'Wind & Air Drag', category: 'physics',
    description: '공기 밀도·점성·바람(+x)이 설정된 장면입니다. gravcomp(1.6)로 헬륨처럼 떠오르는 풍선은 줄에 묶여 바람에 날리고, 나뭇잎·종이공·쇠공은 낙하 속도가 다릅니다.',
    tags: ['바람', 'wind', '유체', '공기저항', 'drag'],
    features: ['option density/viscosity/wind', 'fluidshape ellipsoid', 'body gravcomp > 1 (lift)', 'spatial tendon limit', 'position actuator'],
    xml: windViscosity,
  },
  {
    id: 'spinning-top', name: '팽이와 자이로스코프', nameEn: 'Spinning Top & Gyroscope', category: 'physics',
    description: '기울어진 채 회전하는 팽이와 짐벌에 장착된 자이로스코프입니다. "spinning" 키프레임으로 시작해 세차 운동(precession_angle)을 관찰하세요.',
    tags: ['팽이', '자이로', 'gyroscope', '세차운동'],
    features: ['initial qvel via keyframe', 'RK4 integrator', 'gimbal (nested hinges)', 'inline cone mesh', 'gyro sensor', 'framezaxis sensor'],
    xml: spinningTop,
  },
  // environment
  {
    id: 'hfield-terrain', name: '높이맵 지형', nameEn: 'Heightfield Terrain', category: 'environment',
    description: '인라인 elevation 데이터로 만든 언덕 지형 위에 4륜 로버와 바위 공들이 있습니다. 좌우 바퀴 속도를 조절해 언덕을 오르내려 보세요.',
    tags: ['지형', 'heightfield', 'terrain', '로버'],
    features: ['hfield (inline elevation)', 'free joint', 'fixed tendon velocity actuator', 'accelerometer', 'gyro'],
    xml: hfieldTerrain,
  },
  {
    id: 'obstacle-course', name: '장애물 코스', nameEn: 'Obstacle Course', category: 'environment',
    description: '과속방지턱, 경사로와 플랫폼, 계단, 시소, 콘이 놓인 코스와 4륜 로버입니다. 로버를 몰아 경사로를 오르고 시소를 건너 보세요.',
    tags: ['장애물', '계단', 'obstacle', '로버'],
    features: ['static geoms (stairs/ramps)', 'hinge seesaw', 'fixed tendon velocity actuator', 'tracking camera'],
    xml: obstacleCourse,
  },
  {
    id: 'table-room', name: '방과 테이블', nameEn: 'Room & Table Scene', category: 'environment',
    description: '테이블 위에 머그잔·접시·사과·책이 있고 서랍과 문이 달린 수납장이 있는 실내 장면입니다. open_drawer/open_door 슬라이더로 열고 Ctrl+드래그로 물건을 옮겨 보세요.',
    tags: ['실내', 'room', '가구', '조작'],
    features: ['static scene geometry', 'free bodies', 'slide drawer', 'hinge door', 'position actuator', 'spot light', 'fixed camera'],
    xml: tableRoom,
  },
];
