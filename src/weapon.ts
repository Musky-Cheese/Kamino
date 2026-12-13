import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { BlasterVoice } from "./audio";
import type { WeaponId } from "./config";
import { reflectSky } from "./armor";
import { addWear } from "./surfaces";
import { glowTexture, grimeTextures } from "./textures";
import { ThrowArm, type ThrowPose } from "./throwAnimation";

export type WeaponSpec = {
  id: WeaponId;
  name: string;
  shortName: string;
  role: string;
  magazine: number;
  usesHeat: boolean;
  heatPerShot: number;
  coolRate: number;
  ventRate: number;
  spinUpTime: number;
  fireInterval: number;
  damage: number;
  headshotDamage: number;
  shieldMultiplier: number;
  reloadTime: number;
  hasScope: boolean;
  adsFov: number;
  hipSpread: number;
  adsSpread: number;
  bloomPerShot: number;
  maxBloom: number;
  recoilPitch: number;
  recoilAds: number;
  moveMult: number;
  fireMoveMult: number;
  voice: BlasterVoice;
  boltSpeed: number;
};

export const WEAPON_ORDER: WeaponId[] = ["dc15a", "dc15s", "z6"];

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  dc15a: {
    id: "dc15a",
    name: "DC-15A Blaster Rifle",
    shortName: "DC-15A",
    role: "Precision Rifle",
    magazine: 50,
    usesHeat: false,
    heatPerShot: 0,
    coolRate: 0,
    ventRate: 0,
    spinUpTime: 0,
    fireInterval: 0.118,
    damage: 36,
    headshotDamage: 86,
    shieldMultiplier: 1.0,
    reloadTime: 1.65,
    hasScope: true,
    adsFov: 20,
    hipSpread: 0.85,
    adsSpread: 0.08,
    bloomPerShot: 0.26,
    maxBloom: 1.9,
    recoilPitch: 0.72,
    recoilAds: 0.36,
    moveMult: 1.0,
    fireMoveMult: 0.96,
    voice: "player",
    boltSpeed: 245,
  },
  dc15s: {
    id: "dc15s",
    name: "DC-15S Blaster Carbine",
    shortName: "DC-15S",
    role: "Close Quarters",
    magazine: 36,
    usesHeat: false,
    heatPerShot: 0,
    coolRate: 0,
    ventRate: 0,
    spinUpTime: 0,
    fireInterval: 0.078,
    damage: 27,
    headshotDamage: 62,
    shieldMultiplier: 1.15,
    reloadTime: 1.2,
    hasScope: false,
    adsFov: 50,
    hipSpread: 1.0,
    adsSpread: 0.28,
    bloomPerShot: 0.22,
    maxBloom: 2.1,
    recoilPitch: 0.54,
    recoilAds: 0.28,
    moveMult: 1.08,
    fireMoveMult: 1.0,
    voice: "carbine",
    boltSpeed: 225,
  },
  z6: {
    id: "z6",
    name: "Z-6 Rotary Blaster Cannon",
    shortName: "Z-6 ROTARY",
    role: "Heavy Suppressive",
    magazine: 100,
    usesHeat: true,
    heatPerShot: 0.0145,
    coolRate: 0.24,
    ventRate: 0.56,
    spinUpTime: 0.34,
    fireInterval: 0.054,
    damage: 24,
    headshotDamage: 48,
    shieldMultiplier: 1.6,
    reloadTime: 1.5,
    hasScope: false,
    adsFov: 58,
    hipSpread: 1.55,
    adsSpread: 0.72,
    bloomPerShot: 0.14,
    maxBloom: 2.4,
    recoilPitch: 0.36,
    recoilAds: 0.22,
    moveMult: 0.84,
    fireMoveMult: 0.62,
    voice: "rotary",
    boltSpeed: 235,
  },
};

export type ViewState = {
  weapon: WeaponId;
  ads: number;
  /** 0..1: looking through the DC-15A scope, so the rifle itself is out of view. */
  scope: number;
  moving: boolean;
  sprinting: boolean;
  grounded: boolean;
  crouch: number;
  reload: number | null;
  throwing: ThrowPose | null;
  swap: number;
  spin: number;
  heat: number;
  overheated: boolean;
  lookX: number;
  lookY: number;
  bob: number;
};

