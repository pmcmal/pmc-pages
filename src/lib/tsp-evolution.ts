// Komiwojazer (TSP) rozwiazywany algorytmem genetycznym - czysta logika, bez Reacta.
//
// Wydzielone z komponentu, zeby dalo sie to przetestowac zwyklym node'em
// (node --experimental-strip-types) i zeby strona zajmowala sie tylko rysowaniem.
// Dlatego plik nie importuje niczego i uzywa wylacznie skladni TS, ktora da sie
// "zdjac" bez kompilatora: bez enumow, namespace'ow i parameter properties.
//
// Trasa to Int32Array z permutacja indeksow miast. Typed arrays zamiast zwyklych
// tablic, bo przy populacji 500 x 200 miast kazda generacja tworzy setki tras -
// typowane tablice sa szybsze i mniej obciazaja garbage collector.

export interface City {
  x: number;
  y: number;
  name?: string;
}

export type CrossoverKind = "ox" | "pmx" | "erx";
export type MutationKind = "swap" | "inversion";

export interface GaParams {
  populationSize: number;
  /** Prawdopodobienstwo mutacji dziecka, 0..1. */
  mutationRate: number;
  /** Ile najlepszych osobnikow przechodzi do nastepnego pokolenia bez zmian. */
  elitism: number;
  tournamentSize: number;
  crossover: CrossoverKind;
  mutation: MutationKind;
  /** Wariant memetyczny: kazde dziecko dostaje jedno przejscie 2-opt. */
  localSearch: boolean;
}

export const DEFAULT_PARAMS: GaParams = {
  populationSize: 150,
  mutationRate: 0.2,
  elitism: 2,
  tournamentSize: 4,
  crossover: "ox",
  mutation: "inversion",
  localSearch: false,
};

// Krzyzowanie nie zawsze zachodzi - czesc dzieci to kopie rodzica, ktore potem
// tylko mutuja. Klasyczna wartosc z podrecznikow; nie ma suwaka, bo przy tylu
// parametrach kolejny tylko by zaciemnial obraz.
const CROSSOVER_RATE = 0.9;

// Swiat ma stale wymiary niezaleznie od rozmiaru ekranu. Dzieki temu dlugosci
// tras sa porownywalne miedzy telefonem i monitorem, a canvas tylko skaluje obraz.
export const WORLD_W = 1000;
export const WORLD_H = 700;
const MARGIN = 40;

export type Rng = () => number;

/** Deterministyczny generator (mulberry32) - do testow i powtarzalnych przykladow. */
export const mulberry32 = (seed: number): Rng => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const randInt = (rng: Rng, n: number) => Math.floor(rng() * n);

// ------------------------------------------------------------------ odleglosci

/** Macierz odleglosci n x n w jednej plaskiej tablicy - szybszy dostep niz tablica tablic. */
export const distanceMatrix = (cities: City[]): Float64Array => {
  const n = cities.length;
  const d = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const v = Math.hypot(cities[i].x - cities[j].x, cities[i].y - cities[j].y);
      d[i * n + j] = v;
      d[j * n + i] = v;
    }
  }
  return d;
};

export const tourLength = (tour: ArrayLike<number>, dist: Float64Array, n: number): number => {
  if (tour.length < 2) return 0;
  let sum = 0;
  for (let i = 0; i < tour.length - 1; i++) sum += dist[tour[i] * n + tour[i + 1]];
  return sum + dist[tour[tour.length - 1] * n + tour[0]];
};

/** Czy trasa jest poprawna permutacja 0..n-1 - uzywane w testach. */
export const isPermutation = (tour: ArrayLike<number>, n: number): boolean => {
  if (tour.length !== n) return false;
  const seen = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const c = tour[i];
    if (c < 0 || c >= n || seen[c]) return false;
    seen[c] = 1;
  }
  return true;
};

const randomTour = (n: number, rng: Rng): Int32Array => {
  const t = new Int32Array(n);
  for (let i = 0; i < n; i++) t[i] = i;
  // Fisher-Yates - kazda permutacja rownie prawdopodobna.
  for (let i = n - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    const tmp = t[i];
    t[i] = t[j];
    t[j] = tmp;
  }
  return t;
};

