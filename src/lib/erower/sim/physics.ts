// Stale fizyki wspolne dla bike.ts (szacowany zasieg) i ride.ts (jazda).
// Jedno miejsce = zasieg w garazu zgadza sie z tym, co gracz zobaczy na trasie.
import type { Surface } from "../types";

export const RIDER_MASS = 80;
export const G = 9.81;
export const AIR_DENSITY = 1.2;
export const LEG_POWER = 130;
/** Ulamek mocy maks. silnika dla poziomow wspomagania 0..5. */
export const ASSIST_FRACTIONS = [0, 0.2, 0.35, 0.55, 0.75, 1] as const;
export const CRR: Record<Surface, number> = { asphalt: 0.006, gravel: 0.012, dirt: 0.018, grass: 0.035 };

export function assistFraction(level: number): number {
  const i = Math.min(5, Math.max(0, Math.round(level)));
  return ASSIST_FRACTIONS[i];
}
