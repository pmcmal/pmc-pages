// Kontrakt gry "E-rower z dzialki". Wspolne typy dla symulacji (sim/), garazu
// (ui/Garage) i jazdy 3D (render/). Zmiana tutaj = zmiana w obu czesciach,
// wiec pola dopisujemy, a istniejacych nie przerabiamy bez potrzeby.

/** Rodzaj czesci = gniazdo w rowerze. Jedna czesc na gniazdo. */
export type PartSlot = "frame" | "motor" | "battery" | "controller" | "tires";

/** Nawierzchnia odcinka trasy: zmienia opory toczenia i przyczepnosc. */
export type Surface = "asphalt" | "gravel" | "dirt" | "grass";

export interface PartBase {
  /** Unikalne w obrebie zapisu (oferta z targu dostaje nowe id). */
  id: string;
  /** Id pozycji katalogu (src/lib/erower/sim/catalog.ts). */
  catalogId: string;
  slot: PartSlot;
  /** Klucz i18n nazwy, np. "erower.parts.hub250". */
  nameKey: string;
  /** Stan 0..1 (1 = nowa). Obniza cene i np. pojemnosc ogniw. */
  condition: number;
  /** Cena nowej czesci w zl. */
  basePrice: number;
  /** Masa w kg. */
  mass: number;
}

export interface FramePart extends PartBase {
  slot: "frame";
  /** Wspolczynnik CdA [m2] z jezdzcem w pozycji typowej dla ramy. */
  cda: number;
  /** Maksymalna masa baterii, ktora sie zmiesci [kg]. */
  maxBatteryMass: number;
}

export interface MotorPart extends PartBase {
  slot: "motor";
  kind: "hub" | "mid";
  /** Moc znamionowa [W]. Szczytowa ograniczaja sterownik i bateria. */
  ratedPower: number;
  /** Sprawnosc srednia 0..1. */
  efficiency: number;
  /** Napiecie znamionowe [V]; pack znacznie wyzej/nizej = kara sprawnosci. */
  nominalVoltage: number;
}

export interface BatteryPart extends PartBase {
  slot: "battery";
  /** Chemia wplywa na napiecie ogniwa i cene. */
  chemistry: "lead" | "li-ion" | "lifepo4";
  /** Uklad pakietu: szeregowo x rownolegle. */
  series: number;
  parallel: number;
  /** Pojemnosc jednego ogniwa [Ah] (nowego). */
  cellAh: number;
  /** Napiecie nominalne ogniwa [V]. */
  cellVoltage: number;
  /** Maks. prad ciagly jednego ogniwa [A]. */
  cellMaxA: number;
}

export interface ControllerPart extends PartBase {
  slot: "controller";
  /** Limit pradu [A]. */
  maxCurrent: number;
  /** Ograniczenie predkosci wspomagania [km/h]; 25 = legalnie. */
  speedLimitKmh: number;
}

export interface TiresPart extends PartBase {
  slot: "tires";
  /** Mnoznik oporu toczenia (1 = typowa opona trekkingowa). */
  rollingFactor: number;
  /** Przyczepnosc na szutrze/ziemi/trawie 0..1 (1 = terenowa). */
  offroadGrip: number;
}

export type Part = FramePart | MotorPart | BatteryPart | ControllerPart | TiresPart;

/** Rower = po jednej czesci w gniezdzie (null = puste gniazdo). */
export type BikeBuild = { [S in PartSlot]: Extract<Part, { slot: S }> | null };

