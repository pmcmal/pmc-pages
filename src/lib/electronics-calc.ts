// Logika kalkulatora elektronika. Czysty modul bez Reacta i DOM - wzory sa
// proste, ale bledy w nich (zly mnoznik, zaokraglenie w dol zamiast w gore)
// psuja sie po cichu, a skutkiem jest spalona dioda. Dlatego wszystko da sie
// tu sprawdzic zwyklym skryptem node bez przegladarki.

// ---------------------------------------------------------------- SI: parsowanie i formatowanie

const PREFIX: Record<string, number> = {
  p: 1e-12,
  n: 1e-9,
  u: 1e-6,
  m: 1e-3,
  R: 1,
  r: 1,
  k: 1e3,
  K: 1e3,
  M: 1e6,
  G: 1e9,
};

// Mnozenie 4.7 * 1e-9 daje 4.700000000000001e-9 - przycinamy do 12 cyfr
// znaczacych, zeby porownania z szeregami E i wyswietlanie nie lapaly smieci.
const clean = (x: number) => Number(x.toPrecision(12));

/**
 * Zamienia tekst w stylu elektronika na liczbe: "4k7", "4.7k", "4,7 kΩ", "470R",
 * "R47", "1M", "100nF", "2u2", "20mA", "1e3". Zwraca null, gdy nie da sie odczytac.
 * Wielkosc liter ma znaczenie tylko dla m (mili) / M (mega).
 */
export function parseSi(input: string): number | null {
  let s = input.trim().replace(/\s+/g, "").replace(/,/g, ".").replace(/[µμ]/g, "u");
  if (!s) return null;
  // Jednostka na koncu jest tylko ozdobnikiem - ucinamy ja raz, zanim spojrzymy
  // na przedrostek. "mA" -> "m", "kHz" -> "k", "100nF" -> "100n".
  s = s.replace(/(ohms?|om|Ω|hz|[vawfs])$/i, "");
  s = s.replace(/meg$/i, "M");
  if (!s) return null;

  // Zapis z przedrostkiem w miejscu przecinka (4k7, 2n2, 4R7) - tak sa
  // drukowane wartosci na schematach i w BOM-ach.
  let m = s.match(/^(\d+)([pnumkKMGRr])(\d+)$/);
  if (m) return clean(Number(`${m[1]}.${m[3]}`) * PREFIX[m[2]]);

  m = s.match(/^[Rr](\d+)$/);
  if (m) return clean(Number(`0.${m[1]}`));

  m = s.match(/^(-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)([pnumkKMGRr])?$/);
  if (!m) return null;
  const value = Number(m[1]) * (m[2] ? PREFIX[m[2]] : 1);
  return Number.isFinite(value) ? clean(value) : null;
}

const FORMAT_PREFIXES: [number, string][] = [
  [1e9, "G"],
  [1e6, "M"],
  [1e3, "k"],
  [1, ""],
  [1e-3, "m"],
  [1e-6, "µ"],
  [1e-9, "n"],
  [1e-12, "p"],
];

// Twarda spacja miedzy liczba a jednostka - "4,7" i "kΩ" nie rozjada sie na dwie linie.
const NBSP = "\u00a0";

/** Liczba z przecinkiem dziesietnym, bez zbednych zer na koncu. */
export function formatDecimal(value: number, maxDecimals = 2): string {
  if (!Number.isFinite(value)) return "—";
  return String(Number(value.toFixed(maxDecimals))).replace(".", ",");
}

function siParts(value: number, sig: number): { mantissa: number; prefix: string } {
  const abs = Math.abs(value);
  let idx = FORMAT_PREFIXES.findIndex(([factor]) => abs >= factor * (1 - 1e-9));
  if (idx === -1) idx = FORMAT_PREFIXES.length - 1;
  let mantissa = Number((value / FORMAT_PREFIXES[idx][0]).toPrecision(sig));
  // 999,7 zaokraglone do 3 cyfr daje 1000 - wtedy przeskakujemy o przedrostek.
  if (Math.abs(mantissa) >= 1000 && idx > 0) {
    idx--;
    mantissa = Number((value / FORMAT_PREFIXES[idx][0]).toPrecision(sig));
  }
  return { mantissa, prefix: FORMAT_PREFIXES[idx][1] };
}

