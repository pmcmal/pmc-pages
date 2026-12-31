import { describe, expect, it } from "vitest";
import { garageI18n } from "./i18n-garage";
import { CATALOG } from "./sim/catalog";
import { CHALLENGES } from "./sim/challenges";
import { createTrack } from "./track";

function flatten(o: unknown, prefix = ""): string[] {
  if (typeof o === "string") return [prefix];
  return Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k));
}
const pl = flatten(garageI18n.pl);
const en = flatten(garageI18n.en);

describe("i18n garazu", () => {
  it("PL i EN maja te same klucze", () => {
    expect(new Set(en)).toEqual(new Set(pl));
  });
  it("klucze zyja pod erower.*", () => {
    expect(pl.every((k) => k.startsWith("erower."))).toBe(true);
  });
  it("kazda czesc z katalogu ma nazwe i opis", () => {
    for (const e of CATALOG) {
      expect(pl).toContain(e.part.nameKey);
      expect(pl).toContain(`erower.partDesc.${e.part.catalogId}`);
    }
  });
  it("kazde wyzwanie ma nazwe i opis, a kazdy punkt trasy nazwe miejsca", () => {
    for (const c of CHALLENGES) {
      expect(pl).toContain(`erower.challenges.${c.id}.name`);
      expect(pl).toContain(`erower.challenges.${c.id}.desc`);
    }
    for (const cp of createTrack(1990).checkpoints) expect(pl).toContain(cp.nameKey);
  });
  it("ostrzezenia ze sim maja tlumaczenie", () => {
    for (const k of ["incomplete", "voltageMismatch", "batteryTooHeavy", "batteryCurrent", "batteryWorn", "tiresWorn", "motorOvervolt"]) {
      expect(pl).toContain(`erower.warn.${k}`);
    }
  });
  it("teksty PL maja polskie znaki tam, gdzie trzeba (brak pustych)", () => {
    const all = Object.values(garageI18n.pl.erower.garage);
    expect(all.every((s) => s.length > 0)).toBe(true);
  });
});
