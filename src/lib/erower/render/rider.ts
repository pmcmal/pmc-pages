// Rower z jezdzcem, low-poly w stylu PS1. Wyglad zalezy od zlozonego roweru
// (bike-build.ts: rama, silnik, bateria, sterownik, opony). Tu jest rig: kola,
// korba, uklad kierowniczy, nogi z IK (kolana ida za pedalami) i rece z IK
// (lokcie siegaja uchwytow), tulow i glowa reaguja na pedalowanie, skret
// i hamowanie. Model patrzy w +z, +x to lewa strona jezdzca.
import * as THREE from "three";
import type { BikeBuild, RideInput, RideState } from "../types";
import { Mesher, triCount } from "./bike-mesh";
import { buildBikeParts, CRANK_LENGTH } from "./bike-build";

const THIGH = 0.4;
const SHIN = 0.42;
const UPPER_ARM = 0.29;
const FORE_ARM = 0.28;
const TORSO_LEN = 0.5;
/** Kostka buta wzgledem srodka pedalu: kostka tuz nad piatka. */
export const ANKLE = { y: 0.1, z: -0.04 };

/** Kolano dla nogi z biodrem w `hip` i stopa w `foot` (plaszczyzna z = do przodu, y = w gore). Kolano zawsze do przodu. */
export function legIK(
  hip: { y: number; z: number },
  foot: { y: number; z: number },
  l1: number,
  l2: number,
): { y: number; z: number } {
  const dz = foot.z - hip.z;
  const dy = foot.y - hip.y;
  const dist = Math.hypot(dz, dy);
  // zbyt daleko / zbyt blisko: ograniczamy, zeby noga sie nie "zlamala" na NaN
  const d = Math.min(Math.max(dist, Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const ux = dist > 1e-6 ? dz / dist : 0;
  const uy = dist > 1e-6 ? dy / dist : -1;
  const baseZ = hip.z + ux * a;
  const baseY = hip.y + uy * a;
  // dwie symetryczne propozycje; wybieramy ta bardziej "do przodu"
  const k1 = { z: baseZ - uy * h, y: baseY + ux * h };
  const k2 = { z: baseZ + uy * h, y: baseY - ux * h };
  return k1.z >= k2.z ? k1 : k2;
}

/** IK w 3D: staw (lokiec) lezy na plaszczyznie wyznaczonej osia a-b i wektorem `pole`. */
export function jointIK(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const dir = b.clone().sub(a);
  const dist = dir.length();
  const dc = Math.min(Math.max(dist, Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3);
  if (dist > 1e-6) dir.divideScalar(dist);
  else dir.set(0, -1, 0);
  const aa = (l1 * l1 - l2 * l2 + dc * dc) / (2 * dc);
  const h = Math.sqrt(Math.max(0, l1 * l1 - aa * aa));
  const perp = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (perp.lengthSq() < 1e-8) perp.set(0, 0, 1).addScaledVector(dir, -dir.z);
  perp.normalize();
  return out.copy(a).addScaledVector(dir, aa).addScaledVector(perp, h);
}

export interface BikeModel {
  group: THREE.Group;
  /** Kreci kolami i pedalami; wywolywane co klatke. */
  update(state: RideState, input: RideInput, dt: number): void;
  dispose(): void;
  /** Informacja diagnostyczna (testy, raport wydajnosci). */
  info?: { triangles: number; drawCalls: number };
}

const Y = new THREE.Vector3(0, 1, 0);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export function createBikeModel(build: BikeBuild): BikeModel {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  // Jeden material z kolorami wierzcholkow dla calego modelu: mniej zmian stanu na telefonie.
  // Gladkie cieniowanie: modele sa niskopoligonowe, ale kolo/rura bez fasetek wygladaja lepiej na ostrym ekranie.
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  let drawCalls = 0;
  const keep = (g: THREE.BufferGeometry) => {
    geometries.push(g);
    return g;
  };
  const mk = (geo: THREE.BufferGeometry, parent: THREE.Object3D = group, name = "") => {
    const mesh = new THREE.Mesh(keep(geo), material);
    mesh.frustumCulled = false; // maly model, zawsze w kadrze; unikamy bledow culling przy ruchomych pivotach
    mesh.name = name;
    parent.add(mesh);
    drawCalls++;
    return mesh;
  };

  const parts = buildBikeParts(build);
  const { R, pivot, spec } = parts;
  const bbY = spec.bbY;
  const bbZ = spec.bbZ;

  // --- czesci nieruchome i ruchome roweru
  mk(parts.body, group, "body");
  const steerGroup = new THREE.Group();
  steerGroup.position.copy(pivot);
  group.add(steerGroup);
  mk(parts.steer, steerGroup, "steer");
  const frontWheel = mk(parts.frontWheel, steerGroup, "frontWheel");
  frontWheel.position.set(0, R, spec.front).sub(pivot);
  const rearWheel = mk(parts.rearWheel, group, "rearWheel");
  rearWheel.position.set(0, R, spec.rear);
  const crank = mk(parts.crank, group, "crank");
  crank.position.set(0, bbY, bbZ);

  // pedaly z butami (nie obracaja sie z korba: zostaja poziomo)
  const pedalGeo = (): THREE.BufferGeometry => {
    const m = new Mesher();
    m.box(0, 0, 0, 0.09, 0.02, 0.1, 0x1c1d20);
    m.box(0, 0.055, 0.03, 0.1, 0.08, 0.26, 0x34363c); // but
    m.box(0, 0.015, 0.03, 0.104, 0.025, 0.264, 0xe8e8ee); // biala podeszwa
    m.box(0, 0.11, -0.03, 0.09, 0.07, 0.09, 0x34363c); // cholewka
    return m.build();
  };
  const pedals = [mk(pedalGeo(), group, "pedal0"), mk(pedalGeo(), group, "pedal1")];

  // --- jezdziec: kolory
  const hoodie = 0xe0702a;
  const hoodieDark = 0xb4571f;
  const jeans = 0x35507a;
  const skin = 0xe0b08a;
  const capRed = 0xc8372d;

  // tulow (poczatek ukladu = biodra, +y wzdluz kregoslupa)
  const torsoGroup = new THREE.Group();
  torsoGroup.position.copy(parts.hip);
  group.add(torsoGroup);
  const tm = new Mesher();
  tm.box(0, 0.0, 0, 0.34, 0.16, 0.24, jeans);
  tm.add(new THREE.CylinderGeometry(0.5, 0.4, 0.5, 14, 2), hoodie, new THREE.Matrix4().compose(new THREE.Vector3(0, 0.3, 0), new THREE.Quaternion(), new THREE.Vector3(0.46, 1, 0.3)));
  // barki: kule na koncach ramion, zeby tulow nie konczyl sie plaskim walcem
  for (const sx of [-1, 1]) tm.shape(new THREE.SphereGeometry(1, 8, 6), hoodie, new THREE.Vector3(sx * 0.2, 0.47, 0), new THREE.Vector3(0.07, 0.065, 0.07));
  tm.box(0, 0.12, 0.13, 0.26, 0.1, 0.03, hoodieDark); // kieszen kangurka
  tm.box(0, 0.55, -0.09, 0.2, 0.09, 0.1, hoodieDark); // kaptur
  tm.add(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 6, 1), skin, new THREE.Matrix4().makeTranslation(0, 0.57, 0.01));
  mk(tm.build(), torsoGroup, "torso");
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.62, 0.02);
  torsoGroup.add(headGroup);
  const hm = new Mesher();
  hm.shape(new THREE.IcosahedronGeometry(1, 2), skin, new THREE.Vector3(0, 0.11, 0), new THREE.Vector3(0.1, 0.115, 0.12));
  hm.shape(new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), capRed, new THREE.Vector3(0, 0.145, -0.005), new THREE.Vector3(0.112, 0.095, 0.13));
  hm.box(0, 0.138, 0.125, 0.15, 0.012, 0.09, 0xa02a22); // daszek
  hm.box(0, 0.07, 0.115, 0.022, 0.03, 0.025, 0xc99a78); // nos
  hm.box(0.04, 0.105, 0.112, 0.02, 0.016, 0.01, 0x1c1d20);
  hm.box(-0.04, 0.105, 0.112, 0.02, 0.016, 0.01, 0x1c1d20);
  hm.box(0.105, 0.09, 0.0, 0.02, 0.04, 0.03, 0xc99a78); // uszy
  hm.box(-0.105, 0.09, 0.0, 0.02, 0.04, 0.03, 0xc99a78);
  mk(hm.build(), headGroup, "head");

  // konczyny: walce o jednostkowej wysokosci, rozciagane na dlugosc kosci
  const limb = (rA: number, rB: number, color: number, name: string) => {
    const m = new Mesher();
    m.add(new THREE.CylinderGeometry(rB, rA, 1, 10, 1), color);
    return mk(m.build(), group, name);
  };
  const thighs = [limb(0.075, 0.058, jeans, "thigh0"), limb(0.075, 0.058, jeans, "thigh1")];
  const shins = [limb(0.058, 0.045, jeans, "shin0"), limb(0.058, 0.045, jeans, "shin1")];
  const uppers = [limb(0.055, 0.047, hoodie, "upper0"), limb(0.055, 0.047, hoodie, "upper1")];
  const fores = [limb(0.047, 0.04, hoodie, "fore0"), limb(0.047, 0.04, hoodie, "fore1")];

  // rekawiczki: male kule na koncu przedramion (ustawiane co klatke w miejscu uchwytu)
  const gloveGeo = () => {
    const m = new Mesher();
    m.shape(new THREE.SphereGeometry(1, 8, 6), 0x2a2d34, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.036, 0.034, 0.045));
    return m.build();
  };
  const gloves = [mk(gloveGeo(), group, "fore-glove0"), mk(gloveGeo(), group, "fore-glove1")];

  // --- cien: ciemny owal na ziemi (czesc modelu, wiec idzie z rowerem)
  const shadowGeo = keep(new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2));
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.set(0, 0.03, (spec.rear + spec.front) / 2 - 0.05);
  shadow.scale.set(0.36, 1, Math.abs(spec.front - spec.rear) / 2 + 0.45);
  shadow.renderOrder = 1;
  shadow.frustumCulled = false;
  shadow.name = "blob";
  group.add(shadow);
  drawCalls++;

  // --- dobor poczatkowego pochylenia tulowia: im dalej uchwyty, tym nizej pochylony (zeby rece siegaly)
  const shoulderOf = (pitch: number, side: number, out: THREE.Vector3) => {
    const c = Math.cos(pitch);
    const s = Math.sin(pitch);
    return out.set(side * 0.2, 0.47 * c, 0.47 * s).add(parts.hip);
  };
  let basePitch = spec.pitch;
  {
    const tmp = new THREE.Vector3();
    for (let p = spec.pitch; p <= 1.35; p += 0.05) {
      basePitch = p;
      const reach = Math.max(shoulderOf(p, 1, tmp).distanceTo(parts.grips[0]), shoulderOf(p, -1, tmp).distanceTo(parts.grips[1]));
      if (reach <= (UPPER_ARM + FORE_ARM) * 0.92) break;
    }
  }

  // --- stan animacji
  let wheelAngle = 0;
  let crankAngle = 0;
  let steerCur = 0;
  let pitchBrake = 0;
  let sway = 0;
  let headYaw = 0;
  const hipL = new THREE.Vector3();
  const tmpA = new THREE.Vector3();
  const place = (mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) => {
    tmpA.copy(b).sub(a);
    const len = tmpA.length();
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(Y, tmpA.normalize());
    mesh.scale.set(1, Math.max(len, 1e-3), 1);
  };
  const knee = new THREE.Vector3();
  const ankle = new THREE.Vector3();
  const shoulderW = new THREE.Vector3();
  const handW = new THREE.Vector3();
  const elbow = new THREE.Vector3();
  const pole = new THREE.Vector3();

  const update = (state: RideState, input: RideInput, dt: number) => {
    const k = (rate: number) => Math.min(1, dt * rate);
    wheelAngle += (state.speed * dt) / R;
    rearWheel.rotation.x = wheelAngle;
    frontWheel.rotation.x = wheelAngle;

    // pedalowanie: kadencja z predkosci; bez pedalowania korba dochodzi do pozycji poziomej (nogi "stoja")
    const pedaling = input.pedal > 0.1 && state.stamina > 0.01;
    if (pedaling) crankAngle += dt * (3.2 + Math.min(state.speed, 12) * 0.5);
    else crankAngle += (Math.round(crankAngle / Math.PI) * Math.PI - crankAngle) * k(5);

    // skret: kierownica obraca sie w strone skretu (+steer = w prawo, czyli obrot o ujemny kat wokol y)
    steerCur += (input.steer - steerCur) * k(7);
    steerGroup.rotation.y = -steerCur * 0.3;
    crank.rotation.x = -crankAngle;

    // tulow: pochylenie bazowe + bujanie przy pedalowaniu + odchylenie do tylu przy hamowaniu
    pitchBrake += (clamp01(input.brake) - pitchBrake) * k(6);
    sway += ((pedaling ? 1 : 0) - sway) * k(4);
    torsoGroup.rotation.set(
      basePitch + Math.sin(crankAngle * 2) * 0.02 * sway - pitchBrake * 0.2,
      0,
      state.lean * 0.25 + Math.cos(crankAngle) * 0.025 * sway,
    );
    torsoGroup.position.x = Math.cos(crankAngle) * 0.008 * sway;
    torsoGroup.updateMatrix();
    // glowa: patrzy lekko w zakret (obrot w prawo = ujemny kat y) i zawsze do przodu mimo pochylenia tulowia
    headYaw += (-steerCur * 0.4 - headYaw) * k(5);
    headGroup.rotation.set(-torsoGroup.rotation.x * 0.7 + pitchBrake * 0.1, headYaw, -torsoGroup.rotation.z * 0.5);

    for (let i = 0; i < 2; i++) {
      const sx = i === 0 ? 1 : -1;
      const ang = crankAngle + (i === 0 ? 0 : Math.PI);
      const py = bbY + Math.sin(ang) * CRANK_LENGTH;
      const pz = bbZ + Math.cos(ang) * CRANK_LENGTH;
      pedals[i].position.set(sx * 0.15, py, pz);
      // noga: biodro -> kolano (IK) -> kostka (nad pedalem)
      hipL.set(sx * 0.09 + torsoGroup.position.x, parts.hip.y - 0.03, parts.hip.z);
      ankle.set(sx * 0.15, py + ANKLE.y, pz + ANKLE.z);
      const kn = legIK({ y: hipL.y, z: hipL.z }, { y: ankle.y, z: ankle.z }, THIGH, SHIN);
      knee.set(sx * 0.13, kn.y, kn.z);
      place(thighs[i], hipL, knee);
      place(shins[i], knee, ankle);

      // reka: bark -> lokiec (IK) -> uchwyt, ktory obraca sie razem z kierownica
      shoulderW.set(sx * 0.2, TORSO_LEN * 0.94, 0).applyMatrix4(torsoGroup.matrix);
      handW.copy(parts.grips[i]).sub(pivot).applyAxisAngle(Y, steerGroup.rotation.y).add(pivot);
      handW.y += 0.008;
      pole.set(sx * 0.55, -0.9, -0.5);
      jointIK(shoulderW, handW, UPPER_ARM, FORE_ARM, pole, elbow);
      place(uppers[i], shoulderW, elbow);
      place(fores[i], elbow, handW);
      gloves[i].position.copy(handW);
    }
  };

  const triangles = group.children.reduce((sum, c) => sum + countTris(c), 0);

  const dispose = () => {
    for (const g of geometries) g.dispose();
    material.dispose();
    shadowMat.dispose();
  };

  return { group, update, dispose, info: { triangles, drawCalls } };
}

function countTris(o: THREE.Object3D): number {
  let n = 0;
  if ((o as THREE.Mesh).isMesh) n += triCount((o as THREE.Mesh).geometry);
  for (const c of o.children) n += countTris(c);
  return n;
}
