// Material ziemi i drogi: faktura liczona w shaderze z jednej malej tekstury szumu (bez plikow).
// Dlaczego nie kafelki atlasu: jeden kafelek na pole 4x5 m dawal widoczna kratke i plaskie pasy.
// Tu kolor zalezy od pozycji w swiecie (plamy), od wspolrzednych drogi (bruzdy wzdluz trasy,
// koleiny) i od odleglosci od krawedzi jezdni (postrzepione pobocze), wiec szwow nie widac.
import * as THREE from "three";

/** Rodzaje nawierzchni w atrybucie aGround.z. */
export const GROUND = {
  GRASS: 0, MEADOW: 1, WHEAT: 2, STUBBLE: 3, PLOWED: 4, RAPE: 5, POTATO: 6, SOIL: 7, SAND: 8,
  ASPHALT: 9, GRAVEL: 10, DIRT: 11, VERGE: 12, PAVEMENT: 13, CURB: 14, TRACK: 15,
} as const;

const NOISE = 256;

/** Okresowy szum wartosci (kafelkuje sie bez szwu): 4 kanaly o roznej wielkosci ziarna. */
function noiseTexture(): THREE.DataTexture {
  const data = new Uint8Array(NOISE * NOISE * 4);
  let seed = 1234567;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const layer = (cell: number) => {
    const n = NOISE / cell;
    const grid = Float32Array.from({ length: n * n }, rnd);
    return (x: number, y: number) => {
      const fx = x / cell;
      const fy = y / cell;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const tx = (fx - ix) * (fx - ix) * (3 - 2 * (fx - ix));
      const ty = (fy - iy) * (fy - iy) * (3 - 2 * (fy - iy));
      const at = (i: number, j: number) => grid[(j % n) * n + (i % n)];
      return (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty;
    };
  };
  const big = [layer(64), layer(32)];
  const mid = [layer(16), layer(8)];
  const fine = [layer(4), layer(2)];
  const other = [layer(32), layer(16), layer(8)];
  for (let y = 0; y < NOISE; y++) {
    for (let x = 0; x < NOISE; x++) {
      const k = (y * NOISE + x) * 4;
      data[k] = (big[0](x, y) * 0.65 + big[1](x, y) * 0.35) * 255;
      data[k + 1] = (mid[0](x, y) * 0.65 + mid[1](x, y) * 0.35) * 255;
      data[k + 2] = (fine[0](x, y) * 0.55 + fine[1](x, y) * 0.45) * 255;
      data[k + 3] = (other[0](x, y) * 0.5 + other[1](x, y) * 0.3 + other[2](x, y) * 0.2) * 255;
    }
  }
  const t = new THREE.DataTexture(data, NOISE, NOISE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Kolor sRGB (jak w projekcie graficznym) jako stala GLSL w przestrzeni liniowej. */
const C = (hex: number) => {
  const c = new THREE.Color(hex);
  return `vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)})`;
};

const GLSL = `
uniform sampler2D uNoise;
uniform float uWet;
varying vec4 vGround; // lateral, s, rodzaj, polowa szerokosci jezdni
varying vec2 vWorld;

// pasy co "period" metrow w poprzek drogi; daleko (gdy pas < piksel) wygaszane, zeby nie migotaly
float rows(float x, float period) {
  float f = x / period;
  float w = fwidth(f);
  float v = sin(f * 6.2831853);
  return v * (1.0 - smoothstep(0.18, 0.45, w));
}

vec3 grassColor(vec4 n1, vec4 n2, vec4 n3, float meadow) {
  vec3 c = mix(${C(0x55842f)}, ${C(0x7fac3c)}, smoothstep(0.3, 0.72, n1.r));
  c = mix(c, ${C(0x99aa46)}, smoothstep(0.55, 0.78, n1.a) * (0.55 + meadow * 0.45));
  c = mix(c, ${C(0x3f6e2a)}, smoothstep(0.58, 0.82, n2.g) * 0.7);
  c *= 0.8 + n3.b * 0.42;
  return c;
}

vec3 groundColor() {
  float lat = vGround.x;
  float s = vGround.y;
  int kind = int(vGround.z + 0.5);
  float hw = vGround.w;
  vec4 n1 = texture2D(uNoise, vWorld / 61.0);
  vec4 n2 = texture2D(uNoise, vWorld / 13.0);
  vec4 n3 = texture2D(uNoise, vWorld / 3.1);
  float edge = abs(lat) - hw + (n2.g - 0.5) * 0.9 + (n3.b - 0.5) * 0.35;

  if (kind == 0 || kind == 1) {
    float m = float(kind);
    vec3 c = grassColor(n1, n2, n3, m);
    // drobne kwiatki na lace (kropki z drobnego szumu)
    if (kind == 1) c = mix(c, ${C(0xf2eccf)}, smoothstep(0.74, 0.8, n3.b) * smoothstep(0.45, 0.65, n2.a));
    return c;
  }
  if (kind == 2) { // zboze
    vec3 c = mix(${C(0xc59a35)}, ${C(0xe3c25c)}, smoothstep(0.3, 0.7, n1.r));
    c *= 1.0 + rows(lat + (n3.b - 0.5) * 0.3, 0.9) * 0.13;
    return c * (0.82 + n3.b * 0.36);
  }
  if (kind == 3) { // sciernisko
    vec3 c = mix(${C(0xb99f5c)}, ${C(0xd6c184)}, smoothstep(0.3, 0.7, n1.r));
    c = mix(c, ${C(0x8c7345)}, clamp(-rows(lat, 1.4), 0.0, 1.0) * 0.55);
    return c * (0.8 + n3.b * 0.4);
  }
  if (kind == 4) { // orka: glebokie skiby
    vec3 c = mix(${C(0x6d4a30)}, ${C(0x8a6140)}, smoothstep(0.3, 0.7, n1.a));
    c *= 1.0 + rows(lat + (n2.g - 0.5) * 0.25, 1.1) * 0.3;
    return c * (0.75 + n3.b * 0.5);
  }
  if (kind == 5) { // rzepak
    vec3 c = mix(${C(0xd8b818)}, ${C(0xf2d62c)}, smoothstep(0.3, 0.7, n1.r));
    c = mix(c, ${C(0x6f9430)}, smoothstep(0.52, 0.72, n3.b) * 0.8);
    c *= 1.0 + rows(lat, 1.6) * 0.07;
    return c * (0.9 + n3.b * 0.2);
  }
  if (kind == 6) { // ziemniaki: zielone redliny na brazowej ziemi
    vec3 soil = ${C(0x80603c)} * (0.8 + n3.b * 0.4);
    vec3 leaf = ${C(0x4f8430)} * (0.75 + n3.b * 0.55);
    float r = rows(lat, 1.3) + (n2.g - 0.5) * 0.7;
    return mix(soil, leaf, smoothstep(0.0, 0.5, r));
  }
  if (kind == 7) { // ogrodowa ziemia
    return mix(${C(0x6e4c30)}, ${C(0x94704a)}, n2.g) * (0.75 + n3.b * 0.5);
  }
  if (kind == 8) { // piasek ze zmarszczkami
    vec3 c = mix(${C(0xdcc48a)}, ${C(0xeedcaa)}, n1.r);
    c *= 1.0 + sin(lat * 2.4 + n2.g * 9.0) * 0.04;
    return c * (0.9 + n3.b * 0.2);
  }
  if (kind == 13) { // chodnik z plyt
    vec2 g = abs(fract(vec2(lat, s) / 0.5) - 0.5);
    float joint = smoothstep(0.44, 0.5, max(g.x, g.y)) * (1.0 - smoothstep(0.2, 0.5, fwidth(s / 0.5)));
    return ${C(0xaaa69c)} * (0.85 + n3.b * 0.3) * (1.0 - joint * 0.3);
  }
  if (kind == 14) return ${C(0xc4c1b6)} * (0.85 + n3.b * 0.3) * (1.0 - step(0.94, fract(s / 0.9)) * 0.35);
  if (kind == 15) return mix(grassColor(n1, n2, n3, 0.0), ${C(0x8d7048)}, smoothstep(0.45, 0.62, n2.g) * 0.8);

  vec3 dirtEdge = mix(${C(0x9a8260)}, ${C(0xbca882)}, n2.a) * (0.7 + n3.b * 0.6);
  if (kind == 12) { // pobocze: szutrowo-piaszczysty pas przechodzacy w przykurzona trawe
    vec3 g = grassColor(n1, n2, n3, 0.3);
    g = mix(g, ${C(0x8f9c4a)}, 1.0 - smoothstep(0.9, 2.2, edge));
    return mix(dirtEdge, g, smoothstep(0.45, 0.85, edge));
  }
  float al = abs(lat);
  if (kind == 9) { // asfalt: ziarno, laty, koleiny, pekniecia, wytarta linia przy krawedzi
    vec3 c = ${C(0x666568)} * (0.82 + n3.b * 0.36);
    c = mix(c, ${C(0x7a7672)}, smoothstep(0.55, 0.8, n1.a) * 0.6);
    c = mix(c, ${C(0x555458)}, smoothstep(0.68, 0.73, n2.a) * 0.55);
    float track = 1.0 - smoothstep(0.12, 0.45, abs(abs(al - hw * 0.5) - 0.55));
    c *= 1.0 + track * 0.09;
    c = mix(c, ${C(0x48474a)}, (1.0 - smoothstep(0.002, 0.009, abs(n2.g - 0.5))) * smoothstep(0.62, 0.75, n1.r) * 0.45);
    float line = 1.0 - smoothstep(0.05, 0.09, abs(al - (hw - 0.22)));
    c = mix(c, ${C(0xd8d4c4)}, line * smoothstep(0.3, 0.55, n2.a));
    return mix(c, dirtEdge, smoothstep(-0.12, 0.12, edge));
  }
  if (kind == 10) { // szuter z kamykami i dwiema koleinami
    vec3 c = mix(${C(0x9d8a6a)}, ${C(0xb9a684)}, n2.g) * (0.55 + n3.b * 0.9);
    c = mix(c, ${C(0x8a765a)} * (0.85 + n3.b * 0.3), 1.0 - smoothstep(0.2, 0.55, abs(al - hw * 0.45)));
    return mix(c, dirtEdge, smoothstep(-0.2, 0.2, edge));
  }
  // droga gruntowa: ubite koleiny i trawiasty grzbiet po srodku
  vec3 c = mix(${C(0x8a6840)}, ${C(0xa8865a)}, n2.g) * (0.75 + n3.b * 0.5);
  c = mix(c, ${C(0x7a5c3a)} * (0.9 + n3.b * 0.2), 1.0 - smoothstep(0.2, 0.55, abs(al - hw * 0.45)));
  float crown = 1.0 - smoothstep(0.1, 0.45, al + (n2.g - 0.5) * 0.7);
  c = mix(c, grassColor(n1, n2, n3, 0.0), crown * 0.85);
  return mix(c, grassColor(n1, n2, n3, 0.0) * 0.9, smoothstep(0.0, 0.5, edge));
}
`;

export function createGroundMaterial(wet: THREE.IUniform) {
  const noise = noiseTexture();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNoise = { value: noise };
    shader.uniforms.uWet = wet;
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", () => "attribute vec4 aGround;\nvarying vec4 vGround;\nvarying vec2 vWorld;\nvoid main() {")
      .replace("#include <begin_vertex>", () => "#include <begin_vertex>\n  vGround = aGround;\n  vWorld = (modelMatrix * vec4(transformed, 1.0)).xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", () => GLSL + "void main() {")
      .replace("#include <map_fragment>", () => "diffuseColor.rgb *= groundColor() * mix(vec3(1.0), vec3(0.66, 0.7, 0.78), uWet);");
  };
  material.customProgramCacheKey = () => "erower-ground";
  return { material, dispose: () => { material.dispose(); noise.dispose(); } };
}
