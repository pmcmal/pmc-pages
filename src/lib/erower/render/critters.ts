// Zywe drobiazgi: zwierzeta gospodarskie (modele CC0, public/erower/models/farm, patrz CREDITS.md)
// i motyle przy poboczu. Jeden InstancedMesh na gatunek, wiec stado kosztuje tyle co jedno zwierze,
// a skubanie trawy to obrot glowy liczony w shaderze (bez szkieletow i animacji na procesorze).
import * as THREE from "three";
import { getModel } from "./assets";

export const FARM_FILE = "farm/farm.glb";

export type AnimalKind = "cow" | "sheep" | "horse";
const KINDS: readonly AnimalKind[] = ["cow", "sheep", "horse"];

export interface Animal {
  kind: AnimalKind;
  x: number;
  y: number;
  z: number;
  rot: number;
  s: number;
}

export function farmReady() {
  return !!getModel(FARM_FILE);
}

/** Geometria gatunku w zwyklych floatach (GLB jest skwantowany) z waga glowy w aHead. */
function extract(name: AnimalKind): { geo: THREE.BufferGeometry; pivot: THREE.Vector2 } | null {
  const node = getModel(FARM_FILE)?.scene.getObjectByName(name);
  let mesh: THREE.Mesh | null = null;
  node?.traverse((o) => {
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
  g.computeBoundingBox();
  const box = g.boundingBox!;
  // szyja: ok. 2/3 wysokosci i przod tulowia; wszystko przed nia (i wysoko) pochyla sie razem z glowa
  const pivot = new THREE.Vector2(box.max.y * 0.62, box.max.z * 0.36);
  const pos = g.getAttribute("position");
  const head = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const front = THREE.MathUtils.smoothstep(pos.getZ(i), pivot.y - 0.05, pivot.y + box.max.z * 0.3);
    const high = THREE.MathUtils.smoothstep(pos.getY(i), box.max.y * 0.36, box.max.y * 0.55);
    head[i] = front * high;
  }
  g.setAttribute("aHead", new THREE.BufferAttribute(head, 1));
  return { geo: g, pivot };
}

export class FarmLayer {
  readonly group = new THREE.Group();
  private readonly chunks = new Map<number, Animal[]>();
  private readonly parts = new Map<AnimalKind, { geo: THREE.BufferGeometry; mat: THREE.MeshLambertMaterial; mesh: THREE.InstancedMesh | null }>();
  private dirty = false;

  constructor(private readonly time: THREE.IUniform) {}

  setChunk(index: number, animals: Animal[]) {
    this.chunks.set(index, animals);
    this.dirty = true;
  }

  removeChunk(index: number) {
    if (this.chunks.delete(index)) this.dirty = true;
  }

  private part(kind: AnimalKind) {
    let p = this.parts.get(kind);
    if (p) return p;
    const e = extract(kind);
    if (!e) return null;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    const time = this.time;
    const pivot = e.pivot;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.uniforms.uPivot = { value: pivot };
      shader.vertexShader = shader.vertexShader
        .replace("void main() {", () => "attribute float aHead;\nuniform float uTime;\nuniform vec2 uPivot;\nvoid main() {")
        .replace(
          "#include <begin_vertex>",
          () => `#include <begin_vertex>
  #ifdef USE_INSTANCING
  {
    // wiekszosc czasu glowa w trawie, co kilkanascie sekund zwierze ja podnosi i sie rozglada
    float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 0.9;
    float graze = smoothstep(-0.35, 0.25, sin(uTime * 0.37 + ph));
    float ang = (graze * 0.85 + sin(uTime * 2.3 + ph) * 0.04) * aHead;
    float c = cos(ang), s = sin(ang);
    vec2 q = transformed.yz - uPivot;
    transformed.yz = uPivot + vec2(q.x * c - q.y * s, q.x * s + q.y * c);
  }
  #endif`,
        );
      shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", () => "#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * 0.12;");
    };
    mat.customProgramCacheKey = () => "erower-farm";
    p = { geo: e.geo, mat, mesh: null };
    this.parts.set(kind, p);
    return p;
  }

  update(shadows: boolean) {
    if (!this.dirty) return;
    this.dirty = false;
    const all = [...this.chunks.values()].flat();
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (const kind of KINDS) {
      const list = all.filter((a) => a.kind === kind);
      const p = list.length ? this.part(kind) : this.parts.get(kind);
      if (!p) continue;
      if (!p.mesh || p.mesh.instanceMatrix.count < list.length) {
        if (p.mesh) {
          this.group.remove(p.mesh);
          p.mesh.dispose();
        }
        p.mesh = new THREE.InstancedMesh(p.geo, p.mat, list.length + 12);
        p.mesh.frustumCulled = false;
        this.group.add(p.mesh);
      }
      list.forEach((a, i) => p.mesh!.setMatrixAt(i, m4.compose(v.set(a.x, a.y, a.z), q.setFromAxisAngle(up, a.rot), sc.setScalar(a.s))));
      p.mesh.count = list.length;
      p.mesh.visible = list.length > 0;
      p.mesh.castShadow = shadows;
      p.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    for (const p of this.parts.values()) {
      p.mesh?.dispose();
      p.geo.dispose();
      p.mat.dispose();
    }
    this.parts.clear();
    this.chunks.clear();
  }
}

// ---------------------------------------------------------------- motyle

const WING_COLORS = [0xf6f0d0, 0xf2b020, 0xe8682a, 0x8ab0f0, 0xf4f4f4];
const BUTTERFLIES = 18;

export class Butterflies {
  readonly mesh: THREE.InstancedMesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  private readonly spots: Array<{ x: number; y: number; z: number; ph: number }> = [];
  private readonly m4 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();

  constructor(private readonly rand: () => number) {
    // dwa trojkatne skrzydla; trzepot = skala w poziomie
    this.geo.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 0.12, 0.05, 0.08, 0.1, 0.03, -0.07, 0, 0, 0, -0.1, 0.03, -0.07, -0.12, 0.05, 0.08], 3));
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, BUTTERFLIES);
    this.mesh.frustumCulled = false;
    const col = new THREE.Color();
    for (let i = 0; i < BUTTERFLIES; i++) {
      this.spots.push({ x: 0, y: -999, z: 1e9, ph: rand() * 20 });
      this.mesh.setColorAt(i, col.set(WING_COLORS[i % WING_COLORS.length]));
    }
  }

  /** Motyle, ktore zostaly z tylu, przenosimy przed gracza; spot(los) daje nowe miejsce nad poboczem. */
  update(time: number, px: number, pz: number, spot: (ahead: number) => THREE.Vector3 | null) {
    this.spots.forEach((b, i) => {
      if (Math.hypot(b.x - px, b.z - pz) > 45 || b.y === -999) {
        const p = spot(4 + this.rand() * 36);
        if (p) Object.assign(b, { x: p.x, y: p.y, z: p.z });
      }
      const t = time + b.ph;
      const x = b.x + Math.sin(t * 0.9) * 0.8 + Math.sin(t * 2.3) * 0.2;
      const z = b.z + Math.cos(t * 0.7) * 0.8;
      const y = b.y + 0.6 + Math.sin(t * 1.7) * 0.25;
      this.q.setFromAxisAngle(this.v.set(0, 1, 0), t * 0.8);
      const flap = 0.25 + Math.abs(Math.sin(t * 11)) * 0.9;
      this.mesh.setMatrixAt(i, this.m4.compose(this.v.set(x, y, z), this.q, this.sc.set(flap, 1, 1)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.dispose();
  }
}
