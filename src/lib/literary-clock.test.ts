import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  ClockData,
  coverage,
  dailySeed,
  findMinute,
  hashString,
  licenseLabel,
  localDateKey,
  minuteKey,
  minuteOfDay,
  parseClockData,
  pickQuote,
  quoteSizeClass,
  splitHighlight,
} from "./literary-clock";

const raw = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../public/data/zegar-literacki.json"), "utf8"));

const mini = (): ClockData => ({
  v: 1,
  generated: "x",
  stats: { minutes: 3, resolved_minutes: 3, ambiguous_minutes: 0, quotes: 3 },
  lic: ["domena publiczna"],
  src: [["Autor", "Tytul", "http://x", 0]],
  quotes: [
    { q: "Byla godzina dziesiata.", hl: [5, 22], src: 0 },
    { q: "Druga cytat.", hl: [0, 5], src: 0, ambiguous: true },
    { q: "Trzeci cytat.", hl: [0, 6], src: 0 },
  ],
  t: { "00:00": [0], "10:00": [1, 2], "23:58": [2] },
});

describe("prawdziwe dane zegara literackiego", () => {
  it("plik parsuje sie przez parseClockData", () => {
    const data = parseClockData(raw);
    expect(data.v).toBe(1);
    expect(data.quotes.length).toBeGreaterThan(100);
  });

  it("kazda minuta doby daje cytat (z fallbackiem)", () => {
    const data = parseClockData(raw);
    for (let m = 0; m < 1440; m += 7) expect(findMinute(data, m), minuteKey(m)).not.toBeNull();
  });

  it("offsety hl mieszcza sie w tekscie cytatu", () => {
    const data = parseClockData(raw);
    for (const q of data.quotes) {
      expect(q.hl[0]).toBeGreaterThanOrEqual(0);
      expect(q.hl[1]).toBeLessThanOrEqual(q.q.length);
      expect(q.hl[0]).toBeLessThanOrEqual(q.hl[1]);
    }
  });

  it("pickQuote jest deterministyczny dla dnia i minuty", () => {
    const data = parseClockData(raw);
    const a = pickQuote(data, "2026-03-01", 12 * 60 + 30);
    const b = pickQuote(data, "2026-03-01", 12 * 60 + 30);
    expect(a).toEqual(b);
    expect(a?.text.length).toBeGreaterThan(0);
  });
});

describe("minuteKey / minuteOfDay / localDateKey", () => {
  it("formatuje i zawija przez polnoc", () => {
    expect(minuteKey(0)).toBe("00:00");
    expect(minuteKey(61)).toBe("01:01");
    expect(minuteKey(1439)).toBe("23:59");
    expect(minuteKey(1440)).toBe("00:00");
    expect(minuteKey(-1)).toBe("23:59");
    expect(minuteKey(-1441)).toBe("23:59");
    expect(minuteKey(10.9)).toBe("00:10");
  });

  it("minuteOfDay i localDateKey z lokalnej daty", () => {
    const d = new Date(2026, 0, 5, 7, 9);
    expect(minuteOfDay(d)).toBe(429);
    expect(localDateKey(d)).toBe("2026-01-05");
  });
});

describe("hashString / dailySeed", () => {
  it("stabilny, nieujemny i zalezny od wejscia", () => {
    expect(hashString("abc")).toBe(hashString("abc"));
    expect(hashString("abc")).not.toBe(hashString("abd"));
    expect(hashString("")).toBe(0x811c9dc5);
    expect(hashString("x")).toBeGreaterThanOrEqual(0);
    expect(dailySeed("2026-01-01", "10:00")).not.toBe(dailySeed("2026-01-02", "10:00"));
  });
});

describe("parseClockData", () => {
  it("odrzuca nie-obiekty, zla wersje i brak pol", () => {
    for (const bad of [null, undefined, 5, "x", {}, { v: 2 }, { ...mini(), v: 2 }, { ...mini(), t: undefined }]) {
      expect(() => parseClockData(bad)).toThrow();
    }
  });

  it("odrzuca zly klucz minuty i odwolanie do nieistniejacego cytatu/zrodla", () => {
    expect(() => parseClockData({ ...mini(), t: { "9:00": [0] } })).toThrow(/minuty/);
    expect(() => parseClockData({ ...mini(), t: { "09:00": [99] } })).toThrow(/cytat/);
    const m = mini();
    m.quotes[0].src = 5;
    expect(() => parseClockData(m)).toThrow(/cytat/);
  });

  it("przyjmuje poprawne dane", () => {
    expect(parseClockData(mini()).quotes).toHaveLength(3);
  });
});

