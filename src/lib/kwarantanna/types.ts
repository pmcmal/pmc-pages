// Wspolne typy i stale silnika "Kwarantanna".
// Ten plik (jak caly silnik symulacji) nie moze dotykac DOM - symulacja
// musi dac sie uruchomic w Node do testow bez przegladarki.

/** Krok symulacji: stale 60 Hz niezaleznie od odswiezania ekranu. */
export const TICK = 1 / 60;

export const WORLD_W = 3000;
export const WORLD_H = 3000;

/** Pojemnosci pul - wszystko alokowane raz, w trakcie gry zero `new`. */
export const MAX_ENEMIES = 900;
export const MAX_PROJECTILES = 400;
export const MAX_EBULLETS = 320;
export const MAX_ORBS = 450;
export const MAX_PARTICLES = 700;
export const MAX_TEXTS = 140;
export const MAX_TRAPS = 24;
export const MAX_FX = 96;
export const MAX_PICKUPS = 24;
/** Limit zywych "zwyklych" wrogow - dyrektor fal nie spawnuje ponad to. */
export const ENEMY_SOFT_CAP = 620;

/** Czas wygranej w sekundach (15 minut). */
export const WIN_TIME = 15 * 60;

export type EnemyKind =
  | "wirus"
  | "robak"
  | "trojan"
  | "trojanik"
  | "adware"
  | "ransomware"
  | "rootkit"
  | "botnet"
  | "zeroday";

export type WeaponId =
  | "skaner"
  | "firewall"
  | "kwarantanna"
  | "latka"
  | "sandbox"
  | "defrag"
  | "heur"
  | "dmz";

export type PassiveId =
  | "ram"
  | "autonaprawa"
  | "overclock"
  | "watki"
  | "rozdzielczosc"
  | "indeks"
  | "heurystyka"
  | "kompilator";

export type GameMode = "playing" | "levelup" | "dead" | "victory";

export interface Enemy {
  id: number;
  kind: EnemyKind;
  dead: boolean;
  boss: boolean;
  x: number;
  y: number;
  /** pozycja z poprzedniego kroku - renderer interpoluje miedzy krokami */
  px: number;
  py: number;
  /** predkosc odrzutu (knockback), wygaszana co krok */
  kx: number;
  ky: number;
  r: number;
  hp: number;
  maxHp: number;
  speed: number;
  dmg: number;
  xp: number;
  mass: number;
  flash: number;
  slowT: number;
  slowF: number;
  rootT: number;
  /** cooldown trafien Firewalla per wrog - bez tego tarcze zabijalyby w 1 klatke */
  fwCd: number;
  /** maszyna stanow AI (szarza, teleport itd.) */
  state: number;
  stateT: number;
  /** drugi zegar AI (strzaly, przywolania) */
  t2: number;
  /** zapamietany kierunek (np. szarzy) */
  ax: number;
  ay: number;
  /** cel teleportu (Zero-Day) */
  tx: number;
  ty: number;
  /** licznik serii (np. ile szarz zostalo) */
  cnt: number;
  /** losowa faza - zeby roj nie poruszal sie identycznie */
  seed: number;
  /** 0..1 - na ile wrog jest widoczny (Rootkit) */
  vis: number;
  phase: number;
  /** numer bossa (skalowanie i nazwa) */
  bossLevel: number;
}

export interface Player {
  x: number;
  y: number;
  px: number;
  py: number;
  r: number;
  hp: number;
  maxHp: number;
  /** ostatni niezerowy kierunek ruchu - na niego celuje Latka */
  fx: number;
  fy: number;
  moving: boolean;
  dashT: number;
  dashCd: number;
  dashDx: number;
  dashDy: number;
  iT: number;
  hurtT: number;
}

export interface Projectile {
  active: boolean;
  kind: 0 | 1; // 0 = pocisk Skanera, 1 = pocisk ewolucji (namierzajacy)
  weapon: WeaponId;
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  r: number;
  dmg: number;
  pierce: number;
  life: number;
  /** id trafionych wrogow - przebijajacy pocisk nie trafia dwa razy tego samego */
  hits: Int32Array;
  hitN: number;
}

export interface EnemyBullet {
  active: boolean;
  /** 0 = pakiet (kula bossa), 1 = okienko reklamowe Adware */
  kind: 0 | 1;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  dmg: number;
  life: number;
  /** po tym czasie okienko staje i blokuje droge */
  moveT: number;
  age: number;
}

export interface Orb {
  active: boolean;
  x: number;
  y: number;
  value: number;
  magnet: boolean;
  speed: number;
}

export type PickupKind = "heal" | "magnet" | "nuke";

export interface Pickup {
  active: boolean;
  kind: PickupKind;
  x: number;
  y: number;
  life: number;
}

export interface Trap {
  active: boolean;
  x: number;
  y: number;
  r: number;
  life: number;
  maxLife: number;
  tick: number;
  dmg: number;
  weapon: WeaponId;
}

export type FxKind = "beam" | "pulse" | "chain" | "ring" | "telegraph" | "blink";

export interface Fx {
  active: boolean;
  kind: FxKind;
  x: number;
  y: number;
  x2: number;
  y2: number;
  r: number;
  w: number;
  life: number;
  maxLife: number;
  color: number;
  /** punkty lancucha blyskawicy (x0,y0,x1,y1,...) */
  pts: Float32Array;
  n: number;
}

export interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: number;
}

export interface FloatText {
  active: boolean;
  x: number;
  y: number;
  vy: number;
  life: number;
  text: string;
  crit: boolean;
  color: number;
}

export interface Obstacle {
  x: number;
  y: number;
  r: number;
  icon: number;
  label: string;
}

/** Zdarzenia dla warstwy prezentacji (dzwiek, banery). Silnik ich nie konsumuje. */
export type GameEventType =
  | "shoot"
  | "hit"
  | "kill"
  | "pickup"
  | "levelup"
  | "dash"
  | "hurt"
  | "pulse"
  | "beam"
  | "zap"
  | "trap"
  | "boss"
  | "bossdie"
  | "death"
  | "victory"
  | "popup"
  | "wave"
  | "item"
  | "evolve";

export interface GameEvent {
  type: GameEventType;
  x: number;
  y: number;
}

export interface PlayerStats {
  might: number;
  area: number;
  cooldown: number;
  speed: number;
  magnet: number;
  regen: number;
  crit: number;
  maxHpBonus: number;
}

export interface UpgradeOffer {
  kind: "weapon" | "passive" | "evo" | "bonus";
  id: WeaponId | PassiveId | "bonus";
  /** poziom po wybraniu (1 = nowy przedmiot) */
  level: number;
  title: string;
  desc: string;
  glyph: string;
  color: string;
  isNew: boolean;
}

export interface InputState {
  /** wektor ruchu, dlugosc <= 1 */
  mx: number;
  my: number;
  /** jednorazowe zadanie zrywu - silnik zeruje po obsluzeniu */
  dash: boolean;
}

export interface FxOptions {
  damageNumbers: boolean;
  reducedMotion: boolean;
}

export interface RunStats {
  time: number;
  kills: number;
  level: number;
  maxCombo: number;
  bits: number;
  bossesKilled: number;
  damage: Partial<Record<WeaponId, number>>;
  victory: boolean;
  endless: boolean;
}
