// Pora dnia: rano (mgielka, chlodne cienie), poludnie (jasno, glebokie niebo) i zlota godzina
// (niskie slonce, dlugie cienie). Kazda jazda dostaje jedna z nich, zeby ta sama trasa nie
// wygladala za kazdym razem tak samo. Czyste dane + wybor z ziarna + lekka korekta barw.
import * as THREE from "three";

export type TimeOfDay = "morning" | "noon" | "evening";
export const TIMES_OF_DAY: readonly TimeOfDay[] = ["morning", "noon", "evening"];

export interface TodPreset {
  /** Kierunek do slonca (XZ: +Z to start trasy, +X to lewa strona). */
  sunDir: [number, number, number];
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  /** Mgla = kolor horyzontu nieba. */
  fog: number;
  /** Poczatek mgly jako ulamek zasiegu (rano mgielka zaczyna sie blizej). */
  fogNear: number;
  skyMid: number;
  skyZenith: number;
  glow: number;
  /** Sila sztucznych promieni wokol slonca 0..1. */
  rays: number;
  cloudLight: number;
  cloudShade: number;
  /** Barwa dali (perspektywa powietrzna): odlegle wzgorza robia sie niebieskawe. */
  haze: number;
  exposure: number;
  /** Korekta barw: nasycenie i mnozniki cieni / swiatel. */
  saturation: number;
  shadowTint: [number, number, number];
  lightTint: [number, number, number];
}

export const TOD: Record<TimeOfDay, TodPreset> = {
  morning: {
    sunDir: [0.72, 0.46, 0.52],
    sunColor: 0xffdcae,
    sunIntensity: 3.0,
    hemiSky: 0xbdd8ff,
    hemiGround: 0xb0b486,
    hemiIntensity: 1.6,
    fog: 0xe4e2e4,
    fogNear: 0.14,
    skyMid: 0xa6cdf4,
    skyZenith: 0x4a86d8,
    glow: 0xffcf9a,
    rays: 0.55,
    cloudLight: 0xfff4ea,
    cloudShade: 0xb9bfe0,
    haze: 0xbccbe6,
    exposure: 1.04,
    saturation: 1.12,
    shadowTint: [0.95, 0.99, 1.08],
    lightTint: [1.04, 1.0, 0.96],
  },
  noon: {
    sunDir: [-0.4, 0.82, 0.4],
    sunColor: 0xfff0d4,
    sunIntensity: 3.0,
    hemiSky: 0x9cc8ff,
    hemiGround: 0xa89458,
    hemiIntensity: 1.05,
    fog: 0xc6def2,
    fogNear: 0.36,
    skyMid: 0x6fb4f4,
    skyZenith: 0x1f66cc,
    glow: 0xfff0c8,
    rays: 0.12,
    cloudLight: 0xffffff,
    cloudShade: 0xc2d0ee,
    haze: 0x9fc0ea,
    exposure: 0.96,
    saturation: 1.18,
    shadowTint: [0.93, 0.98, 1.08],
    lightTint: [1.02, 1.01, 0.98],
  },
  evening: {
    sunDir: [-0.74, 0.36, 0.57],
    sunColor: 0xffbc70,
    sunIntensity: 3.4,
    hemiSky: 0xb4bcf4,
    hemiGround: 0xc09070,
    hemiIntensity: 1.65,
    fog: 0xf4b98a,
    fogNear: 0.24,
    skyMid: 0xb99ac4,
    skyZenith: 0x3b56a8,
    glow: 0xff9a48,
    rays: 0.75,
    cloudLight: 0xffd0a0,
    cloudShade: 0x8a78b0,
    haze: 0xa894c0,
    exposure: 1.08,
    saturation: 1.08,
    shadowTint: [0.95, 0.96, 1.12],
    lightTint: [1.08, 0.99, 0.9],
  },
};

/** Deterministyczny wybor pory dnia z dowolnej liczby (np. chwili startu jazdy). */
export function pickTimeOfDay(seed: number): TimeOfDay {
  let h = Math.imul((Math.floor(seed) >>> 0) ^ 0x9e3779b9, 2654435761) >>> 0;
  // >>> 0: XOR w JS daje liczbe ze znakiem, a ujemne h % 3 to ujemny indeks (undefined, scena padala)
  h = (h ^ (h >>> 15)) >>> 0;
  return TIMES_OF_DAY[h % TIMES_OF_DAY.length];
}

export function isTimeOfDay(v: unknown): v is TimeOfDay {
  return typeof v === "string" && (TIMES_OF_DAY as readonly string[]).includes(v);
}

const CUSTOM_STUB = "vec3 CustomToneMapping( vec3 color ) { return color; }";
const ORIGINAL_CHUNK = THREE.ShaderChunk.tonemapping_pars_fragment;
const f = (n: number) => n.toFixed(3);

/**
 * Korekta barw bez osobnego przebiegu (tanio na telefonie): podmieniamy CustomToneMapping w shaderach
 * three na "Neutral + nasycenie + chlodne cienie / cieple swiatla". Stale sa wpisane w kod, a kazda
 * jazda ma nowy renderer, wiec programy kompiluja sie od razu z wlasciwa pora dnia.
 * Zwraca false, gdy wersja three nie ma spodziewanego miejsca (wtedy zostaje zwykly Neutral).
 */
export function installGrading(p: TodPreset): boolean {
  if (!ORIGINAL_CHUNK.includes(CUSTOM_STUB)) return false;
  THREE.ShaderChunk.tonemapping_pars_fragment = ORIGINAL_CHUNK.replace(
    CUSTOM_STUB,
    `vec3 CustomToneMapping( vec3 color ) {
  vec3 c = NeutralToneMapping( color );
  float l = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
  c = max( mix( vec3( l ), c, ${f(p.saturation)} ), 0.0 );
  c *= mix( vec3( ${p.shadowTint.map(f).join(", ")} ), vec3( ${p.lightTint.map(f).join(", ")} ), smoothstep( 0.02, 0.45, l ) );
  return clamp( c, 0.0, 1.0 );
}`,
  );
  return true;
}
