// Niebo: kopula z shaderem (gladki gradient, tarcza slonca z poswiata, miekkie chmury).
// Kolor horyzontu jest wspolny z mgla sceny, zeby daleki teren znikal w niebie.
import * as THREE from "three";

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
precision highp float;
uniform vec3 uHorizon;
uniform vec3 uMid;
uniform vec3 uZenith;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uOvercast;
uniform vec3 uGlow;
uniform vec3 uCloudLight;
uniform vec3 uCloudShade;
uniform float uRays;
varying vec3 vDir;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

void main() {
  vec3 d = normalize(vDir);
  float y = max(d.y, 0.0);
  // gladki gradient: cieply horyzont -> jasny blekit -> glebszy zenit (bez schodkow)
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.32, y));
  col = mix(col, uZenith, smoothstep(0.2, 0.95, y));
  // deszcz: niebo zasnute szarosciami (horyzont zostaje kolorem mgly, wiec dal wtapia sie w niebo)
  vec3 greyCol = mix(uHorizon, vec3(0.34, 0.39, 0.46), smoothstep(0.0, 0.55, y));
  col = mix(col, greyCol, uOvercast);
  float sd = max(dot(d, uSunDir), 0.0) * (1.0 - uOvercast);
  // poswiata slonca: szeroka cieplo-pomaranczowa i waski jasny rdzen
  col = mix(col, uGlow, pow(sd, 6.0) * 0.55 * (1.0 - y * 0.6));
  col += uGlow * pow(sd, 40.0) * 0.45;
  col += vec3(1.0, 0.86, 0.62) * pow(sd, 400.0) * 0.55; // waski blask wokol tarczy
  // sztuczne promienie i delikatna obwodka (halo): szum po kacie wokol kierunku slonca
  if (uRays > 0.0 && sd > 0.3) {
    vec3 t1 = normalize(cross(uSunDir, vec3(0.0, 1.0, 0.0)));
    vec3 t2 = cross(t1, uSunDir);
    float ang = atan(dot(d, t2), dot(d, t1));
    float ray = vnoise(vec2(ang * 7.0, uTime * 0.12)) * vnoise(vec2(ang * 17.0 + 4.0, uTime * 0.07));
    col += uGlow * smoothstep(0.18, 0.7, ray) * pow(sd, 7.0) * uRays * 0.55;
    float ring = acos(min(sd, 1.0)) - 0.24;
    col += uGlow * exp(-ring * ring * 1600.0) * uRays * 0.1;
  }
  // miekkie chmury: ciagly szum, szerokie przejscie krawedzi (bez kwantyzacji)
  if (d.y > 0.02) {
    vec2 p = d.xz / (d.y + 0.12) * 1.5 + vec2(uTime * 0.012, 0.0);
    float n = vnoise(p) * 0.55 + vnoise(p * 2.1 + 7.0) * 0.3 + vnoise(p * 4.3) * 0.15;
    float cover = max(smoothstep(0.5, 0.68, n), uOvercast * smoothstep(0.02, 0.18, d.y));
    float shade = clamp((n - 0.5) * 3.0, 0.0, 1.0);
    vec3 cloud = mix(uCloudLight, uCloudShade, shade * 0.85);
    cloud += vec3(1.0, 0.75, 0.45) * pow(sd, 4.0) * 0.2 * (1.0 - shade);
    cloud = mix(cloud, vec3(0.52, 0.56, 0.62) * (1.0 - 0.3 * shade), uOvercast);
    float fade = smoothstep(0.02, 0.22, d.y); // przy horyzoncie chmury gina w mgle
    col = mix(col, cloud, cover * fade * 0.9);
  }
  // wysokie cirrusy: rozciagniete cienkie pasma, bardzo delikatne, tez zgasaja przy horyzoncie
  if (d.y > 0.12) {
    vec2 q = d.xz / (d.y + 0.25) * vec2(0.7, 2.6) + vec2(uTime * 0.006, 3.0);
    float ci = vnoise(q * 2.0) * 0.6 + vnoise(q * 5.0) * 0.4;
    float cir = smoothstep(0.52, 0.8, ci) * smoothstep(0.12, 0.35, d.y) * 0.28;
    col = mix(col, uCloudLight, cir);
  }
  // mgielka przy horyzoncie: gladkie przejscie w kolor mgly, zeby dal nie mial ostrej krawedzi
  col = mix(col, uHorizon, (1.0 - smoothstep(0.0, 0.07, y)) * 0.6);
  // tarcza slonca z miekkim brzegiem
  col = mix(col, vec3(1.0, 0.97, 0.85), smoothstep(0.9975, 0.9992, sd));
  gl_FragColor = vec4(col, 1.0);
  // to samo mapowanie tonow i sRGB co reszta sceny, inaczej horyzont nie zgra sie z mgla
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface Sky {
  mesh: THREE.Mesh;
  update(time: number): void;
  /** Zachmurzenie 0..1 i kolor horyzontu (wspolny z mgla). */
  setWeather(overcast: number, horizon: THREE.Color): void;
  dispose(): void;
}

export interface SkyColors {
  mid: number;
  zenith: number;
  glow: number;
  cloudLight: number;
  cloudShade: number;
  rays: number;
}

export function createSky(sunDir: THREE.Vector3, horizon: THREE.Color, c: SkyColors): Sky {
  const geo = new THREE.SphereGeometry(900, 32, 20);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uHorizon: { value: horizon.clone() },
      uMid: { value: new THREE.Color(c.mid) },
      uZenith: { value: new THREE.Color(c.zenith) },
      uGlow: { value: new THREE.Color(c.glow) },
      uCloudLight: { value: new THREE.Color(c.cloudLight) },
      uCloudShade: { value: new THREE.Color(c.cloudShade) },
      uRays: { value: c.rays },
      uSunDir: { value: sunDir.clone().normalize() },
      uTime: { value: 0 },
      uOvercast: { value: 0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -3;
  mesh.frustumCulled = false;
  return {
    mesh,
    update: (t) => {
      mat.uniforms.uTime.value = t;
    },
    setWeather: (overcast, h) => {
      mat.uniforms.uOvercast.value = overcast;
      (mat.uniforms.uHorizon.value as THREE.Color).copy(h);
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
