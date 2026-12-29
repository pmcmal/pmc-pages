// ZASLEPKA (worker "sim" podmienia): zapis gry.
import type { SaveState } from "../types";

export function newGame(): SaveState {
  return {
    version: 1, money: 300, build: { frame: null, motor: null, battery: null, controller: null, tires: null },
    inventory: [], market: [], completedChallenges: [], bestDistance: 0, ridesCount: 0, bikesSold: 0, nextId: 1,
  };
}
export function loadSave(): SaveState {
  return newGame();
}
export function storeSave(_save: SaveState): void {}
