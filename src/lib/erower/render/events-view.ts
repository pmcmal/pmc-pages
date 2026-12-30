// Rysowanie zdarzen na trasie: pies, traktor z przyczepa oraz pogoda (deszcz, smugi
// wiatru, lecace liscie). Modele skladamy Mesherem z kolorami na wierzcholek (gladki
// low-poly, jak rower), a pogoda to trzy InstancedMesh przyczepione do kamery, wiec
// cale zdarzenia to kilka draw calli. Sim nic nie wie o three.js: czytamy tylko RideState.
import * as THREE from "three";
import { HEIGHT_EXAGGERATION } from "../scale";
import type { Track } from "../track";
import type { RideState } from "../types";
import { Mesher } from "./bike-mesh";
import { groundHeight, worldPos } from "./placement";

const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ------------------------------------------------------------------ pies

const DOG_SCALE = 1.7;

interface DogModel {
  group: THREE.Group;
  body: THREE.Mesh;
  legsF: THREE.Mesh;
  legsB: THREE.Mesh;
  tail: THREE.Mesh;
  dispose(): void;
}

function pivotMesh(m: Mesher, pivot: THREE.Vector3, mat: THREE.Material, geos: THREE.BufferGeometry[]): THREE.Mesh {
  const g = m.build(pivot);
  geos.push(g);
  const mesh = new THREE.Mesh(g, mat);
  mesh.position.copy(pivot);
  return mesh;
}

/** Pies: korpus, glowa, uszy, ogon i dwie pary nog (osobne meshe, zeby machac nimi w biegu). Patrzy w +z. */
export function createDogModel(): DogModel {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const geos: THREE.BufferGeometry[] = [];
  const FUR = 0xb0702f;
  const FUR_DARK = 0x6a3d1a;
  const BELLY = 0xe9cfa0;

  const body = new Mesher();
  body.box(0, 0.52, 0, 0.3, 0.3, 0.7, FUR);
  body.box(0, 0.42, 0.02, 0.26, 0.1, 0.6, BELLY);
  body.box(0, 0.58, 0.2, 0.31, 0.32, 0.3, FUR); // piers i kark
  body.box(0, 0.74, 0.42, 0.22, 0.22, 0.26, FUR); // glowa
  body.box(0, 0.69, 0.6, 0.12, 0.1, 0.16, BELLY); // pysk
  body.box(0, 0.72, 0.69, 0.06, 0.05, 0.04, 0x1d1a18); // nos
  body.box(0.1, 0.88, 0.38, 0.07, 0.15, 0.1, FUR_DARK); // uszy
  body.box(-0.1, 0.88, 0.38, 0.07, 0.15, 0.1, FUR_DARK);
  body.box(0.06, 0.78, 0.53, 0.035, 0.035, 0.03, 0x111111); // oczy
  body.box(-0.06, 0.78, 0.53, 0.035, 0.035, 0.03, 0x111111);
  const bodyMesh = new THREE.Mesh((() => { const g = body.build(); geos.push(g); return g; })(), mat);

  const tail = new Mesher();
  tail.seg(V3(0, 0, 0), V3(0, 0.26, -0.2), 0.07, 0.07, FUR_DARK);
  const tailMesh = pivotMesh(tail, V3(0, 0.56, -0.34), mat, geos);

  const front = new Mesher();
  front.box(0.1, 0.17, 0, 0.09, 0.34, 0.09, FUR);
  front.box(-0.1, 0.17, 0, 0.09, 0.34, 0.09, FUR);
  front.box(0.1, 0.03, 0.03, 0.1, 0.06, 0.14, FUR_DARK);
  front.box(-0.1, 0.03, 0.03, 0.1, 0.06, 0.14, FUR_DARK);
  const legsF = pivotMesh(front, V3(0, 0.4, 0.24), mat, geos);

  const back = new Mesher();
  back.box(0.1, 0.17, 0, 0.1, 0.34, 0.11, FUR);
  back.box(-0.1, 0.17, 0, 0.1, 0.34, 0.11, FUR);
  back.box(0.1, 0.03, 0.03, 0.1, 0.06, 0.14, FUR_DARK);
  back.box(-0.1, 0.03, 0.03, 0.1, 0.06, 0.14, FUR_DARK);
  const legsB = pivotMesh(back, V3(0, 0.4, -0.24), mat, geos);

  const group = new THREE.Group();
  group.add(bodyMesh, tailMesh, legsF, legsB);
  group.scale.setScalar(DOG_SCALE);
  group.visible = false;
  return {
    group,
    body: bodyMesh,
    legsF,
    legsB,
    tail: tailMesh,
    dispose: () => {
      for (const g of geos) g.dispose();
      mat.dispose();
    },
  };
}

