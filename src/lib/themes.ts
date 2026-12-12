// Rejestr motywow wizualnych. Same kolory i kroje siedza w src/themes.css
// (bloki [data-visual-theme="..."]), tutaj jest tylko to, czego potrzebuje
// JS: lista do pickera, nazwy PL/EN, rodzaj tla i kolor paska przegladarki.
//
// UWAGA: lista id jest powtorzona w inline-skrypcie w index.html (ustawia
// motyw przed startem Reacta, zeby nie bylo mrugniecia). Dodajac motyw,
// dopisz go tez tam.

export type VisualThemeId =
  | "luna"
  | "y2k"
  | "aero"
  | "synthwave"
  | "terminal"
  | "papier"
  | "aurora"
  | "blueprint";

// Rodzaj dekoracji rysowanej przez ThemeBackdrop. "none" = motyw jest czysto
// tokenowy i nie montujemy zadnej warstwy (najtanszy wariant).
export type BackdropKind =
  | "none"
  | "scanlines"
  | "aero"
  | "synthwave"
  | "crt"
  | "paper"
  | "aurora"
  | "blueprint";

export interface Localized {
  pl: string;
  en: string;
}

export interface ThemeVariant {
  id: string;
  name: Localized;
}

export interface VisualThemeDef {
  id: VisualThemeId;
  name: Localized;
  description: Localized;
  // Trzy kolory do malego gradientu na przycisku pickera (tlo, akcent, akcent 2).
  // Sam podglad w pickerze jest "zywy" - renderuje sie z prawdziwych tokenow.
  swatches: [string, string, string];
  // Kolor <meta name="theme-color"> (pasek adresu na telefonach).
  metaColor: { light: string; dark: string };
  // Kroje tylko informacyjnie (do opisu w pickerze) - prawdziwe stosy z
  // fallbackami sa w CSS jako --font-body / --font-display.
  fonts: { display: string; body: string };
  backdrop: BackdropKind;
  // true = strona ma przezroczyste tlo korzenia, zeby bylo widac warstwe pod spodem.
  hasBackdrop: boolean;
  variants?: ThemeVariant[];
}

export const DEFAULT_VISUAL_THEME: VisualThemeId = "y2k";

