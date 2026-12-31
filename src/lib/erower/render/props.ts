// Rysowanie obiektow z planu (layout.ts): kazdy rodzaj to funkcja, ktora dopisuje
// bryly do wspolnego MeshBuilder kawalka (jeden draw call na caly kawalek).
// Wszystko proceduralnie: pudelka, bryly obrotowe, dachy, panele z kafelkami atlasu.
import type { Track } from "../track";
import { MeshBuilder } from "./builder";
import { plant, plantForKind, type Plant } from "./nature";
import { groundHeight, pondInCell, pondLevel, waterLevel, WATER_BODIES, worldPos } from "./placement";
import type { Item, Kind } from "./layout";
import type { Animal } from "./critters";
import { SIGN_SLOT, TILE, signTileId, type SignStyle } from "./textures";

export interface SignReq {
  text: string;
  sub: string | undefined;
  style: SignStyle;
  x: number;
  y: number;
  z: number;
  rotY: number;
  w: number;
  h: number;
  offset: number;
}

export interface EmitCtx {
  track: Track;
  b: MeshBuilder;
  names: Record<string, string>;
  /** Tablice z napisami dynamicznymi (nazwy miejscowosci) - osobne meshe. */
  signs: SignReq[];
  /** Wierzcholki kominow (dym) i srodki wiatrakow (obracane lopaty). */
  chimneys: Array<[number, number, number]>;
  windmills: Array<{ x: number; y: number; z: number; rot: number }>;
  /** Zwierzeta z gotowych modeli (rysowane instancingiem, critters.ts); brak = bryly. */
  animals?: Animal[];
  /** Lista roslin z gotowych modeli; brak = modele niewczytane, rysujemy bryly. */
  plants?: Plant[];
}

const SHOP_SIGN: SignStyle = { bg: "#c8372d", fg: "#fff6d8" };

const WALLS = [0xf2e8cc, 0xe8c890, 0xc8d8e4, 0xe4c8b8, 0xf0ece0, 0xcfe0b0, 0xe8bfa0, 0xd8d4f0, 0xf6d9a8, 0xf3c6b0, 0xbfe0d0, 0xf0e2a0];
const ROOFS = [0xb5532f, 0x8c3f2e, 0x5a6270, 0x7a4a3a, 0xa86a3a, 0x3f4650, 0xc26038];
const SHEETS = [0x8a8e8a, 0x6f7a72, 0x9a5a3a, 0x4a6a8a, 0x3f6a4a];
const CAR_COLORS = [0xb82a2a, 0x2a4a9a, 0xe8e4d8, 0x2a2a2e, 0x7a7e84, 0x2f7a4a, 0xd8a82a, 0x8a3a8a];
const FOLIAGE = [0x4f8a2f, 0x5f9a35, 0x6fa83c, 0x3f7a2a, 0x58903a];

const pick = <T,>(arr: readonly T[], t: number) => arr[Math.min(arr.length - 1, Math.floor(t * arr.length))];

function hash(x: number) {
  const v = Math.sin(x * 127.1) * 43758.5453;
  return v - Math.floor(v);
}

function shadeHex(c: number, f: number) {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((c >> 8) & 255) * f));
  const bl = Math.min(255, Math.round((c & 255) * f));
  return (r << 16) | (g << 8) | bl;
}

/** Lokalny uklad obiektu: pozycja + obrot, a wszystkie wymiary podajemy w metrach "od srodka". */
export class Pad {
  readonly cos: number;
  readonly sin: number;
  constructor(readonly b: MeshBuilder, readonly x: number, readonly y: number, readonly z: number, readonly rot: number) {
    this.cos = Math.cos(rot);
    this.sin = Math.sin(rot);
  }
  px(lx: number, lz: number) {
    return this.x + lx * this.cos + lz * this.sin;
  }
  pz(lx: number, lz: number) {
    return this.z - lx * this.sin + lz * this.cos;
  }
  box(lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, color: number, top?: number) {
    this.b.box(this.px(lx, lz), this.y + ly, this.pz(lx, lz), sx, sy, sz, this.rot, color, top);
  }
  prism(lx: number, ly: number, lz: number, rb: number, rt: number, h: number, sides: number, color: number) {
    this.b.prism(this.px(lx, lz), this.y + ly, this.pz(lx, lz), rb, rt, h, sides, this.rot, color);
  }
  lathe(lx: number, ly: number, lz: number, prof: ReadonlyArray<readonly [number, number, number?]>, sides: number, color: number) {
    this.b.lathe(this.px(lx, lz), this.y + ly, this.pz(lx, lz), prof, sides, this.rot, color);
  }
  panel(lx: number, ly: number, lz: number, w: number, h: number, color: number, o: { rot?: number; dbl?: boolean; ru?: number; rv?: number; sway?: number } = {}) {
    this.b.panel(this.px(lx, lz), this.y + ly, this.pz(lx, lz), w, h, this.rot + (o.rot ?? 0), color, o.dbl ?? false, o.ru ?? 1, o.rv ?? 1, o.sway ?? 0);
  }
  gable(lx: number, ly: number, lz: number, w: number, d: number, h: number, color: number, roofTile: number, wallTile: number, wallColor?: number, over = 0.3) {
    this.b.gable(this.px(lx, lz), this.y + ly, this.pz(lx, lz), w, d, h, this.rot, color, roofTile, wallTile, wallColor, over);
  }
  shed(lx: number, ly: number, lz: number, w: number, d: number, rise: number, color: number) {
    this.b.shedRoof(this.px(lx, lz), this.y + ly, this.pz(lx, lz), w, d, rise, this.rot, color);
  }
  arch(lx: number, ly: number, lz: number, w: number, h: number, len: number, color: number) {
    this.b.arch(this.px(lx, lz), this.y + ly, this.pz(lx, lz), w, h, len, this.rot, color);
  }
  wheel(lx: number, ly: number, lz: number, r: number, wd: number, color: number, axisRot = 0, sides = 8) {
    this.b.wheel(this.px(lx, lz), this.y + ly, this.pz(lx, lz), r, wd, this.rot + axisRot, color, sides);
  }
  flat(lx: number, ly: number, lz: number, w: number, d: number, color: number, ru = 1, rv = 1) {
    this.b.flat(this.px(lx, lz), this.y + ly, this.pz(lx, lz), w, d, this.rot, color, ru, rv);
  }
  /** Czworokat o lokalnych wierzcholkach (np. pochyle oparcie lezaka). */
  quad(pts: Array<[number, number, number]>, color: number, dbl = true) {
    const v = pts.map(([lx, ly, lz]) => [this.px(lx, lz), this.y + ly, this.pz(lx, lz)] as [number, number, number]);
    this.b.quad(v[0], v[1], v[2], v[3] ?? v[2], color, dbl);
  }
  tex(id: number, mu = 4, mv = mu) {
    this.b.tex(id, mu, mv);
    return this;
  }
  /** Plot ze sztachet/siatki wzdluz lokalnej osi X na glebokosci lz, od lx0 do lx1 (z opcjonalna furtka). */
  fence(lx0: number, lx1: number, lz: number, tile: number, color: number, h = 1.1, gate?: [number, number]) {
    const len = lx1 - lx0;
    const seg = Math.max(1, Math.round(len / 2.4));
    const step = len / seg;
    this.b.tex(TILE.WHITE);
    for (let i = 0; i <= seg; i++) this.box(lx0 + i * step, h / 2, lz, 0.1, h + 0.1, 0.1, 0x8a6f4a);
    this.b.tex(tile, 1.6, h * 1.14);
    for (let i = 0; i < seg; i++) {
      const a = lx0 + i * step;
      const bb = a + step;
      if (gate && a >= gate[0] - 0.01 && bb <= gate[1] + 0.01) continue;
      this.b.span(this.px(a, lz), this.pz(a, lz), this.px(bb, lz), this.pz(bb, lz), this.y, h * 1.14, color, step / 1.6, 1, true, 0);
    }
  }
}

// ---------------------------------------------------------------- wspolne elementy

function rod(p: Pad, a: [number, number, number], bb: [number, number, number], color: number, t = 0.04) {
  // cienki kij nachylony: dwa skrzyzowane paski
  p.quad([[a[0] - t, a[1], a[2]], [a[0] + t, a[1], a[2]], [bb[0] + t, bb[1], bb[2]], [bb[0] - t, bb[1], bb[2]]], color, true);
  p.quad([[a[0], a[1], a[2] - t], [a[0], a[1], a[2] + t], [bb[0], bb[1], bb[2] + t], [bb[0], bb[1], bb[2] - t]], color, true);
}

function windowPanel(p: Pad, lx: number, ly: number, lz: number, w: number, h: number, t: number, rot = 0) {
  const tile = t < 0.2 ? TILE.WIN_LIT : t < 0.5 ? TILE.WIN_CURT : TILE.WIN_DARK;
  p.tex(tile);
  p.panel(lx, ly, lz, w, h, 0xffffff, { rot });
}

/** Rama okna (4 listwy) + parapet na scianie o normalnej lokalnego +Z (axis "z") lub +X (axis "x"). */
function windowFrame(p: Pad, axis: "z" | "x", off: number, along: number, ly: number, w: number, h: number, color = 0xf6f2e6) {
  const t = 0.07;
  const out = 0.05;
  p.tex(TILE.WHITE);
  const bx = (a: number, y: number, sa: number, sy: number) => {
    if (axis === "z") p.box(along + a, ly + y, off + out / 2, sa, sy, 0.1, color);
    else p.box(off + out / 2, ly + y, along + a, 0.1, sy, sa, color);
  };
  bx(0, h / 2, w + t * 2, t); // nadproze
  bx(0, -h / 2, w + t * 2, t); // dolna listwa
  bx(-w / 2, 0, t, h);
  bx(w / 2, 0, t, h);
  bx(0, 0, t * 0.7, h); // szprosa
  // parapet wysuniety
  if (axis === "z") p.box(along, ly - h / 2 - 0.06, off + 0.1, w + 0.3, 0.06, 0.22, 0xd8d2c4);
  else p.box(off + 0.1, ly - h / 2 - 0.06, along, 0.22, 0.06, w + 0.3, 0xd8d2c4);
}

