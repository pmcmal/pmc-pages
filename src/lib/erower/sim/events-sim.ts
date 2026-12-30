// Zdarzenia na trasie w symulacji: wiatr, deszcz, pies, wolny traktor, odzysk na zjezdzie.
// Osobny plik, zeby ride.ts dostalo tylko kilka wywolan (latwiejsze scalanie z innymi
// zmianami w ride.ts). Nic tu nie alokuje w petli klatki: obiekty psa i traktora powstaja
// raz w createRouteRuntime i sa tylko mutowane, a listy zdarzen czytamy wskaznikami.
import { MAP_SCALE } from "../scale";
import { RAIN_RAMP, WIND_RAMP, generateRouteEvents, type RouteEvents } from "../route-events";
import type { BikeStats, RideContext, RideState, Surface } from "../types";
import { G, RIDER_MASS, assistFraction } from "./physics";

/** Predkosc psa [m/s] = 18 km/h: szybszy rower mu ucieka. */
export const DOG_SPEED = 5;
/** Pies rusza, gdy rower minie go o tyle metrow (daje fory na start). */
const DOG_HEAD_START = 4;
const DOG_CATCH_GAP = 0.6;
const DOG_SCARE_STAMINA = 0.2;
const DOG_BITE_SPEED = 0.7;

/** Wymiary traktora z przyczepa [m]: s traktora to TYL przyczepy, dlugosc w kierunku jazdy. */
export const TRACTOR_LENGTH = 5.6;
export const TRACTOR_HALF_WIDTH = 0.8;
export const TRACTOR_LATERAL = 0.35;
const BIKE_HALF_WIDTH = 0.2;
const BIKE_HALF_LENGTH = 0.9;
/** Hamowanie awaryjne za traktorem [m/s2]: wolniejszy rower nie wjezdza w przyczepe. */
const AUTOBRAKE = 6;
/** W korku silnik nie pracuje pelna moca (rower jedzie wolno), wiec i pobor jest mniejszy. */
const FOLLOW_MOTOR = 0.1;

/** Zjazd stromszy niz 4% z wspomaganiem i silnikiem w piascie odzyskuje troche energii. */
export const REGEN_SLOPE = 0.04;
const REGEN_K = 0.22;

export interface RouteRuntime {
  ev: RouteEvents;
  wi: number;
  ri: number;
  ei: number;
  windSeg: number;
  rainOn: boolean;
  enc: RouteEvents["encounters"][number] | null;
  dogT: number;
  trStart: number;
  trPassed: boolean;
  following: boolean;
  hitCd: number;
  regenAcc: number;
  regenT: number;
  regenTotal: number;
  dogsEscaped: number;
  dogsCaught: number;
  tractorHits: number;
}

