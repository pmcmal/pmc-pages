// ZASLEPKA (worker "sim" podmienia): fizyka jazdy. Sygnatury zostaja.
import type { RideContext, RideInput, RideState, RideSummary } from "../types";

export function createRide(ctx: RideContext): RideState {
  return {
    s: 0, lateral: 0, speed: 0, lean: 0, energyWh: ctx.stats.energyWh, stamina: 1, assist: 2,
    motorPower: 0, time: 0, surface: ctx.track.surfaceAt(0), finished: false, events: [],
  };
}

/** Krok symulacji o dt [s]. Mutuje i zwraca state (bez alokacji w petli klatki). */
export function stepRide(state: RideState, input: RideInput, dt: number, ctx: RideContext): RideState {
  state.events.length = 0;
  state.assist = input.assist;
  const target = (input.pedal * 6 + (state.energyWh > 0 ? input.pedal * input.assist : 0)) * (1 - input.brake);
  state.speed += (target - state.speed) * Math.min(1, dt * 0.5);
  state.s += state.speed * dt;
  state.lateral += input.steer * state.speed * dt * 0.3;
  state.lean = -input.steer * Math.min(0.4, state.speed / 20);
  state.motorPower = input.pedal * input.assist * 50;
  state.energyWh = Math.max(0, state.energyWh - (state.motorPower * dt) / 3600);
  state.time += dt;
  state.surface = ctx.track.surfaceAt(state.s);
  return state;
}

/** Gracz konczy jazde albo sim ustawil finished. */
export function summarize(state: RideState, ctx: RideContext): RideSummary {
  return {
    distance: state.s, time: state.time, maxSpeed: state.speed, energyUsedWh: ctx.stats.energyWh - state.energyWh,
    pedalEnergyWh: 0, checkpoints: [], obstaclesHit: 0,
  };
}
