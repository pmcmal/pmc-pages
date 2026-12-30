import { describe, expect, it } from "vitest";
import type { SaveState } from "../types";
import { makePart, tierOf } from "./catalog";
import { CHALLENGES } from "./challenges";
import {
  applyWear, bikeSellPrice, buyPart, mountPart, needsSideGig, offerPrice, partSellPrice, partValue,
  ensureMarketCoverage, MARKET_SIZE, refreshMarket, SLOTS, sellBike, sellPart, sideGig, TIER_UNLOCKS, unlockedTier, unmountPart,
} from "./economy";
import { newGame, validateSave } from "./save";

describe("wartosc czesci", () => {
  it("basePrice * (0.3 + 0.6 * stan)", () => {
    expect(partValue(makePart("hub250", 1, 1))).toBe(360);
    expect(partValue(makePart("hub250", 1, 0))).toBe(120);
  });
  it("sprzedaz czesci to 50% wartosci, oferta targu to 0.35 + 0.55 * stan", () => {
    const p = makePart("hub250", 1, 1);
    expect(partSellPrice(p)).toBe(180);
    expect(offerPrice(p)).toBe(360);
  });
});

describe("sprzedaz roweru", () => {
  it("oproznia gniazda, dodaje pieniadze i zlicza sprzedaz", () => {
    const g = newGame();
    const r = sellBike(g);
    expect(r.price).toBeGreaterThan(0);
    expect(Object.values(r.save.build).every((p) => p === null)).toBe(true);
    expect(r.save.money).toBe(g.money + r.price);
    expect(r.save.bikesSold).toBe(1);
  });
  it("premia za zasieg: 25 zl/km, ale najwyzej wartosc czesci", () => {
    const g = newGame();
    const base = bikeSellPrice(g);
    const km10 = bikeSellPrice({ ...g, bikeBestDistance: 4_000 });
    expect(km10 - base).toBe(100);
    const huge = bikeSellPrice({ ...g, bikeBestDistance: 5_000_000 });
    const value = Object.values(g.build).reduce((a, p) => a + (p ? partValue(p) : 0), 0);
    expect(huge).toBe(Math.round(value * 0.7 + value));
  });
  it("pusty rower sie nie sprzedaje", () => {
    const g = newGame();
    const empty = sellBike(g).save;
    expect(sellBike(empty).price).toBe(0);
  });
});

describe("magazyn i montaz", () => {
  it("kup -> inventory, zamontuj, zdejmij; zmiana roweru zeruje rekord zasiegu", () => {
    let g: SaveState = { ...newGame(), money: 5000, bikeBestDistance: 8000 };
    const offer = g.market[0];
    g = buyPart(g, offer.id);
    expect(g.inventory.map((p) => p.id)).toContain(offer.id);
    expect(g.money).toBe(5000 - offerPrice(offer));
    g = mountPart(g, offer.id);
    expect(g.build[offer.slot]?.id).toBe(offer.id);
    expect(g.bikeBestDistance).toBe(0);
    g = unmountPart(g, offer.slot);
    expect(g.build[offer.slot]).toBeNull();
    expect(g.inventory.some((p) => p.id === offer.id)).toBe(true);
    g = sellPart(g, offer.id);
    expect(g.inventory.some((p) => p.id === offer.id)).toBe(false);
  });
  it("nie kupisz bez pieniedzy", () => {
    const g = { ...newGame(), money: 0 };
    const o = g.market.find((p) => offerPrice(p) > 0);
    expect(buyPart(g, o!.id)).toBe(g);
  });
});

