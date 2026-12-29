import { describe, expect, it } from "vitest";
import { createTrack, rng, STEP, TRACK_LENGTH } from "./track";

const track = createTrack(1990);

describe("rng", () => {
  it("jest deterministyczny i w zakresie 0..1", () => {
    const a = rng(42);
    const b = rng(42);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});

describe("createTrack", () => {
  it("to samo ziarno = ta sama trasa, inne ziarno = inna", () => {
    const again = createTrack(1990);
    const other = createTrack(7);
    for (const s of [0, 1234, 50_000, 149_000]) {
      expect(again.pointAt(s)).toEqual(track.pointAt(s));
    }
    expect(other.heightAt(20_000)).not.toBeCloseTo(track.heightAt(20_000), 3);
  });

  it("sasiednie punkty sa oddalone o ~STEP (droga ciagla, bez skokow)", () => {
    for (let s = 0; s < 20_000; s += 997) {
      const a = track.pointAt(s);
      const b = track.pointAt(s + STEP);
      const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      expect(d).toBeGreaterThan(STEP * 0.9);
      expect(d).toBeLessThan(STEP * 1.3);
    }
  });

  it("nachylenia sa jezdne: poza wzgorzem z wiatrakiem ponizej 12%", () => {
    let max = 0;
    for (let s = 0; s < TRACK_LENGTH; s += 25) {
      if (Math.abs(s - 8000) < 2500) continue;
      max = Math.max(max, Math.abs(track.slopeAt(s)));
    }
    expect(max).toBeLessThan(0.12);
  });

  it("przed wiatrakiem jest wyrazny podjazd", () => {
    expect(track.heightAt(8000) - track.heightAt(6500)).toBeGreaterThan(15);
  });

  it("start na dzialkach jest ziemny i bez przeszkod", () => {
    expect(track.surfaceAt(100)).toBe("dirt");
    expect(track.obstaclesBetween(0, 150)).toHaveLength(0);
  });

  it("przeszkody w oknie sa w oknie, na jezdni i powtarzalne", () => {
    const list = track.obstaclesBetween(5000, 9000);
    expect(list.length).toBeGreaterThan(5);
    for (const o of list) {
      expect(o.s).toBeGreaterThanOrEqual(5000);
      expect(o.s).toBeLessThanOrEqual(9000);
      expect(Math.abs(o.lateral)).toBeLessThanOrEqual(track.halfWidthAt(o.s));
    }
    expect(track.obstaclesBetween(5000, 9000)).toEqual(list);
  });

  it("punkty kontrolne rosna i mieszcza sie na trasie", () => {
    const ss = track.checkpoints.map((c) => c.s);
    expect([...ss].sort((a, b) => a - b)).toEqual(ss);
    expect(ss.at(-1)!).toBeLessThan(TRACK_LENGTH);
  });
});
