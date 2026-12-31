// Plan swiata: co i gdzie stoi w danym kawalku trasy. Czysta logika bez three.js
// (testowalna): z ziarna trasy i numeru kawalka wychodzi zawsze ta sama lista
// obiektow, a kazdy obiekt jest sprawdzony - nie wchodzi na jezdnie, do wody ani
// na inny obiekt. Rysowaniem zajmuje sie props.ts.
import { rng, type Track } from "../track";
import { CHECKPOINT_CLEARANCE, PLOTS_END, WATER_BODIES, groundHeight, pondAt, pondInCell, urbanWeight, waterLevel } from "./placement";
import { TILE } from "./textures";

export const CHUNK = 200;

export type Kind =
  // roslinnosc
  | "oak" | "spruce" | "birch" | "willow" | "pine" | "bush" | "rock" | "flowers" | "sunflowers" | "tallgrass" | "reeds" | "crop"
  // wies
  | "house" | "barn" | "haystack" | "bale" | "tractor" | "shrine" | "busstop" | "well" | "rack" | "bench" | "mailbox" | "cow" | "hen" | "scarecrow" | "hedge"
  // miasto
  | "block" | "shop" | "kiosk" | "vegstand" | "petrol" | "church" | "billboard" | "trafficsign" | "zebra" | "lamp" | "car" | "warehouse" | "kmpost"
  // krajobraz: zwierzeta, pastwiska, bocian, pasieka, sad, staw
  | "sheep" | "horse" | "railfence" | "stork" | "beehive" | "woodpile" | "pond"
  // dzialki
  | "plot" | "gazebo" | "tunnel" | "bed" | "compost" | "barrel" | "deckchair" | "wheelbarrow" | "ladder" | "laundry" | "gnome" | "fruittree"
  // punkty kontrolne, woda, plaza
  | "sklep" | "windmill" | "pier" | "boat" | "fisher" | "windbreak" | "umbrella" | "towel" | "sandcastle" | "lighthouse" | "sailboat";

export interface Item {
  k: Kind;
  s: number;
  l: number;
  /** Trzy stale losowe 0..1 (wariant, kolor, skala) - zeby rysowanie nie losowalo od nowa. */
  a: number;
  b: number;
  c: number;
  /** Parametr calkowity zalezny od rodzaju (pietra, numer napisu, odmiana). */
  n: number;
}

/** Promien zajmowanego miejsca [m] (kolizje miedzy obiektami i odstep od drogi). */
const RADIUS: Partial<Record<Kind, number>> = {
  oak: 2.4, spruce: 1.8, birch: 1.5, willow: 3, pine: 2, bush: 0.9, rock: 0.8, flowers: 1.4, sunflowers: 1.6, tallgrass: 1,
  house: 8, barn: 10, haystack: 2.2, bale: 1.2, tractor: 3, shrine: 1.8, busstop: 3, well: 1.2, rack: 2.2, bench: 1.2, mailbox: 0.4,
  cow: 1.3, sheep: 0.9, horse: 1.4, stork: 1, beehive: 0.6, woodpile: 1.3, hen: 0.5, scarecrow: 0.8, block: 10, shop: 9, kiosk: 2.2, vegstand: 2.5, petrol: 12, church: 11, billboard: 1.5,
  trafficsign: 0.4, lamp: 0.4, car: 2.6, warehouse: 12, kmpost: 0.3,
  gazebo: 3.2, tunnel: 3.6, bed: 2.1, compost: 1.1, barrel: 0.6, deckchair: 0.8, wheelbarrow: 1, ladder: 0.6, laundry: 2.6, gnome: 0.3, fruittree: 1.6,
  windbreak: 2.2, umbrella: 1.6, towel: 1.1, sandcastle: 0.9,
};

const LOW_SKIP: ReadonlySet<Kind> = new Set<Kind>(["flowers", "tallgrass", "gnome", "hen", "mailbox", "ladder", "barrel", "deckchair", "wheelbarrow", "towel", "rock", "sandcastle"]);

