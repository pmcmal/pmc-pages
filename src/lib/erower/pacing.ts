// Automatyczne tempo jazdy ("Auto"): na pustych odcinkach symulacja robi wiecej krokow na klatke,
// a przed tym, co wymaga gracza (pies, traktor, paczka, dostawa, punkt kontrolny, pusta bateria),
// plynnie wraca do x1. Czysta logika bez DOM i three.js. Krok fizyki (STEP) sie nie zmienia,
// wiec wynik jazdy i ekonomia sa identyczne jak w x1 - skraca sie tylko czas przed ekranem.
import { getPickupProgress } from "./sim/ride";
import { TRACTOR_LENGTH } from "./sim/events-sim";
import { CARRY_LIMIT, COIN_RADIUS } from "./track-pickups";
import type { RideContext, RideInput, RideState, TrackCoin, TrackDelivery, TrackParcel } from "./types";

/** Najwyzsze automatyczne tempo (40 krokow na klatke przy 60 FPS). */
export const MAX_TEMPO = 40;
/** Monety nie zatrzymuja jazdy, tylko ja zwalniaja: tyle da sie jeszcze trafic skretem. */
export const COIN_TEMPO = 14;
/** Gracz trzyma skret: chce celowac, wiec nie pedzimy. */
const STEER_TEMPO = 8;
/** Pies juz zostal w tyle albo gracz siedzi za traktorem i nie wyprzedza. */
const WAITING_TEMPO = 8;
const OFFROAD_TEMPO = 3;
/** Od tej przerwy [m] pies nie jest juz grozny (sim uznaje ucieczke przy 22 m). */
const DOG_SAFE_GAP = 7;
/** Najdluzszy pokaz pogoni w x1 [s realne]; potem wynik widac i w szybszym tempie. */
const DOG_X1_S = 2.5;
/** Po tylu sekundach (realnych) za traktorem uznajemy, ze gracz nie chce wyprzedzac. */
const FOLLOW_PATIENCE = 2;
/**
 * Hamowanie przed celem: dozwolone tempo = podloga + K * odleglosc / predkosc. Dzieki temu
 * tempo maleje wykladniczo (stala K na sekunde realna) bez wzgledu na predkosc roweru.
 */
const K = 6;
/** Ograniczenia tempa zmian [1/s realna, w skali logarytmicznej]: bez skokow obrazu. */
const RATE_UP = 4;
const RATE_DOWN = 9;
/** Pierwsze sekundy swiata to prezentacja roweru i ruszanie. */
const INTRO_S = 3.5;
/** Rower (prawie) stoi: ruszanie i zatrzymanie w przyspieszeniu byly nieczytelne. */
export const STOPPED_SPEED = 1.5;
/** Ostatnie sekundy swiata na baterii ogladamy w x1. */
const BATTERY_LAST_S = 3;
const LOOK_AHEAD = 320;
/**
 * Bardzo dluga jazda (koniec gry) nie zmiesci sie w 3 minutach, jesli kazde spotkanie idzie w x1.
 * Po tylu sekundach realnych powtorki (kolejny pies, paczka, dostawa) stopniowo ida szybciej,
 * do LONG_RIDE_TEMPO. Hamulec nadal daje x1.
 */
export const CONDENSE_FROM_S = 100;
const CONDENSE_RAMP_S = 30;
export const LONG_RIDE_TEMPO = 3;

export interface Pacer {
  /** Aktualne tempo (liczba rzeczywista >= 1). */
  scale: number;
  /** Realny czas jazdy [s]. */
  real: number;
  followT: number;
  dogT: number;
  winFrom: number;
  winTo: number;
  coins: TrackCoin[];
  parcels: TrackParcel[];
  deliveries: TrackDelivery[];
  lastEnergy: number;
  lastTime: number;
  /** Zuzycie baterii [Wh na sekunde swiata], wygladzone. */
  drain: number;
}

export function createPacer(): Pacer {
  return { scale: 1, real: 0, followT: 0, dogT: 0, winFrom: 0, winTo: -1, coins: [], parcels: [], deliveries: [], lastEnergy: -1, lastTime: 0, drain: 0 };
}