export const VISUAL_THEMES: readonly VisualThemeDef[] = [
  {
    id: "luna",
    name: { pl: "XP Luna", en: "XP Luna" },
    description: {
      pl: "Klasyka Windows XP: bezowy pulpit, niebieskie belki, wypukle przyciski.",
      en: "Windows XP classic: beige desktop, blue title bars, raised buttons.",
    },
    swatches: ["#ECE9D8", "#0A5BC4", "#3A7E25"],
    metaColor: { light: "#ECE9D8", dark: "#0D1420" },
    fonts: { display: "Arvo", body: "Tahoma" },
    backdrop: "none",
    hasBackdrop: false,
  },
  {
    id: "y2k",
    name: { pl: "Y2K", en: "Y2K" },
    description: {
      pl: "Futuryzm roku 2000: chromowane naglowki, pastylki, siatka i scanline.",
      en: "Year-2000 futurism: chrome headings, pill buttons, grid and scanlines.",
    },
    swatches: ["#F2F4FA", "#1A75FF", "#00D4E6"],
    metaColor: { light: "#F2F4FA", dark: "#0B0E14" },
    fonts: { display: "Orbitron", body: "Inter" },
    backdrop: "scanlines",
    hasBackdrop: true,
  },
  {
    id: "aero",
    name: { pl: "Aero", en: "Aero" },
    description: {
      pl: "Szklo jak w Viscie i Siodemce: polprzezroczyste okna, polysk i bokeh.",
      en: "Vista / 7 glass: translucent windows, glossy highlights and bokeh.",
    },
    swatches: ["#BFE3F5", "#0F6CBD", "#4FD1A5"],
    metaColor: { light: "#DCEFFA", dark: "#0B1A26" },
    fonts: { display: "Segoe UI", body: "Segoe UI" },
    backdrop: "aero",
    hasBackdrop: true,
  },
  {
    id: "synthwave",
    name: { pl: "Synthwave", en: "Synthwave" },
    description: {
      pl: "Neonowy zachod slonca nad nieskonczona siatka. Chrom i poswiata.",
      en: "Neon sunset over an endless grid. Chrome and glow.",
    },
    swatches: ["#1A0B2E", "#FF3EA5", "#2DE2E6"],
    metaColor: { light: "#FFF1EA", dark: "#12071F" },
    fonts: { display: "Audiowide", body: "Inter" },
    backdrop: "synthwave",
    hasBackdrop: true,
  },
  {
    id: "terminal",
    name: { pl: "Terminal", en: "Terminal" },
    description: {
      pl: "Monitor CRT z fosforem: monospace, scanline, migotanie i kursor.",
      en: "Phosphor CRT: monospace, scanlines, flicker and a blinking cursor.",
    },
    swatches: ["#050A05", "#33FF66", "#1B5E20"],
    metaColor: { light: "#E7EFE3", dark: "#040904" },
    fonts: { display: "VT323", body: "JetBrains Mono" },
    backdrop: "crt",
    hasBackdrop: false,
    variants: [
      { id: "green", name: { pl: "Zielony fosfor", en: "Green phosphor" } },
      { id: "amber", name: { pl: "Bursztynowy", en: "Amber" } },
    ],
  },
  {
    id: "papier",
    name: { pl: "Papier", en: "Paper" },
    description: {
      pl: "Edytorski: szeryfowe naglowki, ziarno papieru i atrament. Noca - nocny druk.",
      en: "Editorial: serif headings, paper grain and ink. At night - night press.",
    },
    swatches: ["#F6F1E7", "#8F1D2C", "#22303F"],
    metaColor: { light: "#F6F1E7", dark: "#1A1714" },
    fonts: { display: "Fraunces", body: "Georgia" },
    backdrop: "paper",
    hasBackdrop: false,
  },
  {
    id: "aurora",
    name: { pl: "Aurora", en: "Aurora" },
    description: {
      pl: "Nowoczesny premium: plynacy gradient, szklane karty, sprezyste hovery.",
      en: "Modern premium: flowing gradient mesh, glass cards, springy hovers.",
    },
    swatches: ["#0B0B1A", "#7C3AED", "#14B8A6"],
    metaColor: { light: "#F4F5FC", dark: "#0A0A14" },
    fonts: { display: "Space Grotesk", body: "Inter" },
    backdrop: "aurora",
    hasBackdrop: true,
  },
  {
    id: "blueprint",
    name: { pl: "Blueprint", en: "Blueprint" },
    description: {
      pl: "Kalka techniczna: siatka, biala kreska, wymiary i pismo techniczne.",
      en: "Engineering blueprint: grid, white line art, dimensions, technical type.",
    },
    swatches: ["#123E6B", "#FFD23F", "#E8F1FA"],
    metaColor: { light: "#F3F7FB", dark: "#0F3559" },
    fonts: { display: "JetBrains Mono", body: "Inter" },
    backdrop: "blueprint",
    hasBackdrop: true,
  },
];

const BY_ID = new Map<string, VisualThemeDef>(VISUAL_THEMES.map((t) => [t.id, t]));

export function isVisualThemeId(value: unknown): value is VisualThemeId {
  return typeof value === "string" && BY_ID.has(value);
}

export function getVisualTheme(id: string): VisualThemeDef {
  return BY_ID.get(id) ?? BY_ID.get(DEFAULT_VISUAL_THEME)!;
}

// Stare wartosci z localStorage: "default" to byl XP Luna, "y2k" zostaje.
// Wszystko nieznane (np. usuniety kiedys motyw) wraca do domyslnego.
export function normalizeVisualTheme(stored: string | null | undefined): VisualThemeId {
  if (stored === "default") return "luna";
  return isVisualThemeId(stored) ? stored : DEFAULT_VISUAL_THEME;
}

export function localize(text: Localized, lang: string | undefined): string {
  return lang?.startsWith("en") ? text.en : text.pl;
}

// Teksty samego pickera - trzymane tu, a nie w i18n.ts, bo ten plik jest
// przepisywany regexem przez promote-sandbox-app i wolimy go nie ruszac.
export const PICKER_TEXT = {
  open: { pl: "Zmien motyw wizualny", en: "Change visual theme" },
  title: { pl: "Motyw wizualny", en: "Visual theme" },
  hint: {
    pl: "Jasny / ciemny przelaczasz osobno ikona ksiezyca.",
    en: "Light / dark is switched separately with the moon icon.",
  },
  variant: { pl: "Wariant", en: "Variant" },
  current: { pl: "aktywny", en: "active" },
} satisfies Record<string, Localized>;
