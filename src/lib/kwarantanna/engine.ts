// Silnik symulacji "Kwarantanny".
// Zasady architektury:
// - zero DOM: ten modul (i wszystko, co importuje) dziala w Node, wiec da sie
//   go testowac bez przegladarki;
// - staly krok (TICK): renderer i petla RAF siedza w client.ts;
// - pule obiektow: w trakcie gry nie powstaja nowe obiekty encji;
// - React nie trzyma stanu gry - czyta snapshot() co ~100 ms.

import {
  MAX_EBULLETS,
  MAX_ENEMIES,
  MAX_FX,
  MAX_ORBS,
  MAX_PARTICLES,
  MAX_PICKUPS,
  MAX_PROJECTILES,
  MAX_TEXTS,
  MAX_TRAPS,
  ENEMY_SOFT_CAP,
  WIN_TIME,
  WORLD_H,
  WORLD_W,
} from "./types";
import type {
  Enemy,
  EnemyBullet,
  EnemyKind,
  FloatText,
  Fx,
  FxKind,
  FxOptions,
  GameEvent,
  GameEventType,
  GameMode,
  InputState,
  Obstacle,
  Orb,
  Particle,
  PassiveId,
  Pickup,
  PickupKind,
  Player,
  PlayerStats,
  Projectile,
  RunStats,
  Trap,
  UpgradeOffer,
  WeaponId,
} from "./types";
import { Rng } from "./rng";
import { Pool } from "./pool";
import { SpatialHash } from "./spatial-hash";
import { ENEMY_DEFS, initEnemy, makeEnemy, updateEnemy } from "./entities";
import { Director } from "./waves";
import { EVOLUTIONS, PASSIVES, WEAPONS, computeStats, rollOffers, xpForLevel } from "./upgrades";

const PLAYER_SPEED = 160;
const DASH_SPEED = 560;
const DASH_TIME = 0.18;
const DASH_CD = 1.6;
const HIT_IFRAMES = 0.6;
const BASE_MAGNET = 80;
const BASE_HP = 100;
const OBSTACLE_CELL = 200;
/** najwiekszy promien wroga - margines przy zapytaniach do siatki */
const MAX_ER = 44;
const MAX_EVENTS = 128;

const ICON_LABELS = [
  "Dokumenty", "Zdjęcia z wakacji", "praca_dyplomowa.doc", "Kosz", "Muzyka", "budżet_2004.xls",
  "notatki.txt", "Gry", "kopia_zapasowa.zip", "Mój dysk", "przepisy babci", "CV_final_v3.doc",
  "Pobrane", "faktury", "zadanie_domowe", "wizytówka.bmp", "Moja muzyka", "setup.exe",
];

export interface HudWeapon {
  id: WeaponId;
  name: string;
  glyph: string;
  color: string;
  level: number;
  evolved: boolean;
}

export interface HudPassive {
  id: PassiveId;
  name: string;
  glyph: string;
  color: string;
  level: number;
}

export interface HudSnapshot {
  mode: GameMode;
  hp: number;
  maxHp: number;
  xp: number;
  xpNext: number;
  level: number;
  time: number;
  kills: number;
  combo: number;
  dashReady: number;
  weapons: HudWeapon[];
  passives: HudPassive[];
  boss: { name: string; hp: number; maxHp: number } | null;
  banner: string;
  bannerKey: number;
  endless: boolean;
  enemies: number;
}

export interface GameOptions {
  seed?: number;
  fx?: Partial<FxOptions>;
  viewW?: number;
  viewH?: number;
}

const ALL_WEAPON_IDS = Object.keys(WEAPONS) as WeaponId[];

export class Game {
  readonly rng: Rng;
  /** osobny generator dla efektow - ustawienia grafiki nie zmieniaja przebiegu gry */
  readonly fxRng: Rng;
  readonly fxOpts: FxOptions;
  readonly director = new Director();

  mode: GameMode = "playing";
  time = 0;
  endless = false;
  viewW: number;
  viewH: number;

  readonly player: Player;
  stats: PlayerStats;
  readonly input: InputState = { mx: 0, my: 0, dash: false };

  readonly weapons = new Map<WeaponId, number>();
  readonly weaponOrder: WeaponId[] = [];
  private readonly cds = {} as Record<WeaponId, number>;
  readonly passives = new Map<PassiveId, number>();
  readonly passiveOrder: PassiveId[] = [];

  xp = 0;
  level = 1;
  xpNext = xpForLevel(1);
  pendingLevels = 0;
  offers: UpgradeOffer[] = [];

  kills = 0;
  combo = 0;
  comboT = 0;
  maxCombo = 0;
  bits = 0;
  bossesKilled = 0;
  readonly damage = {} as Record<WeaponId, number>;

  // --- wrogowie: gesta lista aktywnych + stos wolnych obiektow
  private readonly enemyStore: Enemy[] = [];
  private readonly enemyFree: Int32Array;
  private enemyFreeTop = 0;
  private readonly storeIndex = new Map<Enemy, number>();
  readonly enemies: Enemy[] = [];
  enemyCount = 0;
  private nextId = 1;
  private stragglerT = 0;
  boss: Enemy | null = null;

  readonly grid = new SpatialHash(WORLD_W, WORLD_H, 64, MAX_ENEMIES);
  private readonly qbuf = new Int32Array(MAX_ENEMIES);
  private readonly chainHits = new Int32Array(16);
  private readonly nearIdx = new Int32Array(8);
  private readonly nearD = new Float64Array(8);
  private readonly shieldBuf = new Float32Array(3 * 24);

  readonly projectiles: Pool<Projectile>;
  readonly ebullets: Pool<EnemyBullet>;
  readonly orbs: Pool<Orb>;
  readonly particles: Pool<Particle>;
  readonly texts: Pool<FloatText>;
  readonly traps: Pool<Trap>;
  readonly fx: Pool<Fx>;
  readonly pickups: Pool<Pickup>;
  private popupCount = 0;
  private orbMergeCursor = 0;

  readonly obstacles: Obstacle[] = [];
  private readonly obsGrid: number[][] = [];
  private readonly obsCols = Math.ceil(WORLD_W / OBSTACLE_CELL);

  // zdarzenia dla dzwieku - stala tablica, konsument zeruje eventCount
  readonly events: GameEvent[] = [];
  eventCount = 0;

  shake = 0;
  flash = 0;
  banner = "";
  bannerT = 0;
  bannerKey = 0;

  /** wspolrzedne zwracane przez pickSpawnPoint (bez alokacji krotek) */
  sx = 0;
  sy = 0;

