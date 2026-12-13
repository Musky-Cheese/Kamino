import * as THREE from "three";
import { assembly, finishes as f, joint, type Assembly } from "./armor";
import { buildE5, type Pose, type Rig } from "./actors";

const sides = [-1, 1] as const;
const down = new THREE.Vector3(0, -1, 0);

function aquaTorso(a: Assembly): void {
  // Keel, recessed neck socket and ribbed shoulder cowls.
  a.shell(f.slate, [0,0,0], [[.09,.1,.1],[.29,.23,.2],[.57,.42,.24],[.76,.38,.23],[.85,.21,.17]]);
  a.shell(f.sea, [0,0,.015], [[.21,.14,.14],[.24,.18,.2],[.51,.37,.29],[.66,.395,.265],[.78,.31,.22],[.81,.22,.19]]);
  a.shell(f.slate, [0,0,.19], [[.26,.045,.025],[.5,.115,.13],[.65,.119,.105],[.72,.105,.063]]);
  a.link(f.black,[0,.77,.04],[0,.86,.04],.19,.17,20);
  for (let i=0;i<5;i++) a.box(f.gasket,[0,.44+i*.035,.316-Math.abs(i-2)*.006],[.139,.016,.018],.004);
  for (const s of sides) {
    a.oval(f.slate,[s*.375,.61,-.03],[.181,.215,.253]);
    for (let i=0;i<4;i++) {
      const x = .27 + i*.065;
      a.shell(i===3 ? f.slate : f.sea,[s*x,.62-i*i*.009,-.025],[
        [-.105,.043,.24],[.018,.056,.29],[.16,.055,.255],[.228,.042,.137],[.236,.035,.105],
      ],.78,[0,0,-s*.22]);
    }
    a.link(f.iron,[s*.17,.27,-.17],[s*.17,.74,-.28],.09,.126,18);
    a.link(f.black,[s*.17,.26,-.17],[s*.17,.32,-.183],.075,.085);
    a.cable(f.black,[[s*.14,.51,-.28],[s*.25,.32,-.244],[s*.09,.09,-.04]],.02);
    a.link(f.nickel,[s*.085,-.025,.057],[s*.156,.31,.128],.021);
    a.box(f.pearl,[s*.235,.564,.245],[.025,.172,.016],.005,[-.15,s*.5,-s*.42]);
  }
}

function aquaHead(a: Assembly): void {
  a.link(f.iron,[0,-.2,0],[0,.105,0],.088,.08);
  for(let i=0;i<4;i++) a.link(f.black,[0,-.08+i*.035,0],[0,-.06+i*.035,0],.1);
  a.shell(f.sea,[0,0,0],[[.005,.077,.085,.03],[.054,.129,.14,.03],[.18,.138,.16],[.266,.107,.126,-.035],[.303,.076,.08,-.049],[.31,.066,.067,-.05]],.48);
  a.shell(f.slate,[0,0,0],[[.045,.062,.122,.053],[.145,.105,.153,.035],[.215,.087,.126,.024],[.29,.038,.08,-.005]],.5);
  a.link(f.gasket,[0,.132,.145],[0,.132,.195],.082,.071,16);
  a.link(f.nickel,[0,.132,.193],[0,.132,.201],.062,.061,16);
  a.link(f.black,[0,.132,.2],[0,.132,.209],.053);
  a.oval(f.red,[0,.132,.207],[.036,.036,.013]);
  a.hinge([0,.117,-.03],.051,.295);
}

