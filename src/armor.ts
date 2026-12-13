import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { extendShader } from "./surfaces";

// All dimensions in metres. Each moving assembly is one draw call, including
// its fasteners, paint, rubber seals and optics. Only the pose varies per actor.
type Point = [number, number, number];
type Finish = [color: number, metal: number, rough: number, emission?: number];
type Section = [y: number, halfWidth: number, halfDepth: number, offsetZ?: number];
export const finishes = {
  gasket: [0x191c20, .15, .61], iron: [0x43474a, .74, .4], nickel: [0x969993, .88, .28],
  black: [0x2d3032, .71, .31], gunmetal: [0x535559, .57, .39], graphite: [0x393b40, .44, .45],
  carapace: [0x79382b, .58, .33], copper: [0x915035, .65, .39], umber: [0x644234, .62, .46], brass: [0xc09666, .74, .32],
  slate: [0x475862, .55, .4], sea: [0x778e97, .52, .4], pearl: [0xa8b6b6, .37, .35],
  ivory: [0xc7b69a, .31, .44], yellow: [0xe8ad34, .21, .49],
  red: [0xff1004, .2, .19, 2.65], white: [0xe6f4ff, .16, .14, 2.8],
} satisfies Record<string, Finish>;

/** Broad reflections from the cloud bank and overhead strips. The ordinary
 * environment probe mostly sees unlit deck when the wearer faces the camera. */
export function reflectSky(material: THREE.MeshStandardMaterial): void {
  extendShader(material, "sky-strip", shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `
      vec3 eyeDir = normalize(vViewPosition);
      vec3 rSky = reflect(-eyeDir, normal);
      float grazing = pow(1. - clamp(dot(normal,eyeDir),0.,1.), 3.);
      float strip = smoothstep(.68,.95,rSky.y) * (1.-roughnessFactor);
      float roll = smoothstep(.78,.995,abs(rSky.x)) * .14;
      vec3 steel = vec3(.31,.56,.86);
      outgoingLight += steel * (.014 + .085*grazing + strip*.22 + roll) * (.45 + metalnessFactor*.73);
      #include <opaque_fragment>`);
  });
}

const armor = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
extendShader(armor, "machined", shader => {
  const varyings = "varying vec3 vFinish, vPart, vAxis;";
  shader.vertexShader = `attribute vec3 finish; ${varyings}\n` + shader.vertexShader.replace("#include <begin_vertex>", `
    #include <begin_vertex>
    vPart = position;
    vAxis = normal;
    vFinish = finish;`);
  shader.fragmentShader = `${varyings}
    uniform sampler2D uWeathering;
    uniform float uDetail;\n` + shader.fragmentShader
    .replace("#include <color_fragment>", `
      #include <color_fragment>
      vec3 oxide = vec3(0.);
      vec3 glow = diffuseColor.rgb * vFinish.z;
      if (uDetail > .5 && vFinish.z < .01) {
        // Object-space projection keeps salt and pitting fixed to each moving plate.
        vec3 w = pow(abs(vAxis), vec3(5.));
        w /= max(dot(w, vec3(1.)), .001);
        vec3 p = vPart * 1.7;
        oxide = texture2D(uWeathering, p.yz).rgb * w.x +
                texture2D(uWeathering, p.xz).rgb * w.y +
                texture2D(uWeathering, p.xy).rgb * w.z;
        float pit = smoothstep(.64, .96, oxide.b);
        diffuseColor.rgb = mix(diffuseColor.rgb * (1. - oxide.g * .55), vec3(.105, .052, .024), pit * .16);
      }`)
    .replace("#include <roughnessmap_fragment>", `
      float roughnessFactor = clamp(vFinish.y + oxide.g * .21 - oxide.r * .16, .16, .85);`)
    .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vFinish.x;")
    .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += glow;");
});

reflectSky(armor);

const geometries = new Map<string, THREE.BufferGeometry>();
const up = new THREE.Vector3(0, 1, 0);
export class Assembly {
  private parts: THREE.BufferGeometry[] = [];

