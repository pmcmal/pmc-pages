// Poziomy jakosci renderu i autodobor po FPS. Czyste dane + funkcja decyzyjna,
// zeby dobor dalo sie testowac bez WebGL.
export type QualityLevel = "low" | "medium" | "high";

export interface QualitySettings {
  /** Gorny limit devicePixelRatio (render w pelnej rozdzielczosci urzadzenia, ale z sufitem). */
  maxDpr: number;
  /** Zasieg widzenia [m] (mgla konczy sie tuz przed nim). */
  range: number;
  /** Mnoznik gestosci drzew. */
  trees: number;
  /** Rozmiar mapy cieni slonca [px]; 0 = bez cieni (zostaje plama pod rowerem). */
  shadowMap: number;
  /** Mnoznik gestosci kepek trawy i kwiatow przy drodze (0 = wylaczone). */
  tufts: number;
}

export const QUALITY: Record<QualityLevel, QualitySettings> = {
  low: { maxDpr: 1, range: 280, trees: 0.45, shadowMap: 0, tufts: 0.35 },
  medium: { maxDpr: 1.5, range: 460, trees: 0.8, shadowMap: 1024, tufts: 0.8 },
  high: { maxDpr: 2, range: 680, trees: 1.1, shadowMap: 2048, tufts: 1 },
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

/**
 * Rozdzielczosc renderu = rozmiar okna x devicePixelRatio, ale z limitem na poziom jakosci.
 * Dlaczego limit: telefony maja dpr 3, a 9 pikseli na piksel CSS zjada GPU bez widocznej
 * roznicy w ostrosci; 1.5-2 wystarcza przy wygladzaniu krawedzi.
 */
export function pixelRatioFor(level: QualityLevel, dpr = 1): number {
  const d = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return Math.min(d, QUALITY[level].maxDpr);
}