function bxTorso(a: Assembly): void {
  a.shell(f.black,[0,0,0],[[.08,.063,.06],[.24,.133,.091],[.46,.209,.124],[.563,.159,.112],[.588,.082,.073]]);
  a.shell(f.gunmetal,[0,0,.009],[[.194,.081,.084],[.25,.133,.112],[.41,.195,.144],[.494,.204,.13],[.54,.175,.112],[.562,.096,.079]],.66);
  a.shell(f.graphite,[0,0,.102],[[.266,.046,.018],[.405,.077,.057],[.515,.059,.032]],.42);
  for(let i=0;i<4;i++) a.box(f.gasket,[0,.359+i*.023,.159],[.084,.011,.012],.002);
  for(const s of sides) {
    a.link(f.nickel,[s*.07,-.018,.04],[s*.103,.285,.047],.012);
    a.cable(f.iron,[[s*.07,.015,-.04],[s*.1,.142,-.09],[s*.098,.25,-.063]],.015);
    a.oval(f.graphite,[s*.17,.467,-.016],[.083,.087,.126]);
    a.box(f.iron,[s*.136,.48,.115],[.064,.018,.016],.002,[0,s*.39,s*.12]);
  }
  // Slung scabbard and wrapped hilt.
  a.link(f.black,[-.202,-.053,-.132],[.135,.541,-.16],.036,.042,6);
  a.link(f.gunmetal,[.135,.541,-.16],[.223,.698,-.168],.022);
  for(let i=0;i<5;i++) a.link(f.black,[.142+i*.016,.553+i*.028,-.16],[.148+i*.016,.564+i*.028,-.16],.024);
  a.link(f.iron,[.064,.58,-.16],[.21,.5,-.16],.017);
  a.link(f.iron,[0,.54,0],[0,.744,.065],.043,.039);
}

function bxHead(a: Assembly): void {
  // Swept cranium, recessed binocular sockets and a tapered respirator.
  a.shell(f.graphite,[0,0,0],[[-.056,.058,.064,.032],[-.01,.088,.102,.012],[.075,.092,.136,-.018],[.126,.079,.111,-.04],[.159,.036,.06,-.057],[.162,.016,.038,-.059]],.8);
  a.shell(f.black,[0,0,0],[[-.114,.031,.045,.135],[-.092,.046,.071,.122],[.026,.077,.081,.066],[.072,.075,.063,.058]],.56);
  a.shell(f.gunmetal,[0,0,0],[[-.105,.027,.032,.164],[-.083,.041,.046,.157],[.02,.043,.036,.112],[.087,.033,.028,.086],[.133,.026,.042,.027]],.53);
  for(const s of sides) {
    a.oval(f.gasket,[s*.048,.036,.117],[.041,.034,.024],[0,s*.46,s*.24]);
    a.oval(f.white,[s*.048,.034,.134],[.028,.018,.011],[0,s*.46,s*.24]);
    a.link(f.gunmetal,[s*.068,.079,.104],[s*.026,.095,.109],.012);
    a.link(f.iron,[s*.075,.013,-.042],[s*.061,-.079,.11],.016,.01);
    a.box(f.gasket,[s*.016,-.077,.201],[.009,.032,.008],.002,[.34,0,0]);
  }
  a.hinge([0,.018,-.027],.039,.19);
}

function legs(pelvis: THREE.Group, aqua: boolean) {
  const size = aqua ? 1.45 : 1;
  const key = aqua ? "aq" : "bx";
  const plate = aqua ? f.sea : f.gunmetal;
  return sides.map(s => {
    const hip = joint(pelvis, s*.122*size, 0, 0);
    hip.scale.setScalar(size);
    const knee = joint(hip, 0,-.462,0);
    const ankle = joint(knee, 0,-.462,0);
    assembly(hip,key+"-thigh",a=>{
      a.hinge([0,0,0],.069,.112);
      a.link(f.iron,[0,0,0],[0,-.46,0],.042,.033);
      a.shell(plate,[0,0,0],[[-.353,.04,.044,.008],[-.28,.059,.068,.006],[-.123,.071,.093,-.012],[-.063,.059,.067],[-.041,.04,.047]]);
      a.link(f.nickel,[0,-.31,-.048],[0,-.429,-.031],.012);
      a.box(f.graphite,[0,-.198,.072],[.03,.132,.014],.005,[.073,0,0]);
    });
    assembly(knee,key+"-shin",a=>{
      a.hinge([0,0,0],.065,.132);
      a.link(f.iron,[0,0,0],[0,-.46,0],.038,.031);
      a.shell(plate,[0,0,0],[[-.423,.033,.038],[-.364,.037,.045],[-.159,.064,.091,-.02],[-.086,.064,.079,-.01],[-.052,.043,.05]]);
      a.shell(aqua ? f.slate : f.graphite,[0,0,.041],[[-.17,.019,.032],[-.044,.062,.046],[.028,.059,.042],[.055,.033,.02]]);
      if(aqua) a.shell(f.slate,[0,0,-.04],[[-.421,.017,.02],[-.29,.025,.099,-.033],[-.119,.032,.086],[.008,.012,.022]]);
      for(const x of [-.03,.03]) a.link(f.nickel,[x,-.351,-.03],[x,-.44,-.02],.008);
    });
    assembly(ankle,key+"-foot",a=>{
      a.hinge([0,0,0],.049,.095);
      a.shell(f.black,[0,0,0],[[-.082,.063,.122,.034],[-.062,.071,.127,.034],[-.008,.054,.066],[.014,.042,.044]]);
      for(const x of sides) a.shell(plate,[x*.038,0,0],[[-.079,.034,.085,.135],[-.053,.037,.089,.134],[-.018,.026,.062,.091]],.49);
      if(aqua) a.link(f.slate,[0,-.026,0],[0,-.061,-.141],.041,.017,6);
    });
    return {hip,knee,ankle,s};
  });
}

