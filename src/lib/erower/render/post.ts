// Post-process PS1: scena trafia do malego render targetu (rozmiar = bufor canvasa),
// a pelnoekranowy trojkat przepisuje ja na ekran z korekcja kolorow, winieta,
// kwantyzacja do 15 bitow (5 bitow na kanal) i ditheringiem Bayera 4x4.
// To daje charakterystyczny wyglad PS1 i usuwa mdle, plynne gradienty.
import * as THREE from "three";

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tScene;
uniform float uDither;
varying vec2 vUv;

vec3 toSrgb(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}

// Bayer 4x4 bez tablic (GLSL ES 1.0 w WebGL1 nie lubi indeksowania stala tablica)
float bayer4(vec2 p) {
  vec2 q = mod(floor(p), 4.0);
  float x = q.x, y = q.y;
  float a = mod(x, 2.0), b = mod(floor(x / 2.0), 2.0);
  float c = mod(y, 2.0), d = mod(floor(y / 2.0), 2.0);
  // przeplot bitow: (a^c)*2 + c, (b^d)*... -> standardowa macierz Bayera
  float lo = mod(a + c, 2.0) * 2.0 + c;
  float hi = mod(b + d, 2.0) * 2.0 + d;
  return (lo * 4.0 + hi) / 16.0;
}

void main() {
  vec3 c = texture2D(tScene, vUv).rgb; // liniowe
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // cieple swiatla, chlodniejsze cienie (split toning)
  c *= mix(vec3(0.95, 0.99, 1.07), vec3(1.10, 1.02, 0.88), smoothstep(0.02, 0.55, l));
  // nasycenie
  c = mix(vec3(l), c, 1.2);
  vec3 s = toSrgb(c);
  // kontrast wokol szarosci (lekka krzywa S)
  s = clamp((s - 0.5) * 1.06 + 0.5, 0.0, 1.0);
  // winieta
  vec2 v = vUv - 0.5;
  s *= 1.0 - dot(v, v) * 0.55;
  // 5 bitow na kanal + dither porzadkowy
  float t = (bayer4(gl_FragCoord.xy) - 0.5) * uDither;
  s = floor(s * 31.0 + 0.5 + t) / 31.0;
  gl_FragColor = vec4(s, 1.0);
}`;

export class Ps1Post {
  private target: THREE.WebGLRenderTarget;
  private readonly mat: THREE.ShaderMaterial;
  private readonly geo = new THREE.BufferGeometry();
  private readonly mesh: THREE.Mesh;
  private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quadScene = new THREE.Scene();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.target = Ps1Post.makeTarget(2, 2);
    // jeden duzy trojkat zamiast quada: bez szwu po przekatnej
    this.geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { tScene: { value: this.target.texture }, uDither: { value: 0.85 } },
      depthTest: false,
      depthWrite: false,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.quadScene.add(this.mesh);
  }

  private static makeTarget(w: number, h: number) {
    // SRGB8: sprzet sam koduje przy zapisie i dekoduje przy odczycie, wiec 8 bitow
    // wystarcza takze w ciemnych partiach (liniowy 8-bit dawalby pasy w cieniach).
    const t = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: true,
      generateMipmaps: false,
    });
    t.texture.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  setSize(w: number, h: number) {
    this.target.setSize(w, h);
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    const r = this.renderer;
    r.setRenderTarget(this.target);
    r.render(scene, camera);
    r.setRenderTarget(null);
    r.render(this.quadScene, this.cam);
  }

  dispose() {
    this.target.dispose();
    this.mat.dispose();
    this.geo.dispose();
  }
}
