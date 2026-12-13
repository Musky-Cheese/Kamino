import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

// Seconds on the simulation clock. The fourth interval ends at the open palm.
const DRAW = .10;
const STEP = .065;
export const RELEASE = DRAW + 4 * STEP;
const RETURN = DRAW + 7 * STEP;
export const THROW_DURATION = .70;
const arc = new THREE.CatmullRomCurve3([
  new THREE.Vector3(-.21, -.49, -.39),
  new THREE.Vector3(-.21, -.19, -.45),
  new THREE.Vector3(-.23, -.033, -.43),
  new THREE.Vector3(-.25, .042, -.39),
  new THREE.Vector3(-.13, .055, -.56),
  new THREE.Vector3(-.055, -.065, -.65),
  new THREE.Vector3(-.12, -.26, -.56),
  new THREE.Vector3(-.19, -.52, -.38),
], false, "catmullrom");

export function sampleThrow(seconds: number) {
  if (seconds < 0 || seconds >= THROW_DURATION) return null;
  const ease = THREE.MathUtils.smoothstep;
  const reach = ease(seconds, 0, DRAW) * (1 - ease(seconds, RETURN, THROW_DURATION));
  return {
    center: arc.getPoint(THREE.MathUtils.clamp((seconds - DRAW) / (RETURN - DRAW), 0, 1)),
    drawn: seconds >= DRAW && seconds <= RETURN,
    reach,
    windup: ease(seconds, DRAW, RELEASE - STEP) * (1 - ease(seconds, RELEASE - STEP, RELEASE)),
    open: ease(seconds, RELEASE - .035, RELEASE + .035),
    swing: ease(seconds, RELEASE - STEP, RELEASE + STEP) * (1 - ease(seconds, RELEASE + STEP, RETURN)),
  };
}

export type ThrowPose = NonNullable<ReturnType<typeof sampleThrow>>;

// Share the close-up meshes' geometry and materials across throws. Only the
// transform and the blinking band need to be independent in flight.
function propTemplate(emp: boolean) {
  const shell = new THREE.Mesh(
    emp ? new THREE.CylinderGeometry(.045, .045, .14, 24) : new THREE.SphereGeometry(.07, 32, 24),
    new THREE.MeshStandardMaterial({ color: emp ? 0x90a8b8 : 0xa9b2b8, metalness: .85, roughness: .31 }),
  );
  shell.castShadow = true;
  const trim = new THREE.MeshStandardMaterial({ color: 0x273743, metalness: .7, roughness: .39 });
  const radius = emp ? .046 : .07;
  const light = new THREE.Mesh(new THREE.TorusGeometry(radius, .004, 8, 40),
    new THREE.MeshStandardMaterial({ color: emp ? 0x051c28 : 0x220303, emissive: emp ? 0x46d8ff : 0xff2a10, emissiveIntensity: 3 }));
  light.rotation.x = Math.PI / 2;
  const rim = new THREE.TorusGeometry(radius, .003, 8, 40);
  const seam = new THREE.TorusGeometry(emp ? .045 : .05, .002, 6, 32);
  for (const side of [-1, 1]) {
    for (const geometry of [rim, seam]) {
      const ring = new THREE.Mesh(geometry, trim);
      ring.position.y = side * (geometry === rim ? .007 : emp ? .059 : .049);
      ring.rotation.x = Math.PI / 2;
      shell.add(ring);
    }
  }
  const distant = light.material.clone();
  distant.emissiveIntensity = 6.5;
  return { shell, light, distant };
}

const props = { thermal: propTemplate(false), emp: propTemplate(true) };

export function createThrowProp(kind: keyof typeof props) {
  const mesh = new THREE.Group();
  const light = props[kind].light.clone();
  mesh.add(props[kind].shell.clone(), light);
  return { kind, mesh, light };
}

