// Czysta logika "Laboratorium sluchawek": przeliczenia mocy/SPL, pojemnosc karty,
// skale logarytmiczne do przemiatania i progi testu sluchu. Bez Reacta i bez Web Audio,
// zeby dalo sie to sprawdzic w izolacji i zeby strona trzymala tylko UI + dzwiek.

// ---------------------------------------------------------------- liczby

/** Parsuje pole tekstowe; przecinek dziala jak kropka, bo uzytkownik pisze po polsku. */
export const parseNum = (raw: string): number => {
  const trimmed = raw.trim().replace(",", ".");
  if (!trimmed) return NaN;
  return Number(trimmed);
};

export const isPositive = (n: number) => Number.isFinite(n) && n > 0;

/** Formatowanie z polskim separatorem; liczba miejsc zalezy od wielkosci, zeby 0,05 mW nie stalo sie "0". */
export const formatSmart = (n: number): string => {
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : abs >= 1 ? 2 : 3;
  return n.toLocaleString("pl-PL", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
};

export const formatFixed = (n: number, digits = 1): string =>
  Number.isFinite(n)
    ? n.toLocaleString("pl-PL", { maximumFractionDigits: digits, minimumFractionDigits: digits })
    : "—";

export const formatInt = (n: number): string =>
  Number.isFinite(n) ? Math.round(n).toLocaleString("pl-PL") : "—";

/** 1000 -> "1 kHz", 15500 -> "15,5 kHz"; skrot dla etykiet osi i odczytu na zywo. */
export const formatHz = (f: number): string => {
  if (!Number.isFinite(f)) return "—";
  if (f >= 1000) {
    const k = f / 1000;
    return `${k.toLocaleString("pl-PL", { maximumFractionDigits: k >= 10 ? 1 : 2 })} kHz`;
  }
  return `${Math.round(f).toLocaleString("pl-PL")} Hz`;
};

// ---------------------------------------------------------------- poziomy

export const dbToGain = (db: number) => Math.pow(10, db / 20);
export const gainToDb = (gain: number) => 20 * Math.log10(gain);

/** Start na -30 dBFS: przy typowym DAP na srednim wzmocnieniu to cicho, ale slyszalnie. */
export const DEFAULT_LEVEL_DB = -30;
export const MIN_LEVEL_DB = -60;
// Gora celowo nie dochodzi do 0 dBFS - sinus przy pelnej skali w czulych dokanalowkach
// potrafi realnie zaszkodzic, a do testow nie ma takiej potrzeby.
export const MAX_LEVEL_DB = -6;

// ---------------------------------------------------------------- skala logarytmiczna

export const F_MIN = 20;
export const F_MAX = 20000;

/** Pozycja 0..1 na osi log -> czestotliwosc. Sluch dziala oktawami, wiec suwak liniowy bylby bezuzyteczny. */
export const freqFromPosition = (p: number, fMin = F_MIN, fMax = F_MAX) =>
  fMin * Math.pow(fMax / fMin, Math.min(1, Math.max(0, p)));

export const positionFromFreq = (f: number, fMin = F_MIN, fMax = F_MAX) =>
  Math.min(1, Math.max(0, Math.log(f / fMin) / Math.log(fMax / fMin)));

/**
 * Czestotliwosc w chwili t przemiatania wykladniczego. To samo co robi
 * exponentialRampToValueAtTime, wiec odczyt na ekranie zgadza sie z tym, co gra.
 */
export const sweepFrequencyAt = (t: number, duration: number, fMin = F_MIN, fMax = F_MAX) =>
  freqFromPosition(duration > 0 ? t / duration : 0, fMin, fMax);

export const FREQ_TICKS: { f: number; label: string; minor?: boolean }[] = [
  { f: 20, label: "20" },
  { f: 50, label: "50", minor: true },
  { f: 100, label: "100" },
  { f: 200, label: "200", minor: true },
  { f: 500, label: "500", minor: true },
  { f: 1000, label: "1k" },
  { f: 2000, label: "2k", minor: true },
  { f: 5000, label: "5k", minor: true },
  { f: 10000, label: "10k" },
  { f: 20000, label: "20k" },
];

// ---------------------------------------------------------------- moc i SPL

export type SensitivityUnit = "mW" | "V";

/**
 * Przy 1 Vrms na impedancji Z moc to 1000/Z mW, czyli
 * S_V = S_mW + 10*log10(1000/Z)  =>  S_mW = S_V + 10*log10(Z/1000).
 * Dla 32 Ohm roznica to ~15 dB, dla 300 Ohm juz tylko ~5 dB - stad zamieszanie w specyfikacjach.
 */
export const toDbPerMw = (value: number, unit: SensitivityUnit, impedance: number) =>
  unit === "mW" ? value : value + 10 * Math.log10(impedance / 1000);

export const toDbPerV = (value: number, unit: SensitivityUnit, impedance: number) =>
  unit === "V" ? value : value - 10 * Math.log10(impedance / 1000);

export interface DriveRequirement {
  powerMw: number;
  vrms: number;
  currentMa: number;
}

/** Ile trzeba podac, zeby uzyskac docelowy SPL: P = 10^((SPL - S_mW)/10) mW, V = sqrt(P*Z), I = V/Z. */
export const requiredDrive = (impedance: number, sensMw: number, targetSpl: number): DriveRequirement => {
  const powerMw = Math.pow(10, (targetSpl - sensMw) / 10);
  const vrms = Math.sqrt((powerMw / 1000) * impedance);
  const currentMa = (vrms / impedance) * 1000;
  return { powerMw, vrms, currentMa };
};

/** Napiecie bez obciazenia z danych "X mW @ R Ohm": P = V^2/R. */
export const voltageFromPower = (powerMw: number, loadOhm: number) => Math.sqrt((powerMw / 1000) * loadOhm);

export interface DapResult {
  /** Napiecie na zaciskach sluchawek po dzielniku z impedancja wyjsciowa. */
  vLoad: number;
  powerMw: number;
  currentMa: number;
  maxSpl: number;
  headroomDb: number;
  /** Wspolczynnik tlumienia Z / Zout; ponizej 8 charakterystyka zaczyna zalezec od impedancji sluchawek. */
  dampingFactor: number;
}

/**
 * Zakladamy, ze wyjscie jest ograniczone napieciem (typowe dla DAP), wiec przy innej
 * impedancji niz w specyfikacji liczymy z tego samego napiecia. Impedancja wyjsciowa
 * tworzy dzielnik napiecia razem ze sluchawkami.
 */
export const dapPerformance = (
  vOpen: number,
  outputImpedance: number,
  impedance: number,
  sensMw: number,
  targetSpl: number,
): DapResult => {
  const zOut = Math.max(0, outputImpedance);
  const vLoad = vOpen * (impedance / (impedance + zOut));
  const powerMw = ((vLoad * vLoad) / impedance) * 1000;
  const maxSpl = sensMw + 10 * Math.log10(powerMw);
  return {
    vLoad,
    powerMw,
    currentMa: (vLoad / impedance) * 1000,
    maxSpl,
    headroomDb: maxSpl - targetSpl,
    dampingFactor: zOut > 0 ? impedance / zOut : Infinity,
  };
};

export type Verdict = "ok" | "edge" | "weak";

/** Progi +/-3 dB: 3 dB to dwukrotnosc mocy, czyli juz odczuwalna, ale nie dramatyczna roznica. */
export const headroomVerdict = (headroomDb: number): Verdict =>
  headroomDb >= 3 ? "ok" : headroomDb >= -3 ? "edge" : "weak";

export interface HeadphonePreset {
  label: string;
  impedance: number;
  sensitivity: number;
  unit: SensitivityUnit;
}

// Ogolne, typowe wartosci - bez nazw modeli, zeby nikt nie bral ich za pomiar konkretnej pary.
export const HEADPHONE_PRESETS: HeadphonePreset[] = [
  { label: "Czułe dokanałówki", impedance: 16, sensitivity: 110, unit: "mW" },
  { label: "Typowe dokanałówki", impedance: 32, sensitivity: 102, unit: "mW" },
  { label: "Nauszne 32 Ω", impedance: 32, sensitivity: 98, unit: "mW" },
  { label: "Planarne", impedance: 35, sensitivity: 90, unit: "mW" },
  { label: "Wysokoomowe 300 Ω", impedance: 300, sensitivity: 97, unit: "V" },
];

// ---------------------------------------------------------------- karta pamieci

export const CARD_SIZES_GB = [32, 64, 128, 256, 512, 1024];

/** Producenci kart licza GB dziesietnie (10^9 B), a system plikow zjada jeszcze troche. */
export const FS_OVERHEAD = 0.03;

export interface FormatPreset {
  id: string;
  label: string;
  kbps: number;
  note: string;
}

// Srednie dla typowej muzyki rozrywkowej; FLAC zalezy od materialu (klasyka i jazz
// kompresuja sie lepiej, glosny mastering gorzej), DSD w DSF praktycznie sie nie kompresuje.
export const FORMAT_PRESETS: FormatPreset[] = [
  { id: "flac1644", label: "FLAC 16/44,1", kbps: 900, note: "jakość CD, ~60–70% rozmiaru WAV" },
  { id: "flac2496", label: "FLAC 24/96", kbps: 2800, note: "hi-res, typowy plik ze sklepu" },
  { id: "flac24192", label: "FLAC 24/192", kbps: 5500, note: "hi-res, dużo miejsca na ultradźwięki" },
  { id: "mp3320", label: "MP3 320", kbps: 320, note: "stała przepływność" },
  { id: "aac256", label: "AAC 256", kbps: 256, note: "jak w sklepach z muzyką" },
  { id: "dsd64", label: "DSD64", kbps: 5645, note: "DSF, 2,8224 MHz × 2 kanały, bez kompresji" },
];

export interface CardCapacity {
  usableBytes: number;
  /** Jak pokaze to system, ktory liczy w GiB (2^30), choc pisze "GB". */
  shownGiB: number;
  hours: number;
  albums: number;
}

export const cardCapacity = (cardGb: number, kbps: number, albumMinutes: number): CardCapacity => {
  const usableBytes = cardGb * 1e9 * (1 - FS_OVERHEAD);
  const seconds = (usableBytes * 8) / (kbps * 1000);
  const hours = seconds / 3600;
  return {
    usableBytes,
    shownGiB: (cardGb * 1e9) / 2 ** 30,
    hours,
    albums: albumMinutes > 0 ? seconds / (albumMinutes * 60) : NaN,
  };
};

// ---------------------------------------------------------------- test sluchu

// Schodzimy od gory: gesciej (co 500 Hz) tam, gdzie zwykle wypada granica u doroslych.
export const HEARING_STEPS = [
  20000, 19000, 18000, 17500, 17000, 16500, 16000, 15500, 15000, 14500, 14000, 13000, 12000, 11000, 10000, 9000,
  8000,
];

/** Bardzo zgrubne widelki wiekowe - celowo opisowe, bez udawania diagnozy. */
export const hearingAgeNote = (freq: number | null): string => {
  if (freq === null)
    return "Nie usłyszałeś(-aś) nawet 8 kHz — najpewniej coś w torze jest za cicho albo obcina górę (głośność, słuchawki, kodek Bluetooth). Sprawdź ustawienia, zanim wyciągniesz wnioski.";
  if (freq >= 19000) return "Bardzo szeroki zakres — spotykany głównie u dzieci i nastolatków.";
  if (freq >= 17000) return "Typowo spotykane mniej więcej do 25. roku życia.";
  if (freq >= 16000) return "Typowo spotykane mniej więcej do 30.–35. roku życia.";
  if (freq >= 15000) return "Typowo spotykane mniej więcej do 40. roku życia.";
  if (freq >= 13000) return "Typowo spotykane mniej więcej w wieku 40–50 lat.";
  if (freq >= 11000) return "Typowo spotykane mniej więcej w wieku 50–60 lat.";
  return "Spotykane częściej po 60. roku życia — albo coś w torze obcina górne pasmo.";
};

// ---------------------------------------------------------------- szum rozowy

/**
 * Szum rozowy filtrem Paula Kelleta (wersja "economy" wystarcza do odsluchu).
 * Rozowy, a nie bialy, bo ma rowna energie na oktawe - brzmi naturalniej
 * i nie kluje w gorze, a przy tescie fazy niskie pasmo najlepiej pokazuje znoszenie sie kanalow.
 * Normalizujemy do szczytu 1, zeby poziom w dBFS znaczyl to samo co dla sinusa.
 */
export const fillPinkNoise = (out: Float32Array, random: () => number = Math.random) => {
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let peak = 0;
  for (let i = 0; i < out.length; i++) {
    const white = random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    const v = b0 + b1 + b2 + white * 0.1848;
    out[i] = v;
    peak = Math.max(peak, Math.abs(v));
  }
  if (peak > 0) for (let i = 0; i < out.length; i++) out[i] /= peak;
};