const reverse = (t: Int32Array, from: number, to: number) => {
  while (from < to) {
    const tmp = t[from];
    t[from] = t[to];
    t[to] = tmp;
    from++;
    to--;
  }
};

// ------------------------------------------------------------------ krzyzowania

// Zwykle krzyzowanie jednopunktowe z algorytmow genetycznych tu nie dziala:
// sklejenie dwoch polowek permutacji daje duplikaty i brakujace miasta. Dlatego
// sa trzy operatory, ktore z definicji zwracaja poprawna permutacje.

/** OX: wycinek z rodzica A, reszta miast w kolejnosci, w jakiej wystepuja u rodzica B. */
export const orderCrossover = (a: Int32Array, b: Int32Array, rng: Rng): Int32Array => {
  const n = a.length;
  const child = new Int32Array(n);
  const used = new Uint8Array(n);
  let lo = randInt(rng, n);
  let hi = randInt(rng, n);
  if (lo > hi) [lo, hi] = [hi, lo];
  for (let i = lo; i <= hi; i++) {
    child[i] = a[i];
    used[a[i]] = 1;
  }
  // Wypelniamy od pozycji za wycinkiem, z zawinieciem - tak jak w oryginalnym
  // opisie Davisa; dzieki temu zachowuje sie wzgledna kolejnosc z rodzica B.
  let pos = (hi + 1) % n;
  for (let k = 0; k < n; k++) {
    const c = b[(hi + 1 + k) % n];
    if (used[c]) continue;
    child[pos] = c;
    pos = (pos + 1) % n;
  }
  return child;
};

/** PMX: wycinek z A, a konflikty rozwiazywane przez lancuch odwzorowan miedzy rodzicami. */
export const pmxCrossover = (a: Int32Array, b: Int32Array, rng: Rng): Int32Array => {
  const n = a.length;
  const child = new Int32Array(n).fill(-1);
  const posInB = new Int32Array(n);
  for (let i = 0; i < n; i++) posInB[b[i]] = i;
  const inChild = new Uint8Array(n);
  let lo = randInt(rng, n);
  let hi = randInt(rng, n);
  if (lo > hi) [lo, hi] = [hi, lo];
  for (let i = lo; i <= hi; i++) {
    child[i] = a[i];
    inChild[a[i]] = 1;
  }
  for (let i = lo; i <= hi; i++) {
    const gene = b[i];
    if (inChild[gene]) continue;
    // Miejsce genu z B jest zajete przez gen z A - idziemy po odwzorowaniu
    // (gen A -> jego pozycja w B) az trafimy na pozycje spoza wycinka.
    let pos = i;
    do {
      pos = posInB[a[pos]];
    } while (pos >= lo && pos <= hi);
    child[pos] = gene;
    inChild[gene] = 1;
  }
  for (let i = 0; i < n; i++) if (child[i] === -1) child[i] = b[i];
  return child;
};

/**
 * ERX: dziecko buduje sie z krawedzi wystepujacych u ktoregokolwiek rodzica.
 * Dla TSP liczy sie, ktore miasta sa sasiadami, a nie na ktorej pozycji stoja,
 * wiec ten operator najlepiej przenosi "dobre odcinki" trasy.
 */
