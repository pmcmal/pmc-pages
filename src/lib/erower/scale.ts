// Skala mapy gry. Fizyka jedzie w metrach swiata (realistyczne predkosci i opory),
// ale mapa jest MAP_SCALE razy krotsza, zeby jazda trwala minuty, a nie godziny.
// Dlatego dystans i czas, ktore widzi gracz, liczymy w "jednostkach gry":
// dystans gry = s * MAP_SCALE, czas gry = czas * MAP_SCALE. Wtedy srednia
// (dystans gry / czas gry) wychodzi dokladnie realistycznym km/h, a licznik
// pokazuje km tak, jak gracz oczekuje (sklep 3 km, morze 120 km).

/** Metry gry na metr swiata (a tez sekundy gry na sekunde swiata). */
export const MAP_SCALE = 20;

/** Przewyzszenia w renderze sa tyle razy wieksze od fizycznych (pagorki maja byc widoczne). */
export const HEIGHT_EXAGGERATION = 4;

/** Metry swiata -> kilometry gry. */
export const toGameKm = (sWorld: number): number => (sWorld * MAP_SCALE) / 1000;

/** Kilometry gry -> metry swiata. */
export const worldFromGameKm = (km: number): number => (km * 1000) / MAP_SCALE;

/** Metry swiata -> metry gry. */
export const toGameMeters = (sWorld: number): number => sWorld * MAP_SCALE;

/** Sekundy swiata -> sekundy gry. */
export const toGameSeconds = (tWorld: number): number => tWorld * MAP_SCALE;
