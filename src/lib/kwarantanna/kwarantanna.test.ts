import { describe, expect, it } from "vitest";
import { Rng } from "./rng";
import { SpatialHash } from "./spatial-hash";
import { Pool } from "./pool";
import { BOSS_INTERVAL, Director } from "./waves";
import {
  ALL_PASSIVES,
  BASE_WEAPONS,
  EVOLUTIONS,
  MAX_LEVEL,
  PASSIVES,
  PASSIVE_SLOTS,
  WEAPONS,
  WEAPON_SLOTS,
  computeStats,
  rollOffers,
  xpForLevel,
} from "./upgrades";
import type { PassiveId, WeaponId } from "./types";

describe("Rng", () => {
  it("ten sam seed -> ta sama sekwencja, inny seed -> inna", () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const c = new Rng(43);
    const sa = Array.from({ length: 10 }, () => a.next());
    expect(Array.from({ length: 10 }, () => b.next())).toEqual(sa);
    expect(Array.from({ length: 10 }, () => c.next())).not.toEqual(sa);
  });

  it("seed 0 nie psuje generatora (zamieniany na 1)", () => {
    const r = new Rng(0);
    const vals = Array.from({ length: 5 }, () => r.next());
    expect(new Set(vals).size).toBeGreaterThan(1);
    expect(vals).toEqual(Array.from({ length: 5 }, ((r2) => () => r2.next())(new Rng(1))));
  });

  it("next in [0,1), range/int/pick w granicach", () => {
    const r = new Rng(7);
    for (let i = 0; i < 2000; i++) {
      const n = r.next();
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
      const v = r.range(5, 10);
      expect(v).toBeGreaterThanOrEqual(5);
      expect(v).toBeLessThan(10);
      const k = r.int(3, 6);
      expect(Number.isInteger(k) && k >= 3 && k <= 6).toBe(true);
      expect(["a", "b", "c"]).toContain(r.pick(["a", "b", "c"]));
    }
  });

  it("int osiaga obie krance, chance(0)/chance(1)", () => {
    const r = new Rng(1);
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(r.int(1, 3));
    expect([...seen].sort()).toEqual([1, 2, 3]);
    for (let i = 0; i < 100; i++) {
      expect(r.chance(0)).toBe(false);
      expect(r.chance(1)).toBe(true);
    }
  });
});

describe("SpatialHash", () => {
  const pts = [
    { x: 10, y: 10 },
    { x: 15, y: 12 },
    { x: 500, y: 500 },
    { x: -50, y: -50 }, // poza swiatem: ma trafic do skrajnej komorki
    { x: 9999, y: 9999 },
  ];

  it("znajduje sasiadow w promieniu i pomija dalekich", () => {
    const h = new SpatialHash(1000, 1000, 50, 16);
    h.build(pts, pts.length);
    const out = new Int32Array(16);
    const n = h.query(12, 11, 20, out);
    const found = [...out.slice(0, n)].sort();
    expect(found).toContain(0);
    expect(found).toContain(1);
    expect(found).not.toContain(2);
  });

  it("punkty poza swiatem sa przycinane do brzegowych komorek (nie gubia sie)", () => {
    const h = new SpatialHash(1000, 1000, 50, 16);
    h.build(pts, pts.length);
    const out = new Int32Array(16);
    expect([...out.slice(0, h.query(0, 0, 10, out))]).toContain(3);
    expect([...out.slice(0, h.query(1000, 1000, 10, out))]).toContain(4);
  });

  it("przebudowa czysci poprzedni stan, n=0 daje brak wynikow", () => {
    const h = new SpatialHash(1000, 1000, 50, 16);
    h.build(pts, pts.length);
    h.build(pts, 0);
    expect(h.query(10, 10, 100, new Int32Array(16))).toBe(0);
  });

  it("query nie przekracza rozmiaru bufora wyjsciowego", () => {
    const many = Array.from({ length: 50 }, () => ({ x: 5, y: 5 }));
    const h = new SpatialHash(100, 100, 10, 50);
    h.build(many, 50);
    const out = new Int32Array(8);
    expect(h.query(5, 5, 5, out)).toBe(8);
  });

  it("brak duplikatow w wyniku zapytania", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ x: i * 7, y: i * 3 }));
    const h = new SpatialHash(300, 300, 25, 30);
    h.build(many, 30);
    const out = new Int32Array(30);
    const n = h.query(100, 50, 200, out);
    const arr = [...out.slice(0, n)];
    expect(new Set(arr).size).toBe(arr.length);
    expect(n).toBe(30);
  });
});

