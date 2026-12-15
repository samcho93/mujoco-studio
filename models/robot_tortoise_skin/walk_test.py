import mujoco, numpy as np, sys
sys.path.insert(0,'../robot_tortoise'); from walk import gait_ctrl
m=mujoco.MjModel.from_xml_path('scene.xml'); d=mujoco.MjData(m); mujoco.mj_resetDataKeyframe(m,d,0)
for _ in range(1000): mujoco.mj_step(m,d)
print('stand z',round(d.qpos[2],3),'feet N',[round(d.sensor(n+'_contact').data[0],1) for n in ['front_l','front_r','hind_l','hind_r']])
d=mujoco.MjData(m); mujoco.mj_resetDataKeyframe(m,d,0)
legs=['hind_l','front_l','hind_r','front_r']; rec=[]; lift={l:0 for l in legs}; minup=1; minz=1
while d.time<20:
    d.ctrl[:]=gait_ctrl(m,d.time); mujoco.mj_step(m,d)
    minup=min(minup,1-2*(d.qpos[4]**2+d.qpos[5]**2))
    if d.time>2:
        rec.append([d.sensor(l+'_contact').data[0]>1 for l in legs])
        for l in legs: lift[l]=max(lift[l], d.site(l+'_foot_site').xpos[2]-0.03)
        minz=min(minz, min(d.geom_xpos[m.geom('shell_col').id][2]-0.13, 1))
r=np.array(rec); print(f'20s: x={d.qpos[0]:.3f} y={d.qpos[1]:.3f} minup={minup:.3f}', 'contact',r.mean(0).round(2),'minfeet',r.sum(1).min())
print('lift',{k:round(float(v),3) for k,v in lift.items()})
# belly ground contacts?
n=sum(1 for i in range(d.ncon) if m.geom(d.contact[i].geom1).name=='shell_col' or m.geom(d.contact[i].geom2).name=='shell_col'); print('shell contacts now',n)