/** Parametry liczone z czesci (sim/bike.ts). Wszystko w SI, chyba ze nazwa mowi inaczej. */
export interface BikeStats {
  complete: boolean;
  /** Masa roweru bez jezdzca [kg]. */
  mass: number;
  packVoltage: number;
  /** Energia uzyteczna pakietu [Wh] (po stanie ogniw). */
  energyWh: number;
  /** Moc maks. na kole [W] = min(silnik*1.3, V*min(I_sterownika, I_baterii)) * sprawnosc. */
  maxWheelPower: number;
  efficiency: number;
  cda: number;
  rollingFactor: number;
  offroadGrip: number;
  speedLimitKmh: number;
  /** Szacowany zasieg na plaskim przy pelnym pedalowaniu i wspomaganiu 2 [km GRY]. */
  estimatedRangeKm: number;
  /** Ostrzezenia do pokazania w garazu: klucze i18n, np. "erower.warn.voltageMismatch". */
  warnings: string[];
  /** Pola opcjonalne dla fizyki jazdy (sim/ride.ts); render ich nie potrzebuje. */
  batteryChemistry?: "lead" | "li-ion" | "lifepo4";
  /** Maks. prad ciagly pakietu [A]. */
  packMaxA?: number;
  packVoltageNominal?: number;
  motorKind?: "hub" | "mid";
}

/** Wejscie z klawiatury/dotyku/pada w danej klatce (render/ zbiera, sim/ konsumuje). */
export interface RideInput {
  /** Skret -1 (lewo) .. 1 (prawo). */
  steer: number;
  /** Pedalowanie 0..1 (zuzywa sile jezdzca). */
  pedal: number;
  /** Hamulec 0..1. */
  brake: number;
  /** Poziom wspomagania 0..5 (zmiana skokowa). */
  assist: number;
}

/** Stan jazdy (sim/ride.ts) - wszystko, czego potrzebuje render i HUD. */
export interface RideState {
  /** Pozycja wzdluz trasy [m swiata]; metry gry = s * MAP_SCALE. */
  s: number;
  /** Odsuniecie od osi drogi [m], + w prawo. */
  lateral: number;
  /** Predkosc [m/s]. */
  speed: number;
  /** Przechyl do renderu [rad] (z predkosci i skretu), + w prawo jak lateral. */
  lean: number;
  /** Pozostala energia [Wh]. */
  energyWh: number;
  /** Sila jezdzca 0..1 (pedalowanie zuzywa, odpoczynek odnawia). */
  stamina: number;
  assist: number;
  /** Moc silnika w tej chwili [W] (do HUD). */
  motorPower: number;
  /** Czas jazdy [s swiata]; sekundy gry = time * MAP_SCALE. */
  time: number;
  /** Nawierzchnia pod kolem w tej chwili. */
  surface: Surface;
  /** Koniec: rozladowana bateria (od razu), brak sil bez wspomagania, albo gracz zakonczyl. */
  finished: boolean;
  /** Zdarzenia z tej klatki (np. "pothole", "puddle", "checkpoint:sklep") do dzwiekow/HUD. */
  events: string[];
  // Zdarzenia na trasie (sim/events-sim.ts); opcjonalne, zeby stary kod i testy ich nie wymagaly.
  /** Wiatr wzdluz drogi [m/s]: > 0 w plecy, < 0 w twarz (wygladzony na krancach odcinka). */
  wind?: number;
  /** Deszcz 0..1 (wygladzony na krancach pasa). */
  rain?: number;
  /** Pies: pozycja do renderu (mode: 0 brak, 1 czeka, 2 goni, 3 dopadl, 4 zostaje w tyle). */
  dog?: { active: boolean; mode: number; s: number; lateral: number };
  /** Wolny traktor z przyczepa: s = tyl przyczepy [m swiata]. */
  tractor?: { active: boolean; s: number; lateral: number; speed: number };
  /** Energia odzyskana na zjezdzie (Wh pakietu) od poprzedniego zdarzenia "regen". */
  regenWh?: number;
}

/** Przeszkoda/obiekt na trasie (generowany z ziarna, wspolny dla sim i renderu). */
export interface TrackObstacle {
  kind: "pothole" | "puddle" | "bump";
  s: number;
  lateral: number;
  radius: number;
}