function carBody(p: Pad, color: number, kind: number) {
  const long = kind > 0.66 ? 4.5 : 3.9;
  const cz = kind > 0.66 ? -0.1 : -0.25;
  const cl = long * 0.5;
  p.tex(TILE.WHITE);
  p.box(0, 0.62, 0, 1.75, 0.62, long, color);
  p.box(0, 1.1, cz, 1.55, 0.5, cl, color);
  p.tex(TILE.CARGLASS);
  p.panel(0, 1.1, cz + cl / 2 + 0.02, 1.4, 0.42, 0xffffff);
  p.panel(0, 1.1, cz - cl / 2 - 0.02, 1.4, 0.42, 0xffffff, { rot: Math.PI });
  p.panel(0.78, 1.1, cz, cl * 0.85, 0.42, 0xffffff, { rot: Math.PI / 2 });
  p.panel(-0.78, 1.1, cz, cl * 0.85, 0.42, 0xffffff, { rot: -Math.PI / 2 });
  p.tex(TILE.WHITE);
  // kola jako czarne klocki (tanio), swiatla jako dwa paski
  for (const sx of [-0.88, 0.88]) for (const sz of [-long * 0.32, long * 0.32]) p.box(sx, 0.3, sz, 0.22, 0.6, 0.64, 0x1c1c1e);
  p.box(0, 0.45, long / 2 + 0.03, 1.7, 0.12, 0.08, 0x2a2a2e);
  p.box(0, 0.78, long / 2 + 0.03, 1.5, 0.12, 0.05, 0xfff2b0);
  p.box(0, 0.78, -long / 2 - 0.03, 1.5, 0.12, 0.05, 0xc02020);
}

/** Samochod do ruchu (budowany osobno przez World): colorT = kolor 0..1, kind = nadwozie 0..1. */
export function buildCarGeometry(colorT: number, kind: number) {
  const b = new MeshBuilder();
  b.noBottom = true;
  carBody(new Pad(b, 0, 0, 0, 0), pick(CAR_COLORS, colorT), kind);
  return b.build()!;
}

// ---------------------------------------------------------------- roslinnosc

type Prof = ReadonlyArray<readonly [number, number, number?]>;

function crown(p: Pad, prof: Prof, sides: number, color: number, tile: number, sc: number, sway: number) {
  p.b.sway = sway;
  p.tex(tile, 3, 3);
  // trzy tony: spod cien (ciemniej, chlodniej), srodek kolor bazowy, wierzch nasloneczniony (jasniej, cieplej)
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const [, y] of prof) {
    yMin = Math.min(yMin, y);
    yMax = Math.max(yMax, y);
  }
  const span = Math.max(1e-6, yMax - yMin);
  p.lathe(
    0,
    0,
    0,
    prof.map(([r, y, c]) => [r * sc, y * sc, c ?? tone(color, (y - yMin) / span)] as const),
    sides,
    color,
  );
  p.b.sway = 0;
}

/** Ton korony wg wysokosci (0 = spod, 1 = czubek): ciemny spod, jasny i cieply wierzch. */
function tone(color: number, t: number) {
  const f = 0.68 + t * 0.55;
  const c = shadeHex(color, f);
  // wierzch lekko zolknie (swiatlo slonca), spod lekko niebieski (refleks nieba)
  const r = Math.min(255, ((c >> 16) & 255) + Math.round(t * t * 14));
  const g = (c >> 8) & 255;
  const b = Math.max(0, (c & 255) - Math.round(t * 10) + Math.round((1 - t) * 6));
  return (r << 16) | (g << 8) | b;
}

const OAK: Prof = [[0.01, 1.5], [1.7, 1.9], [2.35, 3.0], [2.1, 4.3], [1.1, 5.3], [0.01, 5.8]];
const OAK_LOBE: Prof = [[0.01, 0], [2.0, 0.3], [2.6, 1.5], [1.6, 2.9], [0.01, 3.4]];
const SPRUCE: Prof = [[0.01, 7.2], [1.0, 5.4], [0.55, 5.45], [1.6, 3.4], [0.9, 3.45], [2.1, 1.2]];
const BIRCH_CROWN: Prof = [[0.01, 2.6], [1.1, 3.1], [1.5, 4.4], [0.9, 5.7], [0.01, 6.3]];
const WILLOW: Prof = [[2.7, 0.6], [2.9, 1.8], [2.3, 3.2], [1.0, 3.9], [0.01, 4.1]];
const PINE: Prof = [[0.01, 8.4], [1.3, 8.0], [2.2, 7.0], [1.4, 6.2], [0.01, 6.3]];
const BUSH: Prof = [[0.01, 0], [0.75, 0.15], [0.95, 0.65], [0.55, 1.05], [0.01, 1.2]];

function tree(p: Pad, it: Item) {
  const sc = 0.8 + it.c * 0.7;
  const green = pick(FOLIAGE, it.a);
  switch (it.k) {
    case "oak":
      p.tex(TILE.BARK, 2, 2);
      p.prism(0, 0, 0, 0.3 * sc, 0.2 * sc, 2.4 * sc, 5, 0x5a4030);
      crown(p, OAK, 7, green, TILE.LEAF, sc, 1);
      // dwa boczne klastry liscia o innym odcieniu: korona nie jest jedna bania
      for (const [ox, oz, k] of [[1.5, 0.6, 0.5], [-1.2, -0.9, 0.42]] as const) {
        p.b.sway = 1;
        p.tex(TILE.LEAF, 3, 3);
        p.lathe(ox * sc, 2.4 * sc, oz * sc, OAK_LOBE.map(([r, y]) => [r * k * sc, y * k * sc, tone(shadeHex(green, 0.95 + it.b * 0.2), y / 3)] as const), 6, green);
        p.b.sway = 0;
      }
      break;
    case "spruce":
      p.tex(TILE.BARK, 2, 2);
      p.prism(0, 0, 0, 0.22 * sc, 0.16 * sc, 1.6 * sc, 5, 0x4d3a28);
      crown(p, SPRUCE, 6, pick([0x2f5e2c, 0x3a6d33, 0x28553a], it.a), TILE.NEEDLE, sc, 0.7);
      break;
    case "birch":
      p.tex(TILE.BIRCH, 2, 3);
      p.prism(0, 0, 0, 0.17 * sc, 0.1 * sc, 4.2 * sc, 5, 0xffffff);
      crown(p, BIRCH_CROWN, 5, pick([0x8ab84a, 0x7aa83c, 0x9ac05a], it.a), TILE.LEAF, sc, 1.3);
      break;
    case "willow":
      p.tex(TILE.BARK, 2, 2);
      p.prism(0, 0, 0, 0.4 * sc, 0.28 * sc, 2.6 * sc, 6, 0x6a5a3a);
      crown(p, WILLOW, 7, pick([0x7a9a3a, 0x88a84a, 0x6a8a38], it.a), TILE.LEAF, sc * 1.1, 1.6);
      break;
    case "pine":
      p.tex(TILE.BARK, 2, 2);
      p.prism(0, 0, 0, 0.26 * sc, 0.17 * sc, 7.6 * sc, 5, 0xa86a40);
      crown(p, PINE, 6, pick([0x2f5a2f, 0x3a6a36, 0x2a5030], it.a), TILE.NEEDLE, sc, 0.9);
      break;
    case "bush":
      crown(p, BUSH, 5, pick([0x4a7f2a, 0x5f8f30, 0x6a8a34], it.a), TILE.LEAF, 0.8 + it.c, 0.8);
      break;
    case "rock": {
      p.tex(TILE.STONE, 1.5, 1.5);
      const k = 0.6 + it.c * 1.2;
      p.lathe(0, 0, 0, [[0.01, -0.05], [0.9 * k, 0.05], [1.05 * k, 0.45 * k], [0.6 * k, 0.85 * k], [0.01, 0.95 * k]], 5, shadeHex(0xb8b4aa, 0.8 + it.a * 0.3));
      break;
    }
    default:
  }
  p.tex(TILE.WHITE);
}

function patch(p: Pad, it: Item) {
  const n = it.k === "tallgrass" ? 2 : 3;
  const tile = it.k === "flowers" ? (it.a < 0.5 ? TILE.FLOWER_A : TILE.FLOWER_B) : it.k === "sunflowers" ? TILE.SUNFLOWER : it.k === "reeds" ? TILE.REED : TILE.TALLGRASS;
  const [w, h] = it.k === "sunflowers" ? [1.5, 1.9] : it.k === "reeds" ? [1.5, 2.0] : it.k === "flowers" ? [1.5, 0.9] : [1.2, 0.8];
  p.tex(tile);
  const sway = it.k === "reeds" ? 0.8 : 0.5;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI + it.b * 2;
    p.panel(Math.sin(it.c * 9 + i) * 0.5, h / 2, Math.cos(it.c * 9 + i) * 0.5, w, h, 0xffffff, { rot: a, dbl: true, sway });
  }
  if (it.k === "sunflowers") p.panel(0.9, h / 2, 0.6, w, h, 0xffffff, { rot: 1.1, dbl: true, sway });
  p.tex(TILE.WHITE);
}

// ---------------------------------------------------------------- wies