function arms(chest: THREE.Group, aqua: boolean): THREE.Object3D {
  const rifle = aqua ? null : buildE5();
  if (rifle) {
    rifle.group.position.set(-.065,.384,.272);
    chest.add(rifle.group);
  }
  let muzzle: THREE.Object3D | undefined = rifle?.muzzle;
  for (const s of sides) {
    const shoulder = joint(chest, s*(aqua ? .486 : .231), aqua ? .586 : .461, 0);
    const fore = joint(chest, 0,0,0);
    const end = new THREE.Vector3();
    if(aqua) {
      fore.position.set(s*.53,.163,s<0 ? .126 : -.063);
      end.set(s*.474,s<0 ? .19 : -.32,s<0 ? .651 : .11);
    } else {
      fore.position.set(s*.273,s<0 ? .209 : .256,s<0 ? .018 : .243);
      end.set(-.065,s<0 ? .324 : .351,s<0 ? .205 : .521);
    }
    const upper = fore.position.clone().sub(shoulder.position), lower = end.sub(fore.position);
    const len = upper.length(), reach = lower.length();
    shoulder.quaternion.setFromUnitVectors(down,upper.normalize());
    fore.quaternion.setFromUnitVectors(down,lower.normalize());
    const key = (aqua ? "aq" : "bx")+s;
    const plate = aqua ? f.sea : f.gunmetal;
    const r = aqua ? .102 : .062;
    assembly(shoulder,key+"-arm",a=>{
      a.oval(f.black,[0,0,0],[r,r,r]);
      a.link(f.iron,[0,0,0],[0,-len,0],r*.57,r*.5);
      a.shell(plate,[0,0,0],[[-len*.73,r*.62,r*.69],[-len*.43,r*.78,r*.83],[-.033,r*1.12,r*1.18],[.037,r*1.07,r*1.12],[r*1.02,r*.4,r*.42]]);
      a.link(f.nickel,[0,-len*.68,r*.45],[0,-len,.01],r*.19);
    });
    assembly(fore,key+"-forearm",a=>{
      a.hinge([0,0,0],r,r*2);
      a.link(f.iron,[0,0,0],[0,-reach,0],r*.5);
      a.shell(plate,[0,0,0],[[-reach*.87,r*.58,r*.62],[-reach*.43,r,r*1.06],[-reach*.19,r*.96,r*.94],[-reach*.09,r*.54,r*.68]]);
      if(aqua && s<0) {
        a.link(f.slate,[0,-.28,0],[0,-.566,0],.124,.098,16);
        for(let i=0;i<5;i++) a.link(f.iron,[0,-.44-i*.024,0],[0,-.45-i*.024,0],.113-i*.002);
        a.link(f.black,[0,-.54,0],[0,-.72,0],.068,.047);
        a.link(f.nickel,[0,-.69,0],[0,-.71,0],.052);
      } else {
        a.box(f.iron,[0,-reach,0],[r*1.44,r*1.49,r],.016);
        for (const x of [-.49,0,.49]) a.link(f.graphite,[x*r,-reach,0],[x*r,-reach-r*1.48,r*.53],r*.21,r*.15,6);
      }
    });
    if(aqua && s<0) muzzle = joint(fore,0,-.73,0);
  }
  return muzzle!;
}

