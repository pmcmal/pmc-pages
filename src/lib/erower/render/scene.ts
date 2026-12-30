// Scena jazdy: renderer w niskiej rozdzielczosci (bufor ~240-360 px wysokosci
// skalowany przez CSS `image-rendering: pixelated`), niebo, swiat, rower i kamera.
// Pelne sprzatanie w dispose(): geometrie, materialy, tekstury, renderer.
import * as THREE from "three";
import { HEIGHT_EXAGGERATION } from "../scale";
import type { Track } from "../track";
import type { BikeBuild, RideInput, RideState } from "../types";
import { MeshBuilder } from "./builder";
import { groundHeight, worldPos } from "./placement";
import { createPs1Uniforms } from "./ps1";
import { AUTO_WINDOW, QUALITY, chooseQuality, internalSize, type QualityLevel } from "./quality";
import { createBikeModel, type BikeModel } from "./rider";
import { World } from "./world";

/**
 * Konwencja przechylu: RideState.lean > 0 = przechyl w prawo (jak lateral > 0).
 * Jedno miejsce do odwrocenia, gdyby sim liczyl odwrotnie.
 */
export const LEAN_SIGN = 1;

const FOG_COLOR = 0xe6d2a6;
const SUN_DIR = new THREE.Vector3(-0.55, 0.5, 0.67).normalize();
const ROUGHNESS: Record<string, number> = { asphalt: 0.25, gravel: 0.8, dirt: 1, grass: 1.4 };

export interface SceneOptions {
  canvas: HTMLCanvasElement;
  track: Track;
  build: BikeBuild;
  placeNames: Record<string, string>;
  reducedMotion: boolean;
  /** Start na stalym poziomie (testy/zrzuty) - bez autodoboru po FPS. */
  fixedQuality?: QualityLevel;
  onQualityChange?: (level: QualityLevel) => void;
}