// ------------------------------------------------------------------ traktor

/** Traktor ciagnacy przyczepe z sianem; poczatek ukladu = srodek tylu przyczepy (s traktora z symulacji), patrzy w +z. */
export function createTractorModel(): { group: THREE.Group; dispose(): void } {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const m = new Mesher();
  const WOOD = 0x8a6a42;
  const HAY = 0xe0be58;
  const RED = 0xc8402a;
  const TYRE = 0x25262a;
  const HUB = 0xe2b83a;

  // przyczepa: podloga, burty, siano, kola
  m.box(0, 0.6, 1.4, 1.6, 0.1, 2.8, WOOD);
  m.box(0.76, 0.85, 1.4, 0.08, 0.4, 2.8, WOOD);
  m.box(-0.76, 0.85, 1.4, 0.08, 0.4, 2.8, WOOD);
  m.box(0, 0.85, 0.04, 1.6, 0.4, 0.08, WOOD);
  m.box(0, 0.85, 2.76, 1.6, 0.4, 0.08, WOOD);
  m.box(0, 1.1, 1.4, 1.42, 0.55, 2.5, HAY);
  m.box(0, 1.42, 1.4, 1.1, 0.14, 2.1, 0xeacb6a);
  for (const z of [0.7, 2.1]) {
    for (const x of [-0.82, 0.82]) {
      m.cylX(x, 0.32, z, 0.32, 0.2, TYRE, 10);
      m.cylX(x * 1.04, 0.32, z, 0.14, 0.21, HUB, 8);
    }
  }
  m.box(0, 0.55, 3.1, 0.12, 0.1, 0.9, 0x333333); // dyszel

  // traktor: rama, maska, kabina, dach, wydech, kola
  m.box(0, 0.8, 4.35, 0.9, 0.34, 2.0, RED);
  m.box(0, 1.0, 5.05, 0.82, 0.56, 1.0, RED);
  m.box(0, 1.0, 5.56, 0.7, 0.4, 0.06, 0x333333); // kratka
  m.box(0.28, 1.05, 5.6, 0.16, 0.12, 0.05, 0xfff2b0); // reflektory
  m.box(-0.28, 1.05, 5.6, 0.16, 0.12, 0.05, 0xfff2b0);
  m.box(0, 1.5, 3.95, 0.96, 0.78, 1.0, 0x9cc3d8); // kabina ze szybami
  m.box(0, 1.5, 3.95, 1.0, 0.1, 1.04, 0x3d4650);
  m.box(0, 1.95, 3.95, 1.1, 0.08, 1.2, RED); // dach
  for (const [x, z] of [[0.5, 3.5], [-0.5, 3.5], [0.5, 4.4], [-0.5, 4.4]] as const) m.box(x, 1.65, z, 0.06, 0.62, 0.06, 0x3d4650);
  m.tube(V3(0.3, 1.2, 5.2), V3(0.3, 1.85, 5.2), 0.09, 0x1d1d1f, 6);
  m.cylX(0.64, 0.58, 3.95, 0.58, 0.34, TYRE, 12); // duze tylne kola
  m.cylX(-0.64, 0.58, 3.95, 0.58, 0.34, TYRE, 12);
  m.cylX(0.66, 0.58, 3.95, 0.26, 0.36, HUB, 8);
  m.cylX(-0.66, 0.58, 3.95, 0.26, 0.36, HUB, 8);
  m.cylX(0.52, 0.34, 5.15, 0.34, 0.22, TYRE, 10); // male przednie
  m.cylX(-0.52, 0.34, 5.15, 0.34, 0.22, TYRE, 10);
  m.cylX(0.53, 0.34, 5.15, 0.15, 0.24, HUB, 8);
  m.cylX(-0.53, 0.34, 5.15, 0.15, 0.24, HUB, 8);

  const geo = m.build();
  const group = new THREE.Group();
  group.add(new THREE.Mesh(geo, mat));
  group.visible = false;
  return {
    group,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

// ------------------------------------------------------------------ pogoda

const wrap = (v: number, size: number) => v - Math.floor(v / size) * size;

interface Field {
  mesh: THREE.InstancedMesh;
  seeds: Float32Array; // x,y,z w 0..1 na instancje
  flow: THREE.Vector3;
}

/** Deszcz, smugi wiatru i liscie: przyczepione do kamery, w ukladzie "do przodu = +z". */
export class Weather {
  readonly group = new THREE.Group();
  private readonly rain: Field;
  private readonly streaks: Field;
  private readonly leaves: Field;
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly q = new THREE.Quaternion();
  private readonly qTmp = new THREE.Quaternion();
  private readonly eul = new THREE.Euler();
  private readonly mat4 = new THREE.Matrix4();
  private readonly pos = new THREE.Vector3();
  private readonly scl = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly Z = new THREE.Vector3(0, 0, 1);
  private t = 0;

  static readonly RAIN_COUNT = 360;
  static readonly STREAK_COUNT = 20;
  static readonly LEAF_COUNT = 12;

  constructor(private readonly reducedMotion: boolean) {
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.geos.push(box);
    const rainMat = new THREE.MeshBasicMaterial({ color: 0xdde8f2, transparent: true, opacity: 0.5, depthWrite: false });
    const streakMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.28, depthWrite: false });
    const leafMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    this.mats.push(rainMat, streakMat, leafMat);
    this.rain = this.makeField(box, rainMat, Weather.RAIN_COUNT);
    this.streaks = this.makeField(box, streakMat, Weather.STREAK_COUNT);
    const leafGeo = new THREE.PlaneGeometry(0.14, 0.1);
    this.geos.push(leafGeo);
    this.leaves = this.makeField(leafGeo, leafMat, Weather.LEAF_COUNT);
    const palette = [0x6f9a3a, 0x8aa83c, 0xc79a3a, 0xa0693a, 0x5f8a34];
    const c = new THREE.Color();
    for (let i = 0; i < Weather.LEAF_COUNT; i++) this.leaves.mesh.setColorAt(i, c.setHex(palette[i % palette.length]));
    this.group.add(this.rain.mesh, this.streaks.mesh, this.leaves.mesh);
    this.group.visible = false;
  }

  private makeField(geo: THREE.BufferGeometry, mat: THREE.Material, n: number): Field {
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.frustumCulled = false;
    mesh.count = 0;
    mesh.renderOrder = 5;
    const seeds = new Float32Array(n * 3);
    let a = 12345 + n;
    for (let i = 0; i < seeds.length; i++) {
      a = (a * 1664525 + 1013904223) >>> 0; // maly LCG: te same pozycje przy kazdym uruchomieniu
      seeds[i] = a / 4294967296;
    }
    return { mesh, seeds, flow: new THREE.Vector3() };
  }

  /**
   * rain 0..1, wind [m/s] wzdluz drogi (+ w plecy), speed [m/s]. Pozycje to czastki w ramce kamery:
   * ramka porusza sie z rowerem, wiec czastka wzgledem niej leci z predkoscia (wiatr - rower).
   */
  update(rain: number, wind: number, speed: number, dt: number, camPos: THREE.Vector3, heading: number) {
    this.t += dt;
    const showRain = rain > 0.02;
    const aw = Math.abs(wind);
    const showWind = !this.reducedMotion && aw >= 1.2;
    this.group.visible = showRain || showWind;
    if (!this.group.visible) return;
    this.group.position.copy(camPos);
    this.group.rotation.y = heading;

    // deszcz: pada pionowo, a w ramce kamery dolatuje pod katem (jazda do przodu)
    this.rain.mesh.visible = showRain;
    if (showRain) {
      const relZ = wind - speed;
      this.dir.set(0, -9.5, relZ);
      const len = this.dir.length();
      this.dir.multiplyScalar(1 / len);
      this.q.setFromUnitVectors(this.Z, this.dir);
      this.rain.flow.addScaledVector(this.pos.set(0, -9.5, relZ), dt);
      const n = Math.floor(Weather.RAIN_COUNT * rain * (this.reducedMotion ? 0.6 : 1));
      this.rain.mesh.count = n;
      const sl = 0.45 + len * 0.028;
      this.scl.set(0.012, 0.012, sl);
      this.fill(this.rain, n, 18, 11, 24, -1.8, -3, false);
    }

    this.streaks.mesh.visible = showWind;
    this.leaves.mesh.visible = showWind;
    if (showWind) {
      const k = Math.min(1, aw / 3);
      const relZ = wind - speed;
      // smugi: dlugie cienkie linie powietrza; w twarz lecą do tylu szybko, w plecy wolno
      this.streaks.flow.addScaledVector(this.pos.set(0, 0, relZ), dt);
      const ns = Math.max(4, Math.floor(Weather.STREAK_COUNT * k));
      this.streaks.mesh.count = ns;
      this.q.identity();
      this.scl.set(0.025, 0.025, 1.2 + Math.min(3, Math.abs(relZ) * 0.3));
      this.fill(this.streaks, ns, 14, 3.2, 28, 0.3, -3, false);
      // liscie: dryfuja z powietrzem i wiruja
      this.leaves.flow.addScaledVector(this.pos.set(Math.sin(this.t * 0.7) * 0.6, -0.15, relZ * 0.9), dt);
      const nl = Math.max(3, Math.floor(Weather.LEAF_COUNT * k));
      this.leaves.mesh.count = nl;
      this.scl.set(1, 1, 1);
      this.fill(this.leaves, nl, 14, 3.5, 26, 0.3, -3, true);
    }
  }

  /** Wypelnia macierze instancji: pozycja = zawiniecie (nasiono + przeplyw) w pudelku sx*sy*sz od (-sx/2, y0, z0). */
  private fill(f: Field, n: number, sx: number, sy: number, sz: number, y0: number, z0: number, tumble: boolean) {
    for (let i = 0; i < n; i++) {
      const x = wrap(f.seeds[i * 3] * sx + f.flow.x, sx) - sx / 2;
      const y = y0 + wrap(f.seeds[i * 3 + 1] * sy + f.flow.y, sy);
      const z = z0 + wrap(f.seeds[i * 3 + 2] * sz + f.flow.z, sz);
      this.pos.set(x, y, z);
      if (tumble) {
        this.eul.set(this.t * (2 + f.seeds[i * 3]) + i, this.t * (1.5 + f.seeds[i * 3 + 1]), i);
        this.qTmp.setFromEuler(this.eul);
        this.mat4.compose(this.pos, this.qTmp, this.scl);
      } else {
        this.mat4.compose(this.pos, this.q, this.scl);
      }
      f.mesh.setMatrixAt(i, this.mat4);
    }
    f.mesh.instanceMatrix.needsUpdate = true;
    if (f.mesh.instanceColor) f.mesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.rain.mesh.dispose();
    this.streaks.mesh.dispose();
    this.leaves.mesh.dispose();
  }
}

