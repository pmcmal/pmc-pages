// Pula obiektow o stalej pojemnosci.
// Gra spawnuje setki pociskow i czastek na sekunde; tworzenie ich przez `new`
// dawaloby zauwazalne przyciecia GC na slabszych telefonach. Obiekty powstaja
// raz w konstruktorze, potem tylko przelaczamy flage `active`.

export interface Poolable {
  active: boolean;
}

export class Pool<T extends Poolable> {
  readonly items: T[];
  private readonly free: Int32Array;
  private freeTop: number;
  /** kursor recyklingu - przy pelnej puli nadpisujemy najstarsze wpisy */
  private recycle = 0;
  activeCount = 0;

  constructor(size: number, make: () => T) {
    this.items = new Array<T>(size);
    this.free = new Int32Array(size);
    for (let i = 0; i < size; i++) {
      this.items[i] = make();
      // odkladamy od konca, zeby pierwsze spawny braly niskie indeksy
      this.free[i] = size - 1 - i;
    }
    this.freeTop = size;
  }

  get size(): number {
    return this.items.length;
  }

  get freeCount(): number {
    return this.freeTop;
  }

  /** Zwraca wolny obiekt albo null, gdy pula jest pelna. */
  spawn(): T | null {
    if (this.freeTop === 0) return null;
    const o = this.items[this.free[--this.freeTop]];
    o.active = true;
    this.activeCount++;
    return o;
  }

  /**
   * Dla efektow kosmetycznych (czastki, liczby obrazen): gdy brak miejsca,
   * nadpisujemy jakis aktywny wpis zamiast gubic nowy efekt.
   */
  spawnOrRecycle(): T {
    const o = this.spawn();
    if (o) return o;
    const r = this.items[this.recycle];
    this.recycle = (this.recycle + 1) % this.items.length;
    return r;
  }

  release(index: number): void {
    const o = this.items[index];
    if (!o.active) return;
    o.active = false;
    this.free[this.freeTop++] = index;
    this.activeCount--;
  }

  clear(): void {
    for (let i = 0; i < this.items.length; i++) this.release(i);
  }

  /** Spojnosc licznikow - uzywane w testach do wykrywania wyciekow. */
  check(): boolean {
    let n = 0;
    for (let i = 0; i < this.items.length; i++) if (this.items[i].active) n++;
    return n === this.activeCount && n + this.freeTop === this.items.length;
  }
}
