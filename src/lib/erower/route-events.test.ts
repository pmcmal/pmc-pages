import { describe, expect, it } from "vitest";
import { eventStarts, forcedEvents, generateRouteEvents } from "./route-events";
import { TRACK_LENGTH } from "./track";

const gen = (rideSeed: number) => generateRouteEvents(1990, rideSeed, TRACK_LENGTH);

describe("route-events", () => {
  it("jest deterministyczny dla tych samych ziaren", () => {
    expect(JSON.stringify(gen(0))).toBe(JSON.stringify(generateRouteEvents(1990, 0, TRACK_LENGTH + 0)));
    expect(JSON.stringify(gen(3))).toBe(JSON.stringify(gen(3)));
  });

  it("kolejne jazdy roznia sie od siebie", () => {
    expect(JSON.stringify(gen(1))).not.toBe(JSON.stringify(gen(2)));
    expect(JSON.stringify(gen(0))).not.toBe(JSON.stringify(gen(1)));
  });

  it.each([0, 1, 2, 5, 9])("odstepy: cos sie dzieje co 20-40 s (jazda %i)", (seed) => {
    const ev = gen(seed);
    const starts = eventStarts(ev).filter((s) => s < TRACK_LENGTH - 800);
    expect(starts[0]).toBeGreaterThanOrEqual(100);
    expect(starts[0]).toBeLessThan(400);
    let maxGap = 0;
    for (let i = 1; i < starts.length; i++) maxGap = Math.max(maxGap, starts[i] - starts[i - 1]);
    // przy 5-7 m/s 450 m to ponad minuta, wiec wiatr/deszcz/spotkania musza sie przeplatac gesciej
    expect(maxGap).toBeLessThan(450);
    // srednio nie czesciej niz co ~10 s (60 m)
    expect(starts.length).toBeLessThan((TRACK_LENGTH - 800) / 60);
    expect(starts.length).toBeGreaterThan((TRACK_LENGTH - 800) / 400);
  });

  it("odcinki tego samego rodzaju sie nie nakladaja, spotkania sa po jednym", () => {
    const ev = gen(4);
    for (const lane of [ev.wind, ev.rain, ev.encounters.map((e) => ({ s0: e.start, s1: e.end }))]) {
      for (let i = 1; i < lane.length; i++) expect(lane[i].s0).toBeGreaterThanOrEqual(lane[i - 1].s1);
    }
  });

  it("parametry zdarzen mieszcza sie w zalozonych zakresach", () => {
    for (const seed of [0, 1, 2]) {
      const ev = gen(seed);
      for (const w of ev.wind) {
        expect(Math.abs(w.speed)).toBeGreaterThanOrEqual(1);
        expect(Math.abs(w.speed)).toBeLessThanOrEqual(4);
        expect(w.s1 - w.s0).toBeGreaterThanOrEqual(200);
        expect(w.s1 - w.s0).toBeLessThanOrEqual(500);
      }
      for (const e of ev.encounters) {
        if (e.kind === "dog") {
          expect(e.chaseS).toBeGreaterThanOrEqual(6);
          expect(e.chaseS).toBeLessThanOrEqual(10);
        } else {
          expect(e.start).toBeGreaterThanOrEqual(500);
          expect(e.speed * 3.6).toBeGreaterThanOrEqual(11.5);
          expect(e.speed * 3.6).toBeLessThanOrEqual(15);
        }
      }
    }
  });

  it("wiatr jest w przyblizeniu obojetny (srednio nie wieje w jedna strone)", () => {
    let sum = 0;
    let len = 0;
    for (let seed = 0; seed < 20; seed++) {
      for (const w of gen(seed).wind) {
        sum += w.speed * (w.s1 - w.s0);
        len += w.s1 - w.s0;
      }
    }
    expect(Math.abs(sum / len)).toBeLessThan(1.2);
  });

  it("forcedEvents daje jedno zdarzenie", () => {
    expect(forcedEvents("rain", 100).rain).toHaveLength(1);
    expect(forcedEvents("dog", 100).encounters[0].kind).toBe("dog");
    expect(forcedEvents("tractor", 100).encounters[0].kind).toBe("tractor");
    expect(forcedEvents("wind", 100).wind[0].speed).toBeLessThan(0);
    expect(forcedEvents("wind-tail", 100).wind[0].speed).toBeGreaterThan(0);
  });
});
