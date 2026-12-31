import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makePart } from "./catalog";
import { MARKET_SIZE } from "./economy";
import { loadSave, newGame, SAVE_KEY, storeSave, validateSave } from "./save";

class MemStorage {
  data = new Map<string, string>();
  getItem(k: string) { return this.data.get(k) ?? null; }
  setItem(k: string, v: string) { this.data.set(k, v); }
}

beforeEach(() => { vi.stubGlobal("localStorage", new MemStorage()); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("newGame", () => {
  it("300 zl, kompletny rower tieru 0, targ", () => {
    const g = newGame();
    expect(g.money).toBe(300);
    expect(Object.values(g.build).every(Boolean)).toBe(true);
    expect(g.market).toHaveLength(MARKET_SIZE);
    const ids = [...Object.values(g.build), ...g.market].map((p) => p!.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(g.nextId).toBeGreaterThan(Math.max(...ids.map((i) => Number(i.slice(1)))));
  });
});

describe("zapis", () => {
  it("round-trip", () => {
    const g = { ...newGame(), money: 777, bestDistance: 12345 };
    storeSave(g);
    const l = loadSave();
    expect(l.money).toBe(777);
    expect(l.bestDistance).toBe(12345);
    expect(l.build.frame?.catalogId).toBe(g.build.frame?.catalogId);
  });
  it("uszkodzony JSON -> nowa gra", () => {
    localStorage.setItem(SAVE_KEY, "{nie json");
    expect(loadSave().money).toBe(300);
  });
  it("zla wersja lub ksztalt -> nowa gra", () => {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ version: 99, money: 5 }));
    expect(loadSave().money).toBe(300);
    expect(validateSave(null)).toBeNull();
    expect(validateSave({ version: 1 })).toBeNull();
  });
  it("czesc w zlym gniezdzie lub nieznana: gniazdo odrzucone / pominieta", () => {
    const g = newGame();
    const bad = JSON.parse(JSON.stringify(g));
    bad.build.frame = makePart("hub250", 9);
    expect(validateSave(bad)).toBeNull();
    const unknown = JSON.parse(JSON.stringify(g));
    unknown.inventory = [{ id: "p99", catalogId: "nie-ma", condition: 1 }];
    expect(validateSave(unknown)!.inventory).toEqual([]);
  });
  it("warunki sa przycinane, a nextId wyprzedza uzyte id", () => {
    const g = JSON.parse(JSON.stringify(newGame()));
    g.build.tires.condition = 7;
    g.money = -50;
    g.nextId = 1;
    const v = validateSave(g)!;
    expect(v.build.tires!.condition).toBe(1);
    expect(v.money).toBe(0);
    expect(v.nextId).toBeGreaterThan(5);
  });
  it("brak/zepsuty localStorage nie wywala", () => {
    vi.stubGlobal("localStorage", { getItem() { throw new Error("denied"); }, setItem() { throw new Error("quota"); } });
    expect(() => storeSave(newGame())).not.toThrow();
    expect(loadSave().money).toBe(300);
  });
});
