import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTrack } from "./track";
import { computeStats } from "./sim/bike";
import { makePart } from "./sim/catalog";
import type { BikeBuild } from "./types";
import { createRide, stepRide, summarize } from "./sim/ride";
import { loadTimeScale, nextTimeScale, storeTimeScale } from "./time-scale";

describe("przyspieszenie jazdy", () => {
  // testy sim chodza bez DOM: prosta pamiec w miejscu localStorage
  beforeEach(() => {
    const mem = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());
  it("przelacza x1 -> x2 -> x10 -> x1", () => {
    expect(nextTimeScale(1)).toBe(2);
    expect(nextTimeScale(2)).toBe(10);
    expect(nextTimeScale(10)).toBe(1);
  });
  it("pamieta wybor, a smieci w storage daja x1", () => {
    expect(loadTimeScale()).toBe(1);
    storeTimeScale(10);
    expect(loadTimeScale()).toBe(10);
    localStorage.setItem("pmc-erower-speed", "7");
    expect(loadTimeScale()).toBe(1);
  });
  it("ta sama liczba krokow fizyki = ten sam wynik, niezaleznie od tego, ile krokow na klatke", () => {
    const [frame, motor, battery, controller, tires] = ["goral", "hub250", "laptopowe", "ster22", "trekkingowe"].map((id, i) => makePart(id, i + 1));
    const build = { frame, motor, battery, controller, tires } as BikeBuild;
    const ctx = { stats: computeStats(build), track: createTrack(1990) };
    const input = { steer: 0, pedal: 1, brake: 0, assist: 2 };
    const run = (perFrame: number) => {
      const s = createRide(ctx);
      for (let f = 0; f < 600 && !s.finished; f++) for (let k = 0; k < perFrame && !s.finished; k++) stepRide(s, input, 1 / 60, ctx);
      return s;
    };
    const a = run(1);
    // x10: 10 krokow na klatke przez 60 klatek = tyle samo krokow co 600 klatek po 1
    const s10 = createRide(ctx);
    for (let f = 0; f < 60; f++) for (let k = 0; k < 10; k++) stepRide(s10, input, 1 / 60, ctx);
    expect(summarize(s10, ctx).distance).toBeCloseTo(summarize(a, ctx).distance, 6);
  });
});