function house(p: Pad, it: Item, ctx: EmitCtx) {
  const sc = 0.9 + it.c * 0.35;
  const w = 7.5 * sc;
  const d = 6 * sc;
  const h = 3.0 * sc;
  const rh = 2.1 * sc;
  const wall = pick(WALLS, it.a);
  const brick = it.b < 0.25;
  const roofTile = it.b > 0.55 ? TILE.CORRUG : TILE.ROOFTILE;
  const roofCol = roofTile === TILE.CORRUG ? pick(SHEETS, it.c) : pick(ROOFS, (it.a * 3) % 1);
  const wallCol = brick ? 0xf0e0d8 : wall;
  const wallTile = brick ? TILE.BRICK : TILE.PLASTER;
  p.tex(TILE.CONCRETE, 4, 2);
  p.box(0, -0.4, 0, w + 0.15, 1.3, d + 0.15, 0x8a867c);
  p.tex(wallTile, 4, 3.2);
  p.box(0, h / 2 + 0.25, 0, w, h - 0.5, d, wallCol);
  p.gable(0, h - 0.25, 0, w, d, rh, roofCol, roofTile, wallTile, wallCol, 0.6);
  // rynny pod okapem (ciemna listwa) i rury spustowe w rogach
  p.tex(TILE.WHITE);
  const gutter = shadeHex(roofCol, 0.55);
  p.box(0, h - 0.33, d / 2 + 0.62, w + 1.2, 0.09, 0.1, gutter);
  p.box(0, h - 0.33, -d / 2 - 0.62, w + 1.2, 0.09, 0.1, gutter);
  p.box(-w / 2 - 0.05, h / 2, d / 2 + 0.05, 0.08, h - 0.2, 0.08, 0xcfcac0);
  // wieniec cokolu (ciemniejszy pas przy ziemi)
  p.box(0, 0.35, 0, w + 0.06, 0.55, d + 0.06, shadeHex(wallCol, 0.8));
  // komin (z dymem)
  p.tex(TILE.BRICK, 2, 2);
  p.box(w * 0.22, h + rh * 0.62, -d * 0.18, 0.7, 2.0, 0.7, 0xe0c8b8);
  p.tex(TILE.WHITE);
  p.box(w * 0.22, h + rh * 0.62 + 1.05, -d * 0.18, 0.85, 0.12, 0.85, 0x6a6a6a);
  ctx.chimneys.push([p.px(w * 0.22, -d * 0.18), p.y + h + rh * 0.62 + 1.2, p.pz(w * 0.22, -d * 0.18)]);
  // drzwi, okna, schodek
  p.tex(TILE.DOOR);
  p.panel(-w * 0.22, 1.05 * sc, d / 2 + 0.03, 1.0 * sc, 2.1 * sc, 0xffffff);
  p.tex(TILE.CONCRETE);
  p.box(-w * 0.22, 0.1, d / 2 + 0.45, 1.5, 0.22, 0.9, 0xa8a49a);
  windowPanel(p, w * 0.2, 1.7 * sc, d / 2 + 0.03, 1.5 * sc, 1.2 * sc, it.c, 0);
  windowPanel(p, w / 2 + 0.03, 1.7 * sc, 0, 1.3 * sc, 1.2 * sc, it.b, Math.PI / 2);
  windowPanel(p, -w / 2 - 0.03, 1.7 * sc, 0, 1.3 * sc, 1.2 * sc, it.a, -Math.PI / 2);
  windowFrame(p, "z", d / 2, w * 0.2, 1.7 * sc, 1.5 * sc, 1.2 * sc);
  windowFrame(p, "x", w / 2, 0, 1.7 * sc, 1.3 * sc, 1.2 * sc);
  windowFrame(p, "x", -w / 2 - 0.05, 0, 1.7 * sc, 1.3 * sc, 1.2 * sc);
  // drugie okno z przodu i okienko na poddaszu w szczycie
  windowPanel(p, -w * 0.4, 1.7 * sc, d / 2 + 0.03, 1.0 * sc, 1.2 * sc, it.b, 0);
  windowFrame(p, "z", d / 2, -w * 0.4, 1.7 * sc, 1.0 * sc, 1.2 * sc);
  // ganek: daszek na dwoch slupkach nad drzwiami, ocieplone obramowanie drzwi
  p.tex(TILE.WHITE);
  p.box(-w * 0.22, 2.35 * sc, d / 2 + 0.55, 1.9, 0.12, 1.2, shadeHex(roofCol, 0.9));
  p.box(-w * 0.22 - 0.8, 1.15 * sc, d / 2 + 1.05, 0.1, 2.3 * sc, 0.1, 0xf2eee2);
  p.box(-w * 0.22 + 0.8, 1.15 * sc, d / 2 + 1.05, 0.1, 2.3 * sc, 0.1, 0xf2eee2);
  p.box(-w * 0.22, 1.05 * sc, d / 2 + 0.05, 1.2 * sc, 2.2 * sc, 0.08, 0xf2eee2);
  if (it.c > 0.45) {
    // okiennice przy froncie
    p.box(w * 0.2 - 1.05 * sc, 1.7 * sc, d / 2 + 0.07, 0.4, 1.2 * sc, 0.05, 0x3f6a4a);
    p.box(w * 0.2 + 1.05 * sc, 1.7 * sc, d / 2 + 0.07, 0.4, 1.2 * sc, 0.05, 0x3f6a4a);
  }
  // ogrodek: plot ze sztachet z furtka, grzadka, kwiaty, skrzynka na listy
  if (it.n !== 1) {
    const fz = d / 2 + 4.2;
    p.fence(-w / 2 - 2.5, w / 2 + 2.5, fz, TILE.PALING, 0xf0e6c8, 1.05, [-w * 0.22 - 1.2, -w * 0.22 + 1.2]);
    p.tex(TILE.PLANKS, 2, 2);
    p.box(w * 0.18, 0.1, d / 2 + 2.2, 2.6, 0.2, 1.3, 0xb89a70, TILE.POTATO);
    p.tex(TILE.FLOWER_A);
    p.panel(-w * 0.22 - 1.6, 0.4, d / 2 + 1.8, 1.2, 0.8, 0xffffff, { dbl: true, sway: 0.5 });
    p.tex(TILE.WHITE);
    p.box(w * 0.42, 0.9, fz, 0.35, 0.3, 0.45, 0x2a60c0);
  }
  p.tex(TILE.WHITE);
}

function barn(p: Pad, it: Item) {
  const w = 12;
  const d = 8;
  const h = 4.3;
  const col = pick([0x9a3a2a, 0x8a5a3a, 0xa86a4a], it.a);
  p.tex(TILE.PLANKS, 3, 3);
  p.box(0, h / 2, 0, w, h, d, col);
  p.gable(0, h, 0, w, d, 3.2, pick(SHEETS, it.b), TILE.CORRUG, TILE.PLANKS, col);
  p.tex(TILE.BARNDOOR);
  p.panel(0, 1.6, d / 2 + 0.03, 3.4, 3.2, 0xffffff);
  p.tex(TILE.WIN_DARK);
  p.panel(0, h + 1.2, d / 2 + 0.03, 0.9, 0.9, 0xffffff);
  p.tex(TILE.WHITE);
}

function haystack(p: Pad, it: Item) {
  p.tex(TILE.HAY, 2, 2);
  const k = 0.8 + it.c * 0.5;
  p.lathe(0, 0, 0, [[0.01, 0], [1.9 * k, 0.05], [2.05 * k, 0.9 * k], [1.4 * k, 2.4 * k], [0.01, 3.5 * k]], 7, pick([0xe8d070, 0xd8bc58, 0xc8a850], it.a));
  p.tex(TILE.WHITE);
  p.box(0, 3.5 * k, 0, 0.08, 0.9, 0.08, 0x6a5038);
}

function bale(p: Pad, it: Item) {
  const foil = it.a < 0.5;
  p.tex(foil ? TILE.BALE : TILE.HAY, 2, 2);
  p.prism(0, 0, 0, 0.9, 0.9, 1.2, 8, foil ? pick([0xffffff, 0xd8f0d0, 0xe8e0f0], it.b) : 0xe0c868);
  p.tex(TILE.WHITE);
}

function tractor(p: Pad, it: Item) {
  const body = pick([0xb02a1e, 0x2a5aa0, 0x2a7a3a, 0xd0a020], it.a);
  p.tex(TILE.WHITE);
  p.box(0, 0.95, 0.6, 1.0, 0.9, 2.0, body);
  p.box(0, 1.2, 1.5, 0.8, 0.5, 0.9, shadeHex(body, 0.85));
  p.box(0, 1.95, -0.5, 1.1, 1.3, 1.3, body);
  p.tex(TILE.CARGLASS);
  p.panel(0, 2.0, 0.17, 1.0, 0.9, 0xffffff);
  p.panel(0, 2.0, -1.18, 1.0, 0.9, 0xffffff, { rot: Math.PI });
  p.panel(0.56, 2.0, -0.5, 1.1, 0.9, 0xffffff, { rot: Math.PI / 2 });
  p.panel(-0.56, 2.0, -0.5, 1.1, 0.9, 0xffffff, { rot: -Math.PI / 2 });
  p.tex(TILE.WHITE);
  p.box(0, 2.7, -0.5, 1.2, 0.1, 1.4, shadeHex(body, 0.8));
  p.box(0.3, 2.0, 1.9, 0.08, 0.8, 0.08, 0x2a2a2a);
  for (const sx of [-0.85, 0.85]) {
    p.wheel(sx, 0.85, -0.5, 0.85, 0.45, 0x1c1c1e, 0, 8);
    p.wheel(sx * 0.9, 0.5, 1.5, 0.5, 0.3, 0x1c1c1e, 0, 7);
  }
}

function shrine(p: Pad) {
  p.tex(TILE.PLASTER, 2, 2);
  p.box(0, 0.5, 0, 1.1, 1.0, 1.0, 0xf0ece0);
  p.box(0, 1.55, 0, 0.9, 1.1, 0.8, 0xf0ece0);
  p.gable(0, 2.1, 0, 0.9, 0.8, 0.6, 0x7a4a3a, TILE.ROOFTILE, TILE.PLASTER, 0xf0ece0, 0.15);
  p.tex(TILE.WHITE);
  p.box(0, 3.0, 0, 0.08, 0.5, 0.08, 0xd8c040);
  p.box(0, 3.1, 0, 0.3, 0.07, 0.07, 0xd8c040);
  p.box(0, 1.5, 0.41, 0.5, 0.7, 0.05, 0x2a4a9a);
  p.box(0, 1.5, 0.43, 0.2, 0.4, 0.04, 0xe8c860);
  p.box(0.5, 0.15, 0.7, 0.3, 0.3, 0.3, 0xe03a5a);
  p.box(-0.5, 0.15, 0.7, 0.3, 0.3, 0.3, 0xf0f0e0);
  p.fence(-1.4, 1.4, 1.3, TILE.PALING, 0xf0f0e8, 0.7);
  p.tex(TILE.WHITE);
}

function busstop(p: Pad) {
  p.tex(TILE.WHITE);
  for (const sx of [-1.5, 1.5]) p.box(sx, 1.2, -0.7, 0.1, 2.4, 0.1, 0x555a60);
  p.tex(TILE.CORRUG, 2, 2);
  p.shed(0, 2.4, 0, 3.6, 1.9, 0.35, 0x6f7a72);
  p.tex(TILE.PLANKS, 2, 2);
  p.box(0, 1.0, -0.8, 3.0, 1.6, 0.08, 0x8a6a48);
  p.tex(TILE.WHITE);
  p.box(0, 0.5, -0.45, 2.4, 0.07, 0.4, 0x7a5a38);
  for (const sx of [-1.1, 1.1]) p.box(sx, 0.25, -0.45, 0.08, 0.5, 0.35, 0x555a60);
  p.box(2.4, 1.5, 0.6, 0.08, 3.0, 0.08, 0x555a60);
  p.tex(signTileId(SIGN_SLOT.PKS));
  p.panel(2.4, 3.1, 0.68, 0.9, 0.45, 0xffffff, { dbl: true });
  p.tex(TILE.WHITE);
}