const hash2 = (a: number, b: number) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- uzytki, osadnictwo, las

/** Kafelek ziemi w punkcie (s, lateral) poza jezdnia: laka, zboze, orka, rzepak, piasek... */
export function fieldTile(track: Track, s: number, l: number): number {
  const a = Math.abs(l);
  const hw = track.halfWidthAt(s);
  const sea = WATER_BODIES[1];
  if (Math.abs(s - sea.s) < sea.halfLength + 40 && a > hw + 4) {
    // po lewej pas piasku z falista granica, dalej trawiaste wydmy (losowe kratki robily szachownice)
    if (l > 0 || a < hw + 16 + 7 * Math.sin(s * 0.05) + 4 * Math.sin(s * 0.13 + 2)) return TILE.SAND;
    return TILE.TUFTS;
  }
  const cell = hash2(Math.floor(s / 5) + (l < 0 ? 977 : 0), Math.floor(a / 5));
  if (s < PLOTS_END + 12 && a < 28) {
    return cell < 0.22 ? TILE.SOIL : cell < 0.55 ? TILE.GRASS2 : cell < 0.8 ? TILE.TUFTS : TILE.GRASS;
  }
  if (urbanWeight(track, s) > 0.5 && a < hw + 26) return cell < 0.5 ? TILE.GRASS2 : TILE.TUFTS;
  if (a < hw + 5) return cell < 0.4 ? TILE.GRASS : cell < 0.75 ? TILE.TUFTS : cell < 0.9 ? TILE.MEADOW : TILE.GRASS2;
  const h = hash2(Math.floor(s / 64) + (l < 0 ? 311 : 0), Math.floor(a / 30));
  if (h < 0.26) return TILE.GRASS;
  if (h < 0.34) return TILE.TUFTS;
  if (h < 0.5) return TILE.WHEAT;
  if (h < 0.6) return TILE.STUBBLE;
  if (h < 0.7) return TILE.PLOWED;
  if (h < 0.79) return TILE.RAPE;
  if (h < 0.86) return TILE.POTATO;
  if (h < 0.94) return TILE.MEADOW;
  return TILE.GRASS2;
}

/** Zabudowa wiejska 0..1: wies po dzialkach, przysiolki co kilkaset metrow, przedmiescia miast. */
export function settlement(track: Track, s: number): number {
  let w = s < PLOTS_END + 15 ? 0 : s < 640 ? 0.9 : 0.22;
  const k0 = Math.floor(s / 420);
  for (let k = k0 - 1; k <= k0 + 1; k++) {
    if (hash2(k, 7) < 0.45) continue;
    const c = (k + 0.5) * 420 + (hash2(k, 3) - 0.5) * 200;
    w = Math.max(w, 0.85 * (1 - smooth(60, 190, Math.abs(s - c))));
  }
  for (const cp of track.checkpoints) {
    if (cp.id === "miasteczko" || cp.id === "powiat" || cp.id === "miasto") {
      w = Math.max(w, 0.6 * (1 - smooth(170, 380, Math.abs(s - cp.s))));
    }
  }
  return clamp01(w);
}

/** Gestosc lasu 0..1 po danej stronie drogi (pasy lasu kilkaset metrow dlugie). */
export function forestWeight(s: number, side: number): number {
  const f = Math.sin(s * 0.0049 + side * 1.9) + 0.7 * Math.sin(s * 0.0131 + 0.9 - side) + 0.3 * Math.sin(s * 0.031);
  return smooth(0.7, 1.3, f);
}

/** Aleja drzew wzdluz drogi (odcinki 240 m, co czwarty). */
function avenueAt(track: Track, s: number): boolean {
  if (urbanWeight(track, s) > 0.05 || s < PLOTS_END + 40) return false;
  return hash2(Math.floor(s / 240), 11) < 0.26;
}

export function inWater(track: Track, s: number, l: number): boolean {
  if (pondAt(track, s, l, 1.02)) return true;
  if (l <= 0) return false;
  for (const w of WATER_BODIES) {
    if (Math.abs(s - w.s) > w.halfLength + 8) continue;
    if (groundHeight(track, s, l) < waterLevel(track, w) + 0.3) return true;
  }
  return false;
}