/** Moneta do zebrania na drodze (rzadki szlak monet = powod do skrecania). */
export interface TrackCoin {
  /** Stabilny numer (kolejne monety trasy), do zbioru "zebrane". */
  id: number;
  s: number;
  lateral: number;
}

/** Paczka na drodze: wjazd w nia (boczny promien) wkłada ja do bagaznika. */
export interface TrackParcel {
  id: number;
  s: number;
  lateral: number;
}

/** Punkt dostawy przy drodze: pierscien na poboczu + skrzynka; trzeba w nim stanac z paczka. */
export interface TrackDelivery {
  id: number;
  s: number;
  /** Srodek pierscienia (boczny); skrzynka stoi dalej od drogi, po tej samej stronie. */
  lateral: number;
  radius: number;
  /** -1 = lewa, +1 = prawa strona drogi. */
  side: -1 | 1;
}

/** Punkt kontrolny = cel wyzwan ("do sklepu", "pod wiatrak"). */
export interface TrackCheckpoint {
  id: string;
  /** Klucz i18n nazwy miejsca. */
  nameKey: string;
  s: number;
}

export interface TrackPoint {
  x: number;
  y: number;
  z: number;
  /** Kierunek drogi w plaszczyznie XZ [rad]. */
  heading: number;
}

/**
 * Podsumowanie jazdy (sim/ride.ts -> ekran wyniku i wyzwania). Dystans i czasy sa
 * w JEDNOSTKACH GRY (scale.ts): swiat jest MAP_SCALE razy krotszy, wiec
 * distance = s * MAP_SCALE, time = czas swiata * MAP_SCALE (srednia = realne km/h).
 */
export interface RideSummary {
  /** Dystans [m gry]. */
  distance: number;
  /** Czas jazdy [s gry]. */
  time: number;
  /** Maks. predkosc [m/s] - realna, bez skali. */
  maxSpeed: number;
  energyUsedWh: number;
  /** Energia z nog jezdzca [Wh] (wyzwanie "bez pedalowania"). */
  pedalEnergyWh: number;
  /** Id punktow kontrolnych, do ktorych dojechal, z czasem dojazdu [s gry]. */
  checkpoints: Array<{ id: string; time: number }>;
  obstaclesHit: number;
  /** Zdarzenia na trasie (opcjonalne): odzysk na zjazdach [Wh], psy, uderzenia w traktor. */
  regenWh?: number;
  dogsEscaped?: number;
  dogsCaught?: number;
  tractorHits?: number;
  /** Zebrane monety (sztuki); brak w starych zapisach/testach = 0. */
  coins?: number;
  /** Dostarczone paczki. */
  parcelsDelivered?: number;
  /** Zarobek z monet i dostaw [zl], doliczany w processRide. */
  bonusMoney?: number;
}

/** Zapis gry w localStorage (sim/save.ts). Nowe pola: opcjonalne albo z migracja wersji. */
export interface SaveState {
  version: 1;
  money: number;
  build: BikeBuild;
  inventory: Part[];
  /** Oferty na targu (odswiezane po kazdej jezdzie). */
  market: Part[];
  completedChallenges: string[];
  bestDistance: number;
  ridesCount: number;
  bikesSold: number;
  /** Licznik do nadawania id czesciom. */
  nextId: number;
  /** Najlepszy dystans [m gry] obecnym rowerem (zeruje sie przy zmianie czesci i sprzedazy); premia za zasieg. */
  bikeBestDistance?: number;
}

/** Kontekst kroku symulacji. */
export interface RideContext {
  stats: BikeStats;
  track: import("./track").Track;
  /** Numer jazdy: razem z ziarnem trasy wyznacza zdarzenia na trasie (domyslnie 0 = stale, testy). */
  rideSeed?: number;
  /** Gotowa lista zdarzen (dev ?ev=, testy); domyslnie generowana z ziaren. */
  routeEvents?: import("./route-events").RouteEvents;
}