function well(p: Pad) {
  p.tex(TILE.STONE, 1.5, 1.5);
  p.lathe(0, 0, 0, [[0.95, 0], [0.95, 0.95], [0.7, 0.95]], 8, 0xc8c4b8);
  p.tex(TILE.WHITE);
  for (const sx of [-0.85, 0.85]) p.box(sx, 1.6, 0, 0.12, 1.4, 0.12, 0x6a4a30);
  p.gable(0, 2.2, 0, 1.9, 1.6, 0.7, 0x7a4a3a, TILE.ROOFTILE, TILE.PLANKS, 0x8a6a48, 0.15);
  p.box(0, 1.9, 0, 0.08, 0.08, 1.2, 0x4a3a2a);
  p.box(0, 1.3, 0.25, 0.3, 0.3, 0.3, 0x5a5a5e);
}

function rack(p: Pad) {
  p.tex(TILE.WHITE);
  for (const sx of [-1.1, 1.1]) p.box(sx, 1.1, 0, 0.09, 2.2, 0.09, 0x8a4a2a);
  p.box(0, 2.1, 0, 2.3, 0.07, 0.07, 0x8a4a2a);
  p.box(0, 1.5, 0, 2.2, 0.06, 0.06, 0x8a4a2a);
  p.panel(0.3, 1.5, 0, 0.9, 0.6, 0xc03a3a, { dbl: true });
}

function bench(p: Pad) {
  p.tex(TILE.PLANKS, 2, 2);
  p.box(0, 0.5, 0, 1.6, 0.07, 0.42, 0x9a7a52);
  p.box(0, 0.85, -0.2, 1.6, 0.4, 0.06, 0x9a7a52);
  p.tex(TILE.WHITE);
  for (const sx of [-0.7, 0.7]) p.box(sx, 0.25, 0, 0.08, 0.5, 0.4, 0x4a4a4e);
}

function mailbox(p: Pad) {
  p.tex(TILE.WHITE);
  p.box(0, 0.5, 0, 0.07, 1.0, 0.07, 0x555a60);
  p.box(0, 1.1, 0, 0.35, 0.28, 0.5, 0xd8b020);
}

function cow(p: Pad) {
  p.tex(TILE.COW, 1.2, 1.2);
  p.box(0, 1.0, 0, 0.85, 0.8, 1.7, 0xffffff);
  p.box(0, 1.2, 1.1, 0.5, 0.5, 0.55, 0xffffff);
  p.tex(TILE.WHITE);
  p.box(0, 1.05, 1.4, 0.34, 0.26, 0.15, 0xe8a8a0);
  for (const sx of [-0.28, 0.28]) {
    p.box(sx, 0.4, 0.6, 0.14, 0.8, 0.14, 0x3a3836);
    p.box(sx, 0.4, -0.6, 0.14, 0.8, 0.14, 0x3a3836);
    p.box(sx * 1.5, 1.45, 1.1, 0.12, 0.12, 0.12, 0xe8e0d0);
  }
  p.box(0, 1.0, -0.95, 0.08, 0.7, 0.08, 0x2a2826);
}

function hen(p: Pad, it: Item) {
  const c = it.a < 0.5 ? 0xf2f0e8 : 0x8a4a2a;
  p.tex(TILE.WHITE);
  p.box(0, 0.22, 0, 0.22, 0.22, 0.34, c);
  p.box(0, 0.4, 0.2, 0.12, 0.2, 0.12, c);
  p.box(0, 0.5, 0.2, 0.04, 0.06, 0.1, 0xd03030);
  p.box(0, 0.38, 0.28, 0.04, 0.04, 0.08, 0xe8b020);
  p.box(0, 0.08, 0, 0.04, 0.16, 0.04, 0xd8a020);
}

function scarecrow(p: Pad) {
  p.tex(TILE.WHITE);
  p.box(0, 1.0, 0, 0.06, 2.0, 0.06, 0x6a4a30);
  p.box(0, 1.6, 0, 1.5, 0.06, 0.06, 0x6a4a30);
  p.box(0, 1.5, 0, 0.5, 0.7, 0.25, 0x3a5a8a);
  p.box(0, 2.0, 0, 0.3, 0.3, 0.3, 0xe8d0a0);
  p.box(0, 2.22, 0, 0.55, 0.05, 0.55, 0x6a5a2a);
  p.box(0, 2.35, 0, 0.3, 0.22, 0.3, 0x6a5a2a);
}

function hedge(p: Pad, it: Item) {
  // zywoplot: dlugi pas krzakow prostopadle do drogi (miedza), kolysze sie lekko
  const len = Math.max(4, it.n) * 3;
  p.b.sway = 0.35;
  p.tex(TILE.HEDGE, 2, 2);
  p.box(0, 0.55, 0, len, 1.1, 1.1, 0xffffff);
  p.b.sway = 0;
  p.tex(TILE.WHITE);
}

function crop(p: Pad, it: Item, ctx: EmitCtx) {
  // rzedy lodyg wzdluz drogi: trzy pasy po 24 m (odcinki 4 m podazaja za zakretami)
  const t = ctx.track;
  const rape = it.n === 1;
  p.b.tex(rape ? TILE.RAPE_CARD : TILE.WHEAT_CARD, 1.4, 1);
  for (let row = 0; row < 3; row++) {
    const l = it.l + Math.sign(it.l) * row * 2.4;
    for (let i = 0; i < 6; i++) {
      const s0 = it.s - 12 + i * 4;
      const s1 = s0 + 4;
      const a = worldPos(t, s0, l);
      const b = worldPos(t, s1, l);
      const y = (groundHeight(t, s0, l) + groundHeight(t, s1, l)) / 2;
      p.b.span(a.x, a.z, b.x, b.z, y, rape ? 1.1 : 0.95, rape ? 0xffffff : 0xfff4d8, 2.8, 1, true, 0.6);
    }
  }
  p.b.tex(TILE.WHITE);
}

// ---------------------------------------------------------------- miasto

function block(p: Pad, it: Item) {
  const floors = Math.max(3, it.n);
  const w = 16;
  const d = 11;
  const h = floors * 3;
  const wall = pick([0xd8d2c0, 0xc8c2b0, 0xe0d6bc, 0xb8c0c0, 0xd4b8a0, 0xc0cca8], it.a);
  p.tex(TILE.CONCRETE, 4, 3);
  p.box(0, -0.5, 0, w + 0.1, 1.6, d + 0.1, 0x8a867c);
  p.tex(TILE.PANEL, 8, 3);
  p.box(0, h / 2 + 0.3, 0, w, h - 0.6, d, wall);
  p.tex(TILE.ROOF_FLAT, 4, 4);
  p.box(0, h + 0.15, 0, w + 0.4, 0.3, d + 0.4, 0xa0a0a2, TILE.ROOF_FLAT);
  p.tex(TILE.WHITE);
  p.box(-4, h + 0.9, 0, 3.2, 1.2, 3.2, shadeHex(wall, 0.85));
  p.box(5, h + 1.4, 1, 0.08, 2.2, 0.08, 0x555a60);
  for (let f = 0; f < floors; f++) {
    const y = f * 3 + 1.9;
    for (const lx of [-5.5, -1.8, 1.8, 5.5]) {
      if (f === 0 && lx > -2 && lx < 2) continue;
      windowPanel(p, lx, y, d / 2 + 0.03, 1.6, 1.3, hash(it.a * 97 + f * 7.1 + lx * 1.3), 0);
    }
    for (const lz of [-2.5, 2.5]) {
      windowPanel(p, w / 2 + 0.03, y, lz, 1.5, 1.3, hash(it.b * 53 + f + lz), Math.PI / 2);
      windowPanel(p, -w / 2 - 0.03, y, lz, 1.5, 1.3, hash(it.c * 71 + f - lz), -Math.PI / 2);
    }
  }
  p.tex(TILE.DOOR);
  p.panel(0, 1.2, d / 2 + 0.03, 1.4, 2.2, 0xffffff);
  p.tex(TILE.WHITE);
  p.box(0, 2.5, d / 2 + 0.6, 2.2, 0.12, 1.2, 0x7a7a7e);
  if (it.c > 0.5) for (let f = 1; f < floors; f += 2) for (const lx of [-3.6, 3.6]) p.box(lx, f * 3 + 1.0, d / 2 + 0.45, 3.2, 0.14, 0.9, 0xa8a49a);
}

function shop(p: Pad, it: Item) {
  const floors = it.b < 0.4 ? 2 : 1;
  const w = 10;
  const d = 8;
  const h = 3.6 + (floors - 1) * 3;
  const wall = pick([0xe8dcc0, 0xd8c8a8, 0xc8d0c0, 0xe0c0a8], it.a);
  const brick = it.c > 0.55;
  p.tex(TILE.CONCRETE, 4, 3);
  p.box(0, -0.5, 0, w + 0.1, 1.5, d + 0.1, 0x8a867c);
  p.tex(brick ? TILE.BRICK : TILE.PLASTER, 4, 3.2);
  p.box(0, h / 2 + 0.3, 0, w, h - 0.6, d, brick ? 0xf0dcd0 : wall);
  p.tex(TILE.ROOF_FLAT, 4, 4);
  p.box(0, h + 0.2, 0, w + 0.4, 0.4, d + 0.4, 0x9a9a9c, TILE.ROOF_FLAT);
  p.tex(TILE.SHOPWIN);
  p.panel(-2.2, 1.35, d / 2 + 0.03, 4.0, 2.2, 0xffffff);
  p.tex(TILE.DOOR);
  p.panel(2.6, 1.15, d / 2 + 0.03, 1.5, 2.2, 0xffffff);
  p.tex(signTileId(it.n % 10));
  p.panel(0, 3.05, d / 2 + 0.1, 5.2, 0.9, 0xffffff);
  p.tex(it.a < 0.5 ? TILE.STRIPE_R : TILE.STRIPE_B, 1.6, 1.6);
  p.shed(-2.2, 2.55, d / 2 + 0.6, 4.2, 1.2, -0.3, 0xffffff);
  for (let f = 1; f < floors; f++) for (const lx of [-3.5, 0, 3.5]) windowPanel(p, lx, 3.6 + (f - 1) * 3 + 1.2, d / 2 + 0.03, 1.5, 1.3, hash(it.a * 31 + lx), 0);
  p.tex(TILE.WHITE);
}

