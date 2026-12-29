import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CalendarEntry,
  FALLBACK_ENTRIES,
  clearCachedMonth,
  daysInMonth,
  fillMonth,
  getCachedMonth,
  loadMonth,
  setCachedMonth,
} from "./quote-calendar";

function stubStorage() {
  const store = new Map<string, string>();
  const ls = {
    getItem: vi.fn((k: string) => store.get(k) ?? null),
    setItem: vi.fn((k: string, v: string) => void store.set(k, v)),
    removeItem: vi.fn((k: string) => void store.delete(k)),
  };
  vi.stubGlobal("localStorage", ls);
  return { store, ls };
}

const entry = (day: number): CalendarEntry => ({ day, quote: `q${day}`, author: "A", work: "W" });

beforeEach(() => {
  stubStorage();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("daysInMonth", () => {
  it("zwykle miesiace", () => {
    expect(daysInMonth(2026, 1)).toBe(31);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it("luty w latach przestepnych i nie", () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(1900, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
  });
});

describe("fillMonth", () => {
  it("uzupelnia dziury zestawem zapasowym i oznacza je isFallback", () => {
    const out = fillMonth(2026, 2, [entry(1), entry(3)]);
    expect(out).toHaveLength(28);
    expect(out[0]).toMatchObject({ day: 1, quote: "q1", isFallback: false });
    expect(out[1]).toMatchObject({ day: 2, isFallback: true });
    expect(out[2].isFallback).toBe(false);
    expect(out[1].quote).toBe(FALLBACK_ENTRIES[1].quote);
  });

  it("pusta lista -> same fallbacki, zestaw zapasowy zapetla sie", () => {
    const out = fillMonth(2026, 1, []);
    expect(out).toHaveLength(31);
    expect(out.every((d) => d.isFallback)).toBe(true);
    expect(out[FALLBACK_ENTRIES.length].quote).toBe(FALLBACK_ENTRIES[0].quote);
  });

  it("ignoruje wpisy spoza zakresu dni", () => {
    const out = fillMonth(2026, 2, [entry(30), entry(0)]);
    expect(out).toHaveLength(28);
    expect(out.every((d) => d.isFallback)).toBe(true);
  });

  it("pelny miesiac nie ma fallbackow", () => {
    const all = Array.from({ length: 30 }, (_, i) => entry(i + 1));
    expect(fillMonth(2026, 4, all).some((d) => d.isFallback)).toBe(false);
  });
});

describe("cache miesiaca", () => {
  it("zapis i odczyt", () => {
    setCachedMonth(2026, 3, [entry(1)]);
    expect(getCachedMonth(2026, 3)).toEqual([entry(1)]);
    expect(getCachedMonth(2026, 4)).toBeNull();
  });

  it("klucz zawiera miesiac z zerem wiodacym", () => {
    const { store } = stubStorage();
    setCachedMonth(2026, 3, []);
    expect([...store.keys()]).toEqual(["pmc-quote-calendar-2026-03"]);
  });

  it("uszkodzony JSON -> null, bez wyjatku", () => {
    const { store } = stubStorage();
    store.set("pmc-quote-calendar-2026-03", "{niepoprawny");
    expect(getCachedMonth(2026, 3)).toBeNull();
  });

  it("zapis o innym roku/miesiacu albo bez entries -> null", () => {
    const { store } = stubStorage();
    store.set("pmc-quote-calendar-2026-03", JSON.stringify({ year: 2025, month: 3, entries: [] }));
    expect(getCachedMonth(2026, 3)).toBeNull();
    store.set("pmc-quote-calendar-2026-03", JSON.stringify({ year: 2026, month: 3, entries: "x" }));
    expect(getCachedMonth(2026, 3)).toBeNull();
  });

  it("zapis literalu null w storage nie wywala odczytu", () => {
    const { store } = stubStorage();
    store.set("pmc-quote-calendar-2026-03", "null");
    expect(getCachedMonth(2026, 3)).toBeNull();
  });

  it("localStorage rzucajacy wyjatki (tryb prywatny) jest polykany", () => {
    const boom = () => {
      throw new Error("zablokowane");
    };
    vi.stubGlobal("localStorage", { getItem: boom, setItem: boom, removeItem: boom });
    expect(getCachedMonth(2026, 3)).toBeNull();
    expect(() => setCachedMonth(2026, 3, [])).not.toThrow();
    expect(() => clearCachedMonth(2026, 3)).not.toThrow();
  });

  it("clearCachedMonth usuwa klucz (pusta tablica to nie to samo)", () => {
    setCachedMonth(2026, 3, [entry(1)]);
    clearCachedMonth(2026, 3);
    expect(getCachedMonth(2026, 3)).toBeNull();
    setCachedMonth(2026, 3, []);
    expect(getCachedMonth(2026, 3)).toEqual([]);
  });
});

describe("loadMonth", () => {
  it("z cache nie wola sieci", async () => {
    setCachedMonth(2026, 3, [entry(1)]);
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const r = await loadMonth(2026, 3);
    expect(r).toEqual({ entries: [entry(1)], fromCache: true, aiFailed: false });
    expect(f).not.toHaveBeenCalled();
  });

  it("bez cache pobiera z AI i zapisuje", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ entries: [entry(2)] }) }));
    const r = await loadMonth(2026, 5);
    expect(r).toEqual({ entries: [entry(2)], fromCache: false, aiFailed: false });
    expect(getCachedMonth(2026, 5)).toEqual([entry(2)]);
  });

  it("force pomija cache i przekazuje force w body", async () => {
    setCachedMonth(2026, 3, [entry(1)]);
    const f = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ entries: [entry(9)] }) });
    vi.stubGlobal("fetch", f);
    const r = await loadMonth(2026, 3, true);
    expect(r.entries).toEqual([entry(9)]);
    expect(JSON.parse(f.mock.calls[0][1].body)).toEqual({ year: 2026, month: 3, force: true });
  });

  it("blad HTTP, zly ksztalt i wyjatek sieci -> aiFailed bez zapisu w cache", async () => {
    for (const f of [
      vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({ error: "x" }) }),
      vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }),
      vi.fn().mockRejectedValue(new Error("offline")),
    ]) {
      vi.stubGlobal("fetch", f);
      const r = await loadMonth(2026, 6);
      expect(r).toEqual({ entries: [], fromCache: false, aiFailed: true });
    }
    expect(getCachedMonth(2026, 6)).toBeNull();
  });
});
