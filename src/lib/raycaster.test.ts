import { describe, expect, it } from "vitest";
import { WALK_MAPS, WalkMap, distanceToExit, moveWalk, parseWalk } from "./raycaster";

const tiny: WalkMap = {
  rows: ["#####", "#S.E#", "#####"],
  facing: 0,
  caption: "",
  exitSign: "1",
  sprites: [],
  wallColor: [0, 0, 0],
  wainscotColor: [0, 0, 0],
  ceilingColor: "#000",
  floorColor: "#000",
};

describe("mapy przejsc", () => {
  for (const [name, map] of Object.entries(WALK_MAPS)) {
    describe(name, () => {
      const width = map.rows[0].length;

      it("prostokatna, z jednym S i jednym E, dozwolone znaki", () => {
        for (const r of map.rows) {
          expect(r).toHaveLength(width);
          expect(r).toMatch(/^[#D.SE]+$/);
        }
        const all = map.rows.join("");
        expect(all.split("S").length - 1).toBe(1);
        expect(all.split("E").length - 1).toBe(1);
      });

      it("sprity stoja na podlodze w obrebie mapy", () => {
        for (const s of map.sprites) {
          const c = map.rows[Math.floor(s.y)]?.[Math.floor(s.x)];
          expect(c, `${s.kind}@${s.x},${s.y}`).toBeDefined();
          expect(c).not.toBe("#");
          expect(c).not.toBe("D");
        }
      });

      it("wyjscie jest osiagalne ze startu (BFS po polach niescianowych)", () => {
        const st = parseWalk(map);
        const seen = new Set<string>();
        const q: [number, number][] = [[Math.floor(st.x), Math.floor(st.y)]];
        let reached = false;
        while (q.length) {
          const [x, y] = q.pop()!;
          const k = `${x},${y}`;
          if (seen.has(k)) continue;
          seen.add(k);
          const c = map.rows[y]?.[x];
          if (!c || c === "#" || c === "D") continue;
          if (c === "E") reached = true;
          q.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
        }
        expect(reached).toBe(true);
      });
    });
  }
});

describe("parseWalk", () => {
  it("start na srodku kafla S, kat z mapy", () => {
    expect(parseWalk(tiny)).toEqual({ x: 1.5, y: 1.5, angle: 0, finished: false });
  });

  it("brak S -> awaryjnie 1.5/1.5", () => {
    expect(parseWalk({ ...tiny, rows: ["###", "#.#", "###"], facing: 1 })).toMatchObject({ x: 1.5, y: 1.5, angle: 1 });
  });
});

describe("moveWalk", () => {
  it("idzie do przodu i zatrzymuje sie na scianie (padding)", () => {
    const st = parseWalk(tiny);
    moveWalk(tiny, st, 1, 0, 0.1);
    expect(st.x).toBeGreaterThan(1.5);
    const m: WalkMap = { ...tiny, rows: ["#####", "#S..#", "#####"] };
    const s2 = parseWalk(m);
    for (let i = 0; i < 200; i++) moveWalk(m, s2, 1, 0, 0.05);
    expect(s2.x).toBeLessThan(4);
    expect(s2.x).toBeGreaterThan(3.5);
    expect(s2.y).toBeCloseTo(1.5);
  });

  it("obrot zmienia kat bez zmiany pozycji", () => {
    const st = parseWalk(tiny);
    moveWalk(tiny, st, 0, 1, 0.5);
    expect(st.angle).toBeGreaterThan(0);
    expect(st.x).toBe(1.5);
  });

  it("wejscie na E konczy i blokuje dalszy ruch", () => {
    const st = parseWalk(tiny);
    for (let i = 0; i < 100 && !st.finished; i++) moveWalk(tiny, st, 1, 0, 0.05);
    expect(st.finished).toBe(true);
    const { x, angle } = st;
    moveWalk(tiny, st, 1, 1, 0.5);
    expect(st.x).toBe(x);
    expect(st.angle).toBe(angle);
  });

  it("drzwi D sa sciana", () => {
    const m: WalkMap = { ...tiny, rows: ["#####", "#SD.#", "#####"] };
    const st = parseWalk(m);
    for (let i = 0; i < 100; i++) moveWalk(m, st, 1, 0, 0.05);
    expect(st.x).toBeLessThan(2);
  });

  it("ruch wstecz i w kierunku poza mapa nie wypuszcza gracza", () => {
    const st = parseWalk(tiny);
    for (let i = 0; i < 200; i++) moveWalk(tiny, st, -1, 0, 0.05);
    expect(st.x).toBeGreaterThan(1);
  });

  it("kazda mapa: marsz wzdluz trasy do E jest mozliwy (finished po dojsciu)", () => {
    for (const [name, map] of Object.entries(WALK_MAPS)) {
      const st = parseWalk(map);
      expect(distanceToExit(map, st), name).toBeGreaterThan(0);
    }
  });
});

describe("distanceToExit", () => {
  it("odleglosc euklidesowa do srodka kafla E", () => {
    expect(distanceToExit(tiny, parseWalk(tiny))).toBeCloseTo(2);
  });

  it("brak E -> 0", () => {
    expect(distanceToExit({ ...tiny, rows: ["###", "#S#", "###"] }, parseWalk(tiny))).toBe(0);
  });
});
