import type { VisualThemeId } from "@/lib/themes";

// Kroje motywow sa self-hostowane (Fontsource), zeby nie wysylac IP odwiedzajacych
// do Google (RODO) i nie blokowac renderowania arkuszem z fonts.googleapis.com.
// Kroje wspolne (Inter, Courier Prime, VT323) importuje src/main.tsx; tutaj sa
// tylko te potrzebne konkretnym motywom. Dynamiczny import() sprawia, ze Vite
// wydziela kazdy kroj do osobnego chunku CSS - pobiera sie tylko aktywny motyw,
// a przegladarka dzieki unicode-range sciaga z niego tylko potrzebne podzbiory
// (latin / latin-ext dla polskich znakow).
const THEME_FONT_LOADERS: Record<VisualThemeId, readonly (() => Promise<unknown>)[]> = {
  luna: [() => import("@fontsource/arvo/400.css"), () => import("@fontsource/arvo/700.css")],
  y2k: [() => import("@fontsource-variable/orbitron/index.css")],
  aero: [],
  synthwave: [() => import("@fontsource/audiowide/400.css")],
  terminal: [() => import("@fontsource-variable/jetbrains-mono/index.css")],
  // opsz.css = osie wght + opsz (motyw Papier ustawia font-variation-settings "opsz").
  papier: [() => import("@fontsource-variable/fraunces/opsz.css")],
  aurora: [() => import("@fontsource-variable/space-grotesk/index.css")],
  blueprint: [() => import("@fontsource-variable/jetbrains-mono/index.css")],
};

// Rodzina CSS kroju "naglowkowego" motywu (do testow: document.fonts.check).
export const THEME_FONT_CHECK_FAMILY: Record<VisualThemeId, string | null> = {
  luna: "Arvo",
  y2k: "Orbitron Variable",
  aero: null,
  synthwave: "Audiowide",
  terminal: "JetBrains Mono Variable",
  papier: "Fraunces Variable",
  aurora: "Space Grotesk Variable",
  blueprint: "JetBrains Mono Variable",
};

const requested = new Map<() => Promise<unknown>, Promise<unknown>>();

function ensureLoader(load: () => Promise<unknown>) {
  if (requested.has(load)) return;
  // Blad pobrania (offline) nie moze wywalic aplikacji - zostaje fallback systemowy.
  requested.set(load, load().catch(() => requested.delete(load)));
}

export function ensureThemeFonts(id: VisualThemeId) {
  THEME_FONT_LOADERS[id].forEach(ensureLoader);
}

// Picker pokazuje podglad kazdego motywu jego wlasnym krojem.
export function ensureAllThemeFonts() {
  Object.values(THEME_FONT_LOADERS).flat().forEach(ensureLoader);
}