  constructor(opts: GameOptions = {}) {
    const seed = opts.seed ?? (Date.now() & 0x7fffffff);
    this.rng = new Rng(seed);
    this.fxRng = new Rng(seed ^ 0x5bd1e995);
    this.fxOpts = { damageNumbers: true, reducedMotion: false, ...opts.fx };
    this.viewW = opts.viewW ?? 1000;
    this.viewH = opts.viewH ?? 640;

    this.player = {
      x: WORLD_W / 2, y: WORLD_H / 2, px: WORLD_W / 2, py: WORLD_H / 2, r: 12,
      hp: BASE_HP, maxHp: BASE_HP, fx: 1, fy: 0, moving: false,
      dashT: 0, dashCd: 0, dashDx: 1, dashDy: 0, iT: 1.5, hurtT: 0,
    };

    this.enemyFree = new Int32Array(MAX_ENEMIES);
    for (let i = 0; i < MAX_ENEMIES; i++) {
      const e = makeEnemy();
      this.enemyStore.push(e);
      this.storeIndex.set(e, i);
      this.enemyFree[this.enemyFreeTop++] = MAX_ENEMIES - 1 - i;
    }
    this.enemies.length = MAX_ENEMIES;
    this.enemies.fill(this.enemyStore[0]);

    this.projectiles = new Pool<Projectile>(MAX_PROJECTILES, () => ({
      active: false, kind: 0, weapon: "skaner", x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0,
      r: 5, dmg: 0, pierce: 0, life: 0, hits: new Int32Array(8), hitN: 0,
    }));
    this.ebullets = new Pool<EnemyBullet>(MAX_EBULLETS, () => ({
      active: false, kind: 0, x: 0, y: 0, vx: 0, vy: 0, r: 6, dmg: 0, life: 0, moveT: 0, age: 0,
    }));
    this.orbs = new Pool<Orb>(MAX_ORBS, () => ({ active: false, x: 0, y: 0, value: 1, magnet: false, speed: 0 }));
    this.particles = new Pool<Particle>(MAX_PARTICLES, () => ({
      active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, size: 2, color: 0,
    }));
    this.texts = new Pool<FloatText>(MAX_TEXTS, () => ({
      active: false, x: 0, y: 0, vy: 0, life: 0, text: "", crit: false, color: 0,
    }));
    this.traps = new Pool<Trap>(MAX_TRAPS, () => ({
      active: false, x: 0, y: 0, r: 0, life: 0, maxLife: 1, tick: 0, dmg: 0, weapon: "sandbox",
    }));
    this.fx = new Pool<Fx>(MAX_FX, () => ({
      active: false, kind: "ring", x: 0, y: 0, x2: 0, y2: 0, r: 0, w: 0, life: 0, maxLife: 1,
      color: 0, pts: new Float32Array(40), n: 0,
    }));
    this.pickups = new Pool<Pickup>(MAX_PICKUPS, () => ({ active: false, kind: "heal", x: 0, y: 0, life: 0 }));

    for (let i = 0; i < MAX_EVENTS; i++) this.events.push({ type: "hit", x: 0, y: 0 });
    for (const id of ALL_WEAPON_IDS) {
      this.cds[id] = 0;
      this.damage[id] = 0;
    }

    this.stats = computeStats(this.passives);
    this.generateObstacles();
    this.addWeapon("skaner");
  }

  // ------------------------------------------------------------ API zewnetrzne

  setView(w: number, h: number): void {
    this.viewW = w;
    this.viewH = h;
  }

  emit(type: GameEventType, x: number, y: number): void {
    if (this.eventCount >= MAX_EVENTS) return;
    const ev = this.events[this.eventCount++];
    ev.type = type;
    ev.x = x;
    ev.y = y;
  }

  showBanner(text: string): void {
    this.banner = text;
    this.bannerT = 3;
    this.bannerKey++;
  }

  chooseUpgrade(index: number): void {
    if (this.mode !== "levelup") return;
    const o = this.offers[index];
    if (!o) return;
    const p = this.player;
    if (o.kind === "weapon") {
      if (this.weapons.has(o.id as WeaponId)) this.weapons.set(o.id as WeaponId, o.level);
      else this.addWeapon(o.id as WeaponId);
    } else if (o.kind === "passive") {
      const id = o.id as PassiveId;
      if (!this.passives.has(id)) this.passiveOrder.push(id);
      this.passives.set(id, o.level);
      this.recomputeStats();
    } else if (o.kind === "evo") {
      const evo = EVOLUTIONS.find((e) => e.result === o.id);
      if (evo) {
        const slot = this.weaponOrder.indexOf(evo.base);
        this.weapons.delete(evo.base);
        this.weapons.set(evo.result, 1);
        if (slot >= 0) this.weaponOrder[slot] = evo.result;
        else this.weaponOrder.push(evo.result);
        this.cds[evo.result] = 0.2;
        this.emit("evolve", p.x, p.y);
        this.showBanner(`Ewolucja: ${WEAPONS[evo.result].name}`);
      }
    } else {
      p.hp = Math.min(p.maxHp, p.hp + 40);
    }
    this.pendingLevels--;
    if (this.pendingLevels > 0) {
      this.offers = rollOffers(this.rng, this.weapons, this.passives);
    } else {
      this.offers = [];
      this.mode = "playing";
      // chwila oddechu po wyborze - gracz wraca do akcji, nie do ciosu
      p.iT = Math.max(p.iT, 0.6);
    }
  }

  continueEndless(): void {
    if (this.mode !== "victory") return;
    this.endless = true;
    this.mode = "playing";
    this.player.iT = 1.5;
    this.showBanner("Tryb bez końca");
  }

  runStats(): RunStats {
    const dmg: Partial<Record<WeaponId, number>> = {};
    for (const id of ALL_WEAPON_IDS) if (this.damage[id] > 0) dmg[id] = Math.round(this.damage[id]);
    return {
      time: this.time, kills: this.kills, level: this.level, maxCombo: this.maxCombo,
      bits: this.bits, bossesKilled: this.bossesKilled, damage: dmg,
      victory: this.mode === "victory" || this.endless, endless: this.endless,
    };
  }

  snapshot(): HudSnapshot {
    const p = this.player;
    const b = this.boss && !this.boss.dead ? this.boss : null;
    return {
      mode: this.mode,
      hp: p.hp,
      maxHp: p.maxHp,
      xp: this.xp,
      xpNext: this.xpNext,
      level: this.level,
      time: this.time,
      kills: this.kills,
      combo: this.combo,
      dashReady: p.dashCd <= 0 ? 1 : 1 - p.dashCd / DASH_CD,
      weapons: this.weaponOrder.map((id) => ({
        id, name: WEAPONS[id].name, glyph: WEAPONS[id].glyph, color: WEAPONS[id].color,
        level: this.weapons.get(id) ?? 0, evolved: !!WEAPONS[id].evolved,
      })),
      passives: this.passiveOrder.map((id) => ({
        id, name: PASSIVES[id].name, glyph: PASSIVES[id].glyph, color: PASSIVES[id].color,
        level: this.passives.get(id) ?? 0,
      })),
      boss: b ? { name: b.bossLevel > 1 ? `${ENEMY_DEFS[b.kind].name} v${b.bossLevel}` : ENEMY_DEFS[b.kind].name, hp: b.hp, maxHp: b.maxHp } : null,
      banner: this.bannerT > 0 ? this.banner : "",
      bannerKey: this.bannerKey,
      endless: this.endless,
      enemies: this.enemyCount,
    };
  }

  // ------------------------------------------------------------ krok symulacji

