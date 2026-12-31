// Test balansu: prosty bot (pedal 1, wspomaganie 2, trzyma srodek drogi) jedzie po
// trasie createTrack(1990) az do konca jazdy (pusta bateria = koniec od razu).
// Zasiegi [km GRY] musza mieszczac sie w widelkach z docs, a czas jazdy swiata w widelkach nizej.
import { describe, expect, it } from "vitest";
import { createTrack } from "../track";
import type { BikeBuild, RideContext, RideInput } from "../types";
import { computeStats } from "./bike";
import { makePart } from "./catalog";
import { createRide, stepRide, summarize } from "./ride";

const track = createTrack(1990);

export function buildFrom(ids: [string, string, string, string, string], condition?: number): BikeBuild {
  const [frame, motor, battery, controller, tires] = ids.map((id, i) => makePart(id, i + 1, condition)) as never[];
  return { frame, motor, battery, controller, tires };
}

export function botRide(build: BikeBuild, assist = 2, dt = 0.25) {
  const ctx: RideContext = { stats: computeStats(build), track };
  const state = createRide(ctx);
  const input: RideInput = { steer: 0, pedal: 1, brake: 0, assist };
  for (let i = 0; i < 4_000_000 && !state.finished; i++) {
    input.steer = Math.max(-1, Math.min(1, -state.lateral * 0.5));
    stepRide(state, input, dt, ctx);
  }
  const sum = summarize(state, ctx);
  // km gry, czas swiata [s] (realny czas jazdy) i czas gry [s]
  return { km: sum.distance / 1000, worldS: state.time, gameS: sum.time };
}

export const botDistanceKm = (build: BikeBuild, assist = 2, dt = 0.25): number => botRide(build, assist, dt).km;

const START = ["wigry", "wkretarka", "zelowe", "ster15", "lyse"] as const;
const TIER1 = ["goral", "hub250", "laptopowe", "ster22", "trekkingowe"] as const;
const TIER2 = ["trekking", "hub500", "pack48", "ster30", "terenowe"] as const;
const TIER2_52 = ["trekking", "mid350", "pack52", "ster22", "pancerne"] as const;
const TIER3 = ["cargo", "mid750", "lifepo48", "ster22", "pancerne"] as const;

describe("balans (bot)", () => {
  it.each([
    ["start", START, 4, 7],
    ["tier 1", TIER1, 15, 30],
    ["tier 2", TIER2, 25, 50],
    ["tier 2+ (pakiet 52 V)", TIER2_52, 60, 110],
    ["tier 3", TIER3, 120, Infinity],
  ])("%s", (_n, ids, lo, hi) => {
    const km = botDistanceKm(buildFrom([...ids] as [string, string, string, string, string]));
    expect(km).toBeGreaterThanOrEqual(lo);
    expect(km).toBeLessThanOrEqual(hi);
  });
});

describe("czas jazdy bota (swiat, realne sekundy)", () => {
  it("start: 45 s .. 4 min", () => {
    const r = botRide(buildFrom([...START] as [string, string, string, string, string]));
    expect(r.worldS).toBeGreaterThanOrEqual(45);
    expect(r.worldS).toBeLessThanOrEqual(4 * 60);
  });
  it("tier 3: najwyzej 20 min", () => {
    const r = botRide(buildFrom([...TIER3] as [string, string, string, string, string]));
    expect(r.worldS).toBeLessThanOrEqual(20 * 60);
  });
  it("czas gry = czas swiata * skala, srednia gry to realne km/h", () => {
    const r = botRide(buildFrom([...TIER1] as [string, string, string, string, string]));
    expect(r.gameS).toBeCloseTo(r.worldS * 20, 0);
    const avgKmh = r.km / (r.gameS / 3600);
    expect(avgKmh).toBeGreaterThan(8);
    expect(avgKmh).toBeLessThan(35);
  });
});
