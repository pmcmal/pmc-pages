// Tagi do filtrow na stronie glownej i w Laboratorium. Trzymane osobno, a nie
// jako pole w projectsMeta, bo promote-sandbox-app przepisuje projectsMeta
// regexem linijka po linijce - dodatkowe pole w tablicy rozjechaloby sie z
// tym, co generuje funkcja. Klucze sa w camelCase (jak w projectsMeta/i18n),
// wiec wpisy dla apek z piaskownicy (kebab-case w sandbox-apps.ts) zadzialaja
// od razu po ich przeniesieniu na strone glowna.

export type ProjectTag = "ai" | "tools" | "games" | "audio";

export const PROJECT_TAG_ORDER: readonly ProjectTag[] = ["ai", "tools", "games", "audio"];

export const PROJECT_TAGS: Record<string, readonly ProjectTag[]> = {
  powershell: ["ai", "tools"],
  philosopher: ["ai"],
  recipe: ["ai"],
  story: ["ai"],
  electronics: ["ai"],
  aiCourse: ["ai"],
  weather: ["ai", "tools"],
  store: [],
  lyricsFinder: ["audio", "tools"],
  cvGenerator: ["tools"],
  tunel: ["games"],
  kalendarzCytatow: ["ai"],
  narzedzia: ["tools"],
  // Piaskownica (po promocji trafia na strone glowna pod tym samym kluczem).
  galeria: [],
  laboratoriumSluchawek: ["audio", "tools"],
  kalkulatorElektronika: ["tools"],
  obwod: ["games"],
  komiwojazer: ["games"],
  automatPerkusyjny: ["audio"],
};

// "lyrics-finder" -> "lyricsFinder" (ta sama konwencja co w Admin.tsx i promote-sandbox-app).
export function camelKey(key: string): string {
  return key.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

// Projekt bez wpisu w mapie (np. swiezo wypromowany z nowym kluczem) dostaje
// tag "ai", jesli trafil do sekcji AI - reszta widoczna jest wtedy tylko w "Wszystko".
export function tagsFor(key: string, category?: "ai" | "other"): readonly ProjectTag[] {
  return PROJECT_TAGS[camelKey(key)] ?? (category === "ai" ? ["ai"] : []);
}