  private add(geometry: THREE.BufferGeometry, finish: Finish, at: Point, rotation?: Point): void {
    if (rotation) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
    geometry.translate(...at);
    geometry.deleteAttribute("uv");
    const count = geometry.attributes.position.count;
    const color = new THREE.Color(finish[0]);
    const colors = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    const values = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    for (let i = 0; i < count; i++) {
      colors.setXYZ(i, color.r, color.g, color.b);
      values.setXYZ(i, finish[1], finish[2], finish[3] ?? 0);
    }
    geometry.setAttribute("color", colors);
    geometry.setAttribute("finish", values);
    this.parts.push(geometry.index ? geometry.toNonIndexed() : geometry);
  }

  box(f: Finish, at: Point, size: Point, bevel = .006, rotation?: Point): void {
    this.add(bevel ? new RoundedBoxGeometry(...size, 1, bevel) : new THREE.BoxGeometry(...size), f, at, rotation);
  }

  oval(f: Finish, at: Point, radii: Point, rotation?: Point): void {
    this.add(new THREE.SphereGeometry(1, 16, 10).scale(...radii), f, at, rotation);
  }

  link(f: Finish, a: Point, b: Point, r: number, end = r, sides = 12): void {
    const dir = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
    const g = new THREE.CylinderGeometry(end, r, dir.length(), sides);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir.normalize()));
    this.add(g, f, [(a[0]+b[0])/2, (a[1]+b[1])/2, (a[2]+b[2])/2]);
  }

  cable(f: Finish, points: Point[], radius: number): void {
    this.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p))), 16, radius, 6), f, [0,0,0]);
  }

  /** Closed shell lofted through horizontal superellipses from bottom to top. */
  shell(f: Finish, at: Point, sections: Section[], exponent = .65, rotation?: Point): void {
    const positions: number[] = [], indices: number[] = [];
    const n = 20;
    const curve = (x: number) => Math.sign(x) * Math.pow(Math.abs(x), exponent);
    sections.forEach(([y, w, d, z = 0], row) => {
      for (let i = 0; i < n; i++) {
        const angle = i / n * Math.PI * 2;
        positions.push(w * curve(Math.sin(angle)), y, z + d * curve(Math.cos(angle)));
        if (!row) continue;
        const a = row * n + i, b = row * n + (i + 1) % n;
        indices.push(a-n, b-n, a, a, b-n, b);
      }
    });
    const last = (sections.length - 1) * n;
    for (let i = 1; i < n-1; i++) indices.push(0, i+1, i, last, last+i, last+i+1);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    this.add(g, f, at, rotation);
  }

  /** A bowed, slotted shell strip following the destroyer's wheel radius. */
  arch(f: Finish, start: number, end: number, x: number, width: number): void {
    const n = 32;
    const positions: number[] = [], indices: number[] = [];
    for (let j=0;j<=n;j++) {
      const t = THREE.MathUtils.lerp(start,end,j/n);
      const span = .89 + .11*Math.cos(t-.35);
      for (const [side,depth] of [[-1,0],[1,0],[1,1],[-1,1]]) {
        const dx = x+side*width*.5;
        const radius = .63 - .96*dx*dx + depth*.022;
        positions.push(dx*span,Math.sin(t)*radius,-Math.cos(t)*radius);
      }
      if (!j) continue;
      for (let k=0;k<4;k++) {
        const a = j*4+k, b = j*4+(k+1)%4;
        indices.push(a-4,b-4,a, a,b-4,b);
      }
    }
    const tip = n*4;
    indices.push(0,1,2,0,2,3, tip,tip+2,tip+1,tip,tip+3,tip+2);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
    g.setIndex(indices);
    g.computeVertexNormals();
    this.add(g,f,[0,0,0]);
  }

  hinge(at: Point, radius: number, width: number): void {
    const [x,y,z] = at;
    for (const [scale, depth, f] of [[1, .5, finishes.black], [.77, .53, finishes.nickel], [.61, .55, finishes.iron], [.23, .56, finishes.gasket]] as const)
      this.link(f, [x-width*depth,y,z], [x+width*depth,y,z], radius*scale, radius*scale, 16);
  }

  finish(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts)!;
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

export function assembly(parent: THREE.Object3D, key: string, build: (a: Assembly) => void): THREE.Mesh {
  let geometry = geometries.get(key);
  if (!geometry) {
    const a = new Assembly();
    build(a);
    geometry = a.finish();
    geometries.set(key, geometry);
  }
  const mesh = new THREE.Mesh(geometry, armor);
  mesh.name = key;
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export function joint(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
  const node = new THREE.Group();
  node.position.set(x, y, z);
  parent.add(node);
  return node;
}
