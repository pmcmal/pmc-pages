import type { VisualThemeId } from "@/lib/themes";

// Kroje Google Fonts potrzebne tylko konkretnym motywom. Wczesniej jeden arkusz
// w index.html ciagnal wszystkie 9 rodzin (setki regul @font-face) i blokowal
// renderowanie, chociaz uzywany jest zwykle jeden motyw. Teraz index.html
// laduje tylko kroje wspolne (Inter, Courier Prime, VT323 - uzywaja ich tez
// zwykle podstrony), a reszta dochodzi tutaj, dla aktywnego motywu.
//
// UWAGA: ta sama mapa jest powtorzona w inline-skrypcie w index.html (laduje
// kroj aktywnego motywu, zanim wystartuje React). Zmieniajac ja, popraw oba miejsca.
export const THEME_FONT_FAMILIES: Record<VisualThemeId, readonly string[]> = {
  luna: ["Arvo:wght@400;700"],
  y2k: ["Orbitron:wght@500;600;700;800;900"],
  aero: [],
  synthwave: ["Audiowide"],
  terminal: ["JetBrains+Mono:wght@400;600;700"],
  papier: ["Fraunces:opsz,wght@9..144,500..700"],
  aurora: ["Space+Grotesk:wght@500;600;700"],
  blueprint: ["JetBrains+Mono:wght@400;600;700"],
};

function ensureFamily(family: string) {
  const id = family.split(":")[0];
  if (document.head.querySelector(`link[data-font="${id}"]`)) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = `https://fonts.googleapis.com/css2?family=${family}&display=swap`;
  link.dataset.font = id;
  document.head.appendChild(link);
}

export function ensureThemeFonts(id: VisualThemeId) {
  THEME_FONT_FAMILIES[id].forEach(ensureFamily);
}

// Picker pokazuje podglad kazdego motywu jego wlasnym krojem.
export function ensureAllThemeFonts() {
  Object.values(THEME_FONT_FAMILIES).flat().forEach(ensureFamily);
}
