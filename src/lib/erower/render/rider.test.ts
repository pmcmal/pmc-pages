import { describe, expect, it } from "vitest";
import { legIK } from "./rider";

describe("legIK", () => {
  const dist = (a: { y: number; z: number }, b: { y: number; z: number }) => Math.hypot(a.y - b.y, a.z - b.z);

  it("kolano jest w odleglosci l1 od biodra i l2 od stopy", () => {
    const hip = { y: 0.9, z: -0.27 };
    for (const foot of [{ y: 0.15, z: -0.08 }, { y: 0.45, z: 0.09 }, { y: 0.3, z: -0.25 }]) {
      const k = legIK(hip, foot, 0.4, 0.42);
      expect(dist(hip, k)).toBeCloseTo(0.4, 3);
      expect(dist(k, foot)).toBeCloseTo(0.42, 3);
    }
  });

  it("kolano zgina sie do przodu (z wieksze niz na osi biodro-stopa)", () => {
    const hip = { y: 0.9, z: -0.27 };
    const foot = { y: 0.4, z: -0.1 };
    const k = legIK(hip, foot, 0.4, 0.42);
    expect(k.z).toBeGreaterThan((hip.z + foot.z) / 2);
  });

  it("zbyt daleko stopa nie daje NaN (noga prosta)", () => {
    const k = legIK({ y: 1, z: 0 }, { y: 0, z: 0 }, 0.4, 0.42);
    expect(Number.isFinite(k.y) && Number.isFinite(k.z)).toBe(true);
  });
});
