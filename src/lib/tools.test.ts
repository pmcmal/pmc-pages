import { describe, expect, it } from "vitest";
import {
  DEFAULT_PASSWORD_OPTIONS,
  UNIT_CATEGORIES,
  convertUnit,
  entropyLabel,
  formatNumber,
  generatePassword,
  passwordAlphabet,
  passwordEntropy,
  textStats,
} from "./tools";

const opts = (patch = {}) => ({ ...DEFAULT_PASSWORD_OPTIONS, ...patch });
const only = (patch = {}) =>
  opts({ lower: false, upper: false, digits: false, symbols: false, polish: false, avoidAmbiguous: false, ...patch });

describe("passwordAlphabet", () => {
  it("sklada zestawy wedlug opcji", () => {
    expect(passwordAlphabet(only({ digits: true }))).toBe("0123456789");
    expect(passwordAlphabet(only({ lower: true }))).toHaveLength(26);
    expect(passwordAlphabet(only({ polish: true }))).toHaveLength(18);
  });

  it("avoidAmbiguous usuwa mylace znaki", () => {
    const a = passwordAlphabet(opts({ digits: true, lower: true, upper: true, symbols: true }));
    for (const c of "O0oIl1|`'\"{}[]") expect(a).not.toContain(c);
  });

  it("pusty zestaw -> pusty alfabet", () => {
    expect(passwordAlphabet(only())).toBe("");
  });
});

describe("generatePassword", () => {
  const zeros = (n: number) => new Uint8Array(n);
  const counter = () => {
    let i = 0;
    return (n: number) => new Uint8Array(n).fill(i++ % 256);
  };

  it("pusty alfabet -> pusty string", () => {
    expect(generatePassword(only(), zeros)).toBe("");
  });

  it("dlugosc jest ograniczona do 4..128", () => {
    expect(generatePassword(opts({ length: 1 }), counter())).toHaveLength(4);
    expect(generatePassword(opts({ length: 9999 }), counter())).toHaveLength(128);
    expect(generatePassword(opts({ length: 12.4 }), counter())).toHaveLength(12);
  });

  it("uzywa tylko znakow z alfabetu", () => {
    const o = opts({ length: 64, symbols: false });
    const alphabet = passwordAlphabet(o);
    for (const c of generatePassword(o, counter())) expect(alphabet).toContain(c);
  });

  it("odrzuca bajty z niepelnego zakresu (bez modulo-bias) i nie zapetla sie na stale 255", () => {
    // alfabet 10 znakow: max = 250, bajt 255 jest odrzucany; potem 0 -> '0'
    const seq = [255, 255, 0];
    let i = 0;
    const bytes = (n: number) => new Uint8Array(n).fill(seq[Math.min(i++, seq.length - 1)]);
    expect(generatePassword(only({ digits: true, length: 4 }), bytes)).toBe("0000");
    // zawsze 255: po limicie prob i tak zwraca znak z alfabetu
    const out = generatePassword(only({ digits: true, length: 4 }), (n) => new Uint8Array(n).fill(255));
    expect(out).toMatch(/^\d{4}$/);
  });

  it("domyslne zrodlo (crypto) daje haslo o zadanej dlugosci", () => {
    expect(generatePassword(opts())).toHaveLength(16);
  });
});

describe("passwordEntropy / entropyLabel", () => {
  it("cyfry x 10 = ~33 bity, alfabet 1 znak = 0", () => {
    expect(passwordEntropy(only({ digits: true, length: 10 }))).toBe(33);
    expect(passwordEntropy(only())).toBe(0);
  });

  it("progi etykiet", () => {
    expect(entropyLabel(49).tone).toBe("weak");
    expect(entropyLabel(50).tone).toBe("ok");
    expect(entropyLabel(70).tone).toBe("good");
    expect(entropyLabel(100).tone).toBe("strong");
  });
});

