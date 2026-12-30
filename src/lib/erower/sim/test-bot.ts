// Bot do testow balansu i przejscia gry (nie importowany przez aplikacje): pedaluje caly czas,
// trzyma srodek drogi i jedzie po trasie createTrack(1990) do konca jazdy.
import { createTrack } from "../track";
import type { BikeBuild, RideContext, RideInput, RideSummary } from "../types";
import { computeStats } from "./bike";
import { createRide, stepRide, summarize } from "./ride";

const track = createTrack(1990);

/** Limit krokow: 2 h jazdy swiata przy dt 0.25 (zadna sensowna jazda nie trwa dluzej). */
const MAX_STEPS = 28_800;

export function botRideFull(build: BikeBuild, assist = 2, dt = 0.25): { summary: RideSummary; worldS: number } {
  const ctx: RideContext = { stats: computeStats(build), track };
  const state = createRide(ctx);
  const input: RideInput = { steer: 0, pedal: 1, brake: 0, assist };
  for (let i = 0; i < MAX_STEPS && !state.finished; i++) {
    input.steer = Math.max(-1, Math.min(1, -state.lateral * 0.5));
    stepRide(state, input, dt, ctx);
  }
  return { summary: summarize(state, ctx), worldS: state.time };
}
