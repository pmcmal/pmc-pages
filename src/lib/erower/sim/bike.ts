// Parametry roweru liczone z zamontowanych czesci.
import type { BikeBuild, BikeStats } from "../types";
import { AIR_DENSITY, assistFraction, CRR, G, RIDER_MASS } from "./physics";

/** Czesc pojemnosci uzyteczna wg chemii (glebokie rozladowanie olowiu niszczy zel). */
const USABLE: Record<string, number> = { "li-ion": 0.9, lifepo4: 0.95, lead: 0.5 };

/** Zuzyte ogniwa trzymaja mniej: 0.6 przy stanie 0, 1.0 przy stanie 1. */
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
  if (frame && battery && battery.mass > frame.maxBatteryMass) warnings.push("erower.warn.batteryTooHeavy");
  if (controller && battery && packMaxA < controller.maxCurrent) warnings.push("erower.warn.batteryCurrent");
  if (battery && battery.condition < 0.3) warnings.push("erower.warn.batteryWorn");
  if (tires && tires.condition < 0.25) warnings.push("erower.warn.tiresWorn");

  const maxWheelPower =
    motor && controller && battery
      ? Math.min(motor.ratedPower * 1.3, packVoltage * Math.min(controller.maxCurrent, packMaxA)) * efficiency
      : 0;

  const cda = frame?.cda ?? 0.6;
  const rollingFactor = tires?.rollingFactor ?? 1.4;
  const offroadGrip = tires?.offroadGrip ?? 0.3;
  const speedLimitKmh = controller?.speedLimitKmh ?? 25;

  // Szybkie oszacowanie (w km GRY, czyli tak jak licznik): zuzycie bateria jest
  // przeliczone na skale mapy w ride.ts, wiec zasieg w km gry = zasieg realny. 20 km/h po plaskim asfalcie, wspomaganie 3. Silnik daje
  // tyle, ile trzeba (ale nie wiecej niz 55% mocy maks.), reszte dokladaja nogi.
  let estimatedRangeKm = 0;
  if (complete && efficiency > 0 && energyWh > 0) {
    const v = 20 / 3.6;
    const need = (CRR.asphalt * rollingFactor * (RIDER_MASS + mass) * G + 0.5 * AIR_DENSITY * cda * v * v) * v;
    const motorWheel = Math.min(assistFraction(3) * maxWheelPower, need);
    const electric = motorWheel / efficiency;
    estimatedRangeKm = electric > 0 ? Math.min(300, energyWh / (electric / 20)) : 300;
  }

  return {
    complete, mass, packVoltage, energyWh, maxWheelPower, efficiency, cda, rollingFactor, offroadGrip,
    speedLimitKmh, estimatedRangeKm, warnings,
    // pole dodatkowe (opcjonalne w typie): ride.ts potrzebuje chemii i limitu pradu
    ...extra(build, packMaxA, packVoltage),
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
