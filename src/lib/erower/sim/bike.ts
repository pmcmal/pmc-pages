// Parametry roweru liczone z zamontowanych czesci.
import type { BikeBuild, BikeStats, Part } from "../types";
import { AIR_DENSITY, assistFraction, CRR, G, LEG_POWER, RIDER_MASS } from "./physics";

/** Czesc pojemnosci uzyteczna wg chemii (glebokie rozladowanie olowiu niszczy zel). */
const USABLE: Record<string, number> = { "li-ion": 0.9, lifepo4: 0.95, lead: 0.5 };

/** Zuzyte ogniwa trzymaja mniej: 0.6 przy stanie 0, 1.0 przy stanie 1. */
/** Powyzej tylu razy napiecia znamionowego silnika sterownik odcina naped. */
export const OVERVOLT_RATIO = 1.5;
/** Srednie wzniesienie trasy w szacunku zasiegu (dobrane tak, by garaz zgadzal sie z botem). */
const EST_GRADE = 0.01;

export const capacityFactor = (condition: number) => 0.6 + 0.4 * condition;

export function computeStats(build: BikeBuild): BikeStats {
  const { frame, motor, battery, controller, tires } = build;
  const parts = [frame, motor, battery, controller, tires];
  const complete = parts.every(Boolean);
  const warnings: string[] = [];
  if (!complete) warnings.push("erower.warn.incomplete");

  const mass = parts.reduce((a, p) => a + (p?.mass ?? 0), 0);
  const packVoltage = battery ? battery.series * battery.cellVoltage : 0;
  const packMaxA = battery ? battery.parallel * battery.cellMaxA : 0;
  const energyWh = battery
    ? packVoltage * battery.parallel * battery.cellAh * capacityFactor(battery.condition) * (USABLE[battery.chemistry] ?? 0.9)
    : 0;

  let efficiency = motor ? motor.efficiency : 0;
  const mismatch = !!(motor && battery && Math.abs(packVoltage - motor.nominalVoltage) > 0.2 * motor.nominalVoltage);
  if (mismatch) {
    efficiency *= 0.85;
    warnings.push("erower.warn.voltageMismatch");
  }
  // Pakiet o ponad polowe mocniejszy niz napiecie silnika: sterownik odcina silnik (inaczej
  // by sie spalil). Bez tego silnik od wkretarki z bateria 48 V dawal najdluzszy zasieg w grze.
  const overVolt = !!(motor && battery && packVoltage > OVERVOLT_RATIO * motor.nominalVoltage);
  if (overVolt) warnings.push("erower.warn.motorOvervolt");
  if (frame && battery && battery.mass > frame.maxBatteryMass) warnings.push("erower.warn.batteryTooHeavy");
  if (controller && battery && packMaxA < controller.maxCurrent) warnings.push("erower.warn.batteryCurrent");
  if (battery && battery.condition < 0.3) warnings.push("erower.warn.batteryWorn");
  if (tires && tires.condition < 0.25) warnings.push("erower.warn.tiresWorn");

  const maxWheelPower =
    motor && controller && battery && !overVolt
      ? Math.min(motor.ratedPower * 1.3, packVoltage * Math.min(controller.maxCurrent, packMaxA)) * efficiency
      : 0;

  const cda = frame?.cda ?? 0.6;
  const rollingFactor = tires?.rollingFactor ?? 1.4;
  const offroadGrip = tires?.offroadGrip ?? 0.3;
  const speedLimitKmh = controller?.speedLimitKmh ?? 25;

  // Oszacowanie zasiegu (km GRY = km realne, bo bateria w ride.ts jest przeliczona na skale mapy).
  // Jedzie jak gracz/bot: pelne pedalowanie, wspomaganie 2, plaski asfalt. Predkosc ustala sie tam,
  // gdzie nogi + silnik = opory; dawniej liczylismy przy stalych 20 km/h, wiec szybszy sterownik
  // albo mocniejszy silnik "wydluzaly" zasieg w garazu, a na trasie go skracaly.
  let estimatedRangeKm = 0;
  if (complete && efficiency > 0 && energyWh > 0 && maxWheelPower > 0) {
    const legs = LEG_POWER * 0.5; // na dluzszej trasie jezdziec jest zmeczony (ride.ts: 50% mocy nog)
    const fA = assistFraction(2);
    const motorAt = (v: number) => {
      const over = v * 3.6 - speedLimitKmh;
      return fA * maxWheelPower * (over <= 0 ? 1 : Math.max(0, 1 - over / 2));
    };
    // EST_GRADE: srednie wzniesienie trasy; bez niego mocne silniki wypadaly w garazu za dobrze
    // (pod gorke ciagna pelna moca, a z gorki nie odzyskuja energii).
    const resist = (v: number) =>
      ((CRR.asphalt * rollingFactor + EST_GRADE) * (RIDER_MASS + mass) * G + 0.5 * AIR_DENSITY * cda * v * v) * v;
    let lo = 0.5;
    let hi = 25;
    for (let i = 0; i < 40; i++) {
      const v = (lo + hi) / 2;
      if (legs + motorAt(v) > resist(v)) lo = v; else hi = v;
    }
    const electric = motorAt(lo) / efficiency;
    // W / (km/h) = Wh na km
    const whPerKm = electric / (lo * 3.6);
    estimatedRangeKm = whPerKm > 0 ? Math.min(300, energyWh / whPerKm) : 0;
  }

  return {
    complete, mass, packVoltage, energyWh, maxWheelPower, efficiency, cda, rollingFactor, offroadGrip,
    speedLimitKmh, estimatedRangeKm, warnings,
    // pole dodatkowe (opcjonalne w typie): ride.ts potrzebuje chemii i limitu pradu
    ...extra(build, packMaxA, packVoltage),
  };
}

/**
 * Podglad: jak zmieni sie rower po zamontowaniu czesci (garaz pokazuje to przy ofertach
 * i w magazynie, zeby bylo widac, co realnie wydluza zasieg). null = rower dalej niekompletny.
 */
export function previewMount(build: BikeBuild, part: Part): { rangeKm: number; delta: number; warnings: string[] } | null {
  const after = computeStats({ ...build, [part.slot]: part } as BikeBuild);
  if (!after.complete) return null;
  const before = computeStats(build);
  return {
    rangeKm: after.estimatedRangeKm,
    delta: after.estimatedRangeKm - (before.complete ? before.estimatedRangeKm : 0),
    warnings: after.warnings.filter((w) => !before.warnings.includes(w)),
  };
}

function extra(build: BikeBuild, packMaxA: number, packVoltage: number) {
  return {
    batteryChemistry: build.battery?.chemistry,
    packMaxA,
    packVoltageNominal: packVoltage,
    motorKind: build.motor?.kind,
  };
}
