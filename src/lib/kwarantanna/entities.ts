// Definicje wrogow i ich zachowania (AI).
// Kazdy typ ma inny wzorzec ruchu, zeby gracz musial czytac pole bitwy,
// a nie tylko uciekac w kolko: roj faluje, Ransomware ostrzega i szarzuje,
// Adware trzyma dystans, Rootkit znika i przeskakuje.

import type { Enemy, EnemyKind } from "./types";
import { WORLD_H, WORLD_W } from "./types";
import type { Game } from "./engine";

export interface EnemyDef {
  name: string;
  hp: number;
  speed: number;
  dmg: number;
  r: number;
  xp: number;
  mass: number;
  /** kolor czastek przy smierci */
  color: number;
}

export const ENEMY_DEFS: Record<EnemyKind, EnemyDef> = {
  wirus: { name: "Wirus", hp: 8, speed: 70, dmg: 6, r: 11, xp: 1, mass: 1, color: 0x7ee04a },
  robak: { name: "Robak", hp: 4, speed: 122, dmg: 4, r: 8, xp: 1, mass: 0.6, color: 0xf472b6 },
  trojan: { name: "Trojan", hp: 70, speed: 46, dmg: 14, r: 20, xp: 4, mass: 3, color: 0xc08a4a },
  trojanik: { name: "Trojanik", hp: 7, speed: 86, dmg: 5, r: 9, xp: 1, mass: 0.8, color: 0xd9a066 },
  adware: { name: "Adware", hp: 22, speed: 74, dmg: 7, r: 13, xp: 3, mass: 1.2, color: 0xe879f9 },
  ransomware: { name: "Ransomware", hp: 40, speed: 62, dmg: 18, r: 15, xp: 4, mass: 2, color: 0xef4444 },
  rootkit: { name: "Rootkit", hp: 28, speed: 58, dmg: 12, r: 12, xp: 3, mass: 1.2, color: 0x8b5cf6 },
  botnet: { name: "Botnet", hp: 2000, speed: 52, dmg: 22, r: 42, xp: 60, mass: 40, color: 0x22c55e },
  zeroday: { name: "Zero-Day", hp: 3400, speed: 76, dmg: 26, r: 34, xp: 80, mass: 30, color: 0xf43f5e },
};

export function initEnemy(
  e: Enemy,
  kind: EnemyKind,
  x: number,
  y: number,
  id: number,
  seed: number,
  hpMul: number,
  dmgMul: number,
  spdMul: number,
): void {
  const d = ENEMY_DEFS[kind];
  e.id = id;
  e.kind = kind;
  e.dead = false;
  e.boss = kind === "botnet" || kind === "zeroday";
  e.x = e.px = x;
  e.y = e.py = y;
  e.kx = e.ky = 0;
  e.r = d.r;
  e.hp = e.maxHp = d.hp * hpMul;
  e.speed = d.speed * spdMul;
  e.dmg = d.dmg * dmgMul;
  e.xp = d.xp;
  e.mass = d.mass;
  e.flash = 0;
  e.slowT = 0;
  e.slowF = 1;
  e.rootT = 0;
  e.fwCd = 0;
  e.state = 0;
  e.stateT = 1 + seed * 1.5;
  e.t2 = 1 + seed * 2;
  e.ax = e.ay = 0;
  e.tx = e.ty = 0;
  e.cnt = 0;
  e.seed = seed;
  e.vis = 1;
  e.phase = 0;
  e.bossLevel = 0;
}

export function makeEnemy(): Enemy {
  const e = {} as Enemy;
  initEnemy(e, "wirus", 0, 0, 0, 0, 1, 1, 1);
  e.dead = true;
  return e;
}

/**
 * Jeden krok AI + ruch wroga. Separacja od innych wrogow i przeszkod
 * dzieje sie pozniej w silniku (potrzebuje zbudowanej siatki).
 */