/** 4700 -> "4,7 kΩ" (z twarda spacja, zeby jednostka nie uciekla do nowej linii). */
export function formatSi(value: number | null | undefined, unit = "", sig = 3): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  if (value === 0) return unit ? `0${NBSP}${unit}` : "0";
  const { mantissa, prefix } = siParts(value, sig);
  const text = String(mantissa).replace(".", ",");
  const suffix = `${prefix}${unit}`;
  return suffix ? `${text}${NBSP}${suffix}` : text;
}

/** Wersja do pola tekstowego: "4,7k", "100n" - bez spacji i jednostki, parseSi ja zrozumie. */
export function formatSiInput(value: number | null | undefined, sig = 4): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "";
  if (value === 0) return "0";
  const { mantissa, prefix } = siParts(value, sig);
  return `${String(mantissa).replace(".", ",")}${prefix === "µ" ? "u" : prefix}`;
}

export function formatPercent(fraction: number, maxDecimals = 1): string {
  return `${formatDecimal(fraction * 100, maxDecimals)}%`;
}

// ---------------------------------------------------------------- szeregi E

export type ESeries = "E12" | "E24" | "E96";

// Szeregi trzymamy jako mantysy z dekady 10..100 (E96: 100..1000), bo tak sa
// publikowane w normie IEC 60063 - latwo je porownac z tabelka.
const E12 = [10, 12, 15, 18, 22, 27, 33, 39, 47, 56, 68, 82];
const E24 = [10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75, 82, 91];
const E96 = [
  100, 102, 105, 107, 110, 113, 115, 118, 121, 124, 127, 130, 133, 137, 140, 143, 147, 150, 154, 158, 162, 165,
  169, 174, 178, 182, 187, 191, 196, 200, 205, 210, 215, 221, 226, 232, 237, 243, 249, 255, 261, 267, 274, 280,
  287, 294, 301, 309, 316, 324, 332, 340, 348, 357, 365, 374, 383, 392, 402, 412, 422, 432, 442, 453, 464, 475,
  487, 499, 511, 523, 536, 549, 562, 576, 590, 604, 619, 634, 649, 665, 681, 698, 715, 732, 750, 768, 787, 806,
  825, 845, 866, 887, 909, 931, 953, 976,
];

/** Mantysy szeregu znormalizowane do przedzialu [1, 10). */
export const E_SERIES: Record<ESeries, number[]> = {
  E12: E12.map((v) => v / 10),
  E24: E24.map((v) => v / 10),
  E96: E96.map((v) => v / 100),
};

const decadeOf = (value: number) => Math.floor(Math.log10(value) + 1e-12);

function candidatesAround(value: number, series: ESeries): number[] {
  const decade = decadeOf(value);
  const out: number[] = [];
  for (const d of [decade - 1, decade, decade + 1]) {
    for (const m of E_SERIES[series]) out.push(clean(m * 10 ** d));
  }
  return out;
}

/**
 * Najblizsza wartosc z szeregu. "nearest" liczy odleglosc w skali logarytmicznej,
 * bo szeregi E sa geometryczne - 4,7 jest tak samo "daleko" od 3,9 i 5,6 w procentach.
 * "up" przydaje sie dla rezystora do LED: wieksze R = mniejszy prad = bezpiecznie.
 */
export function nearestStandard(value: number, series: ESeries, mode: "nearest" | "up" | "down" = "nearest"): number | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  const candidates = candidatesAround(value, series);
  if (mode === "up") return Math.min(...candidates.filter((c) => c >= value * (1 - 1e-9)));
  if (mode === "down") return Math.max(...candidates.filter((c) => c <= value * (1 + 1e-9)));
  let best = candidates[0];
  for (const c of candidates) {
    if (Math.abs(Math.log(c / value)) < Math.abs(Math.log(best / value))) best = c;
  }
  return best;
}

