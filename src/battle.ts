import * as THREE from "three";
import { buildRig, type ActorKind, type Rig } from "./actors";
import type { BlasterVoice, GameAudio } from "./audio";
import { ZONES, type SpawnDoor, type SquadOrder } from "./config";
import { BOLT_COLORS, Effects } from "./effects";
import type { Navigation } from "./navigation";
import type { CoverPoint, World } from "./world";

export type Team = "republic" | "separatist";

export type Target = {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  height: number;
  radius: number;
  alive: boolean;
  team: Team;
  isPlayer: boolean;
};

type ActorState = "deploy" | "path" | "hold" | "advance" | "retreat" | "dead";

type Deployment = {
  start: THREE.Vector3;
  exit: THREE.Vector3;
  targetZone: number;
  preferSide: boolean;
};

type ActorStat = {
  hp: number;
  shield: number;
  walk: number;
  run: number;
  radius: number;
  burst: number;
  burstGap: number;
  cooldown: [number, number];
  spread: number;
  damage: number;
  voice: BlasterVoice;
  boltSpeed: number;
};

const STATS: Record<ActorKind, ActorStat> = {
  b1: { hp: 70, shield: 0, walk: 2.3, run: 4.2, radius: .34, burst: 3, burstGap: .2, cooldown: [1.6, 3], spread: 3.1, damage: 5.5, voice: "droid", boltSpeed: 70 },
  b1_sniper: { hp: 65, shield: 0, walk: 2.1, run: 3.8, radius: .34, burst: 1, burstGap: .4, cooldown: [2.8, 4.1], spread: .8, damage: 22, voice: "sniper", boltSpeed: 128 },
  b2: { hp: 310, shield: 0, walk: 1.9, run: 2.8, radius: .5, burst: 6, burstGap: .11, cooldown: [2.3, 3.3], spread: 3.3, damage: 5.2, voice: "super", boltSpeed: 76 },
  aqua: { hp: 165, shield: 0, walk: 2.45, run: 3.8, radius: .42, burst: 4, burstGap: .14, cooldown: [1.7, 2.7], spread: 2.4, damage: 7.5, voice: "super", boltSpeed: 82 },
  droideka: { hp: 125, shield: 240, walk: 1.4, run: 2.4, radius: .68, burst: 8, burstGap: .085, cooldown: [1.5, 2.4], spread: 2.4, damage: 5.2, voice: "droideka", boltSpeed: 88 },
  bx_commando: { hp: 145, shield: 0, walk: 3.5, run: 5.8, radius: .36, burst: 4, burstGap: .12, cooldown: [1.1, 1.9], spread: 1.85, damage: 8.2, voice: "commando", boltSpeed: 96 },
  b2_boss: { hp: 1750, shield: 0, walk: 1.75, run: 2.45, radius: .55, burst: 8, burstGap: .095, cooldown: [1.5, 2.2], spread: 2.7, damage: 6.5, voice: "boss", boltSpeed: 86 },
  clone: { hp: 145, shield: 0, walk: 3.1, run: 4.8, radius: .34, burst: 3, burstGap: .15, cooldown: [.85, 1.65], spread: 1.4, damage: 24, voice: "clone", boltSpeed: 98 },
};

export const ACTOR_NAMES: Record<ActorKind, string> = {
  b1: "B1 Battle Droid",
  b1_sniper: "B1 Marksman",
  b2: "B2 Super Battle Droid",
  aqua: "AQ-Series Aqua Droid",
  droideka: "Droideka Destroyer",
  bx_commando: "BX Commando Droid",
  b2_boss: "B2-HA Siege Commander",
  clone: "Clone Trooper",
};

