import { describe, expect, it } from "vitest";
import { QUALITY, chooseQuality, pixelFit } from "./quality";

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

describe("pixelFit", () => {
  it("skala jest calkowita, a bufor pokrywa okno", () => {
    for (const [cw, ch, dpr] of [[1280, 720, 1], [1920, 1080, 1], [390, 844, 3], [1366, 768, 1.25], [800, 600, 2]] as const) {
      for (const level of ["low", "medium", "high"] as const) {
        const f = pixelFit(cw, ch, level, dpr);
        expect(Number.isInteger(f.scale)).toBe(true);
        expect(f.w * f.scale).toBeGreaterThanOrEqual(Math.floor(cw * dpr));
        expect(f.h * f.scale).toBeGreaterThanOrEqual(Math.floor(ch * dpr));
        expect(f.cssW).toBeCloseTo((f.w * f.scale) / dpr, 6);
      }
    }
  });
  it("wysokosc bufora jest bliska celowi z poziomu jakosci", () => {
    const f = pixelFit(1920, 1080, "medium");
    expect(f.scale).toBe(3);
    expect(f.h).toBe(QUALITY.medium.height);
    expect(pixelFit(1920, 1080, "high").h).toBe(540) // 1080/450=2.4 -> skala 2;
  });
  it("male okno nie dostaje wiekszego bufora niz ma pikseli", () => {
    const f = pixelFit(200, 100, "high");
    expect(f.h).toBe(100);
    expect(f.scale).toBe(1);
  });
  it("wymiary sa dodatnie nawet dla zerowego okna", () => {
    const s = pixelFit(0, 0, "low");
    expect(s.w).toBeGreaterThan(0);
    expect(s.h).toBeGreaterThan(0);
  });
});
