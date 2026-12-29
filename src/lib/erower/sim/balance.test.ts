// Test balansu: prosty bot (pedal 1, wspomaganie 2, trzyma srodek drogi) jedzie po
// trasie createTrack(1990) az do konca jazdy. Zasiegi musza mieszczac sie w widelkach z docs.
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

export function botDistanceKm(build: BikeBuild, assist = 2, dt = 0.25): number {
  const ctx: RideContext = { stats: computeStats(build), track };
  const state = createRide(ctx);
  const input: RideInput = { steer: 0, pedal: 1, brake: 0, assist };
  for (let i = 0; i < 4_000_000 && !state.finished; i++) {
    input.steer = Math.max(-1, Math.min(1, -state.lateral * 0.5));
    stepRide(state, input, dt, ctx);
  }
  return summarize(state, ctx).distance / 1000;
}

const START = ["wigry", "wkretarka", "zelowe", "ster15", "lyse"] as const;
const TIER1 = ["goral", "hub250", "laptopowe", "ster22", "trekkingowe"] as const;
const TIER2 = ["trekking", "hub500", "pack48", "ster30", "terenowe"] as const;
const TIER3 = ["cargo", "mid750", "lifepo48", "ster22", "pancerne"] as const;

describe("balans (bot)", () => {
  it.each([
    ["start", START, 4, 7],
    ["tier 1", TIER1, 15, 30],
    ["tier 2", TIER2, 35, 60],
    ["tier 3", TIER3, 120, Infinity],
  ])("%s", (_n, ids, lo, hi) => {
    const km = botDistanceKm(buildFrom([...ids] as [string, string, string, string, string]));
    expect(km).toBeGreaterThanOrEqual(lo);
    expect(km).toBeLessThanOrEqual(hi);
  });
});
