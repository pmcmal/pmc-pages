// Pozycje w swiecie: trasa jest 1D (s) z odsunieciem bocznym (lateral), a render
// potrzebuje x/y/z. Czyste funkcje bez three.js, zeby dalo sie je testowac
// i zeby sim, kamera i generator terenu liczyly wysokosc dokladnie tak samo.
import { worldFromGameKm } from "../scale";
import type { Track } from "../track";

export interface WorldPos {
  x: number;
  y: number;
  z: number;
  /** Kierunek jazdy w XZ [rad] (0 = +Z, rosnie w strone +X, czyli w lewo od kierunku jazdy). */
  heading: number;
}

/** Wektor "w prawo" dla danego kierunku: prostopadly do (sin h, cos h) w ukladzie three (Y w gore). */
export function rightVector(heading: number): { x: number; z: number } {
  return { x: -Math.cos(heading), z: Math.sin(heading) };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Pozycja na poziomie drogi: pointAt(s) + prawy wektor * lateral. */
export function worldPos(track: Track, s: number, lateral: number): WorldPos {
  // przed startem (s < 0) droga biegnie prosto do tylu, by za rowerem tez byl swiat
  const p = track.pointAt(Math.max(0, s));
  const back = Math.min(0, s);
  const r = rightVector(p.heading);
  return {
    x: p.x + Math.sin(p.heading) * back + r.x * lateral,
    y: p.y,
    z: p.z + Math.cos(p.heading) * back + r.z * lateral,
    heading: p.heading,
  };
}

/** Szum terenu 2D z sinusow (gladki, bez tablic, deterministyczny). Zakres ok. +-1.1. */
export function terrainNoise(s: number, l: number): number {
  return (
    0.5 * Math.sin(s * 0.021 + l * 0.17) +
    0.35 * Math.sin(s * 0.047 - l * 0.11 + 1.3) +
    0.25 * Math.sin(s * 0.0091 + l * 0.05 + 2)
  );
}

/** Dzialki (ziemia, plot, altany) zajmuja pierwsze metry trasy [m swiata]. */
export const PLOTS_END = 100;
/** Brama "Dzialki" nad droga [m swiata]. */
export const PLOTS_GATE_S = 25;

/**
 * Polowa dlugosci zabudowy wokol punktu kontrolnego [m swiata]: w tym pasie nie ma
 * drzew ani rozrzuconych domow. Miasteczko/powiat/miasto to 11 par domow co 26 m (+-130 m),
 * reszta to kilka budynkow. Test pilnuje, zeby sasiednie pasy sie nie nachodzily.
 */
export const CHECKPOINT_CLEARANCE: Record<string, number> = {
  sklep: 48, wiatrak: 60, miasteczko: 140, jezioro: 60, powiat: 140, miasto: 140, morze: 40,
};

export interface WaterBody {
  id: string;
  /** Srodek po trasie [m], polowa dlugosci [m], szerokosc zalewu od drogi [m]. */
  s: number;
  halfLength: number;
  nearLateral: number;
  farLateral: number;
  /** Glebokosc niecki pod poziomem drogi [m]. */
  depth: number;
  color: number;
}

/**
 * Jezioro przy checkpoincie "jezioro" (25 km gry = 1250 m) i morze (120 km gry = 6000 m),
 * oba po prawej stronie. Dlugosci w metrach swiata: zbiorniki sa krotsze niz w skali 1:1,
 * ale nadal na kilkanascie sekund jazdy.
 */
export const WATER_BODIES: readonly WaterBody[] = [
  // Plytkie niecki i woda blisko drogi: przy glebokosci 6-7 m brzeg zaslanial wode z wysokosci kamery
  // i z drogi bylo widac tylko waski pasek. Morze siega daleko, zeby laczylo sie z horyzontem.
  { id: "lake", s: worldFromGameKm(25), halfLength: 110, nearLateral: 12, farLateral: 160, depth: 2.6, color: 0x3f7fa8 },
  { id: "sea", s: worldFromGameKm(120), halfLength: 300, nearLateral: 16, farLateral: 900, depth: 2.4, color: 0x2f6f99 },
];

/** Glebokosc niecki wodnej w punkcie (s, lateral): 0 poza zbiornikiem. */
export function waterDip(s: number, lateral: number): number {
  let dip = 0;
  for (const w of WATER_BODIES) {
    if (lateral <= 0) continue;
    const along = 1 - Math.abs(s - w.s) / w.halfLength;
    if (along <= 0) continue;
    dip = Math.max(dip, w.depth * smooth(0, 0.35, along) * smooth(w.nearLateral - 4, w.nearLateral + 8, lateral));
  }
  return dip;
}

/** Poziom wody danego zbiornika (stala wysokosc, nizej niz droga w srodku zbiornika). */
export function waterLevel(track: Track, w: WaterBody): number {
  return track.heightAt(w.s) - w.depth * 0.45;
}

/** Miejscowosci z kraweznikiem i chodnikiem (id punktow kontrolnych). */
const URBAN_IDS = new Set(["miasteczko", "powiat", "miasto"]);
/** Do tej odleglosci od centrum jest pelna zabudowa miejska, dalej szybko znika [m]. */
export const URBAN_CORE = 150;

/** Stopien zabudowy miejskiej 0..1 w punkcie s: 1 w miescie, 0 na polach (plynnie na obrzezach). */
export function urbanWeight(track: Track, s: number): number {
  let w = 0;
  for (const cp of track.checkpoints) {
    if (!URBAN_IDS.has(cp.id)) continue;
    const d = Math.abs(s - cp.s);
    if (d < URBAN_CORE + 50) w = Math.max(w, 1 - smooth(URBAN_CORE, URBAN_CORE + 50, d));
  }
  return w;
}

/** Wydmy po lewej stronie drogi przy morzu (po prawej jest plaza i woda). */
function duneBump(s: number, lateral: number): number {
  const sea = WATER_BODIES[1];
  if (lateral > -8) return 0;
  const along = 1 - Math.abs(s - sea.s) / (sea.halfLength + 40);
  if (along <= 0) return 0;
  const ridge = 0.5 + 0.5 * Math.sin(s * 0.045 + lateral * 0.16) * Math.sin(lateral * 0.11 - s * 0.02 + 1);
  return 1.6 * smooth(0, 0.3, along) * smooth(8, 20, -lateral) * ridge;
}

/**
 * Wysokosc terenu w (s, lateral). Jezdnia i pobocze maja wysokosc drogi, dalej
 * teren faluje coraz mocniej. Ta sama funkcja daje siatke terenu, pozycje roweru
 * poza droga i punkty ustawiania drzew/domow, wiec nic nie wisi w powietrzu.
 */
export function groundHeight(track: Track, s: number, lateral: number): number {
  const y0 = track.heightAt(s);
  const a = Math.abs(lateral);
  const hw = track.halfWidthAt(s);
  if (a <= hw + 0.6) return y0;
  const t = smooth(hw + 0.6, hw + 16, a);
  const shoulder = -0.15 * smooth(hw + 0.6, hw + 2, a);
  // row przy drodze: plytki rowek poza miastem (w miescie jest chodnik)
  let ditch = 0;
  if (a < hw + 4.6) {
    const bump = 1 - Math.min(1, Math.abs(a - (hw + 2.6)) / 1.5);
    ditch = -0.32 * Math.max(0, bump) * (1 - urbanWeight(track, s));
  }
  // W niecce wodnej szum terenu gasnie: dno ma lezec pod lustrem wody, a nie przebijac przez nie.
  const dip = waterDip(s, lateral);
  const calm = 1 - Math.min(1, dip / 1.2);
  return y0 + shoulder + ditch + terrainNoise(s, lateral) * 2.6 * t * calm + duneBump(s, lateral) * t - dip;
}
