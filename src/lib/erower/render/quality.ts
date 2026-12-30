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
  low: { height: 270, range: 280, trees: 0.45 },
  medium: { height: 360, range: 460, trees: 0.8 },
  high: { height: 450, range: 680, trees: 1.1 },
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

export interface PixelFit {
  /** Rozmiar bufora wewnetrznego [px]. */
  w: number;
  h: number;
  /** Ile pikseli ekranu (fizycznych) przypada na piksel bufora - zawsze calkowite. */
  scale: number;
  /** Rozmiar canvasa w px CSS: w*scale/dpr, wiec piksel bufora = rowna liczba pikseli ekranu. */
  cssW: number;
  cssH: number;
}

/**
 * Dobor bufora tak, by skalowanie bylo o CALKOWITA wielokrotnosc pikseli ekranu.
 * Dlaczego: przy ulamkowym skalowaniu (np. 1.7x) czesc pikseli jest szersza od reszty
 * i obraz "faluje" lub sie rozmywa. Bufor jest minimalnie wiekszy od okna
 * (ceil), a nadmiar obcina host (overflow hidden), wiec canvas zawsze pokrywa okno.
 */
export function pixelFit(cssWidth: number, cssHeight: number, level: QualityLevel, dpr = 1): PixelFit {
  const d = Math.max(0.5, dpr || 1);
  const devW = Math.max(2, cssWidth * d);
  const devH = Math.max(2, cssHeight * d);
  const target = Math.min(QUALITY[level].height, devH);
  const scale = Math.max(1, Math.round(devH / target));
  const maxW = Math.ceil(devH / scale) * 3; // pas bezpieczenstwa dla ekstremalnych proporcji
  const h = Math.max(2, Math.ceil(devH / scale));
  const w = Math.max(2, Math.min(maxW, Math.ceil(devW / scale)));
  return { w, h, scale, cssW: (w * scale) / d, cssH: (h * scale) / d };
}
