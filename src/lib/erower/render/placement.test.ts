import { describe, expect, it } from "vitest";
import { createTrack } from "../track";
import { groundHeight, rightVector, waterDip, worldPos } from "./placement";

const track = createTrack(1990);

describe("rightVector", () => {
  it("jadac na +Z (heading 0) prawa strona to -X", () => {
    const r = rightVector(0);
    expect(r.x).toBeCloseTo(-1);
    expect(r.z).toBeCloseTo(0);
  });
  it("jest prostopadly do kierunku jazdy i jednostkowy", () => {
    for (const h of [0.3, 1.2, -2, 3]) {
      const r = rightVector(h);
      expect(r.x * Math.sin(h) + r.z * Math.cos(h)).toBeCloseTo(0);
      expect(Math.hypot(r.x, r.z)).toBeCloseTo(1);
    }
  });
});

describe("worldPos", () => {
  it("lateral 0 = punkt trasy", () => {
    const p = track.pointAt(2500);
    const w = worldPos(track, 2500, 0);
    expect(w.x).toBeCloseTo(p.x);
    expect(w.z).toBeCloseTo(p.z);
    expect(w.y).toBeCloseTo(p.y);
  });
  it("odsuniecie o lateral jest dokladnie tej dlugosci, prostopadle do drogi", () => {
    const p = track.pointAt(5000);
    const w = worldPos(track, 5000, 2.5);
    expect(Math.hypot(w.x - p.x, w.z - p.z)).toBeCloseTo(2.5);
    expect((w.x - p.x) * Math.sin(p.heading) + (w.z - p.z) * Math.cos(p.heading)).toBeCloseTo(0);
  });
  it("dodatni lateral jest po prawej, patrzac w kierunku jazdy", () => {
    // prawa strona: iloczyn wektorowy (kierunek x przesuniecie) wskazuje w dol (-Y), gdy Y jest w gore
    const p = track.pointAt(5000);
    const w = worldPos(track, 5000, 3);
    const fx = Math.sin(p.heading);
    const fz = Math.cos(p.heading);
    const crossY = fz * (w.x - p.x) - fx * (w.z - p.z);
    expect(crossY).toBeLessThan(0);
  });
});

describe("groundHeight", () => {
  it("na jezdni = wysokosc drogi", () => {
    for (const s of [100, 3000, 9000]) {
      expect(groundHeight(track, s, 0)).toBeCloseTo(track.heightAt(s));
      expect(groundHeight(track, s, track.halfWidthAt(s) * 0.9)).toBeCloseTo(track.heightAt(s));
    }
  });
  it("ciagla wzdluz trasy (brak szwow na granicy kawalkow)", () => {
    for (const lat of [-30, -8, 8, 30]) {
      const a = groundHeight(track, 4000 - 1e-4, lat);
      const b = groundHeight(track, 4000 + 1e-4, lat);
      expect(Math.abs(a - b)).toBeLessThan(0.01);
    }
  });
  it("jezioro obniza teren po prawej stronie, nie po lewej", () => {
    expect(waterDip(25_000, 40)).toBeGreaterThan(3);
    expect(waterDip(25_000, -40)).toBe(0);
    expect(waterDip(20_000, 40)).toBe(0);
    expect(groundHeight(track, 25_000, 40)).toBeLessThan(track.heightAt(25_000) - 2);
  });
});