describe("Pool", () => {
  const make = () => ({ active: false });

  it("spawn bierze niskie indeksy, pelna pula zwraca null", () => {
    const p = new Pool(3, make);
    const a = p.spawn()!;
    expect(a).toBe(p.items[0]);
    p.spawn();
    p.spawn();
    expect(p.spawn()).toBeNull();
    expect(p.activeCount).toBe(3);
    expect(p.freeCount).toBe(0);
    expect(p.check()).toBe(true);
  });

  it("release zwalnia slot, podwojny release nie psuje licznikow", () => {
    const p = new Pool(2, make);
    p.spawn();
    p.release(0);
    p.release(0);
    expect(p.activeCount).toBe(0);
    expect(p.freeCount).toBe(2);
    expect(p.check()).toBe(true);
    expect(p.spawn()).toBe(p.items[0]);
  });

  it("spawnOrRecycle przy pelnej puli nadpisuje najstarsze po kolei", () => {
    const p = new Pool(2, make);
    p.spawn();
    p.spawn();
    expect(p.spawnOrRecycle()).toBe(p.items[0]);
    expect(p.spawnOrRecycle()).toBe(p.items[1]);
    expect(p.spawnOrRecycle()).toBe(p.items[0]);
    expect(p.check()).toBe(true);
  });

  it("clear zwalnia wszystko", () => {
    const p = new Pool(4, make);
    p.spawn();
    p.spawn();
    p.clear();
    expect(p.activeCount).toBe(0);
    expect(p.freeCount).toBe(4);
    expect(p.check()).toBe(true);
  });
});

describe("Director: skalowanie", () => {
  const d = new Director();

  it("mnozniki rosna monotonicznie z czasem, spd ma sufit 1.18", () => {
    let prev = [0, 0, 0];
    for (let t = 0; t <= 1800; t += 30) {
      const cur = [d.hpMul(t), d.dmgMul(t), d.spdMul(t)];
      for (let i = 0; i < 3; i++) expect(cur[i]).toBeGreaterThanOrEqual(prev[i]);
      prev = cur;
    }
    expect(d.spdMul(0)).toBe(1);
    expect(d.spdMul(99999)).toBe(1.18);
    expect(d.hpMul(0)).toBe(1);
    expect(d.dmgMul(0)).toBe(1);
  });

  it("interwal bossa jest dodatni", () => {
    expect(BOSS_INTERVAL).toBeGreaterThan(0);
  });
});

describe("upgrades: dane", () => {
  it("kazda bron bazowa i ewolucja ma definicje z poziomami", () => {
    for (const id of BASE_WEAPONS) {
      const w = WEAPONS[id];
      expect(w, id).toBeDefined();
      expect(w.levels.length, id).toBeGreaterThanOrEqual(MAX_LEVEL);
      expect(w.levelDesc.length, id).toBeGreaterThanOrEqual(MAX_LEVEL - 1);
    }
    // ewolucje startuja od razu na swoim jedynym poziomie
    for (const e of EVOLUTIONS) expect(WEAPONS[e.result].levels.length).toBeGreaterThanOrEqual(1);
  });

  it("ewolucje odwoluja sie do istniejacych broni i pasywow", () => {
    for (const e of EVOLUTIONS) {
      expect(BASE_WEAPONS).toContain(e.base);
      if (e.needWeapon) expect(BASE_WEAPONS).toContain(e.needWeapon);
      if (e.needPassive) expect(ALL_PASSIVES).toContain(e.needPassive);
      expect(WEAPONS[e.result]).toBeDefined();
    }
  });

  it("pasywy: id zgadza sie z kluczem", () => {
    for (const [k, p] of Object.entries(PASSIVES)) expect(p.id).toBe(k);
  });

  it("xpForLevel rosnie scisle i jest dodatnie", () => {
    expect(xpForLevel(1)).toBe(5);
    let prev = 0;
    for (let l = 1; l <= 60; l++) {
      const x = xpForLevel(l);
      expect(x).toBeGreaterThan(prev);
      prev = x;
    }
  });
});

