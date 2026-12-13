import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { grimeTextures } from "./textures";
import { buildModelRig } from "./characters";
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
  /** Radians; negative aims up. */
  aimPitch: number;
  crouch: number;
  /** 1 on the frame a hit lands, decaying to 0. */
  flinch: number;
  firing: boolean;
};

export type ShieldUniforms = {
  uTime: THREE.IUniform<number>;
  uHit: THREE.IUniform<number>;
  uStrength: THREE.IUniform<number>;
};

/** A character the battle can drive: procedural primitives or a loaded, animated model. */
export type Rig = {
  root: THREE.Group;
  /** Subtree whose meshes count as head hits. */
  head: THREE.Object3D;
  muzzle: THREE.Object3D;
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
  b1Red: THREE.MeshStandardMaterial;
  b2: THREE.MeshStandardMaterial; b2Dark: THREE.MeshStandardMaterial; b2Eye: THREE.MeshStandardMaterial;
  bossPlate: THREE.MeshStandardMaterial; bossCrimson: THREE.MeshStandardMaterial; bossVent: THREE.MeshStandardMaterial;
  aquaWhite: THREE.MeshStandardMaterial; aquaSlate: THREE.MeshStandardMaterial; aquaVisor: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial; bronzeDark: THREE.MeshStandardMaterial; droidekaEye: THREE.MeshStandardMaterial;
  bxDark: THREE.MeshStandardMaterial; bxArmor: THREE.MeshStandardMaterial; bxEye: THREE.MeshStandardMaterial;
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
  const bronzeTex = grimeTextures(349, [132, 92, 54], 1.1);
  const aquaTex = grimeTextures(367, [198, 212, 218], .6);
  const bxTex = grimeTextures(383, [54, 58, 66], .9);
  palette = {
    b1: new THREE.MeshStandardMaterial({ ...tan, metalness: .45, roughness: 1 }),
    b1Dark: new THREE.MeshStandardMaterial({ color: 0x4b4438, metalness: .75, roughness: .45 }),
    b1Eye: new THREE.MeshStandardMaterial({ color: 0x0a0806, metalness: .9, roughness: .15 }),
    b1Red: new THREE.MeshStandardMaterial({ color: 0x9c261c, metalness: .35, roughness: .52 }),
    b2: new THREE.MeshStandardMaterial({ ...steel, metalness: .75, roughness: 1 }),
    b2Dark: new THREE.MeshStandardMaterial({ color: 0x23272d, metalness: .8, roughness: .4 }),
    b2Eye: new THREE.MeshStandardMaterial({ color: 0x150404, emissive: 0xff2a10, emissiveIntensity: 2.5 }),
    bossPlate: new THREE.MeshStandardMaterial({ ...steel, color: 0x555e6a, metalness: .85, roughness: .52 }),
    bossCrimson: new THREE.MeshStandardMaterial({ color: 0x8f1d18, metalness: .5, roughness: .4 }),
    bossVent: new THREE.MeshStandardMaterial({ color: 0x220804, emissive: 0xff5a18, emissiveIntensity: 3.4 }),
    aquaWhite: new THREE.MeshStandardMaterial({ ...aquaTex, metalness: .52, roughness: .62 }),
    aquaSlate: new THREE.MeshStandardMaterial({ color: 0x2e424e, metalness: .76, roughness: .36 }),
    aquaVisor: new THREE.MeshStandardMaterial({ color: 0x091a20, emissive: 0x45e5ff, emissiveIntensity: 2.6 }),
    bronze: new THREE.MeshStandardMaterial({ ...bronzeTex, metalness: .82, roughness: .55 }),
    bronzeDark: new THREE.MeshStandardMaterial({ color: 0x3b2c1e, metalness: .86, roughness: .4 }),
    droidekaEye: new THREE.MeshStandardMaterial({ color: 0x200404, emissive: 0xff2810, emissiveIntensity: 4 }),
    bxDark: new THREE.MeshStandardMaterial({ ...bxTex, metalness: .68, roughness: .58 }),
    bxArmor: new THREE.MeshStandardMaterial({ color: 0x242830, metalness: .72, roughness: .34 }),
    bxEye: new THREE.MeshStandardMaterial({ color: 0x240c0c, emissive: 0xffdfd2, emissiveIntensity: 4.5 }),
    armor: new THREE.MeshStandardMaterial({ ...white, metalness: .15, roughness: 1, envMapIntensity: 1.2 }),
    suit: new THREE.MeshStandardMaterial({ color: 0x15181c, metalness: .1, roughness: .8 }),
    visor: new THREE.MeshStandardMaterial({ color: 0x06080a, metalness: .9, roughness: .08 }),
    gun: new THREE.MeshStandardMaterial({ color: 0x1d2125, metalness: .85, roughness: .38 }),
    gunLight: new THREE.MeshStandardMaterial({ color: 0x1d2125, emissive: 0x4fc8ff, emissiveIntensity: .7 }),
    ranks: [0x2b5aa8, 0xb83a28, 0x4f7f3a].map((color) => new THREE.MeshStandardMaterial({ color, metalness: .2, roughness: .5 })),
  };
  return palette;
}

