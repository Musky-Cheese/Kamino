import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { grimeTextures } from "./textures";
import { buildModelRig, solveTwoBone } from "./characters";
import { assembly, finishes as metal } from "./armor";
import { buildDroideka } from "./droideka";
import { specialist } from "./specialists";
import { taperedBox } from "./vehicles";

export type ActorKind = "b1" | "b1_sniper" | "b2" | "aqua" | "droideka" | "bx_commando" | "b2_boss" | "clone";

/** What the AI tells a rig each frame. */
export type Pose = {
  delta: number;
  time: number;
  /** Distance-driven gait phase. */
  phase: number;
  /** Ground speed relative to a brisk walk (0 = standing, ~1.3 = running). */
  stride: number;
  /** Droideka deployment, from standing (0) to fully folded (1). */
  fold?: number;
  /** Unit travel direction relative to the facing of the rig. */
  side?: number;
  forward?: number;
  /** Radians; negative aims up. */
  aimPitch: number;
  crouch: number;
  /** 1 on the frame a hit lands, decaying to 0. */
  flinch: number;
  firing: boolean;
  /** Player's off-hand target in world space. */
  throwing?: { wrist: THREE.Vector3; reach: number; windup: number; swing: number } | null;
};

export type ShieldUniforms = {
  uTime: THREE.IUniform<number>;
  uHit: THREE.IUniform<number>;
  uStrength: THREE.IUniform<number>;
  uImpact: THREE.IUniform<THREE.Vector3>;
};

/** A character the battle can drive: procedural primitives or a loaded, animated model. */
export type Rig = {
  root: THREE.Group;
  /** Subtree whose meshes count as head hits. */
  head: THREE.Object3D;
  leftHand?: THREE.Object3D;
  muzzle: THREE.Object3D;
  alternateMuzzle?: THREE.Object3D;
  /** Optional wrist-rocket launcher muzzle on the B2-HA Siege Boss. */
  rocketMuzzle?: THREE.Object3D;
  /** Optional Fresnel deflector shield sphere (Droideka, Phase 2 Boss). */
  shield?: THREE.Mesh;
  shieldUniforms?: ShieldUniforms;
  /** Optional sniper targeting laser beam (B1 Marksman). */
  laserSight?: THREE.Mesh;
  /** Meshes bolts and the player's shots are tested against (may be invisible proxies). */
  meshes: THREE.Mesh[];
  hipHeight: number;
  height: number;
  animate(pose: Pose): void;
  /** Fall for actors that stay on the field (clones); `t` is seconds since death. */
  animateDeath(t: number, delta: number): void;
  /** Visible pieces for the droid shatter effect (detached from the rig by the caller). */
  pieces(): THREE.Mesh[];
};

type ProceduralRig = {
  root: THREE.Group;
  pelvis: THREE.Group;
  spine: THREE.Group;
  head: THREE.Group;
  hips: [THREE.Group, THREE.Group];
  knees: [THREE.Group, THREE.Group];
  shoulders: [THREE.Group, THREE.Group];
  elbows: [THREE.Group, THREE.Group];
  muzzle: THREE.Object3D;
  rocketMuzzle?: THREE.Object3D;
  shield?: THREE.Mesh;
  shieldUniforms?: ShieldUniforms;
  laserSight?: THREE.Mesh;
  meshes: THREE.Mesh[];
  hipHeight: number;
  height: number;
  armPose: { shoulder: [THREE.Quaternion, THREE.Quaternion]; elbow: [THREE.Quaternion, THREE.Quaternion] };
};

type Palette = {
  b1: THREE.MeshStandardMaterial; b1Dark: THREE.MeshStandardMaterial; b1Eye: THREE.MeshStandardMaterial;
  marksman: THREE.MeshStandardMaterial;
  b2: THREE.MeshStandardMaterial; b2Dark: THREE.MeshStandardMaterial; b2Eye: THREE.MeshStandardMaterial;
  bossPlate: THREE.MeshStandardMaterial; bossTrim: THREE.MeshStandardMaterial; bossVent: THREE.MeshStandardMaterial;
  armor: THREE.MeshStandardMaterial; suit: THREE.MeshStandardMaterial; visor: THREE.MeshStandardMaterial;
  gun: THREE.MeshStandardMaterial; gunLight: THREE.MeshStandardMaterial;
  ranks: THREE.MeshStandardMaterial[];
};