/** Wszystkie wartosci szeregu w przedziale [lo, hi] (wlacznie). */
export function seriesValuesInRange(series: ESeries, lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let d = decadeOf(lo); d <= decadeOf(hi); d++) {
    for (const m of E_SERIES[series]) {
      const v = clean(m * 10 ** d);
      if (v >= lo * (1 - 1e-9) && v <= hi * (1 + 1e-9)) out.push(v);
    }
  }
  return out;
}

/** Czy wartosc lezy dokladnie w szeregu (z dokladnoscia do zaokraglen float). */
export function isInSeries(value: number, series: ESeries): boolean {
  const n = nearestStandard(value, series);
  return n !== null && Math.abs(n - value) <= value * 1e-9;
}

// ---------------------------------------------------------------- kod paskowy

export type BandColor =
  | "black"
  | "brown"
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "blue"
  | "violet"
  | "grey"
  | "white"
  | "gold"
  | "silver";

export interface ColorInfo {
  id: BandColor;
  name: string;
  /** Prawdziwy kolor paska - celowo poza motywem strony, bo to ma wygladac jak na rezystorze. */
  hex: string;
  /** Kolor tekstu czytelny na tle hex (do podpisow na probkach). */
  ink: string;
  digit: number | null;
  /** Wykladnik mnoznika: 10^exp. */
  exp: number | null;
  /** Tolerancja w procentach. */
  tolerance: number | null;
}

export const COLORS: ColorInfo[] = [
  { id: "black", name: "czarny", hex: "#1a1a1a", ink: "#fff", digit: 0, exp: 0, tolerance: null },
  { id: "brown", name: "brązowy", hex: "#7b4a24", ink: "#fff", digit: 1, exp: 1, tolerance: 1 },
  { id: "red", name: "czerwony", hex: "#d7261e", ink: "#fff", digit: 2, exp: 2, tolerance: 2 },
  { id: "orange", name: "pomarańczowy", hex: "#f57c00", ink: "#000", digit: 3, exp: 3, tolerance: null },
  { id: "yellow", name: "żółty", hex: "#fdd835", ink: "#000", digit: 4, exp: 4, tolerance: null },
  { id: "green", name: "zielony", hex: "#2e9d3e", ink: "#fff", digit: 5, exp: 5, tolerance: 0.5 },
  { id: "blue", name: "niebieski", hex: "#1e5fd6", ink: "#fff", digit: 6, exp: 6, tolerance: 0.25 },
  { id: "violet", name: "fioletowy", hex: "#8a3fc7", ink: "#fff", digit: 7, exp: 7, tolerance: 0.1 },
  { id: "grey", name: "szary", hex: "#8c8c8c", ink: "#000", digit: 8, exp: 8, tolerance: 0.05 },
  { id: "white", name: "biały", hex: "#f7f7f7", ink: "#000", digit: 9, exp: 9, tolerance: null },
  { id: "gold", name: "złoty", hex: "#c9a227", ink: "#000", digit: null, exp: -1, tolerance: 5 },
  { id: "silver", name: "srebrny", hex: "#b9bcc0", ink: "#000", digit: null, exp: -2, tolerance: 10 },
];

export const colorInfo = (id: BandColor): ColorInfo => COLORS.find((c) => c.id === id)!;

// Pierwsza cyfra nigdy nie jest zerem (wtedy zapisuje sie krotsza liczbe z
// mniejszym mnoznikiem), wiec czarnego nie pokazujemy w pierwszym pasku.
export const FIRST_DIGIT_COLORS = COLORS.filter((c) => c.digit !== null && c.digit > 0).map((c) => c.id);
export const DIGIT_COLORS = COLORS.filter((c) => c.digit !== null).map((c) => c.id);
export const MULTIPLIER_COLORS = COLORS.filter((c) => c.exp !== null).map((c) => c.id);
export const TOLERANCE_COLORS = COLORS.filter((c) => c.tolerance !== null).map((c) => c.id);