// ------------------------------------------------------------------ widok zdarzen

/** Pies i traktor ustawiane wg RideState (pozycja na trasie, nachylenie, animacja biegu). */
export class EventsView {
  readonly group = new THREE.Group();
  private readonly dog = createDogModel();
  private readonly tractor = createTractorModel();
  private phase = 0;
  private dogPrevLat = 0;
  private dogYaw = 0;

  constructor(private readonly track: Track) {
    this.group.add(this.dog.group, this.tractor.group);
  }

  update(state: RideState, dt: number, time: number) {
    const track = this.track;
    const tr = state.tractor;
    this.tractor.group.visible = !!tr?.active;
    if (tr?.active) {
      const p = worldPos(track, tr.s, tr.lateral);
      const pitch = Math.atan(track.slopeAt(tr.s) * HEIGHT_EXAGGERATION);
      this.tractor.group.position.set(p.x, groundHeight(track, tr.s, tr.lateral), p.z);
      this.tractor.group.rotation.set(-pitch, p.heading, 0, "YXZ");
      // lekkie telepanie: silnik diesla na jalowym
      this.tractor.group.position.y += Math.sin(time * 38) * 0.008;
    }

    const d = state.dog;
    this.dog.group.visible = !!d?.active;
    if (d?.active) {
      const p = worldPos(track, d.s, d.lateral);
      const pitch = Math.atan(track.slopeAt(d.s) * HEIGHT_EXAGGERATION);
      const running = d.mode === 2 || d.mode === 3;
      let yaw = p.heading;
      if (d.mode === 1) {
        // czeka przy drodze i patrzy na droge (tail wag)
        const side = d.lateral >= 0 ? 1 : -1;
        yaw += side * Math.PI * 0.5 + side * Math.sin(time * 1.3) * 0.15; // prawa strona drogi: pies patrzy w lewo (+x)
      } else {
        const dLat = dt > 0 ? (d.lateral - this.dogPrevLat) / dt : 0;
        const target = Math.atan2(-dLat, 5);
        this.dogYaw += (target - this.dogYaw) * Math.min(1, dt * 8);
        yaw += this.dogYaw;
      }
      this.dogPrevLat = d.lateral;
      if (running) this.phase += dt * 15;
      const swing = running ? Math.sin(this.phase) * 0.9 : 0;
      this.dog.legsF.rotation.x = swing;
      this.dog.legsB.rotation.x = -swing;
      this.dog.tail.rotation.y = Math.sin(time * (running ? 18 : 7)) * (running ? 0.5 : 0.7);
      const bob = running ? Math.abs(Math.sin(this.phase)) * 0.07 : 0;
      this.dog.group.position.set(p.x, groundHeight(track, d.s, d.lateral) + bob, p.z);
      this.dog.group.rotation.set(-pitch + (running ? Math.sin(this.phase * 2) * 0.05 : 0), yaw, 0, "YXZ");
    }
  }

  dispose() {
    this.dog.dispose();
    this.tractor.dispose();
  }
}
