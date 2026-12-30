// Niebo: kopula z shaderem (gradient, tarcza slonca z poswiata, pikselowe chmury).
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
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.28, y));
  col = mix(col, uZenith, smoothstep(0.22, 0.85, y));
  float sd = max(dot(d, uSunDir), 0.0);
  // poswiata wokol slonca (cieplejszy, jasniejszy horyzont po jego stronie)
  col += vec3(1.0, 0.62, 0.28) * pow(sd, 6.0) * 0.32 * (1.0 - y * 0.6);
  col += vec3(1.0, 0.8, 0.5) * pow(sd, 48.0) * 0.5;
  // chmury: rzutowanie na plaszczyzne, szum schodkowany do 3 poziomow (pikselowy, retro)
  if (d.y > 0.02) {
    vec2 p = d.xz / (d.y + 0.12) * 1.6 + vec2(uTime * 0.012, 0.0);
    float n = vnoise(p) * 0.55 + vnoise(p * 2.1 + 7.0) * 0.3 + vnoise(p * 4.3) * 0.15;
    float cover = smoothstep(0.54, 0.58, n);
    float shade = floor(clamp((n - 0.52) * 7.0, 0.0, 2.0)) / 2.0; // 0..1 w trzech stopniach
    vec3 cloud = mix(vec3(1.0, 0.97, 0.9), vec3(0.74, 0.76, 0.88), shade);
    cloud += vec3(1.0, 0.7, 0.4) * pow(sd, 4.0) * 0.25 * (1.0 - shade); // brzegi od strony slonca
    float fade = smoothstep(0.02, 0.2, d.y); // przy horyzoncie chmury gina w mgle
    col = mix(col, mix(uHorizon, cloud, 0.9), cover * fade * 0.92);
  }
  // tarcza slonca
  col = mix(col, vec3(1.0, 0.97, 0.82), smoothstep(0.9985, 0.9992, sd));
  gl_FragColor = vec4(col, 1.0);
}`;

export interface Sky {
  mesh: THREE.Mesh;
  update(time: number): void;
  dispose(): void;
}

export function createSky(sunDir: THREE.Vector3, horizon: THREE.Color): Sky {
  const geo = new THREE.SphereGeometry(900, 24, 14);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms: {
      uHorizon: { value: horizon.clone() },
      uMid: { value: new THREE.Color(0x7fb2e8) },
      uZenith: { value: new THREE.Color(0x2e6cc4) },
      uSunDir: { value: sunDir.clone().normalize() },
      uTime: { value: 0 },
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
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}