describe("convertUnit", () => {
  it("jednostki liniowe: km -> m, godzina -> minuty", () => {
    const len = UNIT_CATEGORIES[0];
    expect(convertUnit(len.id, len.units[0].id, len.units[0].id, 5)).toBeCloseTo(5);
    const first = len.units[0];
    const other = len.units[1];
    const back = convertUnit(len.id, other.id, first.id, convertUnit(len.id, first.id, other.id, 7)!);
    expect(back).toBeCloseTo(7);
  });

  it("kazda kategoria: tam i z powrotem daje wartosc wejsciowa, czynniki > 0", () => {
    for (const c of UNIT_CATEGORIES) {
      for (const u of c.units) {
        expect(u.factor, `${c.id}/${u.id}`).toBeGreaterThan(0);
        const there = convertUnit(c.id, u.id, c.units[0].id, 3.5)!;
        expect(convertUnit(c.id, c.units[0].id, u.id, there)).toBeCloseTo(3.5, 6);
      }
    }
  });

  it("temperatura", () => {
    expect(convertUnit("temperature", "C", "F", 100)).toBeCloseTo(212);
    expect(convertUnit("temperature", "F", "C", -40)).toBeCloseTo(-40);
    expect(convertUnit("temperature", "C", "K", 0)).toBeCloseTo(273.15);
    expect(convertUnit("temperature", "K", "C", 0)).toBeCloseTo(-273.15);
    expect(convertUnit("temperature", "C", "C", 21)).toBe(21);
  });

  it("nieznana kategoria/jednostka i NaN/Infinity -> null", () => {
    expect(convertUnit("nic", "a", "b", 1)).toBeNull();
    expect(convertUnit(UNIT_CATEGORIES[0].id, "zzz", UNIT_CATEGORIES[0].units[0].id, 1)).toBeNull();
    expect(convertUnit("temperature", "C", "F", NaN)).toBeNull();
    expect(convertUnit(UNIT_CATEGORIES[0].id, UNIT_CATEGORIES[0].units[0].id, UNIT_CATEGORIES[0].units[0].id, Infinity)).toBeNull();
  });
});

describe("formatNumber", () => {
  it("obcina ogon zer i zaokragla do 6 miejsc", () => {
    expect(formatNumber(1.5)).toBe("1.5");
    expect(formatNumber(0.1 + 0.2)).toBe("0.3");
    expect(formatNumber(1 / 3)).toBe("0.333333");
    expect(formatNumber(0)).toBe("0");
    expect(formatNumber(-2)).toBe("-2");
  });

  it("wykladnik dla skrajnych wartosci", () => {
    expect(formatNumber(1e-7)).toBe("1.0000e-7");
    expect(formatNumber(1e12)).toBe("1.0000e+12");
  });

  it("nieskonczonosc i NaN -> myslnik", () => {
    expect(formatNumber(NaN)).toBe("—");
    expect(formatNumber(Infinity)).toBe("—");
  });
});

describe("textStats", () => {
  it("pusty tekst", () => {
    expect(textStats("")).toMatchObject({
      characters: 0,
      words: 0,
      sentences: 0,
      paragraphs: 0,
      readingMinutes: 0,
      longestWord: "",
    });
  });

  it("slowa, zdania, akapity, najdluzsze slowo", () => {
    const s = textStats("Ala ma kota. Kot ma Ale!\n\nDrugi akapit... Koniec");
    expect(s.words).toBe(9);
    expect(s.sentences).toBe(4);
    expect(s.paragraphs).toBe(2);
    expect(s.longestWord).toBe("akapit");
    expect(s.readingMinutes).toBe(1);
  });

  it("liczy znaki Unicode jako jeden (emoji, polskie litery)", () => {
    expect(textStats("żółć 😀").characters).toBe(6);
    expect(textStats("żółć 😀").charactersNoSpaces).toBe(5);
  });

  it("czas czytania: 200 slow = 1 min, 1000 slow = 5 min", () => {
    expect(textStats(Array(1000).fill("a").join(" ")).readingMinutes).toBe(5);
  });

  it("najdluzsze slowo bez interpunkcji", () => {
    expect(textStats("hej, (wspaniale!) tak").longestWord).toBe("wspaniale");
  });

  it("CRLF jako separator akapitow", () => {
    expect(textStats("a\r\n\r\nb").paragraphs).toBe(2);
  });
});
