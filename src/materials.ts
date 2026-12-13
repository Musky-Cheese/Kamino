import * as THREE from "three";
import { addPuddles, addWeathering, surfaceUniforms, type SurfaceSet, type Surfaces } from "./surfaces";
import { grimeTextures, padMarkings, panelTextures, type PbrSet } from "./textures";

function standard(set: PbrSet | null, params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ ...(set ?? {}), ...params });
}

function glow(color: THREE.ColorRepresentation, intensity: number): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: 0x050607, emissive: color, emissiveIntensity: intensity, roughness: .4, metalness: 0 });
}

/** Shared materials. Static geometry is merged per material, so reuse matters. */
export class Materials {
  /** Deck plating on the y = 0 plane (receives planar reflections). */
  readonly deck: THREE.MeshStandardMaterial;
  readonly deckDark: THREE.MeshStandardMaterial;
  /** Same plating for surfaces off the reflection plane. */
  readonly deckRaised: THREE.MeshStandardMaterial;
  readonly hull: THREE.MeshStandardMaterial;
  readonly hullDark: THREE.MeshStandardMaterial;
  readonly trim: THREE.MeshStandardMaterial;
  readonly window: THREE.MeshStandardMaterial;
  readonly windowLit: THREE.MeshStandardMaterial;
  readonly warmLight: THREE.MeshStandardMaterial;
  readonly coolLight: THREE.MeshStandardMaterial;
  /** Lamp heads: dimmer than the strips so a sphere at eye height does not blow out to white. */
  readonly lampGlow: THREE.MeshStandardMaterial;
  readonly redLight: THREE.MeshStandardMaterial;
  readonly amberLight: THREE.MeshStandardMaterial;
  readonly hazard: THREE.MeshStandardMaterial;
  readonly sepHull: THREE.MeshStandardMaterial;
  readonly sepDark: THREE.MeshStandardMaterial;
  readonly repWhite: THREE.MeshStandardMaterial;
  readonly repRed: THREE.MeshStandardMaterial;
  readonly repGreen: THREE.MeshStandardMaterial;
  readonly canopy: THREE.MeshStandardMaterial;
  readonly fireGlow: THREE.MeshStandardMaterial;
  readonly crate: THREE.MeshStandardMaterial;
  /** Clean white Kaminoan interior walls: the hull plating without rain streaks. */
  readonly interior: THREE.MeshStandardMaterial;
  /** Dry, polished interior floor (off the reflection plane, no puddles). */
  readonly interiorFloor: THREE.MeshStandardMaterial;
  /** Storm windows of the cloning hall. */
  readonly glass: THREE.MeshStandardMaterial;
  readonly tankGlass: THREE.MeshStandardMaterial;
  readonly tankFluid: THREE.MeshStandardMaterial;
  private readonly padPaints = new Map<string, THREE.MeshStandardMaterial>();

