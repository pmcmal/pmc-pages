import { describe, expect, it } from "vitest";
import { rideI18n } from "./i18n-ride";

type Tree = { [k: string]: string | Tree };

const flatten = (obj: Tree, prefix = ""): Record<string, string> =>
  Object.entries(obj).reduce<Record<string, string>>((acc, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    return typeof v === "string" ? { ...acc, [key]: v } : { ...acc, ...flatten(v, key) };
  }, {});

describe("i18n-ride", () => {
  const pl = flatten(rideI18n.pl as Tree);
  const en = flatten(rideI18n.en as Tree);

  it("PL i EN maja te same klucze", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(pl).sort());
  });

  it("zadna wartosc nie jest pusta", () => {
    for (const [k, v] of [...Object.entries(pl), ...Object.entries(en)]) expect(v.trim(), k).not.toBe("");
  });

  it("te same zmienne {{...}} w PL i EN", () => {
    const vars = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort().join(",");
    for (const k of Object.keys(pl)) expect(vars(en[k]), k).toBe(vars(pl[k]));
  });

  it("zawiera nazwy miejsc dla wszystkich punktow trasy", () => {
    for (const id of ["shop", "windmill", "town", "lake", "county", "city", "sea"]) {
      expect(pl[`erower.places.${id}`], id).toBeTruthy();
    }
  });
});
