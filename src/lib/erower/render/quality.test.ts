import { describe, expect, it } from "vitest";
import { QUALITY, chooseQuality, internalSize } from "./quality";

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

describe("internalSize", () => {
  it("wysokosc ogranicza poziom jakosci, szerokosc wynika z proporcji", () => {
    const { w, h } = internalSize(1280, 720, "medium");
    expect(h).toBe(QUALITY.medium.height);
    expect(w).toBe(Math.round(QUALITY.medium.height * (16 / 9)));
  });
  it("male okno nie dostaje wiekszego bufora niz ma pikseli", () => {
    expect(internalSize(200, 100, "high").h).toBe(100);
  });
  it("wymiary sa dodatnie nawet dla zerowego okna", () => {
    const s = internalSize(0, 0, "low");
    expect(s.w).toBeGreaterThan(0);
    expect(s.h).toBeGreaterThan(0);
  });
});
