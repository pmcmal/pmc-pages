// Swiat jazdy: kawalki po 200 m wokol gracza, budowane na zadanie i usuwane
// z tylu (recykling: zaden kawalek nie zyje dluzej niz potrzeba, a pamiec GPU
// jest zwalniana od razu). Teren, droga, domy i drzewa to funkcje (s, lateral),
// wiec dwa sasiednie kawalki zawsze pasuja do siebie na styku.
import * as THREE from "three";
import { toGameKm, worldFromGameKm } from "../scale";
import { rng, type Track } from "../track";
import { MeshBuilder } from "./builder";
import { applyPs1, type Ps1Uniforms } from "./ps1";
import { QUALITY, type QualityLevel } from "./quality";
import { CHECKPOINT_CLEARANCE, PLOTS_END, PLOTS_GATE_S, WATER_BODIES, groundHeight, rightVector, waterLevel, worldPos, type WaterBody } from "./placement";
import { grainTexture, signTexture, type SignStyle } from "./textures";

export const CHUNK = 200;
// gesto, bo zakrety i pagorki w skali mapy maja fale rzedu 35-250 m
const ROW = 4;

const SURFACE_COLOR: Record<string, number> = {
  asphalt: 0x4b4c52,
  gravel: 0x9d9379,
  dirt: 0x7c5b39,
  grass: 0x5f8c3a,
};

const HOUSE_WALLS = [0xe9dcc0, 0xd9a86a, 0xb9c9d4, 0xd8c3b0, 0xe8e2d6, 0xc7d8a8, 0xd9b5a0];
const ROOFS = [0x8a3b2c, 0x5d4a43, 0x3d4a5a, 0x9a5a34];
const SHED_WALLS = [0x6f8f55, 0xc9a465, 0x7aa0b8, 0xe0d6bf, 0xb0583e];

const BLUE_SIGN: SignStyle = { bg: "#f3f0e4", fg: "#1c2a44" };
const GREEN_SIGN: SignStyle = { bg: "#1f6e43", fg: "#ffffff", border: "#ffffff" };
const SHOP_SIGN: SignStyle = { bg: "#c8372d", fg: "#fff6d8" };

export interface WorldOptions {
  track: Track;
  /** Nazwy miejsc do tablic: klucze = id punktow kontrolnych + "plots" + "village". */
  placeNames: Record<string, string>;
  uniforms: Ps1Uniforms;
  quality: QualityLevel;
}

interface Chunk {
  index: number;
  group: THREE.Group;
  /** Rzeczy do zwolnienia (geometrie, instancje) - materialy i tekstury sa wspolne. */
  disposables: Array<{ dispose(): void }>;
  /** Lopaty wiatraka z tego kawalka (obracane w animate). */
  blades: THREE.Object3D[];
}