export const edgeRecombination = (a: Int32Array, b: Int32Array, rng: Rng): Int32Array => {
  const n = a.length;
  // Kazde miasto ma najwyzej 4 sasiadow (po 2 od kazdego rodzica).
  const adj = new Int32Array(n * 4);
  const cnt = new Int32Array(n);
  const addEdge = (u: number, v: number) => {
    const base = u * 4;
    for (let k = 0; k < cnt[u]; k++) if (adj[base + k] === v) return;
    adj[base + cnt[u]++] = v;
  };
  for (const p of [a, b]) {
    for (let i = 0; i < n; i++) {
      const c = p[i];
      addEdge(c, p[(i + 1) % n]);
      addEdge(c, p[(i - 1 + n) % n]);
    }
  }
  const removeFrom = (u: number, v: number) => {
    const base = u * 4;
    for (let k = 0; k < cnt[u]; k++) {
      if (adj[base + k] === v) {
        adj[base + k] = adj[base + cnt[u] - 1];
        cnt[u]--;
        return;
      }
    }
  };
  // Lista nieodwiedzonych z indeksem pozycji - losowanie i usuwanie w O(1),
  // potrzebne gdy operator utknie w slepym zaulku.
  const unvisited = new Int32Array(n);
  const where = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    unvisited[i] = i;
    where[i] = i;
  }
  let left = n;
  const markVisited = (c: number) => {
    const p = where[c];
    const last = unvisited[left - 1];
    unvisited[p] = last;
    where[last] = p;
    left--;
  };

  const child = new Int32Array(n);
  let current = a[0];
  for (let i = 0; i < n; i++) {
    child[i] = current;
    markVisited(current);
    const base = current * 4;
    for (let k = 0; k < cnt[current]; k++) removeFrom(adj[base + k], current);
    if (left === 0) break;
    // Wybieramy sasiada z najkrotsza wlasna lista - to on najlatwiej zostalby
    // odciety od reszty, a odciecie wymusza "nowa", losowa krawedz.
    let next = -1;
    let bestCnt = 5;
    let ties = 0;
    for (let k = 0; k < cnt[current]; k++) {
      const v = adj[base + k];
      if (cnt[v] < bestCnt) {
        bestCnt = cnt[v];
        next = v;
        ties = 1;
      } else if (cnt[v] === bestCnt && rng() * ++ties < 1) {
        next = v;
      }
    }
    if (next === -1) next = unvisited[randInt(rng, left)];
    cnt[current] = 0;
    current = next;
  }
  return child;
};

const CROSSOVERS: Record<CrossoverKind, (a: Int32Array, b: Int32Array, rng: Rng) => Int32Array> = {
  ox: orderCrossover,
  pmx: pmxCrossover,
  erx: edgeRecombination,
};

// ------------------------------------------------------------------ mutacje

export const swapMutation = (t: Int32Array, rng: Rng) => {
  const i = randInt(rng, t.length);
  const j = randInt(rng, t.length);
  const tmp = t[i];
  t[i] = t[j];
  t[j] = tmp;
};

/** Odwrocenie losowego odcinka - zmienia tylko 2 krawedzie, wiec to "lagodna" mutacja dla TSP. */
export const inversionMutation = (t: Int32Array, rng: Rng) => {
  let i = randInt(rng, t.length);
  let j = randInt(rng, t.length);
  if (i > j) [i, j] = [j, i];
  reverse(t, i, j);
};

// ------------------------------------------------------------------ 2-opt

/**
 * Pelny 2-opt: dopoki istnieje para krawedzi, ktorych zamiana (odwrocenie odcinka)
 * skraca trase - zamieniaj. Wynik to lokalne optimum bez skrzyzowan krawedzi.
 * O(n^2) na przejscie, wiec uzywane tylko do heurystyki porownawczej.
 */
export const twoOpt = (tour: Int32Array, dist: Float64Array, n: number, maxPasses = 1000): Int32Array => {
  const t = Int32Array.from(tour);
  if (n < 4) return t;
  for (let pass = 0; pass < maxPasses; pass++) {
    let improved = false;
    for (let i = 0; i < n - 1; i++) {
      const a = t[i];
      const b = t[i + 1];
      const dab = dist[a * n + b];
      // j = n-1 przy i = 0 dotyka tej samej krawedzi zamykajacej petle - pomijamy.
      const jMax = i === 0 ? n - 2 : n - 1;
      for (let j = i + 2; j <= jMax; j++) {
        const c = t[j];
        const d = t[(j + 1) % n];
        const delta = dist[a * n + c] + dist[b * n + d] - dab - dist[c * n + d];
        if (delta < -1e-9) {
          reverse(t, i + 1, j);
          improved = true;
          break;
        }
      }
    }
    if (!improved) break;
  }
  return t;
};

