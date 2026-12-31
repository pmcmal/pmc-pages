// Tryb tempa jazdy: Auto (domyslny, patrz pacing.ts) albo staly mnoznik x1 / x2 / x10.
// Symulacja robi wtedy wiecej krokow na klatke tym samym STEP, wiec wynik jazdy
// (dystans, bateria, czasy wyzwan) jest taki sam jak w x1.
export const TIME_SCALES = ["auto", 1, 2, 10] as const;
export type TimeScale = (typeof TIME_SCALES)[number];

const KEY = "pmc-erower-speed";

export function nextTimeScale(current: TimeScale): TimeScale {
  const i = TIME_SCALES.indexOf(current);
  return TIME_SCALES[(i + 1) % TIME_SCALES.length];
}

/**
 * Zapis: "auto" | "x1" | "x2" | "x10". Stare wartosci ("1", "2", "10") sprzed trybu Auto
 * traktujemy jak brak wyboru: dawne x1 bylo domyslne, a x2/x10 znaczylo "szybciej".
 */
export function loadTimeScale(): TimeScale {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    const found = TIME_SCALES.find((t) => t !== "auto" && v === `x${t}`);
    return found ?? "auto";
  } catch {
    return "auto";
  }
}

export function storeTimeScale(v: TimeScale): void {
  try {
    globalThis.localStorage?.setItem(KEY, v === "auto" ? v : `x${v}`);
  } catch {
    // brak pamieci przegladarki (tryb prywatny): tryb dziala do konca wizyty
  }
}
