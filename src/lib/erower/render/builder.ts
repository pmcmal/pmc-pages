// Prosty skladacz geometrii: pudelka, graniastoslupy, bryly obrotowe, dachy, luki
// i plaskie panele z kolorem na wierzcholek i kafelkiem z atlasu, zlaczone w jedna
// siatke. Dzieki temu caly dom, plot czy wies to jeden draw call na kawalek swiata,
// a nie kilkadziesiat osobnych meshy. Kafelek i skala powtarzania ustawia sie
// przez tex(), wiec te same metody daja gladki kolor (kafelek bialy) albo cegle.
import * as THREE from "three";
import { tileRect } from "./textures";

type V3 = [number, number, number];
type UV = [number, number];

const BOX_FACES: ReadonlyArray<readonly [number, number, number, number]> = [
  [4, 5, 6, 7], // +Z
  [1, 0, 3, 2], // -Z
  [5, 1, 2, 6], // +X
  [0, 4, 7, 3], // -X
  [7, 6, 2, 3], // +Y
  [0, 1, 5, 4], // -Y
];

export class MeshBuilder {
  private pos: number[] = [];
  private col: number[] = [];
  private uvs: number[] = [];
  private til: number[] = [];
  private swy: number[] = [];
  private tmp = new THREE.Color();

  /** Biezacy kafelek atlasu (0 = bialy = sam kolor wierzcholkow). */
  tileId = 0;
  /** Ile metrow swiata zajmuje jedno powtorzenie kafelka (poziomo, pionowo). */
  mu = 4;
  mv = 4;
  /** Amplituda kolysania na wietrze (0 = brak); lathe skaluje ja wysokoscia. */
  sway = 0;
  /** Pomija spod pudelek (stoja na ziemi, dna i tak nikt nie widzi). */
  noBottom = false;

  get empty() {
    return this.pos.length === 0;
  }

  get triangles() {
    return this.pos.length / 9;
  }

  /** Ustawia kafelek i skale powtarzania; zwraca this, zeby dalo sie laczyc. */
  tex(id: number, mu = 4, mv = mu) {
    this.tileId = id;
    this.mu = mu;
    this.mv = mv;
    return this;
  }

  private vert(p: V3, c: THREE.Color, uv: UV, sw: number, rect: ReturnType<typeof tileRect>) {
    this.pos.push(p[0], p[1], p[2]);
    this.col.push(c.r, c.g, c.b);
    this.uvs.push(uv[0], uv[1]);
    this.til.push(rect.col, rect.row, rect.w, rect.h);
    this.swy.push(sw);
  }

  /** Trojkat z uv i opcjonalnym kolysaniem na wierzcholek; dbl = rowniez druga strona. */
  triUv(a: V3, b: V3, c: V3, color: THREE.Color, ua: UV, ub: UV, uc: UV, sw: [number, number, number] | null = null, dbl = false) {
    const rect = tileRect(this.tileId);
    const s = sw ?? [this.sway, this.sway, this.sway];
    this.vert(a, color, ua, s[0], rect);
    this.vert(b, color, ub, s[1], rect);
    this.vert(c, color, uc, s[2], rect);
    if (dbl) {
      this.vert(a, color, ua, s[0], rect);
      this.vert(c, color, uc, s[2], rect);
      this.vert(b, color, ub, s[1], rect);
    }
  }

  quadUv(a: V3, b: V3, c: V3, d: V3, color: THREE.Color, uv: [UV, UV, UV, UV], sw: number[] | null = null, dbl = false) {
    const s = sw ?? [this.sway, this.sway, this.sway, this.sway];
    this.triUv(a, b, c, color, uv[0], uv[1], uv[2], [s[0], s[1], s[2]], dbl);
    this.triUv(a, c, d, color, uv[0], uv[2], uv[3], [s[0], s[2], s[3]], dbl);
  }

  private color(c: number) {
    return this.tmp.set(c).clone();
  }

  /** Dowolny trojkat (zagle, ptaki...), uv rozciagniete 0..1. */
  tri(a: V3, b: V3, c: V3, color: number, dbl = false) {
    this.triUv(a, b, c, this.color(color), [0, 0], [1, 0], [0.5, 1], null, dbl);
  }

  /** Dowolny czworokat (kolejnosc przeciwnie do ruchu wskazowek patrzac z zewnatrz), uv 0..1. */
  quad(a: V3, b: V3, c: V3, d: V3, color: number, dbl = false, ru = 1, rv = 1) {
    this.quadUv(a, b, c, d, this.color(color), [[0, 0], [ru, 0], [ru, rv], [0, rv]], null, dbl);
  }

