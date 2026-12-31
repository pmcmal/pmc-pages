import { describe, expect, it } from "vitest";
import type { Track } from "../track";
import type { RouteEvents } from "../route-events";
import { createTrack } from "../track";
import type { BikeBuild, RideContext, RideInput, RideState } from "../types";
import { computeStats } from "./bike";
import { makePart } from "./catalog";
import { createRide, stepRide, summarize } from "./ride";

const track = createTrack(1990);
const mk = (ids: [string, string, string, string, string]): BikeBuild => {
  const [frame, motor, battery, controller, tires] = ids.map((id, i) => makePart(id, i + 1, 0.9)) as never[];
  return { frame, motor, battery, controller, tires };
};
const T1 = mk(["goral", "hub250", "laptopowe", "ster22", "trekkingowe"]);
const T2 = mk(["trekking", "hub500", "pack48", "ster30", "terenowe"]);
const T3MID = mk(["cargo", "mid750", "lifepo48", "ster22", "pancerne"]);
const none: RouteEvents = { wind: [], rain: [], encounters: [] };
const flatTrack: Track = { ...track, slopeAt: () => 0, surfaceAt: () => "asphalt", halfWidthAt: () => 3, obstaclesBetween: () => [] };
const ctxOf = (b: BikeBuild, routeEvents: RouteEvents, t: Track = flatTrack): RideContext => ({ stats: computeStats(b), track: t, routeEvents });
const inp = (o: Partial<RideInput> = {}): RideInput => ({ steer: 0, pedal: 1, brake: 0, assist: 2, ...o });

function run(ctx: RideContext, input: RideInput, seconds: number, st: RideState = createRide(ctx), dt = 0.1) {
  for (let t = 0; t < seconds && !st.finished; t += dt) stepRide(st, input, dt, ctx);
  return st;
}
const whPerKm = (st: RideState, ctx: RideContext) => {
  const sum = summarize(st, ctx);
  return sum.energyUsedWh / (sum.distance / 1000);
};

describe("wiatr", () => {
  const wind = (speed: number): RouteEvents => ({ ...none, wind: [{ s0: -100, s1: 1e6, speed }] });
  it("w twarz podnosi Wh/km, w plecy obniza", () => {
    const res = [-3, 0, 3].map((w) => {
      const ctx = ctxOf(T2, wind(w));
      // start w srodku odcinka (bez narastania), 90 s jazdy
      const st = createRide(ctx);
      st.s = 200;
      run(ctx, inp(), 90, st);
      return whPerKm(st, ctx);
    });
    expect(res[0]).toBeGreaterThan(res[1]);
    expect(res[2]).toBeLessThan(res[1]);
  });
  it("stojacy rower nie toczy sie sam od wiatru w plecy", () => {
    const ctx = ctxOf(T1, wind(4));
    const st = createRide(ctx);
    st.s = 200;
    run(ctx, inp({ pedal: 0 }), 5, st);
    expect(st.speed).toBeLessThan(0.05);
  });
});

describe("deszcz", () => {
  const rain: RouteEvents = { ...none, rain: [{ s0: -100, s1: 1e6, strength: 1 }] };
  const gravel = { ...flatTrack, surfaceAt: () => "gravel" as const } satisfies Track;
  it("zwalnia na szutrze (krotszy dystans niz na sucho) i wysyla rain:start", () => {
    const ctxDry = ctxOf(T1, none, gravel);
    const ctxWet = ctxOf(T1, rain, gravel);
    const dry = run(ctxDry, inp(), 60);
    const wet = createRide(ctxWet);
    wet.s = 0;
    const seen: string[] = [];
    for (let t = 0; t < 60; t += 0.1) { stepRide(wet, inp(), 0.1, ctxWet); seen.push(...wet.events); }
    expect(wet.s).toBeLessThan(dry.s);
    expect(seen).toContain("rain:start");
  });
  it("na asfalcie traci mniej niz na szutrze", () => {
    const loss = (t: Track) => {
      const dry = run(ctxOf(T1, none, t), inp(), 60).s;
      const wet = run(ctxOf(T1, rain, t), inp(), 60).s;
      return (dry - wet) / dry;
    };
    expect(loss(flatTrack)).toBeLessThan(loss(gravel));
    expect(loss(flatTrack)).toBeGreaterThan(0);
  });
});

