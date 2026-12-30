// Test przejscia calej gry: zachlanny "gracz-bot" jezdzi, zbiera nagrody, kupuje na targu
// czesci, ktore najbardziej wydluzaja zasieg, i sprzedaje stare. Pilnuje, ze po kazdej
// jezdzie da sie realnie ulepszyc rower (inaczej gracz nie ma co robic) i ze morze jest osiagalne.
import { describe, expect, it } from "vitest";
import type { Part, SaveState } from "../types";
import { computeStats } from "./bike";
import { buyPart, mountPart, offerPrice, sellPart, sideGig, needsSideGig } from "./economy";
import { processRide } from "./progress";
import { newGame } from "./save";
import { botRideFull } from "./test-bot";

/** Zasieg po zamontowaniu ofert (bez kupowania); null = rower nie pojedzie (za ciezka bateria). */
function rangeWith(save: SaveState, offers: Part[]): number | null {
  const build = { ...save.build };
  for (const p of offers) (build as Record<string, Part>)[p.slot] = p;
  const st = computeStats(build);
  if (!st.complete || st.warnings.includes("erower.warn.batteryTooHeavy")) return null;
  return st.estimatedRangeKm;
}

/** Kupuje najlepsze oplacalne ulepszenia (pojedyncze albo pary), sprzedaje stare czesci. */
export function shop(save: SaveState): { save: SaveState; bought: string[] } {
  const bought: string[] = [];
  for (let guard = 0; guard < 20; guard++) {
    const base = rangeWith(save, []) ?? 0;
    let best: { ids: Part[]; gain: number } | null = null;
    const m = save.market;
    const consider = (ids: Part[]) => {
      const cost = ids.reduce((a, p) => a + offerPrice(p), 0);
      if (cost > save.money) return;
      const r = rangeWith(save, ids);
      if (r === null) return;
      const gain = r - base;
      if (gain > 0.3 && (!best || gain > best.gain)) best = { ids, gain };
    };
    // pojedyncze czesci, pary i trojki (np. rama + bateria + silnik na wyzsze napiecie)
    for (let i = 0; i < m.length; i++) {
      consider([m[i]]);
      for (let j = i + 1; j < m.length; j++) {
        if (m[i].slot === m[j].slot) continue;
        consider([m[i], m[j]]);
        for (let k = j + 1; k < m.length; k++) {
          if (m[k].slot !== m[i].slot && m[k].slot !== m[j].slot) consider([m[i], m[j], m[k]]);
        }
      }
    }
    if (!best) break;
    for (const p of (best as { ids: Part[] }).ids) {
      const old = save.build[p.slot];
      save = mountPart(buyPart(save, p.id), p.id);
      if (old) save = sellPart(save, old.id);
      bought.push(p.catalogId);
    }
  }
  return { save, bought };
}

export function playGame(maxRides = 40) {
  let save = newGame();
  const log: Array<{ ride: number; km: number; money: number; bought: string[]; done: string[] }> = [];
  for (let ride = 1; ride <= maxRides; ride++) {
    const summary = botRideFull(save.build).summary;
    const out = processRide(save, summary);
    save = out.save;
    while (needsSideGig(save)) save = sideGig(save);
    const s = shop(save);
    save = s.save;
    log.push({ ride, km: Math.round(summary.distance / 100) / 10, money: save.money, bought: s.bought, done: out.completed.map((c) => c.id) });
    if (save.completedChallenges.includes("morze")) break;
  }
  return { save, log };
}

describe("przejscie gry (zachlanny gracz-bot)", () => {
  const { save, log } = playGame();
  const dump = () => log.map((l) => `#${l.ride} ${l.km} km, ${l.money} zl, kupil [${l.bought.join(",")}] [${l.done.join(",")}]`).join("\n");

  it("dojezdza nad morze w rozsadnej liczbie jazd (nie za szybko, nie w nieskonczonosc)", () => {
    expect(save.completedChallenges, dump()).toContain("morze");
    expect(log.length, dump()).toBeGreaterThanOrEqual(8);
    expect(log.length, dump()).toBeLessThanOrEqual(25);
  });
  it("po pierwszej jezdzie da sie kupic ulepszenie, ktore realnie wydluza zasieg", () => {
    expect(log[0].bought.length, dump()).toBeGreaterThan(0);
    expect(log[1].km, dump()).toBeGreaterThan(log[0].km * 2);
  });
  it("nie ma dlugich przestojow bez zakupow", () => {
    let run = 0;
    let worst = 0;
    for (const l of log) {
      run = l.bought.length ? 0 : run + 1;
      worst = Math.max(worst, run);
    }
    expect(worst, dump()).toBeLessThanOrEqual(5);
  });
  it("kazdy poziom to kilka jazd: zadnego skoku od razu z poziomu 1 nad morze", () => {
    const firstOver = (km: number) => log.findIndex((l) => l.km >= km);
    expect(firstOver(40), dump()).toBeGreaterThan(1);
    expect(firstOver(120) - firstOver(40), dump()).toBeGreaterThanOrEqual(3);
  });
});