let palette: Palette | null = null;

export function materials(): Palette {
  if (palette) return palette;
  const tan = grimeTextures(301, [196, 174, 128], 1.3);
  const steel = grimeTextures(317, [104, 116, 132], 1);
  const white = grimeTextures(331, [226, 230, 228], .3);
  palette = {
    b1: new THREE.MeshStandardMaterial({ ...tan, metalness: .45, roughness: 1 }),
    b1Dark: new THREE.MeshStandardMaterial({ color: 0x4b4438, metalness: .75, roughness: .45 }),
    b1Eye: new THREE.MeshStandardMaterial({ color: 0x0a0806, metalness: .9, roughness: .15 }),
    marksman: new THREE.MeshStandardMaterial({ color: 0xb4a17b, metalness: .35, roughness: .52 }),
    b2: new THREE.MeshStandardMaterial({ ...steel, metalness: .75, roughness: 1 }),
    b2Dark: new THREE.MeshStandardMaterial({ color: 0x23272d, metalness: .8, roughness: .4 }),
    b2Eye: new THREE.MeshStandardMaterial({ color: 0x150404, emissive: 0xff2a10, emissiveIntensity: 2.5 }),
    bossPlate: new THREE.MeshStandardMaterial({ ...steel, color: 0x555e6a, metalness: .85, roughness: .52 }),
    bossTrim: new THREE.MeshStandardMaterial({ color: 0x626975, metalness: .5, roughness: .4 }),
    bossVent: new THREE.MeshStandardMaterial({ color: 0x220804, emissive: 0xff4312, emissiveIntensity: 1.1 }),
    armor: new THREE.MeshStandardMaterial({ ...white, metalness: .15, roughness: 1, envMapIntensity: 1.2 }),
    suit: new THREE.MeshStandardMaterial({ color: 0x15181c, metalness: .1, roughness: .8 }),
    visor: new THREE.MeshStandardMaterial({ color: 0x06080a, metalness: .9, roughness: .08 }),
    gun: new THREE.MeshStandardMaterial({ color: 0x1d2125, metalness: .85, roughness: .38 }),
    gunLight: new THREE.MeshStandardMaterial({ color: 0x1d2125, emissive: 0x4fc8ff, emissiveIntensity: .7 }),
    ranks: [0x2b5aa8, 0xb83a28, 0x4f7f3a].map((color) => new THREE.MeshStandardMaterial({ color, metalness: .2, roughness: .5 })),
  };
  return palette;
}

/** Fresnel edge and impact wave on the deflector shield sphere for Droidekas and Phase 2 Boss. */
export function buildDeflectorShield(radius: number, yCenter: number): { mesh: THREE.Mesh; uniforms: ShieldUniforms } {
  const uniforms: ShieldUniforms = {
    uTime: { value: 0 },
    uHit: { value: 0 },
    uStrength: { value: 1 },
    uImpact: { value: new THREE.Vector3(0,0,1) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNormal = normalize(mat3(modelMatrix) * normal);
        vView = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uHit, uStrength;
      uniform vec3 uImpact;
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vLocal;
      void main() {
        float ndv = abs(dot(normalize(vNormal), normalize(vView)));
        float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), 2.3);
        float d = distance(normalize(vLocal), uImpact);
        float ring = exp(-65. * pow(abs(d - (1.-uHit)*1.55),2.)) * uHit;
        float hit = uHit * exp(-4. * d*d) + ring;
        float drift = .89 + .11*sin(vLocal.y*31. - uTime*4.);
        vec3 tint = mix(vec3(.85,.23,.07), vec3(.18,.55,1.), smoothstep(.03,.4,uStrength));
        gl_FragColor = vec4(tint + hit*vec3(1.,1.6,2.), (.027 + .46*fresnel)*drift + hit*.7);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 32), material);
  mesh.position.set(0, yCenter, 0);
  mesh.renderOrder = 8;
  return { mesh, uniforms };
}

class RigBuilder {
  readonly meshes: THREE.Mesh[] = [];

