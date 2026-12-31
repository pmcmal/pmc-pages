// Fizyka jazdy testowej (opis w docs/gra-erower.md). Sily wzdluz drogi, jezdziec ze
// zmeczeniem, wspomaganie PAS, bateria, przeszkody i punkty kontrolne.
// stepRide mutuje stan i nie alokuje w petli klatki; liczniki pomocnicze (ktorych
// nie ma w RideState) trzymamy w WeakMap, wiec stan pozostaje zgodny z typem.
import { MAP_SCALE } from "../scale";
import { CARRY_LIMIT, COIN_RADIUS, COIN_VALUE, DELIVERY_STOP_S, DELIVERY_STOP_SPEED, DELIVERY_VALUE, PARCEL_RADIUS } from "../track-pickups";
import type { RideContext, RideInput, RideState, RideSummary, TrackCoin, TrackDelivery, TrackObstacle, TrackParcel } from "../types";
import { accumulateRegen, applyEncounters, createRouteRuntime, FOLLOW_MOTOR, rainRollFactor, regenPower, updateConditions, type RouteRuntime } from "./events-sim";
import { airDrag, assistFraction, CRR, G, LEG_POWER, RIDER_MASS } from "./physics";

/** Maks. krok czasu: render moze dac duzy dt po zawieszeniu karty. */
const MAX_DT = 0.25;
/**
 * Sily jezdzca zmieniaja sie tyle razy szybciej niz w realu. Bateria jest
 * przyspieszona MAP_SCALE razy (20x), ale nogi 20x szybciej to przesada:
 * 4x daje pelne pedalowanie bez silnika na ok. 90 s, a sila ma znaczenie w 1-15 min jazdy.
 */
export const STAMINA_SCALE = 4;
/** Czas pelnego wyczerpania sil przy ciaglym pedalowaniu bez silnika [s swiata]. */
const STAMINA_DRAIN_S = 360 / STAMINA_SCALE;
/** Odpoczynek w trakcie jazdy jest 3x wolniejszy niz zmeczenie: inaczej naprzemienne
 * pedalowanie i toczenie sie dawalo nieskonczona jazde na samych nogach (exploit:
 * startowym rowerem nad morze bez kupowania czesci). */
const STAMINA_REST_S = (STAMINA_DRAIN_S * 3) / 1;
/** Rower stoi (< 0.5 m/s) przez tyle sekund = koniec jazdy, przy kazdym wspomaganiu. */
const IDLE_END_S = 8;
/** Rower "ruszyl" (powyzej tej predkosci [m/s]); dopiero potem postoj moze zakonczyc jazde. */
const MOVED_SPEED = 1.5;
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
  /** Wiatr, deszcz, pies, traktor, odzysk (sim/events-sim.ts). */
  route: RouteRuntime;
  // znajdzki: okno liczone razem z przeszkodami, zebrane id w zbiorach (dla renderu)
  coinWin: TrackCoin[];
  parcelWin: TrackParcel[];
  deliveryWin: TrackDelivery[];
  pickups: PickupProgress;
  stopTime: number;
}

/** Postep zbierania w jezdzie: HUD i render czytaja to bez alokacji (stan zmieniany w stepRide). */
export interface PickupProgress {
  coins: number;
  carried: number;
  delivered: number;
  bonusMoney: number;
  collectedCoins: Set<number>;
  collectedParcels: Set<number>;
  doneDeliveries: Set<number>;
}

const internals = new WeakMap<RideState, Internal>();

export function createRide(ctx: RideContext): RideState {
  const state: RideState = {
    s: 0, lateral: 0, speed: 0, lean: 0, energyWh: ctx.stats.energyWh, stamina: 1, assist: 2,
    motorPower: 0, time: 0, surface: ctx.track.surfaceAt(0), finished: false, events: [],
  };
  const route = createRouteRuntime(state, ctx);
  internals.set(state, {
    pedalEnergyWh: 0, maxSpeed: 0, obstaclesHit: 0, checkpoints: [], nextCheckpoint: 0,
    obstacles: [], hit: [], windowStart: 0, windowEnd: -1, exhausted: false, idleTime: 0,
    flag20: false, flag5: false, route,
    coinWin: [], parcelWin: [], deliveryWin: [], stopTime: 0,
    pickups: { coins: 0, carried: 0, delivered: 0, bonusMoney: 0, collectedCoins: new Set(), collectedParcels: new Set(), doneDeliveries: new Set() },
  });
  return state;
}

