import { VISUAL_THEMES, localize, type VisualThemeId } from "@/lib/themes";

// Czysta logika palety komend (bez Reacta i DOM), zeby dalo sie ja testowac
// w vitest. Komponent tylko renderuje liste i wykonuje akcje.

export type PaletteGroup = "pages" | "blog" | "themes" | "settings";

export type PaletteAction =
  | { type: "navigate"; to: string }
  | { type: "theme"; id: VisualThemeId }
  | { type: "lang"; lang: "pl" | "en" }
  | { type: "mode"; mode: "light" | "dark" };

export interface PaletteItem {
  id: string;
  group: PaletteGroup;
  label: string;
  /** Dodatkowe frazy do wyszukiwania (sciezka, opis, drugi jezyk). */
  keywords: string[];
  action: PaletteAction;
}

// Trasy z App.tsx widoczne w palecie. Pomijamy /admin (nie reklamujemy panelu),
// /blog/:slug (wpisy sa osobna grupa), "*" oraz trasy z Disallow w robots.txt
// (piaskownice, ktorych celowo nie promujemy). Klucz = klucz tlumaczenia tytulu:
// kafelki z Index.tsx maja go w projects.<key>.title, reszta w palette.page*.
// Test w command-palette.test.ts pilnuje zgodnosci z App.tsx i Index.tsx.
export interface PalettePage {
  path: string;
  titleKey: string;
}

export const PALETTE_PAGES: readonly PalettePage[] = [
  { path: "/", titleKey: "palette.pageHome" },
  { path: "/blog", titleKey: "palette.pageBlog" },
  { path: "/laboratorium", titleKey: "palette.pageLab" },
  { path: "/powershell-generator", titleKey: "projects.powershell.title" },
  { path: "/philosopher-coach", titleKey: "projects.philosopher.title" },
  { path: "/recipe-generator", titleKey: "projects.recipe.title" },
  { path: "/story-generator", titleKey: "projects.story.title" },
  { path: "/electronic-project-generator", titleKey: "projects.electronics.title" },
  { path: "/short-ai-course", titleKey: "projects.aiCourse.title" },
  { path: "/weather-forecast-ai", titleKey: "projects.weather.title" },
  { path: "/portfolio-store", titleKey: "projects.store.title" },
  { path: "/lyrics-finder", titleKey: "projects.lyricsFinder.title" },
  { path: "/cv-generator", titleKey: "projects.cvGenerator.title" },
  { path: "/tunel", titleKey: "projects.tunel.title" },
  { path: "/kalendarz-cytatow", titleKey: "projects.kalendarzCytatow.title" },
  { path: "/narzedzia", titleKey: "projects.narzedzia.title" },
  { path: "/kwarantanna", titleKey: "projects.kwarantanna.title" },
  { path: "/zegar-literacki", titleKey: "projects.zegarLiteracki.title" },
  { path: "/prywatnosc", titleKey: "privacy.title" },
];

export interface PaletteBlogPost {
  slug: string;
  title: string;
  draft?: boolean;
}

export interface BuildItemsInput {
  lang: string;
  t: (key: string, opts?: Record<string, unknown>) => string;
  /** Wpisy w jezyku interfejsu (komponent podmienia tytuly na EN, gdy jest tlumaczenie). */
  posts: readonly PaletteBlogPost[];
  currentTheme?: VisualThemeId;
}