type WeaponRig = {
  group: THREE.Group;
  muzzle: THREE.Object3D;
  cell?: THREE.Group;
  barrels?: THREE.Group;
  heatGlowMat?: THREE.MeshStandardMaterial;
  hip: THREE.Vector3;
  aim: THREE.Vector3;
};

/** First-person switchable Clone Trooper arsenal (DC-15A, DC-15S, Z-6 Rotary Cannon). Lives in camera space. */
export class Viewmodel {
  readonly root = new THREE.Group();
  readonly muzzle = new THREE.Object3D();
  private readonly holder = new THREE.Group();
  private readonly throwArm: ThrowArm;
  private readonly supportHands: { hand: THREE.Group; rest: THREE.Vector3 }[] = [];
  private readonly rigs: Record<WeaponId, WeaponRig>;
  private active: WeaponId = "dc15a";
  private readonly flash: THREE.Sprite;
  private readonly flashCross: THREE.Mesh;
  private readonly light = new THREE.PointLight(0x6fd2ff, 0, 8, 2);
  private readonly display: CanvasRenderingContext2D;
  private readonly displayTexture: THREE.CanvasTexture;
  private kick = 0;
  private kickSide = 0;
  private readonly sway = new THREE.Vector2();
  private readonly swayVelocity = new THREE.Vector2();
  private landing = 0;
  private time = 0;
  private barrelAngle = 0;
  private readonly tmpPos = new THREE.Vector3();

