// Swiat jazdy: kawalki po 200 m wokol gracza, budowane na zadanie i usuwane
// z tylu (recykling: zaden kawalek nie zyje dluzej niz potrzeba, a pamiec GPU
// jest zwalniana od razu). Teren, droga, domy i drzewa to funkcje (s, lateral),
// wiec dwa sasiednie kawalki zawsze pasuja do siebie na styku.
//
// Kawalek to: teren (jedna siatka z kafelkami atlasu), woda, rekwizyty (jedna
// siatka ze wszystkim: domy, drzewa, plot, znaki...), przewody i kilka tablic.
// Czyli rzedu 4-6 draw calli na kawalek; plan obiektow liczy layout.ts.
import * as THREE from "three";
import { toGameKm } from "../scale";
import { rng, type Track } from "../track";
import { MeshBuilder } from "./builder";
import { Butterflies, FarmLayer, farmReady, type Animal } from "./critters";
import { createGroundMaterial, GROUND } from "./ground";
import { CHUNK, fieldTile, planChunk, type Item } from "./layout";
import { NatureLayer, natureReady, type Plant } from "./nature";
import { QUALITY, type QualityLevel } from "./quality";
import { PLOTS_END, PLOTS_GATE_S, WATER_BODIES, groundHeight, pondInCell, pondLevel, rightVector, urbanWeight, waterLevel, worldPos, type WaterBody } from "./placement";
import { buildTufts, scatterNature } from "./vegetation";
import { buildWaterGeometry, createWaterMaterial } from "./water";
import { emitItem, type EmitCtx, type SignReq } from "./props";
import { TILE, atlasTexture, signTexture, tileRect, type SignStyle } from "./textures";

export { CHUNK };

/** Krok siatki terenu wzdluz trasy [m] (gesto, bo zakrety i pagorki maja fale 35-250 m). */
const ROW = 4;
const AHEAD_CHUNKS_BEHIND = 1;

const BLUE_SIGN: SignStyle = { bg: "#f3f0e4", fg: "#1c2a44" };
const GREEN_SIGN: SignStyle = { bg: "#1f6e43", fg: "#ffffff", border: "#ffffff" };

export interface WorldOptions {
  track: Track;
  /** Nazwy miejsc do tablic: klucze = id punktow kontrolnych + "plots" + "village". */
  placeNames: Record<string, string>;
  quality: QualityLevel;
  /** Kolor nieba odbijany w wodzie (pora dnia). */
  waterSky?: number;
}

interface Chunk {
  index: number;
  group: THREE.Group;
  /** Rzeczy do zwolnienia (geometrie) - materialy i tekstury sa wspolne. */
  disposables: Array<{ dispose(): void }>;
  /** Lopaty wiatraka z tego kawalka (obracane w animate). */
  blades: THREE.Object3D[];
  /** Siatka rekwizytow (rzuca cienie, gdy jest blisko gracza). */
  props: THREE.Mesh | null;
  /** Zakres s kawalka (do wyboru kawalkow rzucajacych cien). */
  s0: number;
  s1: number;
  /** Wierzcholki kominow (dym). */
  chimneys: Array<[number, number, number]>;
}

const hash2 = (a: number, b: number) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Kafelek z planu (layout.ts) -> rodzaj nawierzchni dla shadera ziemi. */
const KIND_OF_TILE: Record<number, number> = {
  [TILE.MEADOW]: GROUND.MEADOW, [TILE.WHEAT]: GROUND.WHEAT, [TILE.STUBBLE]: GROUND.STUBBLE, [TILE.PLOWED]: GROUND.PLOWED,
  [TILE.RAPE]: GROUND.RAPE, [TILE.POTATO]: GROUND.POTATO, [TILE.SOIL]: GROUND.SOIL, [TILE.SAND]: GROUND.SAND,
};

/** Miekkie przyciemnienie ziemi u podstawy obiektow [promien w metrach] (udawane AO, bez draw calli). */
const AO_ITEM: Partial<Record<Item["k"], number>> = {
  house: 7, barn: 8.5, block: 9, shop: 8, church: 10, warehouse: 10, sklep: 8, haystack: 3.2, bale: 2.2, tractor: 3, shrine: 2.2, busstop: 3, gazebo: 3.5, tunnel: 3.5, well: 2, woodpile: 2.2,
};
const AO_PLANT: Record<string, number> = { oak: 3.8, birch: 2.8, spruce: 3, pine: 3, willow: 4.2, fruit: 2.8, bush: 1.8 };

type Occluder = [x: number, z: number, r: number];

/** Wartosc aSway oznaczajaca wode (przewijane uv zamiast kolysania). */
const WATER_FLAG = 100;

export class World {
  readonly group = new THREE.Group();
  private chunks = new Map<number, Chunk>();
  private quality: QualityLevel;