export type BandCount = 4 | 5;

export interface ResistorBands {
  digits: BandColor[];
  multiplier: BandColor;
  tolerance: BandColor;
}

export interface DecodedResistor {
  ohms: number;
  tolerance: number;
  min: number;
  max: number;
}

export function decodeBands(bands: ResistorBands): DecodedResistor | null {
  let significant = 0;
  for (const id of bands.digits) {
    const digit = colorInfo(id).digit;
    if (digit === null) return null;
    significant = significant * 10 + digit;
  }
  const exp = colorInfo(bands.multiplier).exp;
  const tolerance = colorInfo(bands.tolerance).tolerance;
  if (exp === null || tolerance === null) return null;
  const ohms = clean(significant * 10 ** exp);
  return {
    ohms,
    tolerance,
    min: clean(ohms * (1 - tolerance / 100)),
    max: clean(ohms * (1 + tolerance / 100)),
  };
}

export type EncodeResult =
  | { ok: true; digits: BandColor[]; multiplier: BandColor; ohms: number; exact: boolean }
  | { ok: false; error: string };

/**
 * Wartosc -> kolory cyfr i mnoznika. Gdy wartosci nie da sie zapisac dokladnie
 * (np. 4,75 kΩ na 4 paskach), zaokraglamy do liczby cyfr paska i zaznaczamy to
 * flaga exact=false - lepiej pokazac najblizszy kod niz nic.
 */
export function encodeValue(ohms: number, bandCount: BandCount): EncodeResult {
  if (!Number.isFinite(ohms) || ohms <= 0) return { ok: false, error: "Podaj wartość większą od zera." };
  const n = bandCount === 4 ? 2 : 3;
  let exp = decadeOf(ohms) - (n - 1);
  let mantissa = Math.round(ohms / 10 ** exp);
  if (mantissa >= 10 ** n) {
    mantissa = Math.round(mantissa / 10);
    exp++;
  }
  // Najmniejszy mnoznik to srebrny (x0,01), najwiekszy bialy (x10^9).
  if (exp < -2) {
    return { ok: false, error: `Za mała wartość dla ${bandCount} pasków (min. ${formatSi(10 ** (n - 1) * 0.01, "Ω")}).` };
  }
  if (exp > 9) return { ok: false, error: `Za duża wartość dla ${bandCount} pasków.` };

  const digits = String(mantissa)
    .split("")
    .map((d) => COLORS.find((c) => c.digit === Number(d))!.id);
  const multiplier = COLORS.find((c) => c.exp === exp)!.id;
  const rounded = clean(mantissa * 10 ** exp);
  return { ok: true, digits, multiplier, ohms: rounded, exact: Math.abs(rounded - ohms) <= ohms * 1e-9 };
}

// ---------------------------------------------------------------- rezystor do LED

export interface LedPreset {
  id: string;
  label: string;
  vf: number;
  /** Kolor kropki przy przycisku - prawdziwa barwa swiatla, poza motywem. */
  hex: string;
}

// Typowe Vf przy ~20 mA dla diod 3/5 mm. Zielone wystepuja w dwoch odmianach:
// stare GaP (~2,2 V, matowa zielen) i nowe InGaN (~3 V, jaskrawe) - stad dwa presety.
export const LED_PRESETS: LedPreset[] = [
  { id: "red", label: "czerwona", vf: 2.0, hex: "#e53935" },
  { id: "yellow", label: "żółta", vf: 2.1, hex: "#fbc02d" },
  { id: "green-old", label: "zielona (klasyczna)", vf: 2.2, hex: "#7cb342" },
  { id: "green-bright", label: "zielona (jasna)", vf: 3.0, hex: "#00c853" },
  { id: "blue", label: "niebieska", vf: 3.1, hex: "#2979ff" },
  { id: "white", label: "biała", vf: 3.1, hex: "#e0e0e0" },
];

