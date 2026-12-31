// Scena jazdy: renderer w pelnej rozdzielczosci urzadzenia (z limitem dpr per jakosc)
// z antyaliasingiem, gladkie niebo, swiat, rower i kamera. Styl: gladki low-poly jak w grach mobilnych.
// Pelne sprzatanie w dispose(): geometrie, materialy, tekstury, renderer.
import * as THREE from "three";
import { HEIGHT_EXAGGERATION } from "../scale";
import type { Track } from "../track";
import type { BikeBuild, RideInput, RideState } from "../types";
import { groundHeight, worldPos } from "./placement";
import { createSky, type Sky } from "./sky";
import { Backdrop } from "./backdrop";
import { TOD, installGrading, isTimeOfDay, pickTimeOfDay, type TimeOfDay, type TodPreset } from "./tod";
import { AUTO_WINDOW, QUALITY, chooseQuality, pixelRatioFor, type QualityLevel } from "./quality";
import { createBikeModel, type BikeModel } from "./rider";
import { SUN_DIR } from "./sun";
import { getPickupProgress } from "../sim/ride";
import { Pickups } from "./pickups";
import { World } from "./world";
import { preloadRideAssets } from "./assets";
import { farmReady } from "./critters";
import { natureReady } from "./nature";
import { EventsView, Weather } from "./events-view";

/**
 * Konwencja przechylu: RideState.lean > 0 = przechyl w prawo (jak lateral > 0).
 * Jedno miejsce do odwrocenia, gdyby sim liczyl odwrotnie.
 */
export const LEAN_SIGN = 1;

/** Kamera: odleglosc za rowerem, wysokosc nad ziemia i przesuniecie w prawo [m]. */
const CAM_BACK = 3.9;
const CAM_HEIGHT = 2.3;
const CAM_SIDE = 0.35;
/** Prezentacja roweru: ile sekund kamera stoi z boku i kiedy konczy przejazd za plecy. */
const INTRO_HOLD = 1.2;
const INTRO_END = 3.6;

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Kolor mgly i horyzontu w deszczu (szary, chlodny) oraz sila zasnucia nieba. */
const RAIN_FOG = new THREE.Color(0x98a2ad);
// Cienie slonca: ortograficzny frustum ~ +-SHADOW_HALF m wokol punktu tuz przed rowerem.
// Wezszy = ostrzejsze cienie przy tej samej mapie; 34 m obejmuje rower, drzewa i domy przy drodze.
const SHADOW_HALF = 34;
const SHADOW_AHEAD = 12;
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
  /** Pora dnia; brak = losowana z chwili startu jazdy. */
  timeOfDay?: TimeOfDay;
}

function chooseTime(opts: SceneOptions): TimeOfDay {
  // ?tod=morning|noon|evening tylko w dev (zrzuty i porownania)
  if (import.meta.env.DEV && typeof window !== "undefined") {
    const q = new URLSearchParams(window.location.search).get("tod");
    if (isTimeOfDay(q)) return q;
  }
  return opts.timeOfDay ?? pickTimeOfDay(Date.now() / 1000);
}

/**
 * Pionowy kat widzenia. W poziomie 68 stopni; na waskim ekranie (telefon w pionie) poszerzamy
 * go tak, by w poziomie bylo widac mniej wiecej tyle co przy proporcjach 1.2 - inaczej
 * rowerzysta zaslanial pol ekranu. Limit 92 stopnie, bo dalej obraz za mocno sie rozciaga.
 */
export function baseFov(aspect: number): number {
  const ref = 1.2;
  if (aspect >= ref) return 68;
  const half = Math.atan((Math.tan((68 * Math.PI) / 360) * ref) / Math.max(0.3, aspect));
  return Math.min(92, (half * 360) / Math.PI);
}

