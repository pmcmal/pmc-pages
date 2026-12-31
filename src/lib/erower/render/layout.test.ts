import { describe, expect, it } from "vitest";
import { createTrack } from "../track";
import { CHUNK, fieldTile, inWater, planChunk, settlement, type Kind } from "./layout";
import { TILE } from "./textures";

const track = createTrack(1990);
const WATER_KINDS: ReadonlySet<Kind> = new Set<Kind>(["pier", "boat", "fisher", "sailboat", "reeds", "pond"]);
const ON_ROAD_KINDS: ReadonlySet<Kind> = new Set<Kind>(["zebra"]);
const chunks = [-1, 0, 1, 2, 3, 6, 7, 10, 12, 17, 22, 35, 47];

describe("planChunk", () => {
  it("jest deterministyczny: ten sam kawalek daje te same obiekty", () => {
    for (const i of chunks) {
      expect(planChunk(track, i, { density: 0.8 })).toEqual(planChunk(createTrack(1990), i, { density: 0.8 }));
    }
  });

  it("zadne obiekty nie leza na jezdni ani poza swoim kawalkiem", () => {
    for (const i of chunks) {
      const s0 = i * CHUNK;
      for (const it of planChunk(track, i, { density: 1.1 })) {
        expect(it.s).toBeGreaterThanOrEqual(s0);
        expect(it.s).toBeLessThan(s0 + CHUNK);
        if (ON_ROAD_KINDS.has(it.k)) continue;
        expect(Math.abs(it.l), `${it.k} @ ${it.s.toFixed(1)}`).toBeGreaterThan(track.halfWidthAt(it.s) + 0.5);
      }
    }
  });

  it("zadne obiekty (poza wodnymi) nie stoja w wodzie", () => {
    for (const i of [5, 6, 7, 8, 9, 10, 28, 29, 30, 31, 32]) {
      for (const it of planChunk(track, i, { density: 1.1 })) {
        if (WATER_KINDS.has(it.k)) continue;
        expect(inWater(track, it.s, it.l), `${it.k} @ ${it.s.toFixed(1)}`).toBe(false);
      }
    }
  });

  it("dzialki ciagna sie tez przed brama (s < 0), a latarnia stoi przy morzu", () => {
    const back = planChunk(track, -1, { density: 0.8 });
    expect(back.filter((x) => x.k === "plot").length).toBeGreaterThan(3);
    expect(back.length).toBeGreaterThan(30);
    const lh = planChunk(track, Math.floor((track.checkpoints.find((c) => c.id === "morze")!.s + 330) / CHUNK), { density: 0.8 });
    expect(lh.some((x) => x.k === "lighthouse")).toBe(true);
  });

  it("swiat jest gesty: kazdy kawalek na trasie ma sporo obiektow", () => {
    for (const i of [1, 3, 8, 14, 20]) expect(planChunk(track, i, { density: 0.8 }).length).toBeGreaterThan(40);
  });

  it("slaby sprzet dostaje mniej ozdob, ale ten sam uklad glownych budynkow", () => {
    const hi = planChunk(track, 0, { density: 1.1 });
    const lo = planChunk(track, 0, { density: 0.45 });
    expect(lo.length).toBeLessThan(hi.length);
    expect(lo.filter((x) => x.k === "gazebo").length).toBeGreaterThan(0);
  });
});

describe("pola i osadnictwo", () => {
  it("kafelek ziemi jest deterministyczny i symetryczny w sensie funkcji (s, l)", () => {
    expect(fieldTile(track, 1234.5, 23)).toBe(fieldTile(track, 1234.5, 23));
    const kinds = new Set<number>();
    for (let s = 200; s < 1200; s += 30) for (const l of [-50, -30, 20, 40]) kinds.add(fieldTile(track, s, l));
    expect(kinds.has(TILE.WHEAT) && kinds.has(TILE.PLOWED) && kinds.has(TILE.RAPE)).toBe(true);
  });
  it("wies po dzialkach jest zabudowana, pola miedzy miejscowosciami rzadziej", () => {
    expect(settlement(track, 300)).toBeGreaterThan(0.8);
    expect(settlement(track, 50)).toBe(0);
  });
});
