import { describe, expect, it } from "vitest";
import type { RideSummary } from "../types";
import { award, checkRide, CHALLENGES, sellBikeAndCheck } from "./challenges";
import { buildValue, MARKET_SIZE, RIDE_PAY_PER_KM } from "./economy";
import { processRide } from "./progress";
import { newGame } from "./save";

const sum = (over: Partial<RideSummary> = {}): RideSummary => ({
  distance: 0, time: 100, maxSpeed: 5, energyUsedWh: 10, pedalEnergyWh: 5, checkpoints: [], obstaclesHit: 0, ...over,
});
const cp = (id: string, time = 600) => ({ id, time });

describe("wyzwania po jezdzie", () => {
  it("sklep i wiatrak z punktow kontrolnych", () => {
    const g = newGame();
    const ids = (s: RideSummary, m = 20) => checkRide(g, { summary: s, bikeMass: m }).map((c) => c.id);
    expect(ids(sum())).toEqual([]);
    expect(ids(sum({ checkpoints: [cp("sklep")], distance: 3100 }))).toContain("sklep");
    expect(ids(sum({ checkpoints: [cp("sklep"), cp("wiatrak")] }))).toContain("wiatrak");
  });
  it("bez-nog: nogi <= 20% energii", () => {
    const g = newGame();
    const ok = checkRide(g, { summary: sum({ checkpoints: [cp("sklep")], pedalEnergyWh: 1, energyUsedWh: 10 }), bikeMass: 20 });
    const bad = checkRide(g, { summary: sum({ checkpoints: [cp("sklep")], pedalEnergyWh: 8, energyUsedWh: 10 }), bikeMass: 20 });
    expect(ok.map((c) => c.id)).toContain("bez-nog");
    expect(bad.map((c) => c.id)).not.toContain("bez-nog");
  });
  it("kurier: do miasteczka w < 40 min", () => {
    const g = newGame();
    const fast = checkRide(g, { summary: sum({ checkpoints: [cp("miasteczko", 2399)] }), bikeMass: 20 });
    const slow = checkRide(g, { summary: sum({ checkpoints: [cp("miasteczko", 2400)] }), bikeMass: 20 });
    expect(fast.map((c) => c.id)).toContain("kurier");
    expect(slow.map((c) => c.id)).not.toContain("kurier");
  });
  it("lekkoduch: < 22 kg i > 20 km", () => {
    const g = newGame();
    expect(checkRide(g, { summary: sum({ distance: 21_000 }), bikeMass: 21 }).map((c) => c.id)).toContain("lekkoduch");
    expect(checkRide(g, { summary: sum({ distance: 21_000 }), bikeMass: 23 }).map((c) => c.id)).not.toContain("lekkoduch");
    expect(checkRide(g, { summary: sum({ distance: 19_000 }), bikeMass: 21 }).map((c) => c.id)).not.toContain("lekkoduch");
  });
});

describe("nagrody", () => {
  it("wyplaca raz i odblokowuje (idempotentnie)", () => {
    const g = newGame();
    const done = CHALLENGES.filter((c) => c.id === "wiatrak");
    const a = award(g, done);
    expect(a.money).toBe(g.money + 200);
    expect(a.completedChallenges).toContain("wiatrak");
    expect(award(a, done)).toBe(a);
  });
  it("processRide: liczy jazde raz, zuzywa czesci, odswieza targ", () => {
    const g = newGame();
    const out = processRide(g, sum({ distance: 8200, checkpoints: [cp("sklep"), cp("wiatrak")] }));
    expect(out.completed.map((c) => c.id)).toEqual(expect.arrayContaining(["sklep", "wiatrak"]));
    expect(out.reward).toBe(300);
    // kursy: 8.2 km * RIDE_PAY_PER_KM, doliczone do pieniedzy obok nagrod
    expect(out.pay).toBe(Math.round(8.2 * RIDE_PAY_PER_KM));
    expect(out.save.money).toBe(g.money + out.reward + out.pay);
    expect(out.record).toBe(true);
    expect(out.save.ridesCount).toBe(1);
    expect(out.save.bestDistance).toBe(8200);
    expect(out.save.build.tires!.condition).toBeLessThan(g.build.tires!.condition);
    expect(out.save.market).toHaveLength(MARKET_SIZE);
    expect(buildValue(out.save.build)).toBeLessThan(buildValue(g.build));
  });
  it("handlarz po sprzedazy roweru za >= 1500 zl", () => {
    const g = newGame();
    const cheap = sellBikeAndCheck(g);
    expect(cheap.completed).toEqual([]);
    // rower tier 2 z duza premia zasiegu
    let rich = { ...g, bikeBestDistance: 200_000 };
    rich = { ...rich, build: { ...rich.build } };
    // sztucznie droga czesc: rama cargo
    const frame = { ...rich.build.frame!, basePrice: 5000, condition: 1 };
    rich = { ...rich, build: { ...rich.build, frame } };
    const r = sellBikeAndCheck(rich);
    expect(r.price).toBeGreaterThanOrEqual(1500);
    expect(r.completed.map((c) => c.id)).toEqual(["handlarz"]);
    expect(r.save.completedChallenges).toContain("handlarz");
    expect(r.save.money).toBe(rich.money + r.price + 300);
  });
});