const hash2 = (a: number, b: number) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export class World {
  readonly group = new THREE.Group();
  private chunks = new Map<number, Chunk>();
  private quality: QualityLevel;

  private readonly track: Track;
  private readonly names: Record<string, string>;
  private readonly grain = grainTexture();
  private readonly signTextures = new Map<string, THREE.CanvasTexture>();
  private readonly signMaterials = new Map<string, THREE.MeshBasicMaterial>();

  // materialy wspolne dla wszystkich kawalkow
  private readonly groundMat: THREE.MeshLambertMaterial;
  private readonly propMat: THREE.MeshLambertMaterial;
  private readonly flatMat: THREE.MeshLambertMaterial;
  private readonly dashMat: THREE.MeshLambertMaterial;
  private readonly waterMats = new Map<string, THREE.MeshLambertMaterial>();
  private readonly wireMat = new THREE.LineBasicMaterial({ color: 0x20232a });
  // wspolne geometrie drzew i slupow (instancjonowane)
  private readonly trunkGeo = new THREE.CylinderGeometry(0.16, 0.24, 1.8, 5).translate(0, 0.9, 0);
  private readonly coneGeo = new THREE.ConeGeometry(1.7, 5, 6).translate(0, 3.9, 0);
  private readonly ballGeo = new THREE.IcosahedronGeometry(2.1, 0).translate(0, 3.6, 0);
  private readonly poleGeo: THREE.BufferGeometry;
  private readonly dashGeo = new THREE.BoxGeometry(0.16, 0.02, 2.4);
  private readonly uniforms: Ps1Uniforms;

  constructor(opts: WorldOptions) {
    this.track = opts.track;
    this.names = opts.placeNames;
    this.quality = opts.quality;
    this.uniforms = opts.uniforms;
    const ps1 = <T extends THREE.Material>(m: T) => applyPs1(m, opts.uniforms);
    this.groundMat = ps1(new THREE.MeshLambertMaterial({ vertexColors: true, map: this.grain, flatShading: true }));
    this.propMat = ps1(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    this.flatMat = ps1(new THREE.MeshLambertMaterial({ flatShading: true }));
    this.dashMat = ps1(new THREE.MeshLambertMaterial({ color: 0xe8e4d0 }));
    const pb = new MeshBuilder();
    pb.box(0, 3.4, 0, 0.2, 6.8, 0.2, 0, 0x4a3b2e);
    pb.box(0, 6.3, 0, 0.1, 0.12, 1.6, 0, 0x3b2f25);
    pb.box(0, 5.7, 0, 0.1, 0.12, 1.2, 0, 0x3b2f25);
    this.poleGeo = pb.build()!;
  }

  setQuality(q: QualityLevel) {
    if (q === this.quality) return;
    this.quality = q;
    for (const c of [...this.chunks.values()]) this.removeChunk(c);
  }

  /** Zapewnia kawalki wokol s. immediate = zbuduj od razu wszystkie, inaczej jeden na wywolanie. */
  update(s: number, immediate = false) {
    const ci = Math.floor(s / CHUNK);
    const ahead = Math.ceil(QUALITY[this.quality].range / CHUNK) + 1;
    const maxIdx = Math.floor(this.track.length / CHUNK);
    const from = Math.max(0, ci - 1);
    const to = Math.min(maxIdx, ci + ahead);
    for (const c of [...this.chunks.values()]) {
      if (c.index < from - 1 || c.index > to + 1) this.removeChunk(c);
    }
    const missing: number[] = [];
    for (let i = from; i <= to; i++) if (!this.chunks.has(i)) missing.push(i);
    missing.sort((a, b) => Math.abs(a - ci) - Math.abs(b - ci));
    for (const i of immediate ? missing : missing.slice(0, 1)) this.addChunk(i);
  }

  /** Liczba zywych kawalkow (do testow i diagnostyki). */
  get chunkCount() {
    return this.chunks.size;
  }

  animate(time: number) {
    for (const c of this.chunks.values()) for (const b of c.blades) b.rotation.z = time * 0.9;
  }

  dispose() {
    for (const c of [...this.chunks.values()]) this.removeChunk(c);
    this.grain.dispose();
    for (const t of this.signTextures.values()) t.dispose();
    for (const m of this.signMaterials.values()) m.dispose();
    for (const m of this.waterMats.values()) m.dispose();
    for (const m of [this.groundMat, this.propMat, this.flatMat, this.dashMat, this.wireMat]) m.dispose();
    for (const g of [this.trunkGeo, this.coneGeo, this.ballGeo, this.poleGeo, this.dashGeo]) g.dispose();
  }

  private removeChunk(c: Chunk) {
    this.group.remove(c.group);
    for (const d of c.disposables) d.dispose();
    this.chunks.delete(c.index);
  }

  private signMaterial(text: string, sub: string | undefined, style: SignStyle) {
    const key = `${text}|${sub ?? ""}|${style.bg}`;
    let m = this.signMaterials.get(key);
    if (!m) {
      const tex = signTexture(text, sub, style);
      this.signTextures.set(key, tex);
      m = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
      applyPs1(m, this.uniforms);
      this.signMaterials.set(key, m);
    }
    return m;
  }

  private waterMaterial(w: WaterBody) {
    let m = this.waterMats.get(w.id);
    if (!m) {
      m = applyPs1(new THREE.MeshLambertMaterial({ color: w.color, flatShading: true, side: THREE.DoubleSide }), this.uniforms);
      this.waterMats.set(w.id, m);
    }
    return m;
  }

  private addChunk(index: number) {
    if (index * CHUNK > this.track.length) return;
    const chunk: Chunk = { index, group: new THREE.Group(), disposables: [], blades: [] };
    const s0 = index * CHUNK;
    const s1 = Math.min(s0 + CHUNK, this.track.length);

    const terrain = this.buildTerrain(s0, s1);
    chunk.group.add(terrain);
    chunk.disposables.push(terrain.geometry);
    this.buildWater(chunk, s0, s1);

    const props = new MeshBuilder();
    const r = rng((this.track.seed * 7919 + index * 104729) >>> 0);
    this.buildObstacles(props, s0, s1);
    if (s0 < PLOTS_END) this.buildPlots(props, chunk, s0, s1);
    this.buildScatteredHouses(props, r, s0, s1);
    this.buildCheckpoints(props, chunk, s0, s1);
    const geo = props.build();
    if (geo) {
      chunk.group.add(new THREE.Mesh(geo, this.propMat));
      chunk.disposables.push(geo);
    }

    this.buildDashes(chunk, s0, s1);
    this.buildTrees(chunk, r, s0, s1);
    this.buildPoles(chunk, s0, s1);

    this.chunks.set(index, chunk);
    this.group.add(chunk.group);
  }

  // ---------------------------------------------------------------- teren + droga

  private groundColor(c: THREE.Color, s: number, l: number) {
    const f = Math.sin(s * 0.0041 + l * 0.011) + Math.sin(s * 0.0017 - l * 0.013 + 1.7);
    if (Math.abs(s - worldFromGameKm(120)) < 150 && l > 0) {
      c.set(0xdcc790);
    } else if (f > 1.35) {
      c.set(0xcdb04a).lerp(TMP_WHEAT, hash2(s * 0.13, l * 0.17));
    } else if (f < -0.9) {
      c.set(0x3f8a2e);
    } else {
      c.set(0x5aa83a).lerp(TMP_LIGHT, (f + 0.9) / 3.8);
    }
    c.multiplyScalar(0.92 + hash2(s, l) * 0.14);
  }

  private buildTerrain(s0: number, s1: number): THREE.Mesh {
    const t = this.track;
    const rows = Math.round((s1 - s0) / ROW) + 1;
    const COLS = 12;
    const pos = new Float32Array(rows * COLS * 3);
    const col = new Float32Array(rows * COLS * 3);
    const uv = new Float32Array(rows * COLS * 2);
    const c = new THREE.Color();
    const sc = new THREE.Color();
    for (let i = 0; i < rows; i++) {
      const s = s0 + i * ROW;
      const hw = t.halfWidthAt(s);
      // skrajne punkty +-60 m < min. promien zakretu (~65 m), wiec siatka sie nie zagina na lukach
      const lat = [-60, -30, -16, -hw - 0.5, -hw - 0.12, -hw, hw, hw + 0.12, hw + 0.5, 16, 30, 60];
      sc.set(SURFACE_COLOR[t.surfaceAt(s + 0.01)]);
      sc.multiplyScalar(0.94 + hash2(s, 1) * 0.1);
      for (let j = 0; j < COLS; j++) {
        const p = worldPos(t, s, lat[j]);
        const k = i * COLS + j;
        pos[k * 3] = p.x;
        pos[k * 3 + 1] = groundHeight(t, s, lat[j]);
        pos[k * 3 + 2] = p.z;
        if (j === 5 || j === 6) c.copy(sc);
        else if (j === 4 || j === 7) c.copy(sc).lerp(TMP_SHOULDER, 0.5);
        else this.groundColor(c, s, lat[j]);
        col[k * 3] = c.r;
        col[k * 3 + 1] = c.g;
        col[k * 3 + 2] = c.b;
        uv[k * 2] = lat[j] / 3;
        uv[k * 2 + 1] = s / 3;
      }
    }
    const idx: number[] = [];
    for (let i = 0; i < rows - 1; i++) {
      for (let j = 0; j < COLS - 1; j++) {
        const a = i * COLS + j;
        const b = a + 1;
        const cc = a + COLS;
        const d = cc + 1;
        idx.push(a, b, cc, b, d, cc);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, this.groundMat);
  }

  private buildWater(chunk: Chunk, s0: number, s1: number) {
    for (const w of WATER_BODIES) {
      const a = Math.max(s0, w.s - w.halfLength);
      const b = Math.min(s1, w.s + w.halfLength);
      if (b <= a) continue;
      const y = waterLevel(this.track, w);
      const verts: number[] = [];
      const idx: number[] = [];
      const n = Math.max(1, Math.ceil((b - a) / 25));
      for (let i = 0; i <= n; i++) {
        const s = a + ((b - a) * i) / n;
        for (const l of [w.nearLateral - 6, w.farLateral]) {
          const p = worldPos(this.track, s, l);
          verts.push(p.x, y, p.z);
        }
        if (i > 0) {
          const k = i * 2;
          idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      chunk.group.add(new THREE.Mesh(g, this.waterMaterial(w)));
      chunk.disposables.push(g);
    }
  }

  // ---------------------------------------------------------------- przeszkody i oznaczenia

  private buildObstacles(b: MeshBuilder, s0: number, s1: number) {
    const t = this.track;
    for (const o of t.obstaclesBetween(s0, s1 - 0.001)) {
      const p = worldPos(t, o.s, o.lateral);
      if (o.kind === "pothole") b.prism(p.x, p.y + 0.012, p.z, o.radius * 1.35, o.radius * 1.35, 0.02, 8, p.heading, 0x1d1b1a);
      else if (o.kind === "puddle") b.prism(p.x, p.y + 0.014, p.z, o.radius * 1.5, o.radius * 1.5, 0.02, 9, p.heading, 0x6f92ad);
      else b.box(p.x, p.y + 0.07, p.z, o.radius * 5, 0.14, 0.7, p.heading, 0x9a9588);
    }
  }

  private buildDashes(chunk: Chunk, s0: number, s1: number) {
    const t = this.track;
    const list: Array<[number, number, number, number]> = [];
    for (let s = Math.ceil(s0 / 7) * 7; s < s1; s += 7) {
      if (t.surfaceAt(s) !== "asphalt" || s < PLOTS_END) continue;
      const p = t.pointAt(s);
      list.push([p.x, p.y + 0.02, p.z, p.heading]);
    }
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(this.dashGeo, this.dashMat, list.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    list.forEach(([x, y, z, h], i) => {
      q.setFromAxisAngle(UP, h);
      m.compose(new THREE.Vector3(x, y, z), q, ONE);
      mesh.setMatrixAt(i, m);
    });
    chunk.group.add(mesh);
    chunk.disposables.push(mesh);
  }

  private buildPoles(chunk: Chunk, s0: number, s1: number) {
    const t = this.track;
    const SPAN = 45;
    const first = Math.max(4, Math.ceil(s0 / SPAN));
    const poleAt = (s: number) => {
      const l = -(t.halfWidthAt(s) + 2.4);
      const p = worldPos(t, s, l);
      return { x: p.x, y: groundHeight(t, s, l), z: p.z, h: p.heading };
    };
    const pts: Array<ReturnType<typeof poleAt>> = [];
    for (let k = first; k * SPAN < s1; k++) pts.push(poleAt(k * SPAN));
    if (!pts.length) return;
    const mesh = new THREE.InstancedMesh(this.poleGeo, this.propMat, pts.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const wires: number[] = [];
    pts.forEach((p, i) => {
      q.setFromAxisAngle(UP, p.h);
      m.compose(new THREE.Vector3(p.x, p.y, p.z), q, ONE);
      mesh.setMatrixAt(i, m);
      // przewody do nastepnego slupa (moze lezec w nastepnym kawalku - liczymy z trasy)
      const n = poleAt((first + i + 1) * SPAN);
      const rv = rightVector(p.h);
      for (const [off, up] of [[-0.8, 6.3], [0.8, 6.3], [-0.6, 5.7], [0.6, 5.7]] as const) {
        const ax = p.x + rv.x * off;
        const az = p.z + rv.z * off;
        const bx = n.x + rv.x * off;
        const bz = n.z + rv.z * off;
        const ay = p.y + up;
        const by = n.y + up;
        // zwis przewodu w polowie rozpietosci
        const mx = (ax + bx) / 2;
        const mz = (az + bz) / 2;
        const my = (ay + by) / 2 - 0.5;
        wires.push(ax, ay, az, mx, my, mz, mx, my, mz, bx, by, bz);
      }
    });
    chunk.group.add(mesh);
    chunk.disposables.push(mesh);
    const wg = new THREE.BufferGeometry();
    wg.setAttribute("position", new THREE.Float32BufferAttribute(wires, 3));
    chunk.group.add(new THREE.LineSegments(wg, this.wireMat));
    chunk.disposables.push(wg);
  }

  // ---------------------------------------------------------------- drzewa

  /** Czy miejsce jest zarezerwowane pod zabudowe (bez drzew). */
  private reserved(s: number, l: number): boolean {
    const hw = this.track.halfWidthAt(s);
    if (s < PLOTS_END + 15 && Math.abs(l) < hw + 30) return true;
    for (const cp of this.track.checkpoints) {
      if (Math.abs(s - cp.s) < (CHECKPOINT_CLEARANCE[cp.id] ?? 60) && Math.abs(l) < hw + 34) return true;
    }
    return false;
  }

  private buildTrees(chunk: Chunk, r: () => number, s0: number, s1: number) {
    const t = this.track;
    const perSide = Math.round(16 * QUALITY[this.quality].trees);
    interface Tree { x: number; y: number; z: number; sc: number; cone: boolean; col: number; birch: boolean }
    const trees: Tree[] = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < perSide; i++) {
        // wszystkie losowania na poczatku petli: liczba wywolan r() nie zalezy od odrzucen
        const s = s0 + r() * (s1 - s0);
        const lr = r();
        const kind = r();
        const hue = r();
        const sc = 0.8 + r() * 0.7;
        const hw = t.halfWidthAt(s);
        const l = side * (hw + 6 + Math.pow(lr, 1.6) * 48);
        if (this.reserved(s, l) || waterBlocked(t, s, l)) continue;
        const p = worldPos(t, s, l);
        const cone = kind < 0.45;
        const col = cone ? (hue < 0.5 ? 0x2f5e2c : 0x3a6d33) : hue < 0.3 ? 0x5a8f35 : hue < 0.7 ? 0x6fa53c : 0x4f7f2f;
        trees.push({ x: p.x, y: groundHeight(t, s, l), z: p.z, sc, cone, col, birch: !cone && hue >= 0.7 });
      }
    }
    if (!trees.length) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const color = new THREE.Color();
    const compose = (tr: Tree) => m.compose(new THREE.Vector3(tr.x, tr.y, tr.z), q, new THREE.Vector3(tr.sc, tr.sc, tr.sc));

    const trunks = new THREE.InstancedMesh(this.trunkGeo, this.flatMat, trees.length);
    trees.forEach((tr, i) => {
      trunks.setMatrixAt(i, compose(tr));
      trunks.setColorAt(i, color.set(tr.birch ? 0xd9d4c4 : 0x4d3a28));
    });
    chunk.group.add(trunks);
    chunk.disposables.push(trunks);

    const crowns = (list: Tree[], geo: THREE.BufferGeometry) => {
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(geo, this.flatMat, list.length);
      list.forEach((tr, i) => {
        mesh.setMatrixAt(i, compose(tr));
        mesh.setColorAt(i, color.set(tr.col));
      });
      chunk.group.add(mesh);
      chunk.disposables.push(mesh);
    };
    crowns(trees.filter((x) => x.cone), this.coneGeo);
    crowns(trees.filter((x) => !x.cone), this.ballGeo);
  }

  // ---------------------------------------------------------------- budynki

  /** Kat obrotu bryly (przod = +Z), by patrzyla na droge z danej strony. */
  private faceRoad(heading: number, side: number) {
    return heading + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
  }

  private house(b: MeshBuilder, s: number, l: number, scale: number, r: () => number) {
    const t = this.track;
    const side = Math.sign(l) || 1;
    const p = worldPos(t, s, l);
    const y = groundHeight(t, s, l) - 0.1;
    const rot = this.faceRoad(p.heading, side);
    const w = 7 * scale;
    const d = 6 * scale;
    const h = 3.2 * scale;
    b.box(p.x, y + h / 2, p.z, w, h, d, rot, HOUSE_WALLS[Math.floor(r() * HOUSE_WALLS.length)]);
    b.prism(p.x, y + h, p.z, Math.hypot(w, d) * 0.58, 0, h * 0.55, 4, rot + Math.PI / 4, ROOFS[Math.floor(r() * ROOFS.length)]);
    // drzwi i okna na scianie od strony drogi (+Z lokalnie)
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    const fz = d / 2 + 0.03;
    const front = (lx: number, ly: number, sx: number, sy: number, color: number) =>
      b.box(p.x + lx * c + fz * sn, y + ly, p.z - lx * sn + fz * c, sx, sy, 0.08, rot, color);
    front(-w * 0.22, 1.0, 1.0 * scale, 2.0 * scale, 0x4a3326);
    front(w * 0.2, 1.7 * scale, 1.5 * scale, 1.1 * scale, 0x9fc4d8);
    b.box(p.x + w * 0.25 * c, y + h + h * 0.5, p.z - w * 0.25 * sn, 0.5, h * 0.7, 0.5, rot, 0x8a7b70);
  }

  private block(b: MeshBuilder, s: number, l: number, floors: number, wall: number) {
    const t = this.track;
    const side = Math.sign(l) || 1;
    const p = worldPos(t, s, l);
    const y = groundHeight(t, s, l) - 0.1;
    const rot = this.faceRoad(p.heading, side);
    const w = 16;
    const d = 11;
    const h = floors * 3;
    b.box(p.x, y + h / 2, p.z, w, h, d, rot, wall);
    b.box(p.x, y + h + 0.15, p.z, w + 0.3, 0.3, d + 0.3, rot, 0x6b6560);
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    const fz = d / 2 + 0.03;
    for (let f = 0; f < floors; f++) {
      for (const lx of [-5.5, -1.8, 1.8, 5.5]) {
        b.box(p.x + lx * c + fz * sn, y + f * 3 + 1.9, p.z - lx * sn + fz * c, 1.7, 1.3, 0.08, rot, f % 2 ? 0x8fb2c6 : 0x6f94a8);
      }
    }
  }

  private shed(b: MeshBuilder, s: number, l: number, r: () => number) {
    const t = this.track;
    const side = Math.sign(l) || 1;
    const p = worldPos(t, s, l);
    const y = groundHeight(t, s, l) - 0.05;
    const rot = this.faceRoad(p.heading, side) + (r() - 0.5) * 0.3;
    b.box(p.x, y + 1.15, p.z, 3.2, 2.3, 2.8, rot, SHED_WALLS[Math.floor(r() * SHED_WALLS.length)]);
    b.prism(p.x, y + 2.3, p.z, 2.6, 0, 1.1, 4, rot + Math.PI / 4, ROOFS[Math.floor(r() * ROOFS.length)]);
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    const fz = 1.43;
    b.box(p.x + fz * sn - 0.6 * c, y + 0.9, p.z + fz * c + 0.6 * sn, 0.8, 1.8, 0.08, rot, 0x3d2c20);
    b.box(p.x + fz * sn + 0.8 * c, y + 1.4, p.z + fz * c - 0.8 * sn, 0.7, 0.6, 0.08, rot, 0xa8cde0);
  }

  private bed(b: MeshBuilder, s: number, l: number, rot: number) {
    const p = worldPos(this.track, s, l);
    const y = groundHeight(this.track, s, l);
    b.box(p.x, y + 0.08, p.z, 3.4, 0.16, 1.5, rot, 0x4d3321);
    const c = Math.cos(rot);
    const sn = Math.sin(rot);
    for (const lx of [-1.2, -0.4, 0.4, 1.2]) {
      b.box(p.x + lx * c, y + 0.3, p.z - lx * sn, 0.3, 0.3, 1.3, rot, 0x4f9a3a);
    }
  }

  private fence(b: MeshBuilder, sa: number, sb: number, l: number, gapAt?: number) {
    const t = this.track;
    for (let s = sa; s < sb; s += 6) {
      if (gapAt !== undefined && Math.abs(s + 3 - gapAt) < 3.1) continue;
      const p = worldPos(t, s + 3, l);
      const y = groundHeight(t, s + 3, l);
      b.box(p.x, y + 0.85, p.z, 0.05, 0.1, 6.1, p.heading, 0xe6d6ac);
      b.box(p.x, y + 0.5, p.z, 0.05, 0.1, 6.1, p.heading, 0xe6d6ac);
      const q = worldPos(t, s, l);
      b.box(q.x, groundHeight(t, s, l) + 0.55, q.z, 0.12, 1.1, 0.12, 0, 0x8a6f4a);
    }
  }

  private buildPlots(b: MeshBuilder, chunk: Chunk, s0: number, s1: number) {
    const t = this.track;
    const hw = 1.8;
    for (const side of [-1, 1]) {
      const fenceL = side * (hw + 3.2);
      const a = Math.max(s0, 30);
      const e = Math.min(s1, PLOTS_END);
      for (let ps = Math.ceil(a / 34) * 34; ps < e; ps += 34) {
        // jedna dzialka = 34 m wzdluz drogi; bramka w srodku plotu
        const pr = rng((t.seed * 31 + Math.round(ps) * 7 + (side > 0 ? 1 : 2)) >>> 0);
        this.fence(b, ps, ps + 34, fenceL, ps + 17);
        // plot boczny miedzy dzialkami: slupki w glab dzialki
        const pp = worldPos(t, ps, fenceL);
        const rv = rightVector(pp.heading);
        for (let d = 0; d < 20; d += 4) {
          b.box(pp.x + rv.x * side * d, groundHeight(t, ps, fenceL + side * d) + 0.55, pp.z + rv.z * side * d, 0.1, 1.0, 0.1, 0, 0x8a6f4a);
        }
        b.box(pp.x + rv.x * side * 10, groundHeight(t, ps, fenceL + side * 10) + 0.85, pp.z + rv.z * side * 10, 0.05, 0.1, 20, pp.heading - side * Math.PI / 2, 0xe6d6ac);
        if (pr() < 0.8) this.shed(b, ps + 8 + pr() * 10, side * (hw + 3.2 + 9 + pr() * 5), pr);
        const rot = pp.heading;
        const nb = 1 + Math.floor(pr() * 3);
        for (let k = 0; k < nb; k++) this.bed(b, ps + 6 + k * 8, side * (hw + 3.2 + 5.5 + pr() * 12), rot);
        // drzewko owocowe
        const ts = ps + 4 + pr() * 24;
        const tl = side * (hw + 3.2 + 6 + pr() * 12);
        const tp = worldPos(t, ts, tl);
        const ty = groundHeight(t, ts, tl);
        b.prism(tp.x, ty, tp.z, 0.18, 0.14, 1.6, 5, 0, 0x4d3a28);
        b.prism(tp.x, ty + 1.3, tp.z, 1.5, 1.0, 1.8, 6, 0, pr() < 0.5 ? 0x6fa53c : 0x5a8f35);
      }
    }
    // brama dzialek: luk nad droga z tablica
    if (s0 <= PLOTS_GATE_S && s1 > PLOTS_GATE_S) {
      const p = worldPos(t, PLOTS_GATE_S, 0);
      for (const side of [-1, 1]) {
        const q = worldPos(t, PLOTS_GATE_S, side * 3.6);
        b.box(q.x, groundHeight(t, PLOTS_GATE_S, side * 3.6) + 2.2, q.z, 0.3, 4.4, 0.3, p.heading, 0x6f4f32);
      }
      b.box(p.x, p.y + 4.3, p.z, 8.4, 0.5, 0.35, p.heading, 0x6f4f32);
      this.sign(chunk, this.names.plots ?? "Dzialki", undefined, BLUE_SIGN, p.x, p.y + 4.35, p.z, p.heading + Math.PI, 5.6, 2.2, 0.25);
    }
  }

  private buildScatteredHouses(b: MeshBuilder, r: () => number, s0: number, s1: number) {
    if (s0 < 200) return; // chunk 0 to dzialki i sklep
    const t = this.track;
    const roll = r();
    const count = roll < 0.35 ? 0 : roll < 0.75 ? 1 : 2;
    for (let i = 0; i < count; i++) {
      const s = s0 + 20 + r() * 160;
      const side = r() < 0.5 ? -1 : 1;
      const l = side * (t.halfWidthAt(s) + 13 + r() * 14);
      const scale = 0.9 + r() * 0.35;
      if (this.reserved(s, l) || waterBlocked(t, s, l)) continue;
      this.house(b, s, l, scale, r);
    }
  }

  private buildCheckpoints(b: MeshBuilder, chunk: Chunk, s0: number, s1: number) {
    const t = this.track;
    for (const cp of t.checkpoints) {
      if (cp.s < s0 || cp.s >= s1) continue;
      const name = this.names[cp.id] ?? cp.id;
      const hw = t.halfWidthAt(cp.s);
      const r = rng((t.seed + Math.round(cp.s)) >>> 0);
      // tablica z nazwa przed punktem + odleglosc w km
      this.roadSign(b, chunk, cp.s - 45, name, `${Math.round(toGameKm(cp.s))} km`, GREEN_SIGN);

      if (cp.id === "sklep") {
        const s = cp.s;
        const l = hw + 10;
        const p = worldPos(t, s, l);
        const y = groundHeight(t, s, l) - 0.1;
        const rot = this.faceRoad(p.heading, 1);
        b.box(p.x, y + 2.1, p.z, 11, 4.2, 7.5, rot, 0xe9dcb4);
        b.box(p.x, y + 4.35, p.z, 11.8, 0.3, 8.3, rot, 0x5a3a2a);
        const c = Math.cos(rot);
        const sn = Math.sin(rot);
        const fz = 3.78;
        b.box(p.x - 2.5 * c + fz * sn, y + 1.1, p.z + 2.5 * sn + fz * c, 1.8, 2.2, 0.1, rot, 0x3d2c20);
        b.box(p.x + 2.2 * c + fz * sn, y + 1.6, p.z - 2.2 * sn + fz * c, 4.2, 1.6, 0.1, rot, 0xa8cde0);
        this.sign(chunk, name.toUpperCase(), "24h", SHOP_SIGN, p.x + (fz + 0.1) * sn, y + 3.5, p.z + (fz + 0.1) * c, rot, 5.5, 1.2, 0);
        // plac przed sklepem
        b.box(p.x + (fz + 3) * sn, y + 0.03, p.z + (fz + 3) * c, 10, 0.06, 5, rot, 0xb4aa8e);
        this.house(b, s - 40, l + 1, 1, r);
        this.house(b, s + 36, l, 1.1, r);
        this.house(b, s - 25, -(hw + 11), 1, r);
      } else if (cp.id === "wiatrak") {
        const s = cp.s;
        const l = hw + 24;
        const p = worldPos(t, s, l);
        const y = groundHeight(t, s, l) - 0.2;
        const rot = this.faceRoad(p.heading, 1);
        b.prism(p.x, y, p.z, 3.6, 2.1, 12, 8, 0, 0xe6dccb);
        b.prism(p.x, y + 12, p.z, 2.5, 0, 3, 8, 0, 0x4a3b34);
        b.box(p.x + 3.6 * Math.sin(rot), y + 0.9, p.z + 3.6 * Math.cos(rot), 1.2, 1.8, 0.2, rot, 0x4d3a2a);
        // lopaty: osobna siatka obracana w animate()
        const bl = new MeshBuilder();
        for (const sg of [-1, 1]) {
          bl.box(0, sg * 4.6, 0, 0.6, 9, 0.12, 0, 0xf0e8d6);
          bl.box(sg * 4.6, 0, 0.01, 9, 0.6, 0.12, 0, 0xf0e8d6);
        }
        bl.box(0, 0, 0, 0.7, 0.7, 0.7, 0, 0x4a3b34);
        const bgeo = bl.build()!;
        const blades = new THREE.Mesh(bgeo, this.propMat);
        const hub = new THREE.Group();
        hub.add(blades);
        hub.position.set(p.x + Math.sin(rot) * 2.6, y + 11.2, p.z + Math.cos(rot) * 2.6);
        hub.rotation.y = rot;
        chunk.group.add(hub);
        chunk.disposables.push(bgeo);
        chunk.blades.push(blades);
        this.house(b, s - 60, -(hw + 12), 1, r);
      } else if (cp.id === "miasteczko" || cp.id === "powiat" || cp.id === "miasto") {
        const city = cp.id === "miasto";
        const county = cp.id === "powiat";
        for (let k = -5; k <= 5; k++) {
          for (const side of [-1, 1]) {
            const s = cp.s + k * 26 + side * 7;
            const l = side * (hw + 10 + r() * 3);
            const rollBlock = r();
            const floors = 4 + Math.floor(r() * (city ? 9 : 4));
            const wall = [0xcfc9bc, 0xb8b2a4, 0xd9cfb8, 0xa9b4b8][Math.floor(r() * 4)];
            if (city || (county && Math.abs(k) < 3 && rollBlock < 0.6)) this.block(b, s, l + side * 3, floors, wall);
            else this.house(b, s, l, 1 + r() * 0.3, r);
          }
        }
      } else if (cp.id === "jezioro") {
        // pomost nad woda
        const wl = waterLevel(t, WATER_BODIES[0]);
        const p = worldPos(t, cp.s, 27);
        b.box(p.x, wl + 0.35, p.z, 2.2, 0.18, 18, p.heading + Math.PI / 2, 0x8a6f4a);
        for (const off of [-6, 0, 6]) {
          const pp = worldPos(t, cp.s, 27 + off);
          b.box(pp.x, wl - 0.5, pp.z, 0.25, 2, 0.25, 0, 0x5a4630);
        }
        this.house(b, cp.s - 40, -(hw + 12), 1, r);
      }
    }
    // wjazd na wies: tablica miejscowosci
    if (s0 <= PLOTS_END - 15 && s1 > PLOTS_END - 15) this.roadSign(b, chunk, PLOTS_END - 15, this.names.village ?? "Wies", undefined, BLUE_SIGN);
  }

  // ---------------------------------------------------------------- tablice

  /** Tablica na slupku po prawej stronie drogi, skierowana do jadacego. */
  private roadSign(b: MeshBuilder, chunk: Chunk, s: number, text: string, sub: string | undefined, style: SignStyle) {
    const t = this.track;
    const l = t.halfWidthAt(s) + 2.6;
    const p = worldPos(t, s, l);
    const y = groundHeight(t, s, l);
    b.box(p.x, y + 1.3, p.z, 0.14, 2.6, 0.14, p.heading, 0x555a60);
    this.sign(chunk, text, sub, style, p.x, y + 2.7, p.z, p.heading + Math.PI, 2.4, 1.2, 0.05);
  }

  private sign(
    chunk: Chunk, text: string, sub: string | undefined, style: SignStyle,
    x: number, y: number, z: number, rotY: number, w: number, h: number, offset: number,
  ) {
    const geo = new THREE.PlaneGeometry(w, h);
    const mesh = new THREE.Mesh(geo, this.signMaterial(text, sub, style));
    mesh.position.set(x + Math.sin(rotY) * offset, y, z + Math.cos(rotY) * offset);
    mesh.rotation.y = rotY;
    chunk.group.add(mesh);
    chunk.disposables.push(geo);
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const TMP_WHEAT = new THREE.Color(0xb89a3a);
const TMP_LIGHT = new THREE.Color(0x86c04a);
const TMP_SHOULDER = new THREE.Color(0x8a6e45);

function waterBlocked(t: Track, s: number, l: number) {
  return groundHeight(t, s, l) < t.heightAt(s) - 2.5;
}