/** K najblizszych sasiadow kazdego miasta - do szybkiego 2-opt w wariancie memetycznym. */
export const nearestNeighbors = (dist: Float64Array, n: number, k: number): Int32Array => {
  const kk = Math.min(k, n - 1);
  const out = new Int32Array(n * kk);
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    idx.length = 0;
    for (let j = 0; j < n; j++) if (j !== i) idx.push(j);
    idx.sort((p, q) => dist[i * n + p] - dist[i * n + q]);
    for (let m = 0; m < kk; m++) out[i * kk + m] = idx[m];
  }
  return out;
};

/**
 * Jedno przejscie 2-opt ograniczone do K najblizszych sasiadow, w miejscu.
 * Pelny 2-opt dla kazdego dziecka przy 200 miastach i duzej populacji zjadlby
 * cala klatke; sprawdzanie tylko krawedzi do bliskich miast daje prawie ten sam
 * zysk przy ulamku kosztu (O(n*K) zamiast O(n^2)).
 */
export const twoOptNeighborPass = (
  t: Int32Array,
  dist: Float64Array,
  n: number,
  near: Int32Array,
  k: number,
  pos: Int32Array,
) => {
  if (n < 5) return;
  for (let i = 0; i < n; i++) pos[t[i]] = i;
  for (let i = 0; i < n; i++) {
    const a = t[i];
    const ni = i + 1 === n ? 0 : i + 1;
    const b = t[ni];
    const dab = dist[a * n + b];
    for (let m = 0; m < k; m++) {
      const c = near[a * k + m];
      const dac = dist[a * n + c];
      // Sasiedzi sa posortowani: jesli nowa krawedz a-c juz jest dluzsza niz a-b,
      // zadna dalsza nie da zysku.
      if (dac >= dab) break;
      const j = pos[c];
      let lo: number;
      let hi: number;
      let delta: number;
      if (j > i + 1) {
        // Odwrocenie t[i+1..j]: nowe krawedzie (a,c) i (b,d).
        const d = t[(j + 1) % n];
        if (d === a) continue;
        delta = dac + dist[b * n + d] - dab - dist[c * n + d];
        lo = i + 1;
        hi = j;
      } else if (j < i - 1) {
        // Odwrocenie t[j+1..i]: nowe krawedzie (c,a) i (t[j+1], b).
        const e = t[j + 1];
        if (ni === 0 && j === 0) continue;
        delta = dac + dist[e * n + b] - dist[c * n + e] - dab;
        lo = j + 1;
        hi = i;
      } else {
        continue;
      }
      if (delta < -1e-9) {
        reverse(t, lo, hi);
        for (let p = lo; p <= hi; p++) pos[t[p]] = p;
        break;
      }
    }
  }
};

/**
 * Klasyczna heurystyka: najblizszy sasiad (z kazdego miasta startowego, bierzemy
 * najlepszy wynik) + pelny 2-opt. Szybka i zaskakujaco dobra - dobry punkt
 * odniesienia, zeby uczciwie ocenic algorytm genetyczny.
 */
export const nearestNeighborTwoOpt = (cities: City[]): { tour: Int32Array; length: number } => {
  const n = cities.length;
  if (n === 0) return { tour: new Int32Array(0), length: 0 };
  const dist = distanceMatrix(cities);
  const visited = new Uint8Array(n);
  let bestNN: Int32Array | null = null;
  let bestNNLen = Infinity;
  // Przy 200 miastach to 200 x O(n^2) = 8 mln operacji - kilkanascie ms, akceptowalne
  // jako jednorazowe klikniecie. Powyzej ograniczamy liczbe startow.
  const starts = Math.min(n, 200);
  for (let s = 0; s < starts; s++) {
    visited.fill(0);
    const t = new Int32Array(n);
    let cur = Math.floor((s * n) / starts);
    t[0] = cur;
    visited[cur] = 1;
    for (let i = 1; i < n; i++) {
      let best = -1;
      let bd = Infinity;
      for (let j = 0; j < n; j++) {
        if (visited[j]) continue;
        const v = dist[cur * n + j];
        if (v < bd) {
          bd = v;
          best = j;
        }
      }
      t[i] = best;
      visited[best] = 1;
      cur = best;
    }
    const len = tourLength(t, dist, n);
    if (len < bestNNLen) {
      bestNNLen = len;
      bestNN = t;
    }
  }
  const tour = twoOpt(bestNN!, dist, n);
  return { tour, length: tourLength(tour, dist, n) };
};