/** Typowe moce rezystorow przewlekanych/SMD, w watach. */
export const RESISTOR_WATTAGES = [0.125, 0.25, 0.5, 1];

/** Najmniejsza typowa moc z 2x zapasem; null gdy nawet 1 W nie wystarcza. */
export function recommendWattage(powerW: number): number | null {
  return RESISTOR_WATTAGES.find((w) => w >= powerW * 2) ?? null;
}

export function formatWattage(w: number): string {
  if (w === 0.125) return "1/8 W";
  if (w === 0.25) return "1/4 W";
  if (w === 0.5) return "1/2 W";
  return `${formatDecimal(w)} W`;
}

export interface LedOption {
  ohms: number;
  currentA: number;
  powerW: number;
  wattage: number | null;
}

export type LedResult =
  | {
      ok: true;
      totalVf: number;
      dropV: number;
      exact: LedOption;
      e24: LedOption;
      e12: LedOption;
      /** Malo napiecia na rezystorze = prad mocno zalezy od rozrzutu Vf. */
      lowHeadroom: boolean;
    }
  | { ok: false; error: string; totalVf?: number };

export function ledResistor(supplyV: number, ledVf: number, currentA: number, count: number): LedResult {
  if (!(supplyV > 0) || !(ledVf > 0) || !(currentA > 0) || !(count >= 1)) {
    return { ok: false, error: "Uzupełnij wszystkie pola dodatnimi liczbami." };
  }
  const totalVf = clean(ledVf * count);
  if (supplyV <= totalVf) {
    return {
      ok: false,
      totalVf,
      error: `Napięcie zasilania (${formatSi(supplyV, "V")}) musi być wyższe niż suma napięć diod (${formatSi(totalVf, "V")}). Zmniejsz liczbę diod w szeregu albo podnieś zasilanie.`,
    };
  }
  const dropV = clean(supplyV - totalVf);
  const option = (ohms: number): LedOption => {
    const current = dropV / ohms;
    const power = current * current * ohms;
    return { ohms, currentA: current, powerW: power, wattage: recommendWattage(power) };
  };
  const exact = clean(dropV / currentA);
  return {
    ok: true,
    totalVf,
    dropV,
    exact: option(exact),
    e24: option(nearestStandard(exact, "E24", "up")!),
    e12: option(nearestStandard(exact, "E12", "up")!),
    lowHeadroom: dropV < 1 || dropV < supplyV * 0.15,
  };
}

// ---------------------------------------------------------------- dzielnik napiecia

export interface DividerResult {
  vout: number;
  ratio: number;
  currentA: number;
  p1: number;
  p2: number;
  /** Rezystancja wyjsciowa dzielnika (R1 || R2) - to ona "walczy" z obciazeniem. */
  rOut: number;
  voutLoaded: number | null;
}

export function dividerOutput(vin: number, r1: number, r2: number, rLoad: number | null = null): DividerResult | null {
  if (!Number.isFinite(vin) || !(r1 > 0) || !(r2 > 0)) return null;
  const total = r1 + r2;
  const current = vin / total;
  const rOut = (r1 * r2) / total;
  // Obciazenie lezy rownolegle do R2, wiec liczymy dzielnik z R2 || Robc.
  const r2Loaded = rLoad && rLoad > 0 ? (r2 * rLoad) / (r2 + rLoad) : null;
  return {
    vout: (vin * r2) / total,
    ratio: r2 / total,
    currentA: current,
    p1: current * current * r1,
    p2: current * current * r2,
    rOut,
    voutLoaded: r2Loaded === null ? null : (vin * r2Loaded) / (r1 + r2Loaded),
  };
}

export interface DividerRange {
  id: string;
  label: string;
  lo: number;
  hi: number;
}

