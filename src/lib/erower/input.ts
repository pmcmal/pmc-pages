// Wejscie jazdy: klawiatura, pad (Gamepad API) i dotyk -> RideInput. Logika
// mapowania jest w czystych funkcjach (testy), a klasa tylko podpina zdarzenia.
// Ignorujemy pola edycji i skroty z Ctrl/Alt/Meta, zeby nie gryzc sie
// z przegladarka ani z reszta strony.
import type { RideInput } from "./types";

export interface Axes {
  steer: number;
  pedal: number;
  brake: number;
}

export const MAX_ASSIST = 5;

const LEFT = ["KeyA", "ArrowLeft"];
const RIGHT = ["KeyD", "ArrowRight"];
const PEDAL = ["KeyW", "ArrowUp"];
const BRAKE = ["KeyS", "ArrowDown"];
/** Klawisze, ktorym blokujemy domyslna akcje przegladarki (przewijanie strony itp.). */
const HANDLED = new Set([...LEFT, ...RIGHT, ...PEDAL, ...BRAKE, "KeyQ", "KeyE", "Escape", "Space"]);

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Wcisniete klawisze (KeyboardEvent.code) -> osie. Lewo + prawo znosza sie do zera. */
export function keysToAxes(held: ReadonlySet<string>): Axes {
  const any = (codes: string[]) => codes.some((c) => held.has(c));
  return {
    steer: (any(RIGHT) ? 1 : 0) - (any(LEFT) ? 1 : 0),
    pedal: any(PEDAL) ? 1 : 0,
    brake: any(BRAKE) ? 1 : 0,
  };
}

/** Klawisz zmiany wspomagania: zwraca nowy poziom albo null, gdy klawisz nie dotyczy wspomagania. */
export function assistForKey(code: string, current: number): number | null {
  if (code === "KeyQ") return clamp(current - 1, 0, MAX_ASSIST);
  if (code === "KeyE") return clamp(current + 1, 0, MAX_ASSIST);
  const m = /^(?:Digit|Numpad)([0-5])$/.exec(code);
  return m ? Number(m[1]) : null;
}

/** Martwa strefa galki: ponizej progu 0, powyzej przeskalowane do pelnego zakresu. */
export function applyDeadzone(v: number, dz = 0.15): number {
  const a = Math.abs(v);
  if (a <= dz) return 0;
  return Math.sign(v) * Math.min(1, (a - dz) / (1 - dz));
}

/** Minimalny ksztalt Gamepad (pozwala testowac bez przegladarki). */
export interface PadLike {
  axes: ReadonlyArray<number>;
  buttons: ReadonlyArray<{ pressed: boolean; value: number }>;
}

/** Uklad standardowy: lewa galka X = skret, RT (7) = pedal, LT (6) = hamulec. */
export function padToAxes(pad: PadLike): Axes {
  const trigger = (i: number) => {
    const b = pad.buttons[i];
    return b ? clamp(b.value || (b.pressed ? 1 : 0), 0, 1) : 0;
  };
  return { steer: applyDeadzone(pad.axes[0] ?? 0), pedal: trigger(7), brake: trigger(6) };
}

/** Laczy zrodla: skret sumowany i obciety, pedal i hamulec to maksimum. */
export function mergeAxes(...sources: Axes[]): Axes {
  return {
    steer: clamp(sources.reduce((a, s) => a + s.steer, 0), -1, 1),
    pedal: Math.max(0, ...sources.map((s) => s.pedal)),
    brake: Math.max(0, ...sources.map((s) => s.brake)),
  };
}

/** Czy zdarzenie pochodzi z pola edycji (wtedy nie przejmujemy klawiszy). */
export function isEditableTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el !== "object") return false;
  return !!el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName ?? "");
}

export interface RideInputOptions {
  onPause: () => void;
  initialAssist?: number;
}

export class RideInputController {
  private held = new Set<string>();
  private touchAxes: Axes = { steer: 0, pedal: 0, brake: 0 };
  private level: number;
  private enabled = true;
  private padPrev = { lb: false, rb: false, start: false };
  private attached = false;

  constructor(private readonly opts: RideInputOptions) {
    this.level = clamp(opts.initialAssist ?? 2, 0, MAX_ASSIST);
  }

  get assist() {
    return this.level;
  }

  setAssist(level: number) {
    this.level = clamp(Math.round(level), 0, MAX_ASSIST);
  }

  /** Wylaczone (np. w pauzie): zerujemy wcisniete klawisze, zostaje tylko Esc. */
  setEnabled(on: boolean) {
    this.enabled = on;
    if (!on) {
      this.held.clear();
      this.touchAxes = { steer: 0, pedal: 0, brake: 0 };
    }
  }

  setTouch(axes: Partial<Axes>) {
    Object.assign(this.touchAxes, axes);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey || isEditableTarget(e.target)) return;
    const code = e.code;
    if (code === "Escape") {
      if (!e.repeat) this.opts.onPause();
      e.preventDefault();
      return;
    }
    if (!this.enabled) return;
    if (HANDLED.has(code)) e.preventDefault();
    const next = assistForKey(code, this.level);
    if (next !== null) {
      if (!e.repeat) this.level = next;
      e.preventDefault();
      return;
    }
    // spacja = pedaluj (wygodne dla leworeczmych), ale nie dla fokusowanego przycisku
    if (code === "Space") this.held.add("KeyW");
    else this.held.add(code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.held.delete(e.code);
    if (e.code === "Space") this.held.delete("KeyW");
  };

  private onBlur = () => this.held.clear();

  attach() {
    if (this.attached) return;
    this.attached = true;
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
  }

  detach() {
    if (!this.attached) return;
    this.attached = false;
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.held.clear();
  }

  /** Pad: pierwszy podlaczony. Krawedzie przyciskow LB/RB/Start wykrywamy tu, bo pad nie wysyla zdarzen. */
  private readPad(): Axes {
    const pads = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = Array.from(pads).find((p) => !!p && p.connected);
    if (!pad) return { steer: 0, pedal: 0, brake: 0 };
    const lb = !!pad.buttons[4]?.pressed;
    const rb = !!pad.buttons[5]?.pressed;
    const start = !!pad.buttons[9]?.pressed;
    if (start && !this.padPrev.start) this.opts.onPause();
    if (this.enabled) {
      if (lb && !this.padPrev.lb) this.level = clamp(this.level - 1, 0, MAX_ASSIST);
      if (rb && !this.padPrev.rb) this.level = clamp(this.level + 1, 0, MAX_ASSIST);
    }
    this.padPrev = { lb, rb, start };
    return this.enabled ? padToAxes(pad) : { steer: 0, pedal: 0, brake: 0 };
  }

  /** Aktualny RideInput z wszystkich zrodel (wolac raz na krok symulacji lub klatke). */
  read(): RideInput {
    const axes = this.enabled
      ? mergeAxes(keysToAxes(this.held), this.touchAxes, this.readPad())
      : (this.readPad(), { steer: 0, pedal: 0, brake: 0 });
    return { steer: axes.steer, pedal: axes.pedal, brake: axes.brake, assist: this.level };
  }
}