describe("targ", () => {
  it("ma MARKET_SIZE ofert o unikalnych id i stanie 0.5-1", () => {
    const m = newGame().market;
    expect(m).toHaveLength(MARKET_SIZE);
    expect(new Set(m.map((p) => p.id)).size).toBe(MARKET_SIZE);
    for (const p of m) {
      expect(p.condition).toBeGreaterThanOrEqual(0.5);
      expect(p.condition).toBeLessThanOrEqual(1);
    }
  });
  it("gwarantuje oferte w kazdym pustym gniezdzie, tez po sprzedazy roweru", () => {
    for (let i = 0; i < 30; i++) {
      const sold = sellBike({ ...newGame(), ridesCount: i }).save;
      const m = refreshMarket({ ...sold, ridesCount: i + 100 }).market;
      for (const slot of ["frame", "motor", "battery", "controller", "tires"] as const) {
        expect(m.some((p) => p.slot === slot)).toBe(true);
      }
    }
  });
  it("gwarantowana oferta to najtansza pozycja gniazda dostepna na danym poziomie", () => {
    const sold = sellBike(newGame()).save;
    const m = refreshMarket(sold).market;
    const frames = m.filter((p) => p.slot === "frame");
    expect(frames.some((p) => p.catalogId === "wigry")).toBe(true);
  });
  it("na poczatku nie oferuje towaru wyzszych poziomow", () => {
    for (let i = 0; i < 20; i++) {
      const m = refreshMarket({ ...newGame(), ridesCount: i }).market;
      expect(m.every((p) => ["wigry", "wkretarka", "zelowe", "ster15", "lyse"].includes(p.catalogId))).toBe(true);
    }
  });
  it("po odblokowaniu pojawia sie wyzszy poziom, a odblokowania wynikaja z wyzwan", () => {
    expect(unlockedTier([])).toBe(0);
    expect(unlockedTier(["wiatrak"])).toBe(0);
    expect(unlockedTier(["sklep"])).toBe(1);
    expect(unlockedTier(["sklep", "miasteczko"])).toBe(2);
    expect(unlockedTier(["sklep", "miasteczko", "powiat"])).toBe(3);
    // odblokowania z CHALLENGES zgadzaja sie z economy.TIER_UNLOCKS (opis w garazu = dzialanie)
    for (const c of CHALLENGES) expect(TIER_UNLOCKS[c.id] ?? 0).toBe(c.unlocksTier);
    const g = { ...newGame(), completedChallenges: ["sklep", "miasteczko", "powiat"] };
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) refreshMarket({ ...g, ridesCount: i }).market.forEach((p) => seen.add(p.catalogId));
    expect(seen.has("mid750") || seen.has("szosa") || seen.has("lifepo48")).toBe(true);
  });
  it("po kazdym odblokowaniu kazde gniazdo ma oferte z dwoch najwyzszych poziomow (jest czym ulepszac)", () => {
    for (const done of [["sklep"], ["sklep", "miasteczko"], ["sklep", "miasteczko", "powiat"]]) {
      const top = unlockedTier(done);
      for (let i = 0; i < 10; i++) {
        const m = refreshMarket({ ...newGame(), completedChallenges: done, ridesCount: i }).market;
        for (const slot of SLOTS) {
          expect(m.some((p) => p.slot === slot && tierOf(p) >= top - 1 && tierOf(p) > 0)).toBe(true);
        }
      }
    }
  });
});

describe("zuzycie", () => {
  it("opony 0.4%/km, bateria 1% na jazde, reszta 0.1%/km", () => {
    const g = newGame();
    const w = applyWear(g.build, { distance: 10_000, time: 0, maxSpeed: 0, energyUsedWh: 0, pedalEnergyWh: 0, checkpoints: [], obstaclesHit: 0 });
    expect(g.build.tires!.condition - w.tires!.condition).toBeCloseTo(0.04, 5);
    expect(g.build.battery!.condition - w.battery!.condition).toBeCloseTo(0.01, 5);
    expect(g.build.motor!.condition - w.motor!.condition).toBeCloseTo(0.01, 5);
  });
});

