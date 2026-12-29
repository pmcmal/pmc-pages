import { describe, expect, it } from "vitest";
import { PROJECT_TAGS, PROJECT_TAG_ORDER, camelKey, tagsFor } from "./project-tags";

describe("camelKey", () => {
  it("zamienia kebab-case na camelCase", () => {
    expect(camelKey("lyrics-finder")).toBe("lyricsFinder");
    expect(camelKey("zegar-literacki")).toBe("zegarLiteracki");
    expect(camelKey("a-b-c")).toBe("aBC");
  });

  it("zostawia camelCase i pojedyncze slowa", () => {
    expect(camelKey("cvGenerator")).toBe("cvGenerator");
    expect(camelKey("galeria")).toBe("galeria");
    expect(camelKey("")).toBe("");
  });

  it("cyfra po myslniku", () => {
    expect(camelKey("app-2")).toBe("app2");
  });
});

describe("tagsFor", () => {
  it("zna klucze w obu zapisach", () => {
    expect(tagsFor("lyrics-finder")).toEqual(["audio", "tools"]);
    expect(tagsFor("lyricsFinder")).toEqual(["audio", "tools"]);
  });

  it("nieznany projekt: tag ai tylko w kategorii ai", () => {
    expect(tagsFor("nowa-apka", "ai")).toEqual(["ai"]);
    expect(tagsFor("nowa-apka", "other")).toEqual([]);
    expect(tagsFor("nowa-apka")).toEqual([]);
  });

  it("znany projekt z pusta lista nie dostaje ai z kategorii", () => {
    expect(tagsFor("store", "ai")).toEqual([]);
  });

  it("wszystkie tagi w mapie sa na liscie kolejnosci", () => {
    for (const tags of Object.values(PROJECT_TAGS)) {
      for (const t of tags) expect(PROJECT_TAG_ORDER).toContain(t);
    }
  });

  it("klucze mapy sa w camelCase", () => {
    for (const k of Object.keys(PROJECT_TAGS)) expect(camelKey(k), k).toBe(k);
  });
});
