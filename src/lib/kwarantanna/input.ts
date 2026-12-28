// Sterowanie: klawiatura (WSAD/strzalki, spacja, P/Esc) i dotyk
// (wirtualny drazek na lewej polowie, tapniecie prawej polowy lub podwojne
// tapniecie = zryw). Klawisze czytamy po e.code, zeby WSAD dzialalo tak samo
// niezaleznie od ukladu klawiatury.

export interface InputCallbacks {
  onDash: () => void;
  onPause: () => void;
  /** dowolny gest uzytkownika - odblokowanie AudioContext */
  onGesture: () => void;
}

const UP = new Set(["KeyW", "ArrowUp"]);
const DOWN = new Set(["KeyS", "ArrowDown"]);
const LEFT = new Set(["KeyA", "ArrowLeft"]);
const RIGHT = new Set(["KeyD", "ArrowRight"]);
const JOY_MAX = 48;

// Suwak glosnosci i checkboxy w panelu pauzy zostaja w fokusie - to nie jest
// pisanie tekstu, wiec P/Esc i sterowanie maja dalej dzialac.
const NON_TEXT_INPUTS = new Set(["range", "checkbox", "radio", "button", "submit", "reset", "color"]);
const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  if (!el) return false;
  if (el.tagName === "INPUT") return !NON_TEXT_INPUTS.has((el as HTMLInputElement).type);
  return el.isContentEditable || ["TEXTAREA", "SELECT"].includes(el.tagName);
};

export class InputController {
  private readonly keys = new Set<string>();
  private joyId = -1;
  private joyOx = 0;
  private joyOy = 0;
  private joyX = 0;
  private joyY = 0;
  private lastTapT = 0;
  private lastTapX = 0;
  private lastTapY = 0;
  /** gdy false, klawisze ruchu nie sa przechwytywane (np. w menu) */
  active = false;
  touchUsed = false;

  private readonly el: HTMLElement;
  private readonly cb: InputCallbacks;

  constructor(el: HTMLElement, cb: InputCallbacks) {
    this.el = el;
    this.cb = cb;
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.clear);
    el.addEventListener("pointerdown", this.onPointerDown);
    el.addEventListener("pointermove", this.onPointerMove);
    el.addEventListener("pointerup", this.onPointerUp);
    el.addEventListener("pointercancel", this.onPointerUp);
  }

  dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.clear);
    this.el.removeEventListener("pointerdown", this.onPointerDown);
    this.el.removeEventListener("pointermove", this.onPointerMove);
    this.el.removeEventListener("pointerup", this.onPointerUp);
    this.el.removeEventListener("pointercancel", this.onPointerUp);
    this.clear();
  }

  /** Wektor ruchu (y w dol, jak w swiecie gry). */
  read(out: { mx: number; my: number }): void {
    let x = 0;
    let y = 0;
    for (const k of this.keys) {
      if (UP.has(k)) y -= 1;
      if (DOWN.has(k)) y += 1;
      if (LEFT.has(k)) x -= 1;
      if (RIGHT.has(k)) x += 1;
    }
    if (this.joyId >= 0) {
      x += this.joyX;
      y += this.joyY;
    }
    const l = Math.sqrt(x * x + y * y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    out.mx = x;
    out.my = y;
  }

  joystick(): { ox: number; oy: number; x: number; y: number } | null {
    if (this.joyId < 0) return null;
    return { ox: this.joyOx, oy: this.joyOy, x: this.joyX, y: this.joyY };
  }

  readonly clear = (): void => {
    this.keys.clear();
    this.joyId = -1;
    this.joyX = this.joyY = 0;
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (isTyping(e.target) || e.ctrlKey || e.altKey || e.metaKey) return;
    const c = e.code;
    if (c === "KeyP" || c === "Escape") {
      this.cb.onPause();
      return;
    }
    if (!this.active) return;
    this.cb.onGesture();
    if (c === "Space") {
      e.preventDefault();
      if (!e.repeat) this.cb.onDash();
      return;
    }
    if (UP.has(c) || DOWN.has(c) || LEFT.has(c) || RIGHT.has(c)) {
      // strzalki inaczej przewijalyby strone podczas gry
      e.preventDefault();
      this.keys.add(c);
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.cb.onGesture();
    if (!this.active) return;
    // Przyciski HUD-u (pauza, ZRYW) maja wlasna obsluge. stopPropagation w
    // React nic tu nie da - ten natywny nasluch na wrapperze odpala sie przed
    // delegacja Reacta na korzeniu, wiec pauza robila przy okazji zryw.
    if (e.target instanceof Element && e.target.closest("button")) return;
    if (e.pointerType !== "mouse") this.touchUsed = true;
    const rect = this.el.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    const now = performance.now();
    const dbl = now - this.lastTapT < 300 && Math.abs(lx - this.lastTapX) < 50 && Math.abs(ly - this.lastTapY) < 50;
    this.lastTapT = now;
    this.lastTapX = lx;
    this.lastTapY = ly;
    if (dbl) this.cb.onDash();
    if (lx < rect.width / 2) {
      if (this.joyId >= 0) return;
      this.joyId = e.pointerId;
      this.joyOx = lx;
      this.joyOy = ly;
      this.joyX = this.joyY = 0;
      try {
        this.el.setPointerCapture(e.pointerId);
      } catch {
        // niektore przegladarki odrzucaja capture dla syntetycznych zdarzen
      }
    } else if (!dbl) {
      this.cb.onDash();
    }
    e.preventDefault();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.joyId) return;
    const rect = this.el.getBoundingClientRect();
    let dx = (e.clientX - rect.left - this.joyOx) / JOY_MAX;
    let dy = (e.clientY - rect.top - this.joyOy) / JOY_MAX;
    const l = Math.sqrt(dx * dx + dy * dy);
    if (l > 1) {
      dx /= l;
      dy /= l;
    }
    // martwa strefa - drgniecie kciuka nie powinno ruszac postacia
    if (l < 0.12) dx = dy = 0;
    this.joyX = dx;
    this.joyY = dy;
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.joyId) return;
    this.joyId = -1;
    this.joyX = this.joyY = 0;
    try {
      if (this.el.hasPointerCapture(e.pointerId)) this.el.releasePointerCapture(e.pointerId);
    } catch {
      // ignorujemy - capture mogl juz zostac zwolniony przez przegladarke
    }
  };
}