/** Custom GLSL Fresnel + hexagonal energy deflector shield sphere for Droidekas and Phase 2 Boss. */
function buildDeflectorShield(radius: number, yCenter: number): { mesh: THREE.Mesh; uniforms: ShieldUniforms } {
  const uniforms: ShieldUniforms = {
    uTime: { value: 0 },
    uHit: { value: 0 },
    uStrength: { value: 1 },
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
      varying vec3 vNormal;
      varying vec3 vView;
      varying vec3 vLocal;
      void main() {
        float ndv = abs(dot(normalize(vNormal), normalize(vView)));
        float fresnel = pow(1.0 - clamp(ndv, 0.0, 1.0), 2.3);
        float scan = 0.5 + 0.5 * sin(vLocal.y * 22.0 - uTime * 5.0);
        float grid = smoothstep(0.78, 0.96, abs(sin(vLocal.x * 16.0 + vLocal.z * 16.0)) * abs(sin(vLocal.y * 16.0)));
        float pulse = 0.22 + fresnel * 0.9 + grid * 0.28 + scan * 0.08 + uHit * 0.95;
        vec3 base = mix(vec3(0.95, 0.32, 0.16), vec3(0.28, 0.78, 1.0), clamp(uStrength, 0.0, 1.0));
        vec3 col = mix(base, vec3(1.0, 0.96, 0.9), uHit * 0.75);
        float alpha = clamp(pulse * (0.28 + fresnel * 0.55) * step(0.01, uStrength), 0.0, 0.92);
        gl_FragColor = vec4(col * (1.2 + uHit * 1.4), alpha);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 28, 20), material);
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

/** E-5 carbine, barrel along +Z. */
export function buildE5(): { group: THREE.Group; muzzle: THREE.Object3D; meshes: THREE.Mesh[] } {
  const p = materials();
  const b = new RigBuilder();
  const gun = new THREE.Group();
  b.part(gun, new THREE.BoxGeometry(.05, .07, .42), p.gun, 0, 0, 0);
  b.part(gun, cyl(.016, .016, .34), p.gun, 0, .012, .36, Math.PI / 2);
  b.part(gun, new THREE.BoxGeometry(.035, .1, .05), p.gun, 0, -.07, -.05, .3);
  b.part(gun, new THREE.BoxGeometry(.04, .05, .18), p.gun, 0, -.01, -.27);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, .012, .54);
  gun.add(muzzle);
  return { group: gun, muzzle, meshes: b.meshes };
}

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

