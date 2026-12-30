// Przyroda z gotowych modeli CC0 (public/erower/models/nature/nature.glb, patrz CREDITS.md).
// Dlaczego instancing globalny, a nie siatka na kawalek: jeden InstancedMesh na model to staly,
// maly koszt draw calli (ok. 30) niezaleznie od liczby drzew; daleko rysujemy uproszczone wersje
// (_far), a drobne rosliny tylko blisko gracza. Gdy modeli brak (testy, blad sieci), nic tu nie
// powstaje, a swiat rysuje stare ksztalty proceduralne.
import * as THREE from "three";
import { getModel } from "./assets";
import type { QualityLevel } from "./quality";

export const NATURE_FILE = "nature/nature.glb";

export interface Plant {
  /** Nazwa wezla w GLB (np. "oak_a"). */
  m: string;
  x: number;
  y: number;
  z: number;
  rot: number;
  /** Skala pozioma i pionowa (rozne, zeby kopie nie wygladaly identycznie). */
  s: number;
  h: number;
  /** Odcien mnozacy kolory modelu (liniowe RGB, okolo 1). */
  r: number;
  g: number;
  b: number;
}

/** Modele drzew: daleko podmieniane na uproszczone (rodzina = przedrostek nazwy). */
const FAR: Record<string, string> = { oak: "oak_far", birch: "birch_far", spruce: "spruce_far", pine: "pine_far", willow: "willow_far", fruit: "fruit_far" };

/** Drobnica: widoczna tylko blisko (dalej i tak ginie w mgle, a trojkaty kosztuja). */
const SMALL = new Set(["grass", "tallgrass", "flowers", "cornflower"]);
const MEDIUM = new Set(["bush_a", "bush_b", "bush_c", "rock_a", "rock_b", "wheat", "rape", "corn", "reeds", "stump"]);

const RANGE: Record<QualityLevel, { near: number; small: number; medium: number; far: number }> = {
  low: { near: 30, small: 40, medium: 80, far: 280 },
  medium: { near: 50, small: 50, medium: 120, far: 420 },
  high: { near: 70, small: 65, medium: 160, far: 560 },
};

/** Czy modele sa juz wczytane (wtedy swiat zamiast bryl oddaje liste roslin). */
export function natureReady() {
  return !!getModel(NATURE_FILE);
}

/** Geometria wezla z zastosowana macierza, w zwyklych floatach (GLB jest skwantowany do intow). */
function extract(root: THREE.Object3D, name: string): THREE.BufferGeometry | null {
  let mesh: THREE.Mesh | null = null;
  root.getObjectByName(name)?.traverse((o) => {
    if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
  });
  if (!mesh) return null;
  const m = mesh as THREE.Mesh;
  m.updateWorldMatrix(true, false);
  const g = new THREE.BufferGeometry();
  for (const key of ["position", "color"]) {
    const src = m.geometry.getAttribute(key) as THREE.BufferAttribute;
    const out = new Float32Array(src.count * 3);
    for (let i = 0; i < src.count; i++) out.set([src.getX(i), src.getY(i), src.getZ(i)], i * 3);
    g.setAttribute(key, new THREE.BufferAttribute(out, 3));
  }
  if (m.geometry.index) g.setIndex(m.geometry.index.clone());
  g.applyMatrix4(m.matrixWorld);
  g.computeBoundingSphere();
  return g;
}

export class NatureLayer {
  readonly group = new THREE.Group();
  private readonly chunks = new Map<number, Plant[]>();
  private readonly geos = new Map<string, THREE.BufferGeometry | null>();
  private readonly meshes = new Map<string, THREE.InstancedMesh>();
  private readonly material: THREE.MeshLambertMaterial;
  private dirty = true;
  private lastX = 1e9;
  private lastZ = 1e9;
  private shadows = false;
  private quality: QualityLevel = "medium";

