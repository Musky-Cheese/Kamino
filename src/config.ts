import * as THREE from "three";

/**
 * Battlefield layout. The front runs along -Z: the player starts on Aurek pad, pushes the droids back to
 * Dorn landing, then follows them into the Tipoca cloning facility.
 */

export type ZoneId = "A" | "B" | "C" | "D" | "E" | "F" | "G";

export type CoverSpec = { kind: "barricade" | "crate" | "pod" | "dais" | "console" | "tank"; x: number; z: number; rotation?: number };

/** A doorway droids walk out of: `start` is hidden behind the wall, `exit` is just inside the room. */
export type SpawnDoor = { start: THREE.Vector2; exit: THREE.Vector2 };

export type Zone = {
  id: ZoneId;
  name: string;
  center: THREE.Vector2;
  radius: number;
  capture: THREE.Vector2;
  cover: CoverSpec[];
  /** Indoor sectors are rectangular rooms (half extents) instead of round platforms. */
  room?: { hw: number; hd: number; ceiling: number };
  /** Indoor sectors are reinforced through these doors rather than from the landing craft. */
  spawns?: SpawnDoor[];
};

export type Bridge = {
  from: number;
  to: number;
  a: THREE.Vector2;
  b: THREE.Vector2;
  halfWidth: number;
  main: boolean;
  /** An interior doorway rather than a bridge over the sea: no deck is built and no rail gap is cut. */
  door?: boolean;
};

const v = (x: number, z: number) => new THREE.Vector2(x, z);

export const ZONES: Zone[] = [
  {
    id: "A",
    name: "Aurek Landing Pad",
    center: v(0, 62),
    radius: 17,
    capture: v(0, 62),
    cover: [
      { kind: "crate", x: 7, z: -8 }, { kind: "crate", x: 8.3, z: -7.2 }, { kind: "barricade", x: -3, z: -11 },
      { kind: "barricade", x: 9, z: -12, rotation: .5 }, { kind: "crate", x: 11, z: 3 }, { kind: "pod", x: 12.5, z: -2 },
    ],
  },
  {
    id: "B",
    name: "Besh Junction",
    center: v(0, 18),
    radius: 14,
    capture: v(0, 18),
    cover: [
      { kind: "pod", x: -8, z: -3 }, { kind: "pod", x: 8, z: 3 }, { kind: "barricade", x: -3.5, z: 6 },
      { kind: "barricade", x: 4, z: -4.5 }, { kind: "barricade", x: -6, z: -9, rotation: -.4 }, { kind: "crate", x: 6, z: 9 },
      { kind: "crate", x: 7.2, z: 9.6 }, { kind: "barricade", x: 9.5, z: -6, rotation: .5 }, { kind: "crate", x: -10, z: 5 },
    ],
  },
  {
    id: "C",
    name: "Cresh Plaza",
    center: v(-4, -28),
    radius: 16,
    capture: v(-4, -28),
    cover: [
      { kind: "dais", x: 0, z: 0 }, { kind: "pod", x: -11, z: -4 }, { kind: "pod", x: 11, z: 3 },
      { kind: "barricade", x: 6, z: -9 }, { kind: "barricade", x: -5, z: 9.5 }, { kind: "barricade", x: -10.5, z: 7, rotation: .6 },
      { kind: "barricade", x: 10.5, z: -8.5, rotation: -.5 }, { kind: "crate", x: 4, z: 10 }, { kind: "crate", x: -6, z: -11 },
      { kind: "barricade", x: 1, z: -12.5 },
    ],
  },
  {
    id: "D",
    name: "Dorn Landing Platform",
    center: v(2, -82),
    radius: 29,
    capture: v(2, -62),
    cover: [
      { kind: "barricade", x: -9, z: 15 }, { kind: "barricade", x: 9, z: 15 }, { kind: "barricade", x: -19, z: 3, rotation: .9 },
      { kind: "barricade", x: 20, z: 2, rotation: -.9 }, { kind: "crate", x: -7, z: 20 }, { kind: "crate", x: 7, z: 20 },
      { kind: "crate", x: -19, z: 11 }, { kind: "pod", x: 20, z: 12 }, { kind: "barricade", x: -6, z: 3 },
      { kind: "barricade", x: 8, z: 2, rotation: .3 }, { kind: "pod", x: -18, z: -9 }, { kind: "pod", x: 19, z: -11 },
      { kind: "barricade", x: -13, z: -17, rotation: -.4 }, { kind: "barricade", x: 14, z: -17, rotation: .35 },
      { kind: "crate", x: -5, z: -22 }, { kind: "crate", x: 6, z: -22 },
    ],
  },
  {
    id: "E",
    name: "Tipoca Facility Lobby",
    center: v(2, -142),
    radius: 27,
    capture: v(2, -146),
    cover: [
      { kind: "barricade", x: -9, z: 10 }, { kind: "barricade", x: 9, z: 10 }, { kind: "pod", x: -15, z: 1 },
      { kind: "pod", x: 15, z: 1 }, { kind: "crate", x: -8, z: -7 }, { kind: "crate", x: 8, z: -7 },
      { kind: "barricade", x: -11, z: -14, rotation: .3 }, { kind: "barricade", x: 11, z: -14, rotation: -.3 },
      // Kept off the centre line so the walk to the blast door stays clear.
      { kind: "barricade", x: -5, z: -11 }, { kind: "crate", x: 5.5, z: -12.5 },
    ],
    // Service doors in the back wall: once Dorn falls, the lander is behind the front line.
    spawns: [
      { start: v(-12, -163.2), exit: v(-12, -159.4) },
      { start: v(16, -163.2), exit: v(16, -159.4) },
    ],
  },
  {
    // A 6 m walkway with three pairs of alcoves; the solid blocks between them are the only cover.
    id: "F",
    name: "Security Corridor",
    center: v(2, -181),
    radius: 7,
    capture: v(2, -181),
    room: { hw: 7, hd: 20, ceiling: 4.4 },
    cover: [
      { kind: "barricade", x: 1.2, z: 15 }, { kind: "crate", x: 1.9, z: 6 }, { kind: "barricade", x: -1.2, z: -5 },
      { kind: "crate", x: 1.9, z: -15 },
    ],
    spawns: [
      { start: v(-6.8, -192), exit: v(-3.6, -192) },
      { start: v(10.8, -192), exit: v(7.6, -192) },
    ],
  },
  {
    // Tall growth-tank hall ending in a raised control deck under the storm windows.
    id: "G",
    name: "Cloning Hall",
    center: v(2, -229),
    radius: 22,
    capture: v(2, -232),
    room: { hw: 22, hd: 28, ceiling: 13 },
    cover: [
      ...[18, 10, 2, -6, -14].flatMap((z) => [-15, -8, 8, 15].map((x) => ({ kind: "tank" as const, x, z }))),
      { kind: "barricade", x: -1, z: 4 }, { kind: "barricade", x: 2, z: -9 }, { kind: "crate", x: 4.5, z: 14 },
      { kind: "crate", x: -4.5, z: -2 }, { kind: "console", x: -5, z: -21.5 }, { kind: "console", x: 5, z: -21.5 },
      { kind: "crate", x: 0, z: -24 },
    ],
    spawns: [
      { start: v(-21.8, -241), exit: v(-18, -241) },
      { start: v(25.8, -241), exit: v(22, -241) },
      { start: v(-16, -258.8), exit: v(-16, -254.5) },
      { start: v(20, -258.8), exit: v(20, -254.5) },
    ],
  },
];