/** B1 battle droid (or crimson-striped B1 Marksman with E-5s sniper rifle & laser sight). ~1.92 m. */
function buildB1(sniper = false): ProceduralRig {
  const p = materials();
  const b = new RigBuilder();
  const root = new THREE.Group();
  const hipHeight = .98;
  const accent = sniper ? p.b1Red : p.b1;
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
    b.part(shoulder, new THREE.SphereGeometry(.055, 8, 6), sniper ? p.b1Red : p.b1Dark, 0, 0, 0);
    b.part(shoulder, cyl(.028, .026, .28, 8), p.b1, 0, -.14, 0);
    const elbow = b.joint(shoulder, 0, -.29, 0);
    b.part(elbow, cyl(.026, .022, .27, 8), p.b1, 0, -.135, 0);
    b.part(elbow, new THREE.BoxGeometry(.05, .08, .04), p.b1Dark, 0, -.3, 0);
    shoulders.push(shoulder); elbows.push(elbow);
  }
  // E-5 or elongated scoped E-5s Sniper Rifle
  const gun = b.joint(spine, .05, .3, .26);
  b.part(gun, new THREE.BoxGeometry(.05, .07, sniper ? .56 : .42), p.gun, 0, 0, 0);
  b.part(gun, cyl(.016, .016, sniper ? .72 : .34), p.gun, 0, .012, sniper ? .6 : .36, Math.PI / 2);
  if (sniper) {
    b.part(gun, cyl(.02, .02, .26, 8), p.b1Dark, 0, .068, .05, Math.PI / 2);
    b.part(gun, cyl(.015, .015, .03, 8), p.b2Eye, 0, .068, .19, Math.PI / 2);
  }
  b.part(gun, new THREE.BoxGeometry(.035, .1, .05), p.gun, 0, -.07, -.05, .3);
  b.part(gun, new THREE.BoxGeometry(.04, .05, .18), p.gun, 0, -.01, -.27);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, .012, sniper ? .98 : .54);
  gun.add(muzzle);

  let laserSight: THREE.Mesh | undefined;
  if (sniper) {
    const beamGeo = new THREE.CylinderGeometry(.006, .006, 1, 6).rotateX(Math.PI / 2).translate(0, 0, .5);
    laserSight = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({
      color: new THREE.Color(6, .4, .2), transparent: true, opacity: .75, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    laserSight.visible = false;
    muzzle.add(laserSight);
  }

  root.scale.setScalar(1.02);
  return {
    root, pelvis, spine, head, hips: hips as [THREE.Group, THREE.Group], knees: knees as [THREE.Group, THREE.Group],
    shoulders: shoulders as [THREE.Group, THREE.Group], elbows: elbows as [THREE.Group, THREE.Group], muzzle, laserSight, meshes: b.meshes,
    hipHeight, height: 1.92,
    armPose: armPose(shoulders, [new THREE.Vector3(.04, .3, .44), new THREE.Vector3(.05, .24, .22)], .29, .31),
  };
}

/** AQ-Series Aqua Droid: iconic Battle of Kamino amphibious CIS assault droid. ~2.12 m. */
function buildAquaDroid(): ProceduralRig {
  const p = materials();
  const b = new RigBuilder();
  const root = new THREE.Group();
  const hipHeight = 1.04;
  const pelvis = b.joint(root, 0, hipHeight, 0);
  b.part(pelvis, new RoundedBoxGeometry(.34, .18, .24, 2, .05), p.aquaSlate, 0, 0, 0);
  const hips: THREE.Group[] = [], knees: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const hip = b.joint(pelvis, s * .15, -.05, 0);
    b.part(hip, cyl(.085, .072, .48, 10), p.aquaWhite, 0, -.24, .01);
    const knee = b.joint(hip, 0, -.48, .01);
    b.part(knee, new THREE.SphereGeometry(.078, 8, 6), p.aquaSlate, 0, 0, 0);
    b.part(knee, taperedBox(.14, .48, .16, .75, 1), p.aquaWhite, 0, -.25, -.02);
    // Amphibious flipper-plate foot
    b.part(knee, new RoundedBoxGeometry(.22, .08, .38, 2, .03), p.aquaSlate, 0, -.5, .08);
    hips.push(hip); knees.push(knee);
  }
  const spine = b.joint(pelvis, 0, .08, 0);
  b.part(spine, cyl(.08, .1, .24, 10), p.aquaSlate, 0, .12, 0);
  // Broad hydrodynamic white-and-slate armored chest & dorsal hydro-pack
  b.part(spine, new RoundedBoxGeometry(.54, .52, .38, 3, .12), p.aquaWhite, 0, .46, .02, .1);
  b.part(spine, new RoundedBoxGeometry(.38, .44, .2, 2, .06), p.aquaSlate, 0, .48, -.2);
  for (const s of [-1, 1]) {
    b.part(spine, cyl(.06, .08, .34, 10), p.aquaSlate, s * .14, .48, -.28);
  }
  // Tall streamlined aquatic fin-dome head with glowing visor slit
  const head = b.joint(spine, 0, .82, .06);
  b.part(head, cyl(.11, .14, .28, 14), p.aquaWhite, 0, .06, 0);
  b.part(head, new THREE.SphereGeometry(.11, 12, 10), p.aquaWhite, 0, .2, 0);
  b.part(head, new THREE.BoxGeometry(.024, .26, .22), p.aquaSlate, 0, .22, -.05, -.2);
  b.part(head, new THREE.BoxGeometry(.16, .038, .04), p.aquaVisor, 0, .08, .125);

  const shoulders: THREE.Group[] = [], elbows: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const shoulder = b.joint(spine, s * .34, .58, .02);
    b.part(shoulder, new RoundedBoxGeometry(.16, .16, .2, 2, .05), p.aquaWhite, 0, .02, 0);
    b.part(shoulder, cyl(.065, .058, .32, 10), p.aquaSlate, 0, -.16, 0);
    const elbow = b.joint(shoulder, 0, -.33, 0);
    if (s > 0) {
      // Right arm: integrated heavy Aqua Laser Cannon
      b.part(elbow, new RoundedBoxGeometry(.15, .36, .18, 2, .04), p.aquaWhite, 0, -.16, .02);
      b.part(elbow, cyl(.046, .038, .54, 10), p.gun, 0, -.38, .12, Math.PI / 2);
      b.part(elbow, cyl(.028, .028, .22, 8), p.aquaVisor, 0, -.38, .28, Math.PI / 2);
    } else {
      b.part(elbow, new RoundedBoxGeometry(.12, .32, .13, 2, .03), p.aquaWhite, 0, -.16, 0);
      b.part(elbow, new THREE.BoxGeometry(.09, .14, .12), p.aquaSlate, 0, -.34, .03);
    }
    shoulders.push(shoulder); elbows.push(elbow);
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, -.38, .44);
  elbows[1].add(muzzle);
  return {
    root, pelvis, spine, head, hips: hips as [THREE.Group, THREE.Group], knees: knees as [THREE.Group, THREE.Group],
    shoulders: shoulders as [THREE.Group, THREE.Group], elbows: elbows as [THREE.Group, THREE.Group], muzzle, meshes: b.meshes,
    hipHeight, height: 2.15,
    armPose: armPose(shoulders, [new THREE.Vector3(-.26, .4, .42), new THREE.Vector3(.26, .44, .48)], .33, .4),
  };
}