  constructor(uniforms: Record<string, THREE.IUniform>) {
    // flatShading: fasetki sa czescia stylu modeli i nie trzeba trzymac normalnych w pliku
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    this.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("void main() {", () => "uniform float uTime;\nuniform vec2 uWindVec;\nuniform float uWindAmp;\nvoid main() {")
        .replace(
          "#include <begin_vertex>",
          () => `#include <begin_vertex>
  #ifdef USE_INSTANCING
  {
    // kolysanie rosnie z wysokoscia nad podstawa; faza z pozycji instancji
    float bend = clamp(position.y * 0.16, 0.0, 1.0);
    bend *= bend + 0.15;
    float ph = uTime * 1.6 + instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.23;
    transformed.x += (sin(ph) * 0.09 * (1.0 + uWindAmp) + uWindVec.x * 0.06) * bend;
    transformed.z += (cos(ph * 0.8) * 0.07 * (1.0 + uWindAmp) + uWindVec.y * 0.06) * bend;
  }
  #endif`,
        );
      // lekkie rozjasnienie od spodu (liscie przepuszczaja swiatlo): bez tego cienista strona jest czarna
      shader.fragmentShader = shader.fragmentShader
        .replace("void main() {", () => "uniform float uWet;\nvoid main() {")
        .replace("#include <emissivemap_fragment>", () => "#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * 0.13;\n  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.76, 0.84), uWet);");
    };
    this.material.customProgramCacheKey = () => "erower-nature";
  }

  setChunk(index: number, plants: Plant[]) {
    this.chunks.set(index, plants);
    this.dirty = true;
  }

  removeChunk(index: number) {
    if (this.chunks.delete(index)) this.dirty = true;
  }

  setQuality(q: QualityLevel) {
    this.quality = q;
    this.dirty = true;
  }

  setShadows(on: boolean) {
    this.shadows = on;
    this.dirty = true;
  }

  private geometry(name: string) {
    let g = this.geos.get(name);
    if (g === undefined) {
      const root = getModel(NATURE_FILE)?.scene;
      if (!root) return null;
      g = extract(root, name);
      this.geos.set(name, g);
    }
    return g;
  }

  private mesh(name: string, need: number): THREE.InstancedMesh | null {
    let m = this.meshes.get(name);
    if (m && m.instanceMatrix.count >= need) return m;
    const g = this.geometry(name);
    if (!g) return null;
    if (m) {
      this.group.remove(m);
      m.dispose();
    }
    m = new THREE.InstancedMesh(g, this.material, Math.ceil(need * 1.5) + 8);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(m.instanceMatrix.count * 3), 3);
    m.frustumCulled = false;
    this.meshes.set(name, m);
    this.group.add(m);
    return m;
  }

  /** Przelicza instancje, gdy zmienily sie kawalki albo gracz przejechal kilka metrow. */
  update(px: number, pz: number, heading: number) {
    if (!this.dirty && Math.hypot(px - this.lastX, pz - this.lastZ) < 8) return;
    this.dirty = false;
    this.lastX = px;
    this.lastZ = pz;
    const range = RANGE[this.quality];
    const fx = Math.sin(heading);
    const fz = Math.cos(heading);
    const lists = new Map<string, Plant[]>();
    const casters = new Set<string>();
    for (const plants of this.chunks.values()) {
      for (const p of plants) {
        const dx = p.x - px;
        const dz = p.z - pz;
        const d = Math.hypot(dx, dz);
        const limit = SMALL.has(p.m) ? range.small : MEDIUM.has(p.m) ? range.medium : range.far;
        // za plecami (kamera patrzy do przodu) nie trzymamy odleglych instancji
        if (d > limit || (d > 40 && dx * fx + dz * fz < -30)) continue;
        let name = p.m;
        const far = FAR[name.slice(0, name.indexOf("_"))];
        if (far) {
          if (d > range.near) name = far;
          else casters.add(name);
        }
        let l = lists.get(name);
        if (!l) lists.set(name, (l = []));
        l.push(p);
      }
    }
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (const [name, m] of this.meshes) if (!lists.has(name)) m.count = 0;
    for (const [name, list] of lists) {
      const m = this.mesh(name, list.length);
      if (!m) continue;
      const col = m.instanceColor!;
      list.forEach((p, i) => {
        m4.compose(v.set(p.x, p.y, p.z), q.setFromAxisAngle(up, p.rot), sc.set(p.s, p.h, p.s));
        m.setMatrixAt(i, m4);
        col.setXYZ(i, p.r, p.g, p.b);
      });
      m.count = list.length;
      m.instanceMatrix.needsUpdate = true;
      col.needsUpdate = true;
      m.castShadow = this.shadows && casters.has(name);
      m.receiveShadow = this.shadows;
    }
  }

  dispose() {
    for (const m of this.meshes.values()) m.dispose();
    for (const g of this.geos.values()) g?.dispose();
    this.meshes.clear();
    this.geos.clear();
    this.chunks.clear();
    this.material.dispose();
  }
}

// ---------------------------------------------------------------- rodzaje z planu -> modele

const pickName = (names: readonly string[], t: number) => names[Math.min(names.length - 1, Math.floor(t * names.length))];

const MODELS: Record<string, readonly string[]> = {
  oak: ["oak_a", "oak_b"],
  birch: ["birch_a", "birch_b"],
  spruce: ["spruce_a", "spruce_b"],
  pine: ["pine_a"],
  willow: ["willow_a"],
  fruittree: ["fruit_a"],
  bush: ["bush_a", "bush_b", "bush_c"],
  rock: ["rock_a", "rock_b"],
};

/** Roslina z jednym losowym wariantem, obrotem, skala i lekkim odcieniem (a, b, c w 0..1). */
export function plant(m: string, x: number, y: number, z: number, a: number, b: number, scale: number, tall = 1): Plant {
  // odcienie: czesc roslin cieplejsza/zoltsza, czesc chlodniejsza, rozna jasnosc
  const warm = (b - 0.5) * 0.22;
  const light = 0.88 + ((a * 7.31) % 1) * 0.26;
  return { m, x, y, z, rot: ((a * 13.7 + b * 3.1) % 1) * Math.PI * 2, s: scale, h: scale * tall, r: light * (1 + warm), g: light, b: light * (1 - warm) };
}

/** Obiekt z planu swiata (layout.ts) jako model; null = ten rodzaj rysuje props.ts. */
export function plantForKind(kind: string, x: number, y: number, z: number, a: number, b: number, c: number): Plant | null {
  const names = MODELS[kind];
  if (!names) return null;
  const scale = kind === "bush" ? 0.75 + c * 0.9 : kind === "rock" ? 0.6 + c * 1.1 : 0.78 + c * 0.5;
  const p = plant(pickName(names, a), x, y - 0.05, z, a, b, scale, 0.9 + ((b * 5.7) % 1) * 0.25);
  if (kind === "rock") p.r = p.g = p.b = 0.85 + b * 0.3;
  return p;
}
