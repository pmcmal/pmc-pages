import { describe, expect, it } from "vitest";
import { baseFov } from "./scene";

describe("kat widzenia kamery", () => {
  it("w poziomie stale 68 stopni", () => {
    expect(baseFov(16 / 9)).toBe(68);
    expect(baseFov(1.2)).toBe(68);
  });
  it("w pionie szerszy (rowerzysta nie zaslania pol ekranu), ale z limitem", () => {
    const portrait = baseFov(390 / 844);
    expect(portrait).toBeGreaterThan(80);
    expect(portrait).toBeLessThanOrEqual(92);
    expect(baseFov(0.9)).toBeGreaterThan(68);
    expect(baseFov(0.9)).toBeLessThan(portrait);
  });
});
