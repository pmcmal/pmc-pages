// Daleki plan: za pasem terenu (+-60 m od drogi) lezy rzadka siatka zakotwiczona w swiecie z
// pagorkami, laciata szachownica pol, kepami lasu, dalekimi domami, wieza kosciola i wiatrakami.
// Dzieki niej horyzont nie jest pusta kreska. Perspektywa powietrzna: mgla sceny, ale dla dali z
// sufitem i niebieskawym odcieniem, wiec kolejne grzbiety rysuja sie jako warstwy sylwetek.
import * as THREE from "three";
import type { Track } from "../track";
import { MeshBuilder } from "./builder";
import { QUALITY, type QualityLevel } from "./quality";
import { WATER_BODIES, waterLevel } from "./placement";

const GRID: Record<QualityLevel, { half: number; cell: number; trees: number }> = {
  low: { half: 640, cell: 64, trees: 220 },
  medium: { half: 800, cell: 48, trees: 500 },
  high: { half: 900, cell: 40, trees: 800 },
};
/** Po tylu metrach jazdy siatka jest liczona od nowa wokol gracza. */
const REBUILD = 90;

const FIELDS = [0x6d9a38, 0x82ac3e, 0x5c8c34, 0xc9a945, 0xd9c05a, 0x9a7248, 0x769f36, 0x8fb048, 0x648f30, 0xd8c032];
const smooth = (a: number, b: number, v: number) => THREE.MathUtils.smoothstep(v, a, b);
const hash = (a: number, b: number) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

interface Sample {
  s: number;
  x: number;
  y: number;
  z: number;
  h: number;
}

export class Backdrop {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshLambertMaterial;
  private readonly hazeColor = { value: new THREE.Color() };
  private readonly baseY = { value: 0 };
  private disposables: Array<{ dispose(): void }> = [];
  private rotors: THREE.InstancedMesh | null = null;
  private rotorPos: Array<[number, number, number]> = [];
  private lastS = -1e9;
  private job: Generator<void> | null = null;
  private quality: QualityLevel;

