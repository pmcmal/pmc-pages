// Siatka przestrzenna (spatial hash) dla wrogow.
// Przy 600 wrogach sprawdzanie kazdy-z-kazdym to 360 tys. par na krok;
// siatka ogranicza to do sasiednich komorek. Budujemy ja od zera co krok
// sortowaniem przez zliczanie - na plaskich Int32Array, bez alokacji
// i bez list w komorkach (ktore by rosly i smiecily).

export interface Positioned {
  x: number;
  y: number;
}

export class SpatialHash {
  readonly cell: number;
  readonly cols: number;
  readonly rows: number;
  private readonly counts: Int32Array;
  private readonly starts: Int32Array;
  private readonly items: Int32Array;

  constructor(worldW: number, worldH: number, cell: number, capacity: number) {
    this.cell = cell;
    this.cols = Math.ceil(worldW / cell) + 1;
    this.rows = Math.ceil(worldH / cell) + 1;
    const n = this.cols * this.rows;
    this.counts = new Int32Array(n);
    this.starts = new Int32Array(n + 1);
    this.items = new Int32Array(capacity);
  }

  private cellOf(x: number, y: number): number {
    let cx = Math.floor(x / this.cell);
    let cy = Math.floor(y / this.cell);
    if (cx < 0) cx = 0;
    else if (cx >= this.cols) cx = this.cols - 1;
    if (cy < 0) cy = 0;
    else if (cy >= this.rows) cy = this.rows - 1;
    return cy * this.cols + cx;
  }

  /** Indeksy w siatce odpowiadaja indeksom w tablicy `list` (0..n-1). */
  build(list: readonly Positioned[], n: number): void {
    const counts = this.counts;
    counts.fill(0);
    for (let i = 0; i < n; i++) counts[this.cellOf(list[i].x, list[i].y)]++;
    const starts = this.starts;
    let acc = 0;
    for (let c = 0; c < counts.length; c++) {
      starts[c] = acc;
      acc += counts[c];
    }
    starts[counts.length] = acc;
    // drugi przebieg: wpisujemy indeksy, uzywajac counts jako kursora
    counts.fill(0);
    for (let i = 0; i < n; i++) {
      const c = this.cellOf(list[i].x, list[i].y);
      this.items[starts[c] + counts[c]++] = i;
    }
  }

  /**
   * Wpisuje do `out` indeksy kandydatow z komorek nachodzacych na kwadrat
   * (x±rad, y±rad). Zwraca liczbe kandydatow - dokladny dystans sprawdza
   * wywolujacy (zna promienie obiektow).
   */
  query(x: number, y: number, rad: number, out: Int32Array): number {
    const cell = this.cell;
    let x0 = Math.floor((x - rad) / cell);
    let x1 = Math.floor((x + rad) / cell);
    let y0 = Math.floor((y - rad) / cell);
    let y1 = Math.floor((y + rad) / cell);
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 >= this.cols) x1 = this.cols - 1;
    if (y1 >= this.rows) y1 = this.rows - 1;
    let n = 0;
    const max = out.length;
    for (let cy = y0; cy <= y1; cy++) {
      const row = cy * this.cols;
      for (let cx = x0; cx <= x1; cx++) {
        const c = row + cx;
        const s = this.starts[c];
        const e = this.starts[c + 1];
        for (let k = s; k < e; k++) {
          if (n >= max) return n;
          out[n++] = this.items[k];
        }
      }
    }
    return n;
  }
}
