import { describe, expect, it } from "vitest";
import { CONDENSE_FROM_S, LONG_RIDE_TEMPO, MAX_TEMPO, createPacer, steerForTempo, updatePacer } from "./pacing";
import { computeStats } from "./sim/bike";
import { makePart } from "./sim/catalog";
import { createRide, getPickupProgress, stepRide, summarize } from "./sim/ride";
import { createTrack } from "./track";
import { CARRY_LIMIT } from "./track-pickups";
import type { BikeBuild, RideContext, RideInput } from "./types";

const track = createTrack(1990);
const STEP = 1 / 60;
const FRAME = 1 / 60;

const build = (...ids: string[]) => {
  const [frame, motor, battery, controller, tires] = ids.map((id, i) => makePart(id, i + 1));
  return { frame, motor, battery, controller, tires } as BikeBuild;
};

// rowery z poczatku, srodka i konca gry (najdluzsze zasiegi)
const BIKES = {
  start: build("wigry", "wkretarka", "zelowe", "ster15", "lyse"),
  mid: build("trekking", "hub250", "pack48", "ster22", "trekkingowe"),
  late: build("trekking", "hub250", "lifepo48", "ster30", "pancerne"),
  sea: build("cargo", "hub250", "lifepo48", "ster30", "slick"),
};

/** Jazda jak w RideView: tempo z pacera, tyle krokow sim na klatke. Bot trzyma srodek i pedaluje. */
function pacedRide(b: BikeBuild, rideSeed = 0, check?: (scale: number, state: ReturnType<typeof createRide>, real: number) => void) {
  const ctx: RideContext = { stats: computeStats(b), track, rideSeed };
  const state = createRide(ctx);
  const input: RideInput = { steer: 0, pedal: 1, brake: 0, assist: 2 };
  const pacer = createPacer();
  let acc = 0;
  let real = 0;
  while (!state.finished && real < 3600) {
    const scale = updatePacer(pacer, state, input, ctx, FRAME);
    check?.(scale, state, real);
    acc += FRAME * scale;
    real += FRAME;
    while (acc >= STEP && !state.finished) {
      input.steer = Math.max(-1, Math.min(1, -state.lateral * 0.5));
      stepRide(state, input, STEP, ctx);
      acc -= STEP;
    }
  }
  return { real, world: state.time, state, summary: summarize(state, ctx) };
}

describe("automatyczne tempo jazdy", { timeout: 30_000 }, () => {
  it.each(Object.entries(BIKES))("rower %s: cala jazda trwa najwyzej 3 minuty", (name, b) => {
    for (const seed of [0, 3, 8]) {
      const r = pacedRide(b, seed);
      console.log(`${name} seed ${seed}: ${(r.summary.distance / 1000).toFixed(1)} km gry, x1 ${Math.round(r.world)} s -> auto ${Math.round(r.real)} s`);
      expect(r.real).toBeLessThanOrEqual(180);
    }
  });

  it("przy psie, traktorze, paczce, dostawie i punkcie kontrolnym tempo to x1", () => {
    const bad: string[] = [];
    const seen = { dog: 0, tractor: 0, parcel: 0, delivery: 0, checkpoint: 0 };
    for (const [name, b] of Object.entries(BIKES)) {
      let behind = 0; // klatki tuz za traktorem: po chwili bez wyprzedzania tempo rosnie
      let chase = 0; // klatki pogoni psa
      pacedRide(b, 3, (scale, state, real) => {
        behind = state.tractor!.active && state.tractor!.s - state.s < 9 && state.s < state.tractor!.s + 6 ? behind + 1 : 0;
        chase = state.dog!.active && state.dog!.mode === 2 ? chase + 1 : 0;
        if (state.speed < 1.5) return;
        const limit = real < CONDENSE_FROM_S ? 1.35 : LONG_RIDE_TEMPO + 0.35;
        const s = state.s;
        const at = (what: keyof typeof seen) => {
          seen[what]++;
          if (scale > limit) bad.push(`${name} ${what} s=${s.toFixed(0)} x${scale.toFixed(1)}`);
        };
        const dog = state.dog!;
        if (dog.active && dog.mode === 2 && s - dog.s < 6 && chase < 2 / FRAME) at("dog");
        const tr = state.tractor!;
        if (tr.active && tr.s - s > 2 && tr.s - s < 8 && behind < 1.5 / FRAME) at("tractor");
        const pk = getPickupProgress(state)!;
        if (pk.carried < CARRY_LIMIT) {
          for (const p of track.parcelsBetween(s, s + 3)) if (!pk.collectedParcels.has(p.id)) at("parcel");
        }
        if (pk.carried > 0) {
          for (const d of track.deliveriesBetween(s - 1, s + 3)) if (!pk.doneDeliveries.has(d.id)) at("delivery");
        }
        if (track.checkpoints.some((c) => c.s > s && c.s - s < 3)) at("checkpoint");
      });
    }
    expect(bad.slice(0, 10)).toEqual([]);
    for (const n of Object.values(seen)) expect(n).toBeGreaterThan(0);
  });

  it("na pustym odcinku przyspiesza plynnie, bez skokow, i nie zmienia wyniku jazdy", () => {
    let prev = 1;
    let max = 1;
    let worstUp = 1;
    const r = pacedRide(BIKES.mid, 0, (scale, state) => {
      if (state.speed >= 1.5) worstUp = Math.max(worstUp, scale / prev);
      prev = scale;
      max = Math.max(max, scale);
    });
    expect(max).toBeGreaterThan(10);
    expect(max).toBeLessThanOrEqual(MAX_TEMPO);
    expect(worstUp).toBeLessThan(1.08);
    // ta sama jazda bez pacera, ten sam krok
    const ctx: RideContext = { stats: computeStats(BIKES.mid), track, rideSeed: 0 };
    const state = createRide(ctx);
    const input: RideInput = { steer: 0, pedal: 1, brake: 0, assist: 2 };
    while (!state.finished) {
      input.steer = Math.max(-1, Math.min(1, -state.lateral * 0.5));
      stepRide(state, input, STEP, ctx);
    }
    expect(r.summary).toEqual(summarize(state, ctx));
  });

  it("hamulec i postoj daja x1, skret w przyspieszeniu jest tlumiony", () => {
    const ctx: RideContext = { stats: computeStats(BIKES.mid), track };
    const state = createRide(ctx);
    const pacer = createPacer();
    const input: RideInput = { steer: 0, pedal: 1, brake: 0, assist: 2 };
    expect(updatePacer(pacer, state, input, ctx, FRAME)).toBe(1);
    state.s = 1000;
    state.speed = 7;
    state.time = 60;
    for (let i = 0; i < 300; i++) updatePacer(pacer, state, input, ctx, FRAME);
    state.speed = 0;
    expect(updatePacer(pacer, state, input, ctx, FRAME)).toBe(1);
    expect(steerForTempo(1, 1)).toBe(1);
    expect(steerForTempo(1, 16)).toBeCloseTo(0.125);
  });
});