/** Keep the band legible from shoulder distance without blooming over the glove. */
export function setPropDistance(prop: ReturnType<typeof createThrowProp>, closeUp: boolean) {
  const template = props[prop.kind];
  prop.light.material = closeUp ? template.light.material : template.distant;
  prop.light.scale.z = closeUp ? 1 : 2;
}

/** Close-up left glove. Its origin is the held prop's center in camera space. */
export class ThrowArm {
  readonly root = new THREE.Group();
  private readonly hand = new THREE.Group();
  private readonly forearm = new THREE.Group();
  private readonly fingers: { finger: THREE.Group; tip: THREE.Group }[] = [];
  private readonly thumb = new THREE.Group();
  private readonly elbow = new THREE.Vector3();

  constructor(armor: THREE.Material, glove: THREE.Material) {
    this.root.visible = false;
    this.root.add(this.hand, this.forearm);
    const pad = (parent: THREE.Group, material: THREE.Material, w: number, h: number, d: number,
      x: number, y: number, z: number, radius: number) => {
      const mesh = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, radius), material);
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    pad(this.hand, glove, .098, .112, .049, 0, -.039, .078, .02);
    pad(this.hand, armor, .084, .071, .018, 0, -.037, .102, .008);
    for (let i = 0; i < 4; i++) {
      const finger = new THREE.Group();
      finger.position.set((i - 1.5) * .023, i === 0 ? .002 : .01, .078);
      const length = [.038, .047, .051, .047][i];
      pad(finger, glove, .022, length + .01, .026, 0, length / 2, 0, .01);
      const tip = new THREE.Group();
      tip.position.y = length;
      pad(tip, glove, .021, length + .008, .024, 0, length / 2, 0, .01);
      finger.add(tip);
      this.hand.add(finger);
      this.fingers.push({ finger, tip });
    }
    this.thumb.position.set(.038, -.064, .073);
    pad(this.thumb, glove, .033, .079, .031, 0, .027, 0, .014);
    pad(this.thumb, glove, .03, .05, .029, 0, .075, -.012, .013).rotation.x = -.65;
    this.hand.add(this.thumb);

    // Wrist seal, tapered vambrace and raised edges, along the local Y axis.
    const sleeve = (mat: THREE.Material, top: number, bottom: number, length: number, y: number) => {
      const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, length, 16), mat);
      mesh.position.y = y;
      this.forearm.add(mesh);
    };
    sleeve(glove, .041, .052, .09, -.024);
    sleeve(armor, .052, .071, .245, -.17);
    sleeve(armor, .056, .056, .014, -.054);
    sleeve(glove, .054, .055, .005, -.068);
    sleeve(armor, .073, .073, .019, -.283);
    pad(this.forearm, glove, .13, .16, .13, 0, -.35, 0, .05);
  }

  update(pose: ThrowPose | null, offset: THREE.Vector3): void {
    this.root.visible = !!pose?.drawn;
    if (!pose?.drawn) return;
    const { center, windup, open, swing } = pose;
    // Cancel the shared viewmodel's translation while the other arm lowers.
    this.root.position.copy(offset).negate();
    this.hand.position.copy(center);
    this.hand.rotation.set(.18 * windup - .89 * swing, -.94 + .99 * swing, .24 - .55 * windup - .99 * swing);
    this.fingers.forEach(({ finger, tip }, i) => {
      finger.rotation.set(-.49 + open * (.46 + .05 * i), 0, (1.5 - i) * (.04 + .15 * open));
      tip.rotation.x = -1.07 + .91 * open;
    });
    this.thumb.rotation.set(-.93 + .55 * open, .1, -.54 - .42 * open);
    const wrist = this.forearm.position.set(0, -.087, .081).applyQuaternion(this.hand.quaternion).add(center);
    this.elbow.set(-.4 - windup * .07, -.36 + .1 * windup, -.04 - .19 * swing);
    this.forearm.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, this.elbow.sub(wrist).normalize().negate());
  }
}
