import * as THREE from "three";
import { assembly, finishes as f, joint } from "./armor";
import { buildDeflectorShield, type Rig } from "./actors";

export function buildDroideka(): Rig {
  const root = new THREE.Group();
  const wheel = joint(root,0,1.17,0);
  const hub = joint(wheel,0,-.542,0);
  assembly(hub,"destroyer-hub",a=>{
    a.shell(f.iron,[0,0,0],[[-.108,.134,.157],[-.06,.242,.218],[.045,.257,.23],[.109,.166,.15]],.9);
    a.link(f.umber,[0,.042,0],[0,.119,0],.233,.212,20);
    a.link(f.black,[0,.102,0],[0,.291,-.026],.141,.095,20);
    for(let j=0;j<4;j++) a.link(f.brass,[0,.14+j*.039,-.014],[0,.151+j*.039,-.014],.137-j*.009);
    a.link(f.iron,[0,.26,0],[0,.59,-.097],.107,.14);
  });
  // Two leading feet and a rear outrigger fold back against the hub for transit.
  const legs = [1.04,-1.04,Math.PI].map(yaw=>{
    const pivot = joint(hub,0,0,0);
    pivot.rotation.y = yaw;
    const hip = joint(pivot,0,0,.163);
    const knee = joint(hip,0,-.064,.31);
    assembly(hip,"destroyer-coxa",a=>{
      a.hinge([0,0,0],.081,.129);
      a.link(f.iron,[0,0,0],[0,-.064,.31],.061,.045);
      a.shell(f.copper,[0,.027,.162],[[-.143,.061,.054],[-.045,.092,.087],[.057,.083,.074],[.138,.042,.052]],.6,[1.81,0,0]);
      a.link(f.nickel,[0,-.08,.02],[0,-.108,.289],.018);
    });
    assembly(knee,"destroyer-talon",a=>{
      a.hinge([0,0,0],.079,.142);
      a.link(f.iron,[0,0,0],[0,-.506,.171],.052,.028);
      a.link(f.nickel,[0,-.019,-.045],[0,-.433,.104],.014);
      a.shell(f.umber,[0,0,0],[[-.526,.022,.033,.184],[-.379,.035,.049,.157],[-.14,.062,.078,.064],[-.06,.064,.067,.047]]);
      a.shell(f.copper,[0,0,0],[[-.564,.013,.021,.24],[-.524,.042,.065,.202],[-.46,.049,.061,.164],[-.39,.026,.026,.148]]);
    });
    return {hip,knee,pivot,yaw};
  });
  // Overlapping plates run around the same radius the folded droid rolls on.
  const arch = joint(wheel,0,0,0);
  assembly(arch,"destroyer-shell",a=>{
    for(const x of [-.12,.12]) {
      const points: [number,number,number][] = [];
      for(let i=0;i<=10;i++){
        const angle = -1.41+i*.365;
        points.push([x,Math.sin(angle)*.523,-Math.cos(angle)*.523]);
      }
      a.cable(f.black,points,.047);
    }
    // The inner ribs show through the longitudinal vents on the lower back.
    for (let i=-2;i<=2;i++) a.arch(f.carapace,-1.17,.48,i*.114,.068);
    for (const [start,end] of [[.48,1.25],[1.265,2.02]]) {
      for (const x of [-.19,-.063,.063,.19]) a.arch(f.carapace,start,end,x,.124);
    }
    for(let i=0;i<11;i++) {
      const t = -1.22+i*.33;
      const w = .153 + .079*Math.sin(Math.PI*i/10);
      const y = .498*Math.sin(t), z = -.498*Math.cos(t);
      a.shell(i===0 || i===10 ? f.umber : f.iron,[0,y,z],[
        [-.111,w*.76,.035],[-.092,w,.071],[.054,w,.082],[.095,w*.88,.069],[.108,w*.73,.031],
      ],.74,[t,0,0]);
      a.hinge([0,y,z],.051,w*2);
    }
    a.shell(f.gunmetal,[0,0,-.04],[[-.24,.093,.115],[-.105,.171,.162],[.019,.224,.191],[.136,.157,.142]]);
    for(const s of [-1,1]) {
      a.link(f.iron,[s*.09,-.07,-.026],[s*.381,.088,-.068],.084,.093);
      a.link(f.nickel,[s*.098,.058,-.37],[s*.126,.048,-.093],.034);
      a.cable(f.black,[[s*.225,.098,-.065],[s*.184,-.244,-.033],[s*.065,-.32,0]],.018);
      a.cable(f.umber,[[s*.117,.466,.098],[s*.114,.318,.223],[s*.05,.109,0]],.029);
    }
    for(let i=0;i<5;i++) a.box(f.black,[0,-.103+i*.039,.146],[.151,.024,.028],.006);
  });
  const head = joint(arch,0,.463,.236);
  assembly(head,"destroyer-sensors",a=>{
    a.hinge([0,0,0],.068,.155);
    a.link(f.iron,[0,0,0],[0,-.201,.121],.048,.035);
    a.shell(f.copper,[0,-.113,.072],[[-.129,.035,.055,.059],[-.06,.079,.08,.034],[.083,.088,.067,-.025],[.119,.058,.039,-.047]]);
    for(let i=-1;i<=1;i++) {
      const x = i*.079, y = -.173-Math.abs(i)*.043;
      a.link(f.black,[0,-.151,.102],[x,y,.164],.031);
      a.link(f.iron,[x,y,.147],[x,y,.231],.037,.029);
      a.link(f.gasket,[x,y,.218],[x,y,.243],.028);
      a.oval(f.red,[x,y,.243],[.02,.02,.012]);
    }
  });
  const arms = [-1,1].map(s=>{
    const shoulder = joint(arch,s*.384,.076,-.066);
    const arm = joint(shoulder,0,-.159,.207);
    assembly(shoulder,"destroyer-arm",a=>{
      a.hinge([0,0,0],.104,.18);
      a.link(f.iron,[0,0,0],[0,-.159,.207],.078,.058);
      a.oval(f.copper,[0,-.051,.062],[.111,.121,.178],[.605,0,0]);
      a.link(f.nickel,[0,-.105,-.025],[0,-.197,.18],.024);
    });
    assembly(arm,"destroyer-pair",a=>{
      a.hinge([0,0,0],.091,.152);
      a.box(f.umber,[0,0,.137],[.135,.202,.221],.037);
      for(const y of [-.059,.059]){
        a.link(f.black,[0,y,.045],[0,y,.657],.037,.025);
        a.link(f.iron,[0,y,.247],[0,y,.413],.054,.044);
        for(let i=0;i<4;i++) a.link(f.black,[0,y,.27+i*.031],[0,y,.282+i*.031],.055-i*.002);
        a.link(f.iron,[0,y,.589],[0,y,.675],.035,.041);
        a.link(f.gasket,[0,y,.675],[0,y,.678],.028);
      }
    });
    return {shoulder,arm,muzzle:joint(arm,0,.059,.683)};
  });
  const meshes: THREE.Mesh[] = [];
  root.traverse(o=>{if(o instanceof THREE.Mesh) meshes.push(o);});
  const {mesh:shield,uniforms:shieldUniforms} = buildDeflectorShield(1.13,.91);
  root.add(shield);
  let spin = 0, barrel = 0;
  const recoil = [0,0];
  return {
    root,head,meshes,muzzle:arms[0].muzzle,alternateMuzzle:arms[1].muzzle,
    height:1.83,hipHeight:.628,shield,shieldUniforms,
    animate(p) {
      const fold = THREE.MathUtils.smoothstep(p.fold ?? 0,0,1);
      const gait = (1-fold)*p.stride;
      if(fold>.99) spin = (spin+p.stride*3*p.delta/.65)%(Math.PI*2);
      else spin = Math.atan2(Math.sin(spin),Math.cos(spin))*Math.max(0,1-p.delta*16);
      wheel.rotation.x = spin;
      wheel.position.y = 1.17-.51*fold + .024*gait*Math.abs(Math.sin(p.phase));
      arch.rotation.x = (1-fold)*(p.aimPitch*.22-p.flinch*.13);
      head.rotation.x = (1-fold)*(p.aimPitch*.72 + Math.sin(p.time*2)*.044) + fold*.73;
      legs.forEach(({hip,knee,pivot,yaw},i)=>{
        const step = p.phase + i*Math.PI*2/3;
        pivot.rotation.y = yaw*(1-fold) + (i===2 ? 0 : Math.sign(yaw)*.31)*fold;
        hip.rotation.x = -.47*fold - .19*Math.max(0,Math.sin(step))*gait;
        knee.rotation.x = -2.01*fold + .26*Math.cos(step)*gait;
      });
      if(p.firing) { recoil[barrel] = .077; barrel = 1-barrel; }
      arms.forEach(({arm,shoulder},i)=>{
        recoil[i] *= Math.exp(-p.delta*10);
        shoulder.position.x = (i ? 1 : -1)*(.384-.161*fold);
        shoulder.rotation.x = -.32*fold;
        arm.rotation.x = (1-fold)*p.aimPitch*.78 - 2.48*fold;
        arm.position.z = .207-recoil[i];
      });
    },
    animateDeath() {}, pieces:()=>meshes.slice(),
  };
}
