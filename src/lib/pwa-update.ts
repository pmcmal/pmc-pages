// Czysta logika okresowego sprawdzania aktualizacji service workera (osobno od
// rejestracji, zeby dalo sie ja testowac bez przegladarki).

/** Jak czesto pytamy serwer, czy jest nowy sw.js (poza sprawdzeniem przy starcie). */
export const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Czy po powrocie na karte warto znow sprawdzic aktualizacje.
 * Dlaczego prog czasowy: przelaczanie kart bywa serią zdarzen w minute -
 * bez progu kazde z nich to osobne zapytanie o sw.js.
 */
export function shouldCheckForUpdate(
  now: number,
  lastCheck: number,
  interval: number = UPDATE_CHECK_INTERVAL_MS,
): boolean {
  return now - lastCheck >= interval;
}
