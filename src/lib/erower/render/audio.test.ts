import { describe, expect, it } from "vitest";
import { ambienceParams, audioParams } from "./audio";

describe("audioParams", () => {
  const base = { speed: 0, motorPower: 0, surface: "asphalt" as const };

  it("w bezruchu cisza", () => {
    const p = audioParams(base);
    expect(p.engineGain).toBe(0);
    expect(p.windGain).toBe(0);
    expect(p.roadGain).toBe(0);
  });

  it("wysokosc silnika rosnie z predkoscia, glosnosc z moca", () => {
    const slow = audioParams({ ...base, speed: 3, motorPower: 100 });
    const fast = audioParams({ ...base, speed: 9, motorPower: 400 });
    expect(fast.engineFreq).toBeGreaterThan(slow.engineFreq);
    expect(fast.engineGain).toBeGreaterThan(slow.engineGain);
  });

  it("wiatr rosnie z kwadratem predkosci i ma sufit", () => {
    const a = audioParams({ ...base, speed: 4 }).windGain;
    const b = audioParams({ ...base, speed: 8 }).windGain;
    expect(b / a).toBeCloseTo(4, 1);
    expect(audioParams({ ...base, speed: 100 }).windGain).toBeLessThanOrEqual(0.22);
  });

  it("chrzest tylko poza asfaltem", () => {
    expect(audioParams({ ...base, speed: 8, surface: "asphalt" }).roadGain).toBe(0);
    expect(audioParams({ ...base, speed: 8, surface: "gravel" }).roadGain).toBeGreaterThan(0);
  });
});

describe("ambienceParams", () => {
  it("sucho i bez traktora cisza", () => {
    const p = ambienceParams({ s: 0 });
    expect(p.rainGain).toBe(0);
    expect(p.tractorGain).toBe(0);
    expect(p.windBoost).toBe(0);
  });
  it("deszcz, wiatr w twarz i bliski traktor sa glosne, daleki cichy", () => {
    const near = ambienceParams({ s: 100, rain: 1, wind: -3, tractor: { active: true, s: 110, lateral: 0, speed: 3.6 } });
    const far = ambienceParams({ s: 100, tractor: { active: true, s: 300, lateral: 0, speed: 3.6 } });
    expect(near.rainGain).toBeGreaterThan(0.1);
    expect(near.windBoost).toBeGreaterThan(ambienceParams({ s: 0, wind: 3 }).windBoost);
    expect(near.tractorGain).toBeGreaterThan(0.05);
    expect(far.tractorGain).toBe(0);
  });
});
