// Logika gry "Obwod": generator plansz, obroty plytek i liczenie, ktore pola
// sa zasilone. Zero zaleznosci od Reacta, zeby dalo sie to przetestowac zwyklym
// skryptem w node (i zeby komponent strony zajmowal sie tylko rysowaniem).

// Kierunki jako bity: plytka to maska polaczen. Obrot o 90 stopni w prawo to
// wtedy zwykle przesuniecie bitowe z zawinieciem (N->E->S->W->N), bez tabel.
export const N = 1;
export const E = 2;
export const S = 4;
export const W = 8;
export const DIRS = [N, E, S, W] as const;

export type TileKind = "wire" | "battery" | "led";

export interface Puzzle {
  size: number;
  wrap: boolean;
  seed: number;
  battery: number;
  // maski polaczen w ulozeniu docelowym (rozwiazanie z generatora)
  solution: number[];
  kinds: TileKind[];
  // poczatkowe obroty (0..3, w prawo) kazdej plytki po wymieszaniu
  start: number[];
  ledCount: number;
}

export interface PowerState {
  powered: boolean[];
  // bit kierunku, z ktorego prad wplynal do plytki (0 = bateria lub brak);
  // komponent uzywa tego, zeby kreski "pradu" plynely od baterii na zewnatrz
  inDir: number[];
  litLeds: number;
}

export const SIZES = [5, 7, 9] as const;

export const mod4 = (n: number) => ((n % 4) + 4) % 4;