  part(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    geometry.computeBoundingSphere();
    mesh.castShadow = (geometry.boundingSphere?.radius ?? 0) > .12;
    mesh.receiveShadow = true;
    parent.add(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  joint(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
    const group = new THREE.Group();
    group.position.set(x, y, z);
    parent.add(group);
    return group;
  }
}

const cyl = (r0: number, r1: number, h: number, seg = 10) => new THREE.CylinderGeometry(r0, r1, h, seg);

/** Shared E-5 silhouette, with the longer E-5s profile for marksmen. */
export function buildE5(sniper = false): { group: THREE.Group; muzzle: THREE.Object3D; meshes: THREE.Mesh[] } {
  const group = new THREE.Group();
  const length = sniper ? .93 : .56;
  const mesh = assembly(group, sniper ? "e5s" : "e5", a => {
    a.box(metal.black, [0,0,0], [.055,.072,.4]);
    a.box(metal.iron, [0,.013,-.24], [.048,.054,.16]);
    a.box(metal.black, [0,-.067,-.067], [.037,.12,.054], .008, [.32,0,0]);
    a.link(metal.iron, [0,.012,.18], [0,.012,length], .021,.014);
    a.link(metal.black, [0,.012,.15], [0,.012,.33], .034);
    for (let z = .19; z < .32; z += .024) a.link(metal.iron, [0,.012,z], [0,.012,z+.008], .036);
    a.link(metal.black, [0,.012,length-.075], [0,.012,length], .023,.029);
    a.link(metal.gasket, [0,.012,length], [0,.012,length+.002], .018);
    if (sniper) {
      a.box(metal.gunmetal, [0,.046,.01], [.026,.034,.16]);
      a.link(metal.black, [0,.08,-.16], [0,.08,.18], .026);
      a.link(metal.iron, [0,.08,.12], [0,.08,.21], .029,.04);
      a.link(metal.red, [0,.08,.21], [0,.08,.211], .024);
    }
  });
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, .012, length + .01);
  group.add(muzzle);
  return { group, muzzle, meshes: [mesh] };
}

export function targetingBeam(muzzle: THREE.Object3D): THREE.Mesh {
  const beam = new THREE.Mesh(beamShape, beamMaterial);
  beam.visible = false;
  muzzle.add(beam);
  return beam;
}

const beamShape = new THREE.CylinderGeometry(.005, .005, 1, 6).rotateX(Math.PI / 2).translate(0, 0, .5);
const beamMaterial = new THREE.MeshBasicMaterial({
  color: new THREE.Color(4, .12, .04), transparent: true, opacity: .55,
  blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
});

/** DC-15A blaster rifle, barrel along +Z. */
export function buildDC15(): { group: THREE.Group; muzzle: THREE.Object3D; meshes: THREE.Mesh[] } {
  const p = materials();
  const b = new RigBuilder();
  const gun = new THREE.Group();
  b.part(gun, new THREE.BoxGeometry(.06, .08, .5), p.gun, 0, 0, 0);
  b.part(gun, cyl(.022, .022, .5, 10), p.gun, 0, .01, .48, Math.PI / 2);
  b.part(gun, new THREE.BoxGeometry(.04, .12, .05), p.gun, 0, -.08, -.08, .3);
  b.part(gun, cyl(.016, .016, .12), p.gunLight, 0, .065, .02, Math.PI / 2);
  b.part(gun, new THREE.BoxGeometry(.03, .04, .22), p.gun, 0, -.01, -.33);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, .01, .75);
  gun.add(muzzle);
  return { group: gun, muzzle, meshes: b.meshes };
}

