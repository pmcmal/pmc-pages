// Renderer Canvas 2D. Jedyny modul (obok audio/input/client), ktory dotyka DOM.
// Wszystko rysowane proceduralnie - bez plikow graficznych. Ksztalty wrogow
// renderujemy raz do sprite'ow (offscreen canvas), bo drawImage jest wielokrotnie
// tansze niz sciezki z gradientami przy 600 wrogach na ekranie.

import type { Game } from "./engine";
import type { Enemy, EnemyKind } from "./types";
import { WORLD_H, WORLD_W } from "./types";

export interface RenderSettings {
  shake: boolean;
  reducedMotion: boolean;
  damageNumbers: boolean;
}

export interface JoyView {
  ox: number;
  oy: number;
  x: number;
  y: number;
}

type Sprite = { img: HTMLCanvasElement; white: HTMLCanvasElement; size: number };

const SPRITE_RES = 2;
const hex = (c: number) => `#${c.toString(16).padStart(6, "0")}`;

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  return c;
}

/** Sprite + jego biala sylwetka (blysk po trafieniu bez filtrow CSS). */
function sprite(size: number, draw: (ctx: CanvasRenderingContext2D, c: number) => void): Sprite {
  const px = size * SPRITE_RES;
  const img = makeCanvas(px, px);
  const ctx = img.getContext("2d") as CanvasRenderingContext2D;
  ctx.scale(SPRITE_RES, SPRITE_RES);
  draw(ctx, size / 2);
  const white = makeCanvas(px, px);
  const w = white.getContext("2d") as CanvasRenderingContext2D;
  w.drawImage(img, 0, 0);
  w.globalCompositeOperation = "source-in";
  w.fillStyle = "#ffffff";
  w.fillRect(0, 0, px, px);
  return { img, white, size };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function buildEnemySprites(): Record<string, Sprite> {
  const s: Record<string, Sprite> = {};

  s.wirus = sprite(34, (ctx, c) => {
    // kolczasta kulka z gniewnymi oczami
    ctx.strokeStyle = "#2f6b14";
    ctx.fillStyle = "#a3e635";
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * 9, c + Math.sin(a) * 9);
      ctx.lineTo(c + Math.cos(a) * 14, c + Math.sin(a) * 14);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(c + Math.cos(a) * 14.5, c + Math.sin(a) * 14.5, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    const g = ctx.createRadialGradient(c - 3, c - 3, 1, c, c, 11);
    g.addColorStop(0, "#bef264");
    g.addColorStop(1, "#3f8f1c");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c, c, 10.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.fillRect(c - 6, c - 3, 4.5, 4.5);
    ctx.fillRect(c + 1.5, c - 3, 4.5, 4.5);
    ctx.fillStyle = "#111";
    ctx.fillRect(c - 4, c - 1.5, 2, 2.5);
    ctx.fillRect(c + 3.5, c - 1.5, 2, 2.5);
    ctx.strokeStyle = "#1a3d0a";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(c - 7, c - 6);
    ctx.lineTo(c - 2, c - 4);
    ctx.moveTo(c + 7, c - 6);
    ctx.lineTo(c + 2, c - 4);
    ctx.stroke();
  });

  s.robak = sprite(30, (ctx, c) => {
    // segmentowy robak skierowany w prawo - obracany w locie wg kierunku ruchu
    const segs = [-9, -3, 3];
    for (let i = 0; i < segs.length; i++) {
      ctx.fillStyle = i % 2 ? "#ec4899" : "#f9a8d4";
      ctx.strokeStyle = "#9d174d";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(c + segs[i], c, 4.5 + i * 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = "#f472b6";
    ctx.beginPath();
    ctx.arc(c + 9, c, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#111";
    ctx.fillRect(c + 10, c - 3, 2, 2);
    ctx.fillRect(c + 10, c + 1, 2, 2);
  });

  const crate = (size: number, label: boolean) =>
    sprite(size, (ctx, c) => {
      const h = size * 0.36;
      ctx.fillStyle = "#a16207";
      ctx.strokeStyle = "#422006";
      ctx.lineWidth = 2;
      roundRect(ctx, c - h, c - h, h * 2, h * 2, 3);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = "#713f12";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(c - h, c - h);
      ctx.lineTo(c + h, c + h);
      ctx.moveTo(c - h, c - h / 3);
      ctx.lineTo(c + h, c - h / 3);
      ctx.moveTo(c - h, c + h / 3);
      ctx.lineTo(c + h, c + h / 3);
      ctx.stroke();
      if (label) {
        ctx.fillStyle = "#fde047";
        ctx.strokeStyle = "#422006";
        ctx.lineWidth = 1;
        roundRect(ctx, c - 11, c - 6, 22, 12, 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#7f1d1d";
        ctx.font = "bold 9px Tahoma, Verdana, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(".EXE", c, c + 0.5);
      }
    });
  s.trojan = crate(52, true);
  s.trojanik = crate(26, false);

  s.adware = sprite(36, (ctx, c) => {
    // miniaturowe okienko reklamy z krzykliwym wykrzyknikiem
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#86198f";
    ctx.lineWidth = 1.5;
    roundRect(ctx, c - 14, c - 11, 28, 22, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#d946ef";
    ctx.fillRect(c - 13.2, c - 10.2, 26.4, 6);
    ctx.fillStyle = "#fff";
    ctx.fillRect(c + 8, c - 9.5, 4, 4);
    ctx.fillStyle = "#dc2626";
    ctx.font = "bold 13px Tahoma, Verdana, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("!!!", c, c + 4);
  });

  s.ransomware = sprite(40, (ctx, c) => {
    // klodka - szyfruje Twoje pliki
    ctx.strokeStyle = "#9ca3af";
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(c, c - 4, 7, Math.PI, 0);
    ctx.stroke();
    const g = ctx.createLinearGradient(0, c - 4, 0, c + 12);
    g.addColorStop(0, "#ef4444");
    g.addColorStop(1, "#7f1d1d");
    ctx.fillStyle = g;
    ctx.strokeStyle = "#450a0a";
    ctx.lineWidth = 1.5;
    roundRect(ctx, c - 11, c - 4, 22, 17, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#111";
    ctx.beginPath();
    ctx.arc(c, c + 3, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(c - 1, c + 3, 2, 5);
  });

  s.rootkit = sprite(34, (ctx, c) => {
    // zakapturzony cien ze swiecacymi oczami
    ctx.fillStyle = "#3b0764";
    ctx.strokeStyle = "#a855f7";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(c, c - 13);
    ctx.quadraticCurveTo(c + 13, c - 8, c + 11, c + 12);
    ctx.lineTo(c + 5, c + 8);
    ctx.lineTo(c, c + 12);
    ctx.lineTo(c - 5, c + 8);
    ctx.lineTo(c - 11, c + 12);
    ctx.quadraticCurveTo(c - 13, c - 8, c, c - 13);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#67e8f9";
    ctx.fillRect(c - 6, c - 3, 4, 2);
    ctx.fillRect(c + 2, c - 3, 4, 2);
  });

  return s;
}

function glowSprite(radius: number, color: string): HTMLCanvasElement {
  const c = makeCanvas(radius * 2, radius * 2);
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;
  const g = ctx.createRadialGradient(radius, radius, 0, radius, radius, radius);
  g.addColorStop(0, color);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, radius * 2, radius * 2);
  return c;
}

/** Ikony pulpitu (przeszkody). 0 folder, 1 dokument, 2 komputer, 3 kosz, 4 obraz, 5 archiwum. */
function buildIcons(): HTMLCanvasElement[] {
  const icons: HTMLCanvasElement[] = [];
  for (let k = 0; k < 6; k++) {
    const sp = sprite(56, (ctx, c) => {
      ctx.lineWidth = 1.5;
      if (k === 0) {
        ctx.fillStyle = "#e9b949";
        ctx.strokeStyle = "#8a6212";
        roundRect(ctx, c - 22, c - 14, 18, 8, 2);
        ctx.fill();
        ctx.stroke();
        const g = ctx.createLinearGradient(0, c - 10, 0, c + 16);
        g.addColorStop(0, "#fde68a");
        g.addColorStop(1, "#e2a92b");
        ctx.fillStyle = g;
        roundRect(ctx, c - 22, c - 9, 44, 26, 3);
        ctx.fill();
        ctx.stroke();
      } else if (k === 1 || k === 4 || k === 5) {
        ctx.fillStyle = "#fff";
        ctx.strokeStyle = "#64748b";
        ctx.beginPath();
        ctx.moveTo(c - 15, c - 20);
        ctx.lineTo(c + 7, c - 20);
        ctx.lineTo(c + 15, c - 12);
        ctx.lineTo(c + 15, c + 20);
        ctx.lineTo(c - 15, c + 20);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        if (k === 1) {
          ctx.fillStyle = "#2563eb";
          ctx.fillRect(c - 11, c - 13, 14, 5);
          ctx.fillStyle = "#94a3b8";
          for (let i = 0; i < 5; i++) ctx.fillRect(c - 11, c - 4 + i * 5, 22 - (i % 2) * 6, 2);
        } else if (k === 4) {
          ctx.fillStyle = "#7dd3fc";
          ctx.fillRect(c - 11, c - 10, 22, 22);
          ctx.fillStyle = "#16a34a";
          ctx.beginPath();
          ctx.moveTo(c - 11, c + 12);
          ctx.lineTo(c - 2, c);
          ctx.lineTo(c + 4, c + 6);
          ctx.lineTo(c + 11, c - 2);
          ctx.lineTo(c + 11, c + 12);
          ctx.fill();
          ctx.fillStyle = "#facc15";
          ctx.beginPath();
          ctx.arc(c - 5, c - 5, 3, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = "#a78bfa";
          ctx.fillRect(c - 15, c - 2, 30, 10);
          ctx.fillStyle = "#475569";
          for (let i = 0; i < 6; i++) ctx.fillRect(c - 1.5, c - 18 + i * 6, 3, 3);
        }
      } else if (k === 2) {
        ctx.fillStyle = "#cbd5e1";
        ctx.strokeStyle = "#334155";
        roundRect(ctx, c - 20, c - 18, 40, 28, 3);
        ctx.fill();
        ctx.stroke();
        const g = ctx.createLinearGradient(0, c - 14, 0, c + 6);
        g.addColorStop(0, "#60a5fa");
        g.addColorStop(1, "#1d4ed8");
        ctx.fillStyle = g;
        ctx.fillRect(c - 16, c - 14, 32, 20);
        ctx.fillStyle = "#94a3b8";
        ctx.fillRect(c - 6, c + 10, 12, 5);
        ctx.fillRect(c - 14, c + 15, 28, 4);
      } else {
        ctx.fillStyle = "#e2e8f0";
        ctx.strokeStyle = "#475569";
        ctx.beginPath();
        ctx.moveTo(c - 14, c - 12);
        ctx.lineTo(c + 14, c - 12);
        ctx.lineTo(c + 11, c + 20);
        ctx.lineTo(c - 11, c + 20);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillRect(c - 17, c - 17, 34, 5);
        ctx.strokeRect(c - 17, c - 17, 34, 5);
        ctx.strokeStyle = "#94a3b8";
        for (let i = -1; i <= 1; i++) {
          ctx.beginPath();
          ctx.moveTo(c + i * 6, c - 8);
          ctx.lineTo(c + i * 5, c + 16);
          ctx.stroke();
        }
      }
    });
    icons.push(sp.img);
  }
  return icons;
}

export class Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  cssW = 1;
  cssH = 1;
  scale = 1;
  private camX = WORLD_W / 2;
  private camY = WORLD_H / 2;
  private readonly enemySprites: Record<string, Sprite>;
  private readonly icons: HTMLCanvasElement[];
  private readonly glowCyan: HTMLCanvasElement;
  private readonly glowWhite: HTMLCanvasElement;
  private readonly orbSprites: HTMLCanvasElement[];
  private readonly shieldBuf = new Float32Array(3 * 24);
  private bgGrad: CanvasGradient | null = null;
  private frame = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false }) as CanvasRenderingContext2D;
    this.enemySprites = buildEnemySprites();
    this.icons = buildIcons();
    this.glowCyan = glowSprite(64, "rgba(56,189,248,0.55)");
    this.glowWhite = glowSprite(32, "rgba(255,255,255,0.9)");
    this.orbSprites = ["#38bdf8", "#4ade80", "#fb923c"].map((col) => {
      const sp = sprite(16, (ctx, c) => {
        const g = ctx.createRadialGradient(c, c, 0, c, c, 8);
        g.addColorStop(0, col);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 16, 16);
        ctx.fillStyle = col;
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(c, c - 5);
        ctx.lineTo(c + 4, c);
        ctx.lineTo(c, c + 5);
        ctx.lineTo(c - 4, c);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      });
      return sp.img;
    });
  }

  /** Zwraca rozmiar widoku w jednostkach swiata (dla spawnu tuz za ekranem). */
  resize(cssW: number, cssH: number): { w: number; h: number } {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    // na telefonie oddalamy kamere, zeby bylo widac nadciagajace zagrozenia
    this.scale = Math.max(0.55, Math.min(1.4, Math.min(this.cssW, this.cssH) / 620));
    this.bgGrad = null;
    return { w: this.cssW / this.scale, h: this.cssH / this.scale };
  }

  snapCamera(g: Game): void {
    this.camX = g.player.x;
    this.camY = g.player.y;
  }

  draw(g: Game, alpha: number, dt: number, st: RenderSettings, joy: JoyView | null): void {
    const ctx = this.ctx;
    const p = g.player;
    this.frame++;
    const plx = p.px + (p.x - p.px) * alpha;
    const ply = p.py + (p.y - p.py) * alpha;
    const k = Math.min(1, dt * 10);
    this.camX += (plx - this.camX) * k;
    this.camY += (ply - this.camY) * k;

    let shx = 0;
    let shy = 0;
    if (st.shake && !st.reducedMotion && g.shake > 0) {
      const s = g.shake * g.shake * 12;
      shx = (Math.random() * 2 - 1) * s;
      shy = (Math.random() * 2 - 1) * s;
    }

    // tlo pulpitu w przestrzeni ekranu
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (!this.bgGrad) {
      const gr = ctx.createLinearGradient(0, 0, 0, this.cssH);
      gr.addColorStop(0, "#3b78d8");
      gr.addColorStop(1, "#1f4fa8");
      this.bgGrad = gr;
    }
    ctx.fillStyle = this.bgGrad;
    ctx.fillRect(0, 0, this.cssW, this.cssH);

    const sc = this.scale;
    const ox = this.cssW / 2 - this.camX * sc + shx;
    const oy = this.cssH / 2 - this.camY * sc + shy;
    ctx.setTransform(this.dpr * sc, 0, 0, this.dpr * sc, this.dpr * ox, this.dpr * oy);

    const vw = this.cssW / sc;
    const vh = this.cssH / sc;
    const x0 = this.camX - vw / 2 - 60;
    const y0 = this.camY - vh / 2 - 60;
    const x1 = this.camX + vw / 2 + 60;
    const y1 = this.camY + vh / 2 + 60;

    this.drawGrid(x0, y0, x1, y1);
    this.drawIcons(g, x0, y0, x1, y1);
    this.drawTraps(g, st);
    this.drawOrbs(g, x0, y0, x1, y1);
    this.drawPickups(g);
    this.drawFxUnder(g);
    this.drawTelegraphs(g, alpha);
    this.drawEnemies(g, alpha, st, x0, y0, x1, y1);
    this.drawEnemyBullets(g);
    this.drawPlayer(g, plx, ply, st);
    this.drawShields(g);
    this.drawProjectiles(g, alpha);
    this.drawFxOver(g);
    this.drawParticles(g);
    if (st.damageNumbers) this.drawTexts(g);

    // nakladki w przestrzeni ekranu
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawBossPointer(g);
    if (p.hp / p.maxHp < 0.3 && g.mode === "playing") {
      const pulse = st.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(g.time * 6);
      const vg = ctx.createRadialGradient(this.cssW / 2, this.cssH / 2, Math.min(this.cssW, this.cssH) * 0.3, this.cssW / 2, this.cssH / 2, Math.max(this.cssW, this.cssH) * 0.75);
      vg.addColorStop(0, "rgba(220,38,38,0)");
      vg.addColorStop(1, `rgba(220,38,38,${0.25 + 0.2 * pulse})`);
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, this.cssW, this.cssH);
    }
    if (g.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${g.flash * (st.reducedMotion ? 0.08 : 0.22)})`;
      ctx.fillRect(0, 0, this.cssW, this.cssH);
    }
    if (joy) this.drawJoystick(joy);
  }

  private drawGrid(x0: number, y0: number, x1: number, y1: number): void {
    const ctx = this.ctx;
    // poza swiatem - ciemny "nieprzydzielony obszar pamieci"
    ctx.fillStyle = "#0b1f4a";
    if (x0 < 0) ctx.fillRect(x0, y0, -x0, y1 - y0);
    if (y0 < 0) ctx.fillRect(x0, y0, x1 - x0, -y0);
    if (x1 > WORLD_W) ctx.fillRect(WORLD_W, y0, x1 - WORLD_W, y1 - y0);
    if (y1 > WORLD_H) ctx.fillRect(x0, WORLD_H, x1 - x0, y1 - WORLD_H);

    const gx0 = Math.max(0, Math.floor(x0 / 32) * 32);
    const gy0 = Math.max(0, Math.floor(y0 / 32) * 32);
    const gx1 = Math.min(WORLD_W, x1);
    const gy1 = Math.min(WORLD_H, y1);
    ctx.lineWidth = 1 / this.scale;
    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.beginPath();
    for (let x = gx0; x <= gx1; x += 32) {
      if (x % 128 === 0) continue;
      ctx.moveTo(x, gy0);
      ctx.lineTo(x, gy1);
    }
    for (let y = gy0; y <= gy1; y += 32) {
      if (y % 128 === 0) continue;
      ctx.moveTo(gx0, y);
      ctx.lineTo(gx1, y);
    }
    ctx.stroke();
    ctx.strokeStyle = "rgba(255,255,255,0.11)";
    ctx.beginPath();
    for (let x = Math.ceil(gx0 / 128) * 128; x <= gx1; x += 128) {
      ctx.moveTo(x, gy0);
      ctx.lineTo(x, gy1);
    }
    for (let y = Math.ceil(gy0 / 128) * 128; y <= gy1; y += 128) {
      ctx.moveTo(gx0, y);
      ctx.lineTo(gx1, y);
    }
    ctx.stroke();
    ctx.strokeStyle = "rgba(248,113,113,0.7)";
    ctx.lineWidth = 3;
    ctx.setLineDash([16, 10]);
    ctx.strokeRect(0, 0, WORLD_W, WORLD_H);
    ctx.setLineDash([]);
  }

  private drawIcons(g: Game, x0: number, y0: number, x1: number, y1: number): void {
    const ctx = this.ctx;
    ctx.font = "11px Tahoma, Verdana, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (const o of g.obstacles) {
      if (o.x < x0 - 60 || o.x > x1 + 60 || o.y < y0 - 60 || o.y > y1 + 60) continue;
      ctx.drawImage(this.icons[o.icon], o.x - 28, o.y - 32, 56, 56);
      ctx.fillStyle = "rgba(0,0,0,0.55)";
      ctx.fillText(o.label, o.x + 1, o.y + 27);
      ctx.fillStyle = "#fff";
      ctx.fillText(o.label, o.x, o.y + 26);
    }
  }

  private drawTraps(g: Game, st: RenderSettings): void {
    const ctx = this.ctx;
    for (const t of g.traps.items) {
      if (!t.active) continue;
      const fade = Math.min(1, t.life / 0.4, (t.maxLife - t.life) / 0.15 + 0.2);
      ctx.globalAlpha = fade;
      ctx.fillStyle = "rgba(226,184,107,0.22)";
      ctx.fillRect(t.x - t.r, t.y - t.r, t.r * 2, t.r * 2);
      ctx.strokeStyle = "#e2b86b";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.lineDashOffset = st.reducedMotion ? 0 : -g.time * 30;
      ctx.strokeRect(t.x - t.r, t.y - t.r, t.r * 2, t.r * 2);
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(255,240,200,0.85)";
      ctx.font = "9px Tahoma, Verdana, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("sandbox", t.x - t.r + 3, t.y - t.r + 2);
    }
    ctx.globalAlpha = 1;
  }

  private drawOrbs(g: Game, x0: number, y0: number, x1: number, y1: number): void {
    const ctx = this.ctx;
    for (const o of g.orbs.items) {
      if (!o.active || o.x < x0 || o.x > x1 || o.y < y0 || o.y > y1) continue;
      const img = this.orbSprites[o.value >= 10 ? 2 : o.value >= 3 ? 1 : 0];
      const s = o.value >= 10 ? 20 : 16;
      ctx.drawImage(img, o.x - s / 2, o.y - s / 2, s, s);
    }
  }

  private drawPickups(g: Game): void {
    const ctx = this.ctx;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 14px Tahoma, Verdana, sans-serif";
    for (const k of g.pickups.items) {
      if (!k.active) continue;
      const bob = Math.sin(g.time * 3 + k.x) * 3;
      if (k.life < 5 && Math.floor(k.life * 6) % 2 === 0) continue;
      const col = k.kind === "heal" ? "#ef4444" : k.kind === "magnet" ? "#14b8a6" : "#f59e0b";
      ctx.drawImage(this.glowWhite, k.x - 20, k.y - 20 + bob, 40, 40);
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      roundRect(ctx, k.x - 11, k.y - 11 + bob, 22, 22, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.fillText(k.kind === "heal" ? "✚" : k.kind === "magnet" ? "U" : "⌫", k.x, k.y + 1 + bob);
    }
  }

  private drawFxUnder(g: Game): void {
    const ctx = this.ctx;
    for (const f of g.fx.items) {
      if (!f.active || f.kind !== "pulse") continue;
      const t = 1 - f.life / f.maxLife;
      const r = f.r * (0.3 + 0.7 * Math.min(1, t * 2));
      ctx.globalAlpha = (1 - t) * 0.9;
      ctx.fillStyle = f.color === 0xffffff ? "rgba(255,255,255,0.15)" : "rgba(250,204,21,0.12)";
      ctx.beginPath();
      ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = hex(f.color);
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.globalAlpha = 1;
  }

  private drawTelegraphs(g: Game, alpha: number): void {
    const ctx = this.ctx;
    const blink = Math.floor(g.time * 12) % 2 === 0;
    for (let i = 0; i < g.enemyCount; i++) {
      const e = g.enemies[i];
      if (e.dead) continue;
      const charging = (e.kind === "ransomware" && e.state === 1) || (e.kind === "zeroday" && e.state === 2);
      if (!charging) continue;
      const x = e.px + (e.x - e.px) * alpha;
      const y = e.py + (e.y - e.py) * alpha;
      const len = e.kind === "zeroday" ? 300 : 250;
      ctx.strokeStyle = blink ? "rgba(239,68,68,0.75)" : "rgba(239,68,68,0.35)";
      ctx.lineWidth = e.r * 1.4;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + e.ax * len, y + e.ay * len);
      ctx.stroke();
      ctx.lineCap = "butt";
    }
  }

  private enemySprite(kind: EnemyKind): Sprite | undefined {
    return this.enemySprites[kind];
  }

  private drawEnemies(g: Game, alpha: number, st: RenderSettings, x0: number, y0: number, x1: number, y1: number): void {
    const ctx = this.ctx;
    for (let i = 0; i < g.enemyCount; i++) {
      const e = g.enemies[i];
      if (e.dead) continue;
      const x = e.px + (e.x - e.px) * alpha;
      const y = e.py + (e.y - e.py) * alpha;
      if (x < x0 - 60 || x > x1 + 60 || y < y0 - 60 || y > y1 + 60) continue;
      if (e.boss) {
        this.drawBoss(g, e, x, y, st);
        continue;
      }
      const sp = this.enemySprite(e.kind);
      if (!sp) continue;
      const s = sp.size;
      if (e.kind === "rootkit") ctx.globalAlpha = st.reducedMotion ? (e.vis > 0.5 ? 0.9 : 0.3) : e.vis;
      const img = e.flash > 0 ? sp.white : sp.img;
      if (e.kind === "robak") {
        // robak obrocony w kierunku ruchu
        const a = Math.atan2(e.y - e.py, e.x - e.px);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(a);
        ctx.drawImage(img, -s / 2, -s / 2, s, s);
        ctx.restore();
      } else {
        // lekkie "oddychanie" - roj nie wyglada jak naklejki
        const wob = st.reducedMotion ? 1 : 1 + Math.sin(g.time * 8 + e.seed * 20) * 0.05;
        const ws = s * wob;
        ctx.drawImage(img, x - ws / 2, y - ws / 2, ws, ws);
      }
      if (e.slowT > 0 && e.slowF < 0.9) {
        ctx.strokeStyle = "rgba(250,204,21,0.6)";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, e.r + 3, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      if (e.maxHp > 60 && e.hp < e.maxHp) {
        ctx.fillStyle = "rgba(0,0,0,0.5)";
        ctx.fillRect(x - e.r, y - e.r - 8, e.r * 2, 3);
        ctx.fillStyle = "#f87171";
        ctx.fillRect(x - e.r, y - e.r - 8, (e.r * 2 * Math.max(0, e.hp)) / e.maxHp, 3);
      }
    }
  }

  private drawBoss(g: Game, e: Enemy, x: number, y: number, st: RenderSettings): void {
    const ctx = this.ctx;
    const flash = e.flash > 0;
    if (e.kind === "botnet") {
      // wezel sieci z krazacymi zainfekowanymi komputerami
      const rot = g.time * (e.phase ? 1.4 : 0.8);
      const col = e.phase ? "#f87171" : "#4ade80";
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {
        const a = rot + (i / 6) * Math.PI * 2;
        const nx = x + Math.cos(a) * (e.r + 18);
        const ny = y + Math.sin(a) * (e.r + 18);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(nx, ny);
        ctx.stroke();
        ctx.fillStyle = flash ? "#fff" : "#1e293b";
        ctx.fillRect(nx - 9, ny - 7, 18, 13);
        ctx.fillStyle = flash ? "#fff" : col;
        ctx.fillRect(nx - 7, ny - 5, 14, 8);
      }
      const gr = ctx.createRadialGradient(x - 10, y - 10, 4, x, y, e.r);
      gr.addColorStop(0, flash ? "#ffffff" : "#334155");
      gr.addColorStop(1, flash ? "#ffffff" : "#020617");
      ctx.fillStyle = gr;
      ctx.beginPath();
      ctx.arc(x, y, e.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.font = "bold 13px Consolas, 'Courier New', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("C&C", x, y);
      return;
    }
    // Zero-Day: czarny romb z glitchem (przesuniete kanaly RGB)
    const r = e.r;
    const gl = st.reducedMotion ? 0 : Math.sin(g.time * 37) * (e.phase ? 4 : 2);
    const diamond = (dx: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x + dx, y - r);
      ctx.lineTo(x + dx + r, y);
      ctx.lineTo(x + dx, y + r);
      ctx.lineTo(x + dx - r, y);
      ctx.closePath();
      ctx.fill();
    };
    if (gl !== 0) {
      diamond(-gl, "rgba(239,68,68,0.6)");
      diamond(gl, "rgba(34,211,238,0.6)");
    }
    diamond(0, flash ? "#ffffff" : "#0a0a0a");
    ctx.strokeStyle = e.phase ? "#fb7185" : "#f43f5e";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = "#f43f5e";
    ctx.font = "bold 22px Consolas, 'Courier New', monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("0", x, y + 1);
  }

  private drawEnemyBullets(g: Game): void {
    const ctx = this.ctx;
    for (const b of g.ebullets.items) {
      if (!b.active) continue;
      if (b.kind === 0) {
        ctx.drawImage(this.glowWhite, b.x - 12, b.y - 12, 24, 24);
        ctx.fillStyle = "#f97316";
        ctx.fillRect(b.x - 5, b.y - 5, 10, 10);
        ctx.fillStyle = "#fff7ed";
        ctx.fillRect(b.x - 2, b.y - 2, 4, 4);
      } else {
        // okienko reklamowe: im starsze, tym bardziej natarczywe
        const stopped = b.age >= b.moveT;
        ctx.fillStyle = "#fff";
        ctx.strokeStyle = stopped ? "#be185d" : "#86198f";
        ctx.lineWidth = stopped ? 2 : 1.5;
        ctx.fillRect(b.x - 16, b.y - 12, 32, 24);
        ctx.strokeRect(b.x - 16, b.y - 12, 32, 24);
        ctx.fillStyle = "#d946ef";
        ctx.fillRect(b.x - 16, b.y - 12, 32, 7);
        ctx.fillStyle = "#ef4444";
        ctx.fillRect(b.x + 10, b.y - 11, 5, 5);
        ctx.fillStyle = "#111";
        ctx.font = "bold 7px Tahoma, Verdana, sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("WYGRANA!", b.x, b.y + 2);
        ctx.fillStyle = "#cbd5e1";
        ctx.fillRect(b.x - 6, b.y + 6, 12, 4);
      }
    }
  }

  private drawPlayer(g: Game, x: number, y: number, st: RenderSettings): void {
    const ctx = this.ctx;
    const p = g.player;
    if (g.mode === "dead") return;
    ctx.globalCompositeOperation = "lighter";
    ctx.drawImage(this.glowCyan, x - 46, y - 46, 92, 92);
    ctx.globalCompositeOperation = "source-over";
    // migotanie w czasie nietykalnosci - w trybie ograniczonego ruchu tylko polprzezroczystosc
    if (p.iT > 0 && p.dashT <= 0) {
      ctx.globalAlpha = st.reducedMotion ? 0.6 : Math.floor(g.time * 20) % 2 ? 0.35 : 0.9;
    }
    // tarcza z ptaszkiem - "proces ochrony"
    const hurt = p.hurtT > 0;
    const gr = ctx.createLinearGradient(x, y - 14, x, y + 14);
    gr.addColorStop(0, hurt ? "#fecaca" : "#7dd3fc");
    gr.addColorStop(1, hurt ? "#dc2626" : "#1d4ed8");
    ctx.fillStyle = gr;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - 15);
    ctx.lineTo(x + 12, y - 10);
    ctx.quadraticCurveTo(x + 12, y + 8, x, y + 15);
    ctx.quadraticCurveTo(x - 12, y + 8, x - 12, y - 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = "#bbf7d0";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x - 5, y);
    ctx.lineTo(x - 1, y + 4);
    ctx.lineTo(x + 6, y - 5);
    ctx.stroke();
    // znacznik kierunku - tam poleci Latka
    ctx.fillStyle = "rgba(255,255,255,0.85)";
    const fx = p.fx;
    const fy = p.fy;
    ctx.beginPath();
    ctx.moveTo(x + fx * 24, y + fy * 24);
    ctx.lineTo(x + fx * 17 - fy * 5, y + fy * 17 + fx * 5);
    ctx.lineTo(x + fx * 17 + fy * 5, y + fy * 17 - fx * 5);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  private drawShields(g: Game): void {
    const ctx = this.ctx;
    const n = g.shieldGeometry(this.shieldBuf);
    const dmz = g.weapons.has("dmz");
    for (let i = 0; i < n; i++) {
      const x = this.shieldBuf[i * 3];
      const y = this.shieldBuf[i * 3 + 1];
      const r = this.shieldBuf[i * 3 + 2];
      // ceglany murek - firewall doslownie
      ctx.fillStyle = dmz ? "#f97316" : "#fb923c";
      ctx.strokeStyle = "#7c2d12";
      ctx.lineWidth = 1.5;
      roundRect(ctx, x - r, y - r * 0.8, r * 2, r * 1.6, 3);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - r, y);
      ctx.lineTo(x + r, y);
      ctx.moveTo(x, y - r * 0.8);
      ctx.lineTo(x, y);
      ctx.moveTo(x - r * 0.5, y);
      ctx.lineTo(x - r * 0.5, y + r * 0.8);
      ctx.moveTo(x + r * 0.5, y);
      ctx.lineTo(x + r * 0.5, y + r * 0.8);
      ctx.stroke();
    }
  }

  private drawProjectiles(g: Game, alpha: number): void {
    const ctx = this.ctx;
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (const b of g.projectiles.items) {
      if (!b.active) continue;
      const x = b.px + (b.x - b.px) * alpha;
      const y = b.py + (b.y - b.py) * alpha;
      const tail = b.kind === 1 ? 0.05 : 0.035;
      ctx.strokeStyle = b.kind === 1 ? "#22d3ee" : "#38bdf8";
      ctx.lineWidth = b.kind === 1 ? 6 : 4;
      ctx.beginPath();
      ctx.moveTo(x - b.vx * tail, y - b.vy * tail);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.strokeStyle = "#e0f2fe";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.lineCap = "butt";
    ctx.globalCompositeOperation = "source-over";
  }

  private drawFxOver(g: Game): void {
    const ctx = this.ctx;
    for (const f of g.fx.items) {
      if (!f.active || f.kind === "pulse") continue;
      const t = f.life / f.maxLife;
      if (f.kind === "beam") {
        ctx.globalAlpha = t;
        ctx.lineCap = "round";
        ctx.strokeStyle = "rgba(74,222,128,0.55)";
        ctx.lineWidth = f.w * 1.6;
        ctx.beginPath();
        ctx.moveTo(f.x, f.y);
        ctx.lineTo(f.x2, f.y2);
        ctx.stroke();
        ctx.strokeStyle = "#f0fdf4";
        ctx.lineWidth = f.w * 0.45;
        ctx.stroke();
        ctx.lineCap = "butt";
      } else if (f.kind === "chain") {
        ctx.globalAlpha = t;
        ctx.strokeStyle = "#a5b4fc";
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < f.n; i++) {
          const px = f.pts[i * 2];
          const py = f.pts[i * 2 + 1];
          if (i === 0) {
            ctx.moveTo(px, py);
            continue;
          }
          // poszarpany odcinek: dwa posrednie punkty z deterministycznym szumem
          const qx = f.pts[i * 2 - 2];
          const qy = f.pts[i * 2 - 1];
          for (let s = 1; s <= 2; s++) {
            const u = s / 3;
            const j = Math.sin(i * 12.9 + s * 78.2 + this.frame * 0.7) * 9;
            ctx.lineTo(qx + (px - qx) * u + j, qy + (py - qy) * u - j);
          }
          ctx.lineTo(px, py);
        }
        ctx.stroke();
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1;
        ctx.stroke();
      } else if (f.kind === "ring") {
        ctx.globalAlpha = t;
        ctx.strokeStyle = hex(f.color);
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * (1 - t * 0.7), 0, Math.PI * 2);
        ctx.stroke();
      } else if (f.kind === "telegraph") {
        ctx.globalAlpha = 0.5 + 0.5 * Math.sin(f.life * 30);
        ctx.strokeStyle = "#f43f5e";
        ctx.lineWidth = 3;
        const r = f.r * (0.6 + t * 0.6);
        ctx.beginPath();
        ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
        ctx.moveTo(f.x - r - 8, f.y);
        ctx.lineTo(f.x + r + 8, f.y);
        ctx.moveTo(f.x, f.y - r - 8);
        ctx.lineTo(f.x, f.y + r + 8);
        ctx.stroke();
      } else if (f.kind === "blink") {
        ctx.globalAlpha = t * 0.8;
        ctx.strokeStyle = hex(f.color);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * (2 - t), 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawParticles(g: Game): void {
    const ctx = this.ctx;
    let lastColor = -1;
    for (const p of g.particles.items) {
      if (!p.active) continue;
      if (p.color !== lastColor) {
        ctx.fillStyle = hex(p.color);
        lastColor = p.color;
      }
      ctx.globalAlpha = Math.min(1, (p.life / p.maxLife) * 1.5);
      const s = p.size;
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }

  private drawTexts(g: Game): void {
    const ctx = this.ctx;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3;
    ctx.strokeStyle = "rgba(0,0,0,0.7)";
    for (const t of g.texts.items) {
      if (!t.active) continue;
      ctx.globalAlpha = Math.min(1, t.life * 4);
      ctx.font = t.crit ? "bold 16px Tahoma, Verdana, sans-serif" : "bold 11px Tahoma, Verdana, sans-serif";
      ctx.strokeText(t.text, t.x, t.y);
      ctx.fillStyle = t.crit ? "#fde047" : "#ffffff";
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.globalAlpha = 1;
  }

  private drawBossPointer(g: Game): void {
    const b = g.boss;
    if (!b || b.dead) return;
    const ctx = this.ctx;
    const sx = (b.x - this.camX) * this.scale + this.cssW / 2;
    const sy = (b.y - this.camY) * this.scale + this.cssH / 2;
    const m = 26;
    if (sx > m && sx < this.cssW - m && sy > m && sy < this.cssH - m) return;
    const cx = this.cssW / 2;
    const cy = this.cssH / 2;
    const a = Math.atan2(sy - cy, sx - cx);
    const ex = Math.max(m, Math.min(this.cssW - m, cx + Math.cos(a) * this.cssW));
    const ey = Math.max(m, Math.min(this.cssH - m, cy + Math.sin(a) * this.cssH));
    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(a);
    ctx.fillStyle = "#ef4444";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-8, -10);
    ctx.lineTo(-8, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawJoystick(j: JoyView): void {
    const ctx = this.ctx;
    ctx.globalAlpha = 0.5;
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(j.ox, j.oy, 48, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "#93c5fd";
    ctx.beginPath();
    ctx.arc(j.ox + j.x * 48, j.oy + j.y * 48, 20, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}
