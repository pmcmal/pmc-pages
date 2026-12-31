import { describe, expect, it } from "vitest";
import { createTrack } from "../track";
import { CHECKPOINT_CLEARANCE, groundHeight, PLOTS_END, rightVector, urbanWeight, waterDip, waterLevel, WATER_BODIES, worldPos } from "./placement";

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
    for (const s of [50, 150, 3000, 7000]) {
      expect(groundHeight(track, s, 0)).toBeCloseTo(track.heightAt(s));
      expect(groundHeight(track, s, track.halfWidthAt(s) * 0.9)).toBeCloseTo(track.heightAt(s));
    }
  });
  it("ciagla wzdluz trasy (brak szwow na granicy kawalkow)", () => {
    for (const lat of [-30, -8, 8, 30]) {
      const a = groundHeight(track, 400 - 1e-4, lat);
      const b = groundHeight(track, 400 + 1e-4, lat);
      expect(Math.abs(a - b)).toBeLessThan(0.01);
    }
  });
  it("jezioro obniza teren po prawej stronie, nie po lewej", () => {
    expect(waterDip(1250, 40)).toBeGreaterThan(2);
    expect(waterDip(1250, -40)).toBe(0);
    expect(waterDip(1000, 40)).toBe(0);
    expect(groundHeight(track, 1250, 40)).toBeLessThan(track.heightAt(1250) - 2);
  });
  it("dno zbiornika lezy pod lustrem wody na calej dlugosci (nic nie przebija)", () => {
    for (const w of WATER_BODIES) {
      const level = waterLevel(track, w);
      for (let s = w.s - w.halfLength * 0.6; s <= w.s + w.halfLength * 0.6; s += 7) {
        for (let l = w.nearLateral + 10; l <= Math.min(w.farLateral, 60); l += 5) {
          expect(groundHeight(track, s, l)).toBeLessThan(level);
        }
      }
    }
  });
  it("droga nad woda jest plaska, wiec lustro wody jest tuz pod nia na calym odcinku", () => {
    for (const w of WATER_BODIES) {
      for (let s = w.s - w.halfLength; s <= w.s + w.halfLength; s += 10) {
        expect(Math.abs(track.heightAt(s) - track.heightAt(w.s))).toBeLessThan(0.5);
      }
    }
  });
});

describe("rekwizyty przy punktach kontrolnych w skali mapy", () => {
  it("pasy zabudowy sasiednich punktow sie nie nachodza i nie wchodza na dzialki", () => {
    const cps = track.checkpoints;
    for (let i = 1; i < cps.length; i++) {
      const gap = cps[i].s - cps[i - 1].s;
      expect(gap).toBeGreaterThan(CHECKPOINT_CLEARANCE[cps[i].id] + CHECKPOINT_CLEARANCE[cps[i - 1].id]);
    }
    expect(cps[0].s - CHECKPOINT_CLEARANCE[cps[0].id]).toBeGreaterThanOrEqual(PLOTS_END);
  });
  it("zbiorniki wodne leza przy swoich punktach i nie nachodza na zabudowe", () => {
    const byId = Object.fromEntries(track.checkpoints.map((c) => [c.id, c.s]));
    const lake = WATER_BODIES[0];
    const sea = WATER_BODIES[1];
    expect(lake.s).toBe(byId.jezioro);
    expect(sea.s).toBe(byId.morze);
    expect(lake.s - lake.halfLength).toBeGreaterThan(byId.miasteczko + CHECKPOINT_CLEARANCE.miasteczko);
    expect(lake.s + lake.halfLength).toBeLessThan(byId.powiat - CHECKPOINT_CLEARANCE.powiat);
  });
  it("teren przy jeziorze i wiatraku ma ciagla wysokosc (bez szczelin miedzy kawalkami 200 m)", () => {
    for (const s of [199.999, 399.999, 1199.999]) {
      for (const lat of [-40, 5, 40, 60]) {
        expect(Math.abs(groundHeight(track, s, lat) - groundHeight(track, s + 0.002, lat))).toBeLessThan(0.05);
      }
    }
  });
});

describe("start i miejscowosci", () => {
  it("przed startem (s < 0) droga biegnie prosto do tylu, bez skoku na s = 0", () => {
    const a = worldPos(track, 0, 0);
    const b = worldPos(track, -30, 0);
    expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(30, 3);
    expect(b.heading).toBeCloseTo(a.heading);
    expect(Math.abs(groundHeight(track, -0.001, 20) - groundHeight(track, 0.001, 20))).toBeLessThan(0.01);
  });
  it("zabudowa miejska jest w centrum miast, nie na polach; rowek przy drodze znika w miescie", () => {
    const town = track.checkpoints.find((c) => c.id === "powiat")!.s;
    expect(urbanWeight(track, town)).toBe(1);
    expect(urbanWeight(track, 400)).toBe(0);
    const hw = track.halfWidthAt(400);
    expect(groundHeight(track, 400, hw + 2.6)).toBeLessThan(track.heightAt(400) - 0.3);
  });
});