// ---------------------------------------------------------------- plan kawalka

export interface PlanOptions {
  /** Mnoznik gestosci z QUALITY[level].trees (0.45 / 0.8 / 1.1). */
  density: number;
}

export function planChunk(track: Track, index: number, opts: PlanOptions): Item[] {
  const dens = opts.density;
  const s0 = index * CHUNK;
  const s1 = Math.min(s0 + CHUNK, track.length);
  const r = rng((track.seed * 7919 + index * 104729) >>> 0);
  const items: Item[] = [];
  const occ: Array<[number, number, number]> = [];
  const hwAt = (s: number) => track.halfWidthAt(s);
  const sideL = (side: number, s: number, off: number) => side * (hwAt(s) + off);

  /** Na slabym sprzecie pomijamy drobne ozdoby (kwiaty, krasnale, taczki...): to nie zmienia ukladu swiata. */
  const decor = dens < 0.6 ? LOW_SKIP : null;
  /** Dodaje obiekt, jesli miesci sie w kawalku, nie wchodzi w droge, wode ani inny obiekt. */
  const place = (k: Kind, s: number, l: number, o: { gap?: number; rad?: number; n?: number; water?: boolean; free?: boolean } = {}) => {
    const rad = o.rad ?? RADIUS[k] ?? 1;
    if (decor?.has(k)) return false;
    if (s < s0 || s >= s1) return false;
    if (Math.abs(l) < hwAt(s) + (o.gap ?? rad + 0.8)) return false;
    if (!o.water) {
      if (inWater(track, s, l)) return false;
      if (rad > 2 && (inWater(track, s - rad, l) || inWater(track, s + rad, l) || inWater(track, s, l + rad) || inWater(track, s, l - rad))) return false;
    }
    if (!o.free) for (const [os, ol, orad] of occ) if (Math.hypot(os - s, ol - l) < rad + orad) return false;
    occ.push([s, l, rad]);
    items.push({ k, s, l, a: r(), b: r(), c: r(), n: o.n ?? 0 });
    return true;
  };
  /** Rezerwuje miejsce bez obiektu (np. plac przed sklepem). */
  const reserve = (s: number, l: number, rad: number) => occ.push([s, l, rad]);

  // ---- staw w dolince: trzciny i wierzby na brzegu
  for (let k = Math.floor(s0 / 290) - 1; k <= Math.floor(s1 / 290) + 1; k++) {
    const pd = pondInCell(track, k);
    if (!pd || pd.s < s0 || pd.s >= s1) continue;
    items.push({ k: "pond", s: pd.s, l: pd.l, a: r(), b: r(), c: r(), n: Math.round(pd.r) });
    for (let i = 0; i < 26; i++) {
      const an = r() * Math.PI * 2;
      const d = pd.r * (0.92 + r() * 0.2);
      place("reeds", pd.s + Math.cos(an) * d, pd.l + Math.sin(an) * d, { rad: 0.5, water: true, free: true, gap: 3 });
    }
    for (let i = 0; i < 3; i++) place("willow", pd.s + (r() - 0.5) * pd.r * 2.6, pd.l + Math.sign(pd.l) * (pd.r + 4 + r() * 3), {});
    reserve(pd.s, pd.l, pd.r * 1.15);
  }

  // ---- dzialki: 4 dzialki po kazdej stronie, kazda ~26 m wzdluz drogi
  if (s0 < PLOTS_END + 30) {
    for (const side of [-1, 1]) {
      // dzialki ciagna sie tez ~100 m przed bramka (s < 0), bo kamera na starcie patrzy do tylu
      for (let ps = 6 - 26 * 4; ps < PLOTS_END + 6; ps += 26) {
        if (ps < s0 || ps >= s1) continue;
        items.push({ k: "plot", s: ps, l: side * 5, a: r(), b: r(), c: r(), n: 0 });
        const inner = (d: number) => side * (1.8 + 3.2 + d);
        const pick = (lo: number, hi: number) => lo + r() * (hi - lo);
        const tryPlace = (k: Kind, dLo: number, dHi: number, sLo: number, sHi: number, tries = 6, n = 0) => {
          for (let t = 0; t < tries; t++) if (place(k, ps + pick(sLo, sHi), inner(pick(dLo, dHi)), { gap: 1, n })) return true;
          return false;
        };
        if (r() < 0.9) tryPlace("gazebo", 11, 15, 8, 18);
        if (r() < 0.6) tryPlace("tunnel", 5, 8, 9, 17);
        for (let b = 0; b < 2 + Math.floor(r() * 3); b++) tryPlace("bed", 5, 19, 3, 23);
        if (r() < 0.8) tryPlace("compost", 17, 20, 3, 23);
        for (let b = 0; b < 1 + Math.floor(r() * 2); b++) tryPlace("barrel", 8, 19, 3, 23);
        if (r() < 0.6) tryPlace("deckchair", 6, 17, 3, 23);
        if (r() < 0.5) tryPlace("wheelbarrow", 5, 19, 3, 23);
        if (r() < 0.5) tryPlace("ladder", 9, 16, 4, 22);
        if (r() < 0.55) tryPlace("laundry", 6, 16, 6, 20);
        if (r() < 0.6) tryPlace("gnome", 4, 19, 3, 23);
        for (let t = 0; t < 1 + Math.floor(r() * 3); t++) tryPlace("fruittree", 5, 20, 3, 23);
        if (r() < 0.6) tryPlace("sunflowers", 18, 20, 3, 23);
        for (let t = 0; t < 2; t++) tryPlace("flowers", 3, 6, 3, 23);
      }
    }
  }

  // ---- punkty kontrolne i ich otoczenie
  for (const cp of track.checkpoints) {
    const hw = hwAt(cp.s);
    if (cp.s < s0 - 400 || cp.s > s1 + 400) continue;
    if (cp.id === "sklep") {
      place("sklep", cp.s, hw + 12, { rad: 11, free: true });
      place("house", cp.s - 40, hw + 14, {});
      place("house", cp.s + 36, hw + 14, {});
      place("house", cp.s - 25, -(hw + 14), {});
      for (const [ds, off, k] of [[-6, 4.2, "car"], [-2, 4.2, "car"], [9, 4.5, "bench"], [-12, 4.5, "kmpost"]] as const) place(k, cp.s + ds, hw + off, { gap: 1 });
      place("busstop", cp.s - 70, hw + 4.5, {});
    } else if (cp.id === "wiatrak") {
      place("windmill", cp.s, hw + 24, { rad: 6, free: true });
      place("house", cp.s - 60, -(hw + 14), {});
      place("barn", cp.s + 45, hw + 18, {});
      place("scarecrow", cp.s + 20, hw + 12, {});
      for (let i = 0; i < 3; i++) place("bale", cp.s + 8 + i * 4, hw + 9 + r() * 3, {});
    } else if (cp.id === "jezioro") {
      place("pier", cp.s, 29, { rad: 3, water: true, free: true });
      place("boat", cp.s + 4, 27, { rad: 2, water: true, free: true });
      place("fisher", cp.s, 37, { rad: 0.6, water: true, free: true });
      place("house", cp.s - 40, -(hw + 14), {});
      place("bench", cp.s - 8, hw + 5, { gap: 1 });
      place("willow", cp.s - 20, 9 + hw, {});
      place("willow", cp.s + 24, 9 + hw, {});
      place("busstop", cp.s - 55, hw + 4.5, {});
    } else if (cp.id === "morze") {
      place("lighthouse", cp.s + 330, hw + 12, { rad: 5, free: true });
      for (let i = 0; i < 6; i++) place("sailboat", cp.s - 250 + r() * 500, 55 + r() * 110, { rad: 6, water: true });
      for (let i = 0; i < 9; i++) place("windbreak", cp.s - 90 + i * 20 + r() * 6, 10 + r() * 7, {});
      for (let i = 0; i < 12; i++) place("umbrella", cp.s - 110 + r() * 220, 8 + r() * 11, {});
      for (let i = 0; i < 12; i++) place("towel", cp.s - 110 + r() * 220, 7 + r() * 12, {});
      for (let i = 0; i < 4; i++) place("sandcastle", cp.s - 80 + r() * 160, 8 + r() * 10, {});
      place("kiosk", cp.s + 14, hw + 6, { n: 14 });
      place("busstop", cp.s - 30, hw + 4.5, {});
    }
  }

  // ---- miejscowosci z kraweznikiem: miasteczko, powiat, miasto
  for (const cp of track.checkpoints) {
    if (cp.id !== "miasteczko" && cp.id !== "powiat" && cp.id !== "miasto") continue;
    if (cp.s + 150 < s0 || cp.s - 150 >= s1) continue;
    const city = cp.id === "miasto";
    const county = cp.id === "powiat";
    for (let k = -5; k <= 5; k++) {
      for (const side of [-1, 1]) {
        const s = cp.s + k * 26 + side * 7;
        const hw = hwAt(s);
        const roll = r();
        const floors = city ? 5 + Math.floor(r() * 8) : county ? 3 + Math.floor(r() * 4) : 3 + Math.floor(r() * 2);
        const wallRoll = r();
        const shopSlot = Math.floor(r() * 10);
        const isChurch = (cp.id === "miasteczko" && k === 3 && side > 0) || (county && k === -3 && side < 0) || (city && k === 4 && side < 0);
        const isPetrol = (city && k === -2 && side > 0) || (county && k === 3 && side > 0);
        if (isChurch) place("church", s, side * (hw + 17), { free: true, rad: 11, n: 0 });
        else if (isPetrol) place("petrol", s, side * (hw + 13), { free: true });
        else if (city ? roll < 0.72 : county ? roll < 0.42 : roll < 0.12) place("block", s, side * (hw + 11), { free: true, n: floors });
        else if (roll < (city ? 0.92 : county ? 0.78 : 0.5)) place("shop", s, side * (hw + 10), { free: true, n: shopSlot });
        else if (!city && roll < 0.95) place("house", s, side * (hw + 12), { free: true, n: 1 });
        else place("warehouse", s, side * (hw + 14), { free: true, n: 0 });
        void wallRoll;
      }
    }
    // zebra przed centrum i znak ostrzegawczy przed nia, ograniczenie predkosci przy wjezdzie
    place("zebra", cp.s + 10, 0, { free: true, rad: 2, gap: -10 });
    place("zebra", cp.s - 62, 0, { free: true, rad: 2, gap: -10 });
    place("trafficsign", cp.s - 10, hwAt(cp.s) + 1.7, { free: true, n: 0 });
    place("trafficsign", cp.s - 80, hwAt(cp.s) + 1.7, { free: true, n: 0 });
    place("trafficsign", cp.s - 140, hwAt(cp.s) + 1.7, { free: true, n: 1 });
    place("trafficsign", cp.s + 55, hwAt(cp.s) + 1.7, { free: true, n: 3 });
    place("kiosk", cp.s - 30, hwAt(cp.s) + 5, { free: false, n: 1 });
    place("vegstand", cp.s + 34, -(hwAt(cp.s) + 5), { n: 2 });
    place("kiosk", cp.s + 66, -(hwAt(cp.s) + 5), { n: 14 });
    place("billboard", cp.s - 175, hwAt(cp.s) + 8, { n: 10 + Math.floor(r() * 5) });
    place("billboard", cp.s + 120, -(hwAt(cp.s) + 8), { n: 10 + Math.floor(r() * 5) });
    // lampy i zaparkowane auta przy krawezniku
    for (let s = Math.ceil(Math.max(s0, cp.s - 135) / 26) * 26 + 13; s < Math.min(s1, cp.s + 135); s += 26) {
      for (const side of [-1, 1]) {
        if (Math.abs(s % 45) < 3) continue; // slupy energetyczne stoja co 45 m po lewej
        place("lamp", s, side * (hwAt(s) + 1.9), { free: true });
        if (r() < 0.55) place("car", s + 6 + r() * 4, side * (hwAt(s) + 1.5), { free: true, gap: 0.2 });
      }
    }
  }

  // ---- wies: domy z ogrodkami, stodoly, gospodarstwa
  const settle = (s: number) => settlement(track, s);
  for (let i = 0; i < 9; i++) {
    const s = s0 + 16 + r() * (s1 - s0 - 32);
    const side = r() < 0.5 ? -1 : 1;
    const off = 14 + r() * 16;
    const roll = r();
    const pSettle = settle(s);
    if (roll > pSettle * 0.95 || s < PLOTS_END + 20 || urbanWeight(track, s) > 0.02) continue;
    const l = sideL(side, s, off);
    if (!place("house", s, l, {})) continue;
    if (r() < 0.45) {
      const bs = s + (r() - 0.5) * 14;
      if (place("barn", bs, sideL(side, bs, off + 17 + r() * 6), {})) {
        for (let k = 0; k < 1 + Math.floor(r() * 3); k++) place(r() < 0.5 ? "haystack" : "bale", bs + (r() - 0.5) * 22, sideL(side, bs, off + 10 + r() * 12), {});
        if (r() < 0.5) place("tractor", bs + (r() - 0.5) * 16, sideL(side, bs, off + 8 + r() * 8), {});
      }
    }
    for (let k = 0; k < Math.floor(r() * 3); k++) place("hen", s + (r() - 0.5) * 10, sideL(side, s, off - 4 - r() * 3), { gap: 0.5 });
  }

  // ---- wyposazenie poboczy
  const furniture = (k: Kind, p: number, off: number, o: { side?: number; n?: number; rad?: number } = {}) => {
    if (r() > p) return;
    const s = s0 + 10 + r() * (s1 - s0 - 20);
    if (urbanWeight(track, s) > 0.02) return;
    const side = o.side ?? (r() < 0.5 ? -1 : 1);
    place(k, s, sideL(side, s, off), { gap: 1, n: o.n, rad: o.rad });
  };
  const sv = settle(s0 + 100);
  furniture("busstop", 0.5 * sv, 4.6, { side: 1 });
  furniture("shrine", 0.28, 6.5);
  furniture("well", 0.3 * sv, 9);
  furniture("rack", 0.35 * sv, 11);
  furniture("bench", 0.4 * sv, 4);
  furniture("mailbox", 0.5 * sv, 3.2, { side: -1 });
  furniture("mailbox", 0.5 * sv, 3.2, { side: 1 });
  for (let i = 0; i < 5; i++) furniture("billboard", i === 0 ? 0.35 : 0, 8, { n: 10 + Math.floor(r() * 5) });
  countryside(track, s0, r, place, dens);

  // slupki kilometrowe po prawej co 50 m (1 km gry)
  for (let s = Math.ceil(s0 / 50) * 50 + 25; s < s1; s += 50) {
    if (urbanWeight(track, s) > 0.02) continue;
    place("kmpost", s, hwAt(s) + 1.6, { gap: 0.8, free: true });
  }

  // ---- aleje i zywoplot
  for (let s = Math.ceil(s0 / 9) * 9; s < s1; s += 9) {
    if (!avenueAt(track, s)) continue;
    for (const side of [-1, 1]) {
      place(hash2(s, side) < 0.2 ? "birch" : "oak", s + (hash2(s, 5) - 0.5) * 2, sideL(side, s, 4 + hash2(s, side + 9) * 1.2), { free: false, rad: 2.2, gap: 2.8 });
    }
  }
  for (let i = 0; i < 3; i++) {
    const s = s0 + r() * (s1 - s0);
    const side = r() < 0.5 ? -1 : 1;
    if (urbanWeight(track, s) > 0.02 || s < PLOTS_END + 30) continue;
    const l0 = sideL(side, s, 14 + r() * 16);
    const hn = 4 + Math.floor(r() * 5);
    if (r() < 0.55) place("hedge", s, l0, { rad: 3, gap: hn * 1.5 + 3, n: hn });
  }

  // ---- pola: zboze i rzepak przy drodze (rzedy tekturowych lodyg falujacych na wietrze)
  if (dens > 0.5) {
    for (const side of [-1, 1]) {
      for (let s = Math.ceil(s0 / 25) * 25; s < s1; s += 25) {
        const l = sideL(side, s + 12, 7);
        const t1 = fieldTile(track, s + 12, l);
        if (t1 !== TILE.WHEAT && t1 !== TILE.RAPE) continue;
        if (fieldTile(track, s, l) !== t1 || fieldTile(track, s + 24, l) !== t1) continue;
        place("crop", s + 12, l, { rad: 0.5, gap: 2, free: true, n: t1 === TILE.RAPE ? 1 : 0 });
      }
    }
  }

  // ---- zarosla, kwiaty, kamienie
  const near = (side: number, s: number) => sideL(side, s, 2.5 + r() * 9);
  for (let i = 0; i < Math.round(14 * dens); i++) {
    const s = s0 + r() * (s1 - s0);
    const side = r() < 0.5 ? -1 : 1;
    const l = near(side, s);
    const roll = r();
    place(roll < 0.5 ? "flowers" : roll < 0.8 ? "tallgrass" : "rock", s, l, { gap: 1.4 });
  }
  for (let i = 0; i < Math.round(10 * dens); i++) {
    const s = s0 + r() * (s1 - s0);
    const side = r() < 0.5 ? -1 : 1;
    const l = sideL(side, s, 5 + r() * 30);
    const t = fieldTile(track, s, l);
    place(t === TILE.RAPE || t === TILE.WHEAT || t === TILE.POTATO ? "rock" : "bush", s, l, { gap: 1.4 });
  }
  // trzciny nad jeziorem: pas w miejscu, gdzie teren schodzi do poziomu wody
  for (const w of WATER_BODIES) {
    if (w.id !== "lake") continue;
    const wl = waterLevel(track, w);
    for (let s = Math.max(s0, w.s - w.halfLength); s < Math.min(s1, w.s + w.halfLength); s += 3.2) {
      for (let l = 10; l < 60; l += 1.7) {
        const g = groundHeight(track, s, l);
        if (Math.abs(g - wl) < 0.3 && hash2(s, l) < 0.55) place("reeds", s + hash2(s, 2), l, { rad: 1.1, water: true, free: true, gap: 3 });
      }
    }
  }
  // reszta wylacznie na losowych miejscach: drzewa
  const base = 44 * dens;
  for (const side of [-1, 1]) {
    const forest = forestWeight((s0 + s1) / 2, side);
    const nTrees = Math.round(base * (1 + forest * 1.9));
    for (let i = 0; i < nTrees; i++) {
      const s = s0 + r() * (s1 - s0);
      const hw = hwAt(s);
      const fw = forestWeight(s, side);
      const lr = r();
      const kind = r();
      const l = side * (hw + 3.6 + Math.pow(lr, 1.5) * (fw > 0.5 ? 40 : 52));
      const nearLake = Math.abs(s - WATER_BODIES[0].s) < 220;
      let k: Kind;
      if (nearLake && l * side > 0 && kind < 0.35) k = "willow";
      else if (fw > 0.5) k = kind < 0.4 ? "spruce" : kind < 0.75 ? "pine" : kind < 0.9 ? "birch" : "oak";
      else k = kind < 0.4 ? "oak" : kind < 0.55 ? "birch" : kind < 0.7 ? "spruce" : kind < 0.8 ? "pine" : "bush";
      // na plazy (piasek) nie sadzimy drzew
      if (k !== "bush" && fieldTile(track, s, l) === TILE.SAND) continue;
      place(k, s, l, { gap: 2.4 });
    }
  }
  return items;
}