function kiosk(p: Pad, it: Item) {
  const col = pick([0x3a7a5a, 0xc04a3a, 0x3a5a9a, 0xd8a020], it.a);
  p.tex(TILE.PLANKS, 2, 2);
  p.box(0, 1.15, 0, 2.8, 2.3, 2.2, col);
  p.tex(TILE.SHOPWIN);
  p.panel(0, 1.3, 1.13, 2.0, 1.0, 0xffffff);
  p.tex(TILE.STRIPE_R, 1.6, 1.6);
  p.shed(0, 2.1, 1.3, 3.2, 1.0, -0.3, 0xffffff);
  p.tex(signTileId(it.n));
  p.panel(0, 2.65, 1.14, 2.4, 0.6, 0xffffff);
  p.tex(TILE.WHITE);
  p.box(0, 2.4, 0, 3.0, 0.2, 2.4, 0x5a5a5c);
}

function vegstand(p: Pad, it: Item) {
  p.tex(TILE.WHITE);
  for (const sx of [-1.6, 1.6]) for (const sz of [-0.8, 0.8]) p.box(sx, 1.2, sz, 0.08, 2.4, 0.08, 0x6a4a30);
  p.tex(it.a < 0.5 ? TILE.STRIPE_R : TILE.STRIPE_B, 1.6, 1.6);
  p.shed(0, 2.4, 0, 3.8, 2.2, 0.3, 0xffffff);
  p.tex(signTileId(SIGN_SLOT.VEG));
  p.panel(0, 2.1, 1.05, 2.0, 0.5, 0xffffff);
  p.tex(TILE.PLANKS, 2, 2);
  for (let i = 0; i < 4; i++) p.box(-1.2 + i * 0.8, 0.45, 0.1, 0.7, 0.4, 0.8, 0xa07a50, TILE.POTATO);
  p.tex(TILE.WHITE);
  for (let i = 0; i < 4; i++) p.box(-1.2 + i * 0.8, 0.7, 0.1, 0.5, 0.12, 0.6, pick([0xd8402e, 0xe8a020, 0x5a9a2e, 0xc8b020], (i * 0.25 + it.b) % 1));
}

function petrol(p: Pad) {
  p.tex(TILE.CONCRETE, 4, 4);
  p.flat(0, 0.03, 1.5, 17, 12, 0xb0aea6, 4, 3);
  p.tex(TILE.WHITE);
  for (const sx of [-5, 5]) for (const sz of [-1.5, 3.5]) p.box(sx, 2.2, sz, 0.3, 4.4, 0.3, 0xe8e8e0);
  p.box(0, 4.55, 1, 13, 0.5, 8.4, 0xe8e8e0);
  p.box(0, 4.5, 1, 13.1, 0.22, 8.5, 0x1d4f8c);
  for (const sx of [-2.5, 2.5]) {
    p.box(sx, 0.9, 1, 0.7, 1.8, 0.5, 0xd8d8d2);
    p.box(sx, 1.5, 1, 0.72, 0.6, 0.52, 0x1d4f8c);
  }
  p.tex(TILE.PLASTER, 4, 3);
  p.box(0, 1.6, -6, 8, 3.2, 4, 0xe8e0d0);
  p.tex(TILE.SHOPWIN);
  p.panel(-1.5, 1.4, -3.97, 3.5, 1.8, 0xffffff);
  p.tex(TILE.WHITE);
  p.box(0, 3.4, -6, 8.4, 0.4, 4.4, 0x1d4f8c);
  p.box(-9, 3.5, 4, 0.25, 7.0, 0.25, 0x555a60);
  p.tex(signTileId(SIGN_SLOT.PETROL));
  p.panel(-9, 7.2, 4.15, 3.2, 1.6, 0xffffff, { dbl: true });
  p.tex(TILE.WHITE);
}

function church(p: Pad) {
  p.tex(TILE.PLASTER, 4, 4);
  p.box(0, 3.5, 0, 8, 7, 14, 0xf4efe0);
  p.gable(0, 7, 0, 8, 14, 3.4, 0x5a4a44, TILE.ROOFTILE, TILE.PLASTER, 0xf4efe0, 0.4);
  p.tex(TILE.PLASTER, 4, 4);
  p.box(0, 6.5, 8.2, 4.6, 13, 4.6, 0xf0ead8);
  p.tex(TILE.WHITE);
  p.box(0, 13.15, 8.2, 5.0, 0.3, 5.0, 0x5a5a5e);
  p.lathe(0, 13.3, 8.2, [[2.4, 0], [2.2, 0.2], [0.01, 6.5]], 4, 0x4a8a6a);
  p.box(0, 20.3, 8.2, 0.1, 1.2, 0.1, 0xd8c040);
  p.box(0, 20.6, 8.2, 0.6, 0.1, 0.1, 0xd8c040);
  p.tex(TILE.CHURCHWIN);
  for (const lz of [-4.5, -0.5, 3.5]) {
    p.panel(4.03, 3.8, lz, 1.2, 3.2, 0xffffff, { rot: Math.PI / 2 });
    p.panel(-4.03, 3.8, lz, 1.2, 3.2, 0xffffff, { rot: -Math.PI / 2 });
  }
  p.panel(0, 9.5, 10.53, 1.4, 2.6, 0xffffff);
  p.tex(TILE.DOOR);
  p.panel(0, 1.6, 10.53, 2.2, 3.2, 0xffffff);
  p.tex(TILE.COBBLE, 2, 2);
  p.flat(0, 0.04, 14, 12, 8, 0xffffff, 6, 4);
  p.tex(TILE.WHITE);
}

function billboard(p: Pad, it: Item) {
  p.tex(TILE.WHITE);
  for (const sx of [-2.2, 2.2]) p.box(sx, 2.0, -0.2, 0.2, 4.0, 0.2, 0x5a5a5e);
  p.box(0, 4.0, -0.1, 6.6, 3.4, 0.2, 0x3a3a3e);
  p.tex(signTileId(it.n));
  p.panel(0, 4.0, 0.03, 6.2, 3.0, 0xffffff);
  p.tex(TILE.WHITE);
}

function trafficSign(p: Pad, it: Item) {
  const tile = [TILE.SIGN_WARN, TILE.SIGN_SPEED, TILE.SIGN_STOP, TILE.SIGN_PARK][it.n % 4];
  p.tex(TILE.WHITE);
  p.box(0, 1.2, 0, 0.07, 2.4, 0.07, 0x6a6e74);
  p.tex(tile);
  p.panel(0, 2.55, 0.06, 0.8, 0.8, 0xffffff);
  p.tex(TILE.WHITE);
}

function lamp(p: Pad) {
  p.tex(TILE.WHITE);
  p.box(0, 2.6, 0, 0.13, 5.2, 0.13, 0x4a4e54);
  p.box(0, 5.15, 0.55, 0.1, 0.1, 1.2, 0x4a4e54);
  p.box(0, 5.05, 1.1, 0.35, 0.14, 0.6, 0xfff0b8);
}

function warehouse(p: Pad, it: Item) {
  const col = pick([0x9aa8b0, 0x8a9a8a, 0xb0a890], it.a);
  p.tex(TILE.CORRUG, 3, 3);
  p.box(0, 3.0, 0, 18, 6, 12, col);
  p.gable(0, 6, 0, 18, 12, 1.6, 0x8a8e8a, TILE.CORRUG, TILE.CORRUG, col, 0.3);
  p.tex(TILE.GATE);
  for (const lx of [-4.5, 4.5]) p.panel(lx, 1.8, 6.03, 3.6, 3.6, 0xffffff);
  p.tex(TILE.WHITE);
  p.box(-8.2, 1.1, 8.0, 1.2, 1.4, 1.2, 0x7a7a7e);
}

// ---------------------------------------------------------------- dzialki

function plot(p: Pad, it: Item, ctx: EmitCtx) {
  // plot z sztachet od drogi z otwarta bramka, boki i tyl z siatki na slupkach
  const t = ctx.track;
  const side = Math.sign(it.l) || 1;
  const front = 1.8 + 3.2;
  const depth = 21;
  const q = (ds: number, dl: number) => ({
    pos: worldPos(t, it.s + ds, side * (front + dl)),
    y: groundHeight(t, it.s + ds, side * (front + dl)),
  });
  const b = ctx.b;
  const gateA = 10.8;
  const gateB = 15.2;
  const n = 11;
  const st = 26 / n;
  b.tex(TILE.WHITE);
  for (let i = 0; i <= n; i++) {
    const a = q(i * st, 0);
    b.box(a.pos.x, a.y + 0.6, a.pos.z, 0.11, 1.2, 0.11, 0, 0x8a6f4a);
  }
  b.tex(TILE.PALING, 1.6, 1.25);
  for (let i = 0; i < n; i++) {
    const x0 = i * st;
    const x1 = x0 + st;
    if (x0 >= gateA - 0.01 && x1 <= gateB + 0.01) continue;
    const a = q(x0, 0);
    const c = q(x1, 0);
    b.span(a.pos.x, a.pos.z, c.pos.x, c.pos.z, (a.y + c.y) / 2, 1.25, 0xf0e6c8, st / 1.6, 1, true, 0);
  }
  const g0 = q(gateA, 0);
  b.panel(g0.pos.x, g0.y + 0.6, g0.pos.z, 1.9, 1.2, p.rot + Math.PI / 2 - side * 0.5, 0xd8c8a0, true);
  const sideRun = (ds: number) => {
    const m = 8;
    b.tex(TILE.WHITE);
    for (let i = 0; i <= m; i++) {
      const a = q(ds, i * (depth / m));
      b.box(a.pos.x, a.y + 0.75, a.pos.z, 0.09, 1.5, 0.09, 0, 0x6a6e74);
    }
    b.tex(TILE.MESH, 2.4, 1.4);
    for (let i = 0; i < m; i++) {
      const a = q(ds, i * (depth / m));
      const c = q(ds, (i + 1) * (depth / m));
      b.span(a.pos.x, a.pos.z, c.pos.x, c.pos.z, (a.y + c.y) / 2, 1.5, 0xc8ced4, depth / m / 2.4, 1, true, 0);
    }
  };
  sideRun(0);
  sideRun(26);
  b.tex(TILE.MESH, 2.4, 1.4);
  for (let i = 0; i < 10; i++) {
    const a = q(i * 2.6, depth);
    const c = q((i + 1) * 2.6, depth);
    b.span(a.pos.x, a.pos.z, c.pos.x, c.pos.z, (a.y + c.y) / 2, 1.5, 0xc8ced4, 1.08, 1, true, 0);
  }
  b.tex(TILE.WHITE);
}

