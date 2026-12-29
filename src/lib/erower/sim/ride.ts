// Fizyka jazdy testowej (opis w docs/gra-erower.md). Sily wzdluz drogi, jezdziec ze
// zmeczeniem, wspomaganie PAS, bateria, przeszkody i punkty kontrolne.
// stepRide mutuje stan i nie alokuje w petli klatki; liczniki pomocnicze (ktorych
// nie ma w RideState) trzymamy w WeakMap, wiec stan pozostaje zgodny z typem.
import type { RideContext, RideInput, RideState, RideSummary, TrackObstacle } from "../types";
import { AIR_DENSITY, assistFraction, CRR, G, LEG_POWER, RIDER_MASS } from "./physics";

/** Maks. krok czasu: render moze dac duzy dt po zawieszeniu karty. */
const MAX_DT = 0.25;
/** Czas pelnego wyczerpania sil przy ciaglym pedalowaniu bez silnika [s]. */
const STAMINA_DRAIN_S = 360;
/** Odpoczynek: 0..1 w tylu sekundach. */
const STAMINA_REST_S = 90;
const EXHAUSTED_BELOW = 0.05;
const EXHAUSTED_UNTIL = 0.15;
const WALL_DISTANCE = 6;
const OBSTACLE_WINDOW = 400;

interface Internal {
  pedalEnergyWh: number;
  maxSpeed: number;
  obstaclesHit: number;
  checkpoints: Array<{ id: string; time: number }>;
  nextCheckpoint: number;
  obstacles: TrackObstacle[];
  hit: boolean[];
  windowStart: number;
  windowEnd: number;
  exhausted: boolean;
  idleTime: number;
  flag20: boolean;
  flag5: boolean;
  flagEmpty: boolean;
}

const internals = new WeakMap<RideState, Internal>();