  /** Pudelko o srodku (cx,cy,cz), rozmiarach (sx,sy,sz), obrocone o rotY wokol Y. */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, rotY: number, color: number, topTile?: number) {
    const c = this.color(color);
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const v: V3[] = [];
    for (const [x, y, z] of [
      [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
      [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
    ]) {
      const lx = (x * sx) / 2;
      const lz = (z * sz) / 2;
      v.push([cx + lx * cos + lz * sin, cy + (y * sy) / 2, cz - lx * sin + lz * cos]);
    }
    const sizes: Array<[number, number]> = [[sx, sy], [sx, sy], [sz, sy], [sz, sy], [sx, sz], [sx, sz]];
    BOX_FACES.forEach(([a, b, cc, d], f) => {
      if (f === 5 && this.noBottom) return;
      const [su, sv] = sizes[f];
      const U = su / this.mu;
      const V = sv / this.mv;
      const keep = this.tileId;
      if (f === 4 && topTile !== undefined) this.tileId = topTile;
      this.quadUv(v[a], v[b], v[cc], v[d], c, [[0, 0], [U, 0], [U, V], [0, V]]);
      this.tileId = keep;
    });
  }

  /** Scieta pryzma (n bokow): podstawa na y0, promien dolny rb, gorny rt (0 = ostroslup/stozek). */
  prism(cx: number, y0: number, cz: number, rb: number, rt: number, h: number, sides: number, rotY: number, color: number) {
    const c = this.color(color);
    const bottom: V3[] = [];
    const top: V3[] = [];
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2 + rotY;
      bottom.push([cx + Math.sin(a) * rb, y0, cz + Math.cos(a) * rb]);
      top.push([cx + Math.sin(a) * rt, y0 + h, cz + Math.cos(a) * rt]);
    }
    const apex: V3 = [cx, y0 + h, cz];
    const circ = (Math.PI * 2 * Math.max(rb, rt)) / this.mu;
    const V = h / this.mv;
    for (let k = 0; k < sides; k++) {
      const u0 = (k / sides) * circ;
      const u1 = ((k + 1) / sides) * circ;
      if (rt > 0) {
        this.quadUv(bottom[k], bottom[k + 1], top[k + 1], top[k], c, [[u0, 0], [u1, 0], [u1, V], [u0, V]]);
        this.triUv(apex, top[k], top[k + 1], c, [0.5, 0.5], [0, 0], [1, 0]);
      } else {
        this.triUv(bottom[k], bottom[k + 1], apex, c, [u0, 0], [u1, 0], [(u0 + u1) / 2, V]);
      }
    }
  }

  /**
   * Bryla obrotowa wokol osi Y: profil to lista [promien, wysokosc, kolor?] od dolu do gory
   * (albo w dol - orientacje scianek liczymy z kierunku). Kolor odcinka = kolor gornego pierscienia,
   * wiec dwa pierscienie na tej samej wysokosci daja ostry pas koloru.
   */
  lathe(cx: number, y0: number, cz: number, prof: ReadonlyArray<readonly [number, number, number?]>, sides: number, rotY: number, color: number) {
    const base = this.color(color);
    let yMin = Infinity;
    let yMax = -Infinity;
    for (const [, y] of prof) {
      yMin = Math.min(yMin, y);
      yMax = Math.max(yMax, y);
    }
    const span = Math.max(1e-6, yMax - yMin);
    const rings: V3[][] = prof.map(([r, y]) => {
      const ring: V3[] = [];
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2 + rotY;
        ring.push([cx + Math.sin(a) * r, y0 + y, cz + Math.cos(a) * r]);
      }
      return ring;
    });
    for (let i = 0; i < prof.length - 1; i++) {
      const [r0, h0] = prof[i];
      const [r1, h1, col1] = prof[i + 1];
      const c = col1 !== undefined ? this.color(col1) : base;
      const up = h1 >= h0;
      const s0 = this.sway * ((h0 - yMin) / span);
      const s1 = this.sway * ((h1 - yMin) / span);
      const v0 = (h0 - yMin) / this.mv;
      const v1 = (h1 - yMin) / this.mv;
      const c0 = (Math.PI * 2 * r0) / this.mu;
      const c1 = (Math.PI * 2 * r1) / this.mu;
      for (let k = 0; k < sides; k++) {
        const t0 = k / sides;
        const t1 = (k + 1) / sides;
        const a0: V3 = rings[i][k];
        const a1: V3 = rings[i][k + 1];
        const b0: V3 = rings[i + 1][k];
        const b1: V3 = rings[i + 1][k + 1];
        // dolny pierscien (lo) i gorny (hi) wedlug kierunku profilu
        const lo = up ? [a0, a1, t0 * c0, t1 * c0, v0, s0] as const : [b0, b1, t0 * c1, t1 * c1, v1, s1] as const;
        const hi = up ? [b0, b1, t0 * c1, t1 * c1, v1, s1] as const : [a0, a1, t0 * c0, t1 * c0, v0, s0] as const;
        const loR = up ? r0 : r1;
        const hiR = up ? r1 : r0;
        if (loR === 0 && hiR === 0) continue;
        const uvLo0: UV = [lo[2], lo[4]];
        const uvLo1: UV = [lo[3], lo[4]];
        const uvHi0: UV = [hi[2], hi[4]];
        const uvHi1: UV = [hi[3], hi[4]];
        if (hiR === 0) this.triUv(lo[0], lo[1], hi[0], c, uvLo0, uvLo1, uvHi0, [lo[5], lo[5], hi[5]]);
        else if (loR === 0) this.triUv(lo[0], hi[1], hi[0], c, uvLo0, uvHi1, uvHi0, [lo[5], hi[5], hi[5]]);
        else this.quadUv(lo[0], lo[1], hi[1], hi[0], c, [uvLo0, uvLo1, uvHi1, uvHi0], [lo[5], lo[5], hi[5], hi[5]]);
      }
    }
  }

  /**
   * Dach dwuspadowy: kalenica wzdluz lokalnego X, okap na wysokosci y0, kalenica y0+h.
   * Dwie polacie z kafelkiem dachu i dwa trojkatne szczyty z kafelkiem sciany.
   */
  gable(cx: number, y0: number, cz: number, w: number, d: number, h: number, rotY: number, color: number, roofTile: number, wallTile: number, wallColor?: number, over = 0.3) {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const P = (lx: number, ly: number, lz: number): V3 => [cx + lx * cos + lz * sin, y0 + ly, cz - lx * sin + lz * cos];
    const X = w / 2 + over;
    const Z0 = d / 2 + over;
    const slope = h / (d / 2);
    const ye = -slope * over;
    const rc = this.color(color);
    const keep = [this.tileId, this.mu, this.mv] as const;
    const len = Math.hypot(Z0, h - ye);
    const U = (2 * X) / this.mu;
    const V = len / this.mv;
    this.tileId = roofTile;
    this.quadUv(P(-X, ye, Z0), P(X, ye, Z0), P(X, h, 0), P(-X, h, 0), rc, [[0, 0], [U, 0], [U, V], [0, V]]);
    this.quadUv(P(X, ye, -Z0), P(-X, ye, -Z0), P(-X, h, 0), P(X, h, 0), rc, [[0, 0], [U, 0], [U, V], [0, V]]);
    this.tileId = wallTile;
    const wc = this.color(wallColor ?? color);
    const gu = d / this.mu;
    const gv = h / this.mv;
    this.triUv(P(w / 2, 0, d / 2), P(w / 2, 0, -d / 2), P(w / 2, h, 0), wc, [0, 0], [gu, 0], [gu / 2, gv]);
    this.triUv(P(-w / 2, 0, -d / 2), P(-w / 2, 0, d / 2), P(-w / 2, h, 0), wc, [0, 0], [gu, 0], [gu / 2, gv]);
    [this.tileId, this.mu, this.mv] = keep;
  }

  /** Dach jednospadowy: nizszy brzeg po stronie lokalnego -Z, wyzszy po +Z (blacha, wiata). */
  shedRoof(cx: number, y0: number, cz: number, w: number, d: number, rise: number, rotY: number, color: number) {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const P = (lx: number, ly: number, lz: number): V3 => [cx + lx * cos + lz * sin, y0 + ly, cz - lx * sin + lz * cos];
    const rc = this.color(color);
    const U = w / this.mu;
    const V = Math.hypot(d, rise) / this.mv;
    this.quadUv(P(-w / 2, 0, -d / 2), P(-w / 2, rise, d / 2), P(w / 2, rise, d / 2), P(w / 2, 0, -d / 2), rc, [[0, 0], [0, V], [U, V], [U, 0]]);
  }

  /** Luk (tunel foliowy): polowka elipsy w przekroju, rozciagnieta wzdluz lokalnego Z. */
  arch(cx: number, y0: number, cz: number, w: number, h: number, len: number, rotY: number, color: number, segs = 6) {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const P = (lx: number, ly: number, lz: number): V3 => [cx + lx * cos + lz * sin, y0 + ly, cz - lx * sin + lz * cos];
    const c = this.color(color);
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI;
      pts.push([Math.cos(a) * (w / 2), Math.sin(a) * h]);
    }
    const U = len / this.mu;
    for (let i = 0; i < segs; i++) {
      const [x0, yy0] = pts[i];
      const [x1, yy1] = pts[i + 1];
      const v0 = i / segs;
      const v1 = (i + 1) / segs;
      this.quadUv(P(x0, yy0, len / 2), P(x0, yy0, -len / 2), P(x1, yy1, -len / 2), P(x1, yy1, len / 2), c, [[0, v0], [U, v0], [U, v1], [0, v1]]);
      this.triUv(P(0, 0, len / 2), P(x0, yy0, len / 2), P(x1, yy1, len / 2), c, [0.5, 0], [v0, 0.5], [v1, 0.5]);
      this.triUv(P(0, 0, -len / 2), P(x1, yy1, -len / 2), P(x0, yy0, -len / 2), c, [0.5, 0], [v1, 0.5], [v0, 0.5]);
    }
  }

  /** Kolo z osia wzdluz lokalnego X (opony, beczki lezace), dwustronne - tanie i bez bledow orientacji. */
  wheel(cx: number, cy: number, cz: number, r: number, wd: number, rotY: number, color: number, sides = 8) {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const P = (lx: number, ly: number, lz: number): V3 => [cx + lx * cos + lz * sin, cy + ly, cz - lx * sin + lz * cos];
    const c = this.color(color);
    for (let k = 0; k < sides; k++) {
      const a0 = (k / sides) * Math.PI * 2;
      const a1 = ((k + 1) / sides) * Math.PI * 2;
      const y0 = Math.sin(a0) * r;
      const z0 = Math.cos(a0) * r;
      const y1 = Math.sin(a1) * r;
      const z1 = Math.cos(a1) * r;
      this.quadUv(P(-wd / 2, y0, z0), P(wd / 2, y0, z0), P(wd / 2, y1, z1), P(-wd / 2, y1, z1), c, [[0, 0], [1, 0], [1, 1], [0, 1]], null, true);
      this.triUv(P(-wd / 2, 0, 0), P(-wd / 2, y0, z0), P(-wd / 2, y1, z1), c, [0.5, 0.5], [0, 0], [1, 0], null, true);
      this.triUv(P(wd / 2, 0, 0), P(wd / 2, y0, z0), P(wd / 2, y1, z1), c, [0.5, 0.5], [0, 0], [1, 0], null, true);
    }
  }

  /** Pionowy panel o srodku (cx,cy,cz), skierowany lokalnym +Z; uv 0..1 (okna, drzwi, sprite'y). */
  panel(cx: number, cy: number, cz: number, w: number, h: number, rotY: number, color: number, dbl = false, ru = 1, rv = 1, swayTop = 0) {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const P = (lx: number, ly: number): V3 => [cx + lx * cos, cy + ly, cz - lx * sin];
    this.quadUv(P(-w / 2, -h / 2), P(w / 2, -h / 2), P(w / 2, h / 2), P(-w / 2, h / 2), this.color(color), [[0, 0], [ru, 0], [ru, rv], [0, rv]], [0, 0, swayTop, swayTop], dbl);
  }

  /** Panel prosty o zadanym kierunku XZ (np. odcinek plotu miedzy dwoma slupkami); dolny brzeg na y0. */
  span(x0: number, z0: number, x1: number, z1: number, y0: number, h: number, color: number, ru = 1, rv = 1, dbl = true, swayTop = 0) {
    this.quadUv([x0, y0, z0], [x1, y0, z1], [x1, y0 + h, z1], [x0, y0 + h, z0], this.color(color), [[0, 0], [ru, 0], [ru, rv], [0, rv]], [0, 0, swayTop, swayTop], dbl);
  }

  /** Plaski kwadrat leżacy (kafelek podlogi, pasy zebry, ręcznik), skierowany w gore. */
  flat(cx: number, y: number, cz: number, w: number, d: number, rotY: number, color: number, ru = 1, rv = 1) {
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const P = (lx: number, lz: number): V3 => [cx + lx * cos + lz * sin, y, cz - lx * sin + lz * cos];
    this.quadUv(P(-w / 2, -d / 2), P(-w / 2, d / 2), P(w / 2, d / 2), P(w / 2, -d / 2), this.color(color), [[0, 0], [0, rv], [ru, rv], [ru, 0]]);
  }

  build(): THREE.BufferGeometry | null {
    if (this.empty) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    g.setAttribute("aTile", new THREE.Float32BufferAttribute(this.til, 4));
    g.setAttribute("aSway", new THREE.Float32BufferAttribute(this.swy, 1));
    g.computeVertexNormals();
    return g;
  }
}
