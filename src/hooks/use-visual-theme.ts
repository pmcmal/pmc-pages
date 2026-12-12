import { useCallback, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import {
  DEFAULT_VISUAL_THEME,
  VISUAL_THEMES,
  getVisualTheme,
  isVisualThemeId,
  normalizeVisualTheme,
  type VisualThemeId,
} from "@/lib/themes";
import { ensureThemeFonts } from "@/lib/theme-fonts";

// Motyw wizualny (paleta + kroje + dekoracje) jest niezalezny od jasny/ciemny
// z next-themes. Trzymamy go w zwyklym module (a nie w kontekscie), bo
// SiteControls montuje sie osobno na kazdej podstronie, a stan ma byc jeden.
// Atrybut data-visual-theme na <html> ustawia juz inline-skrypt w index.html,
// tu tylko czytamy go i utrzymujemy w zgodzie.

const STORAGE_KEY = "visual-theme";
const VARIANT_KEY = (id: string) => `visual-theme-variant.${id}`;

export type { VisualThemeId };

function readInitial(): VisualThemeId {
  const attr = document.documentElement.getAttribute("data-visual-theme");
  if (isVisualThemeId(attr)) return attr;
  try {
    return normalizeVisualTheme(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_VISUAL_THEME;
  }
}

function readVariant(id: VisualThemeId): string | null {
  const def = getVisualTheme(id);
  if (!def.variants?.length) return null;
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(VARIANT_KEY(id));
  } catch {
    /* storage niedostepny - zostaje pierwszy wariant */
  }
  return def.variants.some((v) => v.id === stored) ? stored : def.variants[0].id;
}

let current: VisualThemeId = readInitial();
let currentVariant: string | null = readVariant(current);
const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

function syncDom() {
  const root = document.documentElement;
  root.setAttribute("data-visual-theme", current);
  // Klasa .y2k zostaje dla zgodnosci wstecz (stary CSS / zewnetrzne style),
  // choc caly nowy CSS celuje juz w atrybut.
  root.classList.toggle("y2k", current === "y2k");
  if (currentVariant) root.setAttribute("data-theme-variant", currentVariant);
  else root.removeAttribute("data-theme-variant");
  ensureThemeFonts(current);
  updateMetaThemeColor();
}

function updateMetaThemeColor() {
  const def = getVisualTheme(current);
  const dark = document.documentElement.classList.contains("dark");
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.name = "theme-color";
    document.head.appendChild(meta);
  }
  meta.content = dark ? def.metaColor.dark : def.metaColor.light;
}

// Migracja: jesli w storage siedzi stare "default", od razu zapisujemy "luna",
// zeby kolejne wejscie nie musialo juz tego tlumaczyc.
try {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw !== null && raw !== current) localStorage.setItem(STORAGE_KEY, current);
} catch {
  /* storage niedostepny */
}
syncDom();

// next-themes przelacza klase .dark bez naszej wiedzy - kolor paska
// przegladarki musi pojsc za tym, wiec patrzymy na zmiany klasy.
if (typeof MutationObserver !== "undefined") {
  new MutationObserver(updateMetaThemeColor).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
}

function apply(id: VisualThemeId, variant?: string | null) {
  current = id;
  currentVariant = variant === undefined ? readVariant(id) : variant;
  try {
    localStorage.setItem(STORAGE_KEY, id);
    if (currentVariant) localStorage.setItem(VARIANT_KEY(id), currentVariant);
  } catch {
    /* storage niedostepny - motyw dziala do odswiezenia */
  }
  syncDom();
  notify();
}

export interface TransitionOrigin {
  x: number;
  y: number;
}

type ViewTransitionDoc = Document & {
  startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> };
};

function prefersReducedMotion() {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Zmiana wygladu calej strony z animacja. Gdy przegladarka zna View
// Transitions API - kolo rozlewajace sie od miejsca klikniecia (zrzut starej
// strony vs nowa, animuje sie tylko clip-path, wiec jest tanio). Bez API -
// krotkie przejscie kolorow przez klase .theme-fading. Przy "ogranicz ruch"
// zmiana jest natychmiastowa.
export function runThemeTransition(mutate: () => void, origin?: TransitionOrigin) {
  const doc = document as ViewTransitionDoc;
  const root = document.documentElement;
  if (prefersReducedMotion()) {
    mutate();
    return;
  }
  if (!doc.startViewTransition) {
    root.classList.add("theme-fading");
    mutate();
    window.setTimeout(() => root.classList.remove("theme-fading"), 450);
    return;
  }
  const x = origin?.x ?? window.innerWidth / 2;
  const y = origin?.y ?? window.innerHeight / 2;
  const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  root.setAttribute("data-theme-vt", "reveal");
  // flushSync: zrzut "po" robi sie zaraz po callbacku, wiec React musi juz
  // miec wyrenderowane nowe tlo (ThemeBackdrop), inaczej mignelaby stara warstwa.
  const vt = doc.startViewTransition(() => flushSync(mutate));
  vt.ready
    .then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 650, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" },
      );
    })
    .catch(() => {
      /* przejscie przerwane (np. drugie klikniecie) - stan i tak jest juz nowy */
    });
  vt.finished
    .catch(() => {
      /* blad w callbacku - DOM i tak jest juz zmieniony */
    })
    .finally(() => root.removeAttribute("data-theme-vt"));
}

export function setVisualTheme(id: VisualThemeId, origin?: TransitionOrigin) {
  if (id === current) return;
  runThemeTransition(() => apply(id), origin);
}

export function setThemeVariant(variant: string, origin?: TransitionOrigin) {
  if (variant === currentVariant) return;
  runThemeTransition(() => apply(current, variant), origin);
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

export function useVisualTheme() {
  const visualTheme = useSyncExternalStore(subscribe, () => current);
  const variant = useSyncExternalStore(subscribe, () => currentVariant);

  // Zgodnosc wstecz: dawny przycisk przelaczal default <-> y2k. Teraz
  // "toggle" przechodzi po prostu do nastepnego motywu z listy.
  const toggleVisualTheme = useCallback(() => {
    const idx = VISUAL_THEMES.findIndex((t) => t.id === current);
    setVisualTheme(VISUAL_THEMES[(idx + 1) % VISUAL_THEMES.length].id);
  }, []);

  return {
    visualTheme,
    variant,
    themes: VISUAL_THEMES,
    setVisualTheme,
    setThemeVariant,
    toggleVisualTheme,
  } as const;
}
