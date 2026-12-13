import * as THREE from "three";
import { DESTRUCTIBLES, TURRETS, type DestructibleSpec, type SquadOrder, type TurretSpec } from "./config";
import type { Blocker, Navigation } from "./navigation";
import { BOLT_COLORS, type Effects } from "./effects";
import type { GameAudio } from "./audio";

export type TurretInstance = {
  spec: TurretSpec;
  root: THREE.Group;
  yawPivot: THREE.Group;
  pitchPivot: THREE.Group;
  barrelGroup: THREE.Group;
  muzzles: [THREE.Object3D, THREE.Object3D];
  seatAnchor: THREE.Object3D;
  heatMat: THREE.MeshStandardMaterial;
  baseYaw: number;
  yaw: number;
  pitch: number;
  heat: number;
  overheated: boolean;
  fireCooldown: number;
  recoil: number;
  barrelIndex: number;
};

export type DestructibleKind = DestructibleSpec["kind"];

export type DestructibleProp = {
  spec: DestructibleSpec;
  root: THREE.Group;
  meshes: THREE.Mesh[];
  blocker: Blocker;
  closedTop: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  hitFlash: number;
  shieldMat?: THREE.MeshBasicMaterial;
  worldPos: THREE.Vector3;
};

export type PickupKind = "bacta" | "tibanna";

export type PickupItem = {
  kind: PickupKind;
  root: THREE.Group;
  position: THREE.Vector3;
  baseY: number;
  age: number;
  ttl: number;
};

export type InteractiveEvents = {
  canisterExplode: (position: THREE.Vector3) => void;
  pickupCollected: (kind: PickupKind, position: THREE.Vector3) => void;
};

const PROP_HP: Record<DestructibleKind, number> = {
  canister: 38,
  supply_crate: 52,
  shield_barricade: 145,
};

/**
 * Emplaced Republic E-Web repeating blaster turrets, destructible Tibanna canisters,
 * supply crates, CIS portable energy barricades, field pickups, and 3D squad order markers.
 */
export class InteractiveWorld {
  readonly turrets: TurretInstance[] = [];
  readonly props: DestructibleProp[] = [];
  readonly pickups: PickupItem[] = [];
  readonly shootables: THREE.Mesh[] = [];
  mountedTurret: TurretInstance | null = null;

  private readonly orderMarker: THREE.Group;
  private readonly orderRing: THREE.Mesh;
  private readonly orderRingMat: THREE.MeshBasicMaterial;
  private readonly orderBeamMat: THREE.MeshBasicMaterial;
  private orderTimer = 0;

