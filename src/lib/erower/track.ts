// Trasa testowa: z dzialek przez wies do miasteczka i dalej. Generowana z ziarna,
// deterministyczna - ta sama dla fizyki (nachylenie, nawierzchnia, przeszkody)
// i dla renderu 3D (punkty drogi). Probkujemy co STEP metrow raz przy tworzeniu,
// a potem tylko interpolujemy, bo render pyta o tysiace punktow na klatke.
import { HEIGHT_EXAGGERATION, MAP_SCALE, worldFromGameKm } from "./scale";
import { createPickups } from "./track-pickups";
import type { Surface, TrackCheckpoint, TrackCoin, TrackDelivery, TrackObstacle, TrackParcel, TrackPoint } from "./types";

export const STEP = 1;
/** Dlugosc trasy [m swiata]: 150 km gry. Dalej niz dojedzie najlepszy rower w grze. */
export const TRACK_LENGTH = worldFromGameKm(150);
/** Dlugosc odcinka o jednej nawierzchni [m]. */
const SEGMENT = 120;
/** Dlugosc odcinka z przeszkodami [m]; krotszy, zeby przeszkoda trafiala sie co kilka sekund jazdy. */
const OBSTACLE_SEGMENT = 60;
/** Dzialki: pierwsze metry trasy to ziemia bez przeszkod. */
const PLOTS_END = 100;
/**
 * Odcinki nad woda (jezioro 25 km gry, morze 120 km gry): plaska droga na +-halfLength [m swiata].
 * Render bierze stad srodki zbiornikow; zbiornik musi byc krotszy niz plaski odcinek.
 */
export const WATERFRONTS = [
  { id: "lake", s: worldFromGameKm(25), halfLength: 170 },
  { id: "sea", s: worldFromGameKm(120), halfLength: 450 },
] as const;

export interface Track {
  seed: number;
  length: number;
  pointAt(s: number): TrackPoint;
  /** Wysokosc do renderu: fizyczna * HEIGHT_EXAGGERATION (pagorki maja byc widoczne). */
  heightAt(s: number): number;
  /** Nachylenie FIZYCZNE dh/ds (np. 0.05 = 5%), bez przesady wysokosci; dla fizyki jazdy. */
  slopeAt(s: number): number;
  surfaceAt(s: number): Surface;
  /** Polowa szerokosci jezdni [m] (poza nia pobocze/trawa). */
  halfWidthAt(s: number): number;
  obstaclesBetween(s0: number, s1: number): TrackObstacle[];
  /** Monety, paczki i punkty dostawy w oknie [s0, s1] (track-pickups.ts). */
  coinsBetween(s0: number, s1: number): TrackCoin[];
  parcelsBetween(s0: number, s1: number): TrackParcel[];
  deliveriesBetween(s0: number, s1: number): TrackDelivery[];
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

const CHECKPOINTS: Array<Omit<TrackCheckpoint, "s"> & { km: number }> = [ // km GRY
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

  // Wysokosc fizyczna h_p(s): dlugosci fal i amplitudy z oryginalnej trasy 150 km
  // podzielone przez MAP_SCALE, wiec nachylenia sa te same co w skali 1:1.
  // Amplitudy dobrane tak, by nachylenia rzadko przekraczaly ~8% (podjazd pod wiatrak to wyjatek).
  const sc = (v: number) => v / MAP_SCALE;
  const hill = waves(seed, [
    [sc(9000), sc(35)],
    [sc(2400), sc(12)],
    [sc(700), sc(3)],
  ]);
  const windmillS = sc(8000);
  // W okolicy wiatraka bazowe pagorki sa wygaszane do stalej wysokosci, bo
  // inaczej potrafily "zjesc" podjazd (dolina akurat pod wzgorzem).
  const base = hill(windmillS - sc(2500));
  const hills = (s: number) => {
    const w = Math.exp(-(((s - windmillS) / sc(3000)) ** 4));
    const d = (s - windmillS) / sc(900);
    return hill(s) * (1 - w) + base * w + sc(28) * Math.exp(-d * d);
  };
  // Nad jeziorem i morzem droga jest plaska (jak bulwar): woda ma staly poziom, a pagorki
  // +-10 m w renderze chowaly ja pod brzegiem na jednym koncu i stawialy nad droga na drugim.
  const physHeight = (s: number) => {
    let h = hills(s);
    for (const wf of WATERFRONTS) {
      const w = Math.exp(-(((s - wf.s) / wf.halfLength) ** 8));
      h = h * (1 - w) + hills(wf.s) * w;
    }
    return h;
  };
  // Zakrety: krzywizna jako szum. Fale 600/250 m i amplitudy dobrane tak, by
  // promien skretu nie spadl ponizej ~65 m (test); dzialki (pierwsze ~150 m) prosto.
  const curve = waves(seed + 7, [
    [600, 0.0085],
    [250, 0.0065],
  ]);

  let x = 0;
  let z = 0;
  let heading = 0;
  const hp = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s = i * STEP;
    xs[i] = x;
    zs[i] = z;
    hp[i] = physHeight(s);
    ys[i] = hp[i] * HEIGHT_EXAGGERATION;
    hs[i] = heading;
    const k = curve(s) * Math.min(1, s / 150);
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
    if (s < PLOTS_END) return "dirt"; // droga przez dzialki
    const seg = Math.floor(s / SEGMENT);
    const r = hash01(seed, seg);
    if (s > worldFromGameKm(60)) return r < 0.85 ? "asphalt" : "gravel"; // blizej miasta lepsze drogi
    return r < 0.62 ? "asphalt" : r < 0.88 ? "gravel" : "dirt";
  };

