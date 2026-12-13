import * as THREE from "three";
import { PointerLockControls } from "three/examples/jsm/controls/PointerLockControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { buildRig, type ActorKind, type Rig } from "./actors";
import { GameAudio } from "./audio";
import { ACTOR_NAMES, Actor, Battle, type Target } from "./battle";
import {
  BRIDGES,
  CHECKPOINTS,
  FACILITY_PHASE,
  PHASES,
  PLAYER_START,
  WAVE_ARENAS,
  ZONES,
  type GameMode,
  type PhaseSpec,
  type Quality,
  type SquadOrder,
  type WeaponId,
} from "./config";
import { BOLT_COLORS, Effects } from "./effects";
import { Environment } from "./environment";
import { Materials } from "./materials";
import { WetReflections } from "./reflections";
import { AmbientOcclusionPass, CompositePass, FlareVisibilityPass, HeatHazePass, ScenePass, VolumetricPass } from "./postfx";
import { EnvironmentProbe } from "./envprobe";
import { loadModels } from "./models";
import { loadSurfaces } from "./surfaces";
import { AirBattle, type Craft } from "./airbattle";
import { STEP_HEIGHT } from "./navigation";
import { Viewmodel, WEAPON_ORDER, WEAPON_SPECS } from "./weapon";
import { RELEASE, THROW_DURATION, createThrowProp, sampleThrow, setPropDistance, type ThrowPose } from "./throwAnimation";
import { World } from "./world";
import { InteractiveWorld, type DestructibleProp, type PickupKind } from "./interactive";
import { commendationRank, loadProgress, recordCampaignVictory, recordSectorCleared, recordWaveRun } from "./progress";

const FLOOD_HAZE = new THREE.Color(1, .86, .66).multiplyScalar(1.6);
const SEARCH_HAZE = new THREE.Color(.8, .9, 1).multiplyScalar(5);
const FIRE_HAZE = new THREE.Color(1, .42, .12).multiplyScalar(2.5);
const LAMP_HAZE = new THREE.Color(1, .84, .6).multiplyScalar(.8);
const FLOOD_FLARE = new THREE.Color(1, .88, .7);
const SEARCH_FLARE = new THREE.Color(.85, .93, 1);
const FIRE_FLARE = new THREE.Color(1, .5, .2);
const LAMP_FLARE = new THREE.Color(1, .85, .62);
const MOON_DIRECTION = new THREE.Vector3(-34, 44, -90).normalize();
const MOON_COLOR = new THREE.Color(0xc7e7ff);
const LIGHTNING_COLOR = new THREE.Color(0xdcebff);
const OUTDOOR_SKY = new THREE.Color(0x7aa4bb);
const OUTDOOR_GROUND = new THREE.Color(0x06090c);
const INDOOR_SKY = new THREE.Color(0x80a7ed);
const INDOOR_GROUND = new THREE.Color(0x334777);

const EYE_HEIGHT = 1.66;
const CROUCH_EYE = 1.08;
const PLAYER_RADIUS = .36;
const SCOPE_FOV = 20;
const MAX_GRENADES = 4;
const MAX_EMPS = 3;
const SQUAD_SIZE = 4;
const BACTA_COOLDOWN = 18;
const SCAN_COOLDOWN = 16;
const SCAN_DURATION = 5.2;

type PhaseRuntime = {
  index: number;
  spec: PhaseSpec;
  spawned: number;
  supers: number;
  snipers: number;
  aquas: number;
  droidekas: number;
  commandos: number;
  bossSpawned: boolean;
  killed: number;
  state: "fight" | "capture" | "secured";
  reinforceTimer: number;
  capture: number;
  nextDeployed: boolean;
};

type WaveRuntime = {
  arenaIndex: number;
  zone: number;
  wave: number;
  score: number;
  quota: number;
  spawned: number;
  killed: number;
  maxAlive: number;
  spawnTimer: number;
  breakTimer: number;
  bossSpawned: boolean;
  inBreak: boolean;
};

type HeldProp = ReturnType<typeof createThrowProp>;
type Grenade = HeldProp & {
  velocity: THREE.Vector3;
  fuse: number;
  beep: number;
};

const GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uInterior: { value: 0 },
    uDamage: { value: 0 },
    uLowHealth: { value: 0 },
    uFlash: { value: 0 },
    uAds: { value: 0 },
    uRain: { value: .5 },
    uAspect: { value: 16 / 9 },
    uScope: { value: 0 },
    uScopeShift: { value: new THREE.Vector2() },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uInterior, uTime, uDamage, uLowHealth, uFlash, uAds, uRain, uAspect, uScope;
    uniform vec2 uScopeShift;
    varying vec2 vUv;
    const float SCOPE_R = .46;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime * 7.31) * 43758.5453); }
    float stable(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }

    vec3 visorRain(vec2 uv) {
      vec3 result = vec3(0.);
      for (int layer = 0; layer < 3; layer++) {
        float scale = 7. + float(layer) * 6.;
        vec2 g = vec2(uv.x * uAspect, uv.y) * scale + vec2(float(layer) * 3.17, 0.);
        vec2 cell = floor(g);
        vec2 f = fract(g) - .5;
        float seed = stable(cell + float(layer) * 19.7);
        if (seed < .64 - float(layer) * .06) continue;
        float life = fract(uTime * (.09 + seed * .12) + seed * 9.1);
        float runs = step(.82, stable(cell + 5.3));
        vec2 center = vec2((stable(cell + 3.7) - .5) * .55, (stable(cell + 8.1) - .5) * .5 - runs * life * .9);
        float radius = (.07 + .1 * stable(cell + 9.1)) * (1. - life * .55);
        vec2 d = (f - center) * vec2(1., .85);
        float dist = length(d);
        float bead = smoothstep(radius, radius * .55, dist) * smoothstep(1., .75, life) * smoothstep(0., .05, life);
        float trail = runs * smoothstep(.035, 0., abs(f.x - center.x)) * step(center.y, f.y) * step(f.y, center.y + life * .9) * .35 * (1. - life);
        result.xy += -d / scale * bead * 1.4 + vec2(0., .003) * trail;
        result.z += bead * .15 + trail * .1;
      }
      return result;
    }

    void main() {
      vec3 rain = visorRain(vUv) * uRain;
      vec2 uv = vUv + rain.xy;
      vec2 sp = (vUv - .5) * vec2(uAspect, 1.);
      vec2 tube = sp - uScopeShift - vec2(sin(uTime * .9), sin(uTime * 1.6)) * .004 * uScope;
      float sr = length(tube) / SCOPE_R;
      uv += (vUv - .5) * .07 * sr * sr * uScope;
      vec2 c = uv - .5;
      float r2 = dot(c, c);
      float ca = (.00045 + uDamage * .003) * (1. + r2 * 3.) + pow(min(sr, 1.2), 4.) * .009 * uScope;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + c * ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - c * ca).b;
      col += rain.z * .025;
      float luma = dot(col, vec3(.299, .587, .114));
      // A steel-blue toe outside and a deeper indigo fill inside. Protect
      // neutral highlights, where the lightning and the clone plates peak.
      float mids = 4. * luma * (1. - luma);
      vec3 cold = mix(vec3(-.021, .009, .023),vec3(-.018, .002, .062),uInterior);
      col = mix(vec3(luma),col,.89) + cold * mids;
      col += .13 * (col - .5) * mids;
      col = max(vec3(.004,.009,.016), col);
      float desat = uLowHealth * .55;
      col = mix(col, vec3(luma), desat);
      col += vec3(.55, .02, 0.) * uLowHealth * smoothstep(.12, .5, r2) * (.55 + .45 * sin(uTime * 7.));
      col *= 1. - smoothstep(.2, .8, r2) * (.36 + uAds * .25);
      if (uScope > .001) {
        float radius = mix(1.25, SCOPE_R, smoothstep(0., 1., uScope));
        float d = length(tube);
        float lens = 1. - smoothstep(radius - .014 - fwidth(d), radius, d);
        col *= mix(1., .45 + .55 * smoothstep(radius, radius * .5, d), uScope);
        col *= mix(vec3(1.), vec3(.94, 1., 1.05), uScope);
        col += vec3(.06, .09, .11) * smoothstep(.012, 0., abs(d - radius + .01)) * uScope;
        col = mix(vec3(.004, .006, .008), col, mix(1., lens, smoothstep(0., .4, uScope)));

        vec2 q = sp / SCOPE_R;
        float px = fwidth(q.x);
        float thin = px * .9;
        float lineH = 1. - smoothstep(thin, thin + px, abs(q.y));
        float lineV = 1. - smoothstep(thin, thin + px, abs(q.x));
        float gap = step(.04, length(q));
        float cross = max(lineH * step(abs(q.x), .5), lineV * step(abs(q.y), .5)) * gap;
        float post = .014;
        float posts = max((1. - smoothstep(post, post + px, abs(q.y))) * step(.5, abs(q.x)),
                          (1. - smoothstep(post, post + px, abs(q.x))) * step(.5, -q.y));
        float tx = abs(fract(q.x * 10. + .5) - .5) * .1;
        float ty = abs(fract(q.y * 10. + .5) - .5) * .1;
        float ticks = max((1. - smoothstep(thin, thin + px, tx)) * (1. - smoothstep(.016, .016 + px, abs(q.y))) * step(abs(q.x), .45),
                          (1. - smoothstep(thin, thin + px, ty)) * (1. - smoothstep(.024, .024 + px, abs(q.x))) * step(abs(q.y), .45) * step(q.y, 0.));
        ticks *= step(.06, length(q));
        float reticle = max(max(cross, posts), ticks) * lens * smoothstep(.6, 1., uScope);
        col = mix(col, vec3(.008, .01, .012), reticle * .92);
        float dot = 1. - smoothstep(.007, .007 + px, length(q));
        col = mix(col, vec3(1.8, .28, .12), dot * smoothstep(.6, 1., uScope));
        col += vec3(.5, .06, .02) * smoothstep(.04, 0., length(q)) * .25 * smoothstep(.6, 1., uScope);
      }
      col += uFlash * vec3(.05, .07, .09);
      col += (hash(vUv * 931.) - .5) * .012;
      gl_FragColor = vec4(col, 1.);
    }`,
};

const nextFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

export class KaminoGame {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(74, Math.max(1, innerWidth) / Math.max(1, innerHeight), .03, 1600);
  private readonly renderer: THREE.WebGLRenderer;
  private composer!: EffectComposer;
  private bloom!: UnrealBloomPass;
  private envProbe!: EnvironmentProbe;
  private renderDelta = 1 / 60;
  private probeVisibility: boolean[] = [];
  private probeStrength = 1;
  private scenePass!: ScenePass;
  private aoPass!: AmbientOcclusionPass;
  private volumePass!: VolumetricPass;
  private compositePass!: CompositePass;
  private hazePass!: HeatHazePass;
  private flarePass!: FlareVisibilityPass;
  private grade!: ShaderPass;
  private readonly shadowSpots: THREE.SpotLight[] = [];
  private readonly shadowedFloods: Array<THREE.SpotLight | null> = [null, null];
  private floodShadows = false;
  private readonly controls: PointerLockControls;
  private readonly timer = new THREE.Timer();
  private readonly raycaster = new THREE.Raycaster();
  private shoulderView = false;
  private trooper?: Rig;
  private syncTrooper?: () => void;
  private readonly eyePosition = new THREE.Vector3();
  private readonly boom = new THREE.Vector3();
  private lastPoseShot = 0;
  private readonly audio = new GameAudio();
  private readonly viewmodel = new Viewmodel();
  private readonly reflections = new WetReflections();
  private readonly keys = new Set<string>();
  private readonly fog = new THREE.FogExp2(0x0b1b25, .0085);
  private readonly hemi = new THREE.HemisphereLight(OUTDOOR_SKY, OUTDOOR_GROUND, .55);
  private readonly moon = new THREE.DirectionalLight(0xa9d2ff, 1.35);
  private readonly fill = new THREE.PointLight(0xb7d5ff, 0, 18, 1.55);
  private materials!: Materials;
  private world!: World;
  private env!: Environment;
  private effects!: Effects;
  private interactive!: InteractiveWorld;
  private battle!: Battle;
  private air!: AirBattle;

  // Player state
  private readonly feet = PLAYER_START.clone();
  private readonly velocity = new THREE.Vector3();
  private readonly player: Target = { position: this.feet, velocity: this.velocity, height: 1.78, radius: .4, alive: true, team: "republic", isPlayer: true };
  private grounded = true;
  private crouch = 0;
  private health = 100;
  private lastHurt = -10;

  // Multi-weapon & ordnance state
  private activeWeapon: WeaponId = "dc15a";
  private readonly ammoByWeapon: Record<WeaponId, number> = { dc15a: 50, dc15s: 36, z6: 100 };
  private z6Heat = 0;
  private z6Overheated = false;
  private z6Venting = false;
  private z6Spin = 0;
  private z6WhirTimer = 0;
  private swapTimer = 0;
  private reloadStart = -1;
  private nextShot = 0;
  private firing = false;
  private aiming = false;
  private ads = 0;
  private scope = 0;
  private readonly scopeSway = new THREE.Vector2();
  private bloomSpread = 0;
  private recoilPitch = 0;
  private grenades = 3;
  private empPoppers = 2;
  private readonly thrown: Grenade[] = [];
  private held: HeldProp | null = null;
  private throwStart = -10;
  private bactaReadyAt = 0;
  private scanReadyAt = 0;
  private scanActiveUntil = 0;
  private bob = 0;
  private lastStep = 0;
  private lookX = 0;
  private lookY = 0;
  private time = 0;
  private missionTime = 0;
  private dead = false;
  private deathTime = 0;
  private contextLost = false;

  // Mission / mode state
  private mode: GameMode = "campaign";
  private selectedSector = 0;
  private selectedArena = 0;
  private lastCheckpointPhase = 0;
  private started = false;
  private ended = false;
  private paused = false;
  private phase!: PhaseRuntime;
  private waveState: WaveRuntime | null = null;
  private front = 0;
  private kills = 0;
  private headshots = 0;
  private shotsFired = 0;
  private shotsHit = 0;
  private alliesLost = 0;
  private quality: Quality;
  private readonly launchParams = new URLSearchParams(location.search);
  private testMode = this.launchParams.has("test");
  private indoor = 0;
  private indoorSent = -1;
  private radioQueue: Array<{ from: string; text: string }> = [];
  private radioTimer = 0;
  private bannerTimer = 0;
  private hitMarkerTimer = 0;
  private lowHealthWarned = false;
  private readonly scheduled: Array<{ at: number; task: () => void }> = [];
  private ambientTimer = 1.5;
  private readonly perf = { frames: 0, elapsed: 0, checked: false, last: -1 };
  private radarCtx!: CanvasRenderingContext2D;

  private readonly $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;

  constructor(private readonly root: HTMLElement) {
    this.quality = (localStorage.getItem("kamino.quality") as Quality | null) ?? "high";
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false });
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = .85;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.root.prepend(this.renderer.domElement);
    this.controls = new PointerLockControls(this.camera, this.renderer.domElement);
    this.camera.rotation.order = "YXZ";

    this.renderer.domElement.addEventListener("webglcontextlost", (event) => {
      event.preventDefault();
      this.contextLost = true;
    });
    this.renderer.domElement.addEventListener("webglcontextrestored", () => {
      this.contextLost = false;
    });

    // Optional URL shortcut (?start=final|corridor|hall)
    const startParam = this.launchParams.get("start");
    if (startParam === "final") this.selectedSector = FACILITY_PHASE;
    else if (startParam === "corridor") this.selectedSector = FACILITY_PHASE + 1;
    else if (startParam === "hall") this.selectedSector = FACILITY_PHASE + 2;
  }

  async initialize(): Promise<void> {
    const progress = async (fraction: number, text: string) => {
      this.$("#load-bar").style.width = `${fraction * 100}%`;
      this.$("#load-text").textContent = text;
      await nextFrame();
    };
    await progress(.02, "Requisitioning gunships…");
    let modelsDone = 0, surfacesDone = 0;
    const bar = () => { this.$("#load-bar").style.width = `${(.02 + modelsDone * .22 + surfacesDone * .06) * 100}%`; };
    const [, surfaces] = await Promise.all([
      loadModels((fraction) => { modelsDone = fraction; bar(); }),
      loadSurfaces(this.quality === "low", (fraction) => { surfacesDone = fraction; bar(); }),
    ]);
    await progress(.3, "Forging hull plating…");
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(0x05101a);
    this.materials = new Materials(this.renderer.capabilities.getMaxAnisotropy(), surfaces);
    this.reflections.patch(this.materials.deck);
    this.reflections.patch(this.materials.deckDark);
    this.reflections.patch(this.materials.interiorFloor);
    this.materials.wetDecks();
    await progress(.35, "Raising Tipoca City…");
    this.world = new World(this.scene, this.materials);
    this.world.build();
    await progress(.58, "Summoning the storm…");
    this.env = new Environment(this.scene, (x, z) => this.world.nav.groundAt(x, z), this.world.nav.roofs);
    this.scene.environment = this.env.createEnvironmentMap(this.renderer);
    this.scene.environmentIntensity = .65;
    this.env.onThunder = (distance, strength) => this.audio.thunder(distance, strength);
    this.buildLighting();
    this.effects = new Effects(this.scene, this.world.nav);
    this.interactive = new InteractiveWorld(this.scene, this.world.nav, this.effects, this.audio, {
      canisterExplode: (pos) => this.battle.explode(pos, 7.2, 240, true),
      pickupCollected: (kind) => this.onPickupCollected(kind),
    });
    this.battle = new Battle(this.scene, this.world, this.effects, this.audio, this.player, {
      droidKilled: (actor, byPlayer, headshot) => this.onDroidKilled(actor, byPlayer, headshot),
      cloneKilled: () => this.onCloneKilled(),
      playerHit: (damage, from) => this.hurt(damage, from),
      nearMiss: (position) => { this.effects.addShake(.08); this.audio.whizz(position); },
      droidHitByPlayer: (_actor, headshot, shieldHit) => {
        if (shieldHit) this.hitMarker("shield");
        else if (headshot) this.hitMarker("head");
      },
      bossPhase2: (boss) => this.onBossPhase2(boss),
      extraShootables: () => this.interactive.shootables,
      propHitByBolt: (mesh, point, damage) => {
        const prop = mesh.userData.destructible as DestructibleProp | undefined;
        if (prop) this.interactive.damageProp(prop, damage, point, false);
      },
    });
    this.air = new AirBattle(this.scene, this.materials, this.world, this.battle, this.effects, this.audio, {
      shotDown: (craft, byPlayer) => this.onCraftDown(craft, byPlayer),
      crashed: (position, onDeck) => {
        const distance = position.distanceTo(this.camera.position);
        if (distance < 140) this.effects.addShake((onDeck ? .9 : .4) * (1 - distance / 140));
        if (onDeck && this.running && this.indoor < .5 && position.distanceTo(this.feet) < 7) this.hurt(45, position);
      },
    });
    await progress(.74, "Deploying the clone army…");
    this.camera.add(this.viewmodel.root);
    this.fill.position.set(0, .7, 1.3);
    this.camera.add(this.fill);
    this.scene.add(this.camera);
    this.camera.position.copy(this.feet).setY(this.feet.y + EYE_HEIGHT);
    this.camera.lookAt(0, 1.5, 30);

    const radarCanvas = this.$<HTMLCanvasElement>("#radar");
    this.radarCtx = radarCanvas.getContext("2d")!;

    await progress(.88, "Compiling shaders…");
    this.envProbe = new EnvironmentProbe(this.renderer, this.scene);
    this.createPostProcessing();
    this.applyQuality(this.quality);
    this.renderer.compile(this.scene, this.camera);
    this.populateMenuSelectors();
    this.bindEvents();
    this.buildFrontHud();
    this.updateHud();
    await progress(1, "Ready");
    this.renderer.setAnimationLoop(() => this.frame());
    this.$("#loading").classList.add("fade");
    setTimeout(() => this.$("#loading").classList.add("hidden"), 700);
    if (this.testMode) this.deployMission();
    else this.$("#menu").classList.remove("hidden");
    (window as unknown as { kamino: unknown }).kamino = this;
  }

  // ------------------------------------------------------------------ menu & setup

  private populateMenuSelectors(): void {
    const progress = loadProgress();
    const sectorSelect = this.$<HTMLSelectElement>("#sector-select");
    sectorSelect.innerHTML = CHECKPOINTS.map((cp) => {
      const done = progress.completedSectors.includes(cp.phase) ? " · CLEARED" : "";
      return `<option value="${cp.phase}">${cp.label}${done}</option>`;
    }).join("");
    sectorSelect.value = String(this.selectedSector);

    const arenaSelect = this.$<HTMLSelectElement>("#arena-select");
    arenaSelect.innerHTML = WAVE_ARENAS.map((arena, idx) => `<option value="${idx}">${arena.name}</option>`).join("");
    arenaSelect.value = String(this.selectedArena);
    this.refreshMenuBriefing();
  }

  private refreshMenuBriefing(): void {
    const progress = loadProgress();
    const isCampaign = this.mode === "campaign";
    this.$("#mode-campaign").classList.toggle("active", isCampaign);
    this.$("#mode-campaign").setAttribute("aria-selected", String(isCampaign));
    this.$("#mode-waves").classList.toggle("active", !isCampaign);
    this.$("#mode-waves").setAttribute("aria-selected", String(!isCampaign));
    this.$("#sector-wrap").classList.toggle("hidden", !isCampaign);
    this.$("#arena-wrap").classList.toggle("hidden", isCampaign);

    if (isCampaign) {
      const cp = CHECKPOINTS[this.selectedSector] ?? CHECKPOINTS[0];
      this.$("#menu-copy").textContent = cp.copy;
      this.$("#start").textContent = cp.phase === 0 ? "Deploy to Tipoca City" : `Deploy · Sector ${ZONES[PHASES[cp.phase].enemyZone].id}`;
      this.$("#menu-record").textContent = `Campaign Victories: ${progress.campaignWins} · Sectors Cleared: ${progress.completedSectors.length}/${PHASES.length} · Total Droids Destroyed: ${progress.totalDroidKills}`;
    } else {
      const arena = WAVE_ARENAS[this.selectedArena] ?? WAVE_ARENAS[0];
      this.$("#menu-copy").textContent = arena.description;
      this.$("#start").textContent = `Defend ${arena.name}`;
      const bestW = progress.bestWave[arena.id] ?? 0;
      const bestS = progress.bestScore[arena.id] ?? 0;
      this.$("#menu-record").textContent = bestW > 0
        ? `Best Stand (${arena.name}): Wave ${bestW} · Score ${bestS.toLocaleString()}`
        : `No recorded defense at ${arena.name} yet · Survive escalating CIS waves`;
    }
  }

  private clearDynamicMissionState(): void {
    this.scheduled.length = 0;
    this.radioQueue.length = 0;
    this.radioTimer = 0;
    this.$("#radio").classList.remove("show");
    this.cancelThrow();
    for (const g of this.thrown) this.scene.remove(g.mesh);
    this.thrown.length = 0;
    this.battle.reset();
    this.world.resetDoors();
    this.world.resetCoverAndMarkers();
    this.interactive.reset();

    // Reset player vitals & full Clone arsenal
    this.health = 100;
    this.lastHurt = -10;
    this.lowHealthWarned = false;
    this.dead = false;
    this.deathTime = 0;
    this.player.alive = true;
    this.velocity.set(0, 0, 0);
    this.grounded = true;
    this.crouch = 0;
    this.firing = false;
    this.aiming = false;
    this.ads = 0;
    this.scope = 0;
    this.bloomSpread = 0;
    this.recoilPitch = 0;
    this.activeWeapon = "dc15a";
    this.viewmodel.setWeapon("dc15a");
    this.ammoByWeapon.dc15a = WEAPON_SPECS.dc15a.magazine;
    this.ammoByWeapon.dc15s = WEAPON_SPECS.dc15s.magazine;
    this.ammoByWeapon.z6 = WEAPON_SPECS.z6.magazine;
    this.z6Heat = 0;
    this.z6Overheated = false;
    this.z6Venting = false;
    this.z6Spin = 0;
    this.swapTimer = 0;
    this.reloadStart = -1;
    this.grenades = 3;
    this.empPoppers = 2;
    this.bactaReadyAt = 0;
    this.scanReadyAt = 0;
    this.scanActiveUntil = 0;
    this.$("#scan-tags").innerHTML = "";
    this.$("#boss-bar").classList.add("hidden");
    this.$("#interact-prompt").classList.add("hidden");
    this.camera.rotation.z = 0;
    this.camera.fov = 74;
    this.camera.updateProjectionMatrix();
  }

  private deployMission(checkpointOverride?: number): void {
    if (!this.testMode) this.audio.init();
    this.battle.difficulty = Number(this.$<HTMLSelectElement>("#difficulty").value);
    this.clearDynamicMissionState();

    this.ended = false;
    this.started = true;
    this.kills = 0;
    this.headshots = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.alliesLost = 0;
    this.missionTime = 0;
    this.$("#result").classList.add("hidden");
    this.$("#pause").classList.add("hidden");

    if (this.mode === "campaign") {
      const startPhase = checkpointOverride ?? this.selectedSector;
      this.lastCheckpointPhase = startPhase;
      this.waveState = null;
      this.$("#front").classList.remove("hidden");
      this.$("#wave-strip").classList.add("hidden");
      this.setupCampaignAtPhase(startPhase);
    } else {
      this.$("#front").classList.add("hidden");
      this.$("#wave-strip").classList.remove("hidden");
      this.setupWaveDefense(this.selectedArena);
    }

    this.updateHud();
    if (this.testMode) {
      this.$("#menu").classList.add("hidden");
      this.$("#hud").classList.remove("hidden");
      this.paused = false;
      return;
    }
    this.$("#menu").classList.add("hidden");
    this.$("#hud").classList.remove("hidden");
    if (!this.controls.isLocked) this.paused = true;
    this.controls.lock();
  }

  private setupCampaignAtPhase(phaseIndex: number): void {
    const cp = CHECKPOINTS[phaseIndex] ?? CHECKPOINTS[0];
    const enemyZone = PHASES[phaseIndex].enemyZone;
    // Open facility doors for earlier sectors if starting inside the facility
    for (let z = PHASES[FACILITY_PHASE].enemyZone; z < enemyZone; z++) this.world.openDoor(z, true);
    const [fx, fz] = cp.feet;
    this.feet.set(fx, this.world.nav.heightAt(fx, fz) ?? 0, fz);
    cp.allies.forEach(([x, z]) => this.battle.spawnClone(new THREE.Vector2(x, z), cp.allyZone));
    this.front = Math.max(0, enemyZone - 1);
    this.startPhase(phaseIndex);
    this.placePlayerCamera(ZONES[enemyZone].center);

    if (phaseIndex === 0) {
      this.radio("Command · Tipoca", "All units: Separatist droids have overrun Besh Junction. Push across the bridges and retake Tipoca City!");
      this.radio("Sergeant", "Switch weapons with 1-3, pop Droideka shields with EMP (Q), and direct our squad with Z, X, or B.");
      this.banner("The Battle of Kamino", "Retake Tipoca City");
    } else if (phaseIndex === PHASES.length - 1) {
      this.radio("Command · Tipoca", "A B2-HA Siege Commander has fortified the Cloning Hall. Protect the DNA chambers at all costs!");
      this.banner("Cloning Hall Assault", "Defeat the Commander", true);
    } else {
      this.radio("Command · Tipoca", `Checkpoint active. Push forward and secure ${ZONES[enemyZone].name}.`);
      this.banner("Sector Assault", ZONES[enemyZone].name);
    }
  }

  private setupWaveDefense(arenaIndex: number): void {
    const arena = WAVE_ARENAS[arenaIndex] ?? WAVE_ARENAS[0];
    const [fx, fz] = arena.feet;
    this.feet.set(fx, this.world.nav.heightAt(fx, fz) ?? 0, fz);
    arena.allies.forEach(([x, z]) => this.battle.spawnClone(new THREE.Vector2(x, z), arena.zone));
    this.waveState = {
      arenaIndex,
      zone: arena.zone,
      wave: 0,
      score: 0,
      quota: 0,
      spawned: 0,
      killed: 0,
      maxAlive: 8,
      spawnTimer: 1.5,
      breakTimer: 0,
      bossSpawned: false,
      inBreak: false,
    };
    this.placePlayerCamera(new THREE.Vector2(ZONES[arena.zone].center.x, ZONES[arena.zone].center.y - 12));
    this.startNextWave();
    this.radio("Command · Tipoca", `Hold ${arena.name} against incoming CIS landing waves. Use E-Web turrets and Bacta drops to survive.`);
  }

  private returnToMenu(): void {
    this.ended = true;
    this.started = false;
    this.paused = false;
    this.controls.unlock();
    this.clearDynamicMissionState();
    this.$("#hud").classList.add("hidden");
    this.$("#pause").classList.add("hidden");
    this.$("#result").classList.add("hidden");
    this.populateMenuSelectors();
    this.$("#menu").classList.remove("hidden");
  }

  private buildLighting(): void {
    this.scene.add(this.hemi);
    this.moon.position.set(-60, 90, 40);
    this.moon.castShadow = true;
    this.moon.shadow.bias = -.0004;
    this.moon.shadow.normalBias = .04;
    const cam = this.moon.shadow.camera;
    cam.left = -48; cam.right = 48; cam.top = 48; cam.bottom = -48; cam.near = 10; cam.far = 260;
    this.scene.add(this.moon, this.moon.target);
    for (let i = 0; i < 2; i++) {
      const spot = new THREE.SpotLight(0xffe4c0, 0, 60, .62, .85, 1.6);
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.bias = -.0005;
      spot.shadow.normalBias = .03;
      spot.shadow.camera.near = 1;
      spot.shadow.camera.far = 60;
      spot.shadow.autoUpdate = false;
      // PCF requires a valid depth comparison texture even for an idle, zero-intensity slot.
      spot.shadow.needsUpdate = true;
      spot.position.set(0, -500, 0);
      this.scene.add(spot, spot.target);
      this.shadowSpots.push(spot);
    }
  }

  private updateFloodShadows(): void {
    const floods = this.world.spotLights;
    const nearest = this.floodShadows
      ? floods.filter((spot) => spot.position.distanceTo(this.feet) < 75)
          .sort((a, b) => a.position.distanceToSquared(this.feet) - b.position.distanceToSquared(this.feet)).slice(0, 2)
      : [];
    const assigned = this.shadowedFloods.map((flood) => flood && nearest.includes(flood) ? flood : null);
    for (const flood of nearest) {
      if (assigned.includes(flood)) continue;
      const slot = assigned.indexOf(null);
      if (slot >= 0) assigned[slot] = flood;
    }
    for (const flood of floods) {
      flood.userData.intensity ??= flood.intensity;
      flood.intensity = assigned.includes(flood) ? 0 : flood.userData.intensity as number;
    }
    this.shadowSpots.forEach((spot, i) => {
      const flood = assigned[i];
      this.shadowedFloods[i] = flood;
      spot.shadow.autoUpdate = flood !== null;
      if (!flood) { spot.intensity = 0; spot.position.set(0, -500, 0); return; }
      spot.position.copy(flood.position);
      spot.target.position.copy(flood.target.position);
      spot.color.copy(flood.color);
      spot.intensity = flood.userData.intensity as number;
      spot.distance = flood.distance;
      spot.angle = flood.angle;
      spot.penumbra = flood.penumbra;
      spot.decay = flood.decay;
    });
  }

  private updateFlares(): void {
    const flares = this.flarePass;
    flares.sources.length = 0;
    if (!flares.enabled) return;
    const eye = this.camera.position;
    const toEye = new THREE.Vector3();
    const beamDir = new THREE.Vector3();
    const falloff = (distance: number, scale: number) => scale / (1 + distance * distance * .0012);
    for (const spot of this.world.spotLights) {
      const distance = spot.position.distanceTo(eye);
      if (distance > 140) continue;
      toEye.subVectors(eye, spot.position).normalize();
      beamDir.subVectors(spot.target.position, spot.position).normalize();
      const cone = THREE.MathUtils.smoothstep(toEye.dot(beamDir), Math.cos(spot.angle * 1.5), Math.cos(spot.angle * .7));
      flares.sources.push({ position: spot.position, color: FLOOD_FLARE, intensity: falloff(distance, .08 + cone * 1.1), size: THREE.MathUtils.clamp(1.3 / distance, .014, .09), tolerance: 1.2 });
    }
    const quaternion = new THREE.Quaternion();
    for (const beam of this.world.searchBeams) {
      const position = beam.getWorldPosition(new THREE.Vector3());
      const distance = position.distanceTo(eye);
      toEye.subVectors(eye, position).normalize();
      beamDir.set(0, -1, 0).applyQuaternion(beam.getWorldQuaternion(quaternion));
      const cone = THREE.MathUtils.smoothstep(toEye.dot(beamDir), .9, .985);
      flares.sources.push({ position, color: SEARCH_FLARE, intensity: falloff(distance, .15 + cone * 2.5), size: THREE.MathUtils.clamp(2.2 / distance, .012, .08), tolerance: 3 });
    }
    const fire = this.world.crashFire;
    flares.sources.push({ position: fire.position, color: FIRE_FLARE, intensity: falloff(fire.position.distanceTo(eye), .9) * fire.intensity / 320, size: .05, tolerance: 2.5 });
    for (const light of this.effects.activeLights().slice(0, 2)) {
      if (light.intensity < 60) continue;
      flares.sources.push({ position: light.position, color: light.color, intensity: falloff(light.position.distanceTo(eye), Math.min(2.2, light.intensity / 400)), size: .06, tolerance: 2 });
    }
    const lamps = this.world.lampLights
      .filter((lamp) => lamp.position.distanceTo(eye) < 40)
      .sort((a, b) => a.position.distanceToSquared(eye) - b.position.distanceToSquared(eye))
      .slice(0, 2);
    for (const lamp of lamps) flares.sources.push({ position: lamp.position, color: LAMP_FLARE, intensity: falloff(lamp.position.distanceTo(eye), .35), size: .025, tolerance: .5 });
  }

  private createPostProcessing(): void {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType });
    this.composer = new EffectComposer(this.renderer, target);
    this.scenePass = new ScenePass(this.scene, this.camera, this.quality === "low" ? 0 : 4);
    this.aoPass = new AmbientOcclusionPass(this.camera, this.scenePass);
    this.volumePass = new VolumetricPass(this.camera, this.scenePass);
    this.hazePass = new HeatHazePass(this.scene, this.camera, this.scenePass);
    this.flarePass = new FlareVisibilityPass(this.camera, this.scenePass);
    this.compositePass = new CompositePass(this.camera, this.scenePass, this.aoPass, this.volumePass, this.hazePass, this.flarePass);
    this.composer.addPass(this.scenePass);
    this.composer.addPass(this.aoPass);
    this.composer.addPass(this.volumePass);
    this.composer.addPass(this.hazePass);
    this.composer.addPass(this.flarePass);
    this.composer.addPass(this.compositePass);
    const fire = this.world.crashFire.position;
    this.hazePass.spawn(fire.clone().add(new THREE.Vector3(0, -1.5, 0)), 9, 18, .9);
    this.effects.heat = (position, width, height, strength, life, rise) => { this.hazePass.spawn(position, width, height, strength, life, rise); };
    this.composer.addPass(new ShaderPass({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: GRADE_SHADER.vertexShader,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        varying vec2 vUv;
        void main() {
          vec4 c = texture2D(tDiffuse, vUv);
          bool bad = any(isnan(c)) || any(isinf(c)) || !(c.r <= 65000. && c.g <= 65000. && c.b <= 65000.);
          if (bad) c = vec4(0., 0., 0., 1.);
          gl_FragColor = vec4(clamp(c.rgb, vec3(0.), vec3(40.)), c.a);
        }`,
    }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), .24, .35, 1.2);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GRADE_SHADER);
    this.composer.addPass(this.grade);
  }

  private applyQuality(quality: Quality): void {
    this.quality = quality;
    localStorage.setItem("kamino.quality", quality);
    document.querySelectorAll<HTMLSelectElement>(".quality-select").forEach((select) => select.value = quality);
    this.materials.setDetail(quality !== "low");
    const ratio = quality === "high" ? Math.min(devicePixelRatio * 1.25, 2) : quality === "medium" ? Math.min(devicePixelRatio, 1.25) : Math.min(devicePixelRatio, 1) * .8;
    this.renderer.setPixelRatio(ratio);
    this.composer.setPixelRatio(ratio);
    this.reflections.enabled = quality !== "low";
    this.aoPass.enabled = quality === "high";
    this.volumePass.enabled = quality !== "low";
    this.envProbe.interval = quality === "high" ? 1.5 : quality === "medium" ? 4 : Infinity;
    this.reflections.scale = quality === "high" ? .5 : .33;
    this.hazePass.enabled = quality !== "low";
    this.flarePass.enabled = quality !== "low";
    this.compositePass.motionBlur = quality === "low" ? 0 : .31;
    this.floodShadows = quality === "high";
    for (const spot of this.shadowSpots) spot.castShadow = this.floodShadows;
    this.viewSize = { width: -1, height: -1 };
    this.syncSize();
    const shadow = quality === "high" ? 4096 : quality === "medium" ? 2048 : 1024;
    if (this.moon.shadow.mapSize.x !== shadow) {
      this.moon.shadow.mapSize.set(shadow, shadow);
      this.moon.shadow.map?.dispose();
      this.moon.shadow.map = null;
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  // ------------------------------------------------------------------ campaign phase helpers

  private startPhase(index: number): void {
    const spec = PHASES[index];
    const already = this.battle.aliveCount("separatist", spec.enemyZone);
    this.phase = {
      index,
      spec,
      spawned: already,
      supers: 0,
      snipers: 0,
      aquas: 0,
      droidekas: 0,
      commandos: 0,
      bossSpawned: false,
      killed: 0,
      state: "fight",
      reinforceTimer: 2.8,
      capture: 0,
      nextDeployed: false,
    };
    for (let i = already; i < spec.initial; i++) this.deployDefender();

    // Cloning Hall final sector deploys the B2-HA Siege Commander on the raised control deck!
    if (spec.boss && !this.phase.bossSpawned) {
      this.phase.bossSpawned = true;
      this.battle.deployDefender("b2_boss", spec.enemyZone);
      this.phase.spawned++;
      this.audio.ui("alert");
    }

    if (ZONES[spec.enemyZone].room) {
      this.schedule(6.5, () => {
        if (this.mode !== "campaign" || this.phase.index !== index || this.phase.state !== "fight") return;
        this.battle.moveAllies(spec.enemyZone);
        this.radio("Sergeant", "Squad, move up! Take cover inside.");
      });
    }
    this.showObjective();
    this.updateFrontHud();
  }

  private nextCampaignKind(): ActorKind {
    const p = this.phase;
    const remaining = Math.max(1, p.spec.quota - p.spawned);
    const tryPick = (left: number, weight: number): boolean => left > 0 && (Math.random() < (left / remaining) * weight || remaining <= left);

    if (p.spawned >= 2) {
      if (tryPick(p.spec.droidekas - p.droidekas, 1.5)) { p.droidekas++; return "droideka"; }
      if (tryPick(p.spec.commandos - p.commandos, 1.5)) { p.commandos++; return "bx_commando"; }
      if (tryPick(p.spec.superDroids - p.supers, 1.4)) { p.supers++; return "b2"; }
      if (tryPick(p.spec.aquaDroids - p.aquas, 1.35)) { p.aquas++; return "aqua"; }
      if (tryPick(p.spec.snipers - p.snipers, 1.35)) { p.snipers++; return "b1_sniper"; }
    }
    return "b1";
  }

  private deployDefender(): void {
    this.battle.deployDefender(this.nextCampaignKind(), this.phase.spec.enemyZone);
    this.phase.spawned++;
  }

  private reinforceCampaign(): void {
    const zone = this.phase.spec.enemyZone;
    const kind = this.nextCampaignKind();
    const doors = ZONES[zone].spawns;
    if (doors) {
      this.battle.deployFromDoor(kind, doors[Math.floor(Math.random() * doors.length)], zone);
      this.phase.spawned++;
      return;
    }
    if (zone >= 2) {
      this.battle.deployFromLander(kind, zone);
      this.phase.spawned++;
      return;
    }
    const bridge = BRIDGES.filter((b) => b.from === zone)[Math.floor(Math.random() * 2)];
    const center = ZONES[zone + 1].center;
    const from = bridge.b.clone().lerp(center, .35);
    this.battle.deployReinforcement(kind, from, zone + 1, zone);
    this.phase.spawned++;
  }

  // ------------------------------------------------------------------ wave defense helpers

  private startNextWave(): void {
    const w = this.waveState;
    if (!w) return;
    w.wave++;
    w.inBreak = false;
    w.quota = 9 + w.wave * 4;
    w.spawned = 0;
    w.killed = 0;
    w.maxAlive = Math.min(14, 6 + Math.floor(w.wave * 1.2));
    w.spawnTimer = 1.0;
    w.bossSpawned = false;

    const isBossWave = w.wave % 5 === 0;
    this.banner(isBossWave ? "Siege Boss Wave" : `Wave ${String(w.wave).padStart(2, "0")}`, isBossWave ? "B2-HA Commander Inbound" : "Separatist Assault", isBossWave);
    this.audio.ui("alert");

    if (isBossWave) {
      this.radio("Command · Tipoca", `Wave ${w.wave}: Heavy B2-HA Siege Commander deploying! Concentrate fire and use EMP Droid Poppers!`);
    } else if (w.wave === 3) {
      this.radio("Sergeant", "Droidekas incoming! Use Q to pop their deflector shields or chew through them with the Z-6!");
    } else if (w.wave === 4) {
      this.radio("Sergeant", "Watch the flanks—BX Commando Droids are moving fast!");
    }

    // Immediate opening wave push
    const initial = Math.min(w.quota, 4 + Math.min(4, w.wave));
    for (let i = 0; i < initial; i++) this.spawnWaveDroid(i);
    this.updateWaveHud();
  }

  private pickWaveKind(wave: number): ActorKind {
    const r = Math.random();
    if (wave >= 4 && r < .16) return "bx_commando";
    if (wave >= 3 && r < .28) return "droideka";
    if (wave >= 2 && r < .46) return "b2";
    if (wave >= 2 && r < .64) return "aqua";
    if (wave >= 1 && r < .78) return "b1_sniper";
    return "b1";
  }

  private spawnWaveDroid(stagger = 0): void {
    const w = this.waveState;
    if (!w) return;
    let kind: ActorKind = this.pickWaveKind(w.wave);
    if (w.wave % 5 === 0 && !w.bossSpawned && w.spawned >= 3) {
      w.bossSpawned = true;
      kind = "b2_boss";
    }
    if (w.zone === 3) {
      this.battle.deployFromLander(kind, 3, stagger);
    } else {
      // Cresh Plaza: attack from Dorn lander or Besh bridge approaches
      if (Math.random() < .68) {
        this.battle.deployFromLander(kind, 2, stagger);
      } else {
        const from = ZONES[1].center.clone().add(new THREE.Vector2((Math.random() - .5) * 8, -8));
        this.battle.deployReinforcement(kind, from, 1, 2);
      }
    }
    w.spawned++;
  }

  private updateWaveMode(delta: number): void {
    const w = this.waveState;
    if (!w) return;

    if (w.inBreak) {
      w.breakTimer -= delta;
      this.$("#obj-kicker").textContent = `Wave ${String(w.wave).padStart(2, "0")} Cleared`;
      this.$("#obj-title").textContent = `Next wave in ${Math.max(1, Math.ceil(w.breakTimer))}s`;
      this.$("#obj-detail").textContent = "Resupply from Bacta & Tibanna drops";
      if (w.breakTimer <= 0) this.startNextWave();
      return;
    }

    const alive = this.battle.aliveCount("separatist");
    w.spawnTimer -= delta;
    if (w.spawned < w.quota && alive < w.maxAlive && w.spawnTimer <= 0) {
      this.spawnWaveDroid();
      w.spawnTimer = Math.max(.75, 2.2 - w.wave * .12);
    }

    if (w.spawned >= w.quota && alive === 0) {
      // Wave cleared! Resupply & reinforce squad
      w.inBreak = true;
      w.breakTimer = 9;
      w.score += 500 * w.wave;
      this.health = Math.min(100, this.health + 40);
      this.grenades = Math.min(MAX_GRENADES, this.grenades + 2);
      this.empPoppers = Math.min(MAX_EMPS, this.empPoppers + 1);
      this.audio.ui("secured");
      this.banner(`Wave ${String(w.wave).padStart(2, "0")} Cleared`, "Resupply Inbound");
      this.radio("Command · Tipoca", `Wave ${w.wave} repelled! Dropping Bacta canisters and Tibanna power cells on your position.`);

      const center = ZONES[w.zone].center;
      this.interactive.spawnPickup("bacta", new THREE.Vector3(center.x - 2.4, 0, center.y + 4));
      this.interactive.spawnPickup("tibanna", new THREE.Vector3(center.x + 2.4, 0, center.y + 4));

      const living = this.battle.aliveCount("republic");
      for (let i = living; i < SQUAD_SIZE; i++) {
        this.battle.spawnClone(center.clone().add(new THREE.Vector2((Math.random() - .5) * 8, 8)), w.zone);
      }
      this.updateHud();
    }
    this.updateWaveHud();
  }

  private updateWaveHud(): void {
    const w = this.waveState;
    if (!w) return;
    const left = Math.max(0, w.quota - w.killed);
    this.$("#wave-num").textContent = String(w.wave).padStart(2, "0");
    this.$("#wave-left").textContent = String(left).padStart(2, "0");
    this.$("#wave-score").textContent = String(w.score).padStart(4, "0");
    if (!w.inBreak) {
      const arena = WAVE_ARENAS[w.arenaIndex];
      this.$("#obj-kicker").textContent = `Wave Defense · ${arena.name}`;
      this.$("#obj-title").textContent = w.wave % 5 === 0 ? "Eliminate Siege Commander" : `Repel Wave ${w.wave}`;
      this.$("#obj-detail").textContent = `${left} hostile${left === 1 ? "" : "s"} remaining`;
    }
  }

  // ------------------------------------------------------------------ events

  private bindEvents(): void {
    this.$("#mode-campaign").addEventListener("click", () => {
      this.mode = "campaign";
      this.refreshMenuBriefing();
    });
    this.$("#mode-waves").addEventListener("click", () => {
      this.mode = "waves";
      this.refreshMenuBriefing();
    });
    this.$("#sector-select").addEventListener("change", () => {
      this.selectedSector = Number(this.$<HTMLSelectElement>("#sector-select").value);
      this.refreshMenuBriefing();
    });
    this.$("#arena-select").addEventListener("change", () => {
      this.selectedArena = Number(this.$<HTMLSelectElement>("#arena-select").value);
      this.refreshMenuBriefing();
    });

    this.$("#start").addEventListener("click", () => this.deployMission());
    this.$("#resume").addEventListener("click", () => this.resume());
    this.$("#restart").addEventListener("click", () => this.deployMission(this.mode === "campaign" ? this.selectedSector : undefined));
    this.$("#respawn-cp").addEventListener("click", () => this.deployMission(this.lastCheckpointPhase));
    this.$("#restart-pause").addEventListener("click", () => this.deployMission(this.mode === "campaign" ? this.lastCheckpointPhase : undefined));
    this.$("#menu-pause").addEventListener("click", () => this.returnToMenu());
    this.$("#result-menu").addEventListener("click", () => this.returnToMenu());

    document.querySelectorAll<HTMLSelectElement>(".quality-select").forEach((select) => {
      select.addEventListener("change", () => this.applyQuality(select.value as Quality));
    });
    const sensitivity = this.$<HTMLInputElement>("#sensitivity");
    sensitivity.value = localStorage.getItem("kamino.sensitivity") ?? "1";
    this.controls.pointerSpeed = Number(sensitivity.value);
    sensitivity.addEventListener("input", () => {
      this.controls.pointerSpeed = Number(sensitivity.value);
      localStorage.setItem("kamino.sensitivity", sensitivity.value);
    });
    const volume = this.$<HTMLInputElement>("#volume");
    volume.value = localStorage.getItem("kamino.volume") ?? ".8";
    this.audio.setVolume(Number(volume.value));
    volume.addEventListener("input", () => {
      this.audio.setVolume(Number(volume.value));
      localStorage.setItem("kamino.volume", volume.value);
    });

    this.controls.addEventListener("lock", () => {
      this.paused = false;
      this.$("#pause").classList.add("hidden");
      this.$("#menu").classList.add("hidden");
      this.$("#hud").classList.remove("hidden");
      this.$("#resume").textContent = "Resume";
    });
    this.controls.addEventListener("unlock", () => {
      if (this.started && !this.ended) {
        this.paused = true;
        this.firing = false;
        this.aiming = false;
        this.keys.clear();
        this.$("#pause").classList.remove("hidden");
      }
    });
    document.addEventListener("pointerlockerror", () => {
      this.$("#start").textContent = "Click again to deploy";
      this.$("#resume").textContent = "Click again to resume";
    });
    this.renderer.domElement.addEventListener("click", () => {
      if (this.started && !this.ended && !this.controls.isLocked && !this.testMode) this.resume();
    });

    addEventListener("keydown", (event) => {
      if (event.code === "Tab") event.preventDefault();
      this.keys.add(event.code);
      if (!this.running) return;
      if (event.code === "KeyP" && !event.repeat) this.shoulderView = !this.shoulderView;
      if (event.code === "KeyH" && !event.repeat) this.$("#hud").classList.toggle("clean-view");
      if (event.code === "Digit1") this.switchWeapon("dc15a");
      if (event.code === "Digit2") this.switchWeapon("dc15s");
      if (event.code === "Digit3") this.switchWeapon("z6");
      if (event.code === "KeyR") this.reloadOrVent();
      if (event.code === "KeyG" && !event.repeat) this.throwOrdnance("thermal");
      if (event.code === "KeyQ" && !event.repeat) this.throwOrdnance("emp");
      if (event.code === "KeyF") this.useBactaStim();
      if (event.code === "KeyV") this.useVisorScan();
      if (event.code === "KeyE") this.toggleTurret();
      if (event.code === "KeyZ" || event.code === "F1") { event.preventDefault(); this.issueSquadOrder("follow"); }
      if (event.code === "KeyX" || event.code === "F2") { event.preventDefault(); this.issueSquadOrder("hold"); }
      if (event.code === "KeyB" || event.code === "F3") { event.preventDefault(); this.issueSquadOrder("assault"); }
      if (event.code === "Space") {
        if (this.interactive.mountedTurret) this.toggleTurret();
        else this.jump();
      }
    });
    addEventListener("keyup", (event) => this.keys.delete(event.code));
    addEventListener("wheel", (event) => {
      if (!this.running || this.interactive.mountedTurret) return;
      const idx = WEAPON_ORDER.indexOf(this.activeWeapon);
      const next = (idx + (event.deltaY > 0 ? 1 : -1) + WEAPON_ORDER.length) % WEAPON_ORDER.length;
      this.switchWeapon(WEAPON_ORDER[next]);
    }, { passive: true });
    addEventListener("mousedown", (event) => {
      if (!this.running) return;
      if (event.button === 0) { this.firing = true; this.tryFire(); }
      if (event.button === 2) this.aiming = true;
    });
    addEventListener("mouseup", (event) => {
      if (event.button === 0) this.firing = false;
      if (event.button === 2) this.aiming = false;
    });
    addEventListener("contextmenu", (event) => event.preventDefault());
    addEventListener("mousemove", (event) => {
      if (!this.controls.isLocked) return;
      if (this.interactive.mountedTurret) {
        const sens = Number(this.$<HTMLInputElement>("#sensitivity").value) * 0.0018;
        this.interactive.aimMounted(event.movementX * sens, event.movementY * sens);
        return;
      }
      this.lookX += event.movementX;
      this.lookY += event.movementY;
    });
    addEventListener("resize", () => this.syncSize());
  }

  private viewSize = { width: -1, height: -1 };

  private syncSize(): void {
    const width = Math.max(1, innerWidth), height = Math.max(1, innerHeight);
    if (width === this.viewSize.width && height === this.viewSize.height) return;
    this.viewSize = { width, height };
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    (this.grade.uniforms.uAspect as THREE.IUniform).value = width / height;
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
    this.reflections.setSize(width * this.renderer.getPixelRatio(), height * this.renderer.getPixelRatio());
  }

  private get running(): boolean {
    return this.started && !this.ended && !this.paused && !this.dead;
  }

  private menuCamera(): void {
    const t = this.time * .025 + 1.9;
    this.camera.position.set(14 + Math.cos(t) * 62, 16 + Math.sin(this.time * .07) * 3, -12 + Math.sin(t) * 62);
    this.camera.lookAt(20 + Math.cos(t + 2) * 10, 2, -18 + Math.sin(t + 2) * 10);
    this.viewmodel.root.visible = false;
  }

  private placePlayerCamera(lookTarget: THREE.Vector2): void {
    this.indoorSent = -1;
    this.camera.position.copy(this.feet).setY(this.feet.y + EYE_HEIGHT);
    this.camera.lookAt(lookTarget.x, 1.5, lookTarget.y);
    this.viewmodel.root.visible = true;
  }

  private resume(): void {
    this.audio.init();
    this.controls.lock();
  }

  // ------------------------------------------------------------------ main loop

  private frame(): void {
    if (this.contextLost) return;
    this.syncSize();
    this.timer.update();
    const delta = Math.min(this.timer.getDelta(), .05);
    this.renderDelta = delta;
    const simulating = this.started && !this.ended && !this.paused;
    if (simulating || !this.started) this.time += delta;
    if (simulating || !this.started) this.runScheduled();

    if (this.running) {
      this.missionTime += delta;
      this.updatePlayer(delta);
      this.battle.update(delta, this.time);
      this.interactive.update(delta, this.time, this.feet, this.player.alive);
      this.updateGrenades(delta);
      if (this.mode === "campaign") this.updatePhase(delta);
      else this.updateWaveMode(delta);
      if (this.firing) this.tryFire();
    } else if (this.dead) {
      this.updateDeath(delta);
      this.battle.update(delta, this.time);
      this.interactive.update(delta, this.time, this.feet, false);
    } else if (!this.started) {
      this.menuCamera();
    }

    this.world.update(delta, this.time);
    this.updateIndoor(delta);
    this.air.update(simulating || !this.started ? delta : 0, this.feet);
    this.env.update(delta, this.time, this.camera, this.fog);
    this.effects.update(delta, this.camera);
    this.updateLighting();

    const spec = WEAPON_SPECS[this.activeWeapon];
    // Sample the exact release pose even if a slow frame crosses the cue.
    const elapsed = this.time - this.throwStart;
    const throwing = sampleThrow(this.held ? Math.min(elapsed, RELEASE) : elapsed);
    this.viewmodel.root.visible = this.started && !this.dead && !this.interactive.mountedTurret;
    this.viewmodel.update(delta, {
      weapon: this.activeWeapon,
      ads: this.ads,
      scope: this.scope,
      moving: this.velocity.lengthSq() > .5,
      sprinting: this.isSprinting(),
      grounded: this.grounded,
      crouch: this.crouch,
      reload: this.reloadStart >= 0 ? (this.time - this.reloadStart) / spec.reloadTime : null,
      throwing,
      lookX: this.lookX,
      lookY: this.lookY,
      bob: this.bob,
      spin: this.z6Spin,
      heat: this.z6Heat,
      overheated: this.z6Overheated,
      swap: this.swapTimer > 0 ? this.swapTimer / 0.34 : 0,
    });
    const sway = new THREE.Vector2(THREE.MathUtils.clamp(-this.lookX * .0011, -.05, .05), THREE.MathUtils.clamp(this.lookY * .0011, -.05, .05));
    this.scopeSway.lerp(sway.multiplyScalar(this.scope), Math.min(1, delta * 9));
    this.lookX = this.lookY = 0;
    this.audio.setListener(this.camera.position, this.camera.quaternion);
    this.audio.update(delta, this.health);
    if (simulating || !this.started) this.updateAmbientBattle(delta);
    // Only the render pass leaves the helmet. Restore the original transform
    // before the next simulation tick or a mouse event can use it.
    this.eyePosition.copy(this.camera.position);
    this.placeShoulderCamera(delta, throwing);
    if (throwing && this.held) this.updateHeld(this.held, throwing, elapsed);
    this.updateHudFrame(delta);
    this.render();
    this.camera.position.copy(this.eyePosition);
    this.camera.updateMatrixWorld();
    this.watchPerformance();
  }

  private placeShoulderCamera(delta: number, throwing: ThrowPose | null): void {
    if (this.trooper) this.trooper.root.visible = false;
    if (!this.shoulderView || !this.started || this.dead || this.ended || this.aiming ||
        this.ads > .05 || this.interactive.mountedTurret) return;
    const offset = this.boom.set(.67, .21, 1.94).applyQuaternion(this.camera.quaternion);
    const length = offset.length();
    this.raycaster.set(this.eyePosition, offset.normalize());
    this.raycaster.firstHitOnly = true;
    this.raycaster.far = length + .18;
    const wall = this.raycaster.intersectObjects([...this.world.shootables, ...this.interactive.shootables], false)[0];
    const distance = wall ? wall.distance - .18 : length;
    // Mounted emplacements are outside the world's static raycast batches.
    // Use a clearance radius so their transparent screens don't fill the view.
    for (const { root } of this.interactive.turrets) {
      const center = root.position.clone();
      center.y += 1.4;
      if (center.distanceTo(this.eyePosition) < distance + 1.1 &&
          this.raycaster.ray.distanceToPoint(center) < 1.1) return;
    }
    if (distance < .86) return;
    if (!this.trooper) {
      this.trooper = buildRig("clone");
      this.syncTrooper = this.viewmodel.dressTrooper(this.trooper.root, this.trooper.muzzle);
      this.scene.add(this.trooper.root);
    }
    this.syncTrooper?.();
    const rig = this.trooper;
    rig.root.visible = true;
    rig.root.position.copy(this.feet);
    rig.root.rotation.y = this.camera.rotation.y + Math.PI;
    // Pull the elbow back alongside the helmet in the full-body view.
    const arm = throwing && {
      reach: throwing.reach, windup: throwing.windup, swing: throwing.swing,
      wrist: new THREE.Vector3(-.05 - .12 * throwing.windup, -.085 + .21 * throwing.windup, .085 + .39 * throwing.windup)
        .add(throwing.center).applyQuaternion(this.camera.quaternion).add(this.eyePosition),
    };
    rig.animate({
      delta: this.paused ? 0 : delta, phase: this.bob, time: this.time, flinch: 0,
      stride: Math.min(1.85, Math.hypot(this.velocity.x, this.velocity.z) / 3),
      crouch: this.crouch, aimPitch: -this.camera.rotation.x,
      firing: this.lastPoseShot !== this.shotsFired,
      throwing: arm,
    });
    this.lastPoseShot = this.shotsFired;
    this.viewmodel.root.visible = false;
    this.camera.position.addScaledVector(offset, distance);
    this.camera.updateMatrixWorld();
  }

  private updateIndoor(delta: number): void {
    const eye = this.camera.position;
    const roof = this.world.nav.roofAt(eye.x, eye.z);
    const target = roof !== null && eye.y < roof ? 1 : 0;
    this.indoor = this.indoorSent < 0 ? target : THREE.MathUtils.lerp(this.indoor, target, Math.min(1, delta * 2.5));
    if (Math.abs(this.indoor - this.indoorSent) > .01) {
      this.indoorSent = this.indoor;
      this.audio.setIndoor(this.indoor);
    }
  }

  private render(): void {
    const shake = this.effects.shake;
    const saved = this.camera.quaternion.clone();
    if (shake > 0) {
      const t = this.time * 38;
      this.camera.rotateX((Math.sin(t) * .6 + Math.sin(t * 2.3) * .4) * shake * .012);
      this.camera.rotateY((Math.cos(t * 1.3) * .6 + Math.sin(t * 3.1) * .4) * shake * .012);
      this.camera.rotateZ(Math.sin(t * .7) * shake * .01);
    }
    const flash = this.env.flash.strength * (1 - this.indoor * .7);
    this.grade.uniforms.uInterior.value = this.indoor;
    (this.grade.uniforms.uTime as THREE.IUniform).value = this.time;
    (this.grade.uniforms.uFlash as THREE.IUniform).value = flash;
    (this.grade.uniforms.uAds as THREE.IUniform).value = this.ads;
    (this.grade.uniforms.uScope as THREE.IUniform).value = this.scope;
    (this.grade.uniforms.uScopeShift.value as THREE.Vector2).copy(this.scopeSway);
    const damage = Math.max(0, 1 - (this.time - this.lastHurt) * 2);
    (this.grade.uniforms.uDamage as THREE.IUniform).value = damage;
    (this.grade.uniforms.uLowHealth as THREE.IUniform).value = this.dead ? 1 : THREE.MathUtils.clamp((40 - this.health) / 40, 0, 1);
    this.camera.updateMatrixWorld();
    const hidden = [this.viewmodel.root, ...this.env.reflectionHidden];
    if (this.held?.mesh.parent === this.camera) hidden.push(this.held.mesh);
    this.envProbe.update(this.renderDelta, this.camera.position, () => {
      this.probeVisibility = hidden.map((object) => object.visible);
      hidden.forEach((object) => object.visible = false);
      this.probeStrength = this.reflections.uniforms.uReflectStrength.value;
      this.reflections.uniforms.uReflectStrength.value = 0;
    }, () => {
      hidden.forEach((object, i) => object.visible = this.probeVisibility[i]);
      this.reflections.uniforms.uReflectStrength.value = this.probeStrength;
    });
    this.reflections.render(this.renderer, this.scene, this.camera, hidden);
    this.updateVolumeLights();
    this.updateFlares();
    this.compositePass.ads = this.ads * (1 - this.scope);
    this.compositePass.delta = this.renderDelta;
    (this.grade.uniforms.uRain as THREE.IUniform).value = (this.started ? .28 + Math.max(0, this.camera.rotation.x) * .25 : .2) * (1 - this.indoor);
    this.composer.render(this.renderDelta);
    this.camera.quaternion.copy(saved);
  }

  private updateVolumeLights(): void {
    const volume = this.volumePass;
    if (!volume.enabled) return;
    volume.spots.length = 0;
    volume.points.length = 0;
    for (const spot of this.world.spotLights) {
      volume.spots.push({ position: spot.position, direction: spot.target.position.clone().sub(spot.position), angle: spot.angle, color: FLOOD_HAZE });
    }
    const quaternion = new THREE.Quaternion();
    for (const beam of this.world.searchBeams) {
      volume.spots.push({
        position: beam.getWorldPosition(new THREE.Vector3()),
        direction: new THREE.Vector3(0, -1, 0).applyQuaternion(beam.getWorldQuaternion(quaternion)),
        angle: Math.atan(9 / 46),
        color: SEARCH_HAZE,
      });
    }
    const fire = this.world.crashFire;
    volume.points.push({ position: fire.position, color: FIRE_HAZE.clone().multiplyScalar(fire.intensity / 320), range: 30 });
    for (const light of this.effects.activeLights().slice(0, 3)) {
      volume.points.push({ position: light.position, color: light.color.clone().multiplyScalar(Math.min(6, light.intensity / 40)), range: Math.max(4, light.distance * .8) });
    }
    const lamps = this.world.lampLights
      .filter((lamp) => lamp.position.distanceTo(this.camera.position) < 70)
      .sort((a, b) => a.position.distanceToSquared(this.camera.position) - b.position.distanceToSquared(this.camera.position));
    for (const lamp of lamps) {
      if (volume.points.length >= 6) break;
      volume.points.push({ position: lamp.position, color: LAMP_HAZE, range: 9 });
    }
    volume.flash = this.env.flash.strength * (1 - this.indoor * .8);
  }

  private updateLighting(): void {
    const flash = this.env.flash.strength * (1 - this.indoor * .8);
    this.hemi.color.lerpColors(OUTDOOR_SKY, INDOOR_SKY, this.indoor);
    this.hemi.groundColor.lerpColors(OUTDOOR_GROUND, INDOOR_GROUND, this.indoor);
    this.hemi.intensity = THREE.MathUtils.lerp(.55, .77, this.indoor) + flash * 2.4;
    this.fill.intensity = THREE.MathUtils.lerp(.53, 1.06, this.indoor);
    this.fog.density = THREE.MathUtils.lerp(.008, .0042, this.indoor);
    this.moon.intensity = (1.82 + flash * 4.4) * (1 - this.indoor * .9);
    this.fog.color.setRGB(.032 + flash * .1, .071 + flash * .14, .105 + flash * .17);
    const texel = 96 / this.moon.shadow.mapSize.x;
    const cx = Math.round(this.feet.x / texel) * texel, cz = Math.round(this.feet.z / texel) * texel;
    this.moon.target.position.set(cx, 0, cz);
    const lightning = flash > .14;
    const direction = lightning ? this.env.flash.direction.clone().setY(Math.max(.3, this.env.flash.direction.y)).normalize() : MOON_DIRECTION;
    this.moon.position.set(cx, 0, cz).addScaledVector(direction, 113);
    this.moon.color.copy(lightning ? LIGHTNING_COLOR : MOON_COLOR);
    this.updateFloodShadows();
  }

  // ------------------------------------------------------------------ player, weapons & abilities

  private switchWeapon(id: WeaponId): void {
    if (this.activeWeapon === id || this.interactive.mountedTurret) return;
    this.activeWeapon = id;
    this.reloadStart = -1;
    this.z6Venting = false;
    this.z6Spin = 0;
    this.swapTimer = 0.34;
    this.scope = 0;
    this.viewmodel.setWeapon(id);
    this.syncViewmodelDisplay();
    this.audio.weaponSwap();
    this.updateHud();
  }

  private syncViewmodelDisplay(): void {
    const spec = WEAPON_SPECS[this.activeWeapon];
    if (spec.usesHeat) {
      this.viewmodel.setAmmo(this.z6Heat * 100, 100, true, this.z6Overheated);
    } else {
      this.viewmodel.setAmmo(this.ammoByWeapon[this.activeWeapon], spec.magazine, false, false);
    }
  }

  private toggleTurret(): void {
    if (this.time - this.throwStart < THROW_DURATION) return;
    if (this.interactive.mountedTurret) {
      const turret = this.interactive.dismount();
      if (turret) {
        // Place player cleanly just behind the tripod
        const backX = turret.root.position.x - Math.sin(turret.yaw) * 1.15;
        const backZ = turret.root.position.z - Math.cos(turret.yaw) * 1.15;
        if (this.world.nav.canStand(backX, backZ, PLAYER_RADIUS, this.feet.y)) {
          this.feet.x = backX;
          this.feet.z = backZ;
        }
        this.camera.rotation.set(0, turret.yaw + Math.PI, 0, "YXZ");
        this.camera.fov = 74;
        this.camera.updateProjectionMatrix();
        this.updateHud();
      }
      return;
    }
    const near = this.interactive.nearestTurret(this.feet);
    if (!near) return;
    this.reloadStart = -1;
    this.aiming = false;
    this.ads = 0;
    this.scope = 0;
    this.velocity.set(0, 0, 0);
    this.interactive.mount(near);
    this.updateHud();
  }

  private useBactaStim(): void {
    if (this.time < this.bactaReadyAt || this.health >= 99) return;
    this.bactaReadyAt = this.time + BACTA_COOLDOWN;
    this.health = Math.min(100, this.health + 48);
    this.lowHealthWarned = false;
    this.audio.bacta();
    const flash = this.$("#bacta-flash");
    flash.classList.add("show");
    requestAnimationFrame(() => setTimeout(() => flash.classList.remove("show"), 90));
    this.updateHud();
  }

  private useVisorScan(): void {
    if (this.time < this.scanReadyAt) return;
    this.scanReadyAt = this.time + SCAN_COOLDOWN;
    this.scanActiveUntil = this.time + SCAN_DURATION;
    this.audio.visorScan();
    this.updateHud();
  }

  private issueSquadOrder(order: SquadOrder): void {
    this.audio.squadOrder();
    let point: THREE.Vector2 | null = null;
    let focus: Actor | null = null;

    if (order === "follow") {
      point = new THREE.Vector2(this.feet.x, this.feet.z);
    } else {
      this.battle.refreshHitboxes();
      this.raycaster.setFromCamera(new THREE.Vector2(), this.camera);
      this.raycaster.far = 120;
      this.raycaster.firstHitOnly = true;
      const hits = this.raycaster.intersectObjects([...this.battle.targetMeshes, ...this.world.shootables], false);
      const hit = hits[0];
      if (hit) {
        const hitActor = hit.object.userData.actor as Actor | undefined;
        if (hitActor && hitActor.alive && hitActor.team === "separatist") {
          focus = hitActor;
          point = new THREE.Vector2(hitActor.position.x, hitActor.position.z);
        } else {
          point = new THREE.Vector2(hit.point.x, hit.point.z);
        }
      } else {
        const forward = new THREE.Vector3();
        this.camera.getWorldDirection(forward);
        point = new THREE.Vector2(this.feet.x + forward.x * 16, this.feet.z + forward.z * 16);
      }
    }

    this.battle.setSquadOrder(order, point, focus);
    if (point) this.interactive.showOrderMarker(point, order);

    const lines: Record<SquadOrder, string> = {
      follow: "Copy that—forming up on your flank!",
      hold: "Digging in and covering that sector!",
      assault: focus ? `Focus fire on that ${ACTOR_NAMES[focus.kind]}! Moving up!` : "Advancing on target! Laying down covering fire!",
    };
    this.radio("Sergeant", lines[order]);
    this.updateHud();
  }

  private onPickupCollected(kind: PickupKind): void {
    if (kind === "bacta") {
      this.health = Math.min(100, this.health + 45);
      this.bactaReadyAt = Math.min(this.bactaReadyAt, this.time);
      this.lowHealthWarned = false;
      this.killfeed("Bacta Canister · Armor & Stim restored", "ally");
    } else {
      const spec = WEAPON_SPECS[this.activeWeapon];
      this.ammoByWeapon.dc15a = WEAPON_SPECS.dc15a.magazine;
      this.ammoByWeapon.dc15s = WEAPON_SPECS.dc15s.magazine;
      this.z6Heat = 0;
      this.z6Overheated = false;
      this.grenades = Math.min(MAX_GRENADES, this.grenades + 1);
      this.empPoppers = Math.min(MAX_EMPS, this.empPoppers + 1);
      if (spec.usesHeat) this.z6Venting = false;
      this.syncViewmodelDisplay();
      this.killfeed("Tibanna Cell · Power & Ordnance refilled", "ally");
    }
    this.updateHud();
  }

  private isSprinting(): boolean {
    if (this.interactive.mountedTurret) return false;
    if (this.activeWeapon === "z6" && (this.firing || this.z6Spin > .2)) return false;
    return (this.keys.has("ShiftLeft") || this.keys.has("ShiftRight")) && this.keys.has("KeyW") && !this.aiming && this.crouch < .3 && this.reloadStart < 0;
  }

  private updatePlayer(delta: number): void {
    this.swapTimer = Math.max(0, this.swapTimer - delta);

    // Z-6 Rotary spin-up & heat management
    const spec = WEAPON_SPECS[this.activeWeapon];
    if (this.activeWeapon === "z6" && !this.interactive.mountedTurret) {
      const wantSpin = (this.firing || this.aiming) && !this.z6Overheated && !this.z6Venting && this.swapTimer <= 0;
      if (wantSpin) {
        this.z6Spin = Math.min(1, this.z6Spin + delta / spec.spinUpTime);
        this.z6WhirTimer -= delta;
        if (this.z6WhirTimer <= 0) {
          this.audio.rotaryWhir(this.z6Spin);
          this.z6WhirTimer = .11;
        }
      } else {
        this.z6Spin = Math.max(0, this.z6Spin - delta * 2.2);
      }
      if (!this.firing || this.z6Overheated || this.z6Venting) {
        const rate = this.z6Venting ? spec.ventRate : spec.coolRate;
        this.z6Heat = Math.max(0, this.z6Heat - delta * rate);
        if (this.z6Heat <= 0.05) {
          this.z6Venting = false;
          this.z6Overheated = false;
        }
      }
      this.syncViewmodelDisplay();
    } else if (this.z6Heat > 0) {
      this.z6Heat = Math.max(0, this.z6Heat - delta * 0.22);
      if (this.z6Heat <= 0.05) this.z6Overheated = false;
    }

    // Mounted E-Web turret overrides locomotion
    const mounted = this.interactive.mountedTurret;
    if (mounted) {
      this.velocity.set(0, 0, 0);
      this.ads = THREE.MathUtils.lerp(this.ads, this.aiming ? .6 : 0, Math.min(1, delta * 10));
      this.scope = 0;
      const posePos = new THREE.Vector3();
      const poseQuat = new THREE.Quaternion();
      this.interactive.turretCameraPose(posePos, poseQuat);
      this.camera.position.lerp(posePos, Math.min(1, delta * 20));
      this.camera.quaternion.slerp(poseQuat, Math.min(1, delta * 22));
      this.feet.set(mounted.root.position.x - Math.sin(mounted.yaw) * 0.72, mounted.root.position.y, mounted.root.position.z - Math.cos(mounted.yaw) * 0.72);
      const targetFov = this.aiming ? 52 : 68;
      if (Math.abs(this.camera.fov - targetFov) > .05) {
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, delta * 12));
        this.camera.updateProjectionMatrix();
      }
      if (this.health < 100 && this.time - this.lastHurt > 4.5) {
        this.health = Math.min(100, this.health + delta * 15);
        if (this.health > 40) this.lowHealthWarned = false;
        this.updateHud();
      }
      return;
    }

    const nav = this.world.nav;
    const wantCrouch = this.keys.has("KeyC");
    this.crouch = THREE.MathUtils.lerp(this.crouch, wantCrouch ? 1 : 0, Math.min(1, delta * 10));
    const canAim = this.aiming && !this.isSprinting() && this.swapTimer <= 0 && this.time - this.throwStart >= THROW_DURATION;
    this.ads = THREE.MathUtils.lerp(this.ads, canAim ? 1 : 0, Math.min(1, delta * 12));
    const scoping = spec.hasScope && canAim && this.ads > .85 && this.reloadStart < 0;
    this.scope = THREE.MathUtils.lerp(this.scope, scoping ? 1 : 0, Math.min(1, delta * 16));
    if (this.scope < .005) this.scope = 0;

    const sprint = this.isSprinting();
    const baseSpeed = sprint ? 7.2 : this.crouch > .5 ? 2.45 : this.ads > .5 ? 3.0 : 4.65;
    const weightMult = spec.moveMult * (this.firing ? spec.fireMoveMult : 1);
    const speed = baseSpeed * weightMult;

    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    const input = new THREE.Vector3()
      .addScaledVector(forward, Number(this.keys.has("KeyW")) - Number(this.keys.has("KeyS")))
      .addScaledVector(right, Number(this.keys.has("KeyD")) - Number(this.keys.has("KeyA")));
    if (input.lengthSq() > 0) input.normalize().multiplyScalar(speed);
    const accel = this.grounded ? 14 : 3;
    this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, input.x, Math.min(1, delta * accel));
    this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, input.z, Math.min(1, delta * accel));

    nav.move(this.feet, this.velocity.x * delta, this.velocity.z * delta, PLAYER_RADIUS);
    const support = nav.supportAt(this.feet.x, this.feet.z, PLAYER_RADIUS) ?? this.feet.y;
    if (!this.grounded) {
      this.velocity.y -= 17 * delta;
      this.feet.y += this.velocity.y * delta;
      if (this.feet.y <= support) {
        this.viewmodel.land(Math.min(1, -this.velocity.y / 8));
        if (this.velocity.y < -4) this.audio.footstep(true);
        this.feet.y = support;
        this.velocity.y = 0;
        this.grounded = true;
      }
    } else if (support < this.feet.y - STEP_HEIGHT) {
      this.grounded = false;
      this.velocity.y = 0;
    } else this.feet.y = THREE.MathUtils.lerp(this.feet.y, support, Math.min(1, delta * 16));

    const horizontal = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.grounded && horizontal > .5) {
      this.bob += delta * horizontal * 1.9;
      if (Math.floor(this.bob / Math.PI) !== this.lastStep) {
        this.lastStep = Math.floor(this.bob / Math.PI);
        this.audio.footstep(sprint);
      }
    }
    const eye = THREE.MathUtils.lerp(EYE_HEIGHT, CROUCH_EYE, this.crouch);
    this.player.height = eye + .12;
    const bobY = this.grounded ? Math.abs(Math.sin(this.bob)) * .045 * Math.min(1, horizontal / 4.6) * (1 - this.ads * .7) : 0;
    this.camera.position.set(this.feet.x, this.feet.y + eye - bobY, this.feet.z);

    const hipFov = sprint ? 80 : 74;
    const adsFov = spec.hasScope ? hipFov * .68 : spec.adsFov;
    const targetFov = THREE.MathUtils.lerp(THREE.MathUtils.lerp(hipFov, adsFov, this.ads), SCOPE_FOV, this.scope);
    if (Math.abs(this.camera.fov - targetFov) > .01) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, delta * (this.scope > 0 ? 22 : 10)));
      this.camera.updateProjectionMatrix();
    }
    this.controls.pointerSpeed = Number(this.$<HTMLInputElement>("#sensitivity").value) * (1 - this.ads * .42) * THREE.MathUtils.lerp(1, SCOPE_FOV / 50, this.scope);

    const recover = this.recoilPitch * Math.min(1, delta * 7.5);
    this.recoilPitch -= recover;
    this.camera.rotation.x -= recover * .7;
    this.bloomSpread = Math.max(0, this.bloomSpread - delta * 3.8);

    if (this.reloadStart >= 0 && this.time - this.reloadStart >= spec.reloadTime) {
      this.reloadStart = -1;
      this.ammoByWeapon[this.activeWeapon] = spec.magazine;
      this.syncViewmodelDisplay();
      this.audio.ui("reload-in");
      this.updateHud();
    }
    if (this.health < 100 && this.time - this.lastHurt > 4.5) {
      this.health = Math.min(100, this.health + delta * 16);
      if (this.health > 40) this.lowHealthWarned = false;
      this.updateHud();
    }
  }

  private jump(): void {
    if (!this.grounded || this.crouch > .5) return;
    this.grounded = false;
    this.velocity.y = 5.6;
  }

  private tryFire(): void {
    if (!this.running || this.time - this.throwStart < THROW_DURATION) return;
    if (this.interactive.mountedTurret) {
      this.shootTurret();
      return;
    }
    this.shootWeapon();
  }

  private shootTurret(): void {
    const shot = this.interactive.fireTurret();
    if (!shot) return;
    this.shotsFired++;
    this.audio.blaster("turret", null);
    this.effects.flash(shot.muzzle, 0x6fd2ff, 12, .06, 10);
    this.effects.addShake(.09);

    const dir = shot.direction.clone();
    const spread = THREE.MathUtils.degToRad(0.55) * Math.sqrt(Math.random());
    const theta = Math.random() * Math.PI * 2;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    dir.addScaledVector(side, Math.cos(theta) * Math.tan(spread)).addScaledVector(up, Math.sin(theta) * Math.tan(spread)).normalize();

    this.performHitscanShot(this.camera.position, shot.muzzle, dir, 56, 110, 1.8, 280, 1.45);
    this.updateHud();
  }

  private shootWeapon(): void {
    const spec = WEAPON_SPECS[this.activeWeapon];
    if (this.reloadStart >= 0 || this.swapTimer > 0 || this.time < this.nextShot || this.isSprinting()) return;

    if (spec.usesHeat) {
      if (this.z6Overheated || this.z6Venting) return;
      if (this.z6Spin < 0.88) return; // Z-6 barrels must spin up first
      this.z6Heat = Math.min(1, this.z6Heat + spec.heatPerShot);
      if (this.z6Heat >= 1) {
        this.z6Overheated = true;
        this.audio.heatVent();
      }
    } else {
      if (this.ammoByWeapon[this.activeWeapon] <= 0) {
        this.audio.ui("empty");
        this.nextShot = this.time + .3;
        this.reloadOrVent();
        return;
      }
      this.ammoByWeapon[this.activeWeapon]--;
    }

    this.nextShot = this.time + spec.fireInterval;
    this.shotsFired++;
    this.viewmodel.fire(this.activeWeapon === "z6");
    this.syncViewmodelDisplay();
    this.audio.blaster(spec.voice, null);

    const moving = Math.min(1, Math.hypot(this.velocity.x, this.velocity.z) / 4.6);
    const crouchBonus = this.crouch > .5 ? .65 : 1;
    const spreadDeg = (THREE.MathUtils.lerp(spec.hipSpread, spec.adsSpread, this.ads) + moving * .85 * (1 - this.ads * .6) + (this.grounded ? 0 : 2.5) + this.bloomSpread * (1 - this.ads * .58)) * crouchBonus;
    this.bloomSpread = Math.min(spec.maxBloom, this.bloomSpread + spec.bloomPerShot);

    const direction = new THREE.Vector3();
    this.camera.getWorldDirection(direction);
    const spread = THREE.MathUtils.degToRad(spreadDeg) * Math.sqrt(Math.random());
    const theta = Math.random() * Math.PI * 2;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    direction.addScaledVector(side, Math.cos(theta) * Math.tan(spread)).addScaledVector(up, Math.sin(theta) * Math.tan(spread)).normalize();

    const muzzle = this.scope > .5
      ? this.camera.position.clone().addScaledVector(direction, 1.4).addScaledVector(up, -.06)
      : (this.trooper?.root.visible ? this.trooper.muzzle : this.viewmodel.muzzle).getWorldPosition(new THREE.Vector3());

    this.performHitscanShot(this.camera.position, muzzle, direction, spec.damage, spec.headshotDamage, spec.shieldMultiplier, spec.boltSpeed, this.activeWeapon === "z6" ? 1.15 : 1);
    this.recoil(spec.recoilPitch, spec.recoilAds);
  }

  private performHitscanShot(
    rayOrigin: THREE.Vector3,
    muzzle: THREE.Vector3,
    direction: THREE.Vector3,
    damage: number,
    headshotDamage: number,
    shieldMult: number,
    boltSpeed: number,
    widthScale: number,
  ): void {
    this.battle.refreshHitboxes();
    this.raycaster.set(rayOrigin, direction);
    this.raycaster.far = 400;
    this.raycaster.firstHitOnly = true;
    const hits = this.raycaster.intersectObjects([...this.battle.targetMeshes, ...this.interactive.shootables, ...this.world.shootables], false);
    const hit = hits[0];
    const air = this.air.rayHit(rayOrigin, direction, hit ? hit.distance : 400);

    if (air) {
      const point = rayOrigin.clone().addScaledVector(direction, air.distance);
      this.battle.tracer(muzzle, point, "republic", boltSpeed, widthScale);
      this.effects.flash(muzzle, 0x6fd2ff, 6, .06, 8);
      if (air.craft.team === "separatist") {
        this.shotsHit++;
        this.effects.sparksAt(point, direction.clone().negate(), BOLT_COLORS.blue, 10, 6);
        if (!this.air.damage(air.craft, damage, true)) this.hitMarker("hit");
      }
      return;
    }

    const end = hit ? hit.point.clone() : rayOrigin.clone().addScaledVector(direction, 300);
    this.battle.tracer(muzzle, end, "republic", boltSpeed, widthScale);
    this.effects.flash(muzzle, 0x6fd2ff, 6, .06, 8);

    if (hit) {
      const actor = hit.object.userData.actor as Actor | undefined;
      const prop = hit.object.userData.destructible as DestructibleProp | undefined;
      if (actor && actor.alive && actor.team === "separatist") {
        const headshot = Boolean(hit.object.userData.head) && !actor.shieldActive;
        this.shotsHit++;
        const hadShield = actor.shieldActive;
        this.effects.impact(hit.point, direction.clone().negate(), hadShield ? BOLT_COLORS.blue : new THREE.Color(5, 2.6, .9), false);
        if (!hadShield) this.audio.impact(hit.point, true);
        this.battle.damageActor(actor, headshot ? headshotDamage : damage, direction, true, headshot, { shieldMult });
        if (actor.alive) this.hitMarker(hadShield ? "shield" : headshot ? "head" : "hit");
      } else if (prop && prop.alive) {
        this.shotsHit++;
        this.interactive.damageProp(prop, damage, hit.point, false);
        this.hitMarker("hit");
      } else {
        const normal = hit.face ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld) : direction.clone().negate();
        this.effects.impact(hit.point, normal, BOLT_COLORS.blue, true);
        this.audio.impact(hit.point);
      }
    }
  }

  private recoil(hipKick: number, adsKick: number): void {
    const kick = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(hipKick, adsKick, this.ads) * (this.crouch > .5 ? .68 : 1));
    this.camera.rotation.x = Math.min(Math.PI / 2 - .01, this.camera.rotation.x + kick);
    this.camera.rotation.y += (Math.random() - .5) * kick * .5;
    this.recoilPitch += kick;
    this.updateHud();
    const spec = WEAPON_SPECS[this.activeWeapon];
    if (!spec.usesHeat && this.ammoByWeapon[this.activeWeapon] === 0) this.reloadOrVent();
  }

  private reloadOrVent(): void {
    if (!this.running || this.interactive.mountedTurret) return;
    const spec = WEAPON_SPECS[this.activeWeapon];
    if (spec.usesHeat) {
      if (this.z6Heat > 0.15 && !this.z6Venting) {
        this.z6Venting = true;
        this.audio.heatVent();
        this.updateHud();
      }
      return;
    }
    if (this.reloadStart >= 0 || this.ammoByWeapon[this.activeWeapon] === spec.magazine) return;
    this.reloadStart = this.time;
    this.audio.ui("reload-out");
    this.updateHud();
  }

  private throwOrdnance(kind: "thermal" | "emp"): void {
    if (this.interactive.mountedTurret || this.time - this.throwStart < .85) return;
    if (kind === "thermal") {
      if (this.grenades <= 0) return;
      this.grenades--;
    } else {
      if (this.empPoppers <= 0) return;
      this.empPoppers--;
    }
    this.throwStart = this.time;
    this.held = createThrowProp(kind);
    this.updateHud();
  }

  private cancelThrow(): void {
    this.held?.mesh.removeFromParent();
    this.held = null;
    this.throwStart = -10;
  }

  private updateHeld(held: HeldProp, pose: ThrowPose, elapsed: number): void {
    const group = held.mesh;
    group.visible = pose.drawn;
    group.position.copy(pose.center);
    group.rotation.set(.24 * pose.windup - .5 * pose.swing, 0, .18 - .48 * pose.windup);
    const carrying = elapsed + 1e-6 < RELEASE || !this.running;
    const hand = this.trooper?.root.visible && this.trooper.leftHand;
    setPropDistance(held, carrying && !hand);
    if (carrying) {
      if (hand) {
        // Use the solved wrist even when a crouch limits its reach.
        if (group.parent !== this.scene) this.scene.add(group);
        hand.getWorldPosition(group.position);
        group.position.add(new THREE.Vector3(.05, .085, -.085).applyQuaternion(this.camera.quaternion));
        group.quaternion.premultiply(this.camera.quaternion);
      } else if (group.parent !== this.camera) this.camera.add(group);
      return;
    }

    // Hand off this same mesh to the simulation. The fuse starts here.
    this.held = null;
    this.audio.ui("throw");
    const isEmp = held.kind === "emp";
    group.quaternion.premultiply(this.camera.quaternion);
    group.position.applyQuaternion(this.camera.quaternion);
    const reach = group.position.length();
    this.raycaster.set(this.eyePosition, group.position.normalize());
    this.raycaster.firstHitOnly = true;
    this.raycaster.far = reach + .075;
    const wall = this.raycaster.intersectObjects([...this.world.shootables, ...this.interactive.shootables], false)[0];
    // Keep the release on the near side of cover if the glove clips the wall.
    group.position.multiplyScalar(wall ? Math.max(0, wall.distance - .075) : reach).add(this.eyePosition);
    const direction = new THREE.Vector3();
    this.camera.getWorldDirection(direction);
    const velocity = direction.multiplyScalar(isEmp ? 16.5 : 15).add(new THREE.Vector3(0, 3.6, 0)).add(this.velocity.clone().setY(0));
    if (group.parent !== this.scene) this.scene.add(group);
    this.thrown.push({ ...held, velocity, fuse: isEmp ? 1.65 : 2.25, beep: .15 });
  }

  private updateGrenades(delta: number): void {
    const shootables = [...this.world.shootables, ...this.interactive.shootables];
    for (let i = this.thrown.length - 1; i >= 0; i--) {
      const g = this.thrown[i];
      g.fuse -= delta;
      g.beep -= delta;
      if (g.beep <= 0) {
        g.beep = Math.max(.07, g.fuse * .22);
        g.light.visible = !g.light.visible;
      }
      g.velocity.y -= 16 * delta;
      const step = g.velocity.length() * delta;
      if (step > 1e-4) {
        const direction = g.velocity.clone().normalize();
        this.raycaster.set(g.mesh.position, direction);
        this.raycaster.far = step + .07;
        this.raycaster.firstHitOnly = true;
        const hit = this.raycaster.intersectObjects(shootables, false)[0];
        if (hit && hit.face) {
          const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
          g.mesh.position.copy(hit.point).addScaledVector(normal, .075);
          g.velocity.reflect(normal).multiplyScalar(.42);
          if (g.velocity.length() > 1.5) this.audio.impact(g.mesh.position);
        } else g.mesh.position.addScaledVector(g.velocity, delta);
      }
      g.mesh.rotation.x += delta * g.velocity.length() * 3;
      if (g.fuse <= 0 || g.mesh.position.y < -40) {
        if (g.fuse <= 0) {
          const pos = g.mesh.position.clone();
          if (g.kind === "emp") {
            this.battle.empExplode(pos, 9.2, true);
            this.interactive.blastProps(pos, 9.2, true);
          } else {
            this.battle.explode(pos, 7.6, 260, true);
            this.interactive.blastProps(pos, 7.6, false);
          }
        }
        this.scene.remove(g.mesh);
        this.thrown.splice(i, 1);
      }
    }
  }

  private hurt(damage: number, from: THREE.Vector3): void {
    if (!this.running) return;
    let mult = this.crouch > .5 ? .82 : 1;
    // E-Web turret directional blast shield absorbs 40% of frontal hits
    if (this.interactive.mountedTurret && this.interactive.turretShieldBlocks(from)) {
      mult *= 0.6;
      this.audio.shieldHit(this.camera.position);
    }
    const reduced = damage * mult;
    this.health = Math.max(0, this.health - reduced);
    this.lastHurt = this.time;
    this.effects.addShake(.18 + reduced * .02);
    this.audio.ui("hurt");
    this.damageFlash();
    this.damageArc(from);
    if (this.health < 35 && !this.lowHealthWarned) {
      this.lowHealthWarned = true;
      this.radio("Sergeant", "You're hit bad! Get behind cover or inject Bacta (F)!");
    }
    this.updateHud();
    if (this.health <= 0) this.die();
  }

  private die(): void {
    this.cancelThrow();
    if (this.interactive.mountedTurret) this.interactive.dismount();
    this.dead = true;
    this.player.alive = false;
    this.deathTime = 0;
    this.firing = false;
    this.aiming = false;
    this.ads = this.scope = 0;
    this.camera.fov = 74;
    this.camera.updateProjectionMatrix();
    this.banner("Clone down", this.mode === "waves" ? "Defense Overrun" : "Mission failed", true);
    this.schedule(2.5, () => this.finish(false));
  }

  private updateDeath(delta: number): void {
    this.deathTime += delta;
    const t = Math.min(1, this.deathTime / 1.1);
    const eased = 1 - (1 - t) ** 3;
    this.camera.position.y = THREE.MathUtils.lerp(this.camera.position.y, this.feet.y + .35, eased * .2);
    this.camera.rotation.z = THREE.MathUtils.lerp(this.camera.rotation.z, .9, delta * 2.5);
    this.viewmodel.root.visible = false;
  }

  // ------------------------------------------------------------------ campaign mission flow

  private updatePhase(delta: number): void {
    const p = this.phase;
    const spec = p.spec;
    const zone = spec.enemyZone;
    const final = p.index === PHASES.length - 1;
    if (p.state === "fight") {
      const alive = this.battle.aliveCount("separatist", zone);
      p.reinforceTimer -= delta;
      if (p.spawned < spec.quota && alive < spec.maxAlive && p.reinforceTimer <= 0) {
        this.reinforceCampaign();
        p.reinforceTimer = 1.4 + Math.random() * 2.0;
      }
      const bossAlive = Boolean(this.battle.activeBoss());
      if (p.spawned >= spec.quota && !bossAlive) {
        if (final && alive === 0) this.victory();
        else if (!final && alive <= 2) {
          const door = this.world.openDoor(zone);
          if (door) {
            this.audio.door(door.position);
            this.effects.addShake(.15);
            this.radio("Sergeant", ZONES[zone + 1].id === "F"
              ? "Blast door's opening! BX Commando Droids are holding that corridor—switch to your DC-15S carbine (2)!"
              : "Cloning Hall ahead! Heavy B2-HA Siege Commander detected inside. Protect the growth tanks!");
          }
          const fled = alive > 0 ? this.battle.retreat(zone, zone + 1) : 0;
          if (fled && !door) this.radio("Sergeant", "They're falling back! Don't let them regroup!");
          this.banner(fled ? "Droids falling back" : "Sector clear", `Secure ${ZONES[zone].name}`);
          p.state = "capture";
          this.deployNextDefenders();
          this.battle.moveAllies(zone);
          this.audio.ui("alert");
          this.showObjective();
        }
      }
    } else if (p.state === "capture") {
      const capture = ZONES[zone].capture;
      const distance = Math.hypot(this.feet.x - capture.x, this.feet.z - capture.y);
      const inside = distance < 4.4;
      const allies = this.battle.actors.filter((a) => a.alive && a.team === "republic" && Math.hypot(a.position.x - capture.x, a.position.z - capture.y) < 6).length;
      if (inside) {
        const before = Math.floor(p.capture * 10);
        p.capture = Math.min(1, p.capture + delta / 4.2 * (1 + allies * .15));
        if (Math.floor(p.capture * 10) !== before) this.audio.ui("capture");
      } else p.capture = Math.max(0, p.capture - delta * .15);
      if (p.capture >= 1) this.secure();
      this.updateCaptureVisual();
    }
  }

  private deployNextDefenders(): void {
    const next = PHASES[this.phase.index + 1];
    if (!next || this.phase.nextDeployed) return;
    this.phase.nextDeployed = true;
    const present = this.battle.aliveCount("separatist", next.enemyZone);
    const indoor = !!ZONES[next.enemyZone].spawns;
    for (let i = present; i < next.initial; i++) {
      const kind: ActorKind = i === next.initial - 1 && next.droidekas > 0 ? "droideka" : i === next.initial - 2 && next.superDroids > 0 ? "b2" : "b1";
      if (indoor) this.battle.deployDefender(kind, next.enemyZone);
      else this.battle.deployFromLander(kind, next.enemyZone, i - present);
    }
  }

  private secure(): void {
    const p = this.phase;
    p.state = "secured";
    const zone = p.spec.enemyZone;
    this.front = zone;
    this.world.captureMarkers[zone].group.visible = false;
    this.audio.ui("secured");

    // Save checkpoint & progress
    recordSectorCleared(p.index);
    this.lastCheckpointPhase = Math.min(PHASES.length - 1, p.index + 1);

    this.banner("Sector secured · Checkpoint", ZONES[zone].name);
    this.health = Math.min(100, this.health + 40);
    this.grenades = Math.min(MAX_GRENADES, this.grenades + 2);
    this.empPoppers = Math.min(MAX_EMPS, this.empPoppers + 1);
    this.updateFrontHud();
    this.updateHud();

    const lines = [
      ["Command · Tipoca", "Besh Junction is ours. Cresh Plaza is next—sensors detect Aqua Droids and a shielded Droideka."],
      ["Command · Tipoca", "Cresh Plaza secure. Dorn Landing Platform is ahead—two E-Web turrets are still operational on the deck."],
      ["Command · Tipoca", "Dorn is ours. Surviving droids and BX Commandos are sealing themselves inside the cloning facility."],
      ["Command · Tipoca", "Lobby secure. Security corridor ahead—watch the alcoves and use your Visor Scan (V)."],
      ["Command · Tipoca", "Corridor clear. The B2-HA Siege Commander is fortifying the Cloning Hall. Protect the tanks!"],
    ];
    const line = lines[p.index];
    if (line) this.radio(line[0], line[1]);

    const living = this.battle.aliveCount("republic");
    const back = ZONES[Math.max(0, zone - 1)].center;
    for (let i = living; i < SQUAD_SIZE; i++) {
      this.battle.spawnClone(back.clone().add(new THREE.Vector2((Math.random() - .5) * 6, (Math.random() - .5) * 6)), zone);
    }
    if (living < SQUAD_SIZE) this.radio("Sergeant", "Clone reinforcements are moving up to join us.");
    this.battle.moveAllies(zone);
    this.schedule(3, () => {
      if (this.ended || this.dead || this.mode !== "campaign") return;
      this.startPhase(p.index + 1);
      this.banner("Push forward", ZONES[this.phase.spec.enemyZone].name, true);
      this.audio.ui("alert");
    });
  }

  private onBossPhase2(boss: Actor): void {
    this.banner("Boss Overload", "Deflector Shield Active", true);
    this.radio("Sergeant", "Commander's deflector barrier is up and BX Commandos are flanking! Hit it with an EMP Popper (Q)!");
    const doors = ZONES[boss.zone].spawns;
    for (let i = 0; i < 2; i++) {
      if (doors && doors.length) this.battle.deployFromDoor("bx_commando", doors[i % doors.length], boss.zone);
      else this.battle.deployFromLander("bx_commando", boss.zone, i);
    }
  }

  private onCraftDown(craft: Craft, byPlayer: boolean): void {
    if (!this.started || this.ended) return;
    if (byPlayer) {
      this.hitMarker("kill");
      this.audio.ui("kill");
      if (this.waveState) this.waveState.score += 350;
      this.killfeed(`${craft.name} shot down <em>· by you</em>`, "head");
    } else if (craft.group.position.distanceTo(this.feet) < 160) {
      this.killfeed(`${craft.name} shot down`, craft.team === "republic" ? "ally" : "");
    }
  }

  private onDroidKilled(actor: Actor, byPlayer: boolean, headshot: boolean): void {
    if (this.mode === "campaign") {
      if (actor.zone === this.phase.spec.enemyZone) this.phase.killed++;
    } else if (this.waveState) {
      this.waveState.killed++;
      const pts: Record<ActorKind, number> = {
        b1: 100, b1_sniper: 150, aqua: 160, b2: 240, bx_commando: 280, droideka: 320, b2_boss: 1500, clone: 0,
      };
      if (byPlayer) this.waveState.score += pts[actor.kind] + (headshot ? 50 : 0);
    }

    // Elite droids and Boss drop Bacta/Tibanna supply pickups
    const dropChance = actor.kind === "b2_boss" ? 1 : (actor.kind === "droideka" || actor.kind === "bx_commando" || actor.kind === "b2") ? .35 : .08;
    if (Math.random() < dropChance) {
      const kind: PickupKind = this.health < 65 ? "bacta" : (Math.random() < .5 ? "bacta" : "tibanna");
      this.interactive.spawnPickup(kind, actor.position.clone());
    }

    if (!byPlayer) return;
    this.kills++;
    if (headshot) this.headshots++;
    this.hitMarker("kill");
    this.audio.ui(headshot ? "headshot" : "kill");
    const name = ACTOR_NAMES[actor.kind];
    this.killfeed(`${name} destroyed${headshot ? " <em>· headshot</em>" : ""}`, headshot || actor.kind === "b2_boss" ? "head" : "");
  }

  private onCloneKilled(): void {
    this.alliesLost++;
    this.killfeed("Clone Trooper down", "ally");
    if (Math.random() < .6) this.radio("Sergeant", ["Man down!", "We lost one—keep firing!", "Trooper down! Cover that flank!"][Math.floor(Math.random() * 3)]);
    this.updateHud();
  }

  private victory(): void {
    if (this.ended) return;
    this.phase.state = "secured";
    this.front = ZONES.length - 1;
    recordSectorCleared(PHASES.length - 1);
    recordCampaignVictory(this.kills);
    this.updateFrontHud();
    this.audio.ui("secured");
    this.banner("Victory", "Tipoca City holds");
    this.radio("Command · Tipoca", "The Siege Commander is down and the Cloning Hall is secure. Tipoca City holds—outstanding work, trooper!");
    this.schedule(4.8, () => this.finish(true));
  }

  private finish(victory: boolean): void {
    if (this.ended) return;
    this.cancelThrow();
    this.ended = true;
    this.controls.unlock();
    this.$("#hud").classList.add("hidden");
    this.$("#pause").classList.add("hidden");

    const accuracy = this.shotsFired ? Math.round(this.shotsHit / this.shotsFired * 100) : 0;
    const minutes = Math.floor(this.missionTime / 60), seconds = Math.floor(this.missionTime % 60);
    const timeStr = `${minutes}:${String(seconds).padStart(2, "0")}`;

    if (this.mode === "waves" && this.waveState) {
      const arena = WAVE_ARENAS[this.waveState.arenaIndex];
      recordWaveRun(arena.id, this.waveState.wave, this.waveState.score, this.kills);
      this.$("#result-kicker").textContent = `Wave Defense · ${arena.name}`;
      this.$("#result-title").textContent = `WAVE ${String(this.waveState.wave).padStart(2, "0")} REACHED`;
      this.$("#result-rank").textContent = commendationRank(accuracy, this.kills, this.alliesLost, false, this.waveState.wave);
      this.$("#result-copy").textContent = `Your squad held ${arena.name} through ${this.waveState.wave} waves of Separatist invaders before the perimeter fell.`;
      this.$("#result-stats").innerHTML = [
        [this.waveState.wave, "Wave reached"],
        [this.waveState.score.toLocaleString(), "Defense score"],
        [this.kills, "Droids destroyed"],
        [`${accuracy}%`, "Accuracy"],
      ].map(([value, label]) => `<div><strong>${value}</strong><span>${label}</span></div>`).join("");
      this.$("#respawn-cp").classList.add("hidden");
      this.$("#restart").textContent = "Defend Again";
    } else {
      this.$("#result-kicker").textContent = victory ? "Mission complete" : "Mission failed";
      this.$("#result-title").textContent = victory ? "TIPOCA CITY HOLDS" : "CLONE DOWN";
      this.$("#result-rank").textContent = commendationRank(accuracy, this.kills, this.alliesLost, victory);
      this.$("#result-copy").textContent = victory
        ? "You drove the Separatist army off Tipoca City's storm platforms and defeated the B2-HA Siege Commander in the Cloning Hall."
        : `You fell holding the line at ${ZONES[Math.min(ZONES.length - 1, this.front + 1)].name}. Respawn at your last secured sector checkpoint to continue the push.`;
      this.$("#result-stats").innerHTML = [
        [this.kills, "Droids destroyed"],
        [this.headshots, "Headshots"],
        [`${accuracy}%`, "Accuracy"],
        [timeStr, "Time"],
      ].map(([value, label]) => `<div><strong>${value}</strong><span>${label}</span></div>`).join("");
      this.$("#respawn-cp").classList.toggle("hidden", victory);
      this.$("#restart").textContent = victory ? "Fight Again" : "Restart Campaign";
    }

    this.$("#result").classList.remove("hidden");
  }

  // ------------------------------------------------------------------ ambient battle & performance

  private updateAmbientBattle(delta: number): void {
    if (this.ended) return;
    for (const vulture of this.air.droidFighters) {
      const position = vulture.group.position;
      const distance = position.distanceTo(this.camera.position);
      const cooldown = (vulture.group.userData.flybyAt as number | undefined) ?? -10;
      if (distance < 55 && this.time - cooldown > 5) {
        vulture.group.userData.flybyAt = this.time;
        this.audio.flyby(position);
      }
      const strafeAt = (vulture.group.userData.strafeAt as number | undefined) ?? 0;
      if (position.y < 30 && distance < 110 && this.time > strafeAt) {
        vulture.group.userData.strafeAt = this.time + 3 + Math.random() * 3;
        const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(vulture.group.quaternion);
        for (let i = 0; i < 6; i++) {
          this.schedule(i * .09, () => {
            const gun = vulture.guns[i % vulture.guns.length].getWorldPosition(new THREE.Vector3());
            const aim = gun.clone().addScaledVector(forward, 30 + i * 4).setY(0);
            aim.x += (Math.random() - .5) * 6; aim.z += (Math.random() - .5) * 6;
            this.battle.tracer(gun, aim, "separatist", 120);
            if (i % 2 === 0) this.audio.blaster("super", gun);
            this.schedule(gun.distanceTo(aim) / 120, () => {
              if (this.world.nav.groundAt(aim.x, aim.z) !== null && this.world.nav.roofAt(aim.x, aim.z) === null) {
                this.effects.impact(aim, new THREE.Vector3(0, 1, 0), BOLT_COLORS.red, true);
                if (aim.distanceTo(this.feet) < 3) this.hurt(6, gun);
              }
            });
          });
        }
      }
    }
    this.ambientTimer -= delta;
    if (this.ambientTimer > 0) return;
    this.ambientTimer = .45 + Math.random() * 1.3;
    const points = this.world.ambientPoints.filter((p) => p.distanceTo(this.feet) > 40);
    if (points.length < 2) return;
    const pick = () => points[Math.floor(Math.random() * points.length)];
    const roll = Math.random();
    const volley = (from: THREE.Vector3, to: THREE.Vector3, team: "republic" | "separatist", shots: number) => {
      for (let i = 0; i < shots; i++) {
        this.schedule(i * (team === "separatist" ? .2 : .14), () => {
          const end = to.clone().add(new THREE.Vector3((Math.random() - .5) * 4, Math.random() * 2, (Math.random() - .5) * 4));
          this.battle.tracer(from, end, team, 85);
          this.audio.blaster(team === "separatist" ? "droid" : "clone", from);
          const travel = from.distanceTo(end) / 85;
          this.schedule(travel, () => {
            this.effects.sparksAt(end, new THREE.Vector3(0, 1, 0), team === "separatist" ? BOLT_COLORS.red : BOLT_COLORS.blue, 6, 4);
            this.effects.glow(end, (team === "separatist" ? BOLT_COLORS.red : BOLT_COLORS.blue).clone().multiplyScalar(.2), 1.2, .15);
          });
        });
      }
    };
    if (roll < .1) {
      const where = pick().clone();
      this.effects.explosion(where, .9);
      this.audio.explosion(where, .8);
    } else if (roll < .22) {
      const guns = this.world.gunshipGuns();
      const gun = guns[Math.floor(Math.random() * guns.length)];
      volley(gun, pick(), "republic", 5);
    } else {
      const a = pick(), b = pick();
      if (a.distanceTo(b) < 15) return;
      volley(a, b, Math.random() < .55 ? "separatist" : "republic", 2 + Math.floor(Math.random() * 3));
      if (Math.random() < .5) this.schedule(.5, () => volley(b, a, Math.random() < .5 ? "republic" : "separatist", 2 + Math.floor(Math.random() * 2)));
    }
  }

  private watchPerformance(): void {
    if (this.perf.checked || !this.running || this.testMode) return;
    const now = performance.now();
    const last = this.perf.last;
    this.perf.last = now;
    if (last < 0 || now - last > 250) return;
    this.perf.frames++;
    this.perf.elapsed += now - last;
    if (this.perf.elapsed < 5000) return;
    this.perf.checked = true;
    const fps = this.perf.frames / (this.perf.elapsed / 1000);
    if (fps < 40 && this.quality !== "low") {
      this.applyQuality(this.quality === "high" ? "medium" : "low");
      this.radio("Command · Visor", `Graphics stepped down to ${this.quality} for smoother combat (${Math.round(fps)} fps). Adjustable in pause menu.`);
    }
  }

  private schedule(delay: number, task: () => void): void {
    this.scheduled.push({ at: this.time + delay, task });
  }

  private runScheduled(): void {
    for (let i = this.scheduled.length - 1; i >= 0; i--) {
      if (this.scheduled[i].at > this.time) continue;
      const { task } = this.scheduled[i];
      this.scheduled.splice(i, 1);
      task();
    }
  }

  // ------------------------------------------------------------------ HUD & Radar

  private buildFrontHud(): void {
    const front = this.$("#front");
    front.innerHTML = ZONES.map((zone, i) => `${i ? `<div class="link"><i></i></div>` : ""}<div class="node" data-zone="${i}"><span>${zone.id}</span><small class="label">${zone.name.split(" ")[0]}</small></div>`).join("");
    this.updateFrontHud();
  }

  private updateFrontHud(): void {
    const contested = this.phase?.spec.enemyZone ?? 1;
    document.querySelectorAll<HTMLElement>("#front .node").forEach((node, i) => {
      node.classList.toggle("ours", i <= this.front);
      node.classList.toggle("contested", i === contested && i > this.front);
    });
    document.querySelectorAll<HTMLElement>("#front .link i").forEach((link, i) => {
      link.style.width = i < this.front ? "100%" : i === this.front && this.phase?.state === "capture" ? "50%" : "0";
    });
  }

  private showObjective(): void {
    if (this.mode !== "campaign") return;
    const p = this.phase;
    const zone = ZONES[p.spec.enemyZone];
    if (p.state === "fight") {
      this.$("#obj-kicker").textContent = `Sector ${zone.id} · ${p.index + 1} of ${PHASES.length}`;
      const indoor = this.world.nav.roofAt(zone.capture.x, zone.capture.y) !== null;
      this.$("#obj-title").textContent = p.index === PHASES.length - 1 ? "Defeat the Siege Commander" : indoor ? `Clear the ${zone.name}` : `Push the droids off ${zone.name}`;
      this.$("#capture-meter").classList.add("hidden");
    } else {
      this.$("#obj-kicker").textContent = "Droids falling back";
      this.$("#obj-title").textContent = `Secure ${zone.name}`;
      this.$("#capture-meter").classList.remove("hidden");
      this.world.captureMarkers[p.spec.enemyZone].group.visible = true;
    }
    this.updateFrontHud();
  }

  private updateCaptureVisual(): void {
    const p = this.phase;
    const marker = this.world.captureMarkers[p.spec.enemyZone];
    marker.fill.geometry.dispose();
    marker.fill.geometry = new THREE.RingGeometry(0, 4.3, 64, 1, Math.PI / 2, -Math.max(.001, p.capture) * Math.PI * 2).rotateX(-Math.PI / 2);
    marker.ring.rotation.y = this.time * .4;
    this.$("#capture-fill").style.width = `${p.capture * 100}%`;
  }

  private updateHud(): void {
    const health = Math.ceil(this.health);
    this.$("#health").textContent = String(health);
    const bar = this.$("#health-bar");
    bar.style.width = `${this.health}%`;
    bar.style.background = this.health < 35 ? "#ff5448" : "linear-gradient(90deg, #5bd2ff, #d7f8ff)";

    this.$("#grenades").innerHTML = Array.from({ length: MAX_GRENADES }, (_, i) => `<i class="${i < this.grenades ? "" : "used"}"></i>`).join("");
    this.$("#emps").innerHTML = Array.from({ length: MAX_EMPS }, (_, i) => `<i class="${i < this.empPoppers ? "" : "used"}"></i>`).join("");

    if (this.battle) {
      const living = this.battle.aliveCount("republic");
      this.$("#squad").innerHTML = Array.from({ length: SQUAD_SIZE }, (_, i) => `<i class="${i < living ? "" : "down"}"></i>`).join("");
      document.querySelectorAll<HTMLElement>("#squad-orders span").forEach((el) => {
        el.classList.toggle("active", el.dataset.order === this.battle.squadOrder);
      });
    }

    const ammoEl = this.$("#ammo");
    const maxEl = this.$("#ammo-max");
    const weaponName = this.$("#weapon-name");
    const mounted = this.interactive?.mountedTurret;
    if (mounted) {
      weaponName.textContent = "E-Web Repeating Blaster Turret";
      const pct = Math.round(mounted.heat * 100);
      ammoEl.textContent = mounted.overheated ? "HOT" : `${pct}%`;
      ammoEl.classList.toggle("low", mounted.overheated);
      ammoEl.classList.toggle("hot", !mounted.overheated && pct > 70);
      maxEl.textContent = "HEAT";
    } else {
      const spec = WEAPON_SPECS[this.activeWeapon];
      weaponName.textContent = spec.name;
      if (spec.usesHeat) {
        const pct = Math.round(this.z6Heat * 100);
        ammoEl.textContent = this.z6Overheated ? "HOT" : this.z6Venting ? "VENT" : `${pct}%`;
        ammoEl.classList.toggle("low", this.z6Overheated);
        ammoEl.classList.toggle("hot", !this.z6Overheated && pct > 72);
        maxEl.textContent = "HEAT";
      } else {
        const current = this.ammoByWeapon[this.activeWeapon];
        ammoEl.textContent = this.reloadStart >= 0 ? "--" : String(current).padStart(2, "0");
        ammoEl.classList.toggle("low", current < spec.magazine * .25);
        ammoEl.classList.remove("hot");
        maxEl.textContent = `/ ${spec.magazine}`;
      }
    }

    document.querySelectorAll<HTMLElement>("#arsenal span").forEach((el) => {
      el.classList.toggle("active", !mounted && el.dataset.weapon === this.activeWeapon);
    });
  }

  private updateHudFrame(delta: number): void {
    if (!this.started || this.ended) return;

    // Objective & world marker
    let objectiveTarget: THREE.Vector3 | null = null;
    if (this.mode === "campaign") {
      const p = this.phase;
      const zone = ZONES[p.spec.enemyZone];
      if (p.state === "fight") {
        const left = Math.max(0, p.spec.quota - p.killed);
        const boss = this.battle.activeBoss();
        this.$("#obj-detail").textContent = boss
          ? `Siege Commander + ${Math.max(0, this.battle.aliveCount("separatist", p.spec.enemyZone) - 1)} escorts`
          : `${left} droid${left === 1 ? "" : "s"} holding the sector`;
      } else if (p.state === "capture") {
        this.$("#obj-detail").textContent = p.capture > 0 ? `Securing… ${Math.floor(p.capture * 100)}%` : "Stand in the marked zone";
      } else this.$("#obj-detail").textContent = "Regrouping";

      objectiveTarget = p.state === "capture" ? new THREE.Vector3(zone.capture.x, 2.4, zone.capture.y) : new THREE.Vector3(zone.center.x, 3, zone.center.y);
      if (p.state === "fight" && p.spawned >= p.spec.quota) {
        const stragglers = this.battle.actors.filter((a) => a.alive && a.team === "separatist");
        if (stragglers.length && stragglers.length <= 3) {
          stragglers.sort((a, b) => a.position.distanceToSquared(this.feet) - b.position.distanceToSquared(this.feet));
          objectiveTarget = stragglers[0].position.clone().setY(stragglers[0].position.y + 2.3);
        }
      }
      if (p.state === "capture") this.updateCaptureVisual();
    } else if (this.waveState) {
      const zone = ZONES[this.waveState.zone];
      objectiveTarget = new THREE.Vector3(zone.center.x, 2.6, zone.center.y);
    }

    const marker = this.$("#marker");
    if (objectiveTarget) {
      const projected = objectiveTarget.clone().project(this.camera);
      const behind = projected.z > 1;
      let sx = (projected.x * .5 + .5) * innerWidth, sy = (-projected.y * .5 + .5) * innerHeight;
      if (behind) { sx = innerWidth - sx; sy = innerHeight - 60; }
      sx = THREE.MathUtils.clamp(sx, 40, innerWidth - 40);
      sy = THREE.MathUtils.clamp(sy, 90, innerHeight - 60);
      marker.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`;
      marker.classList.toggle("enemy", this.mode === "waves" || this.phase.state === "fight");
      const distance = Math.hypot(this.feet.x - objectiveTarget.x, this.feet.z - objectiveTarget.z);
      this.$("#marker-dist").textContent = `${Math.round(distance)} m`;
      const fadeClose = this.mode === "campaign" && this.phase.state === "capture" && distance < 4.4;
      marker.style.opacity = this.scope > .5 ? "0" : this.ads > .5 || fadeClose ? ".25" : "1";
    }

    // Boss Armor & Deflector Shield Bar
    const boss = this.battle.activeBoss();
    const bossBar = this.$("#boss-bar");
    if (boss) {
      bossBar.classList.remove("hidden");
      this.$("#boss-phase").textContent = boss.bossPhase === 2 ? "PHASE II · OVERLOAD SHIELD" : "PHASE I · HEAVY ASSAULT";
      this.$("#boss-hp-fill").style.width = `${Math.max(0, boss.hp / boss.maxHp) * 100}%`;
      const shieldTrack = this.$("#boss-shield-track");
      shieldTrack.classList.toggle("hidden", boss.maxShield <= 0);
      if (boss.maxShield > 0) {
        this.$("#boss-shield-fill").style.width = `${Math.max(0, boss.shield / boss.maxShield) * 100}%`;
      }
    } else {
      bossBar.classList.add("hidden");
    }

    // Tactical Gear Cooldowns (Bacta & Visor Scan)
    const bactaEl = this.$("#gear-bacta");
    const bactaCd = Math.max(0, this.bactaReadyAt - this.time);
    bactaEl.classList.toggle("cooling", bactaCd > 0);
    bactaEl.querySelector("b")!.textContent = bactaCd > 0 ? `${Math.ceil(bactaCd)}s` : "READY";

    const scanEl = this.$("#gear-scan");
    const scanActive = this.time < this.scanActiveUntil;
    const scanCd = Math.max(0, this.scanReadyAt - this.time);
    scanEl.classList.toggle("active", scanActive);
    scanEl.classList.toggle("cooling", !scanActive && scanCd > 0);
    scanEl.querySelector("b")!.textContent = scanActive ? "ACTIVE" : scanCd > 0 ? `${Math.ceil(scanCd)}s` : "READY";

    // Context Interact Prompt (E-Web Turret)
    const prompt = this.$("#interact-prompt");
    if (this.interactive.mountedTurret) {
      prompt.textContent = "[E] Dismount E-Web Turret";
      prompt.classList.remove("hidden");
    } else {
      const nearTurret = this.interactive.nearestTurret(this.feet);
      if (nearTurret) {
        prompt.textContent = "[E] Mount E-Web Repeating Blaster Turret";
        prompt.classList.remove("hidden");
      } else {
        prompt.classList.add("hidden");
      }
    }

    // Reload / Heat Bar
    const reloadBar = this.$("#reload-bar");
    const spec = WEAPON_SPECS[this.activeWeapon];
    if (this.interactive.mountedTurret) {
      reloadBar.classList.add("show", "heat");
      (reloadBar.firstElementChild as HTMLElement).style.width = `${this.interactive.mountedTurret.heat * 100}%`;
      this.updateHud();
    } else if (spec.usesHeat) {
      reloadBar.classList.toggle("show", this.z6Heat > 0.01);
      reloadBar.classList.add("heat");
      (reloadBar.firstElementChild as HTMLElement).style.width = `${this.z6Heat * 100}%`;
      this.updateHud();
    } else {
      reloadBar.classList.remove("heat");
      reloadBar.classList.toggle("show", this.reloadStart >= 0);
      if (this.reloadStart >= 0) {
        (reloadBar.firstElementChild as HTMLElement).style.width = `${Math.min(1, (this.time - this.reloadStart) / spec.reloadTime) * 100}%`;
      }
    }

    // Reticle spread & target highlight
    const reticle = this.$("#reticle");
    const moving = Math.min(1, Math.hypot(this.velocity.x, this.velocity.z) / 4.6);
    const gap = 6 + (moving * 9 + this.bloomSpread * 6 + (this.grounded ? 0 : 14)) * (1 - this.ads * .7);
    const lines = reticle.querySelectorAll<HTMLElement>("i");
    lines[0].style.transform = `translateX(${-gap - 9}px)`;
    lines[1].style.transform = `translateX(${gap}px)`;
    lines[2].style.transform = `translateY(${-gap - 9}px)`;
    lines[3].style.transform = `translateY(${gap}px)`;
    reticle.style.opacity = this.scope > .3 ? "0" : this.isSprinting() || this.reloadStart >= 0 ? ".2" : "1";
    this.raycaster.set(this.eyePosition, this.camera.getWorldDirection(new THREE.Vector3()));
    this.raycaster.far = 120;
    this.raycaster.firstHitOnly = true;
    const look = this.raycaster.intersectObjects([...this.battle.targetMeshes, ...this.interactive.shootables, ...this.world.shootables], false)[0];
    // Reproject the helmet ray so nearby cover and targets retain correct parallax.
    const aim = this.trooper?.root.visible
      ? this.raycaster.ray.at(look?.distance ?? 120, new THREE.Vector3()).project(this.camera) : null;
    for (const element of [reticle, this.$("#hit-marker")]) {
      element.style.left = aim ? (50 + 50 * aim.x) + "%" : "";
      element.style.top = aim ? (50 - 50 * aim.y) + "%" : "";
    }
    reticle.classList.toggle("enemy", Boolean(look?.object.userData.actor || look?.object.userData.destructible));

    // Visor Tactical Scan screen-space tags
    this.updateScanTags(scanActive);

    // Circular Helmet Motion Radar
    this.renderRadar(objectiveTarget);

    this.hitMarkerTimer -= delta;
    if (this.hitMarkerTimer <= 0) this.$("#hit-marker").className = "";
    this.bannerTimer -= delta;
    if (this.bannerTimer <= 0) this.$("#banner").classList.remove("show");
    this.radioTimer -= delta;
    if (this.radioTimer <= 0) {
      const next = this.radioQueue.shift();
      const radio = this.$("#radio");
      if (next) {
        radio.querySelector(".radio-from")!.textContent = next.from;
        radio.querySelector("p")!.textContent = next.text;
        radio.classList.add("show");
        this.radioTimer = 2.2 + next.text.length * .042;
        this.audio.ui("beep");
      } else radio.classList.remove("show");
    }
  }

  private updateScanTags(active: boolean): void {
    const container = this.$("#scan-tags");
    if (!active) {
      if (container.childElementCount > 0) container.innerHTML = "";
      return;
    }
    const items: Array<{ x: number; y: number; text: string; cls: string }> = [];
    const proj = new THREE.Vector3();
    for (const actor of this.battle.actors) {
      if (!actor.alive || actor.team !== "separatist") continue;
      if (actor.position.distanceTo(this.feet) > 85) continue;
      proj.copy(actor.position).setY(actor.position.y + actor.height + .35).project(this.camera);
      if (proj.z > 1) continue;
      const sx = (proj.x * .5 + .5) * innerWidth;
      const sy = (-proj.y * .5 + .5) * innerHeight;
      if (sx < 20 || sx > innerWidth - 20 || sy < 20 || sy > innerHeight - 20) continue;
      const label = actor.kind === "b2_boss" ? "COMMANDER" : actor.kind === "droideka" ? "DROIDEKA" : actor.kind === "bx_commando" ? "COMMANDO" : actor.kind === "b1_sniper" ? "MARKSMAN" : actor.kind === "aqua" ? "AQUA" : actor.kind === "b2" ? "B2 SUPER" : "B1";
      items.push({ x: sx, y: sy, text: label, cls: "scan-tag" });
    }
    for (const prop of this.interactive.props) {
      if (!prop.alive || prop.spec.kind !== "canister") continue;
      if (prop.worldPos.distanceTo(this.feet) > 65) continue;
      proj.copy(prop.worldPos).setY(prop.worldPos.y + .7).project(this.camera);
      if (proj.z > 1) continue;
      const sx = (proj.x * .5 + .5) * innerWidth;
      const sy = (-proj.y * .5 + .5) * innerHeight;
      if (sx < 20 || sx > innerWidth - 20 || sy < 20 || sy > innerHeight - 20) continue;
      items.push({ x: sx, y: sy, text: "TIBANNA", cls: "scan-tag fuel" });
    }
    container.innerHTML = items.slice(0, 18)
      .map((it) => `<div class="${it.cls}" style="left:${it.x.toFixed(0)}px;top:${it.y.toFixed(0)}px">${it.text}</div>`)
      .join("");
  }

  private renderRadar(objective: THREE.Vector3 | null): void {
    const ctx = this.radarCtx;
    const size = 124;
    const cx = size / 2;
    const cy = size / 2;
    const maxR = 54;
    const range = 52; // meters represented by radar radius

    ctx.clearRect(0, 0, size, size);

    // Concentric range rings & crosshairs
    ctx.strokeStyle = "rgba(111, 216, 255, 0.2)";
    ctx.lineWidth = 1;
    for (const frac of [0.35, 0.68, 1]) {
      ctx.beginPath();
      ctx.arc(cx, cy, maxR * frac, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - maxR, cy); ctx.lineTo(cx + maxR, cy);
    ctx.moveTo(cx, cy - maxR); ctx.lineTo(cx, cy + maxR);
    ctx.stroke();

    // Forward field-of-view wedge
    ctx.fillStyle = "rgba(111, 216, 255, 0.08)";
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, maxR, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();

    // Camera forward projected onto XZ plane
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    const fx = forward.x, fz = forward.z;
    const flen = Math.hypot(fx, fz) || 1;
    const nfx = fx / flen, nfz = fz / flen;
    const nrx = -nfz, nrz = nfx; // player right vector

    const toRadar = (wx: number, wz: number): [number, number, number] => {
      const dx = wx - this.feet.x;
      const dz = wz - this.feet.z;
      const localForward = dx * nfx + dz * nfz;
      const localRight = dx * nrx + dz * nrz;
      const dist = Math.hypot(localForward, localRight);
      const scale = maxR / range;
      return [cx + localRight * scale, cy - localForward * scale, dist];
    };

    // Emplaced E-Web Turrets (small cyan squares)
    ctx.fillStyle = "rgba(111, 216, 255, 0.75)";
    for (const turret of this.interactive.turrets) {
      const [rx, ry, dist] = toRadar(turret.root.position.x, turret.root.position.z);
      if (dist > range) continue;
      ctx.fillRect(rx - 2.5, ry - 2.5, 5, 5);
    }

    // Volatile Tibanna Canisters (tiny amber ticks)
    ctx.fillStyle = "rgba(255, 179, 92, 0.7)";
    for (const prop of this.interactive.props) {
      if (!prop.alive || prop.spec.kind !== "canister") continue;
      const [rx, ry, dist] = toRadar(prop.worldPos.x, prop.worldPos.z);
      if (dist > range) continue;
      ctx.fillRect(rx - 1.5, ry - 1.5, 3, 3);
    }

    // Actors (Allies in cyan, Droids in red/amber, Boss as large diamond)
    for (const actor of this.battle.actors) {
      if (!actor.alive) continue;
      const [rx, ry, dist] = toRadar(actor.position.x, actor.position.z);
      if (dist > range) continue;
      if (actor.team === "republic") {
        ctx.fillStyle = "#6fd8ff";
        ctx.beginPath();
        ctx.arc(rx, ry, 2.7, 0, Math.PI * 2);
        ctx.fill();
      } else if (actor.kind === "b2_boss") {
        ctx.fillStyle = "#ff4228";
        ctx.strokeStyle = "#ffd166";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(rx, ry - 5.5);
        ctx.lineTo(rx + 5.5, ry);
        ctx.lineTo(rx, ry + 5.5);
        ctx.lineTo(rx - 5.5, ry);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else if (actor.kind === "droideka" || actor.kind === "bx_commando" || actor.kind === "b2") {
        ctx.fillStyle = "#ff5c45";
        ctx.beginPath();
        ctx.arc(rx, ry, 3.3, 0, Math.PI * 2);
        ctx.fill();
        if (actor.shieldActive) {
          ctx.strokeStyle = "#6fd8ff";
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(rx, ry, 5, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = "rgba(255, 92, 69, 0.9)";
        ctx.beginPath();
        ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Objective rim indicator
    if (objective) {
      const [ox, oy, dist] = toRadar(objective.x, objective.z);
      const vx = ox - cx, vy = oy - cy;
      const vl = Math.hypot(vx, vy) || 1;
      const clampedR = Math.min(maxR, (dist / range) * maxR);
      const px = cx + (vx / vl) * clampedR;
      const py = cy + (vy / vl) * clampedR;
      ctx.strokeStyle = "#ffb35c";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(px, py, 3.6, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Player chevron at center
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(cx, cy - 4.5);
    ctx.lineTo(cx + 3.5, cy + 3.5);
    ctx.lineTo(cx, cy + 1.5);
    ctx.lineTo(cx - 3.5, cy + 3.5);
    ctx.closePath();
    ctx.fill();
  }

  private hitMarker(kind: "hit" | "head" | "kill" | "shield"): void {
    const marker = this.$("#hit-marker");
    marker.className = `show ${kind === "hit" ? "" : kind}`;
    this.hitMarkerTimer = kind === "kill" ? .3 : .13;
    if (kind !== "kill" && kind !== "shield") this.audio.ui(kind === "head" ? "headshot" : "hit");
  }

  private killfeed(html: string, kind: string): void {
    const feed = this.$("#killfeed");
    const item = document.createElement("div");
    item.className = kind;
    item.innerHTML = html;
    feed.prepend(item);
    setTimeout(() => item.remove(), 4000);
    while (feed.children.length > 5) feed.lastElementChild?.remove();
  }

  private banner(kicker: string, title: string, enemy = false): void {
    const banner = this.$("#banner");
    banner.querySelector("small")!.textContent = kicker;
    banner.querySelector("strong")!.textContent = title.toUpperCase();
    banner.classList.toggle("enemy", enemy);
    banner.classList.add("show");
    this.bannerTimer = 3.2;
  }

  private radio(from: string, text: string): void {
    this.radioQueue.push({ from, text });
  }

  private damageFlash(): void {
    const flash = this.$("#damage-flash");
    flash.classList.add("show");
    requestAnimationFrame(() => setTimeout(() => flash.classList.remove("show"), 60));
  }

  private damageArc(from: THREE.Vector3): void {
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    const toSource = from.clone().sub(this.camera.position);
    const angle = Math.atan2(toSource.x, toSource.z) - Math.atan2(forward.x, forward.z);
    const arc = document.createElement("div");
    arc.style.transform = `rotate(${-angle}rad)`;
    this.$("#damage-arcs").append(arc);
    setTimeout(() => arc.remove(), 1200);
  }
}
