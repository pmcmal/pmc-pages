// Klej miedzy silnikiem a przegladarka: petla requestAnimationFrame ze stalym
// krokiem symulacji, renderer, dzwiek, sterowanie i throttlowany (~10 Hz)
// snapshot dla HUD-u w React. React nigdy nie renderuje sie co klatke -
// przy 60+ FPS i setkach encji to by zabijalo wydajnosc na telefonach.

import { Game, type HudSnapshot } from "./engine";
import { Renderer } from "./render";
import { Sfx } from "./audio";
import { InputController } from "./input";
import { TICK } from "./types";
import type { RunStats } from "./types";

export type Phase = "menu" | "playing" | "paused" | "levelup" | "dead" | "victory";

export interface Settings {
  volume: number;
  shake: boolean;
  damageNumbers: boolean;
  reducedMotion: boolean;
}

export interface ClientCallbacks {
  onHud: (h: HudSnapshot) => void;
  onPhase: (p: Phase, stats: RunStats | null) => void;
}

const MAX_STEPS_PER_FRAME = 8;
const HUD_INTERVAL = 100;

export class KwarantannaClient {
  game: Game;
  phase: Phase = "menu";
  private readonly renderer: Renderer;
  private readonly sfx = new Sfx();
  private readonly input: InputController;
  private readonly wrap: HTMLElement;
  private readonly cb: ClientCallbacks;
  private settings: Settings;
  private raf = 0;
  private last = 0;
  private acc = 0;
  private lastHud = 0;
  private view = { w: 1000, h: 640 };
  private readonly ro: ResizeObserver;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement, wrap: HTMLElement, cb: ClientCallbacks, settings: Settings) {
    this.wrap = wrap;
    this.cb = cb;
    this.settings = { ...settings };
    this.renderer = new Renderer(canvas);
    this.game = this.newGame();
    this.input = new InputController(wrap, {
      onDash: () => this.dash(),
      onPause: () => this.togglePause(),
      onGesture: () => this.sfx.unlock(),
    });
    this.sfx.setVolume(settings.volume);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(wrap);
    this.resize();
    document.addEventListener("visibilitychange", this.onHidden);
    window.addEventListener("blur", this.onBlur);
    this.raf = requestAnimationFrame(this.loop);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    document.removeEventListener("visibilitychange", this.onHidden);
    window.removeEventListener("blur", this.onBlur);
    this.input.dispose();
    this.sfx.dispose();
  }

  // ------------------------------------------------------------ sterowanie stanem

  start(): void {
    this.sfx.unlock();
    this.game = this.newGame();
    this.renderer.snapCamera(this.game);
    this.acc = 0;
    this.setPhase("playing");
  }

  toMenu(): void {
    this.game = this.newGame();
    this.renderer.snapCamera(this.game);
    this.setPhase("menu");
  }

  togglePause(): void {
    if (this.phase === "playing") this.pause();
    else if (this.phase === "paused") this.resume();
  }

  pause(): void {
    if (this.phase !== "playing") return;
    this.setPhase("paused");
  }

  resume(): void {
    if (this.phase !== "paused") return;
    this.sfx.unlock();
    this.acc = 0;
    this.setPhase("playing");
  }

  choose(index: number): void {
    if (this.phase !== "levelup") return;
    this.game.chooseUpgrade(index);
    this.drainEvents();
    if (this.game.mode === "playing") {
      this.acc = 0;
      this.setPhase("playing");
    } else {
      // kolejny zalegly awans - odswiezamy karty
      this.emitHud();
      this.cb.onPhase("levelup", null);
    }
  }

  continueEndless(): void {
    if (this.phase !== "victory") return;
    this.game.continueEndless();
    this.acc = 0;
    this.setPhase("playing");
  }

  dash(): void {
    if (this.phase === "playing") this.game.input.dash = true;
  }

  setSettings(s: Settings): void {
    this.settings = { ...s };
    this.sfx.setVolume(s.volume);
    this.game.fxOpts.damageNumbers = s.damageNumbers;
    this.game.fxOpts.reducedMotion = s.reducedMotion;
  }

  get touchUsed(): boolean {
    return this.input.touchUsed;
  }

  // ------------------------------------------------------------ wnetrze

  private newGame(): Game {
    const g = new Game({
      fx: { damageNumbers: this.settings.damageNumbers, reducedMotion: this.settings.reducedMotion },
      viewW: this.view.w,
      viewH: this.view.h,
    });
    return g;
  }

  private resize(): void {
    const r = this.wrap.getBoundingClientRect();
    this.view = this.renderer.resize(r.width, r.height);
    this.game.setView(this.view.w, this.view.h);
  }

  private setPhase(p: Phase): void {
    this.phase = p;
    this.input.active = p === "playing";
    if (p !== "playing") this.input.clear();
    const stats = p === "dead" || p === "victory" ? this.game.runStats() : null;
    this.emitHud();
    this.cb.onPhase(p, stats);
  }

  private emitHud(): void {
    this.lastHud = performance.now();
    this.cb.onHud(this.game.snapshot());
  }

  private drainEvents(): void {
    const g = this.game;
    for (let i = 0; i < g.eventCount; i++) this.sfx.play(g.events[i].type);
    g.eventCount = 0;
  }

  private readonly onHidden = (): void => {
    if (document.hidden) this.pause();
  };

  private readonly onBlur = (): void => {
    this.pause();
  };

  private readonly loop = (ts: number): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    // limit 0.25 s: po powrocie z innej karty nie nadrabiamy minut symulacji naraz
    const dt = this.last ? Math.min(0.25, (ts - this.last) / 1000) : TICK;
    this.last = ts;
    const g = this.game;

    if (this.phase === "playing") {
      this.input.read(g.input);
      this.acc += dt;
      let steps = 0;
      while (this.acc >= TICK && steps < MAX_STEPS_PER_FRAME) {
        g.step(TICK);
        this.drainEvents();
        this.acc -= TICK;
        steps++;
        if (g.mode !== "playing") break;
      }
      // przy zbyt wolnym urzadzeniu zwalniamy gre zamiast "spirali smierci"
      if (steps === MAX_STEPS_PER_FRAME) this.acc = 0;
      if (g.mode === "levelup") this.setPhase("levelup");
      else if (g.mode === "dead") this.setPhase("dead");
      else if (g.mode === "victory") this.setPhase("victory");
    }

    const alpha = this.phase === "playing" ? Math.min(1, this.acc / TICK) : 1;
    this.renderer.draw(g, alpha, dt, this.settings, this.phase === "playing" ? this.input.joystick() : null);

    if (this.phase === "playing" && ts - this.lastHud >= HUD_INTERVAL) this.emitHud();
  };
}
