import { describe, expect, it } from "vitest";
import { createTrack, TRACK_LENGTH } from "./track";
import { CARRY_LIMIT, COIN_GAP } from "./track-pickups";

const track = createTrack(1990);
const END = 6000;

describe("znajdzki na trasie", () => {
  it("sa deterministyczne i niezalezne od okna zapytania", () => {
    const a = track.coinsBetween(0, END);
    const b = createTrack(1990).coinsBetween(0, END);
    expect(b).toEqual(a);
    // suma okien = jedno duze okno
    const parts = [...track.coinsBetween(0, 2000), ...track.coinsBetween(2000.0001, END)];
    expect(parts.map((c) => c.id)).toEqual(a.map((c) => c.id));
    expect(createTrack(7).coinsBetween(0, END)).not.toEqual(a);
  });

  it("monety: grupy co ~110-200 m, id unikalne, na jezdni, nic na dzialkach przy starcie", () => {
    const coins = track.coinsBetween(0, END);
    expect(new Set(coins.map((c) => c.id)).size).toBe(coins.length);
    const groups = new Set(coins.map((c) => Math.floor(c.id / 8)));
    expect(groups.size).toBeGreaterThan(END / 200); // gesciej niz co 200 m
    expect(groups.size).toBeLessThan(END / 100);
    for (const c of coins) {
      expect(Math.abs(c.lateral)).toBeLessThanOrEqual(track.halfWidthAt(c.s) * 0.62 + 1e-6);
      expect(c.s).toBeGreaterThanOrEqual(30);
    }
    // szereg: monety jednej grupy leza w jednej linii co COIN_GAP
    const g = coins.filter((c) => Math.floor(c.id / 8) === [...groups][3]);
    for (let i = 1; i < g.length; i++) {
      expect(g[i].lateral).toBe(g[0].lateral);
      expect((g[i].s - g[i - 1].s) % COIN_GAP).toBeCloseTo(0, 6);
    }
  });

  it("offsety sa mieszane: nie wszystkie grupy na srodku", () => {
    const lat = new Map<number, number>();
    for (const c of track.coinsBetween(0, END)) lat.set(Math.floor(c.id / 8), c.lateral);
    const centre = [...lat.values()].filter((l) => l === 0).length;
    expect(centre / lat.size).toBeLessThan(0.4);
    expect(new Set([...lat.values()].map((l) => Math.sign(l))).size).toBe(3);
  });

  it("nic nie lezy na przeszkodzie", () => {
    const obs = track.obstaclesBetween(0, END);
    const near = (s: number, l: number, pad: number) => obs.some((o) => Math.abs(o.s - s) < 1.5 && Math.abs(o.lateral - l) < o.radius + pad);
    for (const c of track.coinsBetween(0, END)) expect(near(c.s, c.lateral, 0.5)).toBe(false);
    for (const p of track.parcelsBetween(0, END)) expect(near(p.s, p.lateral, 0.7)).toBe(false);
  });

  it("paczki co ~560 m, z boku od osi; dostawy rzadsze i po pierwszej paczce", () => {
    const parcels = track.parcelsBetween(0, END);
    expect(parcels.length).toBeGreaterThanOrEqual(8);
    for (const p of parcels) expect(Math.abs(p.lateral)).toBeGreaterThan(0.2);
    for (let i = 1; i < parcels.length; i++) expect(parcels[i].s - parcels[i - 1].s).toBeGreaterThan(300);
    const del = track.deliveriesBetween(0, END);
    expect(del.length).toBeGreaterThanOrEqual(8);
    expect(del[0].s).toBeGreaterThan(parcels[0].s);
    for (let i = 1; i < del.length; i++) expect(del[i].s - del[i - 1].s).toBeGreaterThan(250);
    for (const d of del) {
      expect(Math.abs(d.lateral)).toBeLessThanOrEqual(track.halfWidthAt(d.s));
      expect(Math.sign(d.lateral)).toBe(d.side);
      for (const cp of track.checkpoints) expect(Math.abs(cp.s - d.s)).toBeGreaterThan(40);
    }
  });

  it("dzialaja do konca trasy i limit bagaznika to 3", () => {
    expect(track.coinsBetween(TRACK_LENGTH - 500, TRACK_LENGTH).length).toBeGreaterThan(0);
    expect(CARRY_LIMIT).toBe(3);
  });
});