export function specialist(aqua: boolean): Rig {
  const root = new THREE.Group();
  const scale = aqua ? 1.45 : 1;
  const hipHeight = .99 * scale;
  const pelvis = joint(root,0,hipHeight,0);
  const chest = joint(pelvis,0,.064*scale,0);
  const head = joint(chest,0,aqua ? .975 : .697,aqua ? .066 : .058);
  assembly(pelvis,aqua ? "aq-hips" : "bx-hips",a=>{
    a.shell(aqua ? f.slate : f.graphite,[0,0,0],[[-.114,.072,.072],[-.015,.161,.104],[.047,.157,.09],[.091,.078,.074]]);
    a.link(f.iron,[0,0,0],[0,.333,0],.075,.054);
    for(let i=0;i<4;i++) a.link(f.black,[0,.083+i*.045,0],[0,.117+i*.045,0],.081-i*.006);
  });
  assembly(chest,aqua ? "aq-hull" : "bx-hull",aqua ? aquaTorso : bxTorso);
  assembly(head,aqua ? "aq-head" : "bx-head",aqua ? aquaHead : bxHead);
  const limbs = legs(pelvis,aqua);
  const muzzle = arms(chest,aqua);
  const meshes: THREE.Mesh[] = [];
  root.traverse(o=>{ if(o instanceof THREE.Mesh) meshes.push(o); });
  const foot = new THREE.Vector3(), pole = new THREE.Vector3(), thigh = new THREE.Vector3();
  let recoil = 0;
  return {
    root, head, muzzle, height: aqua ? 2.83 : 1.91, hipHeight, meshes,
    pieces: () => meshes.slice(), animateDeath() {},
    animate(p: Pose) {
      const gait = Math.min(1,p.stride*1.5);
      const phase = p.phase;
      const dip = .042*gait + .027*Math.abs(Math.cos(phase))*gait + .298*p.crouch;
      pelvis.position.y = hipHeight - dip*scale;
      // Two equal-length links solve to a level foot. Steer steps into the
      // actual travel direction so a strafing commando doesn't run forwards.
      for(const {hip,knee,ankle,s} of limbs) {
        const sweep = s*Math.cos(phase)*.278*gait;
        const lift = Math.max(0,s*Math.sin(phase))*.132*gait;
        foot.set(sweep*(p.side ?? 0),.082 + lift - pelvis.position.y/scale,sweep*(p.forward ?? 1) - .042);
        const distance = Math.min(.924,foot.length());
        foot.normalize();
        pole.set(0,0,1).addScaledVector(foot,-foot.z).normalize();
        thigh.copy(foot).multiplyScalar(distance*.5).addScaledVector(pole,Math.sqrt(.462**2-distance**2*.25));
        hip.quaternion.setFromUnitVectors(down,thigh.clone().normalize());
        foot.multiplyScalar(distance).sub(thigh).normalize().applyQuaternion(knee.quaternion.copy(hip.quaternion).invert());
        knee.quaternion.setFromUnitVectors(down,foot);
        ankle.quaternion.copy(hip.quaternion).multiply(knee.quaternion).invert();
        ankle.rotateY(s*.115);
      }
      recoil = p.firing ? .052 : recoil * Math.exp(-p.delta*16);
      chest.rotation.x = THREE.MathUtils.clamp(p.aimPitch,-.48,.48) - recoil - p.flinch*.19 + (aqua ? .045 : .01);
      chest.rotation.z = Math.sin(phase)*gait*(aqua ? .035 : .062) - (p.side ?? 0)*gait*.11;
      head.rotation.y = Math.sin(p.time*1.9)*.063*(1-gait);
      head.rotation.x = p.flinch*.27;
      if(aqua) head.position.y = .975 - p.flinch*.147;
    },
  };
}
