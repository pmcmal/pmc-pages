// Trasa testowa: z dzialek przez wies do miasteczka i dalej. Generowana z ziarna,
// deterministyczna - ta sama dla fizyki (nachylenie, nawierzchnia, przeszkody)
// i dla renderu 3D (punkty drogi). Probkujemy co STEP metrow raz przy tworzeniu,
// a potem tylko interpolujemy, bo render pyta o tysiace punktow na klatke.
import type { Surface, TrackCheckpoint, TrackObstacle, TrackPoint } from "./types";

export const STEP = 5;
/** Dlugosc trasy [m]. Dalej niz dojedzie najlepszy rower w grze. */
export const TRACK_LENGTH = 150_000;
/** Dlugosc odcinka o jednej nawierzchni [m]. */
const SEGMENT = 400;

export interface Track {
  seed: number;
  length: number;
  pointAt(s: number): TrackPoint;
  heightAt(s: number): number;
  /** Nachylenie dh/ds (np. 0.05 = 5%). */
  slopeAt(s: number): number;
  surfaceAt(s: number): Surface;
  /** Polowa szerokosci jezdni [m] (poza nia pobocze/trawa). */
  halfWidthAt(s: number): number;
  obstaclesBetween(s0: number, s1: number): TrackObstacle[];
  checkpoints: TrackCheckpoint[];
}

/** mulberry32: maly, szybki PRNG; Math.random nie da sie zasiac. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash liczby calkowitej -> 0..1 (dla odcinkow, bez trzymania tablic). */
function hash01(seed: number, i: number): number {
  return rng((seed * 374761393 + i * 668265263) >>> 0)();
}

/** Gladki szum 1D: suma sinusow o losowych fazach (wystarczy do pagorkow i zakretow). */
function waves(seed: number, octaves: Array<[wavelength: number, amplitude: number]>) {
  const r = rng(seed);
  const phases = octaves.map(() => r() * Math.PI * 2);
  return (s: number) =>
    octaves.reduce((acc, [wl, amp], i) => acc + amp * Math.sin((s / wl) * Math.PI * 2 + phases[i]), 0);
}

const CHECKPOINTS: Array<Omit<TrackCheckpoint, "s"> & { km: number }> = [
  { id: "sklep", nameKey: "erower.places.shop", km: 3 },
  { id: "wiatrak", nameKey: "erower.places.windmill", km: 8 },
  { id: "miasteczko", nameKey: "erower.places.town", km: 15 },
  { id: "jezioro", nameKey: "erower.places.lake", km: 25 },
  { id: "powiat", nameKey: "erower.places.county", km: 40 },
  { id: "miasto", nameKey: "erower.places.city", km: 70 },
  { id: "morze", nameKey: "erower.places.sea", km: 120 },
];

export function createTrack(seed = 1990): Track {
  const n = Math.floor(TRACK_LENGTH / STEP) + 1;
  const xs = new Float32Array(n);
  const ys = new Float32Array(n);
  const zs = new Float32Array(n);
  const hs = new Float32Array(n);

  // Wysokosc: dlugie pagorki + krotsze garby. Amplitudy dobrane tak, by
  // nachylenia rzadko przekraczaly ~8% (podjazd "pod wiatrak" jest wyjatkiem).
  const hill = waves(seed, [
    [9000, 35],
    [2400, 12],
    [700, 3],
  ]);
  const windmillS = 8000;
  // W okolicy wiatraka bazowe pagorki sa wygaszane do stalej wysokosci, bo
  // inaczej potrafily "zjesc" podjazd (dolina akurat pod wzgorzem).
  const base = hill(windmillS - 2500);
  const height = (s: number) => {
    const w = Math.exp(-(((s - windmillS) / 3000) ** 4));
    const d = (s - windmillS) / 900;
    return hill(s) * (1 - w) + base * w + 28 * Math.exp(-d * d);
  };
  // Zakrety: krzywizna jako szum; na dzialkach (pierwszy km) prawie prosto.
  const curve = waves(seed + 7, [
    [3000, 0.0016],
    [900, 0.0022],
  ]);

  let x = 0;
  let z = 0;
  let heading = 0;
  for (let i = 0; i < n; i++) {
    const s = i * STEP;
    xs[i] = x;
    zs[i] = z;
    ys[i] = height(s);
    hs[i] = heading;
    const k = curve(s) * Math.min(1, s / 1000);
    heading += k * STEP;
    x += Math.sin(heading) * STEP;
    z += Math.cos(heading) * STEP;
  }

  const clampS = (s: number) => Math.min(Math.max(s, 0), TRACK_LENGTH);
  const lerpArr = (arr: Float32Array, s: number) => {
    const f = clampS(s) / STEP;
    const i = Math.min(Math.floor(f), n - 2);
    const t = f - i;
    return arr[i] + (arr[i + 1] - arr[i]) * t;
  };

  const surfaceAt = (s: number): Surface => {
    if (s < 1000) return "dirt"; // droga przez dzialki
    const seg = Math.floor(s / SEGMENT);
    const r = hash01(seed, seg);
    if (s > 60_000) return r < 0.85 ? "asphalt" : "gravel"; // blizej miasta lepsze drogi
    return r < 0.62 ? "asphalt" : r < 0.88 ? "gravel" : "dirt";
  };

  const halfWidthAt = (s: number) => {
    const surf = surfaceAt(s);
    return surf === "asphalt" ? 3 : surf === "gravel" ? 2.4 : 1.8;
  };

  // Przeszkody: ~4 na km, gesciej na gorszych nawierzchniach. Liczone per
  // odcinek z hasha, wiec zapytanie o dowolne okno jest tanie i powtarzalne.
  const obstaclesInSegment = (seg: number): TrackObstacle[] => {
    const r = rng((seed * 2654435761 + seg * 40503) >>> 0);
    const s0 = seg * SEGMENT;
    if (s0 < 150) return []; // czysty start
    const surf = surfaceAt(s0 + SEGMENT / 2);
    const count = surf === "asphalt" ? 1 : surf === "gravel" ? 2 : 3;
    const out: TrackObstacle[] = [];
    for (let i = 0; i < count; i++) {
      const s = s0 + r() * SEGMENT;
      const kindR = r();
      const kind: TrackObstacle["kind"] = kindR < 0.45 ? "pothole" : kindR < 0.8 ? "puddle" : "bump";
      const hw = halfWidthAt(s);
      out.push({ kind, s, lateral: (r() * 2 - 1) * hw * 0.8, radius: kind === "puddle" ? 0.9 : 0.45 });
    }
    return out;
  };

  return {
    seed,
    length: TRACK_LENGTH,
    pointAt: (s) => ({ x: lerpArr(xs, s), y: lerpArr(ys, s), z: lerpArr(zs, s), heading: lerpArr(hs, s) }),
    heightAt: (s) => lerpArr(ys, s),
    slopeAt: (s) => (lerpArr(ys, s + STEP / 2) - lerpArr(ys, s - STEP / 2)) / STEP,
    surfaceAt,
    halfWidthAt,
    obstaclesBetween: (a, b) => {
      const out: TrackObstacle[] = [];
      for (let seg = Math.floor(Math.max(a, 0) / SEGMENT); seg * SEGMENT <= b; seg++) {
        for (const o of obstaclesInSegment(seg)) if (o.s >= a && o.s <= b) out.push(o);
      }
      return out;
    },
    checkpoints: CHECKPOINTS.map(({ km, ...c }) => ({ ...c, s: km * 1000 })),
  };
}
