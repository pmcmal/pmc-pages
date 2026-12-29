import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_VISUAL_THEME,
  PICKER_TEXT,
  VISUAL_THEMES,
  getVisualTheme,
  isVisualThemeId,
  localize,
  normalizeVisualTheme,
} from "./themes";

const root = path.resolve(__dirname, "../..");
const indexHtml = fs.readFileSync(path.join(root, "index.html"), "utf8");
const themesCss = fs.readFileSync(path.join(root, "src/themes.css"), "utf8");

describe("rejestr motywow", () => {
  it("id sa unikalne, a motyw domyslny istnieje", () => {
    const ids = VISUAL_THEMES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain(DEFAULT_VISUAL_THEME);
  });

  it("kazdy motyw ma nazwy PL/EN, 3 kolory hex i meta-kolory", () => {
    const hex = /^#[0-9a-fA-F]{6}$/;
    for (const t of VISUAL_THEMES) {
      expect(t.name.pl && t.name.en, t.id).toBeTruthy();
      expect(t.description.pl && t.description.en, t.id).toBeTruthy();
      expect(t.swatches).toHaveLength(3);
      for (const c of [...t.swatches, t.metaColor.light, t.metaColor.dark]) expect(c, t.id).toMatch(hex);
    }
  });

  it("hasBackdrop (przezroczysty korzen) wymaga warstwy tla innej niz 'none'", () => {
    for (const t of VISUAL_THEMES) if (t.hasBackdrop) expect(t.backdrop, t.id).not.toBe("none");
  });

  it("lista id w inline-skrypcie index.html zgadza sie z rejestrem", () => {
    const m = indexHtml.match(/var ids = \[([^\]]+)\]/);
    expect(m).not.toBeNull();
    const inHtml = m![1].split(",").map((s) => s.trim().replace(/"/g, ""));
    expect(inHtml.sort()).toEqual(VISUAL_THEMES.map((t) => t.id).sort());
  });

  it("kazdy motyw (poza luna) ma blok w themes.css", () => {
    for (const t of VISUAL_THEMES.filter((x) => x.id !== "luna")) {
      expect(themesCss, t.id).toContain(`[data-visual-theme="${t.id}"]`);
    }
  });

  it("warianty maja unikalne id i nazwy", () => {
    for (const t of VISUAL_THEMES) {
      const v = t.variants ?? [];
      expect(new Set(v.map((x) => x.id)).size, t.id).toBe(v.length);
      for (const x of v) expect(x.name.pl && x.name.en).toBeTruthy();
    }
  });
});

describe("normalizacja", () => {
  it("isVisualThemeId", () => {
    expect(isVisualThemeId("aero")).toBe(true);
    expect(isVisualThemeId("nie-ma")).toBe(false);
    expect(isVisualThemeId(null)).toBe(false);
    expect(isVisualThemeId(5)).toBe(false);
  });

  it("normalizeVisualTheme: default -> luna, nieznane -> domyslny", () => {
    expect(normalizeVisualTheme("default")).toBe("luna");
    expect(normalizeVisualTheme("aurora")).toBe("aurora");
    expect(normalizeVisualTheme("usuniety")).toBe(DEFAULT_VISUAL_THEME);
    expect(normalizeVisualTheme(null)).toBe(DEFAULT_VISUAL_THEME);
    expect(normalizeVisualTheme(undefined)).toBe(DEFAULT_VISUAL_THEME);
    expect(normalizeVisualTheme("")).toBe(DEFAULT_VISUAL_THEME);
  });

  it("getVisualTheme: nieznane id -> motyw domyslny", () => {
    expect(getVisualTheme("aero").id).toBe("aero");
    expect(getVisualTheme("???").id).toBe(DEFAULT_VISUAL_THEME);
  });
});

describe("localize", () => {
  it("en* -> angielski, reszta i undefined -> polski", () => {
    const t = { pl: "tak", en: "yes" };
    expect(localize(t, "en")).toBe("yes");
    expect(localize(t, "en-US")).toBe("yes");
    expect(localize(t, "pl")).toBe("tak");
    expect(localize(t, "de")).toBe("tak");
    expect(localize(t, undefined)).toBe("tak");
  });

  it("PICKER_TEXT ma oba jezyki dla kazdego wpisu", () => {
    for (const v of Object.values(PICKER_TEXT)) expect(v.pl && v.en).toBeTruthy();
  });
});
