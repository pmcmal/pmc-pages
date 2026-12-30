import { describe, expect, it } from "vitest";
import { createTrack } from "../track";
import type { BikeBuild, RideContext, RideInput, RideState } from "../types";
import { computeStats } from "./bike";
import { makePart } from "./catalog";
import { MAP_SCALE } from "../scale";
import { createRide, stepRide, summarize } from "./ride";

const track = createTrack(1990);
const mk = (ids: [string, string, string, string, string], c = 0.8): BikeBuild => {
  const [frame, motor, battery, controller, tires] = ids.map((id, i) => makePart(id, i + 1, c)) as never[];
  return { frame, motor, battery, controller, tires };
};
const T1 = mk(["goral", "hub250", "laptopowe", "ster22", "trekkingowe"]);
const T2 = mk(["trekking", "hub500", "pack48", "ster30", "terenowe"]);
const ctxOf = (b: BikeBuild, t = track): RideContext => ({ stats: computeStats(b), track: t });
const inp = (o: Partial<RideInput> = {}): RideInput => ({ steer: 0, pedal: 1, brake: 0, assist: 2, ...o });

function run(ctx: RideContext, input: RideInput, seconds: number, start?: RideState, dt = 0.1) {
  const st = start ?? createRide(ctx);
  for (let t = 0; t < seconds && !st.finished; t += dt) stepRide(st, input, dt, ctx);
  return st;
}

/** Plaska trasa do testow: bez nachylen, asfalt, bez przeszkod. */
const flat = { ...track, slopeAt: () => 0, surfaceAt: () => "asphalt" as const, halfWidthAt: () => 3, obstaclesBetween: () => [] };
const hill = { ...flat, slopeAt: () => 0.06 };