export function updateEnemy(g: Game, e: Enemy, dt: number): void {
  e.px = e.x;
  e.py = e.y;
  if (e.flash > 0) e.flash -= dt;
  if (e.fwCd > 0) e.fwCd -= dt;
  if (e.slowT > 0) {
    e.slowT -= dt;
    if (e.slowT <= 0) e.slowF = 1;
  }
  if (e.rootT > 0) e.rootT -= dt;

  const p = g.player;
  const dx = p.x - e.x;
  const dy = p.y - e.y;
  const dist = Math.sqrt(dx * dx + dy * dy) || 1;
  const nx = dx / dist;
  const ny = dy / dist;

  let mul = e.slowT > 0 ? e.slowF : 1;
  // bossy nie daja sie unieruchomic pulapka - tylko spowolnic, inaczej
  // Sandbox na max poziomie trywializowalby walke
  if (e.rootT > 0) mul = e.boss ? mul * 0.5 : 0;
  const spd = e.speed * mul;
  let vx = 0;
  let vy = 0;

  switch (e.kind) {
    case "wirus":
    case "trojan":
    case "trojanik":
      vx = nx * spd;
      vy = ny * spd;
      break;

    case "robak": {
      // falowanie w poprzek kierunku natarcia - roj wyglada jak roj
      const wig = Math.sin(g.time * 5 + e.seed * 6.283) * 0.75;
      const c = Math.cos(wig);
      const s = Math.sin(wig);
      vx = (nx * c - ny * s) * spd;
      vy = (nx * s + ny * c) * spd;
      break;
    }

    case "adware": {
      // trzyma dystans i krazy - ostrzeliwuje okienkami z bezpiecznej odleglosci
      const side = e.seed > 0.5 ? 1 : -1;
      if (dist > 300) {
        vx = nx * spd;
        vy = ny * spd;
      } else if (dist < 210) {
        vx = -nx * spd;
        vy = -ny * spd;
      } else {
        vx = -ny * side * spd * 0.7;
        vy = nx * side * spd * 0.7;
      }
      e.t2 -= dt;
      if (e.t2 <= 0 && dist < 520) {
        e.t2 = 3.4;
        g.spawnEnemyBullet(1, e.x, e.y, nx * 170, ny * 170, 13, e.dmg, 4.5, 1.1);
        g.emit("popup", e.x, e.y);
      }
      break;
    }

    case "ransomware": {
      // 0 poscig, 1 ostrzezenie, 2 szarza, 3 odpoczynek
      e.stateT -= dt;
      if (e.state === 0) {
        vx = nx * spd;
        vy = ny * spd;
        if (dist < 250 && e.stateT <= 0) {
          e.state = 1;
          e.stateT = 0.75;
          e.ax = nx;
          e.ay = ny;
        }
      } else if (e.state === 1) {
        // kierunek sledzi gracza tylko przez pierwsza czesc ostrzezenia -
        // potem jest zamrozony, wiec da sie uskoczyc w bok
        if (e.stateT > 0.3) {
          e.ax = nx;
          e.ay = ny;
        }
        if (e.stateT <= 0) {
          e.state = 2;
          e.stateT = 0.5;
        }
      } else if (e.state === 2) {
        const dash = 480 * (e.slowT > 0 ? e.slowF : 1) * (e.rootT > 0 ? 0 : 1);
        vx = e.ax * dash;
        vy = e.ay * dash;
        if (e.stateT <= 0) {
          e.state = 3;
          e.stateT = 0.8;
        }
      } else {
        vx = nx * spd * 0.3;
        vy = ny * spd * 0.3;
        if (e.stateT <= 0) {
          e.state = 0;
          e.stateT = 1.2;
        }
      }
      break;
    }

    case "rootkit": {
      if (dist < 150) e.vis = 1;
      else {
        const cyc = (g.time + e.seed * 3) % 1.8;
        e.vis = cyc < 0.35 ? 1 : 0.12;
      }
      vx = nx * spd;
      vy = ny * spd;
      e.t2 -= dt;
      if (e.t2 <= 0 && dist > 130 && e.rootT <= 0) {
        e.t2 = 2.4;
        g.spawnFx("blink", e.x, e.y, 0, 0, e.r, 0, 0.35, 0x8b5cf6);
        const jump = Math.min(90, dist - 60);
        e.x += nx * jump;
        e.y += ny * jump;
        e.px = e.x;
        e.py = e.y;
      }
      break;
    }

    case "botnet": {
      updateBotnet(g, e, dt);
      // boss wolniejszy od gracza nigdy by go nie dogonil - poza ekranem
      // przyspiesza, zeby walka faktycznie sie odbyla
      const catchUp = dist > Math.max(g.viewW, g.viewH) * 0.55 ? 3 : 1;
      return finishMove(e, dt, nx * spd * catchUp, ny * spd * catchUp);
    }

    case "zeroday": {
      const v = updateZeroDay(g, e, dt, nx, ny, spd);
      return finishMove(e, dt, v * e.ax, v * e.ay);
    }
  }

  finishMove(e, dt, vx, vy);
}

