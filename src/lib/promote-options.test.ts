import { describe, expect, it } from "vitest";
import { COLOR_OPTIONS, COLOR_SWATCH_CLASS, ICON_OPTIONS, suggestTile } from "./promote-options";

describe("suggestTile", () => {
  it("dobiera ikone i kolor po slowie kluczowym", () => {
    expect(suggestTile("generator-przepisow")).toEqual({ icon: "ChefHat", color: "orange" });
    expect(suggestTile("Pogoda na tydzien")).toEqual({ icon: "CloudSun", color: "cyan" });
    expect(suggestTile("cv-generator")).toEqual({ icon: "FileText", color: "indigo" });
  });

  it("laczy kilka tekstow i pomija undefined", () => {
    expect(suggestTile(undefined, "Kalkulator", "wydatki domowe")).toEqual({ icon: "Wallet", color: "emerald" });
  });

  it("wielkosc liter nie ma znaczenia", () => {
    expect(suggestTile("POWERSHELL")).toEqual({ icon: "Terminal", color: "sky" });
  });

  it("wygrywa pierwszy pasujacy wzorzec (skrypt przed AI)", () => {
    expect(suggestTile("AI script helper").icon).toBe("Terminal");
  });

  it("brak dopasowania i puste wejscie -> Sparkles/sky", () => {
    expect(suggestTile("xyzzy")).toEqual({ icon: "Sparkles", color: "sky" });
    expect(suggestTile()).toEqual({ icon: "Sparkles", color: "sky" });
  });

  it("zawsze zwraca ikone z ICON_OPTIONS i kolor z COLOR_OPTIONS", () => {
    const samples = ["skrypt", "cv", "piosenk", "arduino", "przepis", "coach", "bajk", "pogod", "kurs", "sklep", "gra", "blog",
      "foto", "wideo", "mapa", "kalendarz", "zadani", "wykres", "zegar", "mail", "czat", "haslo", "budzet", "trening",
      "design", "narzedzi", "sql", "podroz", "plik", "gpt", "nic"];
    for (const s of samples) {
      const r = suggestTile(s);
      expect(ICON_OPTIONS[r.icon], `${s} -> ${r.icon}`).toBeDefined();
      expect(COLOR_OPTIONS, s).toContain(r.color);
    }
  });
});

describe("opcje", () => {
  it("kazdy kolor ma klase swatcha bg-<kolor>-500", () => {
    for (const c of COLOR_OPTIONS) expect(COLOR_SWATCH_CLASS[c]).toBe(`bg-${c}-500`);
    expect(Object.keys(COLOR_SWATCH_CLASS).sort()).toEqual([...COLOR_OPTIONS].sort());
  });

  it("ikony to komponenty (funkcje/obiekty), a kolory nie maja duplikatow", () => {
    for (const [name, Icon] of Object.entries(ICON_OPTIONS)) expect(Icon, name).toBeTruthy();
    expect(new Set(COLOR_OPTIONS).size).toBe(COLOR_OPTIONS.length);
  });
});