export function buildItems({ lang, t, posts, currentTheme }: BuildItemsInput): PaletteItem[] {
  const items: PaletteItem[] = [];

  for (const page of PALETTE_PAGES) {
    items.push({
      id: `page:${page.path}`,
      group: "pages",
      label: t(page.titleKey),
      keywords: [page.path],
      action: { type: "navigate", to: page.path },
    });
  }

  // Szkice sa w bundlu (eager glob), ale nie moga sie pokazac w palecie.
  for (const post of posts) {
    if (post.draft) continue;
    items.push({
      id: `blog:${post.slug}`,
      group: "blog",
      label: post.title,
      keywords: [post.slug],
      action: { type: "navigate", to: `/blog/${post.slug}` },
    });
  }

  for (const theme of VISUAL_THEMES) {
    if (theme.id === currentTheme) continue;
    items.push({
      id: `theme:${theme.id}`,
      group: "themes",
      label: localize(theme.name, lang),
      // Oba jezyki, zeby "paper" znalazlo "Papier" i odwrotnie.
      keywords: [theme.name.pl, theme.name.en, theme.id],
      action: { type: "theme", id: theme.id },
    });
  }

  const other = lang.startsWith("en") ? "pl" : "en";
  items.push({
    id: `lang:${other}`,
    group: "settings",
    label: t("palette.langTo", { lang: t(other === "pl" ? "palette.langPl" : "palette.langEn") }),
    keywords: ["pl", "en", "language", "jezyk", "polski", "english"],
    action: { type: "lang", lang: other },
  });
  items.push(
    {
      id: "mode:light",
      group: "settings",
      label: t("palette.modeLight"),
      keywords: ["light", "jasny", "dzien", "day"],
      action: { type: "mode", mode: "light" },
    },
    {
      id: "mode:dark",
      group: "settings",
      label: t("palette.modeDark"),
      keywords: ["dark", "ciemny", "noc", "night"],
      action: { type: "mode", mode: "dark" },
    },
  );

  return items;
}

// Bez polskich znakow i wielkosci liter: "tunel" ma znalezc "Tunel", a
// "zegar" - "Zegar literacki". "l" z kreska nie rozklada sie w NFD, stad osobna mapa.
export function normalizeText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "L")
    .toLowerCase();
}

// Filtr dla cmdk (value, search, keywords) => ranking. Komponent daje value = id
// pozycji, a etykieta jest pierwszym slowem kluczowym (value musi byc unikalne,
// a etykiety moga sie powtarzac). Kazde slowo frazy musi
// wystapic gdziekolwiek w etykiecie lub slowach kluczowych; trafienie na
// poczatku etykiety dostaje wyzszy wynik, zeby "blog" stawialo strone Blog
// przed wpisami, ktore tylko zawieraja to slowo.
export function filterItem(value: string, search: string, keywords: string[] = []): number {
  const words = normalizeText(search).split(/\s+/).filter(Boolean);
  if (words.length === 0) return 1;
  const label = normalizeText(keywords[0] ?? value);
  const haystack = `${label} ${keywords.map(normalizeText).join(" ")}`;
  if (!words.every((w) => haystack.includes(w))) return 0;
  return label.startsWith(words[0]) ? 1 : 0.5;
}

export type TerminalCommand = "sudo" | "ls" | "whoami" | "help";

const TERMINAL_COMMANDS: readonly TerminalCommand[] = ["sudo", "ls", "whoami", "help"];

// Rozpoznaje pierwsze slowo wpisanej frazy ("sudo rm -rf /" tez jest sudo).
// Zwraca null dla wszystkiego innego, wtedy paleta szuka normalnie.
export function parseTerminalCommand(input: string): TerminalCommand | null {
  const first = input.trim().toLowerCase().split(/\s+/)[0];
  return (TERMINAL_COMMANDS as readonly string[]).includes(first) ? (first as TerminalCommand) : null;
}

export function terminalAnswerKey(cmd: TerminalCommand): string {
  return `palette.terminal.${cmd}`;
}

// Skroty otwierajace palete: Ctrl/Cmd+K zawsze, "/" tylko gdy uzytkownik nie
// pisze (inaczej nie dalo by sie wpisac ukosnika w polu). Przyjmujemy minimalny
// opis zdarzenia, zeby nie wymagac DOM w testach.
export interface KeyInfo {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey?: boolean;
  defaultPrevented?: boolean;
  isComposing?: boolean;
  /** Czy fokus jest w input/textarea/select/contenteditable. */
  inEditable: boolean;
}

export function isOpenShortcut(e: KeyInfo): boolean {
  if (e.defaultPrevented || e.isComposing) return false;
  const k = e.key.toLowerCase();
  if (k === "k" && (e.ctrlKey || e.metaKey) && !e.altKey) return true;
  return e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.inEditable;
}