function gazebo(p: Pad, it: Item) {
  const wall = pick([0x7aa08a, 0xc9a465, 0x7aa0b8, 0xe0d6bf, 0xb0583e], it.a);
  p.tex(TILE.PLANKS, 2.5, 2.5);
  p.box(0, 1.15, 0, 3.2, 2.3, 2.8, wall);
  p.gable(0, 2.3, 0, 3.2, 2.8, 1.0, pick(SHEETS, it.b), TILE.CORRUG, TILE.PLANKS, wall, 0.3);
  p.tex(TILE.DOOR);
  p.panel(-0.7, 0.95, 1.43, 0.85, 1.9, 0xffffff);
  p.tex(TILE.WIN_CURT);
  p.panel(0.85, 1.4, 1.43, 0.8, 0.7, 0xffffff);
  p.tex(TILE.PLANKS, 2, 2);
  p.box(0.1, 0.12, 2.1, 2.6, 0.2, 1.0, 0x9a7a52);
  p.tex(TILE.WHITE);
  p.box(1.3, 2.9, -0.8, 0.28, 0.8, 0.28, 0x8a8a8a);
}

function tunnel(p: Pad) {
  p.tex(TILE.GREENHOUSE, 3, 3);
  p.arch(0, 0, 0, 3.0, 1.7, 7, 0xffffff);
  p.tex(TILE.WHITE);
  for (const sz of [-3.5, 3.5]) p.box(0, 0.5, sz, 0.1, 1.0, 0.1, 0xe8e8e0);
  p.box(0, 0.05, 0, 0.6, 0.1, 7, 0x4a3320);
}

function bed(p: Pad, it: Item) {
  p.tex(TILE.PLANKS, 2, 2);
  p.box(0, 0.16, 0, 3.4, 0.32, 1.5, 0xb89a70, TILE.POTATO);
  p.tex(TILE.WHITE);
  if (it.a < 0.5) {
    for (const sx of [-1.1, 0, 1.1]) {
      p.box(sx, 0.8, 0, 0.05, 1.2, 0.05, 0x8a6a40);
      p.box(sx, 0.7, 0, 0.35, 0.3, 0.35, 0x4a8a3a);
    }
  }
}

function compost(p: Pad) {
  p.tex(TILE.PLANKS, 2, 2);
  p.box(0, 0.45, 0.55, 1.4, 0.9, 0.08, 0xa88a60);
  p.box(0.65, 0.45, 0, 0.08, 0.9, 1.1, 0xa88a60);
  p.box(-0.65, 0.45, 0, 0.08, 0.9, 1.1, 0xa88a60);
  p.tex(TILE.SOIL, 2, 2);
  p.box(0, 0.4, 0, 1.2, 0.75, 1.0, 0x8a7a60, TILE.SOIL);
  p.tex(TILE.WHITE);
}

function barrel(p: Pad, it: Item) {
  const col = pick([0x2f5f9a, 0x2f7a4a, 0x8a2a2a], it.a);
  p.tex(TILE.WHITE);
  p.lathe(0, 0, 0, [[0.38, 0], [0.45, 0.35], [0.45, 0.65], [0.38, 1.0], [0.01, 1.0]], 7, col);
  p.box(0.35, 0.9, 0, 0.1, 0.1, 0.5, 0x3a3a3e);
}

function deckchair(p: Pad, it: Item) {
  p.tex(it.a < 0.5 ? TILE.STRIPE_R : TILE.STRIPE_B, 1.2, 1.2);
  p.quad([[-0.3, 0.35, 0.3], [0.3, 0.35, 0.3], [0.3, 0.3, -0.3], [-0.3, 0.3, -0.3]], 0xffffff, true);
  p.quad([[-0.3, 0.3, -0.3], [0.3, 0.3, -0.3], [0.3, 0.85, -0.7], [-0.3, 0.85, -0.7]], 0xffffff, true);
  p.tex(TILE.WHITE);
  for (const sx of [-0.3, 0.3]) p.box(sx, 0.17, 0, 0.05, 0.34, 0.5, 0x8a6a40);
}

function wheelbarrow(p: Pad) {
  p.tex(TILE.WHITE);
  p.box(0, 0.45, 0, 0.6, 0.28, 0.8, 0x2e7d4a);
  p.wheel(0, 0.25, 0.55, 0.25, 0.08, 0x1c1c1e, 0, 7);
  p.box(-0.25, 0.4, -0.7, 0.05, 0.05, 0.9, 0x8a6a40);
  p.box(0.25, 0.4, -0.7, 0.05, 0.05, 0.9, 0x8a6a40);
  for (const sx of [-0.25, 0.25]) p.box(sx, 0.15, -0.9, 0.05, 0.3, 0.05, 0x8a6a40);
}

function ladder(p: Pad) {
  p.tex(TILE.WHITE);
  for (const sx of [-0.25, 0.25]) p.box(sx, 1.3, 0, 0.05, 2.6, 0.05, 0x9a7a50);
  for (let i = 0; i < 7; i++) p.box(0, 0.3 + i * 0.35, 0, 0.5, 0.04, 0.05, 0x9a7a50);
}

function laundry(p: Pad, it: Item) {
  p.tex(TILE.WHITE);
  for (const sx of [-2.2, 2.2]) p.box(sx, 1.1, 0, 0.08, 2.2, 0.08, 0x6a6e74);
  p.box(0, 2.0, 0, 4.4, 0.02, 0.02, 0xe8e8e8);
  p.tex(TILE.LAUNDRY);
  for (let i = 0; i < 5; i++) {
    const col = pick([0xe8e8e8, 0xd8402e, 0x3a6ab0, 0xe8c030, 0x5aa03e, 0xe86a9a], (it.a * 7 + i * 0.37) % 1);
    p.panel(-1.8 + i * 0.9, 1.55, 0, 0.5 + hash(i + it.b * 9) * 0.35, 0.8, col, { dbl: true, sway: 0.4 });
  }
  p.tex(TILE.WHITE);
}

function gnome(p: Pad) {
  p.tex(TILE.WHITE);
  p.lathe(0, 0, 0, [[0.1, 0], [0.13, 0.12], [0.1, 0.28]], 5, 0x2a5aa0);
  p.box(0, 0.33, 0, 0.14, 0.12, 0.14, 0xe8b898);
  p.box(0, 0.26, 0.05, 0.14, 0.14, 0.05, 0xf4f0e8);
  p.lathe(0, 0.38, 0, [[0.1, 0], [0.01, 0.28]], 5, 0xd02a2a);
}

function fruitTree(p: Pad, it: Item) {
  p.tex(TILE.BARK, 2, 2);
  p.prism(0, 0, 0, 0.18, 0.12, 1.5, 5, 0x4d3a28);
  crown(p, OAK, 6, it.a < 0.5 ? 0x6fa53c : 0x5a8f35, TILE.LEAF, 0.55, 1);
  p.tex(TILE.WHITE);
  for (let i = 0; i < 4; i++) p.box(Math.sin(i * 1.6 + it.b * 6) * 0.9, 2.2 + (i % 2) * 0.4, Math.cos(i * 1.6 + it.b * 6) * 0.9, 0.12, 0.12, 0.12, 0xd8402e);
}

// ---------------------------------------------------------------- punkty kontrolne, woda, plaza

function sklep(p: Pad, ctx: EmitCtx) {
  const name = ctx.names.sklep ?? "Sklep";
  p.tex(TILE.CONCRETE, 4, 4);
  p.box(0, -0.5, 0, 11.1, 1.5, 7.6, 0x8a867c);
  p.tex(TILE.BRICK, 4, 3.2);
  p.box(0, 2.1, 0, 11, 4.2, 7.5, 0xf0dcc8);
  p.tex(TILE.ROOF_FLAT, 4, 4);
  p.box(0, 4.4, 0, 11.8, 0.4, 8.3, 0x8a8a8c, TILE.ROOF_FLAT);
  p.tex(TILE.DOOR);
  p.panel(-3.2, 1.15, 3.78, 1.7, 2.3, 0xffffff);
  p.tex(TILE.SHOPWIN);
  p.panel(1.6, 1.4, 3.78, 4.6, 2.2, 0xffffff);
  p.tex(TILE.STRIPE_R, 1.6, 1.6);
  p.shed(0.5, 2.7, 4.5, 8.4, 1.6, -0.4, 0xffffff);
  p.tex(TILE.WHITE);
  ctx.signs.push({ text: name.toUpperCase(), sub: "24h", style: SHOP_SIGN, x: p.px(0, 3.9), y: p.y + 3.75, z: p.pz(0, 3.9), rotY: p.rot, w: 5.6, h: 1.3, offset: 0.05 });
  p.tex(TILE.COBBLE, 2, 2);
  p.flat(0, 0.03, 7.4, 11, 5.5, 0xffffff, 5, 2.7);
  p.tex(TILE.WHITE);
  for (let i = 0; i < 5; i++) p.wheel(-4.5 + i * 0.55, 0.32, 5.8, 0.32, 0.05, 0x2a2a2e, Math.PI / 2, 7);
  p.box(-3.3, 0.5, 5.8, 2.9, 0.05, 0.05, 0x555a60);
  p.tex(TILE.PLANKS, 2, 2);
  for (let i = 0; i < 3; i++) p.box(3.2 + i * 0.7, 0.3, 4.6, 0.6, 0.55, 0.5, pick([0xc8a060, 0xa88050, 0xb8905a], i / 3), TILE.POTATO);
  p.tex(TILE.WHITE);
  p.box(4.8, 0.55, 5.6, 0.7, 1.1, 0.7, 0x4a4e54);
  p.box(0, 0.45, 8.0, 1.0, 0.06, 1.0, 0xe8e8e8);
  p.box(0, 0.22, 8.0, 0.1, 0.44, 0.1, 0x6a6e74);
  p.lathe(0, 1.2, 8.0, [[0.01, 1.3], [1.5, 0.85]], 8, 0xe8e0c0);
}

