// Zdarzenia na trasie: wiatr, deszcz, pies i wolny traktor. Czysty modul (bez three.js
// i bez stanu jazdy): z ziarna trasy i numeru jazdy powstaje stala lista odcinkow,
// ktora czyta sim (sim/events-sim.ts), a render rysuje tylko to, co sim wystawi w RideState.
// Dlaczego z ziarna: kolejne jazdy maja sie roznic, ale testy (ride seed 0) musza byc powtarzalne.
// Metry tu sa metrami SWIATA (mapa jest 20x krotsza, patrz scale.ts), jazda to ok. 5-7 m/s,
// wiec odstep 100-200 m miedzy startami zdarzen to mniej wiecej 20-40 s grania.
import { rng } from "./track";

/** Odcinek wiatru wzdluz drogi. speed > 0 = w plecy, < 0 = w twarz [m/s]. */
export interface WindSeg {
  s0: number;
  s1: number;
  speed: number;
}

/** Odcinek deszczu; strength 0..1 (lekki - ulewa). */
export interface RainSeg {
  s0: number;
  s1: number;
  strength: number;
}

/** Pies czeka przy drodze w s0 (widac go z daleka), rusza, gdy rower go minie. */
export interface DogEvent {
  kind: "dog";
  /** Poczatek zasiegu zdarzenia (pies sie pojawia). */
  start: number;
  /** Pozycja psa przy drodze [m]. */
  s0: number;
  end: number;
  /** Strona drogi: 1 = prawa, -1 = lewa. */
  side: 1 | -1;
  /** Ile sekund pies goni, zanim da za wygrana [s]. */
  chaseS: number;
}

/** Traktor z przyczepa wlacza sie do ruchu przed rowerem i po kawalku skreca w pole. */
export interface TractorEvent {
  kind: "tractor";
  start: number;
  /** Rower mija s0 = traktor pojawia sie `gap` metrow przed nim. */
  s0: number;
  end: number;
  gap: number;
  /** Predkosc traktora [m/s] (12-15 km/h). */
  speed: number;
  /** Ile metrow przejedzie, zanim zjedzie z drogi. */
  stretch: number;
}

export type Encounter = DogEvent | TractorEvent;

export interface RouteEvents {
  wind: WindSeg[];
  rain: RainSeg[];
  encounters: Encounter[];
}

/** Pierwsze zdarzenia dopiero po dzialkach: pierwsza jazda startowym rowerem ma byc spokojna. */
const FIRST_S = 150;
/** Traktor dopiero dalej od startu: slabym rowerem trudno by go bylo wyprzedzic. */
const TRACTOR_MIN_S = 500;
export const WIND_RAMP = 40;
export const RAIN_RAMP = 35;
/** Pies pojawia sie tyle metrow przed swoja pozycja (widac go z daleka). */
const DOG_VISIBLE = 110;
const DOG_AFTER = 110;

const lerp = (r: () => number, a: number, b: number) => a + r() * (b - a);

/** Hash ziarna trasy i numeru jazdy; jazda 0 daje stale zdarzenia (testy). */
const mix = (trackSeed: number, rideSeed: number) =>
  (Math.imul(trackSeed | 0, 2654435761) ^ Math.imul((rideSeed | 0) + 0x9e3779b9, 40503) ^ 0x5bd1e995) >>> 0;

let cache: { key: string; ev: RouteEvents } | null = null;

export function generateRouteEvents(trackSeed: number, rideSeed: number, length: number): RouteEvents {
  const key = `${trackSeed}:${rideSeed}:${length}`;
  if (cache && cache.key === key) return cache.ev;
  const r = rng(mix(trackSeed, rideSeed));
  const wind: WindSeg[] = [];
  const rain: RainSeg[] = [];
  const encounters: Encounter[] = [];

  // wiatr: nieprzerwany pas odcinkow ze szczelinami; znak zmienia sie czesciej niz zostaje,
  // a w twarz jest nieco slabszy, bo opor rosnie z kwadratem (srednio ma byc obojetnie)
  let cur = FIRST_S - 30 + r() * 60;
  let sign = r() < 0.5 ? 1 : -1;
  while (cur < length) {
    cur += lerp(r, 40, 150);
    const len = lerp(r, 200, 500);
    sign = r() < 0.7 ? -sign : sign;
    const mag = sign < 0 ? lerp(r, 1.0, 1.9) : lerp(r, 2.5, 4.0);
    wind.push({ s0: cur, s1: cur + len, speed: sign * mag });
    cur += len;
  }

  // deszcz: rzadziej, dluzszymi pasami
  cur = 280 + r() * 300;
  while (cur < length) {
    const len = lerp(r, 250, 450);
    rain.push({ s0: cur, s1: cur + len, strength: lerp(r, 0.6, 1) });
    cur += len + lerp(r, 500, 1300);
  }

  // spotkania (pies / traktor): po jednym naraz, jedno po drugim
  cur = FIRST_S + 60 + r() * 100;
  while (cur < length) {
    const traktor = cur >= TRACTOR_MIN_S && r() < 0.3;
    if (traktor) {
      const gap = lerp(r, 38, 55);
      const stretch = lerp(r, 110, 170);
      encounters.push({ kind: "tractor", start: cur, s0: cur, end: cur + gap + stretch + 40, gap, speed: lerp(r, 3.3, 4.1), stretch });
      cur += gap + stretch + 40;
    } else {
      const s0 = cur + DOG_VISIBLE;
      encounters.push({ kind: "dog", start: cur, s0, end: s0 + DOG_AFTER, side: r() < 0.5 ? 1 : -1, chaseS: lerp(r, 6, 10) });
      cur = s0 + DOG_AFTER;
    }
    cur += lerp(r, 90, 230);
  }

  const ev = { wind, rain, encounters };
  cache = { key, ev };
  return ev;
}

/** Jedno wymuszone zdarzenie od pozycji s (tryb dev ?ev= oraz testy). */
export function forcedEvents(kind: "wind" | "wind-tail" | "rain" | "dog" | "tractor", s: number): RouteEvents {
  const ev: RouteEvents = { wind: [], rain: [], encounters: [] };
  if (kind === "wind") ev.wind.push({ s0: s - 20, s1: s + 900, speed: -3.4 });
  else if (kind === "wind-tail") ev.wind.push({ s0: s - 20, s1: s + 900, speed: 3.6 });
  else if (kind === "rain") ev.rain.push({ s0: s - 20, s1: s + 900, strength: 1 });
  else if (kind === "dog") ev.encounters.push({ kind: "dog", start: s, s0: s + 40, end: s + 400, side: 1, chaseS: 8 });
  else ev.encounters.push({ kind: "tractor", start: s, s0: s + 2, end: s + 400, gap: 16, speed: 3.6, stretch: 300 });
  return ev;
}

/** Poczatki wszystkich zdarzen, posortowane (do testu odstepow). */
export function eventStarts(ev: RouteEvents): number[] {
  return [...ev.wind.map((w) => w.s0), ...ev.rain.map((x) => x.s0), ...ev.encounters.map((e) => e.start)].sort((a, b) => a - b);
}