describe("computeStats", () => {
  it("bez pasywow: wartosci bazowe", () => {
    expect(computeStats(new Map())).toEqual({
      maxHpBonus: 0,
      regen: 0,
      speed: 1,
      cooldown: 1,
      area: 1,
      magnet: 1,
      crit: 0.03,
      might: 1,
    });
  });

  it("poziom 5 wszystkich pasywow: cooldown nadal dodatni", () => {
    const all = new Map<PassiveId, number>(ALL_PASSIVES.map((id) => [id, MAX_LEVEL]));
    const s = computeStats(all);
    expect(s.cooldown).toBeGreaterThan(0);
    expect(s.maxHpBonus).toBe(100);
    expect(s.crit).toBeCloseTo(0.33);
  });
});

describe("rollOffers", () => {
  it("zwraca 3 rozne karty na starcie", () => {
    const offers = rollOffers(new Rng(5), new Map(), new Map());
    expect(offers).toHaveLength(3);
    expect(new Set(offers.map((o) => `${o.kind}:${o.id}`)).size).toBe(3);
    expect(offers.every((o) => o.isNew && o.level === 1)).toBe(true);
  });

  it("jest deterministyczne dla tego samego seeda", () => {
    const a = rollOffers(new Rng(9), new Map(), new Map()).map((o) => o.id);
    const b = rollOffers(new Rng(9), new Map(), new Map()).map((o) => o.id);
    expect(a).toEqual(b);
  });

  it("pelne sloty broni: nie oferuje nowych broni, tylko ulepszenia posiadanych", () => {
    const weapons = new Map<WeaponId, number>(BASE_WEAPONS.slice(0, WEAPON_SLOTS).map((id) => [id, 1]));
    for (let seed = 1; seed < 40; seed++) {
      for (const o of rollOffers(new Rng(seed), weapons, new Map())) {
        if (o.kind === "weapon") expect(weapons.has(o.id as WeaponId)).toBe(true);
      }
    }
  });

  it("pelne sloty pasywow: nie oferuje nowych pasywow", () => {
    const passives = new Map<PassiveId, number>(ALL_PASSIVES.slice(0, PASSIVE_SLOTS).map((id) => [id, 1]));
    for (let seed = 1; seed < 40; seed++) {
      for (const o of rollOffers(new Rng(seed), new Map(), passives)) {
        if (o.kind === "passive") expect(passives.has(o.id as PassiveId)).toBe(true);
      }
    }
  });

  it("gotowa ewolucja zawsze trafia na liste jako pierwsza", () => {
    const evo = EVOLUTIONS.find((e) => e.needPassive)!;
    const weapons = new Map<WeaponId, number>([[evo.base, MAX_LEVEL]]);
    const passives = new Map<PassiveId, number>([[evo.needPassive!, MAX_LEVEL]]);
    for (let seed = 1; seed < 20; seed++) {
      const offers = rollOffers(new Rng(seed), weapons, passives);
      expect(offers[0]).toMatchObject({ kind: "evo", id: evo.result });
      expect(offers.length).toBeLessThanOrEqual(3);
    }
  });

  it("ewolucja bez spelnionych warunkow sie nie pojawia", () => {
    const evo = EVOLUTIONS[0];
    const weapons = new Map<WeaponId, number>([[evo.base, MAX_LEVEL]]);
    for (let seed = 1; seed < 20; seed++) {
      expect(rollOffers(new Rng(seed), weapons, new Map()).some((o) => o.kind === "evo")).toBe(false);
    }
  });

  it("wszystko wymaksowane -> karta pocieszenia", () => {
    const weapons = new Map<WeaponId, number>(BASE_WEAPONS.map((id) => [id, MAX_LEVEL]));
    for (const e of EVOLUTIONS) weapons.set(e.result, 1); // ewolucje juz odebrane
    const passives = new Map<PassiveId, number>(ALL_PASSIVES.map((id) => [id, MAX_LEVEL]));
    const offers = rollOffers(new Rng(1), weapons, passives);
    expect(offers).toHaveLength(1);
    expect(offers[0].kind).toBe("bonus");
  });
});
