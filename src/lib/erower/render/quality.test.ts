import { describe, expect, it } from "vitest";
import { QUALITY, chooseQuality, pixelRatioFor } from "./quality";

const frames = (ms: number, n = 120) => Array.from({ length: n }, () => ms);

describe("chooseQuality", () => {
  it("wolne klatki obnizaja poziom, ale nie ponizej low", () => {
    expect(chooseQuality(frames(50), "medium")).toBe("low");
    expect(chooseQuality(frames(50), "low")).toBe("low");
    expect(chooseQuality(frames(50), "high")).toBe("medium");
  });
  it("plynne 60 fps podnosi poziom, ale nie ponad high", () => {
    expect(chooseQuality(frames(16.6), "medium")).toBe("high");
    expect(chooseQuality(frames(16.6), "high")).toBe("high");
  });
  it("srodek (30-57 fps) zostawia poziom", () => {
    expect(chooseQuality(frames(25), "medium")).toBe("medium");
  });
  it("za malo prob nie zmienia nic", () => {
    expect(chooseQuality(frames(80, 3), "medium")).toBe("medium");
  });
});

describe("pixelRatioFor", () => {
  it("ogranicza dpr per poziom jakosci", () => {
    expect(pixelRatioFor("low", 3)).toBe(1);
    expect(pixelRatioFor("medium", 3)).toBe(1.5);
    expect(pixelRatioFor("high", 3)).toBe(2);
  });
  it("nie podbija dpr ponad to, co ma urzadzenie", () => {
    expect(pixelRatioFor("high", 1)).toBe(1);
    expect(pixelRatioFor("medium", 1.25)).toBe(1.25);
  });
  it("zly dpr daje 1", () => {
    expect(pixelRatioFor("high", 0)).toBe(1);
    expect(pixelRatioFor("high", NaN)).toBe(1);
  });
  it("limity rosna z poziomem", () => {
    expect(QUALITY.low.maxDpr).toBeLessThan(QUALITY.medium.maxDpr);
    expect(QUALITY.medium.maxDpr).toBeLessThan(QUALITY.high.maxDpr);
  });
});
