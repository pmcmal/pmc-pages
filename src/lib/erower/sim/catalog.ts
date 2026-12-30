// Katalog czesci e-rowerka (tabela z docs/gra-erower.md) + fabryka instancji.
// Dane w jednym miejscu, zeby balans (test w balance.test.ts) stroic tylko tu i w ride.ts.
import type {
  BatteryPart, ControllerPart, FramePart, MotorPart, Part, PartSlot, TiresPart,
} from "../types";

export type Tier = 0 | 1 | 2 | 3;

type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;
/** Czesc bez pol, ktore nadaje dopiero instancja (id, stan). */
export type PartTemplate = DistributiveOmit<Part, "id" | "condition">;

export interface CatalogEntry {
  tier: Tier;
  /** Stan nowo wydanej czesci "z puli startowej" (nie z targu, tam losujemy). */
  defaultCondition: number;
  part: PartTemplate;
}

const nameKey = (id: string) => `erower.parts.${id}`;

const frame = (
  id: string, tier: Tier, mass: number, cda: number, maxBatteryMass: number, basePrice: number,
): CatalogEntry => ({
  tier, defaultCondition: 0.7,
  part: { slot: "frame", catalogId: id, nameKey: nameKey(id), basePrice, mass, cda, maxBatteryMass } satisfies Omit<FramePart, "id" | "condition">,
});

const motor = (
  id: string, tier: Tier, kind: "hub" | "mid", ratedPower: number, nominalVoltage: number,
  efficiency: number, mass: number, basePrice: number,
): CatalogEntry => ({
  tier, defaultCondition: 0.7,
  part: { slot: "motor", catalogId: id, nameKey: nameKey(id), basePrice, mass, kind, ratedPower, efficiency, nominalVoltage } satisfies Omit<MotorPart, "id" | "condition">,
});

const battery = (
  id: string, tier: Tier, chemistry: BatteryPart["chemistry"], series: number, parallel: number,
  cellAh: number, cellVoltage: number, cellMaxA: number, mass: number, basePrice: number, defaultCondition = 0.7,
): CatalogEntry => ({
  tier, defaultCondition,
  part: { slot: "battery", catalogId: id, nameKey: nameKey(id), basePrice, mass, chemistry, series, parallel, cellAh, cellVoltage, cellMaxA } satisfies Omit<BatteryPart, "id" | "condition">,
});

const controller = (
  id: string, tier: Tier, maxCurrent: number, speedLimitKmh: number, basePrice: number,
): CatalogEntry => ({
  tier, defaultCondition: 0.7,
  part: { slot: "controller", catalogId: id, nameKey: nameKey(id), basePrice, mass: 0.4, maxCurrent, speedLimitKmh } satisfies Omit<ControllerPart, "id" | "condition">,
});

const tires = (
  id: string, tier: Tier, rollingFactor: number, offroadGrip: number, basePrice: number, mass = 1.6,
): CatalogEntry => ({
  tier, defaultCondition: 0.7,
  part: { slot: "tires", catalogId: id, nameKey: nameKey(id), basePrice, mass, rollingFactor, offroadGrip } satisfies Omit<TiresPart, "id" | "condition">,
});

// Masa opon/sterownika to male liczby doliczane do masy roweru (docs ich nie podaja).
export const CATALOG: CatalogEntry[] = [
  // Ramy
  frame("wigry", 0, 16, 0.55, 4.5, 80),
  frame("goral", 1, 15, 0.6, 5, 250),
  frame("trekking", 2, 13, 0.5, 6, 600),
  frame("cargo", 2, 22, 0.65, 12, 1500),
  frame("szosa", 3, 8, 0.4, 4, 3500),
  // Silniki
  motor("wkretarka", 0, "hub", 160, 24, 0.6, 2, 40),
  motor("hub250", 1, "hub", 250, 36, 0.78, 3.5, 400),
  motor("hub500", 2, "hub", 500, 48, 0.8, 4.5, 700),
  motor("mid350", 2, "mid", 350, 36, 0.85, 3.2, 1400),
  motor("mid750", 3, "mid", 750, 48, 0.86, 4, 2500),
  // Baterie: lead 12 ogniw po 2 V = 24 V (dwa akumulatory 12 V w szereg)
  battery("zelowe", 0, "lead", 12, 1, 3.5, 2, 15, 4.4, 120, 0.6),
  battery("laptopowe", 1, "li-ion", 10, 2, 2.0, 3.6, 5, 1.1, 150, 0.7),
  battery("pack36", 2, "li-ion", 10, 3, 2.2, 3.6, 10, 2.0, 650),
  battery("pack48", 2, "li-ion", 13, 3, 2.6, 3.6, 10, 2.6, 1300),
  battery("pack52", 3, "li-ion", 14, 4, 3.0, 3.6, 15, 3.8, 1800),
  battery("lifepo48", 3, "lifepo4", 16, 1, 20, 3.2, 40, 9, 2200, 1),
  // Sterowniki
  controller("ster15", 0, 15, 25, 80),
  controller("ster22", 1, 22, 25, 200),
  controller("ster30", 2, 30, 45, 450),
  controller("sinus40", 3, 40, 45, 900),
  // Opony
  tires("lyse", 0, 1.4, 0.3, 0),
  tires("trekkingowe", 1, 1.0, 0.5, 120),
  tires("terenowe", 2, 1.25, 1.0, 200),
  tires("slick", 2, 0.75, 0.2, 250),
  tires("pancerne", 3, 0.9, 0.6, 300),
];

const byId = new Map(CATALOG.map((e) => [e.part.catalogId, e]));

export function getEntry(catalogId: string): CatalogEntry | undefined {
  return byId.get(catalogId);
}

export function tierOf(part: Part): Tier {
  return byId.get(part.catalogId)?.tier ?? 0;
}

export function entriesFor(slot: PartSlot, maxTier: number = 3): CatalogEntry[] {
  return CATALOG.filter((e) => e.part.slot === slot && e.tier <= maxTier);
}

/** Tworzy instancje czesci. Id z licznika zapisu; wywolujacy podnosi nextId. */
export function makePart(catalogId: string, nextId: number, condition?: number): Part {
  const e = byId.get(catalogId);
  if (!e) throw new Error(`Nieznana czesc: ${catalogId}`);
  const c = Math.min(1, Math.max(0, condition ?? e.defaultCondition));
  return { ...e.part, id: `p${nextId}`, condition: c } as Part;
}

/** Rower startowy: kompletny tier 0. Zwraca czesci i ile id zuzyto. */
export function startingParts(firstId: number): { parts: Part[]; used: number } {
  const ids = ["wigry", "wkretarka", "zelowe", "ster15", "lyse"];
  return { parts: ids.map((id, i) => makePart(id, firstId + i)), used: ids.length };
}