// Soft occlusion at deck level complements the directional shadow, especially
// under the diffuse ceiling lights. Never include this plane in hit or debris lists.
const contactGeometry = new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2);
const contactMaterial = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false,
  vertexShader: `
    varying vec2 vUv;
    void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `
    varying vec2 vUv;
    void main(){
      vec2 q = (vUv-.5)*2.;
      float occlusion = max(0.,1.-dot(q,q));
      gl_FragColor = vec4(.001,.003,.007,.51*occlusion*occlusion);
    }`,
});

export class Actor implements Target {
  readonly position: THREE.Vector3;
  readonly velocity = new THREE.Vector3();
  readonly radius: number;
  height: number;
  hp: number;
  readonly maxHp: number;
  shield: number;
  maxShield: number;
  shieldRegenDelay = 0;
  fold = 0;
  get shieldActive(): boolean { return this.fold === 0 && this.shield > 0; }
  stunTimer = 0;
  stunSparkTimer = 0;
  sniperCharge = 0;
  bossPhase: 1 | 2 = 1;
  rocketCooldown = 5.5;
  strafeTimer = 1 + Math.random() * 2;
  strafeDir = Math.random() < .5 ? 1 : -1;
  alive = true;
  state: ActorState = "hold";
  path: THREE.Vector2[] = [];
  cover: CoverPoint | null = null;
  target: Target | null = null;
  zone: number;
  walkPhase = Math.random() * 10;
  fireTimer: number;
  burstLeft = 0;
  retargetTimer = 0;
  noSightTimer = 0;
  crouch = 0;
  flinch = 0;
  aimPitch = 0;
  stuckTimer = 0;
  bestDistance = Infinity;
  /** Which way to slide around an obstacle; kept until that way is blocked too, so actors follow walls. */
  sidestep = Math.random() < .5 ? 1 : -1;
  peekTimer = Math.random() * 3;
  peekOffset = 0;
  deadTime = 0;
  aggressive = false;
  deployment: Deployment | null = null;
  readonly lastPosition = new THREE.Vector3();

  constructor(readonly kind: ActorKind, readonly team: Team, readonly rig: Rig, zone: number) {
    this.position = rig.root.position;
    const contact = new THREE.Mesh(contactGeometry,contactMaterial);
    const width = kind === "droideka" ? 1.94 : kind === "aqua" ? 1.58 : 1.22;
    contact.scale.set(width,1,width*.8);
    contact.position.y = .024;
    rig.root.add(contact);
    this.radius = STATS[kind].radius;
    this.height = rig.height;
    this.hp = STATS[kind].hp;
    this.maxHp = STATS[kind].hp;
    this.shield = STATS[kind].shield;
    this.maxShield = STATS[kind].shield;
    this.zone = zone;
    this.fireTimer = .8 + Math.random() * 1.8;
    if (this.rig.shield) this.rig.shield.visible = this.shield > 0;
  }

  get isPlayer(): boolean { return false; }
  get stats(): ActorStat { return STATS[this.kind]; }
}

type Bolt = {
  mesh: THREE.Mesh;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  team: Team;
  damage: number;
  ttl: number;
  fromPlayer: boolean;
  whizzed: boolean;
};

type Rocket = {
  mesh: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  ttl: number;
  smokeTimer: number;
};

export type DamageOptions = {
  isEmp?: boolean;
  shieldMult?: number;
};

export type BattleEvents = {
  droidKilled: (actor: Actor, byPlayer: boolean, headshot: boolean) => void;
  cloneKilled: (actor: Actor) => void;
  playerHit: (damage: number, from: THREE.Vector3) => void;
  nearMiss: (position: THREE.Vector3) => void;
  droidHitByPlayer: (actor: Actor, headshot: boolean, shieldHit: boolean) => void;
  bossPhase2?: (boss: Actor) => void;
  extraShootables?: () => THREE.Mesh[];
  propHitByBolt?: (mesh: THREE.Object3D, point: THREE.Vector3, damage: number) => void;
};

const raycaster = new THREE.Raycaster();
raycaster.firstHitOnly = true;

/** Droid and clone AI, projectile blaster bolts, concussion rockets, shields, EMP, squad commands, damage and deaths. */
export class Battle {
  readonly actors: Actor[] = [];
  readonly targetMeshes: THREE.Mesh[] = [];
  private readonly bolts: Bolt[] = [];
  private readonly rockets: Rocket[] = [];
  private readonly boltPools: Record<Team, THREE.Mesh[]> = { republic: [], separatist: [] };
  private readonly boltGeometry = new THREE.CapsuleGeometry(.024, 1.5, 4, 8).rotateX(Math.PI / 2);
  private readonly innerGlowGeometry = new THREE.CapsuleGeometry(.058, 1.62, 4, 8).rotateX(Math.PI / 2);
  private readonly outerGlowGeometry = new THREE.CapsuleGeometry(.105, 1.82, 4, 10).rotateX(Math.PI / 2);
  private readonly boltMaterials: Record<Team, { core: THREE.MeshBasicMaterial; inner: THREE.MeshBasicMaterial; outer: THREE.MeshBasicMaterial }>;
  private readonly rocketBodyMat = new THREE.MeshStandardMaterial({ color: 0x262a2e, metalness: .8, roughness: .35 });
  private readonly rocketFlameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(8, 3.4, .8), toneMapped: false });
  private readonly nav: Navigation;
  private readonly tmp = new THREE.Vector3();
  private cloneVariant = 0;
  difficulty = 1;

  // Squad Tactical Command State
  squadOrder: SquadOrder = "follow";
  squadOrderPoint: THREE.Vector2 | null = null;
  squadFocus: Actor | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly world: World,
    private readonly effects: Effects,
    private readonly audio: GameAudio,
    private readonly player: Target,
    private readonly events: BattleEvents,
  ) {
    this.nav = world.nav;
    const glow = (color: THREE.Color, opacity: number) => new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    this.boltMaterials = {
      separatist: {
        core: new THREE.MeshBasicMaterial({ color: new THREE.Color(18, 9, 7), toneMapped: false }),
        inner: glow(BOLT_COLORS.red.clone().multiplyScalar(.55), .72),
        outer: glow(BOLT_COLORS.red.clone().multiplyScalar(.12), .28),
      },
      republic: {
        core: new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 13, 18), toneMapped: false }),
        inner: glow(BOLT_COLORS.blue.clone().multiplyScalar(.55), .72),
        outer: glow(BOLT_COLORS.blue.clone().multiplyScalar(.12), .28),
      },
    };
  }

  private allShootables(): THREE.Mesh[] {
    const extra = this.events.extraShootables?.();
    return extra && extra.length ? [...this.world.shootables, ...extra] : this.world.shootables;
  }

  private boltMesh(team: Team): THREE.Mesh {
    const pooled = this.boltPools[team].pop();
    if (pooled) return pooled;
    const mesh = new THREE.Mesh(this.boltGeometry, this.boltMaterials[team].core);
    const inner = new THREE.Mesh(this.innerGlowGeometry, this.boltMaterials[team].inner);
    const outer = new THREE.Mesh(this.outerGlowGeometry, this.boltMaterials[team].outer);
    inner.renderOrder = 6;
    outer.renderOrder = 5;
    mesh.add(inner, outer);
    return mesh;
  }

  // ------------------------------------------------------------- reset & squad orders

  private removeRig(actor: Actor): void {
    this.scene.remove(actor.rig.root);
    const { shield, root } = actor.rig;
    if (shield) {
      shield.geometry.dispose();
      (shield.material as THREE.Material).dispose();
    }
    root.traverse(o => { if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose(); });
  }

  /** Clear all actors, bolts, rockets, and squad orders for instant in-memory restarts/checkpoints. */
  reset(): void {
    for (const actor of this.actors) {
      if (actor.cover) actor.cover.taken = false;
      this.removeRig(actor);
    }
    this.actors.length = 0;
    this.targetMeshes.length = 0;
    for (const bolt of this.bolts) {
      this.scene.remove(bolt.mesh);
      this.boltPools[bolt.team].push(bolt.mesh);
    }
    this.bolts.length = 0;
    for (const rocket of this.rockets) {
      this.scene.remove(rocket.mesh);
    }
    this.rockets.length = 0;
    this.squadOrder = "follow";
    this.squadOrderPoint = null;
    this.squadFocus = null;
  }

  setSquadOrder(order: SquadOrder, point: THREE.Vector2 | null, focus: Actor | null): void {
    this.squadOrder = order;
    this.squadOrderPoint = point ? point.clone() : null;
    this.squadFocus = focus && focus.alive ? focus : null;

    const living = this.actors.filter((a) => a.alive && a.team === "republic");
    living.forEach((clone, idx) => {
      clone.aggressive = order === "assault";
      if (order === "follow") {
        if (clone.cover) { clone.cover.taken = false; clone.cover = null; }
        const angle = (idx / Math.max(1, living.length)) * Math.PI * 2;
        const goal = new THREE.Vector2(
          this.player.position.x + Math.cos(angle) * 3.2,
          this.player.position.z + Math.sin(angle) * 3.2,
        );
        this.routeActorToPoint(clone, goal);
      } else if (order === "hold" && point) {
        const z = this.nav.zoneAt(point.x, point.y);
        const targetZone = z >= 0 ? z : clone.zone;
        const covers = this.world.allyCover[targetZone];
        const nearCover = this.freeCoverNear(covers, point, 10);
        if (clone.cover) clone.cover.taken = false;
        if (nearCover) {
          nearCover.taken = true;
          clone.cover = nearCover;
          this.routeActorToPoint(clone, nearCover.position);
        } else {
          clone.cover = null;
          const angle = (idx / Math.max(1, living.length)) * Math.PI * 2;
          this.routeActorToPoint(clone, new THREE.Vector2(point.x + Math.cos(angle) * 2.6, point.y + Math.sin(angle) * 2.6));
        }
      } else if (order === "assault" && point) {
        if (clone.cover) { clone.cover.taken = false; clone.cover = null; }
        const angle = (idx / Math.max(1, living.length)) * Math.PI * 2;
        const offset = new THREE.Vector2(Math.cos(angle) * 3.5, Math.sin(angle) * 3.5);
        this.routeActorToPoint(clone, point.clone().add(offset));
        if (this.squadFocus) clone.target = this.squadFocus;
      }
    });
  }

  private routeActorToPoint(actor: Actor, goal: THREE.Vector2): void {
    const here = new THREE.Vector2(actor.position.x, actor.position.z);
    const fromZone = Math.max(0, this.nav.zoneAt(here.x, here.y));
    const toZone = this.nav.zoneAt(goal.x, goal.y);
    const destZone = toZone >= 0 ? toZone : fromZone;
    actor.path = fromZone === destZone ? [goal.clone()] : [...this.nav.route(fromZone, destZone, here, false), goal.clone()];
    actor.zone = destZone;
    actor.state = "path";
    actor.bestDistance = Infinity;
    actor.stuckTimer = 0;
  }

  /** Return the living B2-HA Siege Commander boss if one is currently on the battlefield. */
  activeBoss(): Actor | null {
    return this.actors.find((a) => a.alive && a.kind === "b2_boss") ?? null;
  }

  // ------------------------------------------------------------- spawning

  spawn(kind: ActorKind, at: THREE.Vector2, zone: number): Actor {
    const team: Team = kind === "clone" ? "republic" : "separatist";
    const rig = buildRig(kind, kind === "clone" ? (this.cloneVariant++ % 4) - 1 : 0);
    const actor = new Actor(kind, team, rig, zone);
    actor.position.set(at.x, this.nav.heightAt(at.x, at.y) ?? 0, at.y);
    actor.lastPosition.copy(actor.position);
    rig.root.rotation.y = team === "separatist" ? 0 : Math.PI;
    rig.root.traverse((object) => { object.userData.actor = actor; });
    rig.head.traverse((object) => { object.userData.head = true; });
    this.scene.add(rig.root);
    this.actors.push(actor);
    if (team === "separatist") this.targetMeshes.push(...rig.meshes);
    return actor;
  }

  /** Place a droid directly in cover (dug-in defenders). */
  deployDefender(kind: ActorKind, zone: number): Actor | null {
    const cover = kind === "b2_boss" ? null : this.freeCover(this.world.enemyCover[zone], null);
    const point = kind === "b2_boss"
      ? new THREE.Vector2(ZONES[zone].center.x, ZONES[zone].center.y - (ZONES[zone].room ? 18 : 6))
      : cover?.position ?? this.randomPointInZone(zone, -1);
    const actor = this.spawn(kind, point, zone);
    if (cover) { cover.taken = true; actor.cover = cover; }
    actor.aggressive = kind === "b2" || kind === "aqua" || kind === "bx_commando" || kind === "b2_boss";
    actor.state = actor.aggressive ? "advance" : "hold";
    return actor;
  }

  /** Spawn a droid at `from` and march it into cover in `zone`. */
  deployReinforcement(kind: ActorKind, from: THREE.Vector2, fromZone: number, zone: number): Actor {
    const actor = this.spawn(kind, from, fromZone);
    this.sendTo(actor, zone, this.world.enemyCover[zone], Math.random() < .5);
    actor.aggressive = kind === "b2" || kind === "aqua" || kind === "bx_commando" || kind === "b2_boss" || Math.random() < .22;
    if (Math.random() < .25) this.audio.droidLine("roger", actor.position);
    return actor;
  }

  /** Walk a reinforcement out of the landing craft before handing it to normal navigation. */
  deployFromLander(kind: ActorKind, zone: number, stagger = 0): Actor {
    const start = this.world.landerDeployment.start.clone();
    const exit = this.world.landerDeployment.exit.clone();
    const lateral = (Math.random() - .5) * 1.2;
    start.x += lateral;
    exit.x += lateral * .45;
    start.z -= stagger * .85;
    return this.deployAlong(kind, start, exit, 3, zone);
  }

  /** Walk a reinforcement out of a service door in an indoor sector. */
  deployFromDoor(kind: ActorKind, door: SpawnDoor, zone: number): Actor {
    const start = new THREE.Vector3(door.start.x, 0, door.start.y);
    const exit = new THREE.Vector3(door.exit.x, 0, door.exit.y);
    return this.deployAlong(kind, start, exit, zone, zone);
  }

  private deployAlong(kind: ActorKind, start: THREE.Vector3, exit: THREE.Vector3, spawnZone: number, zone: number): Actor {
    const actor = this.spawn(kind, new THREE.Vector2(start.x, start.z), spawnZone);
    actor.position.y = start.y;
    actor.lastPosition.copy(actor.position);
    actor.zone = zone;
    actor.state = "deploy";
    actor.deployment = { start, exit, targetZone: zone, preferSide: Math.random() < .5 };
    actor.aggressive = kind === "b2" || kind === "aqua" || kind === "bx_commando" || kind === "b2_boss" || Math.random() < .22;
    return actor;
  }

  spawnClone(at: THREE.Vector2, zone: number): Actor {
    const actor = this.spawn("clone", at, zone);
    const cover = this.freeCover(this.world.allyCover[zone], at);
    if (cover) { cover.taken = true; actor.cover = cover; actor.path = [cover.position.clone()]; actor.state = "path"; }
    return actor;
  }

  /** Order every living clone to cover positions in `zone`. */
  moveAllies(zone: number): void {
    this.squadOrder = "follow";
    this.squadOrderPoint = null;
    this.squadFocus = null;
    for (const actor of this.actors) {
      if (!actor.alive || actor.team !== "republic") continue;
      actor.aggressive = false;
      this.sendTo(actor, zone, this.world.allyCover[zone], false);
    }
  }

  /** Surviving droids in `fromZone` fall back to `toZone`. */
  retreat(fromZone: number, toZone: number): number {
    let count = 0;
    for (const actor of this.actors) {
      if (!actor.alive || actor.team !== "separatist" || actor.zone !== fromZone) continue;
      this.sendTo(actor, toZone, this.world.enemyCover[toZone], Math.random() < .5);
      actor.state = "retreat";
      count++;
      if (count === 1) this.audio.droidLine(Math.random() < .7 ? "retreat" : "uhoh", actor.position);
    }
    return count;
  }

  private sendTo(actor: Actor, zone: number, covers: CoverPoint[], preferSide: boolean): void {
    if (actor.cover) actor.cover.taken = false;
    const here = new THREE.Vector2(actor.position.x, actor.position.z);
    const cover = this.freeCover(covers, actor.team === "separatist" ? null : here);
    const goal = cover?.position.clone() ?? this.randomPointInZone(zone, actor.team === "separatist" ? -1 : 1);
    if (cover) cover.taken = true;
    actor.cover = cover;
    const currentZone = this.nav.zoneAt(here.x, here.y);
    const fromZone = currentZone >= 0 ? currentZone : actor.zone;
    actor.path = fromZone === zone ? [goal] : [...this.nav.route(fromZone, zone, here, preferSide), goal];
    actor.zone = zone;
    actor.state = "path";
    actor.bestDistance = Infinity;
    actor.stuckTimer = 0;
  }

  private freeCover(covers: CoverPoint[], near: THREE.Vector2 | null): CoverPoint | null {
    const free = covers.filter((cover) => !cover.taken);
    if (!free.length) return null;
    if (near) {
      free.sort((a, b) => a.position.distanceToSquared(near) - b.position.distanceToSquared(near));
      return free[Math.floor(Math.random() * Math.min(3, free.length))];
    }
    return free[Math.floor(Math.random() * free.length)];
  }

  private freeCoverNear(covers: CoverPoint[], near: THREE.Vector2, maxRadius: number): CoverPoint | null {
    const maxSq = maxRadius * maxRadius;
    const free = covers.filter((c) => !c.taken && c.position.distanceToSquared(near) <= maxSq);
    if (!free.length) return null;
    free.sort((a, b) => a.position.distanceToSquared(near) - b.position.distanceToSquared(near));
    return free[0];
  }

  randomPointInZone(zone: number, side: number): THREE.Vector2 {
    const z = ZONES[zone];
    for (let i = 0; i < 30; i++) {
      let p: THREE.Vector2;
      if (z.room) {
        const along = (Math.random() * 2 - 1) * .6 + side * .3;
        p = new THREE.Vector2(z.center.x + (Math.random() * 2 - 1) * (z.room.hw - 1.5), z.center.y + along * (z.room.hd - 1.5));
      } else {
        const angle = Math.random() * Math.PI * 2, radius = Math.sqrt(Math.random()) * (z.radius - 2.5);
        p = new THREE.Vector2(z.center.x + Math.cos(angle) * radius, z.center.y + Math.sin(angle) * radius * .6 + side * z.radius * .3);
      }
      if (this.nav.canStand(p.x, p.y, .4, this.nav.groundAt(p.x, p.y) ?? 0)) return p;
    }
    return z.center.clone();
  }

  /** Bring droid hit meshes up to date with this frame's animation before raycasting against them. */
  refreshHitboxes(): void {
    for (const actor of this.actors) if (actor.alive && actor.team === "separatist") actor.rig.root.updateMatrixWorld(true);
  }

  aliveCount(team: Team, zone?: number): number {
    return this.actors.filter((actor) => actor.alive && actor.team === team && (zone === undefined || actor.zone === zone)).length;
  }

  // ------------------------------------------------------------- combat

  fireBolt(origin: THREE.Vector3, direction: THREE.Vector3, team: Team, damage: number, speed: number, fromPlayer: boolean, length = 1): void {
    const mesh = this.boltMesh(team);
    mesh.position.copy(origin);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction);
    mesh.scale.set(1, 1, length);
    mesh.visible = true;
    this.scene.add(mesh);
    this.bolts.push({ mesh, position: origin.clone(), velocity: direction.clone().multiplyScalar(speed), team, damage, ttl: 2.4, fromPlayer, whizzed: false });
  }

  /** Visual-only bolt for hitscan player shots. Travels from the muzzle to the hit point. */
  tracer(origin: THREE.Vector3, end: THREE.Vector3, team: Team, speed = 240, widthScale = 1): void {
    const direction = end.clone().sub(origin);
    const distance = direction.length();
    if (distance < .5) return;
    direction.divideScalar(distance);
    const mesh = this.boltMesh(team);
    mesh.position.copy(origin);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction);
    mesh.scale.set(widthScale, widthScale, 1.25);
    mesh.visible = true;
    this.scene.add(mesh);
    this.bolts.push({ mesh, position: origin.clone(), velocity: direction.multiplyScalar(speed), team, damage: 0, ttl: distance / speed, fromPlayer: true, whizzed: true });
  }

  private fireRocket(origin: THREE.Vector3, direction: THREE.Vector3): void {
    const group = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(.04, .048, .36, 8).rotateX(Math.PI / 2), this.rocketBodyMat);
    const flame = new THREE.Mesh(new THREE.ConeGeometry(.075, .28, 8).rotateX(-Math.PI / 2), this.rocketFlameMat);
    flame.position.z = -.28;
    group.add(body, flame);
    group.position.copy(origin);
    group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction);
    this.scene.add(group);
    this.rockets.push({ mesh: group, position: origin.clone(), velocity: direction.clone().multiplyScalar(27), ttl: 4.5, smokeTimer: 0 });
    this.audio.rocketLaunch(origin);
    this.effects.flash(origin, 0xff7a28, 70, .14, 10);
  }

  damageActor(actor: Actor, amount: number, direction: THREE.Vector3, byPlayer: boolean, headshot: boolean, opts?: DamageOptions): void {
    if (!actor.alive) return;
    const chest = actor.position.clone().setY(actor.position.y + actor.height * .62);
    let remaining = amount;
    let hitShield = false;

    if (actor.shieldActive || (opts?.isEmp && actor.shield > 0)) {
      hitShield = true;
      const mult = opts?.isEmp ? 6 : (opts?.shieldMult ?? 1);
      const shieldDmg = opts?.isEmp ? actor.shield + 40 : amount * mult;
      actor.shield -= shieldDmg;
      actor.shieldRegenDelay = opts?.isEmp ? 9.5 : 6.5;
      const field = actor.rig.shieldUniforms;
      if (field) {
        field.uHit.value = 1;
        field.uImpact.value.copy(direction).normalize().negate().applyAxisAngle(THREE.Object3D.DEFAULT_UP, -actor.rig.root.rotation.y);
      }
      this.effects.sparksAt(chest, direction.clone().negate(), BOLT_COLORS.blue, 14, 6);

      if (actor.shield <= 0) {
        const overflow = Math.max(0, -actor.shield / Math.max(1, mult));
        actor.shield = 0;
        if (actor.rig.shield) actor.rig.shield.visible = false;
        this.audio.shieldBreak(chest);
        this.effects.flash(chest, 0x52c8ff, 95, .22, 10);
        this.effects.sparksAt(chest, new THREE.Vector3(0, 1, 0), BOLT_COLORS.blue, 28, 8);
        remaining = overflow;
      } else {
        this.audio.shieldHit(chest);
        remaining = 0;
      }
    }

    if (opts?.isEmp && actor.team === "separatist") {
      actor.stunTimer = Math.max(actor.stunTimer, actor.kind === "b2_boss" ? 1.8 : 3.4);
      actor.sniperCharge = 0;
      if (actor.rig.laserSight) actor.rig.laserSight.visible = false;
    }

    if (remaining > 0) {
      actor.hp -= remaining;
      actor.flinch = 1;
    }

    if (byPlayer && actor.team === "separatist") {
      this.events.droidHitByPlayer(actor, headshot && !hitShield, hitShield);
    }

    // B2-HA Boss Phase 2 transition at 50% HP
    if (actor.kind === "b2_boss" && actor.bossPhase === 1 && actor.hp > 0 && actor.hp <= actor.maxHp * .5) {
      actor.bossPhase = 2;
      actor.maxShield = 460;
      actor.shield = 460;
      actor.shieldRegenDelay = 8;
      if (actor.rig.shield) actor.rig.shield.visible = true;
      if (actor.rig.shieldUniforms) actor.rig.shieldUniforms.uHit.value = 1;
      this.audio.empBlast(chest);
      this.effects.flash(chest, 0x56d0ff, 140, .35, 14);
      this.effects.addShake(.55);
      this.events.bossPhase2?.(actor);
    }

    if (actor.hp <= 0) this.kill(actor, direction, byPlayer, headshot, amount);
    else if (actor.state === "hold" && actor.team === "separatist" && Math.random() < .25) actor.peekTimer = 0;
  }

  private kill(actor: Actor, direction: THREE.Vector3, byPlayer: boolean, headshot: boolean, amount: number): void {
    actor.alive = false;
    actor.state = "dead";
    if (actor.cover) actor.cover.taken = false;
    if (actor.rig.laserSight) actor.rig.laserSight.visible = false;
    if (actor.rig.shield) actor.rig.shield.visible = false;
    if (this.squadFocus === actor) this.squadFocus = null;

    const chest = actor.position.clone().setY(actor.position.y + actor.height * .65);
    const heavy = actor.kind === "b2" || actor.kind === "droideka" || actor.kind === "b2_boss" || actor.kind === "aqua";
    if (actor.team === "separatist") {
      for (const mesh of actor.rig.meshes) {
        const index = this.targetMeshes.indexOf(mesh);
        if (index >= 0) this.targetMeshes.splice(index, 1);
      }
      this.effects.sparksAt(chest, new THREE.Vector3(0, 1, 0), new THREE.Color(5, 2.4, .8), actor.kind === "b2_boss" ? 90 : heavy ? 46 : 24, 6);
      this.effects.flash(chest, 0xff9a40, actor.kind === "b2_boss" ? 220 : heavy ? 120 : 40, .28, 12);
      this.effects.smoke(chest, 1.0, 2.4, 0x26292c, .7, .5);
      if (actor.kind === "b2_boss") {
        this.effects.explosion(chest, 1.35);
        this.audio.explosion(chest, 1.4);
        this.effects.addShake(1.1);
      } else if (actor.kind === "b2" || actor.kind === "droideka") {
        this.effects.explosion(chest, .55);
      }
      this.effects.shatter(actor.rig.pieces(), direction.clone().setY(0).normalize(), Math.min(2.6, .8 + amount / 50));
      this.removeRig(actor);
      this.audio.droidBreak(chest, heavy);
      this.events.droidKilled(actor, byPlayer, headshot);
      this.actors.splice(this.actors.indexOf(actor), 1);
    } else {
      actor.deadTime = 0;
      this.events.cloneKilled(actor);
    }
  }

  explode(position: THREE.Vector3, radius: number, damage: number, byPlayer: boolean): void {
    this.effects.explosion(position, 1);
    this.audio.explosion(position, 1.2);
    for (const actor of this.actors.slice()) {
      if (!actor.alive) continue;
      const center = actor.position.clone().setY(actor.position.y + actor.height * .5);
      const distance = center.distanceTo(position);
      if (distance > radius) continue;
      const falloff = 1 - distance / radius;
      this.damageActor(actor, damage * (.25 + .75 * falloff), center.sub(position).normalize(), byPlayer, false);
    }
    const playerCenter = this.player.position.clone().setY(this.player.position.y + 1);
    const pd = playerCenter.distanceTo(position);
    if (pd < radius) this.events.playerHit(damage * .45 * (1 - pd / radius), position);
    this.effects.addShake(THREE.MathUtils.clamp(1.4 - pd / 25, 0, 1.2));
  }

  /** EMP "Droid Popper" detonation: collapses deflector shields, stuns droids, spares clones. */
  empExplode(position: THREE.Vector3, radius: number, byPlayer: boolean): void {
    this.effects.empShockwave(position, 1.05);
    this.audio.empBlast(position);
    for (const actor of this.actors.slice()) {
      if (!actor.alive || actor.team !== "separatist") continue;
      const center = actor.position.clone().setY(actor.position.y + actor.height * .5);
      const distance = center.distanceTo(position);
      if (distance > radius) continue;
      const falloff = 1 - distance / radius;
      const ionDamage = 90 * (.4 + .6 * falloff);
      this.damageActor(actor, ionDamage, center.sub(position).normalize(), byPlayer, false, { isEmp: true });
    }
    const pd = this.player.position.distanceTo(position);
    this.effects.addShake(THREE.MathUtils.clamp(.65 - pd / 28, 0, .6));
  }

  // ------------------------------------------------------------- update

  update(delta: number, time: number): void {
    for (const actor of this.actors.slice()) {
      if (actor.alive) this.think(actor, delta, time);
      else this.animateDead(actor, delta);
    }
    this.separate();
    this.updateBolts(delta);
    this.updateRockets(delta);
  }

  private chooseTarget(actor: Actor): Target | null {
    let best: Target | null = null, bestScore = Infinity;
    const consider = (candidate: Target, bias: number) => {
      if (!candidate.alive) return;
      const score = candidate.position.distanceTo(actor.position) * bias;
      if (score < bestScore && score < 95) { bestScore = score; best = candidate; }
    };
    if (actor.team === "separatist") {
      consider(this.player, actor.kind === "b2_boss" || actor.kind === "bx_commando" ? .55 : .7);
      for (const other of this.actors) if (other.team === "republic" && other.alive) consider(other, 1 + Math.random() * .2);
    } else {
      for (const other of this.actors) {
        if (other.team !== "separatist" || !other.alive) continue;
        let bias = other.state === "retreat" ? 1.3 : 1;
        if (this.squadFocus && other === this.squadFocus) bias *= .42;
        if (other.kind === "b2_boss") bias *= .72;
        consider(other, bias);
      }
    }
    return best;
  }

  private think(actor: Actor, delta: number, time: number): void {
    const stats = actor.stats;

    // Destroyers travel folded between positions. No firing or shield protection
    // until all three feet have redeployed. Stowed charge can still be drained by EMP.
    if (actor.kind === "droideka") {
      const rolling = actor.stunTimer <= 0 && (actor.state === "retreat" || actor.state === "path") && actor.path.length > 0;
      actor.fold = THREE.MathUtils.clamp(actor.fold + (rolling ? 1 : -1) * delta * 2.6, 0, 1);
      actor.height = actor.rig.height - actor.fold * .51;
    }
    // Update shield shader & regeneration
    if (actor.rig.shieldUniforms) {
      actor.rig.shieldUniforms.uTime.value = time;
      actor.rig.shieldUniforms.uHit.value = Math.max(0, actor.rig.shieldUniforms.uHit.value - delta * 4.5);
    }
    if (actor.maxShield > 0 && actor.shield < actor.maxShield && actor.stunTimer <= 0) {
      actor.shieldRegenDelay = Math.max(0, actor.shieldRegenDelay - delta);
      if (actor.shieldRegenDelay <= 0) {
        actor.shield = Math.min(actor.maxShield, actor.shield + delta * 34);
      }
    }

    if (actor.rig.shield && actor.rig.shieldUniforms) {
      actor.rig.shield.visible = actor.shieldActive;
      actor.rig.shieldUniforms.uStrength.value = actor.shield / Math.max(1, actor.maxShield);
    }

    // EMP stun state: droid spasms with blue sparks and cannot move or fire
    if (actor.stunTimer > 0) {
      actor.stunTimer = Math.max(0, actor.stunTimer - delta);
      actor.stunSparkTimer -= delta;
      if (actor.stunSparkTimer <= 0) {
        actor.stunSparkTimer = .14 + Math.random() * .16;
        const chest = actor.position.clone().setY(actor.position.y + actor.height * .65);
        this.effects.sparksAt(chest, new THREE.Vector3(0, 1, 0), BOLT_COLORS.blue, 6, 3.5);
      }
      if (actor.rig.laserSight) actor.rig.laserSight.visible = false;
      actor.velocity.set(0, 0, 0);
      actor.flinch = .55 + Math.sin(time * 36) * .45;
      actor.rig.animate({ delta, time: time + actor.walkPhase, phase: actor.walkPhase, fold: actor.fold, stride: 0, aimPitch: actor.aimPitch, crouch: actor.crouch, flinch: actor.flinch, firing: false });
      return;
    }

    actor.retargetTimer -= delta;
    if (actor.retargetTimer <= 0 || !actor.target?.alive) {
      actor.target = this.chooseTarget(actor);
      actor.retargetTimer = .9 + Math.random() * .9;
    }
    const target = actor.target;
    let speed = 0;
    let moved = 0;
    let goal: THREE.Vector2 | null = null;

    // Clones in "follow" order drift up to stay near the player when the player moves far away
    if (actor.team === "republic" && this.squadOrder === "follow" && actor.state === "hold") {
      const distToPlayer = Math.hypot(this.player.position.x - actor.position.x, this.player.position.z - actor.position.z);
      if (distToPlayer > 14) {
        const angle = (actor.walkPhase % (Math.PI * 2));
        this.routeActorToPoint(actor, new THREE.Vector2(this.player.position.x + Math.cos(angle) * 4.5, this.player.position.z + Math.sin(angle) * 4.5));
      }
    }

    if (actor.state === "deploy" && actor.deployment) {
      const deployment = actor.deployment;
      const dx = deployment.exit.x - actor.position.x, dz = deployment.exit.z - actor.position.z;
      const distance = Math.hypot(dx, dz);
      const total = Math.max(.01, deployment.start.distanceTo(deployment.exit));
      const step = Math.min(distance, stats.walk * 1.05 * delta);
      if (distance > .08) {
        const before = actor.position.clone();
        actor.position.x += dx / distance * step;
        actor.position.z += dz / distance * step;
        const progress = THREE.MathUtils.clamp(1 - distance / total, 0, 1);
        actor.position.y = THREE.MathUtils.lerp(deployment.start.y, deployment.exit.y, progress);
        moved = before.distanceTo(actor.position);
        actor.velocity.subVectors(actor.position, before).divideScalar(Math.max(delta, 1e-4));
        goal = new THREE.Vector2(deployment.exit.x, deployment.exit.z);
      } else {
        actor.position.copy(deployment.exit);
        actor.deployment = null;
        this.sendTo(actor, deployment.targetZone, this.world.enemyCover[deployment.targetZone], deployment.preferSide);
      }
    } else if (actor.state === "path" || actor.state === "retreat") {
      goal = actor.path[0] ?? null;
      if (goal && Math.hypot(goal.x - actor.position.x, goal.y - actor.position.z) < (actor.path.length > 1 ? 1.4 : .55)) {
        actor.path.shift();
        actor.bestDistance = Infinity;
        goal = actor.path[0] ?? null;
      }
      if (!goal) {
        actor.state = actor.aggressive ? "advance" : "hold";
      } else speed = actor.state === "retreat" ? stats.run * 1.1 : actor.team === "republic" ? stats.run : stats.walk * 1.25;
    } else if (actor.state === "advance" && target) {
      const d = target.position.distanceTo(actor.position);
      const minRange = actor.kind === "bx_commando" ? 6.5 : actor.kind === "b2_boss" ? 11 : actor.kind === "b2" ? 9 : 13;
      if (actor.kind === "bx_commando") {
        // BX Commando Droid flanks aggressively with sharp lateral strafing
        actor.strafeTimer -= delta;
        if (actor.strafeTimer <= 0) {
          actor.strafeDir *= -1;
          actor.strafeTimer = 1.2 + Math.random() * 1.5;
        }
        const toTarget = new THREE.Vector2(target.position.x - actor.position.x, target.position.z - actor.position.z);
        const len = Math.max(.01, toTarget.length());
        const forward = toTarget.clone().divideScalar(len);
        const side = new THREE.Vector2(-forward.y, forward.x).multiplyScalar(actor.strafeDir);
        const moveVec = forward.multiplyScalar(d > minRange ? 1 : -.2).addScaledVector(side, .85).normalize();
        goal = new THREE.Vector2(actor.position.x + moveVec.x * 4, actor.position.z + moveVec.y * 4);
        speed = stats.run * .85;
      } else if (d > minRange) {
        goal = new THREE.Vector2(target.position.x, target.position.z);
        speed = actor.kind === "b2_boss" && actor.bossPhase === 2 ? stats.run : stats.walk;
      }
    } else if (actor.state === "hold") {
      actor.peekTimer -= delta;
      if (actor.peekTimer <= 0) {
        actor.peekOffset = actor.peekOffset === 0 ? (Math.random() < .5 ? -1 : 1) * (.8 + Math.random() * .6) : 0;
        actor.peekTimer = actor.peekOffset === 0 ? 1.2 + Math.random() * 2 : 2 + Math.random() * 2.5;
      }
      if (actor.cover) {
        const side = actor.team === "separatist" ? 1 : -1;
        const g = actor.cover.position.clone().add(new THREE.Vector2(actor.peekOffset * side, 0));
        if (g.distanceTo(new THREE.Vector2(actor.position.x, actor.position.z)) > .25) { goal = g; speed = stats.walk * .7; }
        else actor.bestDistance = Infinity;
      }
      if (actor.noSightTimer > 5) {
        actor.noSightTimer = 0;
        if (actor.team === "separatist" && actor.kind !== "b1_sniper" && Math.random() < .5) actor.state = "advance";
        else if (actor.team === "separatist") this.sendTo(actor, actor.zone, this.world.enemyCover[actor.zone], false);
      }
    }

    if (actor.fold > 0 && speed > 0) speed = 6.3 * actor.fold;
    // Locomotion.
    if (actor.state === "deploy") {
      // Scripted ramp walk already moved the actor
    } else if (goal && speed > 0) {
      const dx = goal.x - actor.position.x, dz = goal.y - actor.position.z;
      const distance = Math.hypot(dx, dz);
      const step = Math.min(distance, speed * delta);
      if (distance > 1e-3) {
        const before = actor.position.clone();
        const startX = actor.position.x, startZ = actor.position.z;
        this.nav.move(actor.position, dx / distance * step, dz / distance * step, actor.radius);
        if (Math.hypot(actor.position.x - startX, actor.position.z - startZ) < step * .3) {
          const sx = -dz / distance, sz = dx / distance;
          if (!this.nav.move(actor.position, sx * actor.sidestep * step, sz * actor.sidestep * step, actor.radius)) actor.sidestep *= -1;
        }
        moved = before.distanceTo(actor.position);
        actor.velocity.subVectors(actor.position, before).divideScalar(Math.max(delta, 1e-4));
      }
      if (distance < actor.bestDistance - .3) {
        actor.bestDistance = distance;
        actor.stuckTimer = 0;
      } else {
        actor.stuckTimer += delta;
        if (actor.stuckTimer > 2.5) {
          actor.stuckTimer = 0;
          actor.bestDistance = Infinity;
          if (actor.path.length) actor.path.shift();
          else actor.peekOffset = 0;
        }
      }
    } else actor.velocity.set(0, 0, 0);

    if (actor.state !== "deploy") {
      const ground = this.nav.supportAt(actor.position.x, actor.position.z, actor.radius * .6) ?? actor.position.y;
      actor.position.y = THREE.MathUtils.lerp(actor.position.y, ground, Math.min(1, delta * 12));
    }

    // Facing and aim.
    let facing = actor.rig.root.rotation.y;
    let aimPitch = 0;
    if ((actor.state === "deploy" || actor.fold > 0) && goal) {
      facing = Math.atan2(goal.x - actor.position.x, goal.y - actor.position.z);
    } else if (target && (actor.state !== "retreat" && actor.state !== "path" || moved < .02 || actor.team === "republic" || actor.aggressive)) {
      const dx = target.position.x - actor.position.x, dz = target.position.z - actor.position.z;
      facing = Math.atan2(dx, dz);
      const dy = target.position.y + target.height * .6 - (actor.position.y + actor.height * .75);
      aimPitch = -Math.atan2(dy, Math.hypot(dx, dz));
    } else if (goal) facing = Math.atan2(goal.x - actor.position.x, goal.y - actor.position.z);
    actor.rig.root.rotation.y = dampAngle(actor.rig.root.rotation.y, facing, delta * 8);
    actor.aimPitch = THREE.MathUtils.lerp(actor.aimPitch, aimPitch, Math.min(1, delta * 6));

    // Shooting & Special Weapons.
    const canShoot = actor.fold === 0 && Boolean(target) && actor.state !== "deploy" && actor.state !== "retreat" && (actor.state !== "path" || actor.team === "republic" || actor.aggressive);
    actor.fireTimer -= delta;
    let firing = false;

    // B2-HA Boss Concussion Wrist-Rocket Salvo
    if (actor.kind === "b2_boss" && canShoot && target && actor.rig.rocketMuzzle) {
      actor.rocketCooldown -= delta;
      if (actor.rocketCooldown <= 0) {
        const rm = actor.rig.rocketMuzzle.getWorldPosition(new THREE.Vector3());
        const aim = target.position.clone().setY(target.position.y + target.height * .55);
        if (aim.distanceTo(rm) < 75 && this.lineOfSight(rm, aim)) {
          const dir = aim.sub(rm).normalize();
          this.fireRocket(rm, dir);
          actor.rocketCooldown = actor.bossPhase === 2 ? 4.6 : 6.4;
        } else {
          actor.rocketCooldown = 1.2;
        }
      }
    }

    // B1 Marksman Laser Sight Telegraph before firing
    if (actor.kind === "b1_sniper" && actor.rig.laserSight) {
      if (canShoot && target && actor.fireTimer <= .85) {
        const muzzle = actor.rig.muzzle.getWorldPosition(new THREE.Vector3());
        const aimPoint = target.position.clone().setY(target.position.y + target.height * .72);
        const dist = aimPoint.distanceTo(muzzle);
        if (dist < 90 && this.lineOfSight(muzzle, aimPoint)) {
          actor.rig.laserSight.visible = true;
          actor.rig.laserSight.lookAt(aimPoint);
          actor.rig.laserSight.scale.set(1, 1, Math.min(dist, 90));
        } else {
          actor.rig.laserSight.visible = false;
        }
      } else {
        actor.rig.laserSight.visible = false;
      }
    }

    if (canShoot && actor.fireTimer <= 0 && target) {
      const port = actor.burstLeft % 2 && actor.rig.alternateMuzzle ? actor.rig.alternateMuzzle : actor.rig.muzzle;
      const muzzle = port.getWorldPosition(new THREE.Vector3());
      const aimPoint = target.position.clone().setY(target.position.y + target.height * (.55 + Math.random() * .3));
      const flight = aimPoint.distanceTo(muzzle) / stats.boltSpeed;
      aimPoint.addScaledVector(target.velocity, flight * (.4 + Math.random() * .45));
      const distance = aimPoint.distanceTo(muzzle);
      const eyes = actor.position.clone().setY(actor.position.y + actor.height * .85);
      if (distance < 92 && this.lineOfSight(eyes, aimPoint) && this.lineOfSight(muzzle, aimPoint)) {
        actor.noSightTimer = 0;
        const direction = aimPoint.sub(muzzle).normalize();
        const moving = target.velocity.lengthSq() > 4 ? 1.32 : 1;
        const range = 1 + Math.max(0, distance - 18) / 38;
        const skill = actor.team === "separatist" ? 1 / this.difficulty : (this.squadOrder === "hold" ? .82 : 1);
        const spread = THREE.MathUtils.degToRad(stats.spread * moving * range * skill);
        jitter(direction, spread);
        const damage = stats.damage * (actor.team === "separatist" ? this.difficulty : 1);
        const boltLength = actor.kind === "b1_sniper" ? 1.9 : actor.kind === "b2_boss" ? 1.45 : 1;
        this.fireBolt(muzzle, direction, actor.team, damage, stats.boltSpeed, false, boltLength);
        this.audio.blaster(stats.voice, muzzle);
        this.effects.glow(muzzle, actor.team === "separatist" ? BOLT_COLORS.red.clone().multiplyScalar(.25) : BOLT_COLORS.blue.clone().multiplyScalar(.25), .55, .06);
        firing = true;
        if (actor.burstLeft <= 0) actor.burstLeft = stats.burst;
        actor.burstLeft--;
        const cdScale = actor.team === "republic" && this.squadOrder === "hold" ? .85 : (actor.kind === "b2_boss" && actor.bossPhase === 2 ? .78 : 1);
        actor.fireTimer = actor.burstLeft > 0 ? stats.burstGap : THREE.MathUtils.randFloat(...stats.cooldown) * cdScale;
      } else {
        actor.noSightTimer += .35;
        actor.fireTimer = .35;
      }
    }

    // Animation.
    const stride = THREE.MathUtils.clamp(moved / Math.max(delta, 1e-4) / 3, 0, actor.fold ? 2.1 : 1.3);
    const lastStep = Math.floor(actor.walkPhase / Math.PI);
    actor.walkPhase += moved * (actor.kind === "aqua" ? 3.9 : actor.kind === "bx_commando" ? 5.65 : 3.4);
    const heavyFoot = actor.kind === "b2" || actor.kind === "b2_boss" || actor.kind === "droideka" || actor.kind === "aqua";
    if (actor.team === "separatist" && !actor.fold && Math.floor(actor.walkPhase / Math.PI) !== lastStep) this.audio.droidStep(actor.position, heavyFoot);
    const noCrouch = actor.kind === "aqua" || actor.kind === "b2" || actor.kind === "droideka" || actor.kind === "b2_boss";
    const wantCrouch = actor.state === "hold" && actor.peekOffset === 0 && !firing && !noCrouch && actor.fireTimer > .4 ? 1 : 0;
    actor.crouch = THREE.MathUtils.lerp(actor.crouch, wantCrouch, Math.min(1, delta * 5));
    actor.height = actor.rig.height * (1 - actor.crouch * .3) - actor.fold * .51;
    actor.flinch = Math.max(0, actor.flinch - delta * 5);
    const yaw = actor.rig.root.rotation.y;
    const { x, z } = actor.velocity;
    const distance = Math.max(.001, Math.hypot(x, z));
    const side = (x * Math.cos(yaw) - z * Math.sin(yaw)) / distance;
    const forward = (z * Math.cos(yaw) + x * Math.sin(yaw)) / distance;
    actor.rig.animate({ delta, time: time + actor.walkPhase, phase: actor.walkPhase, fold: actor.fold, stride, side, forward, aimPitch: actor.aimPitch, crouch: actor.crouch, flinch: actor.flinch, firing });
  }

  private animateDead(actor: Actor, delta: number): void {
    actor.deadTime += delta;
    actor.rig.animateDeath(actor.deadTime, delta);
    if (actor.deadTime > 30) {
      this.removeRig(actor);
      this.actors.splice(this.actors.indexOf(actor), 1);
    }
  }

  private separate(): void {
    const list = this.actors;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (!a.alive || a.state === "deploy") continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (!b.alive || b.state === "deploy") continue;
        const dx = b.position.x - a.position.x, dz = b.position.z - a.position.z;
        const d = Math.hypot(dx, dz), min = a.radius + b.radius + .15;
        if (d > 1e-4 && d < min) {
          const push = (min - d) * .5;
          this.nav.move(a.position, -dx / d * push, -dz / d * push, a.radius);
          this.nav.move(b.position, dx / d * push, dz / d * push, b.radius);
        }
      }
    }
  }

  lineOfSight(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const direction = to.clone().sub(from);
    const distance = direction.length();
    if (distance < .01) return true;
    raycaster.set(from, direction.divideScalar(distance));
    raycaster.far = Math.max(0, distance - .12);
    return raycaster.intersectObjects(this.world.shootables, false).length === 0;
  }

  private updateRockets(delta: number): void {
    const shootables = this.allShootables();
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.ttl -= delta;
      const step = r.velocity.length() * delta;
      const dir = r.velocity.clone().normalize();
      raycaster.set(r.position, dir);
      raycaster.far = step + .25;
      const hit = raycaster.intersectObjects(shootables, false)[0];

      let exploded = false;
      if (hit) {
        r.position.copy(hit.point);
        exploded = true;
      } else {
        r.position.addScaledVector(r.velocity, delta);
        r.mesh.position.copy(r.position);
        const pCenter = this.player.position.clone().setY(this.player.position.y + 1);
        if (this.player.alive && pCenter.distanceTo(r.position) < 1.35) exploded = true;
        if (!exploded) {
          for (const ally of this.actors) {
            if (!ally.alive || ally.team !== "republic") continue;
            if (ally.position.clone().setY(ally.position.y + 1).distanceTo(r.position) < 1.2) {
              exploded = true;
              break;
            }
          }
        }
      }

      r.smokeTimer -= delta;
      if (!exploded && r.smokeTimer <= 0) {
        r.smokeTimer = .04;
        this.effects.smoke(r.position.clone(), .32, .85, 0x3b4046, .5, .45);
      }

      if (exploded || r.ttl <= 0) {
        if (exploded) this.explode(r.position.clone(), 5.4, 48 * this.difficulty, false);
        this.scene.remove(r.mesh);
        this.rockets.splice(i, 1);
      }
    }
  }

  private updateBolts(delta: number): void {
    const shootables = this.allShootables();
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const bolt = this.bolts[i];
      const step = bolt.velocity.length() * delta;
      const direction = this.tmp.copy(bolt.velocity).normalize();
      let hitT = Math.min(1, bolt.ttl / Math.max(delta, 1e-4));
      let hitActor: Target | null = null;
      let hitNormal: THREE.Vector3 | null = null;
      let hitObject: THREE.Object3D | null = null;
      let headshot = false;

      if (bolt.damage > 0) {
        raycaster.set(bolt.position, direction);
        raycaster.far = step;
        const hit = raycaster.intersectObjects(shootables, false)[0];
        if (hit) {
          hitT = hit.distance / step;
          hitNormal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : direction.clone().negate();
          hitObject = hit.object;
        }
        const candidates: Target[] = bolt.team === "separatist" ? [this.player, ...this.actors.filter((a) => a.team === "republic")] : this.actors.filter((a) => a.team === "separatist");
        for (const candidate of candidates) {
          if (!candidate.alive) continue;
          const t = capsuleHit(bolt.position, bolt.velocity, delta, candidate);
          if (t !== null && t < hitT) {
            hitT = t;
            hitActor = candidate;
            hitNormal = null;
            hitObject = null;
            const y = bolt.position.y + bolt.velocity.y * delta * t;
            headshot = y > candidate.position.y + candidate.height * .82;
          }
        }
        if (!bolt.whizzed && bolt.team === "separatist" && hitActor !== this.player) {
          const head = this.player.position.clone().setY(this.player.position.y + this.player.height * .9);
          const toHead = head.clone().sub(bolt.position);
          const along = toHead.dot(direction);
          if (along > 0 && along < step * 1.5 && toHead.addScaledVector(direction, -along).length() < 1.6) {
            bolt.whizzed = true;
            this.events.nearMiss(head);
          }
        }
      }

      const end = bolt.position.clone().addScaledVector(bolt.velocity, delta * hitT);
      bolt.ttl -= delta;
      const finished = hitActor || hitNormal || bolt.ttl <= 0;
      bolt.position.copy(end);
      bolt.mesh.position.copy(end).addScaledVector(direction, -.8 * bolt.mesh.scale.z);
      if (!finished) continue;

      const color = bolt.team === "separatist" ? BOLT_COLORS.red : BOLT_COLORS.blue;
      if (hitActor) {
        if (hitActor === this.player) this.events.playerHit(bolt.damage, end.clone().addScaledVector(direction, -3));
        else {
          const actor = hitActor as Actor;
          this.effects.impact(end, direction.clone().negate(), actor.team === "separatist" ? new THREE.Color(5, 3, 1.2) : color, false);
          this.audio.impact(end, true);
          this.damageActor(actor, bolt.damage * (headshot ? 2 : 1), direction.clone(), false, headshot);
        }
      } else if (hitNormal) {
        if (hitObject && hitObject.userData.destructible && this.events.propHitByBolt) {
          this.events.propHitByBolt(hitObject, end, bolt.damage);
        } else {
          this.effects.impact(end, hitNormal, color, true);
          if (Math.random() < .5) this.audio.impact(end);
        }
      }
      this.scene.remove(bolt.mesh);
      this.boltPools[bolt.team].push(bolt.mesh);
      this.bolts.splice(i, 1);
    }
  }
}

function capsuleHit(origin: THREE.Vector3, velocity: THREE.Vector3, delta: number, target: Target): number | null {
  const sx = velocity.x * delta, sz = velocity.z * delta;
  const ox = origin.x - target.position.x, oz = origin.z - target.position.z;
  const a = sx * sx + sz * sz;
  const r = target.radius;
  let t: number;
  if (a < 1e-8) {
    if (ox * ox + oz * oz > r * r) return null;
    t = 0;
  } else {
    const b = 2 * (ox * sx + oz * sz);
    const c = ox * ox + oz * oz - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t < 0) t = c < 0 ? 0 : -1;
    if (t < 0 || t > 1) return null;
  }
  const y = origin.y + velocity.y * delta * t;
  if (y < target.position.y + .05 || y > target.position.y + target.height) return null;
  return t;
}

function jitter(direction: THREE.Vector3, angle: number): void {
  const r = angle * Math.sqrt(Math.random());
  const theta = Math.random() * Math.PI * 2;
  const up = Math.abs(direction.y) > .95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const u = new THREE.Vector3().crossVectors(direction, up).normalize();
  const v = new THREE.Vector3().crossVectors(direction, u);
  direction.addScaledVector(u, Math.cos(theta) * Math.tan(r)).addScaledVector(v, Math.sin(theta) * Math.tan(r)).normalize();
}

function dampAngle(current: number, target: number, t: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * Math.min(1, t);
}
