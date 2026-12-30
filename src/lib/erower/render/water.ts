// Woda jeziora i morza: jeden tani shader (bez renderowania odbic). Kolor zalezy od glebokosci
// (plytko = turkus, gleboko = kolor zbiornika), od kata patrzenia (fresnel: przy horyzoncie odbija
// niebo), z blyskiem slonca na falach i pianka przy brzegu. Glebokosc liczymy z terenu w wezlach
// siatki (ta sama co w terenie, krok 4 m), wiec linia pianki pokrywa sie z prawdziwym brzegiem.
import * as THREE from "three";
import type { Track } from "../track";
import { groundHeight, waterLevel, worldPos, type WaterBody } from "./placement";
import { SUN_DIR } from "./sun";

const VERT = /* glsl */ `
attribute float aDepth;
varying float vDepth;
varying vec3 vWorld;
#include <fog_pars_vertex>
void main() {
  vDepth = aDepth;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const FRAG = /* glsl */ `
precision highp float;
uniform float uTime;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uSky;
uniform vec3 uSun;
varying float vDepth;
varying vec3 vWorld;
#include <fog_pars_fragment>

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  // brzeg: tam gdzie teren siega powyzej wody, nie rysujemy (bez migotania z piaskiem)
  if (vDepth < -0.04) discard;
  float d = max(vDepth, 0.0);
  vec2 p = vWorld.xz;
  float t = uTime;
  // normalna fali: dwie przesuwajace sie sinusoidy w roznych kierunkach (tanie, gladkie)
  vec2 g = vec2(
    cos(p.x * 0.9 + t * 1.3 + sin(p.y * 0.35 + t * 0.4)) * 0.5 + cos(p.x * 2.3 - p.y * 1.7 + t * 2.1) * 0.22,
    cos(p.y * 0.8 - t * 1.1 + sin(p.x * 0.4 - t * 0.5)) * 0.5 + cos(p.y * 2.1 + p.x * 1.9 - t * 1.8) * 0.22
  ) * 0.13;
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  vec3 v = normalize(cameraPosition - vWorld);
  float fres = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0);
  vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 2.6, d));
  col = mix(col, uSky, clamp(fres * 0.85 + 0.06, 0.0, 0.9));
  // blysk slonca: waski lob odbicia + migoczace iskry na grzbietach fal
  vec3 r = reflect(-v, n);
  float sp = max(dot(r, uSun), 0.0);
  col += vec3(1.0, 0.92, 0.72) * (pow(sp, 90.0) * 1.6 + pow(sp, 10.0) * 0.16);
  vec2 cell = floor(p * 2.2);
  float spark = step(0.965, hash(cell + floor(t * 1.5 + hash(cell) * 6.0))) * smoothstep(0.55, 1.0, sp * 3.0);
  col += vec3(1.0, 0.95, 0.8) * spark * 0.8;
  // pianka: pas przy brzegu z falujacym brzegiem i drobnymi pasmami
  float edge = d + 0.12 * sin(t * 1.4 + p.x * 0.9 + p.y * 0.7) + 0.05 * sin(p.x * 2.7 - t * 2.0);
  float foam = smoothstep(0.5, 0.12, edge) * (0.65 + 0.35 * sin(edge * 22.0 - t * 2.5));
  col = mix(col, vec3(0.96, 0.98, 1.0), clamp(foam, 0.0, 0.9));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export function createWaterMaterial(time: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: time,
        uDeep: { value: new THREE.Color(0x2c6f9c) },
        uShallow: { value: new THREE.Color(0x5cc4c4) },
        uSky: { value: new THREE.Color(0xa9d4f4) },
        uSun: { value: SUN_DIR.clone() },
      },
    ]),
    fog: true,
  });
}

/** Siatka wody dla fragmentu [s0,s1] zbiornika w: gesta (4 m) przy brzegu, rzadka dalej. */
export function buildWaterGeometry(track: Track, w: WaterBody, s0: number, s1: number): THREE.BufferGeometry | null {
  const a = Math.max(s0, w.s - w.halfLength);
  const b = Math.min(s1, w.s + w.halfLength);
  if (b <= a) return null;
  const y = waterLevel(track, w);
  // krok wzdluz trasy dopasowany do siatki terenu (s0 + i*4)
  const ss: number[] = [];
  const first = Math.ceil(a / 4) * 4;
  ss.push(a);
  for (let s = first; s < b; s += 4) if (s > a + 0.01) ss.push(s);
  ss.push(b);
  // lateral: kratka terenu 12 + 4k do 60 m, potem rzadziej do farLateral
  const ls: number[] = [];
  const l0 = w.nearLateral - 6;
  ls.push(l0);
  for (let l = 12; l <= 60; l += 4) if (l > l0 + 0.01 && l < w.farLateral) ls.push(l);
  for (const l of [90, 140, 220, 340, 520, 760]) if (l < w.farLateral && l > ls[ls.length - 1]) ls.push(l);
  ls.push(w.farLateral);
  const nl = ls.length;
  const pos: number[] = [];
  const dep: number[] = [];
  for (const s of ss) {
    for (const l of ls) {
      const p = worldPos(track, s, l);
      pos.push(p.x, y, p.z);
      // poza zasiegiem siatki terenu (60 m) uznajemy wode za gleboka
      dep.push(l > 60 ? 6 : y - groundHeight(track, s, l));
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < ss.length - 1; i++) {
    for (let j = 0; j < nl - 1; j++) {
      const k = i * nl + j;
      // ta sama orientacja co poprzednio (lateral rosnie w prawo, normalna w gore)
      idx.push(k, k + 1, k + nl, k + 1, k + nl + 1, k + nl);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aDepth", new THREE.Float32BufferAttribute(dep, 1));
  g.setIndex(idx);
  return g;
}
