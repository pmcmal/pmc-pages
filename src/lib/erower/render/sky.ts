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
  col += vec3(1.0, 0.7, 0.4) * pow(sd, 5.0) * 0.28 * (1.0 - y * 0.5);
  col += vec3(1.0, 0.85, 0.6) * pow(sd, 40.0) * 0.55;
  col += vec3(1.0, 0.78, 0.5) * pow(sd, 400.0) * 0.5; // waski blask wokol tarczy
  // miekkie chmury: ciagly szum, szerokie przejscie krawedzi (bez kwantyzacji)
  if (d.y > 0.02) {
    vec2 p = d.xz / (d.y + 0.12) * 1.5 + vec2(uTime * 0.012, 0.0);
    float n = vnoise(p) * 0.55 + vnoise(p * 2.1 + 7.0) * 0.3 + vnoise(p * 4.3) * 0.15;
    float cover = max(smoothstep(0.5, 0.68, n), uOvercast * smoothstep(0.02, 0.18, d.y));
    float shade = clamp((n - 0.5) * 3.0, 0.0, 1.0);
    vec3 cloud = mix(vec3(1.0, 0.98, 0.94), vec3(0.8, 0.84, 0.94), shade * 0.7);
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
    col = mix(col, vec3(1.0, 0.97, 0.92), cir);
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

export function createSky(sunDir: THREE.Vector3, horizon: THREE.Color): Sky {
  const geo = new THREE.SphereGeometry(900, 32, 20);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uHorizon: { value: horizon.clone() },
      uMid: { value: new THREE.Color(0x8cc4f4) },
      uZenith: { value: new THREE.Color(0x3a82dc) },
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
