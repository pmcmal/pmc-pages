// Rozliczenie jazdy w jednym miejscu: statystyki, rekordy, wyzwania, zuzycie, nowy targ.
// Czysta funkcja, zeby ekran wyniku mogl policzyc ja raz (memo) i zapisac raz (efekt z guardem).
import type { RideSummary, SaveState } from "../types";
import { computeStats } from "./bike";
import { award, checkRide, type Challenge } from "./challenges";
import { applyWear, refreshMarket, RIDE_PAY_PER_KM } from "./economy";

export interface RideOutcome {
  save: SaveState;
  completed: Challenge[];
  /** Nowy rekord dystansu (ogolny). */
  record: boolean;
  /** Zarobek z nagrod za wyzwania [zl]. */
  reward: number;
  /** Zaplata za kursy (km jazdy) [zl]. */
  pay: number;
  /** Premia z monet i dostaw [zl] (summary.bonusMoney). */
  bonus: number;
}

export function processRide(save: SaveState, summary: RideSummary): RideOutcome {
  const bikeMass = computeStats(save.build).mass;
  const completed = checkRide(save, { summary, bikeMass });
  const record = summary.distance > save.bestDistance && summary.distance > 0;
  let next: SaveState = {
    ...save,
    ridesCount: save.ridesCount + 1,
    bestDistance: Math.max(save.bestDistance, summary.distance),
    bikeBestDistance: Math.max(save.bikeBestDistance ?? 0, summary.distance),
    build: applyWear(save.build, summary),
  };
  const before = next.money;
  next = award(next, completed);
  const reward = next.money - before;
  const pay = Math.round((summary.distance / 1000) * RIDE_PAY_PER_KM);
  const bonus = Math.max(0, Math.round(summary.bonusMoney ?? 0));
  next = refreshMarket({ ...next, money: next.money + pay + bonus });
  return { save: next, completed, record, reward, pay, bonus };
}