// mulberry32: malutki, szybki i w pelni deterministyczny - ten sam seed daje
// te sama plansze na kazdym urzadzeniu, na tym opiera sie "kod poziomu"
// i dzienna lamiglowka. Math.random tego nie zapewnia.
export const mulberry32 = (seed: number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

export const rotateMask = (mask: number, turns: number) => {
  let m = mask;
  for (let k = mod4(turns); k > 0; k--) m = ((m << 1) | (m >> 3)) & 15;
  return m;
};

export const opposite = (dir: number) => rotateMask(dir, 2);

export const degree = (mask: number) => (mask & 1) + ((mask >> 1) & 1) + ((mask >> 2) & 1) + ((mask >> 3) & 1);

// Sasiad w danym kierunku albo -1 za krawedzia. W trybie zawijania plansza jest
// torusem: wyjscie prawa krawedzia wraca lewa - stad modulo zamiast odciecia.
export const neighbor = (i: number, dir: number, size: number, wrap: boolean) => {
  const x = i % size;
  const y = (i - x) / size;
  let nx = x;
  let ny = y;
  if (dir === N) ny--;
  else if (dir === S) ny++;
  else if (dir === E) nx++;
  else nx--;
  if (wrap) {
    nx = (nx + size) % size;
    ny = (ny + size) % size;
  } else if (nx < 0 || ny < 0 || nx >= size || ny >= size) {
    return -1;
  }
  return ny * size + nx;
};

export const currentMask = (p: Puzzle, turns: readonly number[], i: number) => rotateMask(p.solution[i], turns[i]);

// BFS od baterii. Dwie plytki sa polaczone tylko wtedy, gdy obie maja sciezke
// skierowana ku sobie - pol polaczenia (sciezka w pustke) pradu nie przewodzi.
export const computePower = (p: Puzzle, turns: readonly number[]): PowerState => {
  const n = p.size * p.size;
  const powered = new Array<boolean>(n).fill(false);
  const inDir = new Array<number>(n).fill(0);
  const masks = p.solution.map((m, i) => rotateMask(m, turns[i]));
  const queue = [p.battery];
  powered[p.battery] = true;
  let litLeds = 0;
  for (let q = 0; q < queue.length; q++) {
    const cell = queue[q];
    if (p.kinds[cell] === "led") litLeds++;
    for (const d of DIRS) {
      if (!(masks[cell] & d)) continue;
      const nb = neighbor(cell, d, p.size, p.wrap);
      if (nb < 0 || powered[nb]) continue;
      const back = opposite(d);
      if (!(masks[nb] & back)) continue;
      powered[nb] = true;
      inDir[nb] = back;
      queue.push(nb);
    }
  }
  return { powered, inDir, litLeds };
};

export const isSolved = (p: Puzzle, turns: readonly number[]) => computePower(p, turns).litLeds === p.ledCount;

// Ile obrotow minimum dzieli plytke od ulozenia z rozwiazania generatora.
// Prosta i kreska maja symetrie (180 / 90 stopni), wiec liczymy do najblizszego
// rownowaznego obrotu, a kazdy krok w lewo albo w prawo kosztuje jeden ruch.
// To "wzorcowa" liczba ruchow - plansza moze miec tez inne rozwiazania.
export const parMoves = (p: Puzzle, turns: readonly number[]) => {
  let total = 0;
  p.solution.forEach((mask, i) => {
    let best = 4;
    for (let r = 0; r < 4; r++) {
      if (rotateMask(mask, r) !== mask) continue;
      // turns[i] obraca maske, wiec cel to obrot o -turns[i] + r
      const diff = mod4(r - turns[i]);
      best = Math.min(best, diff, 4 - diff);
    }
    total += best;
  });
  return total;
};

// Generator: losowe drzewo rozpinajace cala siatke, rosnace od baterii
// ("growing tree"). Mieszanka wyboru najnowszej komorki (dlugie korytarze jak
// w DFS) i losowej (rozgalezienia jak w Prim) daje sensowna liczbe LED-ow:
// czysty DFS robi waz z 2-3 liscmi, czysty Prim - las krotkich odnog.
// Drzewo = kazde pole jest uzyte i nie ma petli, wiec rozwiazanie zawsze istnieje.
export const generatePuzzle = (size: number, wrap: boolean, seed: number): Puzzle => {
  const rng = mulberry32(seed);
  const pickInt = (k: number) => Math.floor(rng() * k);
  const n = size * size;

  // bez zawijania bateria nie trafia na brzeg - z rogu drzewo wyrasta
  // jednostronnie i plansza robi sie nudna; na torusie brzegu nie ma
  const battery = wrap
    ? pickInt(n)
    : (1 + pickInt(size - 2)) * size + 1 + pickInt(size - 2);

  const solution = new Array<number>(n).fill(0);
  const visited = new Array<boolean>(n).fill(false);
  visited[battery] = true;
  const active = [battery];
  while (active.length > 0) {
    const idx = rng() < 0.6 ? active.length - 1 : pickInt(active.length);
    const cell = active[idx];
    const options = DIRS.filter((d) => {
      const nb = neighbor(cell, d, size, wrap);
      return nb >= 0 && !visited[nb];
    });
    if (options.length === 0) {
      active.splice(idx, 1);
      continue;
    }
    const d = options[pickInt(options.length)];
    const nb = neighbor(cell, d, size, wrap);
    solution[cell] |= d;
    solution[nb] |= opposite(d);
    visited[nb] = true;
    active.push(nb);
  }

  const kinds: TileKind[] = solution.map((mask, i) =>
    i === battery ? "battery" : degree(mask) === 1 ? "led" : "wire",
  );
  const ledCount = kinds.filter((k) => k === "led").length;

  const puzzle: Puzzle = { size, wrap, seed: seed >>> 0, battery, solution, kinds, start: [], ledCount };

  // Mieszanie: kazda plytka dostaje losowy obrot. Szansa, ze wyjdzie od razu
  // ulozona plansza, jest znikoma, ale sprawdzamy - start z wygrana to blad.
  let start = solution.map(() => pickInt(4));
  for (let tries = 0; tries < 20 && isSolved(puzzle, start); tries++) {
    start = solution.map(() => pickInt(4));
  }
  // ostatnia deska ratunku, deterministyczna: dokrecamy kolejne plytki
  for (let i = 0; i < n && isSolved(puzzle, start); i++) start[i] = mod4(start[i] + 1);
  puzzle.start = start;
  return puzzle;
};

// Kod poziomu: rozmiar, opcjonalne "Z" (zawijanie) i seed w base36, np. "7-1K9QZ0".
// Krotki, bez znakow, ktore trzeba escapowac, latwo podyktowac przez telefon.
export const encodeLevelCode = (size: number, wrap: boolean, seed: number) =>
  `${size}${wrap ? "Z" : ""}-${(seed >>> 0).toString(36).toUpperCase()}`;

export const parseLevelCode = (code: string): { size: number; wrap: boolean; seed: number } | null => {
  const m = code.trim().toUpperCase().match(/^(5|7|9)(Z?)-([0-9A-Z]{1,7})$/);
  if (!m) return null;
  const seed = parseInt(m[3], 36);
  if (!Number.isFinite(seed) || seed > 0xffffffff) return null;
  return { size: Number(m[1]), wrap: m[2] === "Z", seed };
};

export const randomSeed = () => Math.floor(Math.random() * 0x100000000) >>> 0;

// Lokalna data, nie UTC - inaczej dla Polski dzienna plansza zmienialaby sie
// o 1:00 albo 2:00 w nocy zamiast o polnocy.
export const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

// FNV-1a z daty: kazdy gracz tego dnia dostaje te sama plansze bez serwera.
export const dailySeed = (key: string) => {
  let h = 0x811c9dc5;
  const text = `obwod:${key}`;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
};

export const DAILY_SIZE = 7;
