// Znajdzki na trasie: monety, paczki i punkty dostawy. Czysta, deterministyczna logika
// z ziarna trasy (jak przeszkody): kazde zapytanie o okno [s0, s1] liczymy z hasha komorki,
// bez tablic na cala trase. Id sa stabilne (z numeru komorki), wiec sim i render zgadzaja sie
// co do tego, ktora moneta jest zebrana.
import { rng } from "./track";
import type { TrackCoin, TrackDelivery, TrackObstacle, TrackParcel } from "./types";

/** Dlugosc komorki z jedna grupa monet [m swiata]; z losowym polozeniem wychodzi grupa co ~110-190 m. */
export const COIN_CELL = 130;
/** Monety w grupie: 3-6, co COIN_GAP m wzdluz drogi. */
export const COIN_GAP = 4;
export const COIN_RADIUS = 0.95;
export const COIN_VALUE = 2;
/** Paczki: co ~560 m, pierwsza w okolicy 40-200 m. */
export const PARCEL_CELL = 560;
export const PARCEL_RADIUS = 1.0;
/** Dostawy: co ~480 m, pierwsza po 150 m (start spokojny, ale w zasiegu pierwszej jazdy), zeby paczka byla przed punktem dostawy. */
export const DELIVERY_CELL = 480;
export const DELIVERY_OFFSET = 150;
export const DELIVERY_RADIUS = 2.3;
export const DELIVERY_VALUE = 30;
export const CARRY_LIMIT = 3;
/** Postoj w pierscieniu potrzebny do oddania paczki [s swiata] i prog "stoi" [m/s]. */
export const DELIVERY_STOP_S = 0.7;
export const DELIVERY_STOP_SPEED = 1;
/** Pierwsze metry to dzialki: tam nic nie lezy (start spokojny). */
const START_CLEAR = 30;

export interface PickupDeps {
  seed: number;
  halfWidthAt(s: number): number;
  obstaclesBetween(s0: number, s1: number): TrackObstacle[];
  /** Pozycje punktow kontrolnych [m swiata]: wokol nich nie stawiamy dostaw (tablice, tloczno). */
  checkpointS: number[];
}

export interface Pickups {
  coinsBetween(s0: number, s1: number): TrackCoin[];
  parcelsBetween(s0: number, s1: number): TrackParcel[];
  deliveriesBetween(s0: number, s1: number): TrackDelivery[];
}

export function createPickups(deps: PickupDeps): Pickups {
  const { seed, halfWidthAt, obstaclesBetween, checkpointS } = deps;
  const cellRng = (salt: number, cell: number) => rng((seed * 2246822519 + salt * 3266489917 + cell * 668265263) >>> 0);

  /** Czy punkt (s, lateral) lezy na przeszkodzie (z zapasem na promien monety). */
  const onObstacle = (s: number, lateral: number, pad: number) => {
    for (const o of obstaclesBetween(s - 1.5, s + 1.5)) if (Math.abs(o.lateral - lateral) < o.radius + pad) return true;
    return false;
  };

  const coinsInCell = (cell: number): TrackCoin[] => {
    const r = cellRng(1, cell);
    const s0 = cell * COIN_CELL;
    const out: TrackCoin[] = [];
    if (r() < 0.12) return out; // czasem przerwa, zeby nie bylo mechanicznie
    const n = 3 + Math.floor(r() * 4);
    const start = s0 + 8 + r() * (COIN_CELL - 8 - n * COIN_GAP - 6);
    // najwezsza jezdnia na dlugosci grupy (nawierzchnia zmienia sie co 120 m): moneta zawsze na drodze
    let hw = Infinity;
    for (let k = 0; k < n; k++) hw = Math.min(hw, halfWidthAt(start + k * COIN_GAP));
    // Mieszamy przesuniecia: srodek (bot i leniwy gracz) tylko ok. 1/5 grup, reszta wymaga skretu.
    const offsets = [-0.62, -0.32, 0, 0.32, 0.62];
    const lateral = offsets[Math.floor(r() * offsets.length)] * hw;
    for (let k = 0; k < n; k++) {
      const s = start + k * COIN_GAP;
      if (s < START_CLEAR) continue;
      if (onObstacle(s, lateral, 0.5)) continue;
      out.push({ id: cell * 8 + k, s, lateral });
    }
    return out;
  };

  const parcelInCell = (cell: number): TrackParcel | null => {
    const r = cellRng(2, cell);
    const s = cell * PARCEL_CELL + 40 + r() * 160;
    if (s < START_CLEAR) return null;
    const hw = halfWidthAt(s);
    // Paczka lezy na jezdni, ale zawsze z boku od osi: trzeba odbic, a nie jechac na wprost.
    let lateral = (r() < 0.5 ? -1 : 1) * (0.25 + r() * 0.4) * hw;
    if (onObstacle(s, lateral, 0.7)) lateral = -lateral;
    if (onObstacle(s, lateral, 0.7)) return null;
    return { id: cell, s, lateral };
  };

  const deliveryInCell = (cell: number): TrackDelivery | null => {
    const r = cellRng(3, cell);
    const s = DELIVERY_OFFSET + cell * DELIVERY_CELL + r() * 110;
    for (const c of checkpointS) if (Math.abs(c - s) < 45) return null;
    const side: -1 | 1 = r() < 0.5 ? -1 : 1;
    // Srodek pierscienia przy krawedzi jezdni: stoi sie przy skrzynce, ale zostaje miejsce na kolo.
    const lateral = side * Math.max(0.6, halfWidthAt(s) - 0.7);
    return { id: cell, s, lateral, radius: DELIVERY_RADIUS, side };
  };

  return {
    coinsBetween(s0, s1) {
      const out: TrackCoin[] = [];
      for (let cell = Math.max(0, Math.floor(s0 / COIN_CELL) - 1); cell * COIN_CELL <= s1; cell++) {
        for (const c of coinsInCell(cell)) if (c.s >= s0 && c.s <= s1) out.push(c);
      }
      return out;
    },
    parcelsBetween(s0, s1) {
      const out: TrackParcel[] = [];
      for (let cell = Math.max(0, Math.floor((s0 - 200) / PARCEL_CELL)); cell * PARCEL_CELL <= s1; cell++) {
        const p = parcelInCell(cell);
        if (p && p.s >= s0 && p.s <= s1) out.push(p);
      }
      return out;
    },
    deliveriesBetween(s0, s1) {
      const out: TrackDelivery[] = [];
      for (let cell = Math.max(0, Math.floor((s0 - DELIVERY_OFFSET - 110) / DELIVERY_CELL)); DELIVERY_OFFSET + cell * DELIVERY_CELL <= s1; cell++) {
        const d = deliveryInCell(cell);
        if (d && d.s >= s0 && d.s <= s1) out.push(d);
      }
      return out;
    },
  };
}