export class RideScene {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.15, 1100);
  private readonly uniforms = createPs1Uniforms();
  private readonly world: World;
  private readonly bike: BikeModel;
  private readonly sky = new THREE.Group();
  private readonly skyDisposables: Array<{ dispose(): void }> = [];
  private readonly track: Track;
  private readonly reducedMotion: boolean;
  private readonly onQualityChange?: (level: QualityLevel) => void;

  private level: QualityLevel;
  private cssW = 640;
  private cssH = 360;
  private first = true;
  private time = 0;
  private autoTimes: number[] = [];
  private autoElapsed = 0;
  private autoFrames = 0;
  private autoDone: boolean;

  // wygladzone wartosci kamery i roweru
  private yaw = 0;
  private pitch = 0;
  private prevLateral = 0;
  private camPos = new THREE.Vector3();
  private camTarget = new THREE.Vector3();
  private shake = 0;

  constructor(opts: SceneOptions) {
    this.track = opts.track;
    this.reducedMotion = opts.reducedMotion;
    this.onQualityChange = opts.onQualityChange;
    this.level = opts.fixedQuality ?? "medium";
    this.autoDone = !!opts.fixedQuality;

    this.renderer = new THREE.WebGLRenderer({ canvas: opts.canvas, antialias: false, alpha: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(1);
    this.renderer.setClearColor(FOG_COLOR, 1);

    this.world = new World({ track: opts.track, placeNames: opts.placeNames, uniforms: this.uniforms, quality: this.level });
    this.scene.add(this.world.group);

    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0xb5ab85, 1.25));
    const sun = new THREE.DirectionalLight(0xfff0c8, 1.9);
    sun.position.copy(SUN_DIR).multiplyScalar(100);
    this.scene.add(sun);
    // swiatlo wypelniajace z przeciwnej strony: sciany domow w cieniu nie sa szare
    const fill = new THREE.DirectionalLight(0xffd9a8, 0.8);
    fill.position.set(SUN_DIR.x * -1, 0.3, SUN_DIR.z * -1).multiplyScalar(100);
    this.scene.add(fill);

    this.buildSky();
    this.scene.add(this.sky);

    this.bike = createBikeModel(opts.build, this.uniforms);
    this.scene.add(this.bike.group);

    this.applyQuality();
  }

  get quality(): QualityLevel {
    return this.level;
  }

  setQuality(level: QualityLevel) {
    if (level === this.level) return;
    this.level = level;
    this.world.setQuality(level);
    this.applyQuality();
    this.resize(this.cssW, this.cssH);
    this.first = true; // przebuduj caly zasieg od razu
  }

  private applyQuality() {
    const q = QUALITY[this.level];
    this.scene.fog = new THREE.Fog(FOG_COLOR, q.range * 0.3, q.range * 0.97);
  }

  resize(cssW: number, cssH: number) {
    this.cssW = cssW;
    this.cssH = cssH;
    const { w, h } = internalSize(cssW, cssH, this.level);
    this.renderer.setSize(w, h, false);
    this.uniforms.uGrid.value.set(w * 0.4, h * 0.4);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Impuls kamery po uderzeniu (dziura, garb); pomijany przy prefers-reduced-motion. */
  impulse(amount: number) {
    if (!this.reducedMotion) this.shake = Math.max(this.shake, amount);
  }

  // ------------------------------------------------------------------ niebo

  private buildSky() {
    const geo = new THREE.SphereGeometry(900, 18, 10);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const horizon = new THREE.Color(0xf0dcae);
    const mid = new THREE.Color(0x9cc4e6);
    const zenith = new THREE.Color(0x4a88cc);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) / 900;
      if (y < 0) c.copy(horizon);
      else if (y < 0.3) c.copy(horizon).lerp(mid, y / 0.3);
      else c.copy(mid).lerp(zenith, Math.min(1, (y - 0.3) / 0.6));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false });
    const dome = new THREE.Mesh(geo, mat);
    dome.renderOrder = -3;
    dome.frustumCulled = false;
    this.sky.add(dome);
    this.skyDisposables.push(geo, mat);

    // slonce: tarcza z poswiata, ustawione w kierunku swiatla
    const sunGeo = new THREE.CircleGeometry(26, 12);
    const glowGeo = new THREE.CircleGeometry(60, 14);
    const sunMat = new THREE.MeshBasicMaterial({ color: 0xfff4c8, fog: false, depthWrite: false });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffe9a8, fog: false, transparent: true, opacity: 0.25, depthWrite: false });
    for (const [g, m, order] of [[glowGeo, glowMat, -2], [sunGeo, sunMat, -1]] as const) {
      const mesh = new THREE.Mesh(g, m);
      mesh.position.copy(SUN_DIR).multiplyScalar(800);
      mesh.lookAt(0, 0, 0);
      mesh.renderOrder = order;
      mesh.frustumCulled = false;
      this.sky.add(mesh);
    }
    this.skyDisposables.push(sunGeo, glowGeo, sunMat, glowMat);

    // chmury: splaszczone bryly z pudelek, rozmieszczone wokol
    const cb = new MeshBuilder();
    cb.box(0, 0, 0, 90, 12, 40, 0, 0xffffff);
    cb.box(30, 6, 5, 55, 14, 30, 0, 0xf6f1e8);
    cb.box(-32, 3, -4, 50, 10, 32, 0, 0xe8e2d8);
    const cloudGeo = cb.build()!;
    const cloudMat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthWrite: false });
    this.skyDisposables.push(cloudGeo, cloudMat);
    for (let i = 0; i < 9; i++) {
      const az = (i / 9) * Math.PI * 2 + 0.4;
      const el = 0.2 + ((i * 37) % 11) / 11 * 0.35;
      const cloud = new THREE.Mesh(cloudGeo, cloudMat);
      cloud.position.set(Math.sin(az) * 700 * Math.cos(el), Math.sin(el) * 700, Math.cos(az) * 700 * Math.cos(el));
      cloud.rotation.y = az;
      cloud.frustumCulled = false;
      cloud.renderOrder = -1;
      this.sky.add(cloud);
    }
  }

  // ------------------------------------------------------------------ klatka

  /** Aktualizuje scene wg stanu jazdy i rysuje klatke. dt w sekundach. */
  frame(state: RideState, input: RideInput, dt: number) {
    const track = this.track;
    this.time += dt;
    const wasFirst = this.first;
    this.world.update(state.s, wasFirst);
    this.first = false;
    this.world.animate(this.time);

    // pozycja roweru: droga + odsuniecie, wysokosc z terenu (poza jezdnia inna niz droga)
    const p = worldPos(track, state.s, state.lateral);
    const y = groundHeight(track, state.s, state.lateral);
    const speed = Math.max(0, state.speed);

    // kat wzgledem drogi z tempa zmiany lateral (skret w prawo = mniejszy heading)
    const latDot = dt > 0 ? (state.lateral - this.prevLateral) / dt : 0;
    this.prevLateral = state.lateral;
    const targetYaw = Math.max(-0.5, Math.min(0.5, Math.atan2(latDot, Math.max(speed, 2))));
    this.yaw += (targetYaw - this.yaw) * Math.min(1, dt * 8);
    // render ma przesadzone przewyzszenia, wiec pochylenie roweru tez (inaczej "lata" nad droga)
    const targetPitch = Math.atan(track.slopeAt(state.s) * HEIGHT_EXAGGERATION);
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 6);

    const heading = p.heading - this.yaw;
    this.bike.group.position.set(p.x, y, p.z);
    this.bike.group.rotation.set(-this.pitch, heading, state.lean * LEAN_SIGN, "YXZ");
    this.bike.update(state, input, dt);

    // kamera za rowerem, z opoznieniem
    const camS = Math.max(0, state.s - 3.7);
    const cp = worldPos(track, camS, state.lateral * 0.8);
    const camGround = groundHeight(track, camS, state.lateral * 0.8);
    const desired = new THREE.Vector3(cp.x, Math.max(cp.y, camGround) + 1.75, cp.z);
    const lp = worldPos(track, state.s + 8, state.lateral * 0.45);
    const look = new THREE.Vector3(lp.x, groundHeight(track, state.s + 8, state.lateral * 0.45) + 0.9, lp.z);
    if (wasFirst || this.camPos.lengthSq() === 0) {
      this.camPos.copy(desired);
      this.camTarget.copy(look);
    }
    const k = 1 - Math.exp(-dt * 9);
    this.camPos.lerp(desired, k);
    this.camTarget.lerp(look, 1 - Math.exp(-dt * 12));

    this.camera.position.copy(this.camPos);
    if (!this.reducedMotion) {
      const rough = (ROUGHNESS[state.surface] ?? 1) * Math.min(1, speed / 8);
      this.camera.position.y += Math.sin(this.time * 31) * 0.012 * rough + Math.sin(this.time * 13) * 0.008 * rough;
      this.camera.position.y += Math.sin(this.time * 47) * this.shake * 0.15;
      this.camera.position.x += Math.cos(this.time * 53) * this.shake * 0.08;
      this.shake = Math.max(0, this.shake - dt * 2.5);
    }
    this.camera.lookAt(this.camTarget);
    if (!this.reducedMotion) this.camera.rotateZ(-state.lean * LEAN_SIGN * 0.3);
    const fov = 68 + (this.reducedMotion ? 0 : Math.min(9, speed * 0.45));
    if (Math.abs(fov - this.camera.fov) > 0.05) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    this.sky.position.copy(this.camera.position);

    this.renderer.render(this.scene, this.camera);
    this.sampleFps(dt);
  }

  /** Ponowne narysowanie ostatniej klatki (po zmianie rozmiaru w pauzie, gdy canvas sie wyczyscil). */
  redraw() {
    this.renderer.render(this.scene, this.camera);
  }

  /** Autodobor jakosci: pierwsze AUTO_WINDOW sekund (po rozgrzewce shaderow) liczymy czasy klatek. */
  private sampleFps(dt: number) {
    if (this.autoDone) return;
    this.autoFrames++;
    if (this.autoFrames <= 25) return; // kompilacja shaderow i budowa pierwszych kawalkow
    if (dt * 1000 < 250) this.autoTimes.push(dt * 1000);
    this.autoElapsed += dt;
    if (this.autoElapsed >= AUTO_WINDOW) {
      this.autoDone = true;
      const next = chooseQuality(this.autoTimes, this.level);
      if (next !== this.level) {
        this.setQuality(next);
        this.onQualityChange?.(next);
      }
    }
  }

  dispose() {
    this.world.dispose();
    this.bike.dispose();
    for (const d of this.skyDisposables) d.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