// Zakresy po dwie dekady: w jednej dekadzie nie da sie uzyskac stosunku
// ponizej ~1:10, a dwie wystarcza do 1:100 i wciaz trzymaja prad w ryzach.
export const DIVIDER_RANGES: DividerRange[] = [
  { id: "low", label: "100 Ω – 10 kΩ", lo: 100, hi: 10e3 },
  { id: "mid", label: "1 kΩ – 100 kΩ", lo: 1e3, hi: 100e3 },
  { id: "high", label: "10 kΩ – 1 MΩ", lo: 10e3, hi: 1e6 },
];

export interface DividerPair {
  r1: number;
  r2: number;
  vout: number;
  /** Blad wzgledny Vout w procentach (ze znakiem). */
  errorPct: number;
  currentA: number;
}

export type DividerSuggestion = { ok: true; pairs: DividerPair[] } | { ok: false; error: string };

/**
 * Przeszukuje wszystkie pary z szeregu w zadanym zakresie (49 x 49 dla E24 - to
 * nic dla przegladarki) i zwraca kilka najlepszych. Pary bedace przeskalowana
 * kopia (1k/2k i 10k/20k) daja ten sam stosunek, wiec zostawiamy tylko jedna -
 * te blizsza srodka zakresu, zeby prad nie byl ani za duzy, ani za maly.
 */
export function suggestDivider(
  vin: number,
  vout: number,
  range: DividerRange,
  series: ESeries = "E24",
  count = 5,
): DividerSuggestion {
  if (!(vin > 0) || !(vout > 0)) return { ok: false, error: "Podaj dodatnie Vin i Vout." };
  if (vout >= vin) return { ok: false, error: "Dzielnik rezystancyjny może tylko obniżyć napięcie — Vout musi być mniejsze od Vin." };
  const values = seriesValuesInRange(series, range.lo, range.hi);
  const mid = Math.log(Math.sqrt(range.lo * range.hi));
  const target = vout / vin;
  const all: (DividerPair & { score: number; spread: number })[] = [];
  for (const r1 of values) {
    for (const r2 of values) {
      const ratio = r2 / (r1 + r2);
      const actual = vin * ratio;
      all.push({
        r1,
        r2,
        vout: actual,
        errorPct: ((ratio - target) / target) * 100,
        currentA: vin / (r1 + r2),
        score: Math.abs(ratio - target) / target,
        spread: Math.abs(Math.log(r1 * r2) / 2 - mid),
      });
    }
  }
  all.sort((a, b) => (Math.abs(a.score - b.score) > 1e-12 ? a.score - b.score : a.spread - b.spread));
  const seen = new Set<string>();
  const pairs: DividerPair[] = [];
  for (const p of all) {
    const key = (p.r2 / (p.r1 + p.r2)).toPrecision(10);
    if (seen.has(key)) continue;
    seen.add(key);
    pairs.push({ r1: p.r1, r2: p.r2, vout: p.vout, errorPct: p.errorPct, currentA: p.currentA });
    if (pairs.length >= count) break;
  }
  return { ok: true, pairs };
}

// ---------------------------------------------------------------- timer 555

export interface AstableResult {
  tHigh: number;
  tLow: number;
  period: number;
  freq: number;
  duty: number;
}

// Kondensator laduje sie od 1/3 do 2/3 Vcc, a to zawsze trwa ln(2)*RC
// (stad slynne 0,693). Przy ladowaniu plynie przez R1+R2, przy rozladowaniu
// tylko przez R2 - dlatego w klasycznym ukladzie wypelnienie jest > 50%.
export function astable555(r1: number, r2: number, c: number): AstableResult | null {
  if (!(r1 > 0) || !(r2 > 0) || !(c > 0)) return null;
  const tHigh = Math.LN2 * (r1 + r2) * c;
  const tLow = Math.LN2 * r2 * c;
  const period = tHigh + tLow;
  return { tHigh, tLow, period, freq: 1 / period, duty: tHigh / period };
}

export interface AstableDesign {
  r1: number;
  r2: number;
  r1Std: number;
  r2Std: number;
  actual: AstableResult;
  warnings: string[];
}

