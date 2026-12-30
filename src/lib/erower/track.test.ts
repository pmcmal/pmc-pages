import { describe, expect, it } from "vitest";
import { HEIGHT_EXAGGERATION, MAP_SCALE } from "./scale";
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
    for (const s of [0, 1234, 2500, 7400]) {
      expect(again.pointAt(s)).toEqual(track.pointAt(s));
    }
    expect(other.heightAt(1000)).not.toBeCloseTo(track.heightAt(1000), 3);
  });

  it("sasiednie punkty sa oddalone o ~STEP (droga ciagla, bez skokow)", () => {
    for (let s = 0; s < 1000; s += 37) {
      const a = track.pointAt(s);
      const b = track.pointAt(s + STEP);
      const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
      expect(d).toBeGreaterThan(STEP * 0.9);
      expect(d).toBeLessThan(STEP * 1.3);
    }
  });

  it("trasa ma 150 km gry, a punkty kontrolne w skali mapy", () => {
    expect(TRACK_LENGTH * MAP_SCALE).toBe(150_000);
    const byId = Object.fromEntries(track.checkpoints.map((c) => [c.id, c.s]));
    expect(byId.sklep).toBe(150);
    expect(byId.wiatrak).toBe(400);
    expect(byId.morze).toBe(6000);
  });

  it("nachylenia fizyczne sa jezdne: poza wzgorzem z wiatrakiem ponizej 12%", () => {
    let max = 0;
    for (let s = 0; s < TRACK_LENGTH; s += 2) {
      if (Math.abs(s - 400) < 125) continue;
      max = Math.max(max, Math.abs(track.slopeAt(s)));
    }
    expect(max).toBeLessThan(0.12);
  });

  it("heightAt to wysokosc fizyczna razy przesada, slopeAt bez przesady", () => {
    const dh = track.heightAt(300) - track.heightAt(299);
    expect(dh / STEP).toBeCloseTo(track.slopeAt(299.5) * HEIGHT_EXAGGERATION, 3);
  });

  it("przed wiatrakiem jest wyrazny podjazd", () => {
    // 15 m w skali 1:1 / 20 * przesada 4 = 3 m na ekranie
    expect(track.heightAt(400) - track.heightAt(325)).toBeGreaterThan(3);
  });

  it("promien skretu nie spada ponizej ~60 m, a droga sie wije", () => {
    let minR = Infinity;
    let maxHeading = 0;
    for (let s = 0; s < TRACK_LENGTH - STEP; s += STEP) {
      const dh = Math.abs(track.pointAt(s + STEP).heading - track.pointAt(s).heading);
      if (dh > 1e-9) minR = Math.min(minR, STEP / dh);
      maxHeading = Math.max(maxHeading, Math.abs(track.pointAt(s).heading));
    }
    expect(minR).toBeGreaterThan(60);
    expect(maxHeading).toBeGreaterThan(0.3);
  });

  it("start na dzialkach jest ziemny i bez przeszkod", () => {
    expect(track.surfaceAt(90)).toBe("dirt");
    expect(track.obstaclesBetween(0, 100)).toHaveLength(0);
  });

  it("przeszkody w oknie sa w oknie, na jezdni i powtarzalne", () => {
    const list = track.obstaclesBetween(250, 450);
    expect(list.length).toBeGreaterThan(5);
    for (const o of list) {
      expect(o.s).toBeGreaterThanOrEqual(250);
      expect(o.s).toBeLessThanOrEqual(450);
      expect(Math.abs(o.lateral)).toBeLessThanOrEqual(track.halfWidthAt(o.s));
    }
    expect(track.obstaclesBetween(250, 450)).toEqual(list);
  });

  it("przeszkoda trafia sie srednio co kilka-kilkanascie sekund jazdy (6 m/s)", () => {
    const list = track.obstaclesBetween(100, 1100);
    const seconds = 1000 / 6 / list.length;
    expect(seconds).toBeGreaterThan(2);
    expect(seconds).toBeLessThan(15);
  });

  it("punkty kontrolne rosna i mieszcza sie na trasie", () => {
    const ss = track.checkpoints.map((c) => c.s);
    expect([...ss].sort((a, b) => a - b)).toEqual(ss);
    expect(ss.at(-1)!).toBeLessThan(TRACK_LENGTH);
  });
});