function windmill(p: Pad, ctx: EmitCtx) {
  p.tex(TILE.PLASTER, 4, 4);
  p.prism(0, -0.2, 0, 3.6, 2.1, 12.2, 8, 0xece2d0);
  p.tex(TILE.WHITE);
  p.lathe(0, 12, 0, [[2.5, 0], [2.7, 0.3], [0.01, 3.2]], 8, 0x4a3b34);
  p.tex(TILE.DOOR);
  p.panel(0, 1.0, 3.5, 1.2, 2.0, 0xffffff);
  p.tex(TILE.WIN_DARK);
  p.panel(0, 6.0, 2.9, 0.9, 0.9, 0xffffff);
  p.tex(TILE.WHITE);
  p.box(0, 0.1, 5.2, 3, 0.2, 3, 0xa8a49a);
  ctx.windmills.push({ x: p.px(0, 2.6), y: p.y + 11.2, z: p.pz(0, 2.6), rot: p.rot });
}

function lighthouse(p: Pad) {
  const R = 0xc83a2a;
  const W = 0xf4f0e4;
  const prof: Array<[number, number, number]> = [];
  let y = 0;
  const rAt = (yy: number) => 3.6 - (1.5 * yy) / 26;
  for (let band = 0; band < 7; band++) {
    const c = band % 2 ? W : R;
    prof.push([rAt(y), y + (band === 0 ? 0 : 0.001), c]);
    y += band === 0 ? 5 : 3.5;
    prof.push([rAt(y), y, c]);
  }
  p.tex(TILE.WHITE);
  p.lathe(0, 0, 0, [[3.7, -0.3, W], ...prof], 10, 0xffffff);
  p.lathe(0, y, 0, [[2.1, 0, 0x5a5a5e], [2.9, 0.15, 0x5a5a5e], [2.9, 0.5, 0x5a5a5e], [2.3, 0.55, 0x5a5a5e]], 10, 0x5a5a5e);
  p.lathe(0, y + 0.5, 0, [[1.5, 0, 0xfff0b0], [1.5, 2.6, 0xfff0b0]], 10, 0xfff0b0);
  p.lathe(0, y + 3.1, 0, [[2.1, 0, R], [0.01, 2.2, R]], 10, R);
  p.box(0, y + 5.5, 0, 0.1, 0.9, 0.1, 0x3a3a3e);
}

function windbreak(p: Pad, it: Item) {
  p.tex(TILE.WHITE);
  for (const sx of [-2, -0.7, 0.7, 2]) p.box(sx, 0.55, 0, 0.06, 1.1, 0.06, 0x8a6a40);
  p.tex(it.a < 0.5 ? TILE.STRIPE_R : TILE.STRIPE_B, 0.8, 1);
  p.panel(0, 0.6, 0, 4.2, 1.0, 0xffffff, { dbl: true, ru: 5, sway: 0.15 });
  p.tex(TILE.WHITE);
}

function umbrella(p: Pad, it: Item) {
  p.tex(TILE.WHITE);
  p.box(0, 1.05, 0, 0.05, 2.1, 0.05, 0xe8e8e0);
  p.tex(it.a < 0.5 ? TILE.STRIPE_R : TILE.STRIPE_B, 1.5, 1.5);
  p.lathe(0, 0, 0, [[0.01, 2.4], [1.7, 1.95]], 8, 0xffffff);
  p.tex(TILE.WHITE);
}

function towel(p: Pad, it: Item) {
  p.tex(TILE.STRIPE_B, 0.6, 0.6);
  p.flat(0, 0.05, 0, 0.8, 1.7, pick([0xe8554a, 0x4a90e8, 0xf0c030, 0x6ac06a, 0xe86aa8], it.a), 1.5, 3);
  p.tex(TILE.WHITE);
}

function sandcastle(p: Pad) {
  p.tex(TILE.SAND, 1, 1);
  p.lathe(0, 0, 0, [[0.9, 0], [0.8, 0.5], [0.7, 0.5], [0.01, 0.55]], 7, 0xe0cc92);
  for (const [lx, lz] of [[-0.6, 0.3], [0.5, -0.4], [0.3, 0.6]] as const) p.lathe(lx, 0.1, lz, [[0.25, 0], [0.2, 0.6], [0.01, 0.8]], 6, 0xd8c486);
  p.tex(TILE.WHITE);
}

function sailboat(p: Pad, it: Item, ctx: EmitCtx) {
  const wl = waterLevel(ctx.track, WATER_BODIES[1]);
  const q = new Pad(p.b, p.x, wl - 0.1, p.z, p.rot + it.a * 3);
  q.tex(TILE.WHITE);
  q.box(0, 0.35, 0, 1.6, 0.7, 5.2, 0xf4f0e4);
  q.box(0, 0.72, 0, 1.2, 0.06, 4.6, 0x8a5a3a);
  q.box(0, 4.0, 0.2, 0.1, 7.6, 0.1, 0xd8d8d0);
  q.tex(TILE.SAIL, 2, 2);
  q.quad([[0, 7.3, 0.2], [0, 1.2, 0.2], [0, 1.2, 2.6], [0, 1.2, 2.6]], pick([0xffffff, 0xf8e8d0, 0xe0e8f8], it.b), true);
  q.quad([[0, 7.0, 0.1], [0, 1.2, 0.1], [0, 1.2, -2.0], [0, 1.2, -2.0]], pick([0xffffff, 0xf8d0d0, 0xd0e0f8], it.c), true);
  q.tex(TILE.WHITE);
}

function pierEmit(p: Pad, _it: Item, ctx: EmitCtx) {
  const wl = waterLevel(ctx.track, WATER_BODIES[0]);
  const q = new Pad(p.b, p.x, wl, p.z, p.rot); // lokalne X = w poprzek drogi (w strone wody)
  q.tex(TILE.PLANKS, 1.6, 2.4);
  q.box(0, 0.4, 0, 22, 0.16, 2.2, 0xd0b088);
  q.tex(TILE.WHITE);
  for (const lx of [-9, -4.5, 0, 4.5, 9]) for (const sz of [-0.95, 0.95]) q.box(lx, -0.6, sz, 0.22, 2.2, 0.22, 0x5a4630);
}

function boatEmit(p: Pad, _it: Item, ctx: EmitCtx) {
  const wl = waterLevel(ctx.track, WATER_BODIES[0]);
  const q = new Pad(p.b, p.x, wl - 0.1, p.z, p.rot + 0.15);
  q.tex(TILE.PLANKS, 1.6, 1.6);
  q.box(0, 0.22, 0, 3.4, 0.45, 1.3, 0x8a4a2a);
  q.box(0, 0.4, 0, 3.0, 0.1, 1.0, 0xc8a070);
  q.tex(TILE.WHITE);
  q.box(0.6, 0.55, 0, 0.1, 0.1, 1.0, 0x6a4a30);
  q.box(-0.4, 0.7, 0.3, 1.9, 0.05, 0.06, 0x6a4a30);
}

function fisherEmit(p: Pad, _it: Item, ctx: EmitCtx) {
  const wl = waterLevel(ctx.track, WATER_BODIES[0]);
  const q = new Pad(p.b, p.x, wl + 0.48, p.z, p.rot + Math.PI); // twarza do wody (w prawo od drogi)
  q.tex(TILE.WHITE);
  q.box(-0.1, 0.25, 0, 0.5, 0.5, 0.4, 0x3a5a7a);
  q.box(-0.3, 0.55, 0, 0.35, 0.45, 0.3, 0x2a4a6a);
  q.box(-0.3, 0.9, 0, 0.26, 0.26, 0.26, 0xe0b090);
  q.box(-0.3, 1.06, 0, 0.5, 0.05, 0.5, 0xd8c040);
  q.box(-0.3, 1.15, 0, 0.3, 0.15, 0.3, 0xd8c040);
  q.box(0.15, 0.15, 0.1, 0.5, 0.16, 0.14, 0x2a2e48);
  q.box(0.35, 0.05, 0.1, 0.16, 0.5, 0.14, 0x2a2e48);
  rod(q, [0.1, 0.55, 0.1], [2.6, 1.7, 0.1], 0x3a2a1a, 0.03);
  rod(q, [2.6, 1.7, 0.1], [2.8, 0.0, 0.1], 0xe8e8e8, 0.01);
}

// ---------------------------------------------------------------- rozdzielnia

// ---------------------------------------------------------------- krajobraz

/** Zastepstwo owcy i konia, gdy modele sie nie wczytaly. */
function sheep(p: Pad) {
  p.tex(TILE.WHITE);
  p.box(0, 0.65, 0, 0.6, 0.55, 0.95, 0xece8dc);
  p.box(0, 0.85, 0.6, 0.28, 0.3, 0.35, 0x3a3432);
  for (const sx of [-0.2, 0.2]) for (const sz of [-0.3, 0.3]) p.box(sx, 0.2, sz, 0.1, 0.4, 0.1, 0x3a3432);
}

function horse(p: Pad) {
  p.tex(TILE.WHITE);
  p.box(0, 1.1, 0, 0.55, 0.65, 1.5, 0x7a4a2a);
  p.box(0, 1.6, 0.85, 0.3, 0.7, 0.4, 0x7a4a2a);
  for (const sx of [-0.2, 0.2]) for (const sz of [-0.55, 0.55]) p.box(sx, 0.4, sz, 0.12, 0.8, 0.12, 0x3a2a20);
}

function railfence(p: Pad) {
  // zerdzie wzdluz drogi (lokalne Z po obrocie "wzdluz"): slupek i dwie poprzeczki
  p.tex(TILE.WHITE);
  p.box(0, 0.6, -2.25, 0.16, 1.2, 0.16, 0x8a6a48);
  p.box(0, 0.95, 0, 0.07, 0.12, 4.5, 0xb89468);
  p.box(0, 0.55, 0, 0.07, 0.12, 4.5, 0xa8845a);
}

