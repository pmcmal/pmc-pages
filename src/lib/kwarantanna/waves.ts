// Dyrektor fal: decyduje, kto i kiedy wchodzi na pulpit.
// Trudnosc rosnie z czasem (a nie z poziomem gracza), zeby dobre decyzje
// przy kartach realnie dawaly przewage, a nie byly "zjadane" przez skalowanie.

import type { EnemyKind } from "./types";
import { ENEMY_SOFT_CAP, WIN_TIME } from "./types";
import type { Game } from "./engine";

interface ScriptedWave {
  at: number;
  name: string;
  kind: EnemyKind;
  count: number;
}

// Fale skryptowe wypelniaja minuty miedzy bossami, zeby rytm rozgrywki
// mial wyrazne akcenty co ~1-1,5 minuty.
const SCRIPT: ScriptedWave[] = [
  { at: 75, name: "Rój robaków", kind: "robak", count: 26 },
  { at: 140, name: "Fala wirusów", kind: "wirus", count: 36 },
  { at: 255, name: "Kampania reklamowa", kind: "adware", count: 8 },
  { at: 320, name: "Okrążenie", kind: "wirus", count: 56 },
  { at: 440, name: "Atak trojanów", kind: "trojan", count: 12 },
  { at: 500, name: "Szyfrowanie danych", kind: "ransomware", count: 10 },
  { at: 620, name: "Niewidzialni", kind: "rootkit", count: 22 },
  { at: 690, name: "Rój robaków", kind: "robak", count: 70 },
  { at: 800, name: "Konie trojańskie", kind: "trojan", count: 20 },
  { at: 860, name: "Burza ransomware", kind: "ransomware", count: 18 },
];

const ENDLESS_KINDS: EnemyKind[] = ["robak", "wirus", "trojan", "ransomware", "rootkit", "adware"];

export const BOSS_INTERVAL = 180;

export class Director {
  private acc = 0;
  private scriptIdx = 0;
  private nextBossAt = BOSS_INTERVAL;
  private bossIdx = 0;
  private nextEndlessWave = WIN_TIME + 90;

  /** Mnozniki skalowania przeciwnikow dla aktualnego czasu. */
  hpMul(t: number): number {
    const m = t / 60;
    const em = Math.max(0, m - 15);
    return 1 + m * 0.15 + m * m * 0.01 + em * 0.45;
  }

  dmgMul(t: number): number {
    const m = t / 60;
    return 1 + m * 0.035 + Math.max(0, m - 15) * 0.1;
  }

  spdMul(t: number): number {
    return Math.min(1.18, 1 + (t / 60) * 0.012);
  }

  update(g: Game, dt: number): void {
    const t = g.time;
    const m = t / 60;
    const em = Math.max(0, m - 15);

    let rate = 0.75 + m * 0.7 + m * m * 0.05 + em * 1.5;
    // przy bossie mniej drobnicy - walka z bossem ma byc czytelna
    if (g.boss && !g.boss.dead) rate *= 0.45;
    const cap = Math.min(ENEMY_SOFT_CAP, 90 + m * 45 + em * 60);

    this.acc += rate * dt;
    while (this.acc >= 1) {
      this.acc -= 1;
      if (g.enemyCount < cap) this.spawnRegular(g, m);
    }

    while (this.scriptIdx < SCRIPT.length && t >= SCRIPT[this.scriptIdx].at) {
      const w = SCRIPT[this.scriptIdx++];
      this.ring(g, w.kind, w.count);
      g.showBanner(w.name);
      g.emit("wave", g.player.x, g.player.y);
    }

    if (g.endless && t >= this.nextEndlessWave) {
      this.nextEndlessWave += 75;
      const kind = g.rng.pick(ENDLESS_KINDS);
      this.ring(g, kind, Math.round(30 + em * 8));
      g.showBanner("Fala zagrożeń");
      g.emit("wave", g.player.x, g.player.y);
    }

    // boss rowno z wygrana nie ma sensu - w trybie bez konca wchodzi od razu
    if (t >= this.nextBossAt && (g.endless || this.nextBossAt < WIN_TIME)) {
      this.nextBossAt += BOSS_INTERVAL;
      const kind: EnemyKind = this.bossIdx % 2 === 0 ? "botnet" : "zeroday";
      g.spawnBoss(kind, this.bossIdx);
      this.bossIdx++;
    }
  }

  private spawnRegular(g: Game, m: number): void {
    const rng = g.rng;
    // wagi skladu fali zalezne od minuty
    const wW = 10;
    const wR = m >= 0.75 ? 3.5 : 0;
    const wT = m >= 2 ? 2 + m * 0.15 : 0;
    const wA = m >= 3.5 ? 1.4 : 0;
    const wX = m >= 5 ? 1.5 + m * 0.05 : 0;
    const wK = m >= 7 ? 2 : 0;
    const total = wW + wR + wT + wA + wX + wK;
    let r = rng.next() * total;
    g.pickSpawnPoint();
    const x = g.sx;
    const y = g.sy;
    if ((r -= wW) < 0) {
      g.spawnEnemy("wirus", x, y);
    } else if ((r -= wR) < 0) {
      // robaki przychodza stadkiem z jednego miejsca
      const n = Math.min(10, 4 + Math.floor(m / 2));
      for (let i = 0; i < n; i++) g.spawnEnemy("robak", x + rng.range(-30, 30), y + rng.range(-30, 30));
    } else if ((r -= wT) < 0) {
      g.spawnEnemy("trojan", x, y);
    } else if ((r -= wA) < 0) {
      g.spawnEnemy("adware", x, y);
    } else if ((r -= wX) < 0) {
      g.spawnEnemy("ransomware", x, y);
    } else {
      g.spawnEnemy("rootkit", x, y);
    }
  }

  /** Pierscien wrogow wokol gracza, tuz za krawedzia ekranu. */
  ring(g: Game, kind: EnemyKind, count: number): void {
    const p = g.player;
    const rad = Math.max(g.viewW, g.viewH) * 0.5 + 70;
    const off = g.rng.next() * Math.PI * 2;
    for (let i = 0; i < count; i++) {
      const a = off + (i / count) * Math.PI * 2;
      g.spawnEnemy(kind, p.x + Math.cos(a) * rad, p.y + Math.sin(a) * rad);
    }
  }
}