/** Raised control deck at the far end of the cloning hall (walkable, one step up). */
export const CONTROL_DECK = { x: 2, z: -251.5, width: 22, depth: 7, height: .4 };

export const BRIDGES: Bridge[] = [
  { from: 0, to: 1, a: v(0, 46.5), b: v(0, 31), halfWidth: 3, main: true },
  { from: 0, to: 1, a: v(-10, 50), b: v(-9, 28), halfWidth: 1.8, main: false },
  { from: 1, to: 2, a: v(-1, 5), b: v(-3, -13), halfWidth: 3, main: true },
  { from: 1, to: 2, a: v(9, 8), b: v(7, -19), halfWidth: 1.8, main: false },
  { from: 2, to: 3, a: v(-3, -43), b: v(0, -63), halfWidth: 3, main: true },
  { from: 2, to: 3, a: v(-15, -38), b: v(-11, -68), halfWidth: 1.8, main: false },
  { from: 3, to: 4, a: v(2, -110), b: v(2, -115), halfWidth: 4, main: true },
  { from: 3, to: 4, a: v(-17, -101), b: v(-18, -122), halfWidth: 1.8, main: false },
  { from: 4, to: 5, a: v(2, -156), b: v(2, -166), halfWidth: 2, main: true, door: true },
  { from: 5, to: 6, a: v(2, -196), b: v(2, -206), halfWidth: 3, main: true, door: true },
];

/** Raised central dais in Cresh Plaza. */
export const DAIS = { innerRadius: 4.6, outerRadius: 6.8, height: 1.05 };

/** The Separatist landing craft parked on Dorn, droids pour out of its ramp. */
export const LANDER = { x: 2, z: -90, ramp: v(2, -75) };