export class RideScene {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(68, 16 / 9, 0.15, 1100);
  private readonly world: World;
  private readonly pickups: Pickups;
  private readonly bike: BikeModel;
  private readonly sky: Sky;
  private readonly eventsView: EventsView;
  private readonly weather: Weather;
  private readonly hemi: THREE.HemisphereLight;
  private readonly fogColor = new THREE.Color();
  private readonly tod: TodPreset;
  private readonly backdrop: Backdrop;
  /** Wygladzone zachmurzenie/mokro (szybko rosnie, wolno schnie). */
  private wet = 0;
  private readonly sun: THREE.DirectionalLight;
  private shadowsOn = false;
  private readonly track: Track;
  private readonly reducedMotion: boolean;
  private readonly onQualityChange?: (level: QualityLevel) => void;

  private level: QualityLevel;
  private cssW = 640;
  private cssH = 360;
  private first = true;
  /** Czy canvas ma juz narysowana klatke (po zmianie rozmiaru trzeba ja od razu powtorzyc). */
  private drawn = false;
  private pendingLevel: QualityLevel | null = null;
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
  /** Tempo jazdy z RideView (pacing.ts): przy x40 kamera nie moze zostawac w tyle. */
  timeScale = 1;
  private readonly prevBike = new THREE.Vector3();

  constructor(opts: SceneOptions) {
    this.track = opts.track;
    this.reducedMotion = opts.reducedMotion;
    this.onQualityChange = opts.onQualityChange;
    this.level = opts.fixedQuality ?? "medium";
    this.autoDone = !!opts.fixedQuality;
    const tod = TOD[chooseTime(opts)];
    this.tod = tod;
    this.fogColor.set(tod.fog);
    SUN_DIR.set(...tod.sunDir).normalize();
    const graded = installGrading(tod);

    this.renderer = new THREE.WebGLRenderer({ canvas: opts.canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
    // Neutralne mapowanie tonow (Khronos PBR Neutral): nie wyszarza nasyconych kolorow jak ACES, a jasne partie nie przepalaja sie.
    // (nasycenie i barwy cieni dodaje tod.ts przez CustomToneMapping)
    this.renderer.toneMapping = graded ? THREE.CustomToneMapping : THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = tod.exposure;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(this.fogColor, 1);
    // diagnostyka tylko w dev: liczba draw calli/trojkatow ostatniej klatki (zrzuty, pomiary)
    if (import.meta.env.DEV) (window as unknown as { __erInfo?: unknown }).__erInfo = this.renderer.info;

    this.world = new World({ track: opts.track, placeNames: opts.placeNames, quality: this.level, waterSky: tod.skyMid });
    this.scene.add(this.world.group);
    this.backdrop = new Backdrop(opts.track, this.level, tod.haze);
    this.scene.add(this.backdrop.group);
    this.pickups = new Pickups(opts.track);
    this.scene.add(this.pickups.group);

    // Hemisphere: niebo z gory, cieplo odbite od ziemi z dolu - wypelnia cienie kolorem zamiast czerni.
    this.hemi = new THREE.HemisphereLight(tod.hemiSky, tod.hemiGround, tod.hemiIntensity);
    this.scene.add(this.hemi);
    // Cieple slonce. Na medium/high rzuca prawdziwe, miekkie cienie (mapa podaza za rowerem, patrz
    // updateShadow); na low zostaje tylko plama pod rowerem, a bryly cieniuje sam Lambert.
    const sun = new THREE.DirectionalLight(tod.sunColor, tod.sunIntensity);
    sun.position.copy(SUN_DIR).multiplyScalar(100);
    this.sun = sun;
    this.scene.add(sun);
    this.scene.add(sun.target);

    this.sky = createSky(SUN_DIR, this.fogColor, {
      mid: tod.skyMid,
      zenith: tod.skyZenith,
      glow: tod.glow,
      cloudLight: tod.cloudLight,
      cloudShade: tod.cloudShade,
      rays: this.level === "low" ? 0 : tod.rays,
    });
    this.scene.add(this.sky.mesh);

    this.bike = createBikeModel(opts.build);
    this.scene.add(this.bike.group);
    this.bike.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.name !== "blob") {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });

    this.eventsView = new EventsView(opts.track);
    this.scene.add(this.eventsView.group);
    this.weather = new Weather(opts.reducedMotion);
    this.scene.add(this.weather.group);

    this.applyQuality();

    // Gdy modeli nie ma jeszcze w pamieci (brak ekranu ladowania): wczytaj je i przebuduj swiat.
    // Do tego czasu (albo przy bledzie sieci) widac ksztalty proceduralne.
    if (!natureReady() || !farmReady()) {
      preloadRideAssets()
        .then(() => {
          if (this.disposed) return;
          this.world.rebuild();
          this.first = true;
        })
        .catch((e) => console.warn("e-rower: nie udalo sie wczytac modeli", e));
    }
  }
  private disposed = false;

