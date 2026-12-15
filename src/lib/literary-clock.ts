// Logika "Polskiego zegara literackiego" (/zegar-literacki) - bez Reacta i bez
// DOM, zeby dalo sie ja sprawdzic zwyklym skryptem w Node.
//
// Dane: public/data/zegar-literacki.json, budowane w repo zegar-literacki
// skryptem tools/export_web.py. Plik jest pobierany w przegladarce (fetch),
// a nie importowany, bo ~130 kB tekstu nie ma czego szukac w bundlu JS.
//
// Format (patrz docstring export_web.py):
//   lic: ["domena publiczna", ...]
//   src: [[autor, tytul, url, indeks_licencji], ...]
//   quotes: [{ q, hl: [start, koniec], src, partial?, ambiguous? }, ...]
//   t: { "HH:MM": [indeks_cytatu, ...] }
// Offsety hl sa w jednostkach UTF-16, czyli dokladnie tak, jak indeksuje
// String.slice w JS.

export interface RawQuote {
  q: string;
  hl: [number, number];
  src: number;
  partial?: boolean;
  ambiguous?: boolean;
}

export interface ClockData {
  v: number;
  generated: string;
  stats: { minutes: number; resolved_minutes: number; ambiguous_minutes: number; quotes: number };
  lic: string[];
  src: [string, string, string, number][];
  quotes: RawQuote[];
  t: Record<string, number[]>;
}

export interface PickedQuote {
  text: string;
  start: number;
  end: number;
  author: string;
  title: string;
  url: string;
  license: string;
  partial: boolean;
  // pora dnia nie wynika z tekstu - cytat stoi pod obiema godzinami 12-h
  ambiguous: boolean;
  // minuta, o ktora pytano, i minuta, z ktorej faktycznie jest cytat
  requestedKey: string;
  quoteKey: string;
  exact: boolean;
  // ile cytatow ma ta minuta i ktory z nich pokazujemy (do "inny cytat")
  index: number;
  count: number;
}

export const MINUTES_PER_DAY = 1440;

const pad = (n: number) => (n < 10 ? "0" : "") + n;

export const minuteKey = (minuteOfDay: number): string => {
  const m = ((Math.floor(minuteOfDay) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
};

export const minuteOfDay = (d: Date): number => d.getHours() * 60 + d.getMinutes();

// Data lokalna jako "RRRR-MM-DD" - ziarno rotacji zmienia sie o polnocy
// czasu lokalnego, nie UTC.
export const localDateKey = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// FNV-1a 32-bit: deterministyczny, szybki i wystarczajaco rozrzucony, zeby
// sasiednie minuty tego samego dnia nie startowaly od tego samego indeksu.
export const hashString = (s: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};

export const dailySeed = (dateKey: string, key: string): number => hashString(`${dateKey}|${key}`);

// Sprawdzenie ksztaltu danych z sieci. Nie walidujemy kazdego pola do konca,
// ale tyle, zeby uszkodzony albo obcy plik dal komunikat bledu zamiast
// wywalic strone na undefined[0].
export const parseClockData = (raw: unknown): ClockData => {
  const d = raw as Partial<ClockData> | null;
  if (
    !d ||
    typeof d !== "object" ||
    d.v !== 1 ||
    !Array.isArray(d.lic) ||
    !Array.isArray(d.src) ||
    !Array.isArray(d.quotes) ||
    !d.t ||
    typeof d.t !== "object"
  ) {
    throw new Error("Nieprawidłowy format danych zegara.");
  }
  for (const [key, ids] of Object.entries(d.t)) {
    if (!/^\d\d:\d\d$/.test(key) || !Array.isArray(ids)) throw new Error(`Uszkodzony wpis minuty ${key}.`);
    for (const id of ids) {
      const q = d.quotes[id];
      if (!q || typeof q.q !== "string" || !Array.isArray(q.hl) || !d.src[q.src]) {
        throw new Error(`Uszkodzony cytat dla ${key}.`);
      }
    }
  }
  return d as ClockData;
};

// Dokladna minuta, a jesli nie ma cytatu - najblizsza wczesniejsza, z
// zawinieciem przez polnoc (00:03 bez cytatu -> 23:58 poprzedniego dnia).
export const findMinute = (
  data: ClockData,
  minute: number,
): { key: string; ids: number[]; exact: boolean } | null => {
  for (let back = 0; back < MINUTES_PER_DAY; back++) {
    const key = minuteKey(minute - back);
    const ids = data.t[key];
    if (ids && ids.length) return { key, ids, exact: back === 0 };
  }
  return null;
};

// Cytat na dana minute dnia. Ten sam dzien + ta sama minuta = ten sam cytat
// (np. po odswiezeniu strony), kolejny dzien = inny. `shift` to liczba
// klikniec "inny cytat".
export const pickQuote = (
  data: ClockData,
  dateKey: string,
  minute: number,
  shift = 0,
): PickedQuote | null => {
  const found = findMinute(data, minute);
  if (!found) return null;
  const requestedKey = minuteKey(minute);
  const count = found.ids.length;
  const index = (dailySeed(dateKey, requestedKey) + shift) % count;
  const raw = data.quotes[found.ids[index]];
  const [author, title, url, li] = data.src[raw.src];
  return {
    text: raw.q,
    start: raw.hl[0],
    end: raw.hl[1],
    author,
    title,
    url,
    license: data.lic[li] ?? "",
    partial: !!raw.partial,
    ambiguous: !!raw.ambiguous,
    requestedKey,
    quoteKey: found.key,
    exact: found.exact,
    index,
    count,
  };
};

export const splitHighlight = (text: string, start: number, end: number) => {
  const s = Math.max(0, Math.min(start, text.length));
  const e = Math.max(s, Math.min(end, text.length));
  return { before: text.slice(0, s), mark: text.slice(s, e), after: text.slice(e) };
};

// Ile minut doby ma wlasny cytat (bez fallbacku), w procentach.
export const coverage = (data: ClockData) => {
  const minutes = Object.values(data.t).filter((ids) => ids.length > 0).length;
  const resolved = Object.values(data.t).filter(
    (ids) => ids.length > 0 && ids.some((id) => !data.quotes[id]?.ambiguous),
  ).length;
  return {
    minutes,
    resolved,
    percent: (minutes / MINUTES_PER_DAY) * 100,
    resolvedPercent: (resolved / MINUTES_PER_DAY) * 100,
  };
};

export const licenseLabel = (license: string): string =>
  /^domena publiczna$/i.test(license) ? "domena publiczna" : `licencja: ${license}`;

// Rozmiar kroju zalezny od dlugosci cytatu: krotki cytat moze byc duzy,
// dlugi musi sie zmiescic na telefonie bez przewijania.
export const quoteSizeClass = (len: number): "s" | "m" | "l" | "xl" =>
  len < 90 ? "s" : len < 170 ? "m" : len < 260 ? "l" : "xl";