// ------------------------------------------------------------------ algorytm genetyczny

export interface GaHistory {
  gens: number[];
  best: number[];
  avg: number[];
}

// Wykres nie potrzebuje kazdej generacji - po przekroczeniu limitu wyrzucamy co
// drugi punkt i od tej pory zapisujemy rzadziej. Pamiec stala niezaleznie od
// tego, jak dlugo dziala symulacja.
const HISTORY_LIMIT = 600;
const NEIGHBOR_K = 8;

export class TspGA {
  cities: City[];
  n: number;
  dist: Float64Array;
  params: GaParams;
  rng: Rng;
  population: Int32Array[] = [];
  lengths: Float64Array = new Float64Array(0);
  /** Indeksy populacji posortowane od najkrotszej trasy. */
  order: Int32Array = new Int32Array(0);
  generation = 0;
  bestEver: Int32Array = new Int32Array(0);
  bestEverLength = Infinity;
  initialBestLength = Infinity;
  history: GaHistory = { gens: [], best: [], avg: [] };
  historyStride = 1;
  near: Int32Array | null = null;
  posScratch: Int32Array;

  constructor(cities: City[], params: GaParams, rng: Rng = Math.random) {
    this.cities = cities;
    this.n = cities.length;
    this.dist = distanceMatrix(cities);
    this.params = { ...params };
    this.rng = rng;
    this.posScratch = new Int32Array(this.n);
    this.reset();
  }

  /** Nowa, calkowicie losowa populacja - start ewolucji od zera. */
  reset() {
    const size = Math.max(2, this.params.populationSize);
    this.population = [];
    for (let i = 0; i < size; i++) this.population.push(randomTour(this.n, this.rng));
    this.generation = 0;
    this.history = { gens: [], best: [], avg: [] };
    this.historyStride = 1;
    this.bestEverLength = Infinity;
    this.evaluate();
    this.initialBestLength = this.bestEverLength;
  }

  setParams(params: GaParams) {
    this.params = { ...params };
    // Zmiana rozmiaru populacji w trakcie: przycinamy od najgorszych albo
    // dokladamy losowe trasy - ewolucja nie musi startowac od nowa.
    const size = Math.max(2, params.populationSize);
    if (size === this.population.length) return;
    if (size < this.population.length) {
      this.population = Array.from(this.order.subarray(0, size), (i) => this.population[i]);
    } else {
      while (this.population.length < size) this.population.push(randomTour(this.n, this.rng));
    }
    this.evaluate(false);
  }

  get bestTour(): Int32Array {
    return this.population[this.order[0]];
  }

  get bestLength(): number {
    return this.lengths[this.order[0]];
  }

  /** Kilka tras ze srodka i konca rankingu - do pokazania roznorodnosci populacji. */
  sample(count: number): Int32Array[] {
    const size = this.population.length;
    const out: Int32Array[] = [];
    for (let k = 1; k <= count; k++) {
      const rank = Math.min(size - 1, Math.floor((k * size) / (count + 1)));
      if (rank > 0) out.push(this.population[this.order[rank]]);
    }
    return out;
  }

  evaluate(record = true) {
    const size = this.population.length;
    this.lengths = new Float64Array(size);
    let sum = 0;
    for (let i = 0; i < size; i++) {
      const len = tourLength(this.population[i], this.dist, this.n);
      this.lengths[i] = len;
      sum += len;
    }
    const idx = Array.from({ length: size }, (_, i) => i);
    idx.sort((p, q) => this.lengths[p] - this.lengths[q]);
    this.order = Int32Array.from(idx);
    const best = this.lengths[this.order[0]];
    if (best < this.bestEverLength) {
      this.bestEverLength = best;
      this.bestEver = Int32Array.from(this.population[this.order[0]]);
    }
    if (record && this.generation % this.historyStride === 0) {
      this.history.gens.push(this.generation);
      this.history.best.push(best);
      this.history.avg.push(sum / size);
      if (this.history.gens.length > HISTORY_LIMIT) {
        const keep = (arr: number[]) => arr.filter((_, i) => i % 2 === 0);
        this.history = {
          gens: keep(this.history.gens),
          best: keep(this.history.best),
          avg: keep(this.history.avg),
        };
        this.historyStride *= 2;
      }
    }
  }