export type AstableDesignResult = ({ ok: true } & AstableDesign) | { ok: false; error: string };

export function designAstable555(freq: number, duty: number, c: number): AstableDesignResult {
  if (!(freq > 0) || !(c > 0)) return { ok: false, error: "Podaj dodatnią częstotliwość i pojemność." };
  if (!(duty > 0.5) || !(duty < 1)) {
    return {
      ok: false,
      error:
        "W klasycznym układzie wypełnienie musi być większe niż 50% (i mniejsze niż 100%). Dla ≤ 50% dodaj diodę równolegle do R2 — wtedy ładowanie idzie tylko przez R1.",
    };
  }
  const period = 1 / freq;
  const r2 = ((1 - duty) * period) / (Math.LN2 * c);
  const r1 = (duty * period) / (Math.LN2 * c) - r2;
  const r1Std = nearestStandard(r1, "E24")!;
  const r2Std = nearestStandard(r2, "E24")!;
  const warnings: string[] = [];
  // Ponizej 1 kΩ tranzystor rozladowujacy (pin 7) dostaje prawie zwarcie do Vcc
  // przez R1; powyzej ~10 MΩ prady uplywu kondensatora i wejsc zaczynaja dominowac.
  if (r1 < 1e3) warnings.push("R1 wychodzi poniżej 1 kΩ — pin 7 dostaje za duży prąd. Wybierz mniejsze C.");
  if (Math.max(r1, r2) > 10e6) warnings.push("Rezystory powyżej 10 MΩ — upływność psuje dokładność. Wybierz większe C.");
  return { ok: true, r1, r2, r1Std, r2Std, actual: astable555(r1Std, r2Std, c)!, warnings };
}

/** Tryb monostabilny: impuls trwa az C naladuje sie do 2/3 Vcc, czyli ln(3)*RC ~= 1,1*RC. */
export function monostable555(r: number, c: number): number | null {
  if (!(r > 0) || !(c > 0)) return null;
  return 1.1 * r * c;
}

// ---------------------------------------------------------------- prawo Ohma

export type OhmKey = "v" | "i" | "r" | "p";
export type OhmValues = Record<OhmKey, number>;

/**
 * Z dowolnych dwoch wielkosci liczy pozostale dwie. Wymagamy wartosci dodatnich -
 * dla ujemnych pierwiastki (R z P) nie maja sensu, a w praktyce i tak chodzi o moduly.
 */
export function solveOhm(given: Partial<OhmValues>): OhmValues | null {
  const keys = (Object.keys(given) as OhmKey[]).filter((k) => given[k] !== undefined);
  if (keys.length !== 2) return null;
  if (keys.some((k) => !(given[k]! > 0) || !Number.isFinite(given[k]!))) return null;
  const { v, i, r, p } = given;
  const has = (a: OhmKey, b: OhmKey) => keys.includes(a) && keys.includes(b);
  if (has("v", "i")) return { v: v!, i: i!, r: v! / i!, p: v! * i! };
  if (has("v", "r")) return { v: v!, i: v! / r!, r: r!, p: (v! * v!) / r! };
  if (has("v", "p")) return { v: v!, i: p! / v!, r: (v! * v!) / p!, p: p! };
  if (has("i", "r")) return { v: i! * r!, i: i!, r: r!, p: i! * i! * r! };
  if (has("i", "p")) return { v: p! / i!, i: i!, r: p! / (i! * i!), p: p! };
  return { v: Math.sqrt(p! * r!), i: Math.sqrt(p! / r!), r: r!, p: p! };
}

/**
 * Pole "prad [mA]": gola liczba to miliampery (tak sie mysli o LED-ach), ale gdy
 * ktos dopisze przedrostek lub jednostke ("20mA", "0,02A"), szanujemy to doslownie.
 */
export function parseWithDefaultFactor(input: string, factor: number): number | null {
  const value = parseSi(input);
  if (value === null) return null;
  return /[a-zµμΩ]/i.test(input) ? value : clean(value * factor);
}