  get quality(): QualityLevel {
    return this.level;
  }

  setQuality(level: QualityLevel) {
    if (level === this.level) return;
    this.level = level;
    this.world.setQuality(level);
    this.backdrop.setQuality(level);
    this.applyQuality();
    this.drawn = false; // swiat jest teraz pusty, narysuje go dopiero frame()
    this.resize(this.cssW, this.cssH);
    this.first = true; // przebuduj caly zasieg od razu
  }

  private applyQuality() {
    const q = QUALITY[this.level];
    this.scene.fog = new THREE.Fog(this.fogColor.clone(), q.range * this.tod.fogNear, q.range * 0.97);
    this.applyShadows(q.shadowMap);
  }

  /** Wlacza/wylacza mape cieni i dobiera jej rozmiar; po zmianie trybu materialy trzeba przekompilowac. */
  private applyShadows(size: number) {
    const on = size > 0;
    const sh = this.sun.shadow;
    if (on && sh.mapSize.x !== size) {
      sh.map?.dispose();
      sh.map = null;
      sh.mapSize.set(size, size);
    }
    if (on) {
      const cam = sh.camera;
      cam.left = -SHADOW_HALF;
      cam.right = SHADOW_HALF;
      cam.top = SHADOW_HALF;
      cam.bottom = -SHADOW_HALF;
      cam.near = 1;
      cam.far = 260;
      cam.updateProjectionMatrix();
      // bias: normalBias usuwa "trad" na lagodnych zboczach terenu, maly bias - cienie przy samym obiekcie
      sh.bias = -0.0004;
      sh.normalBias = 0.05;
      sh.radius = 2.2;
    }
    this.renderer.shadowMap.enabled = on;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.sun.castShadow = on;
    const [hemi, sun] = this.lightLevels(on);
    this.hemi.intensity = hemi;
    this.sun.intensity = sun;
    this.world.setShadows(on);
    // plama pod rowerem tylko gdy nie ma prawdziwego cienia
    const blob = this.bike.group.getObjectByName("blob");
    if (blob) blob.visible = !on;
    if (on !== this.shadowsOn) {
      this.shadowsOn = on;
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(m)) m.forEach((x) => (x.needsUpdate = true));
        else if (m) m.needsUpdate = true;
      });
    }
  }

  /** Natezenia [wypelniajace, slonce]: bez mapy cieni wiecej wypelnienia i slabsze slonce. */
  private lightLevels(shadows: boolean): [number, number] {
    const t = this.tod;
    return shadows ? [t.hemiIntensity, t.sunIntensity] : [t.hemiIntensity * 1.3, t.sunIntensity * 0.82];
  }

  /**
   * Przesuwa okno cieni za rowerem. Pozycja jest zaokraglona do teksela mapy w ukladzie swiatla,
   * inaczej cienie "plyna" i migocza przy kazdym ruchu kamery.
   */
  private updateShadow(x: number, y: number, z: number, heading: number) {
    if (!this.shadowsOn) return;
    const tx = x + Math.sin(heading) * SHADOW_AHEAD;
    const tz = z + Math.cos(heading) * SHADOW_AHEAD;
    const texel = (SHADOW_HALF * 2) / this.sun.shadow.mapSize.x;
    const dir = SUN_DIR;
    const right = new THREE.Vector3().crossVectors(UP_AXIS, dir).normalize();
    const up = new THREE.Vector3().crossVectors(dir, right).normalize();
    const t = new THREE.Vector3(tx, y, tz);
    const a = Math.round(t.dot(right) / texel) * texel;
    const b = Math.round(t.dot(up) / texel) * texel;
    const c = t.dot(dir);
    t.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(dir, c);
    this.sun.target.position.copy(t);
    this.sun.position.copy(t).addScaledVector(dir, 120);
    this.sun.target.updateMatrixWorld();
    this.world.shadowFocus(this.lastShadowS);
  }
  private lastShadowS = 0;

  resize(cssW: number, cssH: number) {
    this.cssW = cssW;
    this.cssH = cssH;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    // Bufor = rozmiar okna x dpr (z limitem), canvas wypelnia hosta przez CSS - bez skalowania calkowitego.
    this.renderer.setPixelRatio(pixelRatioFor(this.level, dpr));
    this.renderer.setSize(Math.max(2, cssW), Math.max(2, cssH), false);
    const st = this.renderer.domElement.style;
    st.position = "absolute";
    st.left = "0";
    st.top = "0";
    st.width = "100%";
    st.height = "100%";
    this.camera.aspect = Math.max(2, cssW) / Math.max(2, cssH);
    this.camera.updateProjectionMatrix();
    // setSize czysci bufor: bez narysowania w tym samym zadaniu mignela by czarna klatka (obrot telefonu)
    if (this.drawn) this.redraw();
  }

  /** Impuls kamery po uderzeniu (dziura, garb); pomijany przy prefers-reduced-motion. */
  impulse(amount: number) {
    if (!this.reducedMotion) this.shake = Math.max(this.shake, amount);
  }

  // ------------------------------------------------------------------ klatka

  /**
   * Przygotowanie przed odslonieciem jazdy: buduje swiat wokol startu i kompiluje shadery, zeby
   * pierwsze klatki na telefonie nie trwaly sekundami (czarny ekran). Czas jazdy stoi (dt = 0).
   */
  async prepare(state: RideState, input: RideInput) {
    this.frame(state, input, 0, false);
    const warm = this.world.warmup();
    this.scene.add(warm.group);
    // pies, traktor i pogoda sa na starcie ukryte: na czas rozgrzewki pokazujemy wszystko
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
      if (o.frustumCulled) {
        culled.push(o);
        o.frustumCulled = false;
      }
    });
    try {
      // limit czasu: po utracie kontekstu WebGL compileAsync moglby czekac w nieskonczonosc
      await Promise.race([this.renderer.compileAsync(this.scene, this.camera), new Promise((r) => setTimeout(r, 8000))]);
      this.redraw(); // wgrywa tez geometrie, tekstury i shadery mapy cieni
    } finally {
      for (const o of hidden) o.visible = false;
      for (const o of culled) o.frustumCulled = true;
      this.scene.remove(warm.group);
      warm.dispose();
    }
    this.redraw();
    this.drawn = true;
  }

  /** Aktualizuje scene wg stanu jazdy i rysuje klatke. dt w sekundach. */
  frame(state: RideState, input: RideInput, dt: number, draw = true) {
    // zmiana jakosci na poczatku klatki: czysci canvas, wiec rysujemy go jeszcze w tym samym zadaniu
    if (this.pendingLevel) {
      const next = this.pendingLevel;
      this.pendingLevel = null;
      this.setQuality(next);
      this.onQualityChange?.(next);
    }
    const track = this.track;
    this.time += dt;
    const wasFirst = this.first;
    this.world.update(state.s, wasFirst);
    this.first = false;
    this.world.animate(this.time);
    this.backdrop.update(state.s, this.time);
    this.pickups.update(state.s, getPickupProgress(state), dt);

    // pozycja roweru: droga + odsuniecie, wysokosc z terenu (poza jezdnia inna niz droga)
    const p = worldPos(track, state.s, state.lateral);
    const y = groundHeight(track, state.s, state.lateral);
    const speed = Math.max(0, state.speed);

    // Przyspieszona jazda: przesuwamy kamere o "nadwyzke" ruchu roweru, wiec wygladzanie
    // (liczone z realnego dt) widzi taki sam ruch jak w x1 i trzyma ten sam dystans.
    const bikeNow = new THREE.Vector3(p.x, y, p.z);
    if (!wasFirst && this.timeScale > 1) {
      const extra = bikeNow.clone().sub(this.prevBike).multiplyScalar(1 - 1 / this.timeScale);
      this.camPos.add(extra);
      this.camTarget.add(extra);
    }
    this.prevBike.copy(bikeNow);

    // kat wzgledem drogi z tempa zmiany lateral (skret w prawo = mniejszy heading)
    const latDot = dt > 0 ? (state.lateral - this.prevLateral) / dt : 0;
    this.prevLateral = state.lateral;
    const targetYaw = Math.max(-0.5, Math.min(0.5, Math.atan2(latDot, Math.max(speed, 2))));
    this.yaw += (targetYaw - this.yaw) * Math.min(1, dt * 8);
    // render ma przesadzone przewyzszenia, wiec pochylenie roweru tez (inaczej "lata" nad droga)
    const targetPitch = Math.atan(track.slopeAt(state.s) * HEIGHT_EXAGGERATION);
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 6);

    const heading = p.heading - this.yaw;
    this.lastShadowS = state.s;
    this.updateShadow(p.x, y, p.z, p.heading);
    this.bike.group.position.set(p.x, y, p.z);
    this.bike.group.rotation.set(-this.pitch, heading, state.lean * LEAN_SIGN, "YXZ");
    this.bike.update(state, input, dt);

    // kamera za rowerem, z opoznieniem. Wyzej i lekko z prawej (strona napedu): na wysokosci
    // glowy rowerzysta zaslanial caly rower, a gracz ma widziec czesci, ktore zlozyl.
    const camL = state.lateral * 0.8 + CAM_SIDE;
    const desired = this.chasePoint(state.s - CAM_BACK, camL);
    const lp = worldPos(track, state.s + 8, state.lateral * 0.45);
    const look = new THREE.Vector3(lp.x, groundHeight(track, state.s + 8, state.lateral * 0.45) + 0.55, lp.z);
    // Prezentacja roweru na starcie: kamera zaczyna z boku (strona napedu) i przez kilka sekund
    // przechodzi za plecy. Z tylu rowerzysta zaslania rower, a gracz chce zobaczyc, co zlozyl.
    const intro = this.reducedMotion ? 1 : smoothstep(INTRO_HOLD, INTRO_END, this.time);
    if (intro < 1) {
      const side = worldPos(track, state.s + 0.4, state.lateral + 2.7);
      const sideY = groundHeight(track, state.s + 0.4, state.lateral + 2.7) + 1.05;
      desired.lerpVectors(new THREE.Vector3(side.x, Math.max(side.y, sideY), side.z), desired, intro);
      look.lerpVectors(new THREE.Vector3(p.x, y + 0.75, p.z), look, intro);
    }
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
    const fov = baseFov(this.camera.aspect) + (this.reducedMotion ? 0 : Math.min(9, speed * 0.45));
    if (Math.abs(fov - this.camera.fov) > 0.05) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    this.sky.mesh.position.copy(this.camera.position);
    this.sky.update(this.time);

    this.eventsView.update(state, dt, this.time);
    this.updateWeather(state, speed, dt, heading);

    if (!draw) return;
    this.redraw();
    this.drawn = true;
    this.sampleFps(dt);
  }

  /** Pogoda: szare niebo i mgla, ciemniejsze swiatlo, mokro, deszcz i smugi wiatru, kolysanie roslin. */
  private updateWeather(state: RideState, speed: number, dt: number, heading: number) {
    const rain = state.rain ?? 0;
    const wind = state.wind ?? 0;
    // zachmurzenie rosnie od razu z deszczem, wysycha wolniej (kaluze po przejsciu chmury)
    this.wet += (rain - this.wet) * Math.min(1, dt * (rain > this.wet ? 1.5 : 0.35));
    const w = this.wet;
    this.fogColor.set(this.tod.fog).lerp(RAIN_FOG, Math.min(1, w * 0.95));
    const fog = this.scene.fog as THREE.Fog;
    const range = QUALITY[this.level].range;
    fog.color.copy(this.fogColor);
    fog.near = range * this.tod.fogNear * (1 - 0.55 * w);
    fog.far = range * 0.97 * (1 - 0.3 * w);
    this.renderer.setClearColor(this.fogColor, 1);
    this.sky.setWeather(Math.min(1, w * 1.1), this.fogColor);
    // bazowe natezenia zaleza od pory dnia i od cieni (applyShadows)
    const [baseHemi, baseSun] = this.lightLevels(this.shadowsOn);
    this.hemi.intensity = baseHemi * (1 - 0.1 * w);
    this.sun.intensity = baseSun * (1 - 0.5 * w);
    const wx = Math.sin(heading) * wind;
    const wz = Math.cos(heading) * wind;
    this.world.setWeather(wx, wz, w);
    this.weather.update(rain, wind, speed, dt, this.camera.position, heading);
  }

  /** Ponowne narysowanie ostatniej klatki (po zmianie rozmiaru w pauzie, gdy canvas sie wyczyscil). */
  redraw() {
    this.renderer.render(this.scene, this.camera);
  }

  /** Autodobor jakosci: pierwsze AUTO_WINDOW sekund (po rozgrzewce shaderow) liczymy czasy klatek. */
  private sampleFps(dt: number) {
    if (this.autoDone || dt <= 0) return;
    this.autoFrames++;
    if (this.autoFrames <= 25) return; // kompilacja shaderow i budowa pierwszych kawalkow
    if (dt * 1000 < 250) this.autoTimes.push(dt * 1000);
    this.autoElapsed += dt;
    if (this.autoElapsed >= AUTO_WINDOW) {
      this.autoDone = true;
      const next = chooseQuality(this.autoTimes, this.level);
      if (next !== this.level) this.pendingLevel = next;
    }
  }

  /**
   * Punkt kamery na trasie z wysokoscia nad ziemia. Przed poczatkiem trasy (s < 0, pierwsze metry
   * jazdy) przedluzamy ja prosto do tylu: inaczej kamera stawala nad glowa rowerzysty.
   */
  private chasePoint(s: number, lateral: number): THREE.Vector3 {
    const track = this.track;
    const s0 = Math.max(0, s);
    const cp = worldPos(track, s0, lateral);
    const out = new THREE.Vector3(cp.x, Math.max(cp.y, groundHeight(track, s0, lateral)) + CAM_HEIGHT, cp.z);
    if (s < 0) {
      const ahead = worldPos(track, 1, lateral);
      out.x += (cp.x - ahead.x) * -s;
      out.z += (cp.z - ahead.z) * -s;
    }
    return out;
  }

  dispose() {
    this.disposed = true;
    this.world.dispose();
    this.backdrop.dispose();
    this.pickups.dispose();
    this.bike.dispose();
    this.sky.dispose();
    this.eventsView.dispose();
    this.weather.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
