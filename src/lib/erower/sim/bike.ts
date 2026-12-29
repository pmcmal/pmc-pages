// ZASLEPKA (worker "sim" podmienia): parametry roweru z czesci.
import type { BikeBuild, BikeStats } from "../types";

export function computeStats(build: BikeBuild): BikeStats {
  const complete = Object.values(build).every(Boolean);
  return {
    complete,
    mass: 20,
    packVoltage: 36,
    energyWh: 300,
    maxWheelPower: 250,
    efficiency: 0.8,
    cda: 0.5,
    rollingFactor: 1,
    offroadGrip: 0.5,
    speedLimitKmh: 25,
    estimatedRangeKm: 25,
    warnings: complete ? [] : ["erower.warn.incomplete"],
  };
}