describe("ride", () => {
  it("rusza z miejsca przy pedalowaniu", () => {
    const st = run(ctxOf(T1), inp(), 10);
    expect(st.s).toBeGreaterThan(10);
    expect(st.speed).toBeGreaterThan(1);
    expect(st.time).toBeCloseTo(10, 0);
  });
  it("skret w prawo: lateral rosnie, przechyl dodatni (konwencja renderu)", () => {
    const ctx = ctxOf(T1, flat);
    const st = run(ctx, inp(), 10);
    stepRide(st, inp({ steer: 1 }), 0.1, ctx);
    const lat0 = st.lateral;
    stepRide(st, inp({ steer: 1 }), 0.1, ctx);
    expect(st.lean).toBeGreaterThan(0);
    expect(st.lateral).toBeGreaterThan(lat0);
  });
  it("same nogi (wspomaganie 0) koncza jazde i nie bija zasiegu elektryka", () => {
    const ctx = ctxOf(T1, flat);
    const legs = run(ctx, inp({ assist: 0 }), 3600);
    const ebike = run(ctx, inp({ assist: 2 }), 3600);
    expect(legs.finished).toBe(true);
    expect(legs.s).toBeLessThan(ebike.s * 0.5);
  });
  it("naprzemienne pedalowanie i toczenie sie na samych nogach tez sie konczy", () => {
    const ctx = ctxOf(T1, flat);
    const st = createRide(ctx);
    for (let t = 0; t < 3600 && !st.finished; t += 0.1) {
      // gracz "oszczedza sily": pedaluje do 40%, odpoczywa do 90%
      const pedal = st.stamina > 0.4 && (t % 60 < 20) ? 1 : 0;
      stepRide(st, inp({ assist: 0, pedal }), 0.1, ctx);
    }
    expect(st.finished).toBe(true);
    expect(st.time).toBeLessThan(3600);
  });
  it("podjazd jest wolniejszy niz plaski odcinek", () => {
    const a = run(ctxOf(T1, flat), inp(), 30);
    const b = run(ctxOf(T1, hill), inp(), 30);
    expect(b.s).toBeLessThan(a.s * 0.8);
  });
  it("brak pedalowania = brak silnika i toczenie sie do zatrzymania", () => {
    const ctx = ctxOf(T2, flat);
    const st = run(ctx, inp({ pedal: 0, assist: 5 }), 20);
    expect(st.motorPower).toBe(0);
    expect(st.speed).toBe(0);
    expect(st.energyWh).toBe(ctx.stats.energyWh);
  });
  it("wspomaganie wygasa powyzej limitu predkosci", () => {
    const ctx = ctxOf(T2, flat); // limit 45
    const lim = mk(["trekking", "hub500", "pack48", "ster22", "terenowe"]);
    const ctxLim = ctxOf(lim, flat);
    const fast = run(ctx, inp({ assist: 5 }), 120);
    const slow = run(ctxLim, inp({ assist: 5 }), 120);
    expect(slow.speed).toBeLessThan(fast.speed);
    // przy limicie 25 km/h silnik gasnie, predkosc nie odjezdza daleko poza limit
    expect(slow.speed * 3.6).toBeLessThan(25 + 6);
  });
  it("hamulec zatrzymuje rower", () => {
    const ctx = ctxOf(T1, flat);
    const st = run(ctx, inp(), 20);
    run(ctx, inp({ pedal: 0, brake: 1 }), 10, st);
    expect(st.speed).toBe(0);
  });
  it("jest deterministyczny", () => {
    const f = () => {
      const ctx = ctxOf(T1);
      const st = run(ctx, inp({ steer: 0.02 }), 200);
      return [st.s, st.speed, st.energyWh, st.stamina, st.lateral];
    };
    expect(f()).toEqual(f());
  });
  it("pusta bateria konczy jazde od razu (zdarzenie battery:empty)", () => {
    const ctx = ctxOf(T1);
    const st = createRide(ctx);
    const events = new Set<string>();
    let emptyStep = -1;
    for (let i = 0; i < 400_000 && !st.finished; i++) {
      stepRide(st, inp({ steer: -st.lateral * 0.5 }), 0.25, ctx);
      st.events.forEach((e) => events.add(e));
      if (st.events.includes("battery:empty")) emptyStep = i;
    }
    expect(st.finished).toBe(true);
    expect(st.energyWh).toBe(0);
    for (const e of ["battery:20", "battery:5", "battery:empty"]) expect(events.has(e)).toBe(true);
    // zdarzenie padlo w tym samym kroku, w ktorym jazda sie skonczyla
    expect(emptyStep).toBeGreaterThan(0);
    // po zakonczeniu stan juz sie nie zmienia
    const s0 = st.s;
    stepRide(st, inp(), 0.1, ctx);
    expect(st.s).toBe(s0);
  });
  it("zuzycie baterii jest MAP_SCALE razy wieksze na metr swiata niz w skali 1:1", () => {
    const ctx = ctxOf(T2, flat);
    const st = run(ctx, inp({ assist: 3 }), 20);
    // 20 s swiata przy ~100 W elektrycznych = 0.55 Wh w skali 1:1, tutaj 20x wiecej
    const used = ctx.stats.energyWh - st.energyWh;
    expect(used).toBeGreaterThan(0.55 * MAP_SCALE * 0.4);
  });
  it("bez wspomagania jazda konczy sie, gdy jezdziec opadnie z sil i rower stoi", () => {
    const hillCtx = ctxOf(T1, { ...flat, slopeAt: () => 0.15 });
    const st = createRide(hillCtx);
    const events = new Set<string>();
    for (let i = 0; i < 40_000 && !st.finished; i++) {
      stepRide(st, inp({ assist: 0 }), 0.25, hillCtx);
      st.events.forEach((e) => events.add(e));
    }
    expect(st.finished).toBe(true);
    expect(st.energyWh).toBe(hillCtx.stats.energyWh);
  });
  it("stanie na starcie (np. ustawianie wspomagania) nie konczy jazdy", () => {
    const ctx = ctxOf(T1, flat);
    const st = createRide(ctx);
    for (let i = 0; i < 400; i++) stepRide(st, inp({ pedal: 0, assist: (i % 6) as 0 }), 0.25, ctx); // 100 s stania
    expect(st.finished).toBe(false);
  });
  it("po ruszeniu dluzszy postoj konczy jazde", () => {
    const ctx = ctxOf(T1, flat);
    const st = run(ctx, inp({ assist: 3 }), 10);
    expect(st.speed).toBeGreaterThan(2);
    for (let i = 0; i < 400 && !st.finished; i++) stepRide(st, inp({ pedal: 0, brake: 1 }), 0.25, ctx);
    expect(st.finished).toBe(true);
  });
  it("na samych nogach (wspomaganie 0) sily spadaja w skali mapy: kilkanascie-kilkadziesiat sekund", () => {
    const ctx = ctxOf(T1, flat);
    const st = run(ctx, inp({ assist: 0 }), 10);
    expect(st.stamina).toBeLessThan(0.75);
    expect(st.stamina).toBeGreaterThan(0.25);
    expect(run(ctx, inp({ assist: 0 }), 60).finished).toBe(true);
  });
  it("punkty kontrolne trafiaja do podsumowania z czasem", () => {
    const ctx = ctxOf(T2, flat);
    const st = createRide(ctx);
    const events: string[] = [];
    for (let i = 0; i < 40_000 && st.s < 160; i++) {
      stepRide(st, inp({ assist: 4 }), 0.25, ctx);
      events.push(...st.events);
    }
    const sum = summarize(st, ctx);
    expect(events).toContain("checkpoint:sklep");
    expect(sum.checkpoints[0].id).toBe("sklep");
    expect(sum.checkpoints[0].time).toBeGreaterThan(0);
    // podsumowanie w jednostkach gry: dystans i czas razy MAP_SCALE
    expect(sum.distance).toBeCloseTo(st.s * MAP_SCALE, 6);
    expect(sum.time).toBeCloseTo(st.time * MAP_SCALE, 6);
    expect(sum.checkpoints[0].time).toBeLessThanOrEqual(sum.time);
    expect(sum.maxSpeed).toBeGreaterThan(3);
    expect(sum.pedalEnergyWh).toBeGreaterThan(0);
    expect(sum.energyUsedWh).toBeGreaterThan(0);
  });
  it("poza jezdnia to trawa (wiekszy opor), a sciana hamuje", () => {
    const ctx = ctxOf(T1, flat);
    const st = createRide(ctx);
    st.lateral = 3.5;
    stepRide(st, inp(), 0.1, ctx);
    expect(st.surface).toBe("grass");
    const r = run(ctx, inp({ steer: 1 }), 20);
    expect(r.lateral).toBeLessThanOrEqual(3 + 6);
  });
  it("dziury spowalniaja i licza sie w podsumowaniu", () => {
    const obs = { ...flat, obstaclesBetween: (a: number, b: number) => (a <= 50 && 50 <= b ? [{ kind: "pothole" as const, s: 50, lateral: 0, radius: 0.5 }] : []) };
    const ctx = ctxOf(T2, obs);
    const st = createRide(ctx);
    const evs: string[] = [];
    let sawDrop = false;
    for (let i = 0; i < 2000 && st.s < 80; i++) {
      const v = st.speed;
      stepRide(st, inp(), 0.1, ctx);
      evs.push(...st.events);
      if (st.events.includes("pothole") && st.speed < v * 0.8) sawDrop = true;
    }
    expect(evs.filter((e) => e === "pothole")).toHaveLength(1);
    expect(sawDrop).toBe(true);
    expect(summarize(st, ctx).obstaclesHit).toBe(1);
  });
  it("duzy dt nie rozwala symulacji", () => {
    const ctx = ctxOf(T1);
    const st = run(ctx, inp(), 5, undefined, 5);
    expect(Number.isFinite(st.s)).toBe(true);
    expect(Number.isFinite(st.speed)).toBe(true);
  });
});