/** B1 battle droid (or field-equipped B1 Marksman with E-5s sniper rifle & laser sight). ~1.92 m. */
function buildB1(sniper = false): ProceduralRig {
  const p = materials();
  const b = new RigBuilder();
  const root = new THREE.Group();
  const hipHeight = .98;
  const accent = sniper ? p.marksman : p.b1;
  const pelvis = b.joint(root, 0, hipHeight, 0);
  b.part(pelvis, new RoundedBoxGeometry(.22, .12, .15, 1, .03), p.b1Dark, 0, 0, 0);
  const hips: THREE.Group[] = [], knees: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const hip = b.joint(pelvis, s * .1, -.03, 0);
    b.part(hip, new THREE.SphereGeometry(.045, 8, 6), p.b1Dark, 0, 0, 0);
    b.part(hip, cyl(.038, .032, .44, 8), p.b1, 0, -.22, 0);
    const knee = b.joint(hip, 0, -.45, 0);
    b.part(knee, new THREE.SphereGeometry(.045, 8, 6), p.b1Dark, 0, 0, 0);
    b.part(knee, taperedBox(.07, .44, .08, .7, 1), p.b1, 0, -.23, -.01);
    b.part(knee, new RoundedBoxGeometry(.1, .055, .25, 1, .02), p.b1, 0, -.475, .05);
    hips.push(hip); knees.push(knee);
  }
  const spine = b.joint(pelvis, 0, .06, 0);
  b.part(spine, cyl(.028, .032, .28, 8), p.b1Dark, 0, .14, -.02);
  b.part(spine, taperedBox(.36, .3, .2, .82, .9, 1, 1), accent, 0, .4, 0, -.12);
  b.part(spine, new RoundedBoxGeometry(.26, .26, .12, 1, .03), p.b1Dark, 0, .4, -.15);
  if (sniper) {
    // Tall comms/targeting mast on sniper pack
    b.part(spine, cyl(.01, .01, .55, 6), p.b1Dark, .09, .75, -.18);
  }
  b.part(spine, cyl(.018, .02, .2, 6), p.b1Dark, 0, .62, .02, .35);
  const head = b.joint(spine, 0, .7, .06);
  b.part(head, cyl(.05, .062, .32, 10), p.b1, 0, .02, .1, Math.PI / 2 + .25);
  b.part(head, new THREE.SphereGeometry(.072, 10, 8), accent, 0, .045, -.06).scale.set(1, .9, 1.2);
  for (const s of [-1, 1]) b.part(head, new THREE.CylinderGeometry(.022, .022, .02, 10), sniper ? p.b2Eye : p.b1Eye, s * .056, .03, .03, 0, 0, Math.PI / 2);
  b.part(head, new THREE.BoxGeometry(.05, .02, .05), p.b1Dark, 0, -.025, .24);
  const shoulders: THREE.Group[] = [], elbows: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const shoulder = b.joint(spine, s * .2, .5, 0);
    b.part(shoulder, new THREE.SphereGeometry(.055, 8, 6), sniper ? p.marksman : p.b1Dark, 0, 0, 0);
    b.part(shoulder, cyl(.028, .026, .28, 8), p.b1, 0, -.14, 0);
    const elbow = b.joint(shoulder, 0, -.29, 0);
    b.part(elbow, cyl(.026, .022, .27, 8), p.b1, 0, -.135, 0);
    b.part(elbow, new THREE.BoxGeometry(.05, .08, .04), p.b1Dark, 0, -.3, 0);
    shoulders.push(shoulder); elbows.push(elbow);
  }
  const { group, meshes, muzzle } = buildE5(sniper);
  group.position.set(.05, .3, .26);
  spine.add(group);
  b.meshes.push(...meshes);
  const laserSight = sniper ? targetingBeam(muzzle) : undefined;

  root.scale.setScalar(1.02);
  return {
    root, pelvis, spine, head, hips: hips as [THREE.Group, THREE.Group], knees: knees as [THREE.Group, THREE.Group],
    shoulders: shoulders as [THREE.Group, THREE.Group], elbows: elbows as [THREE.Group, THREE.Group], muzzle, laserSight, meshes: b.meshes,
    hipHeight, height: 1.92,
    armPose: armPose(shoulders, [new THREE.Vector3(.04, .3, .44), new THREE.Vector3(.05, .24, .22)], .29, .31),
  };
}

