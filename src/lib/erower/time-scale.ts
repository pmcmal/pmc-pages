// Przyspieszenie jazdy (x1 / x2 / x10): symulacja robi tyle razy wiecej krokow na klatke.
// Fizyka liczy sie tym samym stalym krokiem, wiec wynik jazdy (dystans, bateria, czasy
// wyzwan) jest taki sam jak w x1 - szybciej mija tylko czas przed ekranem.
export const TIME_SCALES = [1, 2, 10] as const;
export type TimeScale = (typeof TIME_SCALES)[number];

const KEY = "pmc-erower-speed";

export function nextTimeScale(current: TimeScale): TimeScale {
  const i = TIME_SCALES.indexOf(current);
  return TIME_SCALES[(i + 1) % TIME_SCALES.length];
}

export function loadTimeScale(): TimeScale {
  try {
    const v = Number(globalThis.localStorage?.getItem(KEY));
    return (TIME_SCALES as readonly number[]).includes(v) ? (v as TimeScale) : 1;
  } catch {
    return 1;
  }
}

export function storeTimeScale(v: TimeScale): void {
  try {
    globalThis.localStorage?.setItem(KEY, String(v));
  } catch {
    /* tryb prywatny: wybor dziala tylko do konca jazdy */
  }
}
