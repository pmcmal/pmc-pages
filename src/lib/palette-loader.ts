// Wspolne dla hosta palety i przycisku w SiteControls (osobne drzewa Reacta,
// wiec rozmawiaja zdarzeniem na window). Trzymane poza komponentem, zeby
// plik komponentu eksportowal wylacznie komponent (fast refresh).
export const OPEN_PALETTE_EVENT = "pmc:open-palette";

export function openCommandPalette() {
  window.dispatchEvent(new Event(OPEN_PALETTE_EVENT));
}

export const loadPalette = () => import("@/components/CommandPalette");

export function preloadCommandPalette() {
  void loadPalette();
}