/** B2 super battle droid (standard) OR B2-HA Heavy Assault Commander Boss for the Cloning Hall. */
function buildB2(isBoss = false): ProceduralRig {
  const p = materials();
  const b = new RigBuilder();
  const root = new THREE.Group();
  const hipHeight = .96;
  const mainMat = isBoss ? p.bossPlate : p.b2;
  const accentMat = isBoss ? p.bossTrim : p.b2Dark;
  const pelvis = b.joint(root, 0, hipHeight, 0);
  b.part(pelvis, new RoundedBoxGeometry(.38, .2, .28, 2, .06), p.b2Dark, 0, 0, 0);
  const hips: THREE.Group[] = [], knees: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const hip = b.joint(pelvis, s * .17, -.05, 0);
    b.part(hip, cyl(.1, .085, .44, 10), mainMat, 0, -.22, .02);
    const knee = b.joint(hip, 0, -.44, .02);
    b.part(knee, new THREE.SphereGeometry(.09, 10, 8), accentMat, 0, 0, 0);
    b.part(knee, taperedBox(.15, .44, .16, .8, 1), mainMat, 0, -.23, -.03);
    b.part(knee, new RoundedBoxGeometry(.2, .1, .34, 2, .04), p.b2Dark, 0, -.46, .06);
    hips.push(hip); knees.push(knee);
  }
  const spine = b.joint(pelvis, 0, .08, 0);
  b.part(spine, cyl(.09, .12, .22, 10), p.b2Dark, 0, .1, 0);
  b.part(spine, new RoundedBoxGeometry(.66, .58, .48, 3, .14), mainMat, 0, .5, .04, .18);
  b.part(spine, new RoundedBoxGeometry(.48, .2, .3, 2, .06), accentMat, 0, .3, .1, .3);
  if (isBoss) {
    // Reinforced pauldrons and cooling vents
    b.part(spine, new RoundedBoxGeometry(.74, .22, .52, 2, .08), accentMat, 0, .74, .02, .1);
    b.part(spine, new RoundedBoxGeometry(.44, .44, .26, 2, .06), p.b2Dark, 0, .54, -.26);
    for (const s of [-1, 1]) {
      b.part(spine, new THREE.BoxGeometry(.09, .22, .05), p.bossVent, s * .18, .54, .28);
      b.part(spine, new THREE.BoxGeometry(.08, .26, .06), p.bossVent, s * .13, .58, -.38);
    }
  }
  const head = b.joint(spine, 0, .77, .14);
  b.part(head, new RoundedBoxGeometry(isBoss ? .22 : .18, isBoss ? .15 : .12, .18, 2, .04), isBoss ? accentMat : mainMat, 0, 0, 0);
  b.part(head, new THREE.BoxGeometry(isBoss ? .15 : .12, .03, .02), p.b2Eye, 0, .01, .092);
  const shoulders: THREE.Group[] = [], elbows: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const shoulder = b.joint(spine, s * .42, .62, .02);
    b.part(shoulder, new THREE.SphereGeometry(isBoss ? .13 : .1, 10, 8), accentMat, 0, 0, 0);
    b.part(shoulder, cyl(.08, .072, .3, 10), mainMat, 0, -.16, 0);
    const elbow = b.joint(shoulder, 0, -.32, 0);
    b.part(elbow, taperedBox(.18, .38, .18, 1, 1, .9, .9), mainMat, 0, -.2, 0);
    b.part(elbow, new THREE.BoxGeometry(.1, .1, isBoss ? .38 : .3), p.b2Dark, 0, -.36, .12, Math.PI / 2);
    if (isBoss && s > 0) {
      // Heavy Concussion Wrist-Rocket Pod on left arm
      b.part(elbow, new RoundedBoxGeometry(.18, .24, .34, 2, .04), accentMat, -.04, -.28, .08);
      for (const ox of [-.045, .045]) {
        b.part(elbow, cyl(.028, .028, .1, 8), p.bossVent, -.04 + ox, -.28, .26, Math.PI / 2);
      }
    }
    shoulders.push(shoulder); elbows.push(elbow);
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, -.52, .14);
  elbows[0].add(muzzle);

  let rocketMuzzle: THREE.Object3D | undefined;
  let shield: THREE.Mesh | undefined;
  let shieldUniforms: ShieldUniforms | undefined;
  if (isBoss) {
    rocketMuzzle = new THREE.Object3D();
    rocketMuzzle.position.set(-.04, -.28, .34);
    elbows[1].add(rocketMuzzle);
    const built = buildDeflectorShield(1.28, .96);
    shield = built.mesh;
    shieldUniforms = built.uniforms;
    shield.visible = false; // Activates in Phase 2!
    root.add(shield);
  }

  root.scale.setScalar(1.01);
  return {
    root, pelvis, spine, head, hips: hips as [THREE.Group, THREE.Group], knees: knees as [THREE.Group, THREE.Group],
    shoulders: shoulders as [THREE.Group, THREE.Group], elbows: elbows as [THREE.Group, THREE.Group],
    muzzle, rocketMuzzle, shield, shieldUniforms, meshes: b.meshes,
    hipHeight, height: 1.91,
    armPose: armPose(shoulders, [new THREE.Vector3(-.3, .42, .5), new THREE.Vector3(.3, .42, .5)], .32, .42),
  };
}