describe("pies", () => {
  const dogEv: RouteEvents = { ...none, encounters: [{ kind: "dog", start: 50, s0: 140, end: 600, side: 1, chaseS: 8 }] };
  const ride = (b: BikeBuild, assist: number) => {
    const ctx = ctxOf(b, dogEv);
    const st = createRide(ctx);
    const seen: string[] = [];
    for (let t = 0; t < 70 && !st.finished && st.s < 500; t += 0.1) { stepRide(st, inp({ assist }), 0.1, ctx); seen.push(...st.events); }
    return { seen, sum: summarize(st, ctx) };
  };
  it("mocne wspomaganie: uciekasz psu", () => {
    const r = ride(T2, 5);
    expect(r.seen).toContain("dog:start");
    expect(r.seen).toContain("dog:escaped");
    expect(r.sum.dogsCaught).toBe(0);
    expect(r.sum.dogsEscaped).toBe(1);
  });
  it("slabe wspomaganie: pies dogania, gryzie i zabiera sily", () => {
    const ctx = ctxOf(T1, dogEv);
    const st = createRide(ctx);
    const seen: string[] = [];
    let stBefore = 1;
    for (let t = 0; t < 70 && !st.finished && st.s < 500; t += 0.1) {
      if (seen.includes("dog:caught")) break;
      stBefore = st.stamina;
      stepRide(st, inp({ assist: 0, pedal: 0.4 }), 0.1, ctx);
      seen.push(...st.events);
    }
    expect(seen, `v=${st.speed} s=${st.s} dog=${JSON.stringify(st.dog)}`).toContain("dog:caught");
    expect(stBefore - st.stamina).toBeGreaterThan(0.1);
    expect(seen).not.toContain("dog:escaped");
  });
});

describe("traktor", () => {
  const trEv: RouteEvents = { ...none, encounters: [{ kind: "tractor", start: 100, s0: 100, end: 900, gap: 20, speed: 3.5, stretch: 400 }] };
  /** Jedzie za traktorem (steer 0) albo skreca w lewo do lateral -1.2 i wraca na srodek. */
  const ride = (overtake: boolean) => {
    const ctx = ctxOf(T2, trEv);
    const st = createRide(ctx);
    const seen: string[] = [];
    for (let t = 0; t < 60 && !st.finished; t += 0.05) {
      const steer = overtake && st.s > 100 ? (st.lateral > -1.2 ? -1 : 0) : 0;
      stepRide(st, inp({ steer, assist: 3 }), 0.05, ctx);
      seen.push(...st.events);
    }
    return { st, seen, sum: summarize(st, ctx) };
  };
  it("bez skretu rower jedzie za traktorem w jego tempie", () => {
    const r = ride(false);
    expect(r.seen).toContain("tractor:start");
    expect(r.seen).not.toContain("tractor:passed");
    expect(r.st.tractor!.active).toBe(true);
    expect(r.st.speed).toBeLessThan(5);
    expect(r.sum.tractorHits).toBe(0);
  });
  it("skret na lewo pozwala go wyprzedzic bez uderzenia", () => {
    const r = ride(true);
    expect(r.seen).toContain("tractor:passed");
    expect(r.sum.tractorHits).toBe(0);
    expect(r.st.speed).toBeGreaterThan(5);
  });
  it("wjazd z boku w traktor spowalnia i odpycha", () => {
    const ctx = ctxOf(T2, trEv);
    const st = createRide(ctx);
    const seen: string[] = [];
    for (let t = 0; t < 40 && !st.finished; t += 0.05) {
      // wyprzedza lewym pasem, ale w polowie manewru skreca z powrotem w prawo
      const tr = st.tractor!;
      const alongside = tr.active && st.s > tr.s - 3 && st.s < tr.s + 5;
      const steer = alongside ? 1 : st.s > 100 && st.lateral > -1.3 && !(tr.active && st.s > tr.s) ? -1 : 0;
      stepRide(st, inp({ steer, assist: 3 }), 0.05, ctx);
      seen.push(...st.events);
    }
    expect(seen).toContain("tractor:hit");
  });
});

describe("odzysk na zjezdzie", () => {
  const descent = { ...flatTrack, slopeAt: () => -0.06 };
  const startHalf = (b: BikeBuild, t = descent) => {
    const ctx = ctxOf(b, none, t);
    const st = createRide(ctx);
    st.energyWh = ctx.stats.energyWh * 0.5;
    st.speed = 6;
    return { ctx, st };
  };
  it("silnik w piascie odzyskuje energie i zglasza regen", () => {
    const { ctx, st } = startHalf(T2);
    const seen: string[] = [];
    for (let t = 0; t < 60; t += 0.1) { stepRide(st, inp(), 0.1, ctx); seen.push(...st.events); }
    expect(summarize(st, ctx).regenWh).toBeGreaterThan(0);
    expect(seen).toContain("regen");
    expect(st.regenWh).toBeGreaterThan(0);
  });
  it("mid-drive nie odzyskuje", () => {
    const { ctx, st } = startHalf(T3MID);
    run(ctx, inp(), 60, st);
    expect(summarize(st, ctx).regenWh).toBe(0);
  });
  it("bez wspomagania albo na lagodnym zjezdzie nie ma odzysku", () => {
    const a = startHalf(T2);
    run(a.ctx, inp({ assist: 0 }), 40, a.st);
    expect(summarize(a.st, a.ctx).regenWh).toBe(0);
    const b = startHalf(T2, { ...flatTrack, slopeAt: () => -0.02 });
    run(b.ctx, inp(), 40, b.st);
    expect(summarize(b.st, b.ctx).regenWh).toBe(0);
  });
  it("odzysk nie przekracza pojemnosci pakietu", () => {
    const { ctx, st } = startHalf(T2);
    st.energyWh = ctx.stats.energyWh;
    run(ctx, inp(), 60, st);
    expect(st.energyWh).toBeLessThanOrEqual(ctx.stats.energyWh);
  });
});