export function createRouteRuntime(state: RideState, ctx: RideContext): RouteRuntime {
  state.wind = 0;
  state.rain = 0;
  state.regenWh = 0;
  state.dog = { active: false, mode: 0, s: 0, lateral: 0 };
  state.tractor = { active: false, s: 0, lateral: TRACTOR_LATERAL, speed: 0 };
  return {
    ev: ctx.routeEvents ?? generateRouteEvents(ctx.track.seed, ctx.rideSeed ?? 0, ctx.track.length),
    wi: 0, ri: 0, ei: 0, windSeg: -1, rainOn: false, enc: null, dogT: 0, trStart: 0, trPassed: false,
    following: false, hitCd: 0, regenAcc: 0, regenT: 0, regenTotal: 0, dogsEscaped: 0, dogsCaught: 0, tractorHits: 0,
  };
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Wspolczynnik oporu toczenia od deszczu: mokry asfalt troche gorszy, szuter i ziemia wyraznie (zalezy od opony). */
export function rainRollFactor(rain: number, surface: Surface, offroadGrip: number): number {
  if (rain <= 0) return 1;
  return surface === "asphalt" ? 1 + 0.08 * rain : 1 + 0.28 * rain * (0.6 + 0.8 * (1 - offroadGrip));
}

/** Moc odzysku [W elektryczne] na zjezdzie; tylko silnik w piascie (mid-drive nie odzyskuje). */
export function regenPower(stats: BikeStats, slope: number, v: number, assist: number): number {
  if (stats.motorKind !== "hub" || assist <= 0 || slope > -REGEN_SLOPE || v < 2) return 0;
  const grav = (RIDER_MASS + stats.mass) * G * -slope * v;
  const p = Math.min(0.25 * stats.maxWheelPower, REGEN_K * grav * (0.4 + 0.6 * assistFraction(assist)));
  return p * stats.efficiency;
}

/** Wiatr, deszcz, aktywacja i ruch spotkan; wolane raz na krok przed silami. */
export function updateConditions(state: RideState, rt: RouteRuntime, ctx: RideContext, dt: number): void {
  const s = state.s;
  const ev = state.events;
  const { wind, rain } = rt.ev;

  while (rt.wi < wind.length && wind[rt.wi].s1 < s) rt.wi++;
  let w = 0;
  if (rt.wi < wind.length && s >= wind[rt.wi].s0) {
    const seg = wind[rt.wi];
    w = seg.speed * clamp01(Math.min((s - seg.s0) / WIND_RAMP, (seg.s1 - s) / WIND_RAMP));
    if (rt.windSeg !== rt.wi) {
      rt.windSeg = rt.wi;
      ev.push(seg.speed < 0 ? "wind:head" : "wind:tail");
    }
  }
  state.wind = w;

  while (rt.ri < rain.length && rain[rt.ri].s1 < s) rt.ri++;
  let r = 0;
  if (rt.ri < rain.length && s >= rain[rt.ri].s0) {
    const seg = rain[rt.ri];
    r = seg.strength * clamp01(Math.min((s - seg.s0) / RAIN_RAMP, (seg.s1 - s) / RAIN_RAMP));
  }
  state.rain = r;
  if (r > 0.02 && !rt.rainOn) { rt.rainOn = true; ev.push("rain:start"); }
  else if (r <= 0.02 && rt.rainOn) { rt.rainOn = false; ev.push("rain:end"); }

  rt.hitCd = rt.hitCd > dt ? rt.hitCd - dt : 0;
  const dog = state.dog!;
  const tr = state.tractor!;

  if (!rt.enc) {
    const el = rt.ev.encounters;
    while (rt.ei < el.length && el[rt.ei].end < s) rt.ei++;
    if (rt.ei < el.length && s >= el[rt.ei].start) {
      const e = (rt.enc = el[rt.ei++]);
      if (e.kind === "dog") {
        dog.active = true;
        dog.mode = 1;
        dog.s = e.s0;
        dog.lateral = e.side * (ctx.track.halfWidthAt(e.s0) + 2.2);
        rt.dogT = 0;
      } else {
        tr.active = true;
        tr.s = s + e.gap;
        tr.speed = e.speed;
        tr.lateral = TRACTOR_LATERAL;
        rt.trStart = tr.s;
        rt.trPassed = false;
        ev.push("tractor:start");
      }
    }
  }

  rt.following = false;
  const e = rt.enc;
  if (!e) return;
  if (e.kind === "dog") {
    if (dog.mode === 1) {
      if (s > dog.s + DOG_HEAD_START) { dog.mode = 2; rt.dogT = 0; ev.push("dog:start"); }
      else if (s > e.end) { dog.active = false; dog.mode = 0; rt.enc = null; }
    } else if (dog.mode === 2) {
      dog.s += DOG_SPEED * dt;
      dog.lateral += (state.lateral - dog.lateral) * Math.min(1, 2.5 * dt);
      rt.dogT += dt;
      if (s - dog.s > 22 || rt.dogT > e.chaseS) { dog.mode = 4; rt.dogsEscaped++; ev.push("dog:escaped"); }
    } else if (dog.mode === 3) {
      dog.s += 2 * dt;
      rt.dogT += dt;
      if (rt.dogT > 2) dog.mode = 4;
    } else if (dog.mode === 4) {
      if (s - dog.s > 70) { dog.active = false; dog.mode = 0; rt.enc = null; }
    }
  } else {
    tr.s += tr.speed * dt;
    if (tr.s - rt.trStart > e.stretch) {
      tr.active = false;
      rt.enc = null;
      ev.push("tractor:off");
    } else if (!rt.trPassed && s > tr.s + TRACTOR_LENGTH + 1.2) {
      rt.trPassed = true;
      ev.push("tractor:passed");
    } else if (rt.trPassed && s > tr.s + TRACTOR_LENGTH + 80) {
      tr.active = false;
      rt.enc = null;
    }
    const gap = tr.s - BIKE_HALF_LENGTH - s;
    rt.following = tr.active && gap > -0.5 && gap < 7 && Math.abs(state.lateral - tr.lateral) < TRACTOR_HALF_WIDTH + BIKE_HALF_WIDTH + 0.3;
  }
}

/** Skutki spotkan dla predkosci (pies gryzie, traktor blokuje); zwraca nowe v. s0 = pozycja przed krokiem. */
export function applyEncounters(state: RideState, rt: RouteRuntime, v: number, s0: number, dt: number): number {
  const ev = state.events;
  const dog = state.dog!;
  if (dog.active && dog.mode === 2) {
    const gap = s0 + v * dt - dog.s;
    if (gap < DOG_CATCH_GAP && Math.abs(dog.lateral - state.lateral) < 1.3) {
      dog.mode = 3;
      rt.dogT = 0;
      rt.dogsCaught++;
      v *= DOG_BITE_SPEED;
      state.stamina = Math.max(0, state.stamina - DOG_SCARE_STAMINA);
      ev.push("dog:caught");
    }
  }
  const tr = state.tractor!;
  if (tr.active) {
    const clearance = TRACTOR_HALF_WIDTH + BIKE_HALF_WIDTH;
    if (Math.abs(state.lateral - tr.lateral) < clearance) {
      const rear = tr.s - BIKE_HALF_LENGTH;
      const front = tr.s + TRACTOR_LENGTH + BIKE_HALF_LENGTH;
      if (s0 <= rear) {
        // za przyczepa: hamowanie awaryjne do tempa traktora, uderzenie tylko przy zbyt duzej predkosci
        const allow = tr.speed + Math.max(0, rear - s0 - 1) * 0.9;
        if (v > allow) v = Math.max(allow, v - AUTOBRAKE * dt);
        if (s0 + v * dt >= rear) {
          if (v > tr.speed + 0.4 && rt.hitCd <= 0) {
            v = tr.speed * 0.4;
            rt.hitCd = 1.5;
            rt.tractorHits++;
            ev.push("tractor:hit");
          }
          v = Math.min(v, Math.max(0, (rear - 0.05 - s0) / dt));
        }
      } else if (s0 < front) {
        // wjazd z boku: traktor jest sciana, odpycha na strone, z ktorej przyjechales
        if (rt.hitCd <= 0) {
          v *= 0.5;
          rt.hitCd = 1.5;
          rt.tractorHits++;
          ev.push("tractor:hit");
        }
        state.lateral = tr.lateral + (state.lateral >= tr.lateral ? 1 : -1) * (clearance + 0.02);
      }
    }
  }
  return v;
}

/** Zbiera energie z odzysku i raz na jakis czas zglasza zdarzenie "regen" z kwota w state.regenWh. */
export function accumulateRegen(state: RideState, rt: RouteRuntime, regenElectricW: number, dt: number, capWh: number): number {
  const gain = (regenElectricW * dt * MAP_SCALE) / 3600;
  if (gain <= 0) { rt.regenT += dt; return 0; }
  rt.regenAcc += gain;
  rt.regenTotal += gain;
  rt.regenT += dt;
  if (rt.regenAcc >= Math.max(0.6, 0.012 * capWh) && rt.regenT >= 5) {
    state.regenWh = rt.regenAcc;
    state.events.push("regen");
    rt.regenAcc = 0;
    rt.regenT = 0;
  }
  return gain;
}

export { FOLLOW_MOTOR };