/** Phase I clone trooper with DC-15A. ~1.83 m. */
function buildClone(rank: number): ProceduralRig {
  const p = materials();
  const b = new RigBuilder();
  const root = new THREE.Group();
  const hipHeight = .95;
  const accent = rank >= 0 ? p.ranks[rank % p.ranks.length] : null;
  const pelvis = b.joint(root, 0, hipHeight, 0);
  b.part(pelvis, new RoundedBoxGeometry(.36, .13, .24, 2, .04), p.suit, 0, 0, 0);
  b.part(pelvis, new RoundedBoxGeometry(.15, .14, .05, 1, .02), p.armor, 0, -.05, .12);
  b.part(pelvis, new RoundedBoxGeometry(.38, .065, .25, 1, .02), p.gun, 0, .04, 0);
  for (const x of [-.13, -.05, .05, .13]) b.part(pelvis, new RoundedBoxGeometry(.06, .07, .04, 1, .012), p.armor, x, .04, -.13);
  b.part(pelvis, new RoundedBoxGeometry(.07, .05, .02, 1, .01), p.armor, 0, .045, .128);
  const hips: THREE.Group[] = [], knees: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const hip = b.joint(pelvis, s * .1, -.04, 0);
    b.part(hip, cyl(.068, .06, .43, 10), p.suit, 0, -.22, 0);
    b.part(hip, new RoundedBoxGeometry(.14, .3, .15, 2, .04), p.armor, 0, -.2, .015);
    const knee = b.joint(hip, 0, -.44, 0);
    b.part(knee, new RoundedBoxGeometry(.1, .08, .06, 1, .02), p.armor, 0, 0, .06);
    b.part(knee, cyl(.06, .052, .42, 10), p.suit, 0, -.21, 0);
    b.part(knee, new RoundedBoxGeometry(.13, .3, .14, 2, .04), p.armor, 0, -.22, .01);
    b.part(knee, new RoundedBoxGeometry(.12, .09, .27, 2, .03), p.armor, 0, -.465, .045);
    hips.push(hip); knees.push(knee);
  }
  const spine = b.joint(pelvis, 0, .06, 0);
  b.part(spine, new RoundedBoxGeometry(.32, .2, .2, 2, .05), p.suit, 0, .13, 0);
  b.part(spine, new RoundedBoxGeometry(.28, .12, .05, 1, .02), p.armor, 0, .14, .1);
  b.part(spine, new RoundedBoxGeometry(.44, .34, .26, 3, .08), p.armor, 0, .38, 0);
  b.part(spine, new RoundedBoxGeometry(.32, .3, .14, 2, .04), p.armor, 0, .37, -.15);
  if (accent) b.part(spine, new THREE.BoxGeometry(.2, .05, .02), accent, .08, .46, .13);
  b.part(spine, cyl(.06, .07, .08, 10), p.suit, 0, .58, 0);
  const head = b.joint(spine, 0, .7, .0);
  const dome = [[.128, -.12], [.138, -.06], [.144, .0], [.142, .06], [.128, .11], [.1, .15], [.062, .175], [.022, .186], [0, .188]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const helmet = b.part(head, new THREE.LatheGeometry(dome, 20), p.armor, 0, .02, 0);
  helmet.scale.set(1, 1, 1.12);
  b.part(head, new RoundedBoxGeometry(.205, .19, .06, 2, .025), p.armor, 0, -.035, .118);
  b.part(head, new RoundedBoxGeometry(.21, .025, .04, 1, .01), p.armor, 0, .062, .14);
  b.part(head, new THREE.BoxGeometry(.172, .036, .02), p.visor, 0, .028, .15);
  b.part(head, new THREE.BoxGeometry(.044, .1, .02), p.visor, 0, -.035, .15);
  for (const x of [-.03, -.01, .01, .03]) b.part(head, new THREE.BoxGeometry(.008, .03, .012), p.visor, x, -.105, .145);
  b.part(head, new THREE.BoxGeometry(.012, .055, .22), accent ?? p.armor, 0, .205, -.005);
  for (const s of [-1, 1]) {
    b.part(head, cyl(.034, .034, .02, 12), p.armor, s * .148, .0, -.01, 0, 0, Math.PI / 2);
    b.part(head, new RoundedBoxGeometry(.04, .1, .1, 1, .015), p.armor, s * .115, -.085, .07, 0, s * .35, 0);
  }
  const shoulders: THREE.Group[] = [], elbows: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const shoulder = b.joint(spine, s * .26, .5, 0);
    const pauldron = b.part(shoulder, new THREE.SphereGeometry(.09, 12, 8, 0, Math.PI * 2, 0, Math.PI * .55), accent && s > 0 ? accent : p.armor, 0, .01, 0);
    pauldron.scale.set(1.1, .9, 1.15);
    b.part(shoulder, cyl(.052, .048, .28, 10), p.suit, 0, -.14, 0);
    b.part(shoulder, new RoundedBoxGeometry(.11, .2, .11, 1, .03), p.armor, 0, -.13, 0);
    const elbow = b.joint(shoulder, 0, -.29, 0);
    b.part(elbow, cyl(.047, .04, .26, 10), p.armor, 0, -.13, 0);
    b.part(elbow, new RoundedBoxGeometry(.07, .09, .08, 1, .02), p.suit, 0, -.3, 0);
    shoulders.push(shoulder); elbows.push(elbow);
  }
  const gun = b.joint(spine, .08, .3, .24);
  b.part(gun, new THREE.BoxGeometry(.06, .08, .5), p.gun, 0, 0, 0);
  b.part(gun, cyl(.022, .022, .5, 10), p.gun, 0, .01, .48, Math.PI / 2);
  b.part(gun, new THREE.BoxGeometry(.04, .12, .05), p.gun, 0, -.08, -.08, .3);
  b.part(gun, cyl(.016, .016, .12), p.gunLight, 0, .065, .02, Math.PI / 2);
  b.part(gun, new THREE.BoxGeometry(.03, .04, .22), p.gun, 0, -.01, -.33);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, .01, .75);
  gun.add(muzzle);
  return {
    root, pelvis, spine, head, hips: hips as [THREE.Group, THREE.Group], knees: knees as [THREE.Group, THREE.Group],
    shoulders: shoulders as [THREE.Group, THREE.Group], elbows: elbows as [THREE.Group, THREE.Group], muzzle, meshes: b.meshes,
    hipHeight, height: 1.83,
    armPose: armPose(shoulders, [new THREE.Vector3(.07, .29, .42), new THREE.Vector3(.08, .23, .17)], .29, .32),
  };
}

