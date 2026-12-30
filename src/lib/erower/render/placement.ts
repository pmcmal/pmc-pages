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
  const p = track.pointAt(s);
  const r = rightVector(p.heading);
  return { x: p.x + r.x * lateral, y: p.y, z: p.z + r.z * lateral, heading: p.heading };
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
  { id: "lake", s: worldFromGameKm(25), halfLength: 110, nearLateral: 16, farLateral: 110, depth: 6, color: 0x3f7fa8 },
  { id: "sea", s: worldFromGameKm(120), halfLength: 300, nearLateral: 20, farLateral: 200, depth: 7, color: 0x2f6f99 },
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
  return y0 + shoulder + terrainNoise(s, lateral) * 2.6 * t - waterDip(s, lateral);
}