export function createRide(ctx: RideContext): RideState {
  const state: RideState = {
    s: 0, lateral: 0, speed: 0, lean: 0, energyWh: ctx.stats.energyWh, stamina: 1, assist: 2,
    motorPower: 0, time: 0, surface: ctx.track.surfaceAt(0), finished: false, events: [],
  };
  internals.set(state, {
    pedalEnergyWh: 0, maxSpeed: 0, obstaclesHit: 0, checkpoints: [], nextCheckpoint: 0,
    obstacles: [], hit: [], windowStart: 0, windowEnd: -1, exhausted: false, idleTime: 0,
    flag20: false, flag5: false, flagEmpty: ctx.stats.energyWh <= 0,
  });
  return state;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Krok symulacji o dt [s]. Mutuje i zwraca state (bez alokacji w petli klatki). */
export function stepRide(state: RideState, input: RideInput, dt: number, ctx: RideContext): RideState {
  state.events.length = 0;
  const it = internals.get(state);
  if (!it || state.finished || dt <= 0) return state;
  if (dt > MAX_DT) dt = MAX_DT;
  const { stats, track } = ctx;

  const assist = clamp(Math.round(input.assist), 0, 5);
  state.assist = assist;
  const steer = clamp(input.steer, -1, 1);
  const brake = clamp(input.brake, 0, 1);
  const pedalIn = clamp(input.pedal, 0, 1);

  // Pozycja boczna i nawierzchnia pod kolem (poza jezdnia = trawa, dalej sciana).
  const v0 = state.speed;
  state.lateral += steer * Math.min(4, 0.5 + 0.35 * v0) * dt;
  const hw = track.halfWidthAt(state.s);
  const off = Math.abs(state.lateral);
  const surface = off > hw ? "grass" : track.surfaceAt(state.s);
  state.surface = surface;
  let wall = false;
  if (off > hw + WALL_DISTANCE) {
    state.lateral = Math.sign(state.lateral) * (hw + WALL_DISTANCE);
    wall = true;
  }

  // Jezdziec: zmeczony z pustym akumulatorem nie ma juz czym jechac i musi odpoczac.
  // Przy zywej baterii zmeczony dalej pedaluje (moc nog spada do 40%) i silnik pomaga.
  const pedal = it.exhausted && it.flagEmpty ? 0 : pedalIn;
  const legP = pedal * LEG_POWER * (0.5 + 0.5 * state.stamina);

  // Wspomaganie: tylko przy pedalowaniu, z miekkim wygaszaniem powyzej limitu.
  const slope = track.slopeAt(state.s);
  let wheelMotor = 0;
  let electric = 0;
  if (pedal > 0.1 && state.energyWh > 0 && stats.complete) {
    const over = v0 * 3.6 - stats.speedLimitKmh;
    const fade = over <= 0 ? 1 : Math.max(0, 1 - over / 2);
    wheelMotor = assistFraction(assist) * stats.maxWheelPower * fade;
    let eff = stats.efficiency;
    if (stats.motorKind === "mid" && slope > 0.04) eff *= 1.05;
    electric = eff > 0 ? wheelMotor / eff : 0;
    if (stats.batteryChemistry === "lead" && stats.packMaxA && stats.packVoltageNominal) {
      // Peukert uproszczony: duzy prad = do ~20% mniej uzytecznej energii.
      const load = clamp(electric / (stats.packVoltageNominal * stats.packMaxA), 0, 1);
      electric *= 1 + 0.25 * load;
    }
  }
  state.motorPower = wheelMotor;

  // Sily wzdluz drogi.
  const m = RIDER_MASS + stats.mass;
  const sinT = slope / Math.sqrt(1 + slope * slope);
  const crr = CRR[surface] * stats.rollingFactor * (surface === "asphalt" ? 1 : 1 + 0.5 * (1 - stats.offroadGrip));
  const drive = (legP + wheelMotor) / Math.max(v0, 1.0);
  const roll = v0 > 0.01 ? crr * m * G : 0;
  const air = 0.5 * AIR_DENSITY * stats.cda * v0 * v0;
  const grav = m * G * sinT;
  const brakeF = brake * m * 5 * (v0 > 0.01 ? 1 : 0);
  let v = v0 + ((drive - roll - air - grav - brakeF) / m) * dt;
  if (v < 0) v = 0;
  if (wall) v *= Math.exp(-4 * dt);

  // Przeszkody z okna zbuforowanego co OBSTACLE_WINDOW m (bez alokacji co klatke).
  const s0 = state.s;
  const s1 = s0 + v * dt;
  if (s1 > it.windowEnd) {
    it.windowStart = s0;
    it.windowEnd = s0 + OBSTACLE_WINDOW;
    it.obstacles = track.obstaclesBetween(s0, it.windowEnd);
    it.hit = new Array(it.obstacles.length).fill(false);
  }
  for (let i = 0; i < it.obstacles.length; i++) {
    const o = it.obstacles[i];
    if (it.hit[i] || o.s <= s0 || o.s > s1) continue;
    it.hit[i] = true;
    if (Math.abs(state.lateral - o.lateral) < o.radius) {
      it.obstaclesHit++;
      if (o.kind === "pothole") { v *= 0.7; state.events.push("pothole"); }
      else if (o.kind === "puddle") { v *= 0.9; state.events.push("puddle"); }
      else { v *= 0.95; state.events.push("bump"); }
    }
  }
  state.speed = v;
  state.s = s1;
  state.time += dt;
  if (v > it.maxSpeed) it.maxSpeed = v;

  // Punkty kontrolne.
  const cps = track.checkpoints;
  while (it.nextCheckpoint < cps.length && state.s >= cps[it.nextCheckpoint].s) {
    const cp = cps[it.nextCheckpoint++];
    it.checkpoints.push({ id: cp.id, time: state.time });
    state.events.push(`checkpoint:${cp.id}`);
  }

  // Bateria.
  const used = (electric * dt) / 3600;
  state.energyWh = Math.max(0, state.energyWh - used);
  const cap = stats.energyWh;
  if (cap > 0) {
    if (!it.flag20 && state.energyWh < 0.2 * cap) { it.flag20 = true; state.events.push("battery:20"); }
    if (!it.flag5 && state.energyWh < 0.05 * cap) { it.flag5 = true; state.events.push("battery:5"); }
  }
  if (!it.flagEmpty && state.energyWh <= 0) { it.flagEmpty = true; state.events.push("battery:empty"); }

  // Sily jezdzca: drenaz proporcjonalny do udzialu nog w napedzie, odpoczynek gdy nie pedaluje.
  it.pedalEnergyWh += (legP * dt) / 3600;
  if (pedal > 0.1) {
    const share = legP + wheelMotor > 0 ? legP / (legP + wheelMotor) : 1;
    state.stamina = Math.max(0, state.stamina - (pedal * (0.5 + 0.5 * state.stamina) * share * dt) / STAMINA_DRAIN_S);
  } else {
    state.stamina = Math.min(1, state.stamina + dt / STAMINA_REST_S);
  }
  if (!it.exhausted && state.stamina < EXHAUSTED_BELOW) {
    it.exhausted = true;
    state.events.push("tired");
  } else if (it.exhausted && state.stamina >= EXHAUSTED_UNTIL) {
    it.exhausted = false;
  }

  // Koniec: bateria pusta, jezdziec zmeczony i stoi (3 s).
  if (it.flagEmpty && it.exhausted && state.speed < 0.5) it.idleTime += dt;
  else it.idleTime = 0;
  if (it.idleTime >= 3) state.finished = true;

  // Przechyl do renderu (z predkosci i skretu).
  // Dodatni = w prawo (jak lateral); rower przechyla sie w strone skretu.
  state.lean = steer * Math.min(0.4, state.speed / 20);
  return state;
}

/** Gracz konczy jazde albo sim ustawil finished. */
export function summarize(state: RideState, ctx: RideContext): RideSummary {
  const it = internals.get(state);
  return {
    distance: state.s,
    time: state.time,
    maxSpeed: it ? it.maxSpeed : state.speed,
    energyUsedWh: Math.max(0, ctx.stats.energyWh - state.energyWh),
    pedalEnergyWh: it ? it.pedalEnergyWh : 0,
    checkpoints: it ? it.checkpoints.map((c) => ({ ...c })) : [],
    obstaclesHit: it ? it.obstaclesHit : 0,
  };
}