/** A loaded model when available, otherwise our detailed Star Wars procedural rig. */
export function buildRig(kind: ActorKind, variant = 0): Rig {
  if (kind === "droideka") return buildDroideka();
  const model = buildModelRig(kind);
  if (model) return model;
  switch (kind) {
    case "b1": return procedural(buildB1(false));
    case "b1_sniper": return procedural(buildB1(true));
    case "b2": return procedural(buildB2(false));
    case "b2_boss": return procedural(buildB2(true));
    case "aqua": return specialist(true);
    case "bx_commando": return specialist(false);
    case "clone": return procedural(buildClone(variant), true);
  }
}

function procedural(rig: ProceduralRig, clone = false): Rig {
  const leftHand = clone ? new THREE.Object3D() : undefined;
  if (leftHand) {
    leftHand.position.y = -.3;
    rig.elbows[1].add(leftHand);
  }
  return {
    root: rig.root,
    head: rig.head,
    leftHand,
    muzzle: rig.muzzle,
    rocketMuzzle: rig.rocketMuzzle,
    shield: rig.shield,
    shieldUniforms: rig.shieldUniforms,
    laserSight: rig.laserSight,
    meshes: rig.meshes,
    hipHeight: rig.hipHeight,
    height: rig.height,
    animate: (pose) => {
      animateProcedural(rig, pose.phase, pose.stride, pose.aimPitch - pose.flinch * .35, pose.time, pose.crouch);
      if (leftHand && pose.throwing) {
        const { wrist, reach, windup } = pose.throwing;
        const target = leftHand.getWorldPosition(new THREE.Vector3()).lerp(wrist, reach);
        const pole = new THREE.Vector3(.7, -1 + windup, -.35).applyQuaternion(rig.root.quaternion);
        solveTwoBone(rig.shoulders[1], rig.elbows[1], leftHand, target, pole);
      }
    },
    animateDeath: (t) => {
      const k = Math.min(1, t / .55);
      rig.root.rotation.x = -k * k * Math.PI / 2 * .96;
      rig.pelvis.position.y = rig.hipHeight * (1 - k * .75);
    },
    pieces: () => rig.meshes.slice(),
  };
}

