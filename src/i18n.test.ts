import { describe, expect, it } from "vitest";
import { resources } from "./i18n";

type Tree = { [k: string]: string | Tree };

function leaves(tree: Tree, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(tree)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out[key] = v;
    else Object.assign(out, leaves(v, key));
  }
  return out;
}

const pl = leaves(resources.pl.translation as Tree);
const en = leaves(resources.en.translation as Tree);

describe("i18n: zgodnosc PL i EN", () => {
  it("kazdy klucz PL istnieje w EN", () => {
    expect(Object.keys(pl).filter((k) => !(k in en))).toEqual([]);
  });

  it("kazdy klucz EN istnieje w PL", () => {
    expect(Object.keys(en).filter((k) => !(k in pl))).toEqual([]);
  });

  it("zadna wartosc nie jest pusta", () => {
    const empty = [...Object.entries(pl), ...Object.entries(en)].filter(([, v]) => v.trim() === "").map(([k]) => k);
    expect(empty).toEqual([]);
  });

  it("te same placeholdery {{...}} w obu jezykach", () => {
    const ph = (s: string) => (s.match(/\{\{\s*\w+\s*\}\}/g) ?? []).sort().join(",");
    const bad = Object.keys(pl).filter((k) => k in en && ph(pl[k]) !== ph(en[k]));
    expect(bad).toEqual([]);
  });
});