  // Shared materials for interactive assemblies
  private readonly gunMetal = new THREE.MeshStandardMaterial({ color: 0x262e36, metalness: 0.86, roughness: 0.34 });
  private readonly gunDark = new THREE.MeshStandardMaterial({ color: 0x14191e, metalness: 0.78, roughness: 0.44 });
  private readonly republicTrim = new THREE.MeshStandardMaterial({ color: 0xbec9d2, metalness: 0.42, roughness: 0.45 });
  private readonly republicBlue = new THREE.MeshStandardMaterial({ color: 0x2a6c9e, metalness: 0.35, roughness: 0.5 });
  private readonly turretShieldMat = new THREE.MeshPhysicalMaterial({
    color: 0x4cc4ff,
    emissive: 0x164a70,
    emissiveIntensity: 0.55,
    transparent: true,
    opacity: 0.28,
    roughness: 0.14,
    metalness: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  private readonly turretEdgeMat = new THREE.MeshStandardMaterial({ color: 0x62d6ff, emissive: 0x3cbdff, emissiveIntensity: 3.5 });
  private readonly canisterBodyMat = new THREE.MeshStandardMaterial({ color: 0x9c4514, metalness: 0.55, roughness: 0.4 });
  private readonly canisterGlowMat = new THREE.MeshStandardMaterial({ color: 0xff8c28, emissive: 0xff6210, emissiveIntensity: 3.2 });
  private readonly crateMat = new THREE.MeshStandardMaterial({ color: 0x4a575e, metalness: 0.42, roughness: 0.58 });
  private readonly crateAccentMat = new THREE.MeshStandardMaterial({ color: 0x285675, metalness: 0.35, roughness: 0.48 });
  private readonly pylonMat = new THREE.MeshStandardMaterial({ color: 0x3b3530, metalness: 0.78, roughness: 0.42 });
  private readonly cisRedMat = new THREE.MeshStandardMaterial({ color: 0xff4028, emissive: 0xff2814, emissiveIntensity: 4 });

  constructor(
    private readonly scene: THREE.Scene,
    private readonly nav: Navigation,
    private readonly effects: Effects,
    private readonly audio: GameAudio,
    private readonly events: InteractiveEvents,
  ) {
    // 3D holographic squad order ring
    this.orderMarker = new THREE.Group();
    this.orderRingMat = new THREE.MeshBasicMaterial({
      color: 0x63dbff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.orderRing = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.35, 48).rotateX(-Math.PI / 2), this.orderRingMat);
    this.orderBeamMat = new THREE.MeshBasicMaterial({
      color: 0x63dbff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.42, 2.2, 16, 1, true), this.orderBeamMat);
    beam.position.y = 1.1;
    this.orderMarker.add(this.orderRing, beam);
    this.orderMarker.visible = false;
    this.scene.add(this.orderMarker);

    this.buildTurrets();
    this.buildDestructibles();
  }

  // ------------------------------------------------------------------ builders

  private buildTurrets(): void {
    for (const spec of TURRETS) {
      const ground = this.nav.groundAt(spec.x, spec.z) ?? 0;
      const root = new THREE.Group();
      root.position.set(spec.x, ground, spec.z);

      // Heavy tripod base anchored to deck
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 0.32, 12), this.gunDark);
      hub.position.y = 0.88;
      hub.castShadow = true;
      root.add(hub);

      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.92, 10), this.gunMetal);
      post.position.y = 0.46;
      post.castShadow = true;
      root.add(post);

      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + spec.yaw;
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.05, 0.11), this.gunMetal);
        leg.position.set(Math.sin(a) * 0.4, 0.44, Math.cos(a) * 0.4);
        leg.rotation.y = a;
        leg.rotation.x = 0.48;
        leg.castShadow = true;
        root.add(leg);

        const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.08, 8), this.gunDark);
        foot.position.set(Math.sin(a) * 0.68, 0.04, Math.cos(a) * 0.68);
        root.add(foot);
      }

      // Power generator box beside tripod
      const gen = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.38, 0.56), this.republicTrim);
      gen.position.set(0.62, 0.19, 0.12);
      gen.castShadow = true;
      const genBand = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.08, 0.32), this.republicBlue);
      genBand.position.y = 0.08;
      gen.add(genBand);
      root.add(gen);

      // Swiveling turret cradle
      const yawPivot = new THREE.Group();
      yawPivot.position.y = 1.24;
      yawPivot.rotation.y = spec.yaw;
      root.add(yawPivot);

      // Seat/operator camera position just behind the spade grips
      const seatAnchor = new THREE.Object3D();
      seatAnchor.position.set(0, 0.42, -0.78);
      yawPivot.add(seatAnchor);

      const pitchPivot = new THREE.Group();
      yawPivot.add(pitchPivot);

      // Receiver housing
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.28, 0.92), this.gunMetal);
      receiver.position.set(0, 0, 0.16);
      receiver.castShadow = true;
      const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.72), this.republicTrim);
      topRail.position.set(0, 0.16, 0.14);
      pitchPivot.add(receiver, topRail);

      // Spade grips at rear
      for (const s of [-1, 1]) {
        const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.22, 8), this.gunDark);
        grip.position.set(s * 0.18, -0.02, -0.34);
        pitchPivot.add(grip);
      }

      // Directional translucent blast shield (protects operator from frontal fire)
      const shieldFrame = new THREE.Group();
      shieldFrame.position.set(0, 0.22, 0.52);
      for (const s of [-1, 1]) {
        const wing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.64, 0.03), this.turretShieldMat);
        wing.position.set(s * 0.36, 0.02, -0.05);
        wing.rotation.y = -s * 0.28;
        const rim = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.035, 0.04), this.turretEdgeMat);
        rim.position.y = 0.32;
        wing.add(rim);
        shieldFrame.add(wing);
      }
      const lowerPlate = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.36, 0.05), this.republicTrim);
      lowerPlate.position.set(0, -0.26, 0.02);
      lowerPlate.castShadow = true;
      shieldFrame.add(lowerPlate);
      pitchPivot.add(shieldFrame);

      // Twin heavy repeating barrels (recoil together)
      const barrelGroup = new THREE.Group();
      pitchPivot.add(barrelGroup);
      const heatMat = new THREE.MeshStandardMaterial({
        color: 0x1e252c,
        metalness: 0.85,
        roughness: 0.3,
        emissive: 0x3ec8ff,
        emissiveIntensity: 0.1,
      });
      const muzzles: THREE.Object3D[] = [];
      for (const s of [-1, 1]) {
        const bx = s * 0.11;
        const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.62, 10).rotateX(Math.PI / 2), this.gunDark);
        shroud.position.set(bx, 0.02, 0.78);
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 1.38, 10).rotateX(Math.PI / 2), heatMat);
        barrel.position.set(bx, 0.02, 1.15);
        barrel.castShadow = true;
        const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.036, 0.16, 10).rotateX(Math.PI / 2), this.gunMetal);
        tip.position.set(bx, 0.02, 1.84);
        const muzzle = new THREE.Object3D();
        muzzle.position.set(bx, 0.02, 1.94);
        barrelGroup.add(shroud, barrel, tip, muzzle);
        muzzles.push(muzzle);
      }

      this.scene.add(root);
      // Small nav blocker for the tripod column so actors walk around it cleanly
      this.nav.addCircle(spec.x, spec.z, 0.55, ground + 1.3);

      this.turrets.push({
        spec,
        root,
        yawPivot,
        pitchPivot,
        barrelGroup,
        muzzles: [muzzles[0], muzzles[1]],
        seatAnchor,
        heatMat,
        baseYaw: spec.yaw,
        yaw: spec.yaw,
        pitch: 0,
        heat: 0,
        overheated: false,
        fireCooldown: 0,
        recoil: 0,
        barrelIndex: 0,
      });
    }
  }

  private buildDestructibles(): void {
    for (const spec of DESTRUCTIBLES) {
      const ground = this.nav.groundAt(spec.x, spec.z) ?? 0;
      const root = new THREE.Group();
      root.position.set(spec.x, ground, spec.z);
      root.rotation.y = spec.rotation ?? 0;

      const meshes: THREE.Mesh[] = [];
      let blocker: Blocker;
      let closedTop = ground + 1.2;
      let shieldMat: THREE.MeshBasicMaterial | undefined;

      if (spec.kind === "canister") {
        // Pressurized Tibanna Fuel Canister
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 0.18, 14), this.gunDark);
        base.position.y = 0.09;
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.92, 16), this.canisterBodyMat);
        tank.position.y = 0.62;
        tank.castShadow = true;
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.16, 16), this.canisterGlowMat);
        band.position.y = 0.72;
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.2, 14), this.gunMetal);
        cap.position.y = 1.16;
        const valve = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 6, 12).rotateX(Math.PI / 2), this.canisterGlowMat);
        valve.position.y = 1.3;
        root.add(base, tank, band, cap, valve);
        meshes.push(tank, base, cap);
        closedTop = ground + 1.32;
        blocker = this.nav.addCircle(spec.x, spec.z, 0.48, closedTop);
      } else if (spec.kind === "supply_crate") {
        // Republic Armored Supply Crate
        const body = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.86, 0.84), this.crateMat);
        body.position.y = 0.43;
        body.castShadow = true;
        body.receiveShadow = true;
        const lid = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.14, 0.88), this.republicTrim);
        lid.position.y = 0.88;
        lid.castShadow = true;
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.14, 0.86), this.crateAccentMat);
        stripe.position.y = 0.46;
        const latchL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.9), this.gunDark);
        latchL.position.set(-0.34, 0.72, 0);
        const latchR = latchL.clone();
        latchR.position.x = 0.34;
        const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.14), this.turretEdgeMat);
        beacon.position.set(0, 0.96, 0);
        root.add(body, lid, stripe, latchL, latchR, beacon);
        meshes.push(body, lid);
        closedTop = ground + 0.98;
        blocker = this.nav.addBox(spec.x, spec.z, 1.24, 0.96, spec.rotation ?? 0, closedTop);
      } else {
        // Portable CIS Energy Shield Barricade
        for (const s of [-1, 1]) {
          const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 1.32, 10), this.pylonMat);
          pylon.position.set(s * 1.48, 0.66, 0);
          pylon.castShadow = true;
          const emitter = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 8), this.cisRedMat);
          emitter.position.set(s * 1.48, 1.34, 0);
          root.add(pylon, emitter);
          meshes.push(pylon);
        }
        shieldMat = new THREE.MeshBasicMaterial({
          color: 0xff4026,
          transparent: true,
          opacity: 0.34,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const barrier = new THREE.Mesh(new THREE.BoxGeometry(2.86, 1.24, 0.1), shieldMat);
        barrier.position.y = 0.66;
        const topBar = new THREE.Mesh(new THREE.BoxGeometry(2.92, 0.06, 0.12), this.cisRedMat);
        topBar.position.y = 1.28;
        const baseBar = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.16, 0.36), this.pylonMat);
        baseBar.position.y = 0.08;
        root.add(barrier, topBar, baseBar);
        meshes.push(barrier, baseBar);
        closedTop = ground + 1.34;
        blocker = this.nav.addBox(spec.x, spec.z, 3.16, 0.55, spec.rotation ?? 0, closedTop);
      }

      const prop: DestructibleProp = {
        spec,
        root,
        meshes,
        blocker,
        closedTop,
        hp: PROP_HP[spec.kind],
        maxHp: PROP_HP[spec.kind],
        alive: true,
        hitFlash: 0,
        shieldMat,
        worldPos: new THREE.Vector3(spec.x, ground + 0.65, spec.z),
      };

      for (const mesh of meshes) {
        mesh.userData.destructible = prop;
        this.shootables.push(mesh);
      }

      this.scene.add(root);
      this.props.push(prop);
    }
  }

  // ------------------------------------------------------------------ turrets

  nearestTurret(pos: THREE.Vector3, maxDistance = 2.6): TurretInstance | null {
    let best: TurretInstance | null = null;
    let bestD = maxDistance;
    for (const turret of this.turrets) {
      const d = Math.hypot(turret.root.position.x - pos.x, turret.root.position.z - pos.z);
      if (d < bestD) {
        bestD = d;
        best = turret;
      }
    }
    return best;
  }

  mount(turret: TurretInstance): void {
    this.mountedTurret = turret;
    this.audio.turretMount(true);
  }

  dismount(): TurretInstance | null {
    const prev = this.mountedTurret;
    if (!prev) return null;
    this.mountedTurret = null;
    this.audio.turretMount(false);
    return prev;
  }

  aimMounted(deltaYaw: number, deltaPitch: number): void {
    const t = this.mountedTurret;
    if (!t) return;
    const relYaw = wrapAngle(t.yaw - deltaYaw - t.baseYaw);
    t.yaw = t.baseYaw + THREE.MathUtils.clamp(relYaw, -1.22, 1.22);
    t.pitch = THREE.MathUtils.clamp(t.pitch + deltaPitch, -0.35, 0.45);
    t.yawPivot.rotation.y = t.yaw;
    t.pitchPivot.rotation.x = t.pitch;
  }

  turretCameraPose(outPos: THREE.Vector3, outQuat: THREE.Quaternion): boolean {
    const t = this.mountedTurret;
    if (!t) return false;
    t.root.updateMatrixWorld(true);
    t.seatAnchor.getWorldPosition(outPos);
    // Look along the turret barrel (+Z in Three local turret space -> camera looks -Z, so rotate 180 deg)
    const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(t.pitchPivot.getWorldQuaternion(new THREE.Quaternion()));
    const lookTarget = outPos.clone().addScaledVector(dir, 20);
    const m = new THREE.Matrix4().lookAt(outPos, lookTarget, new THREE.Vector3(0, 1, 0));
    outQuat.setFromRotationMatrix(m);
    return true;
  }

  canFireTurret(): boolean {
    const t = this.mountedTurret;
    return Boolean(t && !t.overheated && t.fireCooldown <= 0);
  }

  fireTurret(): { muzzle: THREE.Vector3; direction: THREE.Vector3 } | null {
    const t = this.mountedTurret;
    if (!t || t.overheated || t.fireCooldown > 0) return null;
    t.fireCooldown = 0.088;
    t.recoil = 1;
    t.heat = Math.min(1, t.heat + 0.042);
    if (t.heat >= 1) {
      t.overheated = true;
      this.audio.heatVent();
    }
    const muzzleObj = t.muzzles[t.barrelIndex];
    t.barrelIndex = (t.barrelIndex + 1) % 2;
    t.root.updateMatrixWorld(true);
    const muzzle = muzzleObj.getWorldPosition(new THREE.Vector3());
    const direction = new THREE.Vector3(0, 0, 1).applyQuaternion(t.pitchPivot.getWorldQuaternion(new THREE.Quaternion())).normalize();
    return { muzzle, direction };
  }

  /** Returns true if an incoming hit comes from in front of the mounted turret's blast shield. */
  turretShieldBlocks(from: THREE.Vector3): boolean {
    const t = this.mountedTurret;
    if (!t) return false;
    const forward = new THREE.Vector3(Math.sin(t.yaw), 0, Math.cos(t.yaw));
    const toAttacker = from.clone().sub(t.root.position).setY(0).normalize();
    return forward.dot(toAttacker) > 0.35;
  }

  // ------------------------------------------------------------------ destructibles

  damageProp(prop: DestructibleProp, amount: number, hitPoint: THREE.Vector3, isEmp = false): void {
    if (!prop.alive) return;
    // EMP instantly collapses CIS portable energy barricades
    const dmg = isEmp && prop.spec.kind === "shield_barricade" ? prop.hp + 10 : amount;
    prop.hp -= dmg;
    prop.hitFlash = 1;

    if (prop.spec.kind === "shield_barricade") {
      this.effects.sparksAt(hitPoint, new THREE.Vector3(0, 1, 0), new THREE.Color(5, 1.5, 0.7), 10, 5);
      this.audio.shieldHit(hitPoint);
    } else {
      this.effects.sparksAt(hitPoint, new THREE.Vector3(0, 1, 0), new THREE.Color(5, 2.8, 0.8), 8, 5);
      this.audio.impact(hitPoint, true);
    }

    if (prop.hp <= 0) this.destroyProp(prop);
  }

  /** Explosion splash can trigger nearby canisters and shatter crates/barricades. */
  blastProps(origin: THREE.Vector3, radius: number, isEmp = false): void {
    for (const prop of this.props) {
      if (!prop.alive) continue;
      const d = prop.worldPos.distanceTo(origin);
      if (d > radius) continue;
      const dmg = isEmp && prop.spec.kind === "shield_barricade" ? 999 : 140 * (1 - d / radius);
      this.damageProp(prop, dmg, prop.worldPos, isEmp);
    }
  }

  private destroyProp(prop: DestructibleProp): void {
    prop.alive = false;
    prop.root.visible = false;
    prop.blocker.top = -1;
    for (const mesh of prop.meshes) {
      const idx = this.shootables.indexOf(mesh);
      if (idx >= 0) this.shootables.splice(idx, 1);
    }

    const pos = prop.worldPos.clone();
    if (prop.spec.kind === "canister") {
      this.effects.explosion(pos, 1.15);
      this.effects.sparksAt(pos, new THREE.Vector3(0, 1, 0), new THREE.Color(6, 2.8, 0.8), 42, 9);
      this.events.canisterExplode(pos);
      // Chain reaction into nearby canisters/crates
      this.blastProps(pos, 6.2, false);
    } else if (prop.spec.kind === "supply_crate") {
      this.effects.sparksAt(pos, new THREE.Vector3(0, 1, 0), new THREE.Color(2.5, 4.5, 6), 24, 6);
      this.effects.smoke(pos, 0.7, 1.8, 0x3b444c, 0.6, 0.5);
      this.audio.droidBreak(pos, false);
      // Drop a Bacta canister or Tibanna power cell
      const kind: PickupKind = Math.random() < 0.52 ? "bacta" : "tibanna";
      this.spawnPickup(kind, new THREE.Vector3(pos.x, pos.y - 0.65, pos.z));
    } else {
      // CIS energy shield barricade shatters
      this.effects.sparksAt(pos, new THREE.Vector3(0, 1, 0), new THREE.Color(6, 1.6, 0.7), 34, 8);
      this.effects.flash(pos, 0xff4228, 90, 0.22, 10);
      this.audio.shieldBreak(pos);
    }
  }

  // ------------------------------------------------------------------ pickups & order markers

  spawnPickup(kind: PickupKind, at: THREE.Vector3, ttl = 55): void {
    const ground = this.nav.groundAt(at.x, at.z) ?? at.y;
    const root = new THREE.Group();
    const baseY = ground + 0.52;
    root.position.set(at.x, baseY, at.z);

    if (kind === "bacta") {
      // Glowing turquoise Republic Bacta Canister
      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(0.13, 0.13, 0.42, 14),
        new THREE.MeshStandardMaterial({ color: 0x26e8c8, emissive: 0x16c8aa, emissiveIntensity: 3.4, roughness: 0.2 }),
      );
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 12), this.republicTrim);
      top.position.y = 0.22;
      const bot = top.clone();
      bot.position.y = -0.22;
      const cross = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.04), this.republicTrim);
      root.add(core, top, bot, cross);
    } else {
      // Electric-cyan Tibanna Gas Power Cell
      const cell = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.24, 0.46),
        new THREE.MeshStandardMaterial({ color: 0x2a455a, metalness: 0.75, roughness: 0.35 }),
      );
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.08, 0.34),
        new THREE.MeshStandardMaterial({ color: 0x58d4ff, emissive: 0x2cbdff, emissiveIntensity: 3.8 }),
      );
      root.add(cell, strip);
    }

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.38, 0.46, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: kind === "bacta" ? 0x32f5d6 : 0x58d4ff,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    ring.position.y = -0.48;
    root.add(ring);

    this.scene.add(root);
    this.pickups.push({ kind, root, position: new THREE.Vector3(at.x, ground, at.z), baseY, age: 0, ttl });
  }

  showOrderMarker(point: THREE.Vector2, order: SquadOrder): void {
    const y = (this.nav.groundAt(point.x, point.y) ?? 0) + 0.06;
    this.orderMarker.position.set(point.x, y, point.y);
    const color = order === "assault" ? 0xff7048 : order === "hold" ? 0xffc852 : 0x62dcff;
    this.orderRingMat.color.setHex(color);
    this.orderBeamMat.color.setHex(color);
    this.orderMarker.visible = true;
    this.orderTimer = 3.2;
  }

  // ------------------------------------------------------------------ update & reset

  update(delta: number, time: number, playerFeet: THREE.Vector3, playerAlive: boolean): void {
    // Update turrets (cooling, recoil return, glow)
    for (const t of this.turrets) {
      t.fireCooldown = Math.max(0, t.fireCooldown - delta);
      t.recoil = Math.max(0, t.recoil - delta * 14);
      t.barrelGroup.position.z = -t.recoil * 0.11;
      const coolRate = t.overheated ? 0.28 : 0.24;
      if (t.fireCooldown <= 0) {
        t.heat = Math.max(0, t.heat - delta * coolRate);
        if (t.overheated && t.heat <= 0.15) t.overheated = false;
      }
      t.heatMat.emissive.setRGB(
        THREE.MathUtils.lerp(0.18, 1.0, t.heat),
        THREE.MathUtils.lerp(0.55, 0.24, t.heat),
        THREE.MathUtils.lerp(0.85, 0.08, t.heat),
      );
      t.heatMat.emissiveIntensity = 0.12 + t.heat * (t.overheated ? 4.2 : 2.6);
    }

    // Update CIS energy barricades shimmer & hit flash
    for (const prop of this.props) {
      if (!prop.alive) continue;
      if (prop.hitFlash > 0) prop.hitFlash = Math.max(0, prop.hitFlash - delta * 6);
      if (prop.shieldMat) {
        prop.shieldMat.opacity = 0.28 + Math.sin(time * 7 + prop.spec.x) * 0.06 + prop.hitFlash * 0.45;
      }
    }

    // Update field pickups & check player collection
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.age += delta;
      p.root.position.y = p.baseY + Math.sin(time * 3.2 + i) * 0.08;
      p.root.rotation.y += delta * 1.6;
      const collected = playerAlive && Math.hypot(playerFeet.x - p.position.x, playerFeet.z - p.position.z) < 1.95;
      if (collected || p.age >= p.ttl) {
        if (collected) {
          this.audio.pickup(p.kind);
          this.events.pickupCollected(p.kind, p.position);
        }
        this.scene.remove(p.root);
        this.pickups.splice(i, 1);
      }
    }

    // Squad order 3D ring animation
    if (this.orderTimer > 0) {
      this.orderTimer = Math.max(0, this.orderTimer - delta);
      const t = 1 - this.orderTimer / 3.2;
      const fade = Math.min(1, this.orderTimer * 1.4);
      const pulse = 1 + Math.sin(t * Math.PI * 5) * 0.08;
      this.orderRing.scale.setScalar(pulse);
      this.orderRingMat.opacity = 0.72 * fade;
      this.orderBeamMat.opacity = 0.26 * fade;
      if (this.orderTimer <= 0) this.orderMarker.visible = false;
    }
  }

  /** Restore every destructible prop, reset all turrets, and clear temporary pickups. */
  reset(): void {
    this.mountedTurret = null;
    for (const t of this.turrets) {
      t.yaw = t.baseYaw;
      t.pitch = 0;
      t.yawPivot.rotation.y = t.yaw;
      t.pitchPivot.rotation.x = 0;
      t.heat = 0;
      t.overheated = false;
      t.fireCooldown = 0;
      t.recoil = 0;
      t.barrelGroup.position.z = 0;
    }
    for (const prop of this.props) {
      prop.alive = true;
      prop.hp = prop.maxHp;
      prop.hitFlash = 0;
      prop.root.visible = true;
      prop.blocker.top = prop.closedTop;
      for (const mesh of prop.meshes) {
        if (!this.shootables.includes(mesh)) this.shootables.push(mesh);
      }
    }
    for (const p of this.pickups) this.scene.remove(p.root);
    this.pickups.length = 0;
    this.orderTimer = 0;
    this.orderMarker.visible = false;
  }
}

function wrapAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}