/** Procedural animation: walk cycle blended with an aiming upper body. */
function animateProcedural(rig: ProceduralRig, phase: number, stride: number, aimPitch: number, time: number, crouch = 0): void {
  const swing = Math.sin(phase) * .55 * stride;
  rig.hips[0].rotation.x = swing - crouch * .9;
  rig.hips[1].rotation.x = -swing - crouch * .9;
  rig.knees[0].rotation.x = Math.max(0, Math.sin(phase + 1.4)) * .9 * stride + crouch * 1.6;
  rig.knees[1].rotation.x = Math.max(0, Math.sin(phase + Math.PI + 1.4)) * .9 * stride + crouch * 1.6;
  rig.pelvis.position.y = rig.hipHeight - Math.abs(Math.cos(phase)) * .035 * stride - crouch * .32;
  rig.pelvis.rotation.y = Math.sin(phase) * .08 * stride;
  rig.spine.rotation.y = -rig.pelvis.rotation.y;
  rig.spine.rotation.x = THREE.MathUtils.clamp(aimPitch, -.6, .6) + stride * .08 + crouch * .25;
  rig.head.rotation.x = Math.sin(time * .7) * .03;
  for (let i = 0; i < 2; i++) {
    rig.shoulders[i].quaternion.copy(rig.armPose.shoulder[i]);
    rig.elbows[i].quaternion.copy(rig.armPose.elbow[i]);
  }
}

const DOWN = new THREE.Vector3(0, -1, 0);

function armPose(shoulders: THREE.Group[], targets: [THREE.Vector3, THREE.Vector3], upper: number, lower: number): ProceduralRig["armPose"] {
  const shoulderQ: THREE.Quaternion[] = [], elbowQ: THREE.Quaternion[] = [];
  shoulders.forEach((shoulder, i) => {
    const side = i === 0 ? -1 : 1;
    const origin = shoulder.position;
    const toTarget = targets[i].clone().sub(origin);
    const distance = Math.min(toTarget.length(), (upper + lower) * .995);
    const dir = toTarget.normalize();
    const cosA = THREE.MathUtils.clamp((upper * upper + distance * distance - lower * lower) / (2 * upper * distance), -1, 1);
    const pole = new THREE.Vector3(side * .7, -1, -.35);
    const poleDir = pole.sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
    const upperDir = dir.clone().multiplyScalar(cosA).addScaledVector(poleDir, Math.sqrt(1 - cosA * cosA)).normalize();
    const elbow = origin.clone().addScaledVector(upperDir, upper);
    const hand = origin.clone().addScaledVector(dir, distance);
    const foreDir = hand.sub(elbow).normalize();
    const qs = new THREE.Quaternion().setFromUnitVectors(DOWN, upperDir);
    const foreLocal = foreDir.applyQuaternion(qs.clone().invert());
    shoulderQ.push(qs);
    elbowQ.push(new THREE.Quaternion().setFromUnitVectors(DOWN, foreLocal));
  });
  return { shoulder: shoulderQ as [THREE.Quaternion, THREE.Quaternion], elbow: elbowQ as [THREE.Quaternion, THREE.Quaternion] };
}
