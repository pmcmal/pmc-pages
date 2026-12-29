import { describe, expect, it } from "vitest";
import { applyDeadzone, assistForKey, keysToAxes, mergeAxes, padToAxes, isEditableTarget } from "./input";

describe("keysToAxes", () => {
  it("WASD i strzalki", () => {
    expect(keysToAxes(new Set(["KeyW"]))).toEqual({ steer: 0, pedal: 1, brake: 0 });
    expect(keysToAxes(new Set(["ArrowUp", "ArrowRight"]))).toEqual({ steer: 1, pedal: 1, brake: 0 });
    expect(keysToAxes(new Set(["KeyA", "KeyS"]))).toEqual({ steer: -1, pedal: 0, brake: 1 });
  });
  it("lewo i prawo razem sie znosza", () => {
    expect(keysToAxes(new Set(["KeyA", "KeyD"])).steer).toBe(0);
    expect(keysToAxes(new Set(["ArrowLeft", "KeyD"])).steer).toBe(0);
  });
  it("brak klawiszy = zera", () => {
    expect(keysToAxes(new Set())).toEqual({ steer: 0, pedal: 0, brake: 0 });
  });
});

describe("assistForKey", () => {
  it("Q/E zmieniaja o 1 w granicach 0..5", () => {
    expect(assistForKey("KeyE", 2)).toBe(3);
    expect(assistForKey("KeyQ", 2)).toBe(1);
    expect(assistForKey("KeyE", 5)).toBe(5);
    expect(assistForKey("KeyQ", 0)).toBe(0);
  });
  it("cyfry ustawiaja poziom bezposrednio", () => {
    expect(assistForKey("Digit4", 1)).toBe(4);
    expect(assistForKey("Numpad0", 3)).toBe(0);
    expect(assistForKey("Digit6", 3)).toBeNull();
  });
  it("inne klawisze: null", () => {
    expect(assistForKey("KeyW", 2)).toBeNull();
  });
});

describe("applyDeadzone", () => {
  it("martwa strefa zeruje male wychylenia", () => {
    expect(applyDeadzone(0.1)).toBe(0);
    expect(applyDeadzone(-0.14)).toBe(0);
  });
  it("pelne wychylenie daje +-1, srodek zakresu rosnie liniowo", () => {
    expect(applyDeadzone(1)).toBeCloseTo(1);
    expect(applyDeadzone(-1)).toBeCloseTo(-1);
    expect(applyDeadzone(0.575)).toBeCloseTo(0.5);
  });
});

describe("padToAxes", () => {
  const btn = (value: number) => ({ pressed: value > 0.5, value });
  it("galka, RT i LT", () => {
    const buttons = Array.from({ length: 10 }, () => btn(0));
    buttons[7] = btn(0.8);
    buttons[6] = btn(0.3);
    const a = padToAxes({ axes: [0.6, 0], buttons });
    expect(a.steer).toBeGreaterThan(0.4);
    expect(a.pedal).toBeCloseTo(0.8);
    expect(a.brake).toBeCloseTo(0.3);
  });
  it("pad bez przyciskow nie wywala", () => {
    expect(padToAxes({ axes: [], buttons: [] })).toEqual({ steer: 0, pedal: 0, brake: 0 });
  });
});

describe("mergeAxes", () => {
  it("skret sumuje i obcina, reszta to maksimum", () => {
    const m = mergeAxes({ steer: 0.8, pedal: 0.2, brake: 0 }, { steer: 0.7, pedal: 1, brake: 0.4 });
    expect(m).toEqual({ steer: 1, pedal: 1, brake: 0.4 });
  });
});

describe("isEditableTarget", () => {
  it("pola edycji tak, reszta nie", () => {
    expect(isEditableTarget({ tagName: "INPUT" } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: "TEXTAREA" } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: "DIV", isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(isEditableTarget({ tagName: "BUTTON" } as unknown as EventTarget)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});