/** BX-Series Commando Droid: sleek matte-obsidian elite CIS infiltrator. ~1.92 m. */
function buildBXCommando(): ProceduralRig {
  const p = materials();
  const b = new RigBuilder();
  const root = new THREE.Group();
  const hipHeight = .98;
  const pelvis = b.joint(root, 0, hipHeight, 0);
  b.part(pelvis, new RoundedBoxGeometry(.28, .13, .18, 2, .04), p.bxArmor, 0, 0, 0);
  const hips: THREE.Group[] = [], knees: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const hip = b.joint(pelvis, s * .11, -.03, 0);
    b.part(hip, cyl(.058, .048, .44, 10), p.bxDark, 0, -.22, 0);
    const knee = b.joint(hip, 0, -.45, 0);
    b.part(knee, new RoundedBoxGeometry(.09, .1, .09, 1, .02), p.bxArmor, 0, 0, .03);
    b.part(knee, taperedBox(.1, .45, .11, .72, 1), p.bxDark, 0, -.23, -.01);
    b.part(knee, new RoundedBoxGeometry(.12, .06, .27, 1, .02), p.bxArmor, 0, -.475, .05);
    hips.push(hip); knees.push(knee);
  }
  const spine = b.joint(pelvis, 0, .07, 0);
  b.part(spine, cyl(.05, .06, .24, 10), p.bxArmor, 0, .12, 0);
  // Broad angular stealth torso + vibroblade scabbard across back
  b.part(spine, taperedBox(.44, .38, .24, .74, .88, 1.05, 1), p.bxDark, 0, .42, .02, -.06);
  b.part(spine, new RoundedBoxGeometry(.34, .26, .1, 2, .03), p.bxArmor, 0, .44, .11);
  b.part(spine, new THREE.BoxGeometry(.045, .64, .035), p.gun, -.04, .44, -.16, 0, 0, -.42);
  b.part(spine, new THREE.BoxGeometry(.02, .16, .045), p.bossCrimson, .12, .72, -.16, 0, 0, -.42);
  // Angular commando hunter head with single glowing optic strip
  const head = b.joint(spine, 0, .74, .04);
  b.part(head, new RoundedBoxGeometry(.17, .23, .22, 2, .04), p.bxDark, 0, .02, .02);
  b.part(head, new THREE.BoxGeometry(.11, .032, .025), p.bxEye, 0, .04, .128);
  b.part(head, new THREE.BoxGeometry(.03, .08, .24), p.bxArmor, 0, .14, 0);

  const shoulders: THREE.Group[] = [], elbows: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const shoulder = b.joint(spine, s * .26, .54, 0);
    b.part(shoulder, new RoundedBoxGeometry(.13, .11, .16, 2, .03), p.bxArmor, 0, .01, 0);
    b.part(shoulder, cyl(.046, .04, .28, 8), p.bxDark, 0, -.14, 0);
    const elbow = b.joint(shoulder, 0, -.29, 0);
    b.part(elbow, cyl(.04, .034, .27, 8), p.bxDark, 0, -.135, 0);
    b.part(elbow, new THREE.BoxGeometry(.055, .08, .055), p.bxArmor, 0, -.29, 0);
    shoulders.push(shoulder); elbows.push(elbow);
  }
  const gun = b.joint(spine, .06, .32, .27);
  b.part(gun, new THREE.BoxGeometry(.055, .075, .46), p.gun, 0, 0, 0);
  b.part(gun, cyl(.018, .018, .38), p.gun, 0, .012, .4, Math.PI / 2);
  b.part(gun, new THREE.BoxGeometry(.035, .1, .05), p.gun, 0, -.07, -.05, .3);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, .012, .62);
  gun.add(muzzle);

  return {
    root, pelvis, spine, head, hips: hips as [THREE.Group, THREE.Group], knees: knees as [THREE.Group, THREE.Group],
    shoulders: shoulders as [THREE.Group, THREE.Group], elbows: elbows as [THREE.Group, THREE.Group], muzzle, meshes: b.meshes,
    hipHeight, height: 1.92,
    armPose: armPose(shoulders, [new THREE.Vector3(.04, .32, .45), new THREE.Vector3(.06, .26, .22)], .29, .31),
  };
}