/** Postep zbierania (monety, paczki w bagazniku, dostawy) do HUD i renderu; null poza jazda. */
export function getPickupProgress(state: RideState): PickupProgress | null {
  return internals.get(state)?.pickups ?? null;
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

  // Zdarzenia na trasie: wiatr, deszcz, pies, traktor (stan w state.wind/rain/dog/tractor).
  updateConditions(state, it.route, ctx, dt);

  // Jezdziec: zmeczony bez wspomagania (assist 0) nie ma czym jechac i musi odpoczac.
  // Ze wspomaganiem zmeczony dalej pedaluje (moc nog spada do 50%) i silnik pomaga.
  // Bez mocy silnika (odciety przez za wysokie napiecie) jedzie sie jak na samych nogach.
  const legsOnly = assist === 0 || stats.maxWheelPower <= 0;
  const pedal = it.exhausted && legsOnly ? 0 : pedalIn;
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
    // w korku za traktorem silnik nie rozwija pelnej mocy (rower i tak jedzie wolno)
    if (it.route.following) { wheelMotor *= FOLLOW_MOTOR; electric *= FOLLOW_MOTOR; }
  }
  state.motorPower = wheelMotor;

  // Sily wzdluz drogi.
  const m = RIDER_MASS + stats.mass;
  const sinT = slope / Math.sqrt(1 + slope * slope);
  const crr = CRR[surface] * stats.rollingFactor * (surface === "asphalt" ? 1 : 1 + 0.5 * (1 - stats.offroadGrip)) *
    rainRollFactor(state.rain ?? 0, surface, stats.offroadGrip);
  const drive = (legP + wheelMotor) / Math.max(v0, 1.0);
  const roll = v0 > 0.01 ? crr * m * G : 0;
  const air = airDrag(stats.cda, v0, state.wind ?? 0); // wzgledem powietrza: wiatr w twarz kosztuje, w plecy pomaga
  const grav = m * G * sinT;
  // odzysk na zjezdzie (tylko silnik w piascie): hamuje troche, a energia wraca do pakietu
  const regenW = regenPower(stats, slope, v0, assist);
  const brakeF = brake * m * 5 * (v0 > 0.01 ? 1 : 0) + (regenW > 0 ? regenW / Math.max(v0, 1.5) : 0);
  let v = v0 + ((drive - roll - air - grav - brakeF) / m) * dt;
  if (v < 0) v = 0;
  if (wall) v *= Math.exp(-4 * dt);

  // Przeszkody z okna zbuforowanego co OBSTACLE_WINDOW m (bez alokacji co klatke).
  const s0 = state.s;
  v = applyEncounters(state, it.route, v, s0, dt); // pies gryzie, traktor blokuje
  const s1 = s0 + v * dt;
  if (s1 > it.windowEnd) {
    it.windowStart = s0;
    it.windowEnd = s0 + OBSTACLE_WINDOW;
    it.obstacles = track.obstaclesBetween(s0, it.windowEnd);
    it.hit = new Array(it.obstacles.length).fill(false);
    // Znajdzki z tego samego okna; dostawy od s0 - promien, bo pierscien zaczyna sie przed srodkiem.
    it.coinWin = track.coinsBetween(s0, it.windowEnd);
    it.parcelWin = track.parcelsBetween(s0, it.windowEnd);
    it.deliveryWin = track.deliveriesBetween(s0 - 4, it.windowEnd);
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
  // Monety i paczki: zbierane przy przejezdzie (bez spowalniania roweru).
  const pk = it.pickups;
  for (let i = 0; i < it.coinWin.length; i++) {
    const c = it.coinWin[i];
    if (c.s <= s0 || c.s > s1 || pk.collectedCoins.has(c.id)) continue;
    if (Math.abs(state.lateral - c.lateral) < COIN_RADIUS) {
      pk.collectedCoins.add(c.id);
      pk.coins++;
      pk.bonusMoney += COIN_VALUE;
      state.events.push("coin");
    }
  }
  for (let i = 0; i < it.parcelWin.length; i++) {
    const p = it.parcelWin[i];
    if (p.s <= s0 || p.s > s1 || pk.collectedParcels.has(p.id)) continue;
    if (Math.abs(state.lateral - p.lateral) < PARCEL_RADIUS) {
      if (pk.carried >= CARRY_LIMIT) {
        state.events.push("deliveryFull"); // paczka zostaje na drodze
      } else {
        pk.collectedParcels.add(p.id);
        pk.carried++;
        state.events.push("parcel");
      }
    }
  }
  // Dostawa: z paczka trzeba stanac w pierscieniu na chwile.
  let inRing = false;
  for (let i = 0; i < it.deliveryWin.length; i++) {
    const d = it.deliveryWin[i];
    if (pk.doneDeliveries.has(d.id) || pk.carried <= 0) continue;
    const ds = s1 - d.s;
    const dl = state.lateral - d.lateral;
    if (ds * ds + dl * dl >= d.radius * d.radius) continue;
    inRing = true;
    if (v < DELIVERY_STOP_SPEED) {
      it.stopTime += dt;
      if (it.stopTime >= DELIVERY_STOP_S) {
        pk.doneDeliveries.add(d.id);
        pk.carried--;
        pk.delivered++;
        pk.bonusMoney += DELIVERY_VALUE;
        it.stopTime = 0;
        state.events.push("delivery");
      }
    } else it.stopTime = 0;
    break;
  }
  if (!inRing) it.stopTime = 0;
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

  // Bateria: zuzycie x MAP_SCALE, bo mapa jest tyle razy krotsza (energyWh zostaje w Wh pakietu,
  // zeby HUD pokazywal prawdziwy pakiet).
  const used = (electric * dt * MAP_SCALE) / 3600;
  const regained = accumulateRegen(state, it.route, regenW, dt, stats.energyWh);
  state.energyWh = Math.min(stats.energyWh, Math.max(0, state.energyWh - used + regained));
  const cap = stats.energyWh;
  if (cap > 0) {
    if (!it.flag20 && state.energyWh < 0.2 * cap) { it.flag20 = true; state.events.push("battery:20"); }
    if (!it.flag5 && state.energyWh < 0.05 * cap) { it.flag5 = true; state.events.push("battery:5"); }
  }
  // Pusta bateria = koniec jazdy od razu (zdarzenie dla dzwieku i komunikatu).
  if (state.energyWh <= 0) { state.events.push("battery:empty"); state.finished = true; }

  // Sily jezdzca: drenaz proporcjonalny do udzialu nog w napedzie, odpoczynek gdy nie pedaluje.
  it.pedalEnergyWh += (legP * dt * MAP_SCALE) / 3600; // jak bateria: w skali mapy
  if (pedal > 0.1) {
    const share = legP + wheelMotor > 0 ? legP / (legP + wheelMotor) : 1;
    // Wspomaganie 0 = jazda na samych nogach: mecza sie
    // w skali mapy jak bateria - inaczej jazda na nogach bila zasiegiem elektryka.
    const legsAlone = legsOnly;
    const drainS = legsAlone ? (STAMINA_DRAIN_S * STAMINA_SCALE) / MAP_SCALE : STAMINA_DRAIN_S;
    state.stamina = Math.max(0, state.stamina - (pedal * (0.5 + 0.5 * state.stamina) * share * dt) / drainS);
  } else {
    state.stamina = Math.min(1, state.stamina + dt / STAMINA_REST_S);
  }
  if (!it.exhausted && state.stamina < EXHAUSTED_BELOW) {
    it.exhausted = true;
    state.events.push("tired");
  } else if (it.exhausted && state.stamina >= EXHAUSTED_UNTIL) {
    it.exhausted = false;
  }

  // Koniec: na samych nogach (wspomaganie 0) opadniecie z sil konczy jazde. Ze wspomaganiem
  // zmeczony jezdziec tylko slabiej pedaluje, a dalej ciagnie silnik - limitem jest bateria.
  // Do tego rower stojacy IDLE_END_S (np. gracz przestal jechac) tez konczy jazde.
  if (legsOnly && it.exhausted) state.finished = true;
  // Liczy sie dopiero po ruszeniu: na starcie gracz ustawia wspomaganie i rozglada sie,
  // a dawniej po 4 s stania (przy x10 po 0,4 s!) jazda konczyla sie, zanim sie zaczela.
  if (state.speed < 0.5 && it.maxSpeed > MOVED_SPEED) it.idleTime += dt;
  else it.idleTime = 0;
  if (it.idleTime >= IDLE_END_S) state.finished = true;

  // Przechyl do renderu (z predkosci i skretu).
  // Dodatni = w prawo (jak lateral); rower przechyla sie w strone skretu.
  state.lean = steer * Math.min(0.4, state.speed / 20);
  return state;
}