  /**
   * `surfaces`: the loaded CC0 photo sets; without them (load failure) the procedural textures are used.
   * Texture repeats turn the world-space box UVs (see each placement's uvScale) into realistic tile sizes.
   */
  constructor(maxAnisotropy: number, surfaces: Surfaces | null = null) {
    const fromSet = (set: SurfaceSet, repeat: number, params: THREE.MeshStandardMaterialParameters & { metal?: boolean; ao?: boolean }) => {
      const { metal, ao, ...rest } = params;
      for (const texture of [set.map, set.normalMap, set.orm]) {
        texture.repeat.set(repeat, repeat);
        texture.anisotropy = maxAnisotropy;
      }
      // ORM packing: R = ambient occlusion, G = roughness, B = metalness (three reads those channels).
      return new THREE.MeshStandardMaterial({
        map: set.map, normalMap: set.normalMap, roughnessMap: set.orm, metalnessMap: metal ? set.orm : null, aoMap: ao ? set.orm : null, ...rest,
      });
    };
    const deckSet = surfaces ? null : panelTextures({
      size: 1024, cols: 8, rows: 8, seed: 11, base: [118, 138, 148], tone: .14, grime: .55, streaks: 0, wet: 1,
      roughness: .44, seam: 2, rivets: true, normalStrength: 5, vents: .06,
    });
    const deckDarkSet = surfaces ? null : panelTextures({
      size: 512, cols: 4, rows: 8, seed: 23, base: [62, 76, 86], tone: .1, grime: .5, streaks: 0, wet: .9,
      roughness: .45, seam: 2, rivets: true, normalStrength: 4, vents: .2,
    });
    const hullSet = surfaces ? null : panelTextures({
      size: 1024, cols: 6, rows: 10, seed: 41, base: [168, 184, 192], tone: .08, grime: .6, streaks: .5, wet: .5,
      roughness: .4, seam: 1.5, rivets: false, normalStrength: 3.5, bands: true,
    });
    const hullDarkSet = surfaces ? null : panelTextures({
      size: 512, cols: 4, rows: 6, seed: 59, base: [70, 86, 96], tone: .1, grime: .6, streaks: .45, wet: .5,
      roughness: .42, seam: 1.5, rivets: true, normalStrength: 3.5,
    });
    const sepSet = grimeTextures(71, [150, 124, 92], 1.1);
    for (const set of [deckSet, deckDarkSet, hullSet, hullDarkSet, sepSet]) {
      if (set) for (const texture of Object.values(set)) texture.anisotropy = maxAnisotropy;
    }

    if (surfaces) {
      surfaceUniforms.uWeathering.value = surfaces.weathering;
      this.deck = fromSet(surfaces.deck, 4, { color: 0x96a9b5, metal: true, metalness: .77, roughness: .91 });
      this.deckDark = fromSet(surfaces.deckDark, 2, { color: 0x99abb4, metal: true, metalness: .74, roughness: .73 });
      this.hull = fromSet(surfaces.hull, 2, { color: 0xcfdbe2, ao: true, metalness: .46, roughness: .62, normalScale: new THREE.Vector2(.58, .58) });
      this.hullDark = fromSet(surfaces.hullDark, 2.5, { color: 0x7d8a92, metal: true, metalness: .7, roughness: .9 });
      this.trim = fromSet(surfaces.trim, 1, { color: 0xc2cdd3, metal: true, metalness: 1, roughness: .6 });
      // Cloned before weathering so the interior stays clean.
      this.interior = this.hull.clone();
      addWeathering(this.hull);
      addWeathering(this.hullDark, .8);
    } else {
      this.deck = standard(deckSet, { metalness: .62, roughness: 1, normalScale: new THREE.Vector2(.9, .9) });
      this.deckDark = standard(deckDarkSet, { metalness: .7, roughness: 1, normalScale: new THREE.Vector2(.8, .8) });
      this.hull = standard(hullSet, { metalness: .45, roughness: 1, normalScale: new THREE.Vector2(.7, .7) });
      this.hullDark = standard(hullDarkSet, { metalness: .6, roughness: 1, normalScale: new THREE.Vector2(.7, .7) });
      this.trim = new THREE.MeshStandardMaterial({ color: 0x8ea3ad, metalness: .9, roughness: .22 });
      this.interior = this.hull.clone();
    }
    // A touch below the exterior white so the lining reads without going flat under the panel lights.
    this.interior.color.set(0xb8c6d9);
    this.interior.roughness = .46;
    this.interior.normalScale.setScalar(.13);
    this.interior.map = null;
    this.interior.aoMap = null;
    // Mostly dielectric so the lining takes diffuse light from the fixtures instead of mirroring a dark room.
    this.interior.metalness = .12;
    this.interiorFloor = this.interior.clone();
    this.interiorFloor.color.set(0xabbdd3);
    this.interiorFloor.normalScale.setScalar(.048);
    this.interiorFloor.roughnessMap = null;
    this.interiorFloor.roughness = .235;
    this.interiorFloor.metalness = .36;
    this.deckRaised = this.deck.clone();
    addPuddles(this.deckRaised, .35);
    this.window = new THREE.MeshStandardMaterial({ color: 0x050b10, metalness: .9, roughness: .06, emissive: 0x0a2230, emissiveIntensity: .6 });
    if (surfaces) {
      // Smudged glass: the grime mask (green channel) as roughness.
      const smudge = surfaces.weathering.clone();
      smudge.repeat.set(2, 2);
      this.window.roughnessMap = smudge;
      this.window.roughness = .35;
    }
    this.windowLit = glow(0xffdcab, 1.35);
    this.warmLight = glow(0xffe5b2, 1.68);
    this.coolLight = glow(0x71c4ff, 2.16);
    this.lampGlow = glow(0xffedcc, 3.3);
    this.redLight = glow(0xff3020, 6);
    this.amberLight = glow(0xff9a3a, 4);
    this.hazard = new THREE.MeshStandardMaterial({ color: 0xd9a043, metalness: .3, roughness: .5 });
    this.sepHull = standard(sepSet, { metalness: .55, roughness: 1, color: 0xffffff });
    this.sepDark = new THREE.MeshStandardMaterial({ color: 0x3b342c, metalness: .7, roughness: .5 });
    this.repWhite = new THREE.MeshStandardMaterial({ color: 0xc9cfcb, metalness: .35, roughness: .42 });
    this.repRed = new THREE.MeshStandardMaterial({ color: 0x8c1c18, metalness: .3, roughness: .5 });
    this.repGreen = new THREE.MeshStandardMaterial({ color: 0x55604a, metalness: .35, roughness: .5 });
    this.canopy = new THREE.MeshStandardMaterial({ color: 0x0b1a16, metalness: .9, roughness: .05, emissive: 0x0b2a1c, emissiveIntensity: .5 });
    this.fireGlow = glow(0xff6a1c, 7);
    this.crate = new THREE.MeshStandardMaterial({ color: 0x4f5a60, metalness: .55, roughness: .45 });
    this.glass = new THREE.MeshStandardMaterial({ color: 0x0a1820, metalness: .9, roughness: .05, transparent: true, opacity: .32, depthWrite: false });
    this.tankGlass = new THREE.MeshStandardMaterial({ color: 0x9fd8e6, metalness: .2, roughness: .08, transparent: true, opacity: .12, depthWrite: false });
    this.tankFluid = new THREE.MeshStandardMaterial({ color: 0x0b2a30, emissive: 0x2fb4c8, emissiveIntensity: .45, roughness: .3, metalness: 0, transparent: true, opacity: .42, depthWrite: false });
  }

  /** Puddles on the y = 0 decks. Call after the planar reflection patch, which replaces onBeforeCompile. */
  wetDecks(): void {
    addPuddles(this.deck, .86);
    addPuddles(this.deckDark, .78);
  }

  /** Animated detail (rain ripples) follows the game clock. */
  update(time: number): void {
    surfaceUniforms.uTime.value = time;
  }

  /** Weathering, wear and ripples are skipped on the Low preset. */
  setDetail(enabled: boolean): void {
    surfaceUniforms.uDetail.value = enabled ? 1 : 0;
  }

  padPaint(label: string, seed: number): THREE.MeshStandardMaterial {
    let material = this.padPaints.get(label);
    if (!material) {
      material = new THREE.MeshStandardMaterial({
        map: padMarkings(seed, label),
        transparent: true,
        roughness: .55,
        metalness: .1,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      this.padPaints.set(label, material);
    }
    return material;
  }
}