/** Cel tempa dla biezacego stanu (bez wygladzania). Wolane raz na klatke. */
function targetTempo(p: Pacer, state: RideState, input: RideInput, ctx: RideContext, frameDt: number): number {
  const s = state.s;
  const v = Math.max(3, state.speed);
  const track = ctx.track;

  if (state.speed < STOPPED_SPEED || state.time < INTRO_S || input.brake > 0.1) return 1;

  p.real += frameDt;
  const late = Math.min(1, Math.max(0, (p.real - CONDENSE_FROM_S) / CONDENSE_RAMP_S));
  /** Tempo przy spotkaniu: x1, w bardzo dlugiej jezdzie do LONG_RIDE_TEMPO. */
  const meet = 1 + (LONG_RIDE_TEMPO - 1) * late;
  let t = MAX_TEMPO;
  /** Cel za `dist` metrow (<= 0 = juz): zwalniaj do `floor`, na miejscu bedac `lead` m wczesniej. */
  const near = (dist: number, lead: number, floor = 1, closing = v) => {
    const a = floor + (K * Math.max(0, dist - lead)) / closing;
    if (a < t) t = a;
  };

  if (Math.abs(state.lateral) > track.halfWidthAt(s)) near(0, 0, OFFROAD_TEMPO);
  if (Math.abs(input.steer) > 0.3) near(0, 0, STEER_TEMPO);

  // punkty kontrolne: dojazd i chwila za tablica
  const cps = track.checkpoints;
  for (let i = 0; i < cps.length; i++) {
    const d = cps[i].s - s;
    if (d > -2) {
      near(d, 3, meet);
      break;
    }
  }

  // znajdzki: okno odswiezane co kilkaset metrow, zeby nie alokowac co klatke
  if (s < p.winFrom || s + LOOK_AHEAD > p.winTo) {
    p.winFrom = s;
    p.winTo = s + LOOK_AHEAD * 2;
    p.coins = track.coinsBetween(s - 2, p.winTo);
    p.parcels = track.parcelsBetween(s - 2, p.winTo);
    p.deliveries = track.deliveriesBetween(s - 6, p.winTo);
  }
  const pk = getPickupProgress(state);
  if (pk) {
    for (const c of p.coins) {
      // moneta na wprost zbierze sie sama: zwalniamy tylko, gdy trzeba do niej odbic
      if (c.s < s || pk.collectedCoins.has(c.id) || Math.abs(c.lateral - state.lateral) < COIN_RADIUS * 0.7) continue;
      near(c.s - s, 8, COIN_TEMPO);
      break;
    }
    // przy pelnym bagazniku paczki i tak sie nie wezmie
    if (pk.carried < CARRY_LIMIT) {
      for (const c of p.parcels) {
        if (c.s < s - 1 || pk.collectedParcels.has(c.id)) continue;
        near(c.s - s, 3, meet);
        break;
      }
    }
    // dostawa liczy sie tylko z paczka
    if (pk.carried > 0) {
      for (const d of p.deliveries) {
        if (d.s + d.radius < s || pk.doneDeliveries.has(d.id)) continue;
        near(d.s - s, d.radius + 1, meet);
        break;
      }
    }
  }

  const dog = state.dog;
  p.dogT = dog?.active && dog.mode === 2 ? p.dogT + frameDt : 0;
  if (dog?.active) {
    // czeka przy drodze: rusza 4 m po minieciu, wiec zwalniamy przed nim
    if (dog.mode === 1) near(dog.s + 4 - s, 2, meet);
    else if (dog.mode === 2) near(0, 0, s - dog.s < DOG_SAFE_GAP && p.dogT < DOG_X1_S ? meet : WAITING_TEMPO);
    else if (dog.mode === 3) near(0, 0, 2);
  }

  const tr = state.tractor;
  let behind = false;
  if (tr?.active && s < tr.s + TRACTOR_LENGTH + 1.5) {
    const gap = tr.s - s;
    behind = gap < 9;
    // zblizamy sie z roznica predkosci, nie z pelna predkoscia roweru
    near(gap, 9, p.followT > FOLLOW_PATIENCE ? WAITING_TEMPO : meet, Math.max(1.5, v - tr.speed));
  }
  p.followT = behind ? p.followT + frameDt : 0;

  // bateria: z tempa zuzycia zgadujemy, ile jazdy zostalo
  const used = p.lastEnergy - state.energyWh;
  const dtw = state.time - p.lastTime;
  if (p.lastEnergy >= 0 && dtw > 0) p.drain += (Math.max(0, used / dtw) - p.drain) * Math.min(1, dtw / 3);
  p.lastEnergy = state.energyWh;
  p.lastTime = state.time;
  if (p.drain > 1e-6) near((state.energyWh / p.drain) * v, BATTERY_LAST_S * v);

  return Math.max(1, t);
}

/**
 * Nowe tempo na te klatke (frameDt = realny czas klatki). Mutuje pacer i zwraca pacer.scale.
 * Przy staniu wraca do x1 od razu, poza tym zmienia sie plynnie.
 */
export function updatePacer(p: Pacer, state: RideState, input: RideInput, ctx: RideContext, frameDt: number): number {
  const target = targetTempo(p, state, input, ctx, frameDt);
  if (state.speed < STOPPED_SPEED) p.scale = 1;
  else if (target > p.scale) p.scale = Math.min(target, p.scale * Math.exp(RATE_UP * frameDt));
  else p.scale = Math.max(target, p.scale * Math.exp(-RATE_DOWN * frameDt));
  return p.scale;
}

/**
 * Skret na krok sim: w przyspieszeniu dzielimy przez tempo^0,75. Pelne dzielenie przez tempo
 * (jak dawniej) dawalo przy x8 za leniwy skret wzgledem tego, jak szybko nadjezdzaja rzeczy.
 */
export const steerForTempo = (steer: number, scale: number): number => (scale > 1 ? steer / Math.pow(scale, 0.75) : steer);