  constructor(private readonly track: Track, quality: QualityLevel, haze: number) {
    this.quality = quality;
    this.hazeColor.value.set(haze);
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.material.onBeforeCompile = (shader) => {
      shader.uniforms.uHaze = this.hazeColor;
      shader.uniforms.uBaseY = this.baseY;
      shader.vertexShader = shader.vertexShader
        .replace("void main() {", () => "varying float vH;\nvoid main() {")
        .replace(
          "#include <fog_vertex>",
          () => `#include <fog_vertex>
  vec4 wpos = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  wpos = instanceMatrix * wpos;
  #endif
  vH = (modelMatrix * wpos).y;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("void main() {", () => "uniform vec3 uHaze;\nuniform float uBaseY;\nvarying float vH;\nvoid main() {")
        .replace(
          "#include <fog_fragment>",
          () => `#ifdef USE_FOG
  {
    // przy ziemi zwykla mgla (bez szwu z bliskim terenem), grzbiety wystaja z niej niebieskawe
    float f = smoothstep(fogNear, fogFar, vFogDepth);
    float high = smoothstep(2.0, 26.0, vH - uBaseY);
    float cap = mix(0.5, 0.82, smoothstep(fogFar, fogFar * 2.4, vFogDepth));
    f *= mix(1.0, cap, high);
    vec3 air = mix(fogColor, uHaze, high * smoothstep(fogNear, fogFar * 1.6, vFogDepth));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, air, f);
  }
#endif`,
        );
    };
    this.material.customProgramCacheKey = () => "erower-backdrop";
  }

  setQuality(q: QualityLevel) {
    if (q === this.quality) return;
    this.quality = q;
    this.job = null;
    this.lastS = -1e9;
  }

  update(s: number, time: number) {
    // nowa siatka liczy sie po kawalku w kolejnych klatkach (bez przyciec na telefonie), stara w tym
    // czasie dalej wisi; pierwsza (i po duzym skoku) powstaje od razu
    const jump = Math.abs(s - this.lastS) > REBUILD * 3;
    if (jump || (!this.job && Math.abs(s - this.lastS) > REBUILD)) {
      this.lastS = s;
      this.job = this.build(s);
      if (jump) while (!this.job.next().done);
    }
    if (this.job) {
      const until = performance.now() + 3;
      let done = false;
      while (!done && performance.now() < until) done = !!this.job.next().done;
      if (done) this.job = null;
    }
    this.animate(time);
  }

  private animate(time: number) {
    const r = this.rotors;
    if (!r) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const one = new THREE.Vector3(1, 1, 1);
    const v = new THREE.Vector3();
    this.rotorPos.forEach((p, i) => r.setMatrixAt(i, m.compose(v.set(...p), q.setFromEuler(e.set(0, 0, time * 0.8 + i * 1.3)), one)));
    r.instanceMatrix.needsUpdate = true;
  }

  private clear() {
    this.group.clear();
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.rotors = null;
    this.rotorPos = [];
  }

  private *build(s: number): Generator<void> {
    const t = this.track;
    const cfg = GRID[this.quality];
    const range = QUALITY[this.quality].range;
    const samples: Sample[] = [];
    const from = Math.max(0, s - cfg.half);
    const to = Math.min(t.length, s + Math.max(cfg.half, range) + 200);
    for (let q = from; q <= to; q += 35) {
      const p = t.pointAt(q);
      samples.push({ s: q, x: p.x, y: p.y, z: p.z, h: p.heading });
    }
    const here = t.pointAt(Math.max(0, s));

    /** Wysokosc dalekiego terenu i odleglosc od trasy w punkcie swiata. */
    const probe = (x: number, z: number) => {
      let best = 1e12;
      let near = samples[0];
      let wSum = 0;
      let ySum = 0;
      for (const m of samples) {
        const d2 = (m.x - x) ** 2 + (m.z - z) ** 2;
        if (d2 < best) {
          best = d2;
          near = m;
        }
        const w = 1 / (d2 * d2 + 1e4);
        wSum += w;
        ySum += w * m.y;
      }
      const d = Math.sqrt(best);
      const road = THREE.MathUtils.lerp(near.y, ySum / wSum, smooth(60, 220, d));
      const lateral = (x - near.x) * -Math.cos(near.h) + (z - near.z) * Math.sin(near.h);
      let y = road - 5.5 + smooth(70, 130, d) * 3.5;
      const roll = Math.sin(x * 0.0071 + 1.7) * Math.sin(z * 0.0093 - 0.4) + 0.6 * Math.sin((x + z) * 0.0153) + 0.35 * Math.sin(x * 0.031 - z * 0.022);
      y += smooth(90, 260, d) * Math.max(-1.5, roll * 14 + 4) + smooth(230, 520, d) * Math.max(0, roll * 20 + 14);
      let wet = false;
      for (const w of WATER_BODIES) {
        const along = Math.abs(near.s - w.s) - w.halfLength;
        if (w.id === "sea") {
          // morze: po prawej woda az po horyzont, po lewej tylko niskie wydmy
          const k = 1 - smooth(60, 400, along);
          if (lateral > 0 && along < 160) wet = true;
          else y = THREE.MathUtils.lerp(y, Math.min(y, road + 1), k);
        } else if (lateral > 0 && along < 50 && d < w.farLateral + 30) {
          wet = true;
        }
        if (wet) {
          y = waterLevel(t, w) - 4;
          break;
        }
      }
      return { y, d, wet };
    };

    const cell = cfg.cell;
    const n = Math.ceil((cfg.half * 2) / cell) + 1;
    const x0 = Math.floor((here.x - cfg.half) / cell) * cell;
    const z0 = Math.floor((here.z - cfg.half) / cell) * cell;
    const nodes: Array<ReturnType<typeof probe>> = [];
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) nodes.push(probe(x0 + j * cell, z0 + i * cell));
      yield;
    }
    const pos: number[] = [];
    const col: number[] = [];
    const c = new THREE.Color();
    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < n - 1; j++) {
        const gx = Math.round(x0 / cell) + j;
        const gz = Math.round(z0 / cell) + i;
        // pole = 2x2 oczka, zeby lany byly wieksze niz trojkaty
        const h = hash(Math.floor(gx / 2), Math.floor(gz / 2) + 41);
        const forest = hash(Math.floor(gx / 4) + 7, Math.floor(gz / 4)) < 0.3;
        c.set(forest ? 0x3f6a2c : FIELDS[Math.floor(h * FIELDS.length)]).multiplyScalar(0.92 + hash(gx, gz) * 0.16);
        const at = (a: number, b: number) => [x0 + b * cell, nodes[a * n + b].y, z0 + a * cell];
        for (const v of [at(i, j), at(i + 1, j), at(i, j + 1), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1)]) {
          pos.push(...v);
          col.push(c.r, c.g, c.b);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    yield;

    // kepy lasu i pojedyncze gospodarstwa na stalych miejscach swiata (nie przeskakuja po przebudowie)
    const trees: number[][] = [];
    const houses: number[][] = [];
    const churches: number[][] = [];
    const mills: number[][] = [];
    const scan = function* (step: number, fn: (x: number, z: number, a: number, b: number, at: () => ReturnType<typeof probe>) => void, pick: (a: number) => boolean): Generator<void> {
      const ax = Math.ceil((here.x - cfg.half) / step);
      const az = Math.ceil((here.z - cfg.half) / step);
      for (let ix = ax; ix * step < here.x + cfg.half; ix++) {
        yield;
        for (let iz = az; iz * step < here.z + cfg.half; iz++) {
          const a = hash(ix * 1.31 + step, iz * 0.77);
          if (!pick(a)) continue;
          const x = ix * step + (hash(ix, iz + step) - 0.5) * step * 0.7;
          const z = iz * step + (hash(ix + step, iz) - 0.5) * step * 0.7;
          fn(x, z, a, hash(ix * 3.3, iz * 5.1), () => probe(x, z));
        }
      }
    };
    yield* scan(34, (x, z, a, b, at) => {
      // najpierw tanie warunki, dopiero potem probkowanie terenu (to ono kosztuje)
      const forest = hash(Math.floor(x / 190) + 7, Math.floor(z / 190)) < 0.4;
      if (trees.length >= cfg.trees || (!forest && a > 0.14)) return;
      const p = at();
      if (p.wet || p.d < 80) return;
      trees.push([x, p.y - 0.5, z, 0.8 + b * 0.9]);
    }, (a) => a < 0.6);
    yield* scan(170, (x, z, _a, b, at) => {
      const p = at();
      if (!p.wet && p.d > 100) houses.push([x, p.y, z, b * 6.28]);
    }, (a) => a < 0.4);
    yield* scan(520, (x, z, _a, b, at) => {
      const p = at();
      if (!p.wet && p.d > 190) churches.push([x, p.y, z, b * 6.28]);
    }, (a) => a < 0.45);
    yield* scan(430, (x, z, _a, b, at) => {
      const p = at();
      if (!p.wet && p.d > 260) for (let k = 0; k < 3; k++) mills.push([x + k * 34 * Math.cos(b * 6), p.y - 1, z + k * 34 * Math.sin(b * 6), 0]);
    }, (a) => a > 0.68);

    // wszystko policzone: podmiana starej siatki na nowa w jednej klatce
    this.clear();
    this.baseY.value = here.y;
    this.add(new THREE.Mesh(g, this.material), g);
    this.instances(treeClump(), trees);
    this.instances(farHouse(), houses);
    this.instances(farChurch(), churches);
    this.instances(millTower(), mills);
    if (mills.length) {
      const geo = millRotor();
      const rotors = new THREE.InstancedMesh(geo, this.material, mills.length);
      rotors.frustumCulled = false;
      this.rotorPos = mills.map(([x, y, z]) => [x, y + 30, z + 0.9]);
      this.rotors = rotors;
      this.add(rotors, geo);
      this.disposables.push(rotors);
    }
  }

  private add(mesh: THREE.Mesh, geo: THREE.BufferGeometry) {
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.disposables.push(geo);
  }

  private instances(geo: THREE.BufferGeometry, list: number[][]) {
    if (!list.length) {
      geo.dispose();
      return;
    }
    const mesh = new THREE.InstancedMesh(geo, this.material, list.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    list.forEach(([x, y, z, k], i) => {
      // drzewa: 4. liczba to skala; budynki: obrot
      const isScale = k > 0 && k < 2 && geo.userData.scaled;
      mesh.setMatrixAt(i, m.compose(v.set(x, y, z), q.setFromAxisAngle(up, isScale ? i : k), sc.setScalar(isScale ? k : 1)));
    });
    this.add(mesh, geo);
    this.disposables.push(mesh);
  }

  dispose() {
    this.job = null;
    this.clear();
    this.material.dispose();
  }
}