  step(dt: number): void {
    if (this.mode !== "playing") return;
    this.time += dt;

    this.updatePlayer(dt);
    this.director.update(this, dt);

    const n0 = this.enemyCount;
    for (let i = 0; i < n0; i++) {
      const e = this.enemies[i];
      if (!e.dead) updateEnemy(this, e, dt);
    }
    this.stragglerT -= dt;
    if (this.stragglerT <= 0) {
      this.stragglerT = 0.5;
      this.relocateStragglers();
    }
    this.grid.build(this.enemies, this.enemyCount);
    this.separate();

    this.updateWeapons(dt);
    this.updateProjectiles(dt);
    this.updateTraps(dt);
    this.updateEnemyBullets(dt);
    this.contactDamage();
    this.updateOrbs(dt);
    this.updatePickups(dt);
    this.updateCosmetics(dt);

    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) this.combo = 0;
    }
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 1.8);
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 2.5);
    if (this.bannerT > 0) this.bannerT -= dt;

    this.compactEnemies();
    if (this.boss && this.boss.dead) this.boss = this.findAliveBoss();

    this.input.dash = false;

    if (this.player.hp <= 0) {
      this.player.hp = 0;
      this.mode = "dead";
      this.emit("death", this.player.x, this.player.y);
      return;
    }
    if (!this.endless && this.time >= WIN_TIME) {
      this.win();
      return;
    }
    this.checkLevelUp();
  }

  // ------------------------------------------------------------ gracz

  private updatePlayer(dt: number): void {
    const p = this.player;
    const st = this.stats;
    p.px = p.x;
    p.py = p.y;
    if (st.regen > 0 && p.hp > 0) p.hp = Math.min(p.maxHp, p.hp + st.regen * dt);
    if (p.iT > 0) p.iT -= dt;
    if (p.hurtT > 0) p.hurtT -= dt;
    if (p.dashCd > 0) p.dashCd -= dt;

    let mx = this.input.mx;
    let my = this.input.my;
    const len = Math.sqrt(mx * mx + my * my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    p.moving = len > 0.08;
    if (p.moving) {
      p.fx = mx / Math.max(len, 1e-6);
      p.fy = my / Math.max(len, 1e-6);
      if (len <= 1) {
        // kierunek patrzenia zawsze jednostkowy, nawet przy lekkim wychyleniu drazka
        const l2 = Math.sqrt(p.fx * p.fx + p.fy * p.fy) || 1;
        p.fx /= l2;
        p.fy /= l2;
      }
    }

    if (this.input.dash && p.dashCd <= 0) {
      p.dashT = DASH_TIME;
      p.dashCd = DASH_CD;
      p.dashDx = p.fx;
      p.dashDy = p.fy;
      p.iT = Math.max(p.iT, 0.32);
      this.emit("dash", p.x, p.y);
      this.burst(p.x, p.y, 0x7dd3fc, 8, 160);
    }

    let vx: number;
    let vy: number;
    if (p.dashT > 0) {
      p.dashT -= dt;
      vx = p.dashDx * DASH_SPEED;
      vy = p.dashDy * DASH_SPEED;
      if (!this.fxOpts.reducedMotion) this.particle(p.x, p.y, 0, 0, 0.25, 4, 0x38bdf8);
    } else {
      const sp = PLAYER_SPEED * st.speed;
      vx = mx * sp;
      vy = my * sp;
    }
    p.x += vx * dt;
    p.y += vy * dt;
    if (p.x < p.r) p.x = p.r;
    else if (p.x > WORLD_W - p.r) p.x = WORLD_W - p.r;
    if (p.y < p.r) p.y = p.r;
    else if (p.y > WORLD_H - p.r) p.y = WORLD_H - p.r;
    this.pushOutOfObstacles(p, p.r);
  }

  private hurtPlayer(amount: number, x: number, y: number): void {
    const p = this.player;
    if (p.iT > 0 || this.mode !== "playing") return;
    p.hp -= amount;
    p.iT = HIT_IFRAMES;
    p.hurtT = 0.3;
    this.shake = Math.min(1, this.shake + 0.35);
    this.emit("hurt", x, y);
    this.burst(p.x, p.y, 0xef4444, 6, 140);
  }

  private recomputeStats(): void {
    const p = this.player;
    const oldMax = p.maxHp;
    this.stats = computeStats(this.passives);
    p.maxHp = BASE_HP + this.stats.maxHpBonus;
    if (p.maxHp > oldMax) p.hp += p.maxHp - oldMax;
  }

  private addWeapon(id: WeaponId): void {
    this.weapons.set(id, 1);
    this.weaponOrder.push(id);
    this.cds[id] = 0.3;
  }

  private checkLevelUp(): void {
    while (this.xp >= this.xpNext) {
      this.xp -= this.xpNext;
      this.level++;
      this.xpNext = xpForLevel(this.level);
      this.pendingLevels++;
    }
    if (this.pendingLevels > 0 && this.mode === "playing") {
      this.mode = "levelup";
      this.offers = rollOffers(this.rng, this.weapons, this.passives);
      this.emit("levelup", this.player.x, this.player.y);
      this.spawnFx("ring", this.player.x, this.player.y, 0, 0, 120, 0, 0.6, 0x7ee04a);
      this.flash = 0.6;
    }
  }

  private win(): void {
    this.mode = "victory";
    this.emit("victory", this.player.x, this.player.y);
    // "system wyczyszczony": wszyscy zarazeni znikaja z efektem, bez lupu
    for (let i = 0; i < this.enemyCount; i++) {
      const e = this.enemies[i];
      if (e.dead) continue;
      e.dead = true;
      this.burst(e.x, e.y, ENEMY_DEFS[e.kind].color, 2, 120);
    }
    this.ebullets.clear();
    this.popupCount = 0;
    this.compactEnemies();
    this.boss = null;
  }

  // ------------------------------------------------------------ wrogowie

  spawnEnemy(kind: EnemyKind, x: number, y: number): Enemy | null {
    if (this.enemyFreeTop === 0) return null;
    // twardy limit dla wszystkich zrodel (fale skryptowe, przywolania bossa,
    // rozpad trojana) - bossy maja zapas ponad limitem
    const boss = kind === "botnet" || kind === "zeroday";
    if (!boss && this.enemyCount >= ENEMY_SOFT_CAP + 40) return null;
    const e = this.enemyStore[this.enemyFree[--this.enemyFreeTop]];
    const t = this.time;
    const d = this.director;
    const cx = Math.max(20, Math.min(WORLD_W - 20, x));
    const cy = Math.max(20, Math.min(WORLD_H - 20, y));
    initEnemy(e, kind, cx, cy, this.nextId++, this.rng.next(), d.hpMul(t), d.dmgMul(t), d.spdMul(t));
    this.enemies[this.enemyCount++] = e;
    return e;
  }

  spawnBoss(kind: EnemyKind, index: number): void {
    this.pickSpawnPoint();
    const e = this.spawnEnemy(kind, this.sx, this.sy);
    if (!e) return;
    const lvl = Math.floor(index / 2) + 1;
    e.bossLevel = lvl;
    // HP bossa skaluje sie z numerem bossa, nie z mnoznikiem fali - fala
    // rosnie kwadratowo i robilaby z pozniejszych bossow gabki na pociski
    const hp = ENEMY_DEFS[kind].hp * (1 + index * 0.6) * (this.endless ? 1.5 : 1);
    e.hp = e.maxHp = hp;
    e.dmg = ENEMY_DEFS[kind].dmg * (1 + index * 0.15);
    e.stateT = 3;
    e.t2 = 2;
    this.boss = e;
    this.showBanner(`Wykryto: ${ENEMY_DEFS[kind].name}${lvl > 1 ? ` v${lvl}` : ""}`);
    this.emit("boss", e.x, e.y);
    this.shake = Math.min(1, this.shake + 0.5);
  }

  /**
   * Wrogowie, ktorzy zostali daleko w tyle, wracaja tuz za krawedz ekranu.
   * Swiat jest duzy, a gracz w ruchu zostawia za soba "ogon" wrogow, ktorzy
   * tylko zjadaliby limit i nigdy nie wrocili do akcji.
   */
  private relocateStragglers(): void {
    const p = this.player;
    const lim = Math.max(this.viewW, this.viewH) * 1.15;
    const lim2 = lim * lim;
    for (let i = 0; i < this.enemyCount; i++) {
      const e = this.enemies[i];
      if (e.dead || e.boss) continue;
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      if (dx * dx + dy * dy < lim2) continue;
      this.pickSpawnPoint();
      e.x = e.px = this.sx;
      e.y = e.py = this.sy;
      e.kx = e.ky = 0;
    }
  }

  private findAliveBoss(): Enemy | null {
    for (let i = 0; i < this.enemyCount; i++) if (this.enemies[i].boss && !this.enemies[i].dead) return this.enemies[i];
    return null;
  }

  /** Losowy punkt tuz za krawedzia widoku (wynik w this.sx/this.sy). */
  pickSpawnPoint(): void {
    const p = this.player;
    const hw = this.viewW / 2 + 50;
    const hh = this.viewH / 2 + 50;
    for (let tries = 0; tries < 4; tries++) {
      const per = 4 * (hw + hh);
      let r = this.rng.next() * per;
      let x: number;
      let y: number;
      if (r < 2 * hw) {
        x = p.x - hw + r;
        y = p.y - hh;
      } else if ((r -= 2 * hw) < 2 * hw) {
        x = p.x - hw + r;
        y = p.y + hh;
      } else if ((r -= 2 * hw) < 2 * hh) {
        x = p.x - hw;
        y = p.y - hh + r;
      } else {
        r -= 2 * hh;
        x = p.x + hw;
        y = p.y - hh + r;
      }
      this.sx = x;
      this.sy = y;
      // przy krawedzi swiata losujemy jeszcze raz, zeby nie spawnowac na
      // scianie, ktora gracz widzi
      if (x > 20 && x < WORLD_W - 20 && y > 20 && y < WORLD_H - 20) return;
    }
    this.sx = Math.max(20, Math.min(WORLD_W - 20, this.sx));
    this.sy = Math.max(20, Math.min(WORLD_H - 20, this.sy));
  }

  /** Rozpychanie wrogow i odpychanie od ikon pulpitu. */
  private separate(): void {
    const n = this.enemyCount;
    const list = this.enemies;
    const q = this.qbuf;
    for (let i = 0; i < n; i++) {
      const a = list[i];
      if (a.dead) continue;
      const cnt = this.grid.query(a.x, a.y, a.r + 12, q);
      let checked = 0;
      for (let k = 0; k < cnt && checked < 10; k++) {
        const j = q[k];
        if (j <= i) continue;
        const b = list[j];
        if (b.dead) continue;
        checked++;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const rr = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        // lzejszy wrog ustepuje ciezszemu - boss przepycha sie przez roj
        const overlap = rr - d;
        const ux = dx / d;
        const uy = dy / d;
        const wa = b.mass / (a.mass + b.mass);
        const wb = 1 - wa;
        a.x -= ux * overlap * wa;
        a.y -= uy * overlap * wa;
        b.x += ux * overlap * wb;
        b.y += uy * overlap * wb;
      }
      if (!a.boss) this.pushOutOfObstacles(a, a.r);
    }
  }

  private pushOutOfObstacles(o: { x: number; y: number }, r: number): void {
    const cx = Math.floor(o.x / OBSTACLE_CELL);
    const cy = Math.floor(o.y / OBSTACLE_CELL);
    if (cx < 0 || cy < 0 || cx >= this.obsCols || cy >= this.obsCols) return;
    const cell = this.obsGrid[cy * this.obsCols + cx];
    for (let k = 0; k < cell.length; k++) {
      const ob = this.obstacles[cell[k]];
      const dx = o.x - ob.x;
      const dy = o.y - ob.y;
      const rr = ob.r + r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr) continue;
      const d = Math.sqrt(d2) || 0.01;
      o.x = ob.x + (dx / d) * rr;
      o.y = ob.y + (dy / d) * rr;
    }
  }

  private compactEnemies(): void {
    let w = 0;
    const list = this.enemies;
    for (let i = 0; i < this.enemyCount; i++) {
      const e = list[i];
      if (e.dead) {
        this.enemyFree[this.enemyFreeTop++] = this.storeIndex.get(e) as number;
      } else {
        list[w++] = e;
      }
    }
    this.enemyCount = w;
  }

  private targetable(e: Enemy): boolean {
    return !e.dead && (e.kind !== "rootkit" || e.vis > 0.5);
  }

  /**
   * K najblizszych celow w promieniu (indeksy do this.enemies w nearIdx).
   * Proste wstawianie do posortowanej tablicy - k <= 8, wiec szybsze niz sort.
   */
  private findNearest(x: number, y: number, maxR: number, k: number): number {
    const q = this.qbuf;
    const cnt = this.grid.query(x, y, maxR, q);
    let found = 0;
    const maxR2 = maxR * maxR;
    for (let c = 0; c < cnt; c++) {
      const e = this.enemies[q[c]];
      if (!this.targetable(e)) continue;
      const dx = e.x - x;
      const dy = e.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 > maxR2) continue;
      if (found === k && d2 >= this.nearD[k - 1]) continue;
      let pos = found < k ? found++ : k - 1;
      while (pos > 0 && this.nearD[pos - 1] > d2) {
        this.nearD[pos] = this.nearD[pos - 1];
        this.nearIdx[pos] = this.nearIdx[pos - 1];
        pos--;
      }
      this.nearD[pos] = d2;
      this.nearIdx[pos] = q[c];
    }
    return found;
  }

  damageEnemy(e: Enemy, amount: number, weapon: WeaponId, kx: number, ky: number, kb: number, forceCrit = false): void {
    if (e.dead) return;
    const crit = forceCrit || this.rng.next() < this.stats.crit;
    const dmg = amount * this.stats.might * (crit ? 2 : 1);
    e.hp -= dmg;
    e.flash = 0.08;
    this.damage[weapon] += Math.min(dmg, e.hp + dmg);
    if (kb > 0) {
      const k = kb / e.mass;
      e.kx += kx * k;
      e.ky += ky * k;
    }
    if (this.fxOpts.damageNumbers) this.floatText(e.x, e.y - e.r, dmg, crit);
    this.emit("hit", e.x, e.y);
    if (e.hp <= 0) this.killEnemy(e);
  }

  private killEnemy(e: Enemy, drop = true): void {
    e.dead = true;
    this.kills++;
    this.combo++;
    this.comboT = 2.2;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    const def = ENEMY_DEFS[e.kind];
    this.burst(e.x, e.y, def.color, e.boss ? 40 : 6, e.boss ? 320 : 150);
    this.emit(e.boss ? "bossdie" : "kill", e.x, e.y);
    if (!drop) return;

    if (e.boss) {
      this.bossesKilled++;
      this.shake = 1;
      this.flash = 1;
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        this.spawnOrb(e.x + Math.cos(a) * 40, e.y + Math.sin(a) * 40, Math.ceil(e.xp / 8));
      }
      this.spawnPickup("heal", e.x - 20, e.y);
      this.spawnPickup("magnet", e.x + 20, e.y);
      this.showBanner("Zagrożenie usunięte");
      return;
    }

    this.spawnOrb(e.x, e.y, e.xp);
    if (e.kind === "trojan") {
      // trojan po smierci wypuszcza ladunek - trzy male trojaniki
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + this.rng.next();
        this.spawnEnemy("trojanik", e.x + Math.cos(a) * 14, e.y + Math.sin(a) * 14);
      }
    }
    const r = this.rng.next();
    if (r < 0.006) this.spawnPickup("heal", e.x, e.y);
    else if (r < 0.0085) this.spawnPickup("magnet", e.x, e.y);
    else if (r < 0.01) this.spawnPickup("nuke", e.x, e.y);
  }

  // ------------------------------------------------------------ bronie

  private updateWeapons(dt: number): void {
    const order = this.weaponOrder;
    for (let i = 0; i < order.length; i++) {
      const id = order[i];
      const lv = this.weapons.get(id) ?? 1;
      const L = WEAPONS[id].levels[lv - 1];
      if (id === "firewall" || id === "dmz") {
        this.updateShields(id, L.dmg, L.cd, L.dur);
        continue;
      }
      this.cds[id] -= dt;
      if (this.cds[id] > 0) continue;
      let fired = true;
      switch (id) {
        case "skaner":
        case "heur":
          fired = this.fireScanner(id, L.dmg, L.count, L.range, L.extra);
          break;
        case "kwarantanna":
          this.firePulse(L.dmg, L.range, L.extra, L.dur);
          break;
        case "latka":
          this.fireBeams(L.dmg, L.count, L.range, L.extra);
          break;
        case "sandbox":
          this.fireTraps(L.dmg, L.count, L.range, L.dur);
          break;
        case "defrag":
          fired = this.fireChain(L.dmg, L.count, L.range, L.extra);
          break;
      }
      // bez celu probujemy znowu za chwile, zamiast tracic caly cooldown
      this.cds[id] = fired ? L.cd * this.stats.cooldown : 0.15;
    }
  }

  private fireScanner(id: WeaponId, dmg: number, count: number, speed: number, pierce: number): boolean {
    const p = this.player;
    const found = this.findNearest(p.x, p.y, 520, Math.min(count, 8));
    if (found === 0) return false;
    for (let i = 0; i < count; i++) {
      const t = this.enemies[this.nearIdx[i % found]];
      let dx = t.x - p.x;
      let dy = t.y - p.y;
      const d = Math.sqrt(dx * dx + dy * dy) || 1;
      dx /= d;
      dy /= d;
      // gdy pociskow jest wiecej niz celow, rozstawiamy je wachlarzem
      if (i >= found) {
        const a = Math.atan2(dy, dx) + (i - found + 1) * 0.18 * (i % 2 ? 1 : -1);
        dx = Math.cos(a);
        dy = Math.sin(a);
      }
      const b = this.projectiles.spawn();
      if (!b) break;
      b.kind = id === "heur" ? 1 : 0;
      b.weapon = id;
      b.x = b.px = p.x;
      b.y = b.py = p.y;
      b.vx = dx * speed;
      b.vy = dy * speed;
      b.r = id === "heur" ? 6 : 5;
      b.dmg = dmg;
      b.pierce = pierce;
      b.life = 1.4;
      b.hitN = 0;
    }
    this.emit("shoot", p.x, p.y);
    return true;
  }

  /**
   * Wpisuje do `out` trojki (x, y, r) tarcz jednej broni. Ta sama funkcja
   * liczy trafienia i rysowanie, wiec tarcza na ekranie jest dokladnie tam,
   * gdzie zadaje obrazenia.
   */
  private writeShields(id: WeaponId, out: Float32Array, n: number): number {
    const p = this.player;
    const L = WEAPONS[id].levels[(this.weapons.get(id) ?? 1) - 1];
    const area = this.stats.area;
    const rings = id === "dmz" ? 2 : 1;
    const sr = 13 * area;
    for (let ring = 0; ring < rings; ring++) {
      const R = (L.range + ring * 52) * area;
      const base = this.time * L.extra * (ring === 0 ? 1 : -1);
      for (let k = 0; k < L.count && n * 3 + 2 < out.length; k++) {
        const a = base + (k / L.count) * Math.PI * 2;
        out[n * 3] = p.x + Math.cos(a) * R;
        out[n * 3 + 1] = p.y + Math.sin(a) * R;
        out[n * 3 + 2] = sr;
        n++;
      }
    }
    return n;
  }

  /** Geometria wszystkich tarcz dla renderera; zwraca liczbe tarcz. */
  shieldGeometry(out: Float32Array): number {
    let n = 0;
    for (const id of this.weaponOrder) if (id === "firewall" || id === "dmz") n = this.writeShields(id, out, n);
    return n;
  }

  private updateShields(id: WeaponId, dmg: number, hitCd: number, slow: number): void {
    const p = this.player;
    const buf = this.shieldBuf;
    const n = this.writeShields(id, buf, 0);
    for (let k = 0; k < n; k++) {
      const sx = buf[k * 3];
      const sy = buf[k * 3 + 1];
      const sr = buf[k * 3 + 2];
      const cnt = this.grid.query(sx, sy, sr + MAX_ER, this.qbuf);
      for (let c = 0; c < cnt; c++) {
        const e = this.enemies[this.qbuf[c]];
        if (e.dead || e.fwCd > 0) continue;
        const dx = e.x - sx;
        const dy = e.y - sy;
        const rr = e.r + sr;
        if (dx * dx + dy * dy > rr * rr) continue;
        e.fwCd = hitCd;
        let ox = e.x - p.x;
        let oy = e.y - p.y;
        const od = Math.sqrt(ox * ox + oy * oy) || 1;
        ox /= od;
        oy /= od;
        if (slow > 0) {
          e.slowT = slow;
          e.slowF = Math.min(e.slowF, 0.5);
        }
        this.damageEnemy(e, dmg, id, ox, oy, id === "dmz" ? 260 : 140);
      }
      if (this.popupCount > 0) this.closePopupsNear(sx, sy, sr);
    }
  }

  private firePulse(dmg: number, radius: number, slow: number, dur: number): void {
    const p = this.player;
    const R = radius * this.stats.area;
    const cnt = this.grid.query(p.x, p.y, R + MAX_ER, this.qbuf);
    for (let c = 0; c < cnt; c++) {
      const e = this.enemies[this.qbuf[c]];
      if (e.dead) continue;
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      const rr = R + e.r;
      const d2 = dx * dx + dy * dy;
      if (d2 > rr * rr) continue;
      e.slowT = dur;
      e.slowF = Math.min(e.slowF, 1 - slow);
      const d = Math.sqrt(d2) || 1;
      this.damageEnemy(e, dmg, "kwarantanna", dx / d, dy / d, 90);
    }
    if (this.popupCount > 0) this.closePopupsNear(p.x, p.y, R);
    this.spawnFx("pulse", p.x, p.y, 0, 0, R, 0, 0.45, 0xfacc15);
    this.emit("pulse", p.x, p.y);
  }

  private fireBeams(dmg: number, count: number, len: number, width: number): void {
    const p = this.player;
    const L = len * this.stats.area;
    const W = width * this.stats.area;
    for (let b = 0; b < count; b++) {
      // 1 = przod, 2 = przod+tyl, 4 = krzyz
      let dx = p.fx;
      let dy = p.fy;
      if (b === 1) {
        dx = -dx;
        dy = -dy;
      } else if (b === 2) {
        dx = -p.fy;
        dy = p.fx;
      } else if (b === 3) {
        dx = p.fy;
        dy = -p.fx;
      }
      const x2 = p.x + dx * L;
      const y2 = p.y + dy * L;
      const mx = (p.x + x2) / 2;
      const my = (p.y + y2) / 2;
      const cnt = this.grid.query(mx, my, L / 2 + W + MAX_ER, this.qbuf);
      for (let c = 0; c < cnt; c++) {
        const e = this.enemies[this.qbuf[c]];
        if (e.dead) continue;
        // dystans punktu od odcinka
        const ex = e.x - p.x;
        const ey = e.y - p.y;
        let t = ex * dx + ey * dy;
        if (t < 0 || t > L + e.r) continue;
        if (t > L) t = L;
        const cx = ex - dx * t;
        const cy = ey - dy * t;
        const lim = e.r + W / 2;
        if (cx * cx + cy * cy > lim * lim) continue;
        this.damageEnemy(e, dmg, "latka", dx, dy, 120);
      }
      if (this.popupCount > 0) this.closePopupsOnSegment(p.x, p.y, dx, dy, L, W);
      this.spawnFx("beam", p.x, p.y, x2, y2, 0, W, 0.28, 0x4ade80);
    }
    this.emit("beam", p.x, p.y);
  }

  private fireTraps(dmg: number, count: number, radius: number, dur: number): void {
    const p = this.player;
    const R = radius * this.stats.area;
    const cnt = this.grid.query(p.x, p.y, 280, this.qbuf);
    for (let i = 0; i < count; i++) {
      const t = this.traps.spawn();
      if (!t) break;
      // celujemy w losowego wroga w poblizu - pulapka na pustym polu to strata
      let x = p.x + this.rng.range(-90, 90);
      let y = p.y + this.rng.range(-90, 90);
      if (cnt > 0) {
        const e = this.enemies[this.qbuf[this.rng.int(0, cnt - 1)]];
        if (!e.dead) {
          x = e.x;
          y = e.y;
        }
      }
      t.x = x;
      t.y = y;
      t.r = R;
      t.life = t.maxLife = dur;
      t.tick = 0.1;
      t.dmg = dmg;
      t.weapon = "sandbox";
    }
    this.emit("trap", p.x, p.y);
  }

  private fireChain(dmg: number, count: number, range: number, jump: number): boolean {
    const p = this.player;
    if (this.findNearest(p.x, p.y, range, 1) === 0) return false;
    const fx = this.fx.spawnOrRecycle();
    fx.active = true;
    fx.kind = "chain";
    fx.life = fx.maxLife = 0.3;
    fx.color = 0xa5b4fc;
    fx.pts[0] = p.x;
    fx.pts[1] = p.y;
    fx.n = 1;
    let cur = this.enemies[this.nearIdx[0]];
    let hitN = 0;
    const J = jump * this.stats.area;
    for (let h = 0; h < count && cur; h++) {
      this.chainHits[hitN++] = cur.id;
      if (fx.n < 20) {
        fx.pts[fx.n * 2] = cur.x;
        fx.pts[fx.n * 2 + 1] = cur.y;
        fx.n++;
      }
      const cx = cur.x;
      const cy = cur.y;
      this.damageEnemy(cur, dmg, "defrag", 0, 0, 0);
      // nastepny cel: najblizszy jeszcze nietrafiony w zasiegu przeskoku
      const cnt = this.grid.query(cx, cy, J, this.qbuf);
      let best: Enemy | null = null;
      let bestD = J * J;
      for (let c = 0; c < cnt; c++) {
        const e = this.enemies[this.qbuf[c]];
        if (!this.targetable(e)) continue;
        let seen = false;
        for (let k = 0; k < hitN; k++) if (this.chainHits[k] === e.id) seen = true;
        if (seen) continue;
        const dx = e.x - cx;
        const dy = e.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD) {
          bestD = d2;
          best = e;
        }
      }
      cur = best;
    }
    this.emit("zap", p.x, p.y);
    return true;
  }

  private updateProjectiles(dt: number): void {
    const items = this.projectiles.items;
    for (let i = 0; i < items.length; i++) {
      const b = items[i];
      if (!b.active) continue;
      b.px = b.x;
      b.py = b.y;
      if (b.kind === 1) this.steerHoming(b, dt);
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < 0 || b.y < 0 || b.x > WORLD_W || b.y > WORLD_H) {
        this.projectiles.release(i);
        continue;
      }
      const cnt = this.grid.query(b.x, b.y, b.r + MAX_ER, this.qbuf);
      let gone = false;
      for (let c = 0; c < cnt && !gone; c++) {
        const e = this.enemies[this.qbuf[c]];
        if (e.dead) continue;
        const dx = e.x - b.x;
        const dy = e.y - b.y;
        const rr = e.r + b.r;
        if (dx * dx + dy * dy > rr * rr) continue;
        let seen = false;
        for (let k = 0; k < b.hitN; k++) if (b.hits[k] === e.id) seen = true;
        if (seen) continue;
        if (b.hitN < b.hits.length) b.hits[b.hitN++] = e.id;
        const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
        this.damageEnemy(e, b.dmg, b.weapon, b.vx / sp, b.vy / sp, 60, b.kind === 1 && b.hitN === 1);
        if (--b.pierce < 0) gone = true;
      }
      if (!gone && this.popupCount > 0 && this.closePopupsNear(b.x, b.y, b.r)) gone = true;
      if (gone) this.projectiles.release(i);
    }
  }

  private steerHoming(b: Projectile, dt: number): void {
    if (this.findNearest(b.x, b.y, 260, 1) === 0) return;
    const t = this.enemies[this.nearIdx[0]];
    const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 1;
    const dx = t.x - b.x;
    const dy = t.y - b.y;
    const d = Math.sqrt(dx * dx + dy * dy) || 1;
    const k = Math.min(1, 7 * dt);
    let vx = b.vx / sp + ((dx / d) - b.vx / sp) * k;
    let vy = b.vy / sp + ((dy / d) - b.vy / sp) * k;
    const l = Math.sqrt(vx * vx + vy * vy) || 1;
    vx /= l;
    vy /= l;
    b.vx = vx * sp;
    b.vy = vy * sp;
  }

  private updateTraps(dt: number): void {
    const items = this.traps.items;
    for (let i = 0; i < items.length; i++) {
      const t = items[i];
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) {
        this.traps.release(i);
        continue;
      }
      t.tick -= dt;
      const doTick = t.tick <= 0;
      if (doTick) t.tick = 0.5;
      const cnt = this.grid.query(t.x, t.y, t.r + MAX_ER, this.qbuf);
      for (let c = 0; c < cnt; c++) {
        const e = this.enemies[this.qbuf[c]];
        if (e.dead) continue;
        const dx = e.x - t.x;
        const dy = e.y - t.y;
        if (dx * dx + dy * dy > t.r * t.r) continue;
        e.rootT = 0.15;
        if (doTick) this.damageEnemy(e, t.dmg, t.weapon, 0, 0, 0);
      }
    }
  }

  // ------------------------------------------------------------ pociski wrogow

  spawnEnemyBullet(kind: 0 | 1, x: number, y: number, vx: number, vy: number, r: number, dmg: number, life: number, moveT: number): void {
    const b = this.ebullets.spawn();
    if (!b) return;
    b.kind = kind;
    b.x = x;
    b.y = y;
    b.vx = vx;
    b.vy = vy;
    b.r = r;
    b.dmg = dmg;
    b.life = life;
    b.moveT = moveT;
    b.age = 0;
    if (kind === 1) this.popupCount++;
  }

  private releaseBullet(i: number): void {
    if (this.ebullets.items[i].kind === 1) this.popupCount--;
    this.ebullets.release(i);
  }

  private updateEnemyBullets(dt: number): void {
    const p = this.player;
    const items = this.ebullets.items;
    for (let i = 0; i < items.length; i++) {
      const b = items[i];
      if (!b.active) continue;
      b.age += dt;
      b.life -= dt;
      const moving = b.kind === 0 || b.age < b.moveT;
      if (moving) {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      }
      if (b.life <= 0 || b.x < -50 || b.y < -50 || b.x > WORLD_W + 50 || b.y > WORLD_H + 50) {
        this.releaseBullet(i);
        continue;
      }
      const dx = p.x - b.x;
      const dy = p.y - b.y;
      const rr = b.r + p.r;
      const d2 = dx * dx + dy * dy;
      if (d2 > rr * rr) continue;
      if (moving) {
        if (p.iT <= 0) {
          this.hurtPlayer(b.dmg, b.x, b.y);
          this.releaseBullet(i);
        }
      } else {
        // zatrzymane okienko reklamowe blokuje droge jak sciana
        const d = Math.sqrt(d2) || 0.01;
        p.x = b.x + (dx / d) * rr;
        p.y = b.y + (dy / d) * rr;
      }
    }
  }

  private closePopupsNear(x: number, y: number, r: number): boolean {
    const items = this.ebullets.items;
    let closed = false;
    for (let i = 0; i < items.length; i++) {
      const b = items[i];
      if (!b.active || b.kind !== 1) continue;
      const dx = b.x - x;
      const dy = b.y - y;
      const rr = b.r + r;
      if (dx * dx + dy * dy > rr * rr) continue;
      this.burst(b.x, b.y, 0xe879f9, 4, 90);
      this.releaseBullet(i);
      closed = true;
    }
    return closed;
  }

  private closePopupsOnSegment(x: number, y: number, dx: number, dy: number, len: number, w: number): void {
    const items = this.ebullets.items;
    for (let i = 0; i < items.length; i++) {
      const b = items[i];
      if (!b.active || b.kind !== 1) continue;
      const ex = b.x - x;
      const ey = b.y - y;
      const t = ex * dx + ey * dy;
      if (t < 0 || t > len) continue;
      const cx = ex - dx * t;
      const cy = ey - dy * t;
      const lim = b.r + w / 2;
      if (cx * cx + cy * cy > lim * lim) continue;
      this.burst(b.x, b.y, 0xe879f9, 4, 90);
      this.releaseBullet(i);
    }
  }

  private contactDamage(): void {
    const p = this.player;
    if (p.iT > 0) return;
    const cnt = this.grid.query(p.x, p.y, p.r + MAX_ER, this.qbuf);
    for (let c = 0; c < cnt; c++) {
      const e = this.enemies[this.qbuf[c]];
      if (e.dead) continue;
      const dx = e.x - p.x;
      const dy = e.y - p.y;
      // lekko wybaczajaca hitbox gracza - kolizja "na styk" frustruje
      const rr = e.r + p.r * 0.8;
      if (dx * dx + dy * dy > rr * rr) continue;
      this.hurtPlayer(e.dmg, e.x, e.y);
      return;
    }
  }

  // ------------------------------------------------------------ bity i znajdzki

  spawnOrb(x: number, y: number, value: number): void {
    const o = this.orbs.spawn();
    if (o) {
      o.x = x;
      o.y = y;
      o.value = value;
      o.magnet = false;
      o.speed = 0;
      return;
    }
    // pula pelna: doklejamy wartosc do istniejacego bitu, zeby XP nie przepadlo
    const items = this.orbs.items;
    for (let k = 0; k < items.length; k++) {
      this.orbMergeCursor = (this.orbMergeCursor + 1) % items.length;
      const m = items[this.orbMergeCursor];
      if (m.active) {
        m.value += value;
        return;
      }
    }
  }

  private updateOrbs(dt: number): void {
    const p = this.player;
    const magR = BASE_MAGNET * this.stats.magnet;
    const magR2 = magR * magR;
    const pick = p.r + 8;
    const items = this.orbs.items;
    for (let i = 0; i < items.length; i++) {
      const o = items[i];
      if (!o.active) continue;
      const dx = p.x - o.x;
      const dy = p.y - o.y;
      const d2 = dx * dx + dy * dy;
      if (!o.magnet && d2 < magR2) {
        o.magnet = true;
        o.speed = 120;
      }
      if (!o.magnet) continue;
      const d = Math.sqrt(d2) || 1;
      if (d < pick) {
        this.xp += o.value;
        this.bits += o.value;
        this.emit("pickup", o.x, o.y);
        this.orbs.release(i);
        continue;
      }
      o.speed = Math.min(1100, o.speed + 1500 * dt);
      const step = Math.min(d, o.speed * dt);
      o.x += (dx / d) * step;
      o.y += (dy / d) * step;
    }
  }

  spawnPickup(kind: PickupKind, x: number, y: number): void {
    const k = this.pickups.spawn();
    if (!k) return;
    k.kind = kind;
    k.x = x;
    k.y = y;
    k.life = 40;
  }

  private updatePickups(dt: number): void {
    const p = this.player;
    const items = this.pickups.items;
    for (let i = 0; i < items.length; i++) {
      const k = items[i];
      if (!k.active) continue;
      k.life -= dt;
      if (k.life <= 0) {
        this.pickups.release(i);
        continue;
      }
      const dx = p.x - k.x;
      const dy = p.y - k.y;
      const rr = p.r + 14;
      if (dx * dx + dy * dy > rr * rr) continue;
      this.applyPickup(k.kind);
      this.emit("item", k.x, k.y);
      this.pickups.release(i);
    }
  }

  private applyPickup(kind: PickupKind): void {
    const p = this.player;
    if (kind === "heal") {
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.35);
      this.spawnFx("ring", p.x, p.y, 0, 0, 60, 0, 0.5, 0x34d399);
    } else if (kind === "magnet") {
      const items = this.orbs.items;
      for (let i = 0; i < items.length; i++) {
        if (!items[i].active) continue;
        items[i].magnet = true;
        items[i].speed = 300;
      }
      this.spawnFx("ring", p.x, p.y, 0, 0, 200, 0, 0.6, 0x2dd4bf);
    } else {
      // "Czyszczenie dysku": usuwa zwykle zagrozenia z widocznego obszaru
      const hw = this.viewW / 2 + 40;
      const hh = this.viewH / 2 + 40;
      for (let i = 0; i < this.enemyCount; i++) {
        const e = this.enemies[i];
        if (e.dead || e.boss) continue;
        if (Math.abs(e.x - p.x) > hw || Math.abs(e.y - p.y) > hh) continue;
        this.killEnemy(e, e.kind !== "trojan");
        if (e.kind === "trojan") this.spawnOrb(e.x, e.y, e.xp);
      }
      this.shake = 1;
      this.flash = 1;
      this.spawnFx("pulse", p.x, p.y, 0, 0, Math.max(hw, hh), 0, 0.7, 0xffffff);
    }
  }

  // ------------------------------------------------------------ kosmetyka

  spawnFx(kind: FxKind, x: number, y: number, x2: number, y2: number, r: number, w: number, life: number, color: number): void {
    const f = this.fx.spawnOrRecycle();
    f.active = true;
    f.kind = kind;
    f.x = x;
    f.y = y;
    f.x2 = x2;
    f.y2 = y2;
    f.r = r;
    f.w = w;
    f.life = f.maxLife = life;
    f.color = color;
    f.n = 0;
  }

  particle(x: number, y: number, vx: number, vy: number, life: number, size: number, color: number): void {
    const p = this.particles.spawnOrRecycle();
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.life = p.maxLife = life;
    p.size = size;
    p.color = color;
  }

  burst(x: number, y: number, color: number, n: number, speed: number): void {
    const r = this.fxRng;
    const count = this.fxOpts.reducedMotion ? Math.ceil(n / 3) : n;
    for (let i = 0; i < count; i++) {
      const a = r.next() * Math.PI * 2;
      const s = speed * (0.3 + r.next() * 0.7);
      this.particle(x, y, Math.cos(a) * s, Math.sin(a) * s, 0.35 + r.next() * 0.35, 2 + r.next() * 3, color);
    }
  }

  private floatText(x: number, y: number, dmg: number, crit: boolean): void {
    const t = this.texts.spawnOrRecycle();
    t.active = true;
    t.x = x + this.fxRng.range(-6, 6);
    t.y = y;
    t.vy = crit ? -70 : -50;
    t.life = crit ? 0.8 : 0.55;
    t.text = String(Math.round(dmg));
    t.crit = crit;
    t.color = crit ? 0xfde047 : 0xffffff;
  }

  private updateCosmetics(dt: number): void {
    const ps = this.particles.items;
    const drag = 1 - 4 * dt;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.release(i);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= drag;
      p.vy *= drag;
    }
    const ts = this.texts.items;
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i];
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) {
        this.texts.release(i);
        continue;
      }
      t.y += t.vy * dt;
      t.vy *= 1 - 3 * dt;
    }
    const fs = this.fx.items;
    for (let i = 0; i < fs.length; i++) {
      const f = fs[i];
      if (!f.active) continue;
      f.life -= dt;
      if (f.life <= 0) this.fx.release(i);
    }
  }

  // ------------------------------------------------------------ swiat

  private generateObstacles(): void {
    const rng = this.rng;
    const cols = this.obsCols;
    for (let i = 0; i < cols * cols; i++) this.obsGrid.push([]);
    let tries = 0;
    while (this.obstacles.length < 46 && tries++ < 2000) {
      const x = rng.range(150, WORLD_W - 150);
      const y = rng.range(150, WORLD_H - 150);
      if (Math.abs(x - WORLD_W / 2) < 260 && Math.abs(y - WORLD_H / 2) < 260) continue;
      let ok = true;
      for (const o of this.obstacles) {
        const dx = o.x - x;
        const dy = o.y - y;
        if (dx * dx + dy * dy < 170 * 170) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      const idx = this.obstacles.length;
      this.obstacles.push({ x, y, r: 24, icon: rng.int(0, 5), label: ICON_LABELS[idx % ICON_LABELS.length] });
      // wpisujemy ikone do kazdej komorki, ktora moze dotknac (z zapasem na promien wroga)
      const reach = 24 + MAX_ER;
      const c0 = Math.max(0, Math.floor((x - reach) / OBSTACLE_CELL));
      const c1 = Math.min(cols - 1, Math.floor((x + reach) / OBSTACLE_CELL));
      const r0 = Math.max(0, Math.floor((y - reach) / OBSTACLE_CELL));
      const r1 = Math.min(cols - 1, Math.floor((y + reach) / OBSTACLE_CELL));
      for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) this.obsGrid[cy * cols + cx].push(idx);
    }
  }

  /** Diagnostyka do testow: spojnosc pul i licznikow. */
  debugCheck(): { ok: boolean; detail: string } {
    const pools: [string, Pool<{ active: boolean }>][] = [
      ["projectiles", this.projectiles], ["ebullets", this.ebullets], ["orbs", this.orbs],
      ["particles", this.particles], ["texts", this.texts], ["traps", this.traps],
      ["fx", this.fx], ["pickups", this.pickups],
    ];
    for (const [name, pool] of pools) if (!pool.check()) return { ok: false, detail: `pool ${name}` };
    if (this.enemyCount + this.enemyFreeTop !== MAX_ENEMIES) {
      return { ok: false, detail: `enemies ${this.enemyCount}+${this.enemyFreeTop}` };
    }
    let popups = 0;
    for (const b of this.ebullets.items) if (b.active && b.kind === 1) popups++;
    if (popups !== this.popupCount) return { ok: false, detail: `popups ${popups} vs ${this.popupCount}` };
    return { ok: true, detail: "" };
  }
}