  /** Selekcja turniejowa: losujemy k osobnikow, wygrywa najkrotsza trasa. */
  tournament(): Int32Array {
    const size = this.population.length;
    const k = Math.max(1, Math.min(this.params.tournamentSize, size));
    let best = randInt(this.rng, size);
    for (let i = 1; i < k; i++) {
      const c = randInt(this.rng, size);
      if (this.lengths[c] < this.lengths[best]) best = c;
    }
    return this.population[best];
  }

  /** Jedno pokolenie: elita + dzieci z selekcji, krzyzowania i mutacji. */
  step() {
    if (this.n < 4) return;
    const p = this.params;
    const size = this.population.length;
    const elite = Math.max(0, Math.min(p.elitism, size - 1));
    const next: Int32Array[] = [];
    // Elita trafia dalej "po referencji" - tras w populacji nigdy nie modyfikujemy
    // w miejscu (mutacje dotycza tylko swiezo utworzonych dzieci), wiec to bezpieczne.
    for (let e = 0; e < elite; e++) next.push(this.population[this.order[e]]);

    const cross = CROSSOVERS[p.crossover];
    const mutate = p.mutation === "swap" ? swapMutation : inversionMutation;
    if (p.localSearch && !this.near) this.near = nearestNeighbors(this.dist, this.n, NEIGHBOR_K);
    const k = Math.min(NEIGHBOR_K, this.n - 1);

    while (next.length < size) {
      const a = this.tournament();
      const b = this.tournament();
      const child = this.rng() < CROSSOVER_RATE ? cross(a, b, this.rng) : Int32Array.from(a);
      if (this.rng() < p.mutationRate) mutate(child, this.rng);
      if (p.localSearch && this.near) {
        twoOptNeighborPass(child, this.dist, this.n, this.near, k, this.posScratch);
      }
      next.push(child);
    }
    this.population = next;
    this.generation++;
    this.evaluate();
  }
}

// ------------------------------------------------------------------ zestawy miast

export interface CitySet {
  cities: City[];
  /** Znane optimum (okrag, siatka) - pozwala ocenic, jak blisko jest algorytm. */
  knownOptimum?: number;
  /** Ile km to jedna jednostka swiata - tylko dla mapy Polski. */
  kmPerUnit?: number;
}

export const randomCities = (n: number, rng: Rng = Math.random): CitySet => ({
  cities: Array.from({ length: n }, () => ({
    x: MARGIN + rng() * (WORLD_W - 2 * MARGIN),
    y: MARGIN + rng() * (WORLD_H - 2 * MARGIN),
  })),
});

export const circleCities = (n: number): CitySet => {
  const r = WORLD_H / 2 - MARGIN;
  const cities = Array.from({ length: n }, (_, i) => {
    const ang = (i / n) * Math.PI * 2 - Math.PI / 2;
    return { x: WORLD_W / 2 + r * Math.cos(ang), y: WORLD_H / 2 + r * Math.sin(ang) };
  });
  // Optimum to obwod wielokata foremnego - miasta sa podane w dobrej kolejnosci,
  // ale algorytm i tak ich kolejnosci "nie widzi", bo startuje od losowych tras.
  return { cities, knownOptimum: n >= 3 ? n * 2 * r * Math.sin(Math.PI / n) : undefined };
};