function finish(b: MeshBuilder): THREE.BufferGeometry {
  const g = b.build()!;
  g.deleteAttribute("uv");
  g.deleteAttribute("aTile");
  g.deleteAttribute("aSway");
  return g;
}

/** Kepa 3 drzew (stozki i korony) w jednej bryle, ok. 60 trojkatow. */
function treeClump() {
  const b = new MeshBuilder();
  b.prism(0, 0, 0, 3.2, 0, 10, 5, 0, 0x2f5a2c);
  b.lathe(4.5, 0, 1.5, [[0.01, 1], [3.6, 3.5], [3, 6.5], [0.01, 8.5]], 5, 0, 0x4a7a30);
  b.prism(-3.8, 0, -2, 2.6, 0, 8, 5, 1, 0x39662e);
  const g = finish(b);
  g.userData.scaled = true;
  return g;
}

function farHouse() {
  const b = new MeshBuilder();
  b.noBottom = true;
  b.box(0, 2, 0, 9, 4, 6, 0, 0xf0e6d0);
  b.gable(0, 4, 0, 9, 6, 2.8, 0, 0xb84a2c, 0, 0, 0xf0e6d0, 0.5);
  b.box(10, 1.8, 3, 6, 3.6, 7, 0, 0x9a5a3a);
  return finish(b);
}

function farChurch() {
  const b = new MeshBuilder();
  b.noBottom = true;
  b.box(0, 4, 0, 16, 8, 9, 0, 0xf2e8d6);
  b.gable(0, 8, 0, 16, 9, 4.5, 0, 0x8c3f2e, 0, 0, 0xf2e8d6, 0.5);
  b.box(-10, 11, 0, 5, 22, 5, 0, 0xf6ecd8);
  b.prism(-10, 22, 0, 3.8, 0, 13, 4, Math.PI / 4, 0x3f4a58);
  return finish(b);
}

function millTower() {
  const b = new MeshBuilder();
  b.prism(0, 0, 0, 1.3, 0.6, 30, 6, 0, 0xf4f6f8);
  b.box(0, 30, 0, 1.6, 1.4, 2.2, 0, 0xf4f6f8);
  return finish(b);
}

function millRotor() {
  const b = new MeshBuilder();
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const d = [Math.sin(a), Math.cos(a)];
    const n = [Math.cos(a) * 0.8, -Math.sin(a) * 0.8];
    b.tri([-n[0], -n[1], 0], [n[0], n[1], 0], [d[0] * 14, d[1] * 14, 0], 0xffffff, true);
  }
  return finish(b);
}
