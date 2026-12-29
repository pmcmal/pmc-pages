import { describe, expect, it } from "vitest";
import { findBundle, registerBundles, underErower } from "./i18n-register";

describe("findBundle", () => {
  it("bierze pierwszy eksport z kluczami pl i en", () => {
    const b = findBundle({ x: 1, garageI18n: { pl: { erower: { a: "A" } }, en: { erower: { a: "a" } } } });
    expect(b?.pl).toEqual({ erower: { a: "A" } });
  });
  it("brak pasujacego eksportu: null", () => {
    expect(findBundle({ a: 1, b: { pl: "x" } })).toBeNull();
  });
});

describe("underErower", () => {
  it("zostawia istniejacy klucz erower, inaczej owija", () => {
    expect(underErower({ erower: { a: 1 } })).toEqual({ erower: { a: 1 } });
    expect(underErower({ parts: { a: 1 } })).toEqual({ erower: { parts: { a: 1 } } });
  });
});

describe("registerBundles", () => {
  it("rejestruje oba jezyki w tej kolejnosci, pomija null", () => {
    const calls: Array<[string, string, unknown, boolean?, boolean?]> = [];
    const i18n = { addResourceBundle: (...a: [string, string, unknown, boolean?, boolean?]) => void calls.push(a) };
    registerBundles(i18n, { pl: { erower: { x: 1 } }, en: { erower: { x: 2 } } }, null, { pl: { y: 3 }, en: { y: 4 } });
    expect(calls.map((c) => c[0])).toEqual(["pl", "en", "pl", "en"]);
    expect(calls[2][2]).toEqual({ erower: { y: 3 } });
    expect(calls.every((c) => c[1] === "translation" && c[3] === true && c[4] === true)).toBe(true);
  });
});
