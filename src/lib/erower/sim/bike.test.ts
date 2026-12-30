import { describe, expect, it } from "vitest";
import type { BikeBuild } from "../types";
import { computeStats } from "./bike";
import { makePart } from "./catalog";
import { emptyBuild } from "./economy";

const mk = (ids: [string, string, string, string, string], c = 1): BikeBuild => {
  const [frame, motor, battery, controller, tires] = ids.map((id, i) => makePart(id, i + 1, c)) as never[];
  return { frame, motor, battery, controller, tires };
};

describe("computeStats", () => {
  it("pusty rower: niekompletny, ostrzezenie, zero energii", () => {
    const s = computeStats(emptyBuild());
    expect(s.complete).toBe(false);
    expect(s.warnings).toContain("erower.warn.incomplete");
    expect(s.energyWh).toBe(0);
    expect(s.estimatedRangeKm).toBe(0);
  });
  it("masa to suma czesci", () => {
    const s = computeStats(mk(["goral", "hub250", "laptopowe", "ster22", "trekkingowe"]));
    expect(s.mass).toBeCloseTo(15 + 3.5 + 1.1 + 0.4 + 1.6, 5);
  });
  it("li-ion: 36 V, Wh = V * Ah * 0.9", () => {
    const s = computeStats(mk(["goral", "hub250", "laptopowe", "ster22", "trekkingowe"]));
    expect(s.packVoltage).toBeCloseTo(36);
    expect(s.energyWh).toBeCloseTo(36 * 2 * 2.0 * 0.9, 4);
    expect(s.warnings).not.toContain("erower.warn.voltageMismatch");
  });
  it("olow wydaje tylko polowe pojemnosci, a LiFePO4 95%", () => {
    const lead = computeStats(mk(["wigry", "wkretarka", "zelowe", "ster15", "lyse"]));
    expect(lead.energyWh).toBeCloseTo(24 * 3.5 * 0.5, 4);
    const fe = computeStats(mk(["cargo", "mid750", "lifepo48", "sinus40", "pancerne"]));
    expect(fe.energyWh).toBeCloseTo(51.2 * 20 * 0.95, 3);
  });
  it("zuzyte ogniwa maja mniej energii", () => {
    const b = (c: number) => mk(["goral", "hub250", "pack36", "ster22", "trekkingowe"], c);
    expect(computeStats(b(0.3)).energyWh).toBeLessThan(computeStats(b(1)).energyWh);
  });
  it("niedopasowanie napiecia: ostrzezenie i nizsza sprawnosc", () => {
    const ok = computeStats(mk(["trekking", "hub500", "pack48", "ster30", "terenowe"]));
    const bad = computeStats(mk(["trekking", "hub500", "pack36", "ster30", "terenowe"]));
    expect(ok.warnings).not.toContain("erower.warn.voltageMismatch");
    expect(bad.warnings).toContain("erower.warn.voltageMismatch");
    expect(bad.efficiency).toBeCloseTo(0.8 * 0.85);
  });
  it("bateria za ciezka do ramy", () => {
    const s = computeStats(mk(["wigry", "hub250", "lifepo48", "ster22", "lyse"]));
    expect(s.warnings).toContain("erower.warn.batteryTooHeavy");
  });
  it("za maly prad baterii wzgledem sterownika", () => {
    const s = computeStats(mk(["goral", "hub250", "laptopowe", "sinus40", "trekkingowe"]));
    expect(s.warnings).toContain("erower.warn.batteryCurrent");
  });
  it("moc na kole ograniczona przez prad baterii", () => {
    const weak = computeStats(mk(["goral", "hub500", "laptopowe", "ster30", "trekkingowe"]));
    expect(weak.maxWheelPower).toBeLessThan(500 * 1.3 * weak.efficiency);
    expect(weak.maxWheelPower).toBeCloseTo(36 * 10 * weak.efficiency, 3);
  });
  it("szacowany zasieg rosnie z lepszym rowerem", () => {
    const a = computeStats(mk(["wigry", "wkretarka", "zelowe", "ster15", "lyse"], 0.7)).estimatedRangeKm;
    const b = computeStats(mk(["trekking", "hub500", "pack48", "ster30", "terenowe"], 0.7)).estimatedRangeKm;
    expect(b).toBeGreaterThan(a);
  });
});