describe("findMinute", () => {
  it("dokladna minuta jest exact", () => {
    expect(findMinute(mini(), 600)).toEqual({ key: "10:00", ids: [1, 2], exact: true });
  });

  it("brak cytatu -> najblizsza wczesniejsza minuta", () => {
    expect(findMinute(mini(), 605)).toMatchObject({ key: "10:00", exact: false });
  });

  it("zawija przez polnoc: 00:03 bez wpisu -> 00:00; 00:00 bez wpisu -> 23:58", () => {
    const d = mini();
    expect(findMinute(d, 3)).toMatchObject({ key: "00:00", exact: false });
    delete d.t["00:00"];
    expect(findMinute(d, 3)).toMatchObject({ key: "23:58", exact: false });
  });

  it("pusta mapa -> null; puste listy sa ignorowane", () => {
    const d = mini();
    d.t = { "05:00": [] };
    expect(findMinute(d, 100)).toBeNull();
  });
});

describe("pickQuote", () => {
  it("ten sam dzien i minuta -> ten sam cytat, shift przesuwa cyklicznie", () => {
    const d = mini();
    const a = pickQuote(d, "2026-05-05", 600)!;
    const b = pickQuote(d, "2026-05-05", 600, 1)!;
    const c = pickQuote(d, "2026-05-05", 600, 2)!;
    expect(a.count).toBe(2);
    expect(b.index).toBe((a.index + 1) % 2);
    expect(c.index).toBe(a.index);
    expect(a.ambiguous).toBe(a.index === 0);
  });

  it("zwraca metadane zrodla, licencje i klucze minut", () => {
    const p = pickQuote(mini(), "2026-01-01", 603)!;
    expect(p).toMatchObject({
      author: "Autor",
      title: "Tytul",
      license: "domena publiczna",
      requestedKey: "10:03",
      quoteKey: "10:00",
      exact: false,
    });
  });

  it("null gdy dane puste", () => {
    const d = mini();
    d.t = {};
    expect(pickQuote(d, "2026-01-01", 0)).toBeNull();
  });

  it("nie wychodzi poza zakres indeksu dla roznych dni", () => {
    const d = mini();
    for (let day = 1; day <= 28; day++) {
      const p = pickQuote(d, `2026-02-${String(day).padStart(2, "0")}`, 600, day)!;
      expect(p.index).toBeGreaterThanOrEqual(0);
      expect(p.index).toBeLessThan(2);
    }
  });
});

describe("splitHighlight", () => {
  it("dzieli tekst na przed/mark/po", () => {
    expect(splitHighlight("abcdef", 2, 4)).toEqual({ before: "ab", mark: "cd", after: "ef" });
  });

  it("ogranicza zakresy do dlugosci tekstu", () => {
    expect(splitHighlight("abc", -5, 99)).toEqual({ before: "", mark: "abc", after: "" });
    expect(splitHighlight("abc", 10, 20)).toEqual({ before: "abc", mark: "", after: "" });
  });

  it("odwrocony zakres daje pusty mark", () => {
    expect(splitHighlight("abcdef", 4, 2)).toEqual({ before: "abcd", mark: "", after: "ef" });
  });
});

describe("coverage / licenseLabel / quoteSizeClass", () => {
  it("coverage liczy minuty i minuty bez samych dwuznacznych", () => {
    const c = coverage(mini());
    expect(c.minutes).toBe(3);
    expect(c.resolved).toBe(3);
    expect(c.percent).toBeCloseTo((3 / 1440) * 100);
    const d = mini();
    d.t["10:00"] = [1];
    expect(coverage(d).resolved).toBe(2);
  });

  it("licenseLabel", () => {
    expect(licenseLabel("Domena Publiczna")).toBe("domena publiczna");
    expect(licenseLabel("CC BY")).toBe("licencja: CC BY");
  });

  it("quoteSizeClass progi", () => {
    expect(quoteSizeClass(0)).toBe("s");
    expect(quoteSizeClass(89)).toBe("s");
    expect(quoteSizeClass(90)).toBe("m");
    expect(quoteSizeClass(170)).toBe("l");
    expect(quoteSizeClass(260)).toBe("xl");
  });
});