// ---------------------------------------------------------------- zycie na wsi

type Place = (k: Kind, s: number, l: number, o?: { gap?: number; rad?: number; n?: number; water?: boolean; free?: boolean }) => boolean;

/**
 * Pola miedzy miejscowosciami nie moga byc puste: w kazdym kawalku pastwisko ze zwierzetami,
 * po drugiej stronie baloty na scierni / sad / pasieka, a czasem bocian, kapliczka, znak
 * i dalsze gospodarstwo w tle. Wszystko poza pasem tuz przy drodze (tam zostaje luz dla jazdy).
 */
function countryside(track: Track, s0: number, r: () => number, place: Place, dens: number) {
  if (s0 < 0 || s0 > track.length - 60) return;
  const ok = (s: number) => s > PLOTS_END + 25 && urbanWeight(track, s) < 0.02;
  const at = (side: number, s: number, off: number) => side * (track.halfWidthAt(s) + off);
  const first = r() < 0.5 ? -1 : 1;

  // pastwisko: plot z zerdzi od strony drogi i stado (krowy, owce albo konie)
  const ps = s0 + 30 + r() * 110;
  const kind: Kind = (["cow", "sheep", "horse", "cow", "sheep"] as const)[Math.floor(r() * 5)];
  if (ok(ps) && ok(ps + 40)) {
    for (let i = 0; i < 9; i++) place("railfence", ps - 14 + i * 4.5, at(first, ps - 14 + i * 4.5, 6.5), { rad: 0.3, gap: 2, free: true, n: 4 });
    const count = Math.round((kind === "sheep" ? 7 : kind === "cow" ? 5 : 3) * Math.max(0.6, Math.min(1, dens + 0.2)));
    for (let i = 0; i < count * 2; i++) place(kind, ps - 12 + r() * 36, at(first, ps, 9 + r() * 13), { gap: 3 });
  }

  // druga strona: baloty w rzedach, sad albo pasieka ze stosem drewna
  const fs = s0 + 20 + r() * 120;
  const what = r();
  if (ok(fs) && ok(fs + 40)) {
    if (what < 0.45) {
      for (let i = 0; i < 12; i++) place("bale", fs + (i % 6) * 8 + r() * 4, at(-first, fs, 9 + Math.floor(i / 6) * 9 + r() * 4), { gap: 3 });
      place("haystack", fs + 52, at(-first, fs, 14), {});
    } else if (what < 0.75) {
      for (let i = 0; i < 18; i++) place("fruittree", fs + (i % 6) * 6, at(-first, fs, 9 + Math.floor(i / 6) * 5.5), { gap: 3 });
      place("railfence", fs + 15, at(-first, fs, 6), { rad: 0.3, gap: 2, free: true, n: 4 });
      for (let i = 0; i < 5; i++) place("beehive", fs + 38 + i * 1.6, at(-first, fs, 8), { gap: 2 });
    } else {
      place("woodpile", fs, at(-first, fs, 6), { gap: 2 });
      for (let i = 0; i < 6; i++) place("haystack", fs + 6 + r() * 30, at(-first, fs, 10 + r() * 16), {});
    }
  }

  // bocian na slupie, kapliczka i znak przy drodze
  const single = (k: Kind, p: number, off: number, n = 0) => {
    if (r() > p) return;
    const s = s0 + 15 + r() * 170;
    if (ok(s)) place(k, s, at(r() < 0.5 ? -1 : 1, s, off), { gap: 1.5, n });
  };
  single("stork", 0.45, 7);
  single("shrine", 0.3, 5);
  single("trafficsign", 0.5, 1.8, r() < 0.5 ? 0 : 1);
  single("woodpile", 0.35, 8);
  single("tractor", 0.3, 24);

  // dalsze gospodarstwa w tle (dach i stodola widoczne ponad polami)
  if (r() < 0.6) {
    const s = s0 + 30 + r() * 130;
    const side = r() < 0.5 ? -1 : 1;
    if (ok(s) && place("house", s, at(side, s, 36 + r() * 8), { n: 1 })) {
      place("barn", s + 14, at(side, s, 42 + r() * 6), {});
      place("haystack", s - 10, at(side, s, 34), {});
    }
  }
}