describe("fucha u sasiada", () => {
  it("tylko gdy niekompletny i nie stac na najtansze brakujace czesci", () => {
    const g = newGame();
    expect(needsSideGig(g)).toBe(false);
    const sold = { ...sellBike(g).save, money: 0 };
    const stuck = refreshMarket(sold);
    expect(needsSideGig(stuck)).toBe(true);
    expect(sideGig(stuck).money).toBe(100);
    const rich = { ...stuck, money: 99999 };
    expect(needsSideGig(rich)).toBe(false);
    expect(sideGig(rich).money).toBe(99999);
  });
  it("wielokrotne fuchy w koncu pozwalaja zlozyc rower", () => {
    let g = refreshMarket({ ...sellBike(newGame()).save, money: 0 });
    for (let i = 0; i < 30 && needsSideGig(g); i++) g = sideGig(g);
    expect(needsSideGig(g)).toBe(false);
  });
});

describe("gra sie nie blokuje (brak czesci na targu)", () => {
  // Targ bez zadnych opon: tak wygladal po jezdzie kompletnym rowerem.
  const noTiresMarket = (s: SaveState): SaveState => ({
    ...s, market: [makePart("hub250", 900, 0.8), makePart("goral", 901, 0.8), makePart("pack36", 902, 0.8)], nextId: 903,
  });
  const covers = (s: SaveState) =>
    SLOTS.every((slot) => s.build[slot] || s.inventory.some((p) => p.slot === slot) || s.market.some((p) => p.slot === slot));

  it("po sprzedazy roweru targ ma czesc do kazdego pustego gniazda", () => {
    const sold = sellBike(noTiresMarket(newGame())).save;
    expect(covers(sold)).toBe(true);
    expect(sold.market.some((p) => p.catalogId === "lyse")).toBe(true);
  });
  it("po sprzedazy ostatnich opon z magazynu wracaja na targ", () => {
    const g = noTiresMarket(newGame());
    const tires = g.build.tires!;
    const s = sellPart({ ...g, build: { ...g.build, tires: null }, inventory: [tires] }, tires.id);
    expect(s.market.some((p) => p.slot === "tires")).toBe(true);
  });
  it("wczytanie zapisu, ktory utknal przed poprawka, dopisuje brakujace oferty", () => {
    const stuck = { ...noTiresMarket(newGame()), build: { frame: null, motor: null, battery: null, controller: null, tires: null } };
    const fixed = validateSave(JSON.parse(JSON.stringify(stuck)))!;
    expect(covers(fixed)).toBe(true);
    // 300 zl startu wystarcza na komplet najtanszych czesci (stan 0.7), wiec nie trzeba dorabiac
    expect(needsSideGig({ ...fixed, money: 300 })).toBe(false);
  });
  it("nie dubluje ofert i nie zmienia targu, gdy niczego nie brakuje", () => {
    const g = newGame();
    expect(ensureMarketCoverage(g)).toBe(g);
    const once = ensureMarketCoverage(sellBike(g).save);
    expect(ensureMarketCoverage(once)).toBe(once);
  });
  it("id nowych ofert sa unikalne", () => {
    const sold = sellBike(noTiresMarket(newGame())).save;
    const ids = sold.market.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("stare zapisy po zmianie odblokowan", () => {
  it("zaliczony sklep i targ z samym tierem 0: po wczytaniu targ ma towar z poziomu 1", () => {
    const g = newGame();
    const old = JSON.parse(JSON.stringify({ ...g, completedChallenges: ["sklep"], ridesCount: 3 }));
    expect(old.market.every((p: { catalogId: string }) => tierOf(makePart(p.catalogId, 1)) === 0)).toBe(true);
    const fixed = validateSave(old)!;
    expect(fixed.market.some((p) => tierOf(p) >= 1)).toBe(true);
  });
  it("nowa gra bez wyzwan: targ zostaje bez zmian", () => {
    const g = newGame();
    expect(validateSave(JSON.parse(JSON.stringify(g)))!.market.map((p) => p.id)).toEqual(g.market.map((p) => p.id));
  });
});