function finishMove(e: Enemy, dt: number, vx: number, vy: number): void {
  e.x += (vx + e.kx) * dt;
  e.y += (vy + e.ky) * dt;
  // wygaszanie odrzutu niezalezne od dt nie jest idealne, ale krok jest staly
  e.kx *= 0.86;
  e.ky *= 0.86;
  if (e.x < e.r) e.x = e.r;
  else if (e.x > WORLD_W - e.r) e.x = WORLD_W - e.r;
  if (e.y < e.r) e.y = e.r;
  else if (e.y > WORLD_H - e.r) e.y = WORLD_H - e.r;
}

function updateBotnet(g: Game, e: Enemy, dt: number): void {
  e.phase = e.hp < e.maxHp * 0.5 ? 1 : 0;
  // salwa pakietow dookola - w drugiej fazie gestsza i obracajaca sie spiralnie
  e.t2 -= dt;
  if (e.t2 <= 0) {
    e.t2 = e.phase ? 1.7 : 2.7;
    const n = e.phase ? 20 : 14;
    const off = g.time * 0.9;
    const bs = 150 + e.bossLevel * 15;
    for (let i = 0; i < n; i++) {
      const a = off + (i / n) * Math.PI * 2;
      g.spawnEnemyBullet(0, e.x, e.y, Math.cos(a) * bs, Math.sin(a) * bs, 7, e.dmg * 0.5, 6, 0);
    }
    g.emit("popup", e.x, e.y);
  }
  // przywolywanie zombie-komputerow (robakow) - botnet to siec zainfekowanych maszyn
  e.stateT -= dt;
  if (e.stateT <= 0) {
    e.stateT = e.phase ? 5 : 7;
    const n = 6 + e.bossLevel * 2;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      g.spawnEnemy("robak", e.x + Math.cos(a) * 70, e.y + Math.sin(a) * 70);
    }
  }
}

/**
 * Zero-Day: 0 poscig + strzaly, 1 ostrzezenie teleportu, 2 namierzanie szarzy,
 * 3 szarza. Zwraca predkosc skalarna; kierunek zostawia w e.ax/e.ay.
 */
function updateZeroDay(g: Game, e: Enemy, dt: number, nx: number, ny: number, spd: number): number {
  e.phase = e.hp < e.maxHp * 0.5 ? 1 : 0;
  e.stateT -= dt;
  if (e.state === 0) {
    e.ax = nx;
    e.ay = ny;
    e.t2 -= dt;
    if (e.t2 <= 0) {
      e.t2 = e.phase ? 0.8 : 1.1;
      const n = e.phase ? 5 : 3;
      const base = Math.atan2(ny, nx);
      for (let i = 0; i < n; i++) {
        const a = base + (i - (n - 1) / 2) * 0.2;
        g.spawnEnemyBullet(0, e.x, e.y, Math.cos(a) * 230, Math.sin(a) * 230, 7, e.dmg * 0.45, 4, 0);
      }
    }
    if (e.stateT <= 0) {
      e.state = 1;
      e.stateT = 0.75;
      const a = g.rng.next() * Math.PI * 2;
      e.tx = Math.max(60, Math.min(WORLD_W - 60, g.player.x + Math.cos(a) * 220));
      e.ty = Math.max(60, Math.min(WORLD_H - 60, g.player.y + Math.sin(a) * 220));
      g.spawnFx("telegraph", e.tx, e.ty, 0, 0, e.r + 10, 0, 0.75, 0xf43f5e);
    }
    return spd;
  }
  if (e.state === 1) {
    if (e.stateT <= 0) {
      g.spawnFx("blink", e.x, e.y, 0, 0, e.r, 0, 0.4, 0xf43f5e);
      e.x = e.px = e.tx;
      e.y = e.py = e.ty;
      e.state = 2;
      e.stateT = 0.45;
      e.cnt = e.phase ? 3 : 2;
    }
    return 0;
  }
  if (e.state === 2) {
    e.ax = nx;
    e.ay = ny;
    if (e.stateT <= 0) {
      e.state = 3;
      e.stateT = 0.4;
    }
    return 0;
  }
  // szarza
  if (e.stateT <= 0) {
    e.cnt--;
    if (e.cnt > 0) {
      e.state = 2;
      e.stateT = 0.35;
    } else {
      e.state = 0;
      e.stateT = e.phase ? 2.2 : 3.2;
      e.t2 = 0.9;
    }
  }
  return 620 * (e.slowT > 0 ? Math.max(0.6, e.slowF) : 1);
}