  private readonly track: Track;
  private readonly names: Record<string, string>;
  private readonly atlas = atlasTexture();
  private readonly time = { value: 0 };
  // pogoda: wiatr (wektor XZ [m/s] i wzmocnienie kolysania) i mokro (przyciemnienie), patrz setWeather
  private readonly windVec = { value: new THREE.Vector2() };
  private readonly windAmp = { value: 0 };
  private readonly wet = { value: 0 };
  private readonly signTextures = new Map<string, THREE.CanvasTexture>();
  private readonly signMaterials = new Map<string, THREE.MeshBasicMaterial>();
  private readonly atlasMat: THREE.MeshLambertMaterial;
  private readonly ground: ReturnType<typeof createGroundMaterial>;
  private readonly nature: NatureLayer;
  private readonly farm: FarmLayer;
  private readonly butterflies: Butterflies;
  private readonly smokeMat: THREE.MeshLambertMaterial;
  /** Material cieni: te same kafelki/alfa i kolysanie co atlas, inaczej cien trawy bylby pelnym kwadratem. */
  private readonly depthMat: THREE.MeshDepthMaterial;
  private shadows = false;
  private readonly waterMat: THREE.ShaderMaterial;
  private readonly wireMat = new THREE.LineBasicMaterial({ color: 0x20232a });

  // ruch: ptaki i dym z kominow (bez jadacych aut: przenikaly przez rowerzyste i zaslanialy widok)
  private readonly birds: THREE.InstancedMesh;
  private readonly birdGeo: THREE.BufferGeometry;
  private readonly birdState: Array<{ s: number; l: number; r: number; a: number; w: number; h: number }> = [];
  private readonly smoke: THREE.InstancedMesh;
  private readonly smokeGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly mrand: () => number;
  private lastS = 0;
  private lastTime = 0;