/** Droideka ("Destroyer Droid"): bronzium tripod assault droid with twin rapid blasters & Fresnel Deflector Shield. */
function buildDroideka(): Rig {
  const p = materials();
  const b = new RigBuilder();
  const root = new THREE.Group();
  const pelvis = b.joint(root, 0, .72, 0);
  // Tripod armored hub & 3 clawed bronzium legs
  b.part(pelvis, cyl(.28, .22, .2, 12), p.bronzeDark, 0, 0, 0);
  const legJoints: THREE.Group[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI / 3;
    const leg = b.joint(pelvis, Math.cos(a) * .22, -.02, Math.sin(a) * .22);
    leg.rotation.y = -a + Math.PI / 2;
    b.part(leg, new RoundedBoxGeometry(.1, .12, .42, 1, .02), p.bronze, 0, -.04, .22, .3);
    b.part(leg, cyl(.042, .026, .68, 8), p.bronzeDark, 0, -.36, .42, -.16);
    b.part(leg, new RoundedBoxGeometry(.11, .06, .22, 1, .02), p.bronze, 0, -.69, .46);
    legJoints.push(leg);
  }
  // Curved segmented bronzium Colicoid spine carapace
  const spine = b.joint(pelvis, 0, .1, 0);
  b.part(spine, cyl(.14, .18, .36, 12), p.bronzeDark, 0, .18, -.02);
  b.part(spine, new RoundedBoxGeometry(.44, .34, .34, 2, .08), p.bronze, 0, .44, .04);
  for (let k = 0; k < 5; k++) {
    const t = k / 4;
    const angle = -0.3 + t * 1.45;
    b.part(spine, new RoundedBoxGeometry(.46 - t * .1, .11, .28, 2, .03), k % 2 === 0 ? p.bronze : p.bronzeDark,
      0, .24 + Math.sin(angle) * .72, -.24 - Math.cos(angle) * .26 + t * .28, angle);
  }
  // Head stalk with triple crimson photoreceptors
  const head = b.joint(spine, 0, .86, .28);
  b.part(head, new RoundedBoxGeometry(.18, .12, .34, 2, .04), p.bronze, 0, 0, .06);
  for (const ox of [-.045, 0, .045]) {
    b.part(head, new THREE.SphereGeometry(.022, 8, 6), p.droidekaEye, ox, .01, .23);
  }
  // Twin heavy twin-barrel rapid blaster arms
  const arms: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const arm = b.joint(spine, s * .34, .48, .08);
    b.part(arm, new RoundedBoxGeometry(.14, .16, .26, 2, .03), p.bronze, 0, -.04, .06);
    for (const dy of [-.045, .045]) {
      b.part(arm, cyl(.024, .02, .56, 8), p.gun, 0, dy, .38, Math.PI / 2);
    }
    b.part(arm, new THREE.BoxGeometry(.12, .14, .12), p.bronzeDark, 0, 0, .24);
    arms.push(arm);
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0, .68);
  arms[1].add(muzzle);

  // Shimmering blue spherical Deflector Shield (not added to b.meshes so it doesn't shatter as metal!)
  const { mesh: shield, uniforms: shieldUniforms } = buildDeflectorShield(1.32, 1.02);
  root.add(shield);

  return {
    root, head, muzzle, shield, shieldUniforms, meshes: b.meshes, hipHeight: .72, height: 1.82,
    animate(pose: Pose) {
      shieldUniforms.uTime.value = pose.time;
      shieldUniforms.uHit.value = Math.max(0, shieldUniforms.uHit.value - pose.delta * 4.5);
      // Mechanical tripod gait & twin-cannon recoil
      legJoints.forEach((leg, i) => {
        leg.rotation.x = Math.sin(pose.phase * 1.4 + i * 2.1) * .22 * pose.stride;
      });
      pelvis.position.y = .72 + Math.abs(Math.sin(pose.phase * 1.4)) * .03 * pose.stride;
      spine.rotation.x = THREE.MathUtils.clamp(pose.aimPitch * .5, -.35, .35) - pose.flinch * .15;
      const recoil = pose.firing ? Math.sin(pose.time * 48) * .05 : 0;
      arms[0].position.z = .08 - recoil;
      arms[1].position.z = .08 + recoil;
      arms[0].rotation.x = arms[1].rotation.x = THREE.MathUtils.clamp(pose.aimPitch, -.55, .55);
    },
    animateDeath() { /* shatters */ },
    pieces: () => b.meshes.slice(),
  };
}