  constructor() {
    const white = grimeTextures(911, [222, 226, 224], .8);
    const gunmetal = new THREE.MeshStandardMaterial({ color: 0x5c7382, metalness: .66, roughness: .34 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x26343d, metalness: .74, roughness: .36 });
    const grey = new THREE.MeshStandardMaterial({ color: 0x8ea1ab, metalness: .58, roughness: .34 });
    const black = new THREE.MeshStandardMaterial({ color: 0x2a3c45, metalness: .3, roughness: .58 });
    const armor = new THREE.MeshStandardMaterial({ ...white, color: 0xc4c8c6, metalness: .14, roughness: 1 });
    const coating = grimeTextures(915, [206, 214, 218], .7);
    for (const finish of [gunmetal, darkMetal, grey, black]) {
      finish.map = coating.map;
      finish.normalMap = coating.normalMap;
      finish.normalScale.setScalar(.17);
      finish.roughness += .1;
      addWear(finish, .68, .047, 2);
      reflectSky(finish);
    }
    const glove = new THREE.MeshStandardMaterial({ color: 0x21282d, metalness: .08, roughness: .76 });
    this.throwArm = new ThrowArm(armor, glove);
    this.root.add(this.throwArm.root);
    const blue = new THREE.MeshStandardMaterial({ color: 0x0b1a22, emissive: 0x52c8ff, emissiveIntensity: 1.25 });
    const lens = new THREE.MeshStandardMaterial({ color: 0x244f66, metalness: .7, roughness: .14, emissive: 0x0a2738, emissiveIntensity: .45 });
    const lensSheen = new THREE.MeshBasicMaterial({ color: 0x8cdcff, transparent: true, opacity: .22, depthWrite: false, toneMapped: false });

    const canvas = document.createElement("canvas");
    canvas.width = 128; canvas.height = 64;
    this.display = canvas.getContext("2d")!;
    this.displayTexture = new THREE.CanvasTexture(canvas);
    this.displayTexture.colorSpace = THREE.SRGBColorSpace;
    const screenMat = new THREE.MeshBasicMaterial({ map: this.displayTexture, toneMapped: false });

    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, parent: THREE.Object3D) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      parent.add(mesh);
      return mesh;
    };
    const cyl = (r0: number, r1: number, h: number, seg = 16) => new THREE.CylinderGeometry(r0, r1, h, seg).rotateX(Math.PI / 2);

    // --------------------------------------------------- 1. DC-15A Blaster Rifle
    const dc15a = new THREE.Group();
    add(new RoundedBoxGeometry(.066, .11, .44, 2, .012), gunmetal, 0, 0, 0, 0, 0, 0, dc15a);
    add(new THREE.BoxGeometry(.072, .03, .3), grey, 0, -.035, -.02, 0, 0, 0, dc15a);
    add(new THREE.BoxGeometry(.03, .016, .34), black, 0, .063, -.02, 0, 0, 0, dc15a);
    for (let z = -.17; z <= .13; z += .03) add(new THREE.BoxGeometry(.034, .008, .012), gunmetal, 0, .074, z, 0, 0, 0, dc15a);
    // Optical scope
    add(new THREE.BoxGeometry(.02, .03, .03), gunmetal, 0, .085, -.08, 0, 0, 0, dc15a);
    add(new THREE.BoxGeometry(.02, .03, .03), gunmetal, 0, .085, .05, 0, 0, 0, dc15a);
    add(cyl(.021, .021, .2), gunmetal, 0, .108, -.015, 0, 0, 0, dc15a);
    add(cyl(.026, .022, .04), gunmetal, 0, .108, -.13, 0, 0, 0, dc15a);
    add(cyl(.024, .021, .03), black, 0, .108, .1, 0, 0, 0, dc15a);
    add(new THREE.CircleGeometry(.019, 18), lens, 0, .108, -.151, 0, Math.PI, 0, dc15a);
    add(new THREE.CircleGeometry(.017, 18), lens, 0, .108, .116, 0, 0, 0, dc15a);
    add(new THREE.CircleGeometry(.009, 16), lensSheen, -.004, .112, -.152, 0, Math.PI, 0, dc15a);
    // Long cooling-ring barrel
    add(cyl(.029, .03, .52), grey, 0, .012, -.47, 0, 0, 0, dc15a);
    for (let z = -.27; z >= -.7; z -= .045) add(new THREE.TorusGeometry(.031, .006, 6, 18), gunmetal, 0, .012, z, 0, 0, 0, dc15a);
    for (let i = 0; i < 6; i++) add(new THREE.BoxGeometry(.008, .012, .035), black, Math.cos(i) * .03, .012 + Math.sin(i) * .03, -.5, 0, 0, 0, dc15a);
    add(cyl(.036, .033, .08), gunmetal, 0, .012, -.76, 0, 0, 0, dc15a);
    add(cyl(.02, .02, .02), black, 0, .012, -.8, 0, 0, 0, dc15a);
    const muzzleA = new THREE.Object3D();
    muzzleA.position.set(0, .012, -.82);
    dc15a.add(muzzleA);
    add(new RoundedBoxGeometry(.07, .05, .22, 1, .01), black, 0, -.055, -.29, 0, 0, 0, dc15a);
    add(new RoundedBoxGeometry(.044, .13, .06, 1, .01), black, 0, -.1, .1, .32, 0, 0, dc15a);
    add(new THREE.TorusGeometry(.03, .005, 6, 14, Math.PI), gunmetal, 0, -.066, .035, 0, Math.PI / 2, 0, dc15a);
    const cellA = new THREE.Group();
    cellA.position.set(0, -.085, -.09);
    dc15a.add(cellA);
    add(new RoundedBoxGeometry(.046, .12, .075, 1, .01), grey, 0, -.04, 0, 0, 0, 0, cellA);
    add(new THREE.BoxGeometry(.048, .012, .077), blue, 0, -.07, 0, 0, 0, 0, cellA);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(.008, .014, .24), gunmetal, s * .024, -.01, .33, 0, 0, 0, dc15a);
    add(new RoundedBoxGeometry(.05, .1, .02, 1, .006), black, 0, -.03, .45, 0, 0, 0, dc15a);
    add(new THREE.BoxGeometry(.004, .008, .03), blue, -.034, .03, .12, 0, 0, 0, dc15a);
    add(new THREE.BoxGeometry(.004, .008, .03), blue, -.034, .03, .16, 0, 0, 0, dc15a);
    const screenA = add(new THREE.PlaneGeometry(.05, .025), screenMat, -.0345, .015, .16, 0, -Math.PI / 2, 0, dc15a);
    screenA.rotation.order = "YXZ";
    this.addGauntlets(dc15a, armor, glove, [.004, -.12, .11], [-.012, -.07, -.32]);

    // --------------------------------------------------- 2. DC-15S Blaster Carbine
    const dc15s = new THREE.Group();
    add(new RoundedBoxGeometry(.072, .115, .36, 2, .014), darkMetal, 0, .005, -.02, 0, 0, 0, dc15s);
    add(new RoundedBoxGeometry(.076, .042, .26, 2, .008), gunmetal, 0, .052, -.05, 0, 0, 0, dc15s);
    // Compact carbine finned shroud & muzzle brake
    add(cyl(.026, .028, .26), grey, 0, .018, -.3, 0, 0, 0, dc15s);
    for (let z = -.21; z >= -.39; z -= .036) add(new THREE.TorusGeometry(.032, .0055, 6, 14), darkMetal, 0, .018, z, 0, 0, 0, dc15s);
    add(new RoundedBoxGeometry(.06, .045, .18, 1, .008), black, 0, -.042, -.24, 0, 0, 0, dc15s);
    add(cyl(.035, .03, .065), gunmetal, 0, .018, -.46, 0, 0, 0, dc15s);
    add(cyl(.019, .019, .02), black, 0, .018, -.495, 0, 0, 0, dc15s);
    // Open holographic reflex frame on top rail (authentic clear sight picture when ADS!)
    add(new THREE.BoxGeometry(.044, .012, .09), darkMetal, 0, .078, -.03, 0, 0, 0, dc15s);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(.006, .042, .024), gunmetal, s * .022, .102, -.03, 0, 0, 0, dc15s);
    add(new THREE.BoxGeometry(.05, .006, .024), gunmetal, 0, .123, -.03, 0, 0, 0, dc15s);
    // Glowing cyan reflex reticle inside the hood
    const reflexMat = new THREE.MeshBasicMaterial({ color: 0x76e4ff, transparent: true, opacity: .82, depthWrite: false, toneMapped: false });
    add(new THREE.RingGeometry(.009, .0115, 24), reflexMat, 0, .102, -.03, 0, 0, 0, dc15s);
    add(new THREE.CircleGeometry(.0022, 12), reflexMat, 0, .102, -.03, 0, 0, 0, dc15s);
    // Side energy strips & rear ammo counter
    add(new THREE.BoxGeometry(.005, .009, .14), blue, -.037, .02, -.06, 0, 0, 0, dc15s);
    add(new THREE.PlaneGeometry(.042, .022), screenMat, 0, .046, .162, -.18, 0, 0, dc15s);
    // Grip, folded stock, detachable power cell
    add(new RoundedBoxGeometry(.044, .125, .058, 1, .01), black, 0, -.095, .085, .3, 0, 0, dc15s);
    const cellS = new THREE.Group();
    cellS.position.set(0, -.075, -.09);
    dc15s.add(cellS);
    add(new RoundedBoxGeometry(.044, .105, .068, 1, .008), grey, 0, -.03, 0, 0, 0, 0, cellS);
    add(new THREE.BoxGeometry(.046, .01, .07), blue, 0, -.055, 0, 0, 0, 0, cellS);
    const muzzleS = new THREE.Object3D();
    muzzleS.position.set(0, .018, -.51);
    dc15s.add(muzzleS);
    this.addGauntlets(dc15s, armor, glove, [.004, -.115, .095], [-.012, -.062, -.25]);

    // --------------------------------------------------- 3. Z-6 Rotary Blaster Cannon
    const z6 = new THREE.Group();
    const heatGlowMat = new THREE.MeshStandardMaterial({ color: 0x3b4852, metalness: .72, roughness: .32, emissive: 0xff5a18, emissiveIntensity: 0 });
    // Main power core & housing
    add(new RoundedBoxGeometry(.13, .14, .42, 2, .02), darkMetal, 0, -.02, -.04, 0, 0, 0, z6);
    add(cyl(.072, .072, .26, 18), gunmetal, 0, -.01, -.22, 0, 0, 0, z6);
    add(new RoundedBoxGeometry(.08, .08, .22, 2, .014), grey, 0, -.095, -.08, 0, 0, 0, z6);
    // Glowing blue Tibanna feed conduits on sides
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(.012, .022, .28), blue, s * .068, -.015, -.04, 0, 0, 0, z6);
    }
    // Iconic Clone Heavy top chainsaw carry handle
    add(new THREE.BoxGeometry(.018, .085, .024), darkMetal, 0, .088, -.16, 0, 0, 0, z6);
    add(new THREE.BoxGeometry(.018, .085, .024), darkMetal, 0, .088, .08, 0, 0, 0, z6);
    add(new RoundedBoxGeometry(.032, .028, .27, 2, .008), black, 0, .128, -.04, 0, 0, 0, z6);
    // Rotating 6-barrel cluster
    const barrels = new THREE.Group();
    barrels.position.set(0, -.01, -.34);
    z6.add(barrels);
    add(cyl(.018, .018, .58, 10), darkMetal, 0, 0, -.29, 0, 0, 0, barrels);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bx = Math.cos(a) * .044, by = Math.sin(a) * .044;
      add(cyl(.012, .012, .62, 10), heatGlowMat, bx, by, -.31, 0, 0, 0, barrels);
      add(cyl(.0145, .0145, .05, 10), gunmetal, bx, by, -.59, 0, 0, 0, barrels);
    }
    // Barrel clamp collars
    for (const bz of [-.14, -.36, -.54]) {
      add(new THREE.TorusGeometry(.056, .009, 8, 18), grey, 0, 0, bz, 0, 0, 0, barrels);
    }
    // Rear display screen (shows heat/charge)
    add(new THREE.PlaneGeometry(.056, .028), screenMat, 0, .015, .172, -.12, 0, 0, z6);
    // Rear heavy grip & gauntlets
    add(new RoundedBoxGeometry(.048, .12, .062, 1, .01), black, 0, -.1, .16, .28, 0, 0, z6);
    this.addGauntlets(z6, armor, glove, [.015, -.11, .16], [-.02, .11, -.06]);
    const muzzleZ6 = new THREE.Object3D();
    muzzleZ6.position.set(0, -.01, -.96);
    z6.add(muzzleZ6);

    this.rigs = {
      dc15a: { group: dc15a, muzzle: muzzleA, cell: cellA, hip: new THREE.Vector3(.2, -.215, -.46), aim: new THREE.Vector3(0, -.128, -.33) },
      dc15s: { group: dc15s, muzzle: muzzleS, cell: cellS, hip: new THREE.Vector3(.185, -.205, -.42), aim: new THREE.Vector3(0, -.102, -.29) },
      z6: { group: z6, muzzle: muzzleZ6, barrels, heatGlowMat, hip: new THREE.Vector3(.23, -.27, -.44), aim: new THREE.Vector3(.11, -.22, -.38) },
    };

    for (const id of WEAPON_ORDER) {
      const g = this.rigs[id].group;
      g.visible = id === "dc15a";
      g.traverse((object) => {
        if (object instanceof THREE.Mesh) { object.castShadow = false; object.receiveShadow = false; object.frustumCulled = false; }
      });
      this.holder.add(g);
    }

    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTexture(), color: new THREE.Color(2.2, 4.5, 8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    }));
    this.flash.scale.setScalar(.24);
    this.flash.visible = false;
    this.muzzle.add(this.flash);
    const crossGeometry = new THREE.PlaneGeometry(.055, .28);
    this.flashCross = new THREE.Mesh(crossGeometry, new THREE.MeshBasicMaterial({
      map: glowTexture(), color: new THREE.Color(1.5, 3.5, 7), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    this.flashCross.rotation.x = Math.PI / 2;
    this.flashCross.position.z = -.08;
    this.flashCross.visible = false;
    this.muzzle.add(this.flashCross);
    this.light.position.set(0, .05, -.85);
    this.holder.add(this.muzzle, this.light);

    this.root.add(this.holder);
    this.root.position.copy(this.rigs.dc15a.hip);
    this.syncMuzzle();
    this.setAmmo(50, 50, false);
  }

  private addGauntlets(parent: THREE.Object3D, armor: THREE.Material, glove: THREE.Material, rightPos: [number, number, number], leftPos: [number, number, number]): void {
    const add = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, to: THREE.Object3D) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      to.add(mesh);
    };
    const rightHand = new THREE.Group();
    rightHand.position.set(...rightPos);
    rightHand.rotation.set(.32, 0, 0);
    rightHand.name = "gauntlet";
    parent.add(rightHand);
    add(new RoundedBoxGeometry(.06, .085, .1, 2, .02), glove, .012, -.01, 0, 0, 0, 0, rightHand);
    add(new RoundedBoxGeometry(.02, .02, .07, 1, .008), glove, -.024, .03, -.04, 0, 0, 0, rightHand);
    add(new RoundedBoxGeometry(.085, .085, .3, 2, .025), armor, .045, -.08, .2, .6, .25, 0, rightHand);
    add(new RoundedBoxGeometry(.075, .07, .06, 1, .02), glove, .03, -.03, .08, .6, .25, 0, rightHand);

    const leftHand = new THREE.Group();
    leftHand.position.set(...leftPos);
    leftHand.name = "gauntlet";
    this.supportHands.push({ hand: leftHand, rest: leftHand.position.clone() });
    parent.add(leftHand);
    add(new RoundedBoxGeometry(.075, .06, .1, 2, .02), glove, -.02, -.02, 0, 0, 0, .3, leftHand);
    add(new RoundedBoxGeometry(.07, .065, .08, 1, .02), glove, -.04, -.07, .05, .9, -.5, .4, leftHand);
    add(new RoundedBoxGeometry(.08, .085, .26, 2, .025), armor, -.1, -.17, .17, .9, -.5, .4, leftHand);
  }

  /** Share the rendered props and their animations with the shoulder camera.
   * The actor supplies its own hands, grip transform and scene lighting. */
  dressTrooper(root: THREE.Group, muzzle: THREE.Object3D): () => void {
    const mount = root.getObjectByName("rifle");
    if (!mount) return () => {};
    for (const part of mount.children) if (part instanceof THREE.Mesh) part.visible = false;
    const models = WEAPON_ORDER.map(id => {
      const source = this.rigs[id];
      const copy = source.group.clone();
      const animated = source.cell ?? source.barrels;
      const moving = animated ? copy.children[source.group.children.indexOf(animated)] : null;
      for (const child of [...copy.children]) if (child.name === "gauntlet") copy.remove(child);
      copy.rotation.y = Math.PI;
      copy.traverse(o => { if (o instanceof THREE.Mesh) o.receiveShadow = true; });
      mount.add(copy);
      return () => {
        copy.visible = id === this.active;
        if (!copy.visible) return;
        muzzle.position.copy(source.muzzle.position).applyQuaternion(copy.quaternion);
        if (animated && moving) {
          moving.visible = animated.visible;
          moving.position.copy(animated.position);
          moving.quaternion.copy(animated.quaternion);
        }
      };
    });
    return () => { for (const sync of models) sync(); };
  }

  private syncMuzzle(): void {
    const rig = this.rigs[this.active];
    this.muzzle.position.copy(rig.muzzle.position);
    this.light.position.copy(rig.muzzle.position).add(new THREE.Vector3(0, .04, -.04));
  }

  setWeapon(id: WeaponId): void {
    if (this.active === id) return;
    this.rigs[this.active].group.visible = false;
    this.active = id;
    this.rigs[this.active].group.visible = true;
    this.syncMuzzle();
  }

  setAmmo(value: number, capacity: number, isHeat = false, overheated = false): void {
    const ctx = this.display;
    ctx.fillStyle = "#020a0e";
    ctx.fillRect(0, 0, 128, 64);
    const frac = Math.max(0, Math.min(1, value / Math.max(1, capacity)));
    const warn = isHeat ? frac > .75 || overheated : frac < .25;
    ctx.fillStyle = warn ? "#ff5a3c" : "#7fe0ff";
    ctx.font = "700 40px 'Barlow Condensed', 'Arial Narrow', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const label = isHeat ? (overheated ? "HOT" : `${Math.round(frac * 100)}%`) : String(Math.round(value)).padStart(2, "0");
    ctx.fillText(label, 64, 29);
    ctx.fillRect(10, 54, 108 * frac, 5);
    this.displayTexture.needsUpdate = true;
  }

  fire(heavy = false): void {
    this.kick = heavy ? 0.85 : 1;
    this.kickSide = (Math.random() - .5) * 2;
    this.flash.visible = true;
    this.flashCross.visible = true;
    this.flash.material.rotation = Math.random() * Math.PI;
    this.flashCross.rotation.y = Math.random() * Math.PI;
    this.flash.scale.setScalar((heavy ? .26 : .16) + Math.random() * .14);
    this.light.intensity = heavy ? 22 : 16;
  }

  land(strength: number): void { this.landing = Math.min(1, this.landing + strength); }

  update(delta: number, state: ViewState): void {
    this.time += delta;
    if (state.weapon !== this.active) this.setWeapon(state.weapon);
    const rig = this.rigs[this.active];

    this.kick = Math.max(0, this.kick - delta * 11);
    this.landing = Math.max(0, this.landing - delta * 4.5);
    this.light.intensity = Math.max(0, this.light.intensity - delta * 170);
    this.flash.visible = this.flashCross.visible = this.light.intensity > 6;

    // Spin Z-6 rotary barrels and heat glow realistically
    if (rig.barrels) {
      this.barrelAngle += delta * state.spin * 26;
      rig.barrels.rotation.z = this.barrelAngle;
    }
    if (rig.heatGlowMat) {
      const glow = Math.max(0, (state.heat - 0.25) / 0.75);
      rig.heatGlowMat.emissiveIntensity = glow * glow * (state.overheated ? 5.2 : 3.2);
    }

    // Spring-damped inertia lag behind mouse look (heavier on Z-6)
    const weight = state.weapon === "z6" ? 1.35 : state.weapon === "dc15s" ? 0.78 : 1.0;
    const stiffness = 92 / weight, damping = 14;
    this.swayVelocity.x += (-state.lookX * .0009 * weight - this.sway.x) * stiffness * delta;
    this.swayVelocity.y += (-state.lookY * .0009 * weight - this.sway.y) * stiffness * delta;
    this.swayVelocity.multiplyScalar(Math.max(0, 1 - damping * delta));
    this.sway.addScaledVector(this.swayVelocity, delta);
    this.sway.clampScalar(-.085, .085);

    const ads = state.ads;
    const sprint = state.sprinting && ads < .1 ? 1 : 0;
    const bobAmount = state.moving && state.grounded ? (sprint ? 1.6 : 1) * (1 - ads * .85) : 0;
    const breathe = Math.sin(this.time * 1.6) * .0025 * (1 - ads * .7);
    const pos = this.tmpPos.copy(rig.hip).lerp(rig.aim, ads);
    pos.x += Math.sin(state.bob * .5) * .012 * bobAmount + this.sway.x * (1 - ads * .6);
    pos.y += -Math.abs(Math.cos(state.bob * .5)) * .012 * bobAmount + breathe + this.sway.y * (1 - ads * .6) - this.landing * .042;
    pos.z += this.kick * (.042 - ads * .018);
    pos.x += sprint * .045;
    pos.y -= sprint * .055 + state.crouch * .01;

    // Weapon swap drop-in arc
    if (state.swap > 0) {
      const dip = Math.sin(state.swap * Math.PI);
      pos.y -= dip * .24;
      pos.z += dip * .08;
    }

    let rx = this.kick * (.068 - ads * .036) - sprint * .42 + this.sway.y * 2 - state.swap * .5;
    let ry = sprint * .58 + this.sway.x * 2 + this.kickSide * this.kick * .02;
    let rz = sprint * .22 + Math.sin(state.bob * .5) * .02 * bobAmount;

    // Vibrate Z-6 subtly when spun up
    if (state.weapon === "z6" && state.spin > .1) {
      const vib = state.spin * .003;
      pos.x += (Math.random() - .5) * vib;
      pos.y += (Math.random() - .5) * vib;
    }

    if (state.reload !== null) {
      const t = state.reload;
      const dip = Math.sin(Math.min(1, t * 1.25) * Math.PI);
      rz += dip * .55;
      rx += dip * .28;
      pos.y -= dip * .07;
      pos.x -= dip * .03;
      if (rig.cell) {
        const out = THREE.MathUtils.smoothstep(t, .18, .4) * (1 - THREE.MathUtils.smoothstep(t, .5, .72));
        rig.cell.position.y = (state.weapon === "dc15s" ? -.075 : -.085) - out * .2;
        rig.cell.visible = out < .9;
      }
    } else if (rig.cell) {
      rig.cell.position.y = state.weapon === "dc15s" ? -.075 : -.085;
      rig.cell.visible = true;
    }
    const reach = state.throwing?.reach ?? 0;
    pos.x += reach * .046;
    pos.y -= reach * .11;
    rx -= reach * .29;
    rz -= reach * .24;
    for (const { hand, rest } of this.supportHands) {
      hand.visible = !state.throwing?.drawn;
      hand.position.copy(rest);
      hand.position.x -= reach * .19;
      hand.position.y -= reach * .34;
      hand.position.z += reach * .14;
    }
    this.root.position.lerp(pos, Math.min(1, delta * 18));
    this.throwArm.update(state.throwing, this.root.position);
    this.holder.visible = state.scope < .5;
    this.holder.rotation.x = THREE.MathUtils.lerp(this.holder.rotation.x, rx, Math.min(1, delta * 14));
    this.holder.rotation.y = THREE.MathUtils.lerp(this.holder.rotation.y, ry, Math.min(1, delta * 12));
    this.holder.rotation.z = THREE.MathUtils.lerp(this.holder.rotation.z, rz, Math.min(1, delta * 12));
  }
}