export const gridCities = (n: number): CitySet => {
  const cols = Math.max(2, Math.round(Math.sqrt((n * WORLD_W) / WORLD_H)));
  const rows = Math.max(2, Math.round(n / cols));
  const s = Math.min((WORLD_W - 2 * MARGIN) / (cols - 1), (WORLD_H - 2 * MARGIN) / (rows - 1));
  const x0 = (WORLD_W - s * (cols - 1)) / 2;
  const y0 = (WORLD_H - s * (rows - 1)) / 2;
  const cities: City[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cities.push({ x: x0 + c * s, y: y0 + r * s });
  const total = cols * rows;
  // Na siatce z parzysta liczba punktow da sie obejsc wszystko krokami o dlugosci s;
  // gdy obie strony sa nieparzyste, jeden krok musi byc po przekatnej.
  const optimum = total % 2 === 0 ? total * s : (total - 1 + Math.SQRT2) * s;
  return { cities, knownOptimum: optimum };
};

// Przyblizone wspolrzedne geograficzne (stopnie). Dokladnosc do ~1 km wystarczy,
// to ilustracja, nie nawigacja.
const POLISH_CITIES: { name: string; lat: number; lon: number }[] = [
  { name: "Warszawa", lat: 52.23, lon: 21.01 },
  { name: "Kraków", lat: 50.06, lon: 19.94 },
  { name: "Łódź", lat: 51.76, lon: 19.46 },
  { name: "Wrocław", lat: 51.11, lon: 17.03 },
  { name: "Poznań", lat: 52.41, lon: 16.93 },
  { name: "Gdańsk", lat: 54.35, lon: 18.65 },
  { name: "Szczecin", lat: 53.43, lon: 14.55 },
  { name: "Bydgoszcz", lat: 53.12, lon: 18.01 },
  { name: "Lublin", lat: 51.25, lon: 22.57 },
  { name: "Białystok", lat: 53.13, lon: 23.16 },
  { name: "Katowice", lat: 50.26, lon: 19.02 },
  { name: "Olsztyn", lat: 53.78, lon: 20.49 },
  { name: "Rzeszów", lat: 50.04, lon: 22.0 },
  { name: "Kielce", lat: 50.87, lon: 20.63 },
  { name: "Toruń", lat: 53.01, lon: 18.6 },
  { name: "Opole", lat: 50.67, lon: 17.93 },
  { name: "Zielona Góra", lat: 51.94, lon: 15.51 },
  { name: "Gorzów Wlkp.", lat: 52.73, lon: 15.24 },
  { name: "Częstochowa", lat: 50.81, lon: 19.12 },
  { name: "Radom", lat: 51.4, lon: 21.15 },
  { name: "Koszalin", lat: 54.19, lon: 16.17 },
  { name: "Suwałki", lat: 54.1, lon: 22.93 },
  { name: "Zakopane", lat: 49.3, lon: 19.95 },
  { name: "Przemyśl", lat: 49.78, lon: 22.77 },
];

export const polandCities = (): CitySet => {
  // Rzut rownoodlegly ze skrotem dlugosci geograficznej o cos(52 st.) - na skali
  // jednego kraju znieksztalcenie jest pomijalne, a kod miesci sie w 5 linijkach.
  const KM_PER_DEG = 111.2;
  const cosLat = Math.cos((52 * Math.PI) / 180);
  const km = POLISH_CITIES.map((c) => ({ x: c.lon * cosLat * KM_PER_DEG, y: -c.lat * KM_PER_DEG }));
  const minX = Math.min(...km.map((p) => p.x));
  const maxX = Math.max(...km.map((p) => p.x));
  const minY = Math.min(...km.map((p) => p.y));
  const maxY = Math.max(...km.map((p) => p.y));
  // Wiekszy margines z prawej, zeby podpisy przy wschodnich miastach sie miescily.
  const unitsPerKm = Math.min((WORLD_W - 2 * MARGIN - 80) / (maxX - minX), (WORLD_H - 2 * MARGIN) / (maxY - minY));
  const offX = (WORLD_W - 80 - (maxX - minX) * unitsPerKm) / 2;
  const offY = (WORLD_H - (maxY - minY) * unitsPerKm) / 2;
  const cities = POLISH_CITIES.map((c, i) => ({
    name: c.name,
    x: offX + (km[i].x - minX) * unitsPerKm,
    y: offY + (km[i].y - minY) * unitsPerKm,
  }));
  return { cities, kmPerUnit: 1 / unitsPerKm };
};