/** B2 super battle droid (standard) OR towering B2-HA Heavy Assault Commander Boss for the Cloning Hall. */
function buildB2(isBoss = false): ProceduralRig {
  const p = materials();
  const b = new RigBuilder();
  const root = new THREE.Group();
  const hipHeight = .96;
  const mainMat = isBoss ? p.bossPlate : p.b2;
  const accentMat = isBoss ? p.bossCrimson : p.b2Dark;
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
    // Reinforced siege pauldrons, crimson command crest, glowing thermal cooling vents & dorsal reactor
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
    if (isBoss && s < 0) {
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
  elbows[1].add(muzzle);

  let rocketMuzzle: THREE.Object3D | undefined;
  let shield: THREE.Mesh | undefined;
  let shieldUniforms: ShieldUniforms | undefined;
  if (isBoss) {
    rocketMuzzle = new THREE.Object3D();
    rocketMuzzle.position.set(-.04, -.28, .34);
    elbows[0].add(rocketMuzzle);
    const built = buildDeflectorShield(1.55, 1.35);
    shield = built.mesh;
    shieldUniforms = built.uniforms;
    shield.visible = false; // Activates in Phase 2!
    root.add(shield);
  }

  root.scale.setScalar(isBoss ? 1.34 : 1.05);
  return {
    root, pelvis, spine, head, hips: hips as [THREE.Group, THREE.Group], knees: knees as [THREE.Group, THREE.Group],
    shoulders: shoulders as [THREE.Group, THREE.Group], elbows: elbows as [THREE.Group, THREE.Group],
    muzzle, rocketMuzzle, shield, shieldUniforms, meshes: b.meshes,
    hipHeight, height: isBoss ? 2.65 : 2.05,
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
    case "aqua": return procedural(buildAquaDroid());
    case "bx_commando": return procedural(buildBXCommando());
    case "clone": return procedural(buildClone(variant));
  }
}

function procedural(rig: ProceduralRig): Rig {
  return {
    root: rig.root,
    head: rig.head,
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
      if (rig.shieldUniforms) {
        rig.shieldUniforms.uTime.value = pose.time;
        rig.shieldUniforms.uHit.value = Math.max(0, rig.shieldUniforms.uHit.value - pose.delta * 4.5);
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