export const PLAYER_START = new THREE.Vector3(5, 0, 74.5);

export type GameMode = "campaign" | "waves";
export type WeaponId = "dc15a" | "dc15s" | "z6";
export type SquadOrder = "follow" | "hold" | "assault";

export type PhaseSpec = {
  enemyZone: number;
  quota: number;
  maxAlive: number;
  superDroids: number;
  snipers: number;
  aquaDroids: number;
  droidekas: number;
  commandos: number;
  boss?: boolean;
  initial: number;
};

export const PHASES: PhaseSpec[] = [
  { enemyZone: 1, quota: 14, maxAlive: 7, superDroids: 0, snipers: 2, aquaDroids: 2, droidekas: 0, commandos: 0, initial: 7 },
  { enemyZone: 2, quota: 20, maxAlive: 9, superDroids: 2, snipers: 2, aquaDroids: 3, droidekas: 1, commandos: 0, initial: 8 },
  { enemyZone: 3, quota: 28, maxAlive: 12, superDroids: 4, snipers: 3, aquaDroids: 4, droidekas: 2, commandos: 0, initial: 10 },
  { enemyZone: 4, quota: 20, maxAlive: 9, superDroids: 2, snipers: 2, aquaDroids: 2, droidekas: 1, commandos: 3, initial: 8 },
  { enemyZone: 5, quota: 18, maxAlive: 8, superDroids: 2, snipers: 1, aquaDroids: 0, droidekas: 1, commandos: 4, initial: 7 },
  { enemyZone: 6, quota: 22, maxAlive: 10, superDroids: 3, snipers: 2, aquaDroids: 2, droidekas: 2, commandos: 3, boss: true, initial: 8 },
];

export type CheckpointSpec = {
  phase: number;
  label: string;
  feet: [number, number];
  allies: Array<[number, number]>;
  allyZone: number;
  copy: string;
};

export const CHECKPOINTS: CheckpointSpec[] = [
  {
    phase: 0, label: "Sector A · Aurek Landing Pad (Full Campaign)",
    feet: [5, 74.5], allies: [[-2, 67], [2.5, 67.5], [-3.5, 71], [8.5, 68.5]], allyZone: 0,
    copy: "Separatist forces have breached Tipoca City in an assault on the clone DNA chambers. Lead your squad across the storm-lashed bridges, break their beachhead at Dorn, and retake the Cloning Hall.",
  },
  {
    phase: 1, label: "Sector B · Besh Junction Secured",
    feet: [0, 22], allies: [[-3, 21], [3, 21], [-5, 19], [5, 19]], allyZone: 1,
    copy: "Besh Junction is back under Republic control. Push across the exposed bridge into Cresh Plaza—Aqua Droids and a Droideka unit are digging in around the central dais.",
  },
  {
    phase: 2, label: "Sector C · Cresh Plaza Secured",
    feet: [-4, -22], allies: [[-7, -23], [-1, -23], [-8, -26], [1, -26]], allyZone: 2,
    copy: "Cresh Plaza holds. Ahead lies Dorn Landing Platform where a Separatist C-9979 lander is unloading heavy battle droids. Break their beachhead.",
  },
  {
    phase: 3, label: "Sector D · Tipoca Facility Breach",
    feet: [2, -120], allies: [[-1, -119], [5, -120], [-3, -123], [7, -124]], allyZone: 4,
    copy: "Dorn is secure, but surviving CIS squads and BX-Series Commando Droids have sealed themselves inside Tipoca City. Clear the facility room by room.",
  },
  {
    phase: 4, label: "Sector E · Security Corridor Approach",
    feet: [2, -150], allies: [[-1, -149], [5, -150], [-2, -153], [6, -153]], allyZone: 4,
    copy: "The facility lobby is clear. BX Commando Droids are holding the tight security corridor ahead—switch to your DC-15S carbine for close quarters.",
  },
  {
    phase: 5, label: "Sector G · Cloning Hall Last Stand",
    feet: [2, -186], allies: [[0, -183], [4, -183], [-1, -188], [5, -188]], allyZone: 5,
    copy: "The corridor is ours. A heavy B2-HA Siege Commander and its escort have fortified the Cloning Hall. Protect the growth tanks and break the invasion.",
  },
];

export type TurretSpec = { id: string; zone: number; x: number; z: number; yaw: number };