  constructor(opts: WorldOptions) {
    this.track = opts.track;
    this.names = opts.placeNames;
    this.quality = opts.quality;
    this.atlasMat = this.makeAtlasMaterial();
    this.ground = createGroundMaterial(this.wet);
    this.nature = new NatureLayer({ uTime: this.time, uWindVec: this.windVec, uWindAmp: this.windAmp, uWet: this.wet });
    this.nature.setQuality(opts.quality);
    this.group.add(this.nature.group);
    this.farm = new FarmLayer(this.time);
    this.group.add(this.farm.group);
    this.butterflies = new Butterflies(rng((opts.track.seed * 17 + 3) >>> 0));
    this.butterflies.mesh.visible = opts.quality !== "low";
    this.group.add(this.butterflies.mesh);
    this.waterMat = createWaterMaterial(this.time);
    if (opts.waterSky !== undefined) (this.waterMat.uniforms.uSky.value as THREE.Color).set(opts.waterSky);
    this.depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: this.atlas, alphaTest: 0.5 });
    this.depthMat.onBeforeCompile = (shader, renderer) => this.atlasMat.onBeforeCompile(shader, renderer);
    this.depthMat.customProgramCacheKey = () => "smooth-atlas-depth";
    this.smokeMat = new THREE.MeshLambertMaterial({ color: 0xf4f1ec, transparent: true, opacity: 0.6, depthWrite: false });
    this.mrand = rng((opts.track.seed * 31 + 5) >>> 0);

    // ptaki: V z dwoch trojkatow, machanie = skala w pionie
    const bb = new MeshBuilder();
    bb.tri([0, 0, 0.5], [1.3, 0.5, -0.1], [0, 0, -0.35], 0xffffff, true);
    bb.tri([0, 0, 0.5], [0, 0, -0.35], [-1.3, 0.5, -0.1], 0xffffff, true);
    this.birdGeo = bb.build()!;
    this.birds = new THREE.InstancedMesh(this.birdGeo, this.atlasMat, 7);
    this.birds.frustumCulled = false;
    for (let i = 0; i < 7; i++) this.birdState.push({ s: -9999, l: 0, r: 10, a: 0, w: 0.5, h: 20 });
    this.group.add(this.birds);

    this.smoke = new THREE.InstancedMesh(this.smokeGeo, this.smokeMat, 36);
    this.smoke.frustumCulled = false;
    this.smoke.count = 0;
    this.group.add(this.smoke);
  }

  /** Material atlasu: Lambert + kolory wierzcholkow + powtarzanie kafelka w shaderze + kolysanie/woda. */
  private makeAtlasMaterial() {
    // bez flatShading: teren dostaje gladkie normalne z siatki, a bryly (budynki, drzewa) sa
    // zbudowane z trojkatow bez wspolnych wierzcholkow, wiec i tak maja fasetki tam, gdzie trzeba.
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, map: this.atlas, alphaTest: 0.5 });
    const prev = m.onBeforeCompile;
    const time = this.time;
    m.onBeforeCompile = (shader, renderer) => {
      prev.call(m, shader, renderer);
      shader.uniforms.uTime = time;
      shader.uniforms.uWindVec = this.windVec;
      shader.uniforms.uWindAmp = this.windAmp;
      shader.uniforms.uWet = this.wet;
      shader.vertexShader = shader.vertexShader
        .replace("void main() {", () => "attribute vec4 aTile;\nattribute float aSway;\nuniform float uTime;\nuniform vec2 uWindVec;\nuniform float uWindAmp;\nflat varying vec4 vTile;\nvoid main() {")
        .replace(
          "#include <uv_vertex>",
          () => `#include <uv_vertex>
  vTile = aTile;
  #ifdef USE_MAP
  if (aSway > 50.0) vMapUv += vec2(uTime * 0.05, uTime * 0.12);
  #endif`,
        )
        .replace(
          "#include <begin_vertex>",
          () => `#include <begin_vertex>
  if (aSway > 0.0 && aSway < 50.0) {
    float ph = uTime * 1.7 + transformed.x * 0.31 + transformed.z * 0.23;
    // wiatr zdarzen: mocniejsze kolysanie i stale wygiecie roslin w strone, w ktora wieje
    transformed.x += sin(ph) * 0.07 * aSway * (1.0 + uWindAmp) + uWindVec.x * 0.05 * aSway;
    transformed.z += cos(ph * 0.8) * 0.05 * aSway * (1.0 + uWindAmp) + uWindVec.y * 0.05 * aSway;
  }`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("void main() {", () => "flat varying vec4 vTile;\nuniform float uWet;\nvoid main() {")
        .replace(
          "#include <map_fragment>",
          () => `#ifdef USE_MAP
  // kafelek z atlasu 16x16 komorek: zawijanie w shaderze (fract), gradienty z nieucietego uv
  // margines ~pol teksela: filtr liniowy nie zahacza o sasiedni kafelek atlasu
  vec2 tuv = clamp(fract(vMapUv), 0.008, 0.992);
  vec2 aUv = vec2((vTile.x + tuv.x * vTile.z) / 16.0, 1.0 - (vTile.y + (1.0 - tuv.y) * vTile.w) / 16.0);
  vec2 cellUv = vTile.zw / 16.0;
  vec4 sampledDiffuseColor = textureGrad(map, aUv, dFdx(vMapUv) * cellUv * vec2(1.0, -1.0), dFdy(vMapUv) * cellUv * vec2(1.0, -1.0));
  diffuseColor *= sampledDiffuseColor;
#endif
  // mokro po deszczu: ciemniej i lekko chlodniej (droga i trawa)
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.66, 0.7, 0.78), uWet);`,
        );
    };
    m.customProgramCacheKey = () => "smooth-atlas";
    return m;
  }

  /** Wlacza cienie: rekwizyty odbieraja je zawsze, a rzucaja tylko kawalki blisko gracza (shadowFocus). */
  setShadows(on: boolean) {
    this.shadows = on;
    this.nature.setShadows(on);
    for (const c of this.chunks.values()) this.applyShadowFlags(c, this.lastShadowS);
  }

  private lastShadowS = 0;

  /** Cien rzucaja tylko kawalki w oknie mapy cieni (okolo gracza), zeby nie rysowac calego swiata dwa razy. */
  shadowFocus(s: number) {
    this.lastShadowS = s;
    if (!this.shadows) return;
    for (const c of this.chunks.values()) this.applyShadowFlags(c, s);
  }

  private applyShadowFlags(c: Chunk, s: number) {
    if (!c.props) return;
    c.props.receiveShadow = this.shadows;
    c.props.castShadow = this.shadows && c.s1 > s - 40 && c.s0 < s + 70;
  }

  setQuality(q: QualityLevel) {
    if (q === this.quality) return;
    this.quality = q;
    this.nature.setQuality(q);
    this.butterflies.mesh.visible = q !== "low";
    this.rebuild();
  }

  /** Usuwa wszystkie kawalki; nastepny update(s, true) zbuduje je od nowa (np. po wczytaniu modeli). */
  rebuild() {
    for (const c of [...this.chunks.values()]) this.removeChunk(c);
  }

  /** Zapewnia kawalki wokol s. immediate = zbuduj od razu wszystkie, inaczej jeden na wywolanie. */
  update(s: number, immediate = false) {
    this.lastS = s;
    const ci = Math.floor(s / CHUNK);
    const ahead = Math.ceil(QUALITY[this.quality].range / CHUNK) + 1;
    const maxIdx = Math.floor(this.track.length / CHUNK);
    // kawalek -1 to dzialki za brama (s < 0): kamera na starcie patrzy do tylu
    const from = Math.max(-1, ci - AHEAD_CHUNKS_BEHIND);
    const to = Math.min(maxIdx, ci + ahead);
    for (const c of [...this.chunks.values()]) {
      if (c.index < from - 1 || c.index > to + 1) this.removeChunk(c);
    }
    const missing: number[] = [];
    for (let i = from; i <= to; i++) if (!this.chunks.has(i)) missing.push(i);
    missing.sort((a, b) => Math.abs(a - ci) - Math.abs(b - ci));
    for (const i of immediate ? missing : missing.slice(0, 1)) this.addChunk(i);
    const p = this.track.pointAt(Math.max(0, s));
    this.nature.update(p.x, p.z, p.heading);
    this.farm.update(this.shadows);
  }

  /** Pogoda: wiatr jako wektor swiata XZ [m/s] (wzmacnia kolysanie roslin) i mokro 0..1. */
  setWeather(windX: number, windZ: number, wet: number) {
    this.windVec.value.set(windX, windZ);
    this.windAmp.value = Math.min(3, Math.hypot(windX, windZ) * 0.7);
    this.wet.value = wet;
  }

  /**
   * Atrapy materialow, ktore pojawiaja sie dopiero w trakcie jazdy (woda, tablice): scena dokleja je
   * na czas kompilacji shaderow przed startem, zeby pierwsze wejscie nad jezioro nie zacinalo obrazu.
   */
  warmup(): { group: THREE.Group; dispose(): void } {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.setAttribute("aDepth", new THREE.BufferAttribute(new Float32Array(geo.getAttribute("position").count), 1));
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geo, this.waterMat), new THREE.Mesh(geo, this.signMaterial("", undefined, BLUE_SIGN)));
    return { group, dispose: () => geo.dispose() };
  }

  /** Liczba zywych kawalkow (do testow i diagnostyki). */
  get chunkCount() {
    return this.chunks.size;
  }

  /**
   * Animacje swiata (lopaty, wiatr w roslinach i wodzie, ptaki, dym).
   * Wolane co klatke po update(); pozycje gracza bierze z ostatniego update(s).
   */
  animate(time: number) {
    const dt = Math.min(0.1, Math.max(0, time - this.lastTime));
    this.lastTime = time;
    this.time.value = time;
    for (const c of this.chunks.values()) for (const b of c.blades) b.rotation.z = time * 0.9;
    this.animateBirds(time, dt);
    this.animateSmoke(time);
    if (this.butterflies.mesh.visible) this.animateButterflies(time);
  }

  private animateButterflies(time: number) {
    const t = this.track;
    const p = t.pointAt(Math.max(0, this.lastS));
    this.butterflies.update(time, p.x, p.z, (ahead) => {
      const s = this.lastS + ahead;
      if (urbanWeight(t, s) > 0.1) return null;
      const l = (this.mrand() < 0.5 ? -1 : 1) * (t.halfWidthAt(s) + 1 + this.mrand() * 4);
      const w = worldPos(t, s, l);
      return new THREE.Vector3(w.x, groundHeight(t, s, l), w.z);
    });
  }

  private animateBirds(time: number, dt: number) {
    const t = this.track;
    const range = QUALITY[this.quality].range;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const col = new THREE.Color();
    const sea = WATER_BODIES[1];
    this.birdState.forEach((b, i) => {
      if (b.s < this.lastS - 50 || b.s > this.lastS + range + 100) {
        b.s = this.lastS + range * (0.3 + this.mrand() * 0.6);
        b.l = (this.mrand() < 0.5 ? -1 : 1) * (8 + this.mrand() * 40);
        b.r = 9 + this.mrand() * 14;
        b.a = this.mrand() * 6.28;
        b.w = (0.35 + this.mrand() * 0.4) * (this.mrand() < 0.5 ? -1 : 1);
        b.h = 14 + this.mrand() * 16;
        const gull = Math.abs(b.s - sea.s) < 450;
        this.birds.setColorAt(i, col.set(gull ? 0xf4f4f0 : 0x2a2a2e));
        if (this.birds.instanceColor) this.birds.instanceColor.needsUpdate = true;
      }
      b.a += b.w * dt;
      const c = worldPos(t, b.s, b.l);
      const x = c.x + Math.cos(b.a) * b.r;
      const z = c.z + Math.sin(b.a) * b.r;
      const y = groundHeight(t, b.s, b.l) + b.h + Math.sin(time * 0.7 + i) * 0.8;
      const dirx = -Math.sin(b.a) * Math.sign(b.w);
      const dirz = Math.cos(b.a) * Math.sign(b.w);
      q.setFromAxisAngle(UP, Math.atan2(dirx, dirz));
      const flap = 0.25 + Math.abs(Math.sin(time * 7 + i * 1.7)) * 1.1;
      m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, flap, 1));
      this.birds.setMatrixAt(i, m);
    });
    this.birds.instanceMatrix.needsUpdate = true;
  }

  private animateSmoke(time: number) {
    const ci = Math.floor(this.lastS / CHUNK);
    const list = [...this.chunks.values()].sort((a, b) => Math.abs(a.index - ci) - Math.abs(b.index - ci));
    const chimneys: Array<[number, number, number]> = [];
    for (const c of list) for (const ch of c.chimneys) if (chimneys.length < 12) chimneys.push(ch);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    let n = 0;
    chimneys.forEach((ch, i) => {
      for (let k = 0; k < 3; k++) {
        const age = (time * 0.32 + k / 3 + hash2(ch[0], ch[2])) % 1;
        const sc = (0.25 + age * 1.1) * (1 - age * 0.35);
        m.compose(new THREE.Vector3(ch[0] + age * 1.8, ch[1] + age * 5, ch[2] + age * 0.6), q.setFromAxisAngle(UP, age * 3 + i), new THREE.Vector3(sc, sc, sc));
        this.smoke.setMatrixAt(n++, m);
      }
    });
    this.smoke.count = n;
    this.smoke.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    for (const c of [...this.chunks.values()]) this.removeChunk(c);
    this.atlas.dispose();
    this.ground.dispose();
    this.nature.dispose();
    this.farm.dispose();
    this.butterflies.dispose();
    for (const t of this.signTextures.values()) t.dispose();
    for (const m of this.signMaterials.values()) m.dispose();
    for (const m of [this.atlasMat, this.depthMat, this.waterMat, this.smokeMat, this.wireMat]) m.dispose();
    for (const g of [this.birdGeo, this.smokeGeo]) g.dispose();
    this.birds.dispose();
    this.smoke.dispose();
  }

  private removeChunk(c: Chunk) {
    this.group.remove(c.group);
    this.nature.removeChunk(c.index);
    this.farm.removeChunk(c.index);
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
      this.signMaterials.set(key, m);
    }
    return m;
  }

  private addChunk(index: number) {
    if (index * CHUNK > this.track.length) return;
    const chunk: Chunk = { index, group: new THREE.Group(), disposables: [], blades: [], props: null, s0: index * CHUNK, s1: (index + 1) * CHUNK, chimneys: [] };
    const s0 = index * CHUNK;
    const s1 = Math.min(s0 + CHUNK, this.track.length);

    this.buildWater(chunk, s0, s1);

    // rekwizyty: jedna siatka z wszystkim, co stoi (plan z layout.ts)
    const b = new MeshBuilder();
    b.noBottom = true;
    const ctx: EmitCtx = { track: this.track, b, names: this.names, signs: [], chimneys: [], windmills: [] };
    this.buildObstacles(b, s0, s1);
    this.buildDashes(b, s0, s1);
    this.buildPoles(b, chunk, s0, s1);
    // z wczytanymi modelami drzewa i rosliny trafiaja na liste (instancing), a nie do siatki kawalka
    const plants: Plant[] | undefined = natureReady() ? [] : undefined;
    ctx.plants = plants;
    const animals: Animal[] | undefined = farmReady() ? [] : undefined;
    ctx.animals = animals;
    const items = planChunk(this.track, index, { density: QUALITY[this.quality].trees });
    for (const it of items) emitItem(ctx, it);
    this.buildGate(ctx, s0, s1);
    this.buildCheckpointSigns(ctx, s0, s1);
    b.noBottom = true;
    const geo = b.build();
    if (geo) {
      const props = new THREE.Mesh(geo, this.atlasMat);
      props.customDepthMaterial = this.depthMat;
      chunk.props = props;
      this.applyShadowFlags(chunk, this.lastShadowS);
      chunk.group.add(props);
      chunk.disposables.push(geo);
    }
    if (plants) {
      for (const p of scatterNature(this.track, index, s0, s1, items, QUALITY[this.quality].tufts)) plants.push(p);
      this.nature.setChunk(index, plants);
    }
    if (animals) this.farm.setChunk(index, animals);
    this.buildPonds(chunk, items);
    // teren na koncu: pod drzewami i budynkami dostaje przyciemnienie (udawane AO)
    const terrain = this.buildTerrain(s0, s1, this.occluders(items, plants));
    terrain.receiveShadow = this.shadows;
    chunk.group.add(terrain);
    chunk.disposables.push(terrain.geometry);
    // trawa i kwiaty przy drodze (osobna siatka: nie rzuca cieni, ma wlasne zasiegi gestosci)
    const tufts = buildTufts(this.track, index, s0, s1, QUALITY[this.quality].tufts * (plants ? 0.6 : 1));
    if (tufts) {
      const tm = new THREE.Mesh(tufts, this.atlasMat);
      tm.receiveShadow = this.shadows;
      chunk.group.add(tm);
      chunk.disposables.push(tufts);
    }
    chunk.chimneys = ctx.chimneys;
    for (const w of ctx.windmills) this.addWindmillBlades(chunk, w);
    for (const sg of ctx.signs) this.sign(chunk, sg);

    this.chunks.set(index, chunk);
    this.group.add(chunk.group);
  }

  private occluders(items: readonly Item[], plants: readonly Plant[] | undefined): Occluder[] {
    const out: Occluder[] = [];
    for (const it of items) {
      const r = AO_ITEM[it.k];
      if (!r) continue;
      const p = worldPos(this.track, it.s, it.l);
      out.push([p.x, p.z, r]);
    }
    for (const p of plants ?? []) {
      const r = AO_PLANT[p.m.split("_")[0]];
      if (r) out.push([p.x, p.z, r * p.s]);
    }
    return out;
  }

  /** Lustro stawu: krag z glebokoscia 1 m w srodku i 0 przy brzegu (pianka jak na jeziorze). */
  private buildPonds(chunk: Chunk, items: readonly Item[]) {
    for (const it of items) {
      if (it.k !== "pond") continue;
      const pd = pondInCell(this.track, Math.floor(it.s / 290));
      if (!pd) continue;
      const y = pondLevel(this.track, pd);
      const pos: number[] = [];
      const dep: number[] = [];
      const SEG = 20;
      const at = (i: number, k: number) => {
        const a = (i / SEG) * Math.PI * 2;
        const p = worldPos(this.track, pd.s + Math.cos(a) * pd.r * k, pd.l + Math.sin(a) * pd.r * k);
        pos.push(p.x, y, p.z);
        dep.push(k >= 1 ? 0.02 : k === 0 ? 1.8 : 0.9);
      };
      for (let i = 0; i < SEG; i++) {
        for (const [k0, k1] of [[0, 0.65], [0.65, 1]]) {
          // kolejnosc wierzcholkow: normalna w gore (jak siatka wody jeziora), inaczej tafla jest niewidoczna
          at(i, k0); at(i + 1, k0); at(i, k1);
          at(i + 1, k0); at(i + 1, k1); at(i, k1);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("aDepth", new THREE.Float32BufferAttribute(dep, 1));
      const mesh = new THREE.Mesh(g, this.waterMat);
      chunk.group.add(mesh);
      chunk.disposables.push(g);
    }
  }

  // ---------------------------------------------------------------- teren + droga

  private buildTerrain(s0: number, s1: number, occ: readonly Occluder[]): THREE.Mesh {
    const t = this.track;
    const rows = Math.round((s1 - s0) / ROW) + 1;
    const OUT = 13; // kolumny zewnetrzne po kazdej stronie: |l| = 12..60 co 4 m
    const COLS = OUT * 2 + 8;
    // pozycje wierzcholkow
    const px = new Float32Array(rows * COLS);
    const py = new Float32Array(rows * COLS);
    const pz = new Float32Array(rows * COLS);
    const pl = new Float32Array(rows * COLS);
    const hws: number[] = [];
    for (let i = 0; i < rows; i++) {
      const s = s0 + i * ROW;
      const hw = t.halfWidthAt(s);
      hws.push(hw);
      // skrajne punkty +-60 m < min. promien zakretu (~65 m), wiec siatka sie nie zagina na lukach
      const lat: number[] = [];
      for (let k = 0; k < OUT; k++) lat.push(-60 + k * 4);
      lat.push(-hw - 4, -hw - 2.6, -hw - 1.3, -hw, hw, hw + 1.3, hw + 2.6, hw + 4);
      for (let k = 0; k < OUT; k++) lat.push(12 + k * 4);
      for (let j = 0; j < COLS; j++) {
        const p = worldPos(t, s, lat[j]);
        const k = i * COLS + j;
        px[k] = p.x;
        py[k] = groundHeight(t, s, lat[j]);
        pz[k] = p.z;
        pl[k] = lat[j];
      }
    }
    // przyciemnienie wezlow przy obiektach
    const shade = new Float32Array(rows * COLS).fill(1);
    for (const [ox, oz, r] of occ) {
      const far = r * 1.3;
      for (let k = 0; k < rows * COLS; k++) {
        const dx = px[k] - ox;
        const dz = pz[k] - oz;
        if (dx > far || dx < -far || dz > far || dz < -far) continue;
        const v = 1 - 0.42 * (1 - THREE.MathUtils.smoothstep(Math.hypot(dx, dz), r * 0.3, far));
        if (v < shade[k]) shade[k] = v;
      }
    }
    const quads = (rows - 1) * (COLS - 1);
    const N = quads * 6;
    // Gladkie normalne: usredniamy normalne trojkatow w kazdym wezle siatki. Dzieki temu
    // pagorki maja miekkie cieniowanie zamiast fasetek (styl "mobilny low-poly", nie PS1).
    const nrm = new Float32Array(N * 3);
    const nodeN = new Float32Array(rows * COLS * 3);
    const addTri = (ka: number, kb: number, kc: number) => {
      const ux = px[kb] - px[ka], uy = py[kb] - py[ka], uz = pz[kb] - pz[ka];
      const vx = px[kc] - px[ka], vy = py[kc] - py[ka], vz = pz[kc] - pz[ka];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      for (const k of [ka, kb, kc]) {
        nodeN[k * 3] += x;
        nodeN[k * 3 + 1] += y;
        nodeN[k * 3 + 2] += z;
      }
    };
    for (let i = 0; i < rows - 1; i++) {
      for (let j = 0; j < COLS - 1; j++) {
        const ka = i * COLS + j;
        addTri(ka, ka + 1, ka + COLS);
        addTri(ka + 1, ka + COLS + 1, ka + COLS);
      }
    }
    for (let k = 0; k < rows * COLS; k++) {
      const l = Math.hypot(nodeN[k * 3], nodeN[k * 3 + 1], nodeN[k * 3 + 2]) || 1;
      nodeN[k * 3] /= l;
      nodeN[k * 3 + 1] /= l;
      nodeN[k * 3 + 2] /= l;
    }
    const pos = new Float32Array(N * 3);
    const col = new Float32Array(N * 3);
    const ground = new Float32Array(N * 4);
    let n = 0;
    const waterRange = (s: number) => WATER_BODIES.find((w) => Math.abs(s - w.s) < w.halfLength + 30);
    for (let i = 0; i < rows - 1; i++) {
      const sc = s0 + (i + 0.5) * ROW;
      const hw = hws[i];
      const surf = t.surfaceAt(sc);
      const urban = urbanWeight(t, sc) > 0.5;
      const w = waterRange(sc);
      const wl = w ? waterLevel(t, w) : 0;
      for (let j = 0; j < COLS - 1; j++) {
        const ka = i * COLS + j;
        const kb = ka + 1;
        const kc = ka + COLS;
        const kd = kc + 1;
        const lc = (pl[ka] + pl[kb] + pl[kc] + pl[kd]) / 4;
        const road = j === OUT + 3;
        let kind: number;
        if (road) {
          kind = surf === "asphalt" ? GROUND.ASPHALT : surf === "gravel" ? GROUND.GRAVEL : surf === "dirt" ? GROUND.DIRT : GROUND.TRACK;
        } else if (j === OUT + 2 || j === OUT + 4) {
          kind = urban ? GROUND.CURB : GROUND.VERGE;
        } else if (j === OUT + 1 || j === OUT + 5 || j === OUT || j === OUT + 6) {
          kind = urban ? GROUND.PAVEMENT : GROUND.VERGE;
        } else if ((j === OUT - 1 || j === OUT + 7) && urban) {
          kind = GROUND.PAVEMENT;
        } else {
          let tile = fieldTile(t, sc, lc);
          if (w && lc > 0) {
            const yc = (py[ka] + py[kb] + py[kc] + py[kd]) / 4;
            if (yc < wl + 0.7) tile = TILE.SAND;
          }
          kind = KIND_OF_TILE[tile] ?? GROUND.GRASS;
        }
        // kazde pole uprawne (kratka 64x30 m) ma lekko inny odcien, sasiednie lany sie roznia
        const field = kind >= GROUND.WHEAT && kind <= GROUND.POTATO;
        const hv = hash2(Math.floor(sc / 64) + (lc < 0 ? 311 : 0), Math.floor(Math.abs(lc) / 30) + 5);
        const tr = field ? 0.9 + hv * 0.2 : 1;
        const tg = field ? 0.93 + hv * 0.12 : 1;
        const tb = field ? 0.9 + (1 - hv) * 0.14 : 1;
        const corner = (k: number) => {
          const o = n++;
          const row = Math.floor(k / COLS);
          pos[o * 3] = px[k];
          pos[o * 3 + 1] = py[k];
          pos[o * 3 + 2] = pz[k];
          nrm[o * 3] = nodeN[k * 3];
          nrm[o * 3 + 1] = nodeN[k * 3 + 1];
          nrm[o * 3 + 2] = nodeN[k * 3 + 2];
          // cien przy podstawie jest chlodny (mniej czerwieni niz blekitu)
          const sh = shade[k];
          col[o * 3] = tr * sh * sh;
          col[o * 3 + 1] = tg * (sh * 0.6 + sh * sh * 0.4);
          col[o * 3 + 2] = tb * sh;
          ground[o * 4] = pl[k];
          ground[o * 4 + 1] = s0 + row * ROW;
          ground[o * 4 + 2] = kind;
          ground[o * 4 + 3] = hws[row];
        };
        // (a,b,c) i (b,d,c): ta sama orientacja co poprzednia siatka indeksowana
        corner(ka);
        corner(kb);
        corner(kc);
        corner(kb);
        corner(kd);
        corner(kc);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g.setAttribute("aGround", new THREE.BufferAttribute(ground, 4));
    g.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
    return new THREE.Mesh(g, this.ground.material);
  }

  private buildWater(chunk: Chunk, s0: number, s1: number) {
    for (const w of WATER_BODIES) {
      const g = buildWaterGeometry(this.track, w, s0, s1);
      if (!g) continue;
      chunk.group.add(new THREE.Mesh(g, this.waterMat));
      chunk.disposables.push(g);
    }
  }

  // ---------------------------------------------------------------- przeszkody, pasy, slupy

  private buildObstacles(b: MeshBuilder, s0: number, s1: number) {
    const t = this.track;
    b.tex(TILE.WHITE);
    for (const o of t.obstaclesBetween(s0, s1 - 0.001)) {
      const p = worldPos(t, o.s, o.lateral);
      if (o.kind === "pothole") b.prism(p.x, p.y + 0.012, p.z, o.radius * 1.35, o.radius * 1.35, 0.02, 8, p.heading, 0x1d1b1a);
      else if (o.kind === "puddle") b.prism(p.x, p.y + 0.014, p.z, o.radius * 1.5, o.radius * 1.5, 0.02, 9, p.heading, 0x6f92ad);
      else b.box(p.x, p.y + 0.07, p.z, o.radius * 5, 0.14, 0.7, p.heading, 0x9a9588);
    }
  }

  private buildDashes(b: MeshBuilder, s0: number, s1: number) {
    const t = this.track;
    b.tex(TILE.WHITE);
    for (let s = Math.ceil(s0 / 7) * 7; s < s1; s += 7) {
      if (s < PLOTS_END || t.surfaceAt(s) !== "asphalt") continue;
      const p = t.pointAt(s);
      b.box(p.x, p.y + 0.02, p.z, 0.16, 0.02, 2.4, p.heading, 0xe8e4d0);
    }
  }

  private buildPoles(b: MeshBuilder, chunk: Chunk, s0: number, s1: number) {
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
    if (!pts.length) return 0;
    const wires: number[] = [];
    b.tex(TILE.BARK, 2, 2);
    pts.forEach((p, i) => {
      b.box(p.x, p.y + 3.4, p.z, 0.2, 6.8, 0.2, p.h, 0x8a7a68);
      b.tex(TILE.WHITE);
      b.box(p.x, p.y + 6.3, p.z, 0.1, 0.12, 1.6, p.h + Math.PI / 2, 0x3b2f25);
      b.box(p.x, p.y + 5.7, p.z, 0.1, 0.12, 1.2, p.h + Math.PI / 2, 0x3b2f25);
      b.tex(TILE.BARK, 2, 2);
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
        const mx = (ax + bx) / 2;
        const mz = (az + bz) / 2;
        const my = (ay + by) / 2 - 0.5;
        wires.push(ax, ay, az, mx, my, mz, mx, my, mz, bx, by, bz);
      }
    });
    b.tex(TILE.WHITE);
    const wg = new THREE.BufferGeometry();
    wg.setAttribute("position", new THREE.Float32BufferAttribute(wires, 3));
    chunk.group.add(new THREE.LineSegments(wg, this.wireMat));
    chunk.disposables.push(wg);
    return pts.length;
  }

  // ---------------------------------------------------------------- brama, tablice, lopaty

  private buildGate(ctx: EmitCtx, s0: number, s1: number) {
    if (!(s0 <= PLOTS_GATE_S && s1 > PLOTS_GATE_S)) return;
    const t = this.track;
    const b = ctx.b;
    const p = worldPos(t, PLOTS_GATE_S, 0);
    b.tex(TILE.PLANKS, 2, 2);
    for (const side of [-1, 1]) {
      const q = worldPos(t, PLOTS_GATE_S, side * 3.6);
      b.box(q.x, groundHeight(t, PLOTS_GATE_S, side * 3.6) + 2.2, q.z, 0.3, 4.4, 0.3, p.heading, 0xc09a70);
    }
    b.box(p.x, p.y + 4.3, p.z, 8.4, 0.5, 0.35, p.heading, 0xc09a70);
    b.tex(TILE.WHITE);
    ctx.signs.push({ text: this.names.plots ?? "Dzialki", sub: undefined, style: BLUE_SIGN, x: p.x, y: p.y + 4.35, z: p.z, rotY: p.heading + Math.PI, w: 5.6, h: 2.2, offset: 0.25 });
  }

  private buildCheckpointSigns(ctx: EmitCtx, s0: number, s1: number) {
    const t = this.track;
    for (const cp of t.checkpoints) {
      if (cp.s - 45 < s0 || cp.s - 45 >= s1) continue;
      this.roadSign(ctx, cp.s - 45, this.names[cp.id] ?? cp.id, `${Math.round(toGameKm(cp.s))} km`, GREEN_SIGN);
    }
    // wjazd na wies: tablica miejscowosci
    if (s0 <= PLOTS_END - 15 && s1 > PLOTS_END - 15) this.roadSign(ctx, PLOTS_END - 15, this.names.village ?? "Wies", undefined, BLUE_SIGN);
  }

  /** Tablica na slupku po prawej stronie drogi, skierowana do jadacego. */
  private roadSign(ctx: EmitCtx, s: number, text: string, sub: string | undefined, style: SignStyle) {
    const t = this.track;
    const l = t.halfWidthAt(s) + 2.6;
    const p = worldPos(t, s, l);
    const y = groundHeight(t, s, l);
    ctx.b.tex(TILE.WHITE);
    ctx.b.box(p.x, y + 1.3, p.z, 0.14, 2.6, 0.14, p.heading, 0x555a60);
    ctx.signs.push({ text, sub, style, x: p.x, y: y + 2.7, z: p.z, rotY: p.heading + Math.PI, w: 2.4, h: 1.2, offset: 0.05 });
  }

  private sign(chunk: Chunk, r: SignReq) {
    const geo = new THREE.PlaneGeometry(r.w, r.h);
    const mesh = new THREE.Mesh(geo, this.signMaterial(r.text, r.sub, r.style));
    mesh.position.set(r.x + Math.sin(r.rotY) * r.offset, r.y, r.z + Math.cos(r.rotY) * r.offset);
    mesh.rotation.y = r.rotY;
    chunk.group.add(mesh);
    chunk.disposables.push(geo);
  }

  private addWindmillBlades(chunk: Chunk, w: { x: number; y: number; z: number; rot: number }) {
    const bl = new MeshBuilder();
    bl.tex(TILE.WHITE);
    for (const sg of [-1, 1]) {
      bl.box(0, sg * 4.6, 0, 0.6, 9, 0.12, 0, 0xf0e8d6);
      bl.box(sg * 4.6, 0, 0.01, 9, 0.6, 0.12, 0, 0xf0e8d6);
    }
    bl.box(0, 0, 0, 0.7, 0.7, 0.7, 0, 0x4a3b34);
    const bgeo = bl.build()!;
    const blades = new THREE.Mesh(bgeo, this.atlasMat);
    const hub = new THREE.Group();
    hub.add(blades);
    hub.position.set(w.x, w.y, w.z);
    hub.rotation.y = w.rot;
    chunk.group.add(hub);
    chunk.disposables.push(bgeo);
    chunk.blades.push(blades);
  }
}

const UP = new THREE.Vector3(0, 1, 0);