/**
 * Gracz konczy jazde albo sim ustawil finished. Podsumowanie jest w JEDNOSTKACH GRY:
 * distance = metry gry (s * MAP_SCALE), time = sekundy gry (czas * MAP_SCALE), czasy
 * punktow kontrolnych tez w sekundach gry. maxSpeed zostaje realna [m/s].
 */
export function summarize(state: RideState, ctx: RideContext): RideSummary {
  const it = internals.get(state);
  return {
    distance: state.s * MAP_SCALE,
    time: state.time * MAP_SCALE,
    maxSpeed: it ? it.maxSpeed : state.speed,
    energyUsedWh: Math.max(0, ctx.stats.energyWh - state.energyWh),
    pedalEnergyWh: it ? it.pedalEnergyWh : 0,
    checkpoints: it ? it.checkpoints.map((c) => ({ id: c.id, time: c.time * MAP_SCALE })) : [],
    obstaclesHit: it ? it.obstaclesHit : 0,
    regenWh: it ? it.route.regenTotal : 0,
    dogsEscaped: it ? it.route.dogsEscaped : 0,
    dogsCaught: it ? it.route.dogsCaught : 0,
    tractorHits: it ? it.route.tractorHits : 0,
    coins: it ? it.pickups.coins : 0,
    parcelsDelivered: it ? it.pickups.delivered : 0,
    bonusMoney: it ? it.pickups.bonusMoney : 0,
  };
}