  const halfWidthAt = (s: number) => {
    const surf = surfaceAt(s);
    return surf === "asphalt" ? 3 : surf === "gravel" ? 2.4 : 1.8;
  };

  // Przeszkody: 1 / 1-2 / 2-3 na odcinek 60 m (asfalt / szuter / ziemia), czyli
  // jedna co kilka-kilkanascie sekund jazdy. Liczone per odcinek z hasha, wiec zapytanie o dowolne okno jest tanie i powtarzalne.
  const obstaclesInSegment = (seg: number): TrackObstacle[] => {
    const r = rng((seed * 2654435761 + seg * 40503) >>> 0);
    const s0 = seg * OBSTACLE_SEGMENT;
    if (s0 < PLOTS_END) return []; // czysty start na dzialkach
    const surf = surfaceAt(s0 + OBSTACLE_SEGMENT / 2);
    const count = surf === "asphalt" ? 1 : surf === "gravel" ? 1 + Math.floor(r() * 2) : 2 + Math.floor(r() * 2);
    const out: TrackObstacle[] = [];
    for (let i = 0; i < count; i++) {
      const s = s0 + r() * OBSTACLE_SEGMENT;
      const kindR = r();
      const kind: TrackObstacle["kind"] = kindR < 0.45 ? "pothole" : kindR < 0.8 ? "puddle" : "bump";
      const hw = halfWidthAt(s);
      out.push({ kind, s, lateral: (r() * 2 - 1) * hw * 0.8, radius: kind === "puddle" ? 0.9 : 0.45 });
    }
    return out;
  };

  const checkpoints = CHECKPOINTS.map(({ km, ...c }) => ({ ...c, s: worldFromGameKm(km) }));
  const obstaclesBetween = (a: number, b: number) => {
    const out: TrackObstacle[] = [];
    for (let seg = Math.floor(Math.max(a, 0) / OBSTACLE_SEGMENT); seg * OBSTACLE_SEGMENT <= b; seg++) {
      for (const o of obstaclesInSegment(seg)) if (o.s >= a && o.s <= b) out.push(o);
    }
    return out;
  };
  const pickups = createPickups({ seed, halfWidthAt, obstaclesBetween, checkpointS: checkpoints.map((c) => c.s) });

  return {
    seed,
    length: TRACK_LENGTH,
    pointAt: (s) => ({ x: lerpArr(xs, s), y: lerpArr(ys, s), z: lerpArr(zs, s), heading: lerpArr(hs, s) }),
    heightAt: (s) => lerpArr(ys, s),
    slopeAt: (s) => (lerpArr(hp, s + STEP / 2) - lerpArr(hp, s - STEP / 2)) / STEP,
    surfaceAt,
    halfWidthAt,
    obstaclesBetween,
    coinsBetween: pickups.coinsBetween,
    parcelsBetween: pickups.parcelsBetween,
    deliveriesBetween: pickups.deliveriesBetween,
    checkpoints,
  };
}