export const TURRETS: TurretSpec[] = [
  { id: "turret-b", zone: 1, x: 0.4, z: 26.5, yaw: Math.PI },
  { id: "turret-c", zone: 2, x: -10.5, z: -19.5, yaw: Math.PI - 0.18 },
  { id: "turret-d1", zone: 3, x: -11.5, z: -65.5, yaw: Math.PI + 0.15 },
  { id: "turret-d2", zone: 3, x: 15.5, z: -72, yaw: Math.PI - 0.35 },
  { id: "turret-g", zone: 6, x: 2, z: -209.5, yaw: Math.PI },
];

export type DestructibleSpec = {
  kind: "canister" | "supply_crate" | "shield_barricade";
  zone: number;
  x: number;
  z: number;
  rotation?: number;
};

export const DESTRUCTIBLES: DestructibleSpec[] = [
  // Volatile Tibanna Fuel Canisters positioned tactically near droid cover
  { kind: "canister", zone: 1, x: -5.8, z: 12.2 },
  { kind: "canister", zone: 1, x: 7.4, z: 14.2 },
  { kind: "canister", zone: 2, x: -10.2, z: -35.2 },
  { kind: "canister", zone: 2, x: 3.4, z: -33.2 },
  { kind: "canister", zone: 3, x: -4.8, z: -70.5 },
  { kind: "canister", zone: 3, x: 11.8, z: -73.8 },
  { kind: "canister", zone: 3, x: -12.5, z: -93.2 },
  { kind: "canister", zone: 3, x: 12.5, z: -93.2 },
  { kind: "canister", zone: 4, x: -6.8, z: -145.5 },
  { kind: "canister", zone: 4, x: 10.8, z: -145.5 },
  { kind: "canister", zone: 5, x: 0.2, z: -173.5 },
  { kind: "canister", zone: 5, x: 3.6, z: -188.5 },
  { kind: "canister", zone: 6, x: -3.8, z: -222.5 },
  { kind: "canister", zone: 6, x: 7.8, z: -222.5 },
  { kind: "canister", zone: 6, x: -3.8, z: -239.5 },
  { kind: "canister", zone: 6, x: 7.8, z: -239.5 },
  // Destructible Supply Crates (shatter into debris & drop Bacta/Tibanna pickups)
  { kind: "supply_crate", zone: 1, x: -1.8, z: 22.8, rotation: 0.2 },
  { kind: "supply_crate", zone: 2, x: 2.2, z: -21.2, rotation: -0.3 },
  { kind: "supply_crate", zone: 3, x: 0.5, z: -61.5, rotation: 0.1 },
  { kind: "supply_crate", zone: 3, x: -14.2, z: -76.5, rotation: 0.6 },
  { kind: "supply_crate", zone: 4, x: -2.2, z: -131.5, rotation: 0.15 },
  { kind: "supply_crate", zone: 5, x: 4.1, z: -179.5, rotation: 0 },
  { kind: "supply_crate", zone: 6, x: -3.2, z: -214.5, rotation: 0.25 },
  { kind: "supply_crate", zone: 6, x: 7.2, z: -214.5, rotation: -0.2 },
  // Portable CIS Energy Shield Barricades (breakable cover)
  { kind: "shield_barricade", zone: 1, x: 0.8, z: 14.5, rotation: 0.08 },
  { kind: "shield_barricade", zone: 2, x: -4.2, z: -34.5, rotation: -0.05 },
  { kind: "shield_barricade", zone: 3, x: 1.8, z: -78.5, rotation: 0 },
  { kind: "shield_barricade", zone: 4, x: 2.0, z: -148.5, rotation: 0 },
  { kind: "shield_barricade", zone: 6, x: 2.0, z: -234.0, rotation: 0 },
];

export type WaveArenaSpec = {
  id: string;
  name: string;
  zone: number;
  feet: [number, number];
  allies: Array<[number, number]>;
  description: string;
};

export const WAVE_ARENAS: WaveArenaSpec[] = [
  {
    id: "dorn",
    name: "Dorn Landing Platform",
    zone: 3,
    feet: [2, -62],
    allies: [[-5, -64], [9, -64], [-10, -70], [12, -70]],
    description: "Hold the massive landing district with two emplaced E-Web turrets as relentless Separatist waves pour off the C-9979 lander.",
  },
  {
    id: "cresh",
    name: "Cresh Plaza",
    zone: 2,
    feet: [-4, -22],
    allies: [[-8, -25], [1, -25], [-7, -30], [2, -30]],
    description: "Defend the central dais and flanking bridges of Cresh Plaza against waves attacking from Dorn and Besh.",
  },
];

/** Phase index of the first fight inside the facility (the lobby). */
export const FACILITY_PHASE = 3;

export const OCEAN_LEVEL = -38;

export type Quality = "low" | "medium" | "high";