function stork(p: Pad) {
  p.tex(TILE.BARK, 2, 2);
  p.prism(0, 0, 0, 0.18, 0.13, 7, 6, 0x7a6450);
  p.tex(TILE.HAY, 1, 1);
  p.lathe(0, 6.9, 0, [[0.2, 0], [0.95, 0.15], [1.05, 0.45], [0.6, 0.4], [0.01, 0.38]], 8, 0x8a6a3a);
  p.tex(TILE.WHITE);
  for (const [x, z] of [[-0.25, 0.1], [0.4, -0.25]] as const) {
    for (const dx of [-0.07, 0.07]) p.box(x + dx, 7.55, z, 0.04, 0.5, 0.04, 0xd8502a);
    p.box(x, 7.95, z, 0.28, 0.34, 0.66, 0xf6f4ec);
    p.box(x, 7.98, z - 0.34, 0.24, 0.22, 0.32, 0x23211f);
    p.box(x, 8.3, z + 0.28, 0.1, 0.5, 0.1, 0xf6f4ec);
    p.box(x, 8.56, z + 0.36, 0.16, 0.16, 0.24, 0xf6f4ec);
    p.box(x, 8.53, z + 0.64, 0.06, 0.06, 0.36, 0xd8502a);
  }
}

function beehive(p: Pad, it: Item) {
  const col = pick([0x3f7ac0, 0xe0b020, 0x4f9a50, 0xc85a3a], it.a);
  p.tex(TILE.PLANKS, 1, 1);
  p.box(0, 0.62, 0, 0.6, 0.7, 0.55, col);
  p.gable(0, 0.97, 0, 0.6, 0.55, 0.22, 0x6a5a4a, TILE.PLANKS, TILE.PLANKS, col, 0.08);
  p.tex(TILE.WHITE);
  p.box(0, 0.45, 0.29, 0.26, 0.05, 0.04, 0x2a2420);
  for (const sx of [-0.22, 0.22]) p.box(sx, 0.14, 0, 0.08, 0.28, 0.4, 0x6a4a30);
}

function woodpile(p: Pad) {
  p.tex(TILE.BARK, 1, 1);
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 6 - row; i++) p.wheel(-1.05 + i * 0.42 + row * 0.21, 0.2 + row * 0.36, 0, 0.21, 0.9, row % 2 ? 0xc8a070 : 0xb08858, Math.PI / 2, 6);
  }
  p.tex(TILE.WHITE);
}

type Emitter = (p: Pad, it: Item, ctx: EmitCtx) => void;

const EMITTERS: Partial<Record<Kind, Emitter>> = {
  oak: tree, spruce: tree, birch: tree, willow: tree, pine: tree, bush: tree, rock: tree,
  flowers: patch, sunflowers: patch, tallgrass: patch, reeds: patch,
  house, barn, haystack, bale, tractor, shrine: (p) => shrine(p), busstop: (p) => busstop(p),
  well: (p) => well(p), rack: (p) => rack(p), bench: (p) => bench(p), mailbox: (p) => mailbox(p), cow: (p) => cow(p), hen, scarecrow: (p) => scarecrow(p),
  hedge, crop, sheep: (p) => sheep(p), horse: (p) => horse(p), railfence: (p) => railfence(p), stork: (p) => stork(p), beehive, woodpile: (p) => woodpile(p),
  block, shop, kiosk, vegstand, petrol: (p) => petrol(p), church: (p) => church(p), billboard, trafficsign: trafficSign, lamp: (p) => lamp(p),
  car: (p, it) => carBody(p, pick(CAR_COLORS, it.a), it.b), warehouse,
  plot, gazebo, tunnel: (p) => tunnel(p), bed, compost: (p) => compost(p), barrel, deckchair, wheelbarrow: (p) => wheelbarrow(p), ladder: (p) => ladder(p),
  laundry, gnome: (p) => gnome(p), fruittree: fruitTree,
  sklep: (p, _it, c) => sklep(p, c), windmill: (p, _it, c) => windmill(p, c), pier: pierEmit, boat: boatEmit, fisher: fisherEmit,
  windbreak, umbrella, towel, sandcastle: (p) => sandcastle(p), lighthouse: (p) => lighthouse(p), sailboat,
};

/**
 * Roslina z planu jako gotowy model (lub kilka). true = obsluzone, nic wiecej nie rysujemy.
 * Uprawy (crop) sadzi vegetation.ts wprost po polach, wiec tu tylko je pomijamy.
 */
function emitPlants(plants: Plant[], t: Track, it: Item, x: number, y: number, z: number): boolean {
  if (it.k === "crop") return true;
  const one = plantForKind(it.k, x, y, z, it.a, it.b, it.c);
  if (one) {
    plants.push(one);
    return true;
  }
  const put = (m: string, ds: number, dl: number, k: number, scale: number) => {
    const s = it.s + ds;
    const l = it.l + dl;
    const p = worldPos(t, s, l);
    plants.push(plant(m, p.x, groundHeight(t, s, l) - 0.03, p.z, hash(k + it.a * 91), hash(k * 3 + it.b * 57), scale));
  };
  if (it.k === "flowers" || it.k === "tallgrass" || it.k === "reeds") {
    const n = it.k === "reeds" ? 5 : 7;
    for (let i = 0; i < n; i++) put(it.k, (hash(i + it.c * 40) - 0.5) * 2.2, (hash(i * 7 + it.a * 40) - 0.5) * 1.6, i, 0.8 + hash(i + it.b * 33) * 0.6);
    return true;
  }
  if (it.k === "hedge") {
    // miedza: rzad krzakow w poprzek pola
    const len = Math.max(4, it.n) * 3;
    const side = Math.sign(it.l) || 1;
    for (let d = -len / 2; d < len / 2; d += 1.2) put(hash(d) < 0.5 ? "bush_a" : "bush_b", (hash(d + 3) - 0.5) * 0.6, d * side, d + 50, 0.9 + hash(d + 9) * 0.5);
    return true;
  }
  return false;
}

/** Polowa obrysu [m]: y = najnizszy punkt terenu pod obrysem (dom nie wisi na stoku). */
const FOOTPRINT: Partial<Record<Kind, number>> = {
  house: 4, barn: 5, block: 8, shop: 5, petrol: 8, church: 7, warehouse: 8, sklep: 5, windmill: 3, gazebo: 2, tunnel: 3, tractor: 2,
};
/** Obiekty z obrotem wzdluz drogi (lokalne X = w poprzek drogi); reszta patrzy frontem na droge. */
const ALONG: ReadonlySet<Kind> = new Set<Kind>([
  "car", "railfence", "plot", "pier", "boat", "fisher", "windbreak", "towel", "sailboat", "hedge", "crop", "reeds", "flowers", "tallgrass", "sunflowers",
  "oak", "spruce", "birch", "willow", "pine", "bush", "rock", "tunnel", "bed", "compost", "laundry", "sandcastle", "umbrella",
]);
const RANDOM_YAW: ReadonlySet<Kind> = new Set<Kind>(["cow", "sheep", "horse", "beehive", "hen", "scarecrow", "tractor", "haystack", "bale"]);

export function faceRoad(heading: number, side: number) {
  return heading + (side > 0 ? Math.PI / 2 : -Math.PI / 2);
}

export function emitItem(ctx: EmitCtx, it: Item) {
  const t = ctx.track;
  const side = Math.sign(it.l) || 1;
  const pos = worldPos(t, it.s, it.l);
  let rot: number;
  if (it.k === "zebra") rot = pos.heading;
  else if (it.k === "trafficsign") rot = pos.heading + Math.PI;
  else if (it.k === "car") rot = pos.heading + (it.b - 0.5) * 0.08 + (side > 0 ? 0 : Math.PI);
  else if (ALONG.has(it.k)) rot = pos.heading;
  else rot = faceRoad(pos.heading, side) + (RANDOM_YAW.has(it.k) ? (it.c - 0.5) * 6 : 0);
  let y = groundHeight(t, it.s, it.l);
  const fp = FOOTPRINT[it.k];
  if (fp) {
    for (const [ds, dl] of [[fp, 0], [-fp, 0], [0, fp], [0, -fp]] as const) y = Math.min(y, groundHeight(t, it.s + ds, it.l + dl));
    y -= 0.05;
  }
  const b = ctx.b;
  b.sway = 0;
  b.noBottom = true;
  b.tex(TILE.WHITE);
  if (it.k === "zebra") {
    const hw = t.halfWidthAt(it.s);
    b.tex(TILE.ZEBRA, 1, 1);
    b.flat(pos.x, t.heightAt(it.s) + 0.035, pos.z, hw * 2, 3.2, rot, 0xffffff, (hw * 2) / 4, 1);
    b.tex(TILE.WHITE);
    return;
  }
  if (it.k === "kmpost") {
    b.box(pos.x, y + 0.45, pos.z, 0.18, 0.9, 0.12, pos.heading, 0xf2eee0);
    b.box(pos.x, y + 0.82, pos.z, 0.19, 0.2, 0.13, pos.heading, 0xc83a2a);
    return;
  }
  // staw: woda to osobna siatka (world.ts), tu tylko grazel na tafli
  if (it.k === "pond") {
    const pd = pondInCell(t, Math.floor(it.s / 290));
    if (!pd) return;
    const level = pondLevel(t, pd);
    b.tex(TILE.WHITE);
    for (let i = 0; i < 9; i++) {
      const c = worldPos(t, it.s + (hash(i + it.a * 31) - 0.5) * it.n, it.l + (hash(i * 3 + it.b * 17) - 0.5) * it.n);
      b.prism(c.x, level + 0.01, c.z, 0.45, 0.45, 0.03, 7, i, i % 3 ? 0x4f8a3a : 0x6a9a40);
      if (i % 4 === 0) b.prism(c.x, level + 0.03, c.z, 0.13, 0.03, 0.14, 5, i, 0xf6e8f0);
    }
    return;
  }
  if (ctx.animals && (it.k === "cow" || it.k === "sheep" || it.k === "horse")) {
    ctx.animals.push({ kind: it.k, x: pos.x, y, z: pos.z, rot, s: 0.9 + it.a * 0.2 });
    return;
  }
  if (ctx.plants && emitPlants(ctx.plants, t, it, pos.x, y, pos.z)) return;
  const fn = EMITTERS[it.k];
  if (!fn) return;
  fn(new Pad(b, pos.x, y, pos.z, rot), it, ctx);
  b.sway = 0;
  b.tex(TILE.WHITE);
}
