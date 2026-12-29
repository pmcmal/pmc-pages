// Poziomy jakosci renderu i autodobor po FPS. Czyste dane + funkcja decyzyjna,
// zeby dobor dalo sie testowac bez WebGL.
export type QualityLevel = "low" | "medium" | "high";

export interface QualitySettings {
  /** Wysokosc wewnetrznego bufora [px]; szerokosc wynika z proporcji okna. */
  height: number;
  /** Zasieg widzenia [m] (mgla konczy sie tuz przed nim). */
  range: number;
  /** Mnoznik gestosci drzew. */
  trees: number;
}

export const QUALITY: Record<QualityLevel, QualitySettings> = {
  low: { height: 240, range: 280, trees: 0.45 },
  medium: { height: 300, range: 460, trees: 0.8 },
  high: { height: 360, range: 680, trees: 1.1 },
};

export const QUALITY_ORDER: readonly QualityLevel[] = ["low", "medium", "high"];

/** Okno pomiaru na starcie [s] (po nim zapada decyzja). */
export const AUTO_WINDOW = 3;

/**
 * Decyzja po pomiarze: srednie FPS z okna. Ponizej 30 schodzimy o poziom,
 * od 57 w gore (gra trzyma wsp. odswiezania ekranu) wchodzimy o poziom wyzej.
 * Pomiar bez klatek (np. karta w tle) nie zmienia niczego.
 */
export function chooseQuality(frameTimesMs: readonly number[], current: QualityLevel): QualityLevel {
  if (frameTimesMs.length < 10) return current;
  const avg = frameTimesMs.reduce((a, b) => a + b, 0) / frameTimesMs.length;
  const fps = 1000 / Math.max(avg, 0.001);
  const i = QUALITY_ORDER.indexOf(current);
  if (fps < 30) return QUALITY_ORDER[Math.max(0, i - 1)];
  if (fps >= 57) return QUALITY_ORDER[Math.min(QUALITY_ORDER.length - 1, i + 1)];
  return current;
}

/** Rozmiar bufora wewnetrznego dla okna o danych proporcjach (parzyste, min. 2). */
export function internalSize(cssWidth: number, cssHeight: number, level: QualityLevel): { w: number; h: number } {
  const h = Math.min(QUALITY[level].height, Math.max(2, Math.round(cssHeight)));
  const aspect = cssHeight > 0 ? cssWidth / cssHeight : 16 / 9;
  const w = Math.max(2, Math.round(h * Math.min(3, Math.max(0.5, aspect))));
  return { w, h };
}
