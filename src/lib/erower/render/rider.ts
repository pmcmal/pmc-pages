// Rower z jezdzcem z prymitywow. Wyglad zalezy od zlozonego roweru: kolor ramy,
// rozmiar i chemia baterii (widoczna na ramie), silnik w piascie albo przy
// korbie, grubosc opon. Model patrzy w +Z, kola kreca sie z predkoscia, a nogi
// maja prosty IK (dwa segmenty), zeby kolana szly za pedalami.
import * as THREE from "three";
import type { BikeBuild, RideInput, RideState } from "../types";
import { applyPs1, type Ps1Uniforms } from "./ps1";

const R = 0.34; // promien kola [m]
const REAR = -0.52;
const FRONT = 0.52;
const BB = { y: 0.3, z: -0.08 }; // suport (os korby)
const CRANK = 0.17;
const THIGH = 0.4;
const SHIN = 0.42;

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

const FRAME_COLORS = [0xc0392b, 0x2c6fb0, 0x3a8f4a, 0xd9a21b, 0x8a8f98, 0xe07a1f, 0x7b4ab0];

const hashStr = (s: string) => {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};

export interface BikeModel {
  group: THREE.Group;
  /** Kreci kolami i pedalami; wywolywane co klatke. */
  update(state: RideState, input: RideInput, dt: number): void;
  dispose(): void;
}

export function createBikeModel(build: BikeBuild, uniforms: Ps1Uniforms): BikeModel {
  const group = new THREE.Group();
  const materials = new Map<number, THREE.MeshLambertMaterial>();
  const geometries: THREE.BufferGeometry[] = [];
  const mat = (color: number) => {
    let m = materials.get(color);
    if (!m) {
      m = applyPs1(new THREE.MeshLambertMaterial({ color, flatShading: true }), uniforms);
      materials.set(color, m);
    }
    return m;
  };
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  geometries.push(unitBox);
  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, color: number) => {
    const mesh = new THREE.Mesh(geo, mat(color));
    parent.add(mesh);
    return mesh;
  };
  const dir = new THREE.Vector3();
  const zAxis = new THREE.Vector3(0, 0, 1);
  /** Ustawia "belke" (jednostkowe pudelko) miedzy dwoma punktami w ukladzie roweru. */
  const place = (mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, thick: number, thickY = thick) => {
    dir.copy(b).sub(a);
    const len = dir.length();
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(zAxis, dir.normalize());
    mesh.scale.set(thick, thickY, Math.max(len, 1e-3));
  };
  const bar = (a: THREE.Vector3, b: THREE.Vector3, thick: number, color: number, parent: THREE.Object3D = group, thickY = thick) => {
    const m = add(parent, unitBox, color);
    place(m, a, b, thick, thickY);
    return m;
  };
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  const frame = build.frame;
  const frameColor = frame ? FRAME_COLORS[hashStr(frame.catalogId) % FRAME_COLORS.length] : 0x777777;
  const cargo = !!frame && frame.maxBatteryMass >= 10;

  // --- rama
  const rearAxle = v(0, R, REAR);
  const frontAxle = v(0, R, FRONT);
  const bb = v(0, BB.y, BB.z);
  const seatTop = v(0, 0.82, -0.2);
  const headTop = v(0, 0.82, 0.36);
  const headBottom = v(0, 0.64, 0.38);
  bar(bb, seatTop, 0.045, frameColor);
  bar(seatTop, headTop, 0.045, frameColor);
  bar(bb, headBottom, 0.06, frameColor);
  bar(rearAxle, bb, 0.03, frameColor);
  bar(rearAxle, seatTop, 0.03, frameColor);
  bar(headBottom, frontAxle, 0.035, 0x2d2f33);
  bar(headTop, v(0, 0.98, 0.34), 0.04, 0x2d2f33);
  bar(v(-0.27, 0.98, 0.36), v(0.27, 0.98, 0.36), 0.03, 0x1c1d20);
  bar(seatTop, v(0, 0.92, -0.22), 0.03, 0x2d2f33);
  add(group, unitBox, 0x1c1d20).position.set(0, 0.94, -0.25);
  (group.children[group.children.length - 1] as THREE.Mesh).scale.set(0.14, 0.05, 0.26);
  if (cargo) {
    // dlugi bagaznik z tylu (rama cargo)
    bar(v(-0.12, 0.62, -0.95), v(0.12, 0.62, -0.95), 0.05, frameColor);
    add(group, unitBox, 0x5a5f66).position.set(0, 0.6, -0.78);
    (group.children[group.children.length - 1] as THREE.Mesh).scale.set(0.34, 0.05, 0.4);
  }

  // --- bateria na dolnej rurze, kolor wg chemii
  const bat = build.battery;
  if (bat) {
    const len = 0.2 + Math.min(0.3, bat.mass * 0.05);
    const color = bat.chemistry === "lead" ? 0x41546e : bat.chemistry === "lifepo4" ? 0x2f9a62 : 0x20242c;
    const a = bb.clone().lerp(headBottom, 0.3);
    const b = bb.clone().lerp(headBottom, 0.3 + len / 0.45);
    const lift = v(0, 0.085, 0);
    bar(a.clone().add(lift), b.clone().add(lift), 0.11, color, group, 0.1);
    // pasek koloru, zeby bateria wyrozniala sie z ramy
    bar(a.clone().add(lift).add(v(0, 0.055, 0)), b.clone().add(lift).add(v(0, 0.055, 0)), 0.06, bat.chemistry === "li-ion" ? 0x2f9fe0 : 0xf2c230, group, 0.02);
  }

  // --- sterownik pod gorna rura
  if (build.controller) bar(v(0, 0.74, 0.0), v(0, 0.74, 0.14), 0.07, 0x2a2a2a, group, 0.1);

  // --- kola
  const tires = build.tires;
  const tubeR = tires ? (tires.offroadGrip >= 0.9 ? 0.055 : tires.rollingFactor < 0.8 ? 0.025 : 0.038) : 0.035;
  const tireColor = tires && tires.offroadGrip >= 0.9 ? 0x25251f : 0x17181a;
  const tireGeo = new THREE.TorusGeometry(R - tubeR, tubeR, 5, 14).rotateY(Math.PI / 2);
  const spokeA = new THREE.BoxGeometry(0.012, 2 * (R - tubeR), 0.012);
  const spokeB = new THREE.BoxGeometry(0.012, 0.012, 2 * (R - tubeR));
  const hubGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.1, 6).rotateZ(Math.PI / 2);
  geometries.push(tireGeo, spokeA, spokeB, hubGeo);
  const makeWheel = (z: number) => {
    const w = new THREE.Group();
    w.position.set(0, R, z);
    add(w, tireGeo, tireColor);
    add(w, spokeA, 0xb9bcc2);
    add(w, spokeB, 0xb9bcc2);
    const spokeC = add(w, spokeA, 0xb9bcc2);
    spokeC.rotation.x = Math.PI / 4;
    const spokeD = add(w, spokeA, 0xb9bcc2);
    spokeD.rotation.x = -Math.PI / 4;
    add(w, hubGeo, 0x888c93);
    group.add(w);
    return w;
  };
  const rearWheel = makeWheel(REAR);
  const frontWheel = makeWheel(FRONT);

  // --- silnik: piasta (tylne kolo) albo srodkowy przy korbie
  const motor = build.motor;
  if (motor) {
    if (motor.kind === "hub") {
      const g = new THREE.CylinderGeometry(0.11, 0.11, 0.1, 10).rotateZ(Math.PI / 2);
      geometries.push(g);
      add(rearWheel, g, 0x3b3f46);
    } else {
      const g = new THREE.BoxGeometry(0.14, 0.16, 0.2);
      geometries.push(g);
      add(group, g, 0x3b3f46).position.set(0, BB.y + 0.02, BB.z + 0.1);
    }
  }

  // --- korba i pedaly
  const crankGroup = new THREE.Group();
  crankGroup.position.set(0, BB.y, BB.z);
  group.add(crankGroup);
  const pedalMeshes: THREE.Mesh[] = [];
  const crankArms: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    const arm = add(group, unitBox, 0x888c93);
    crankArms.push(arm);
    const pedal = add(group, unitBox, 0x1c1d20);
    pedal.scale.set(0.09, 0.025, 0.14);
    pedalMeshes.push(pedal);
  }

  // --- jezdziec
  const shirt = 0xd9692a;
  const pants = 0x2c3e5c;
  const skin = 0xe0b08a;
  const hipC = v(0, 0.93, -0.27);
  const shoulder = v(0, 1.33, -0.04);
  bar(hipC, shoulder, 0.3, shirt, group, 0.2);
  const headGeo = new THREE.IcosahedronGeometry(0.12, 0);
  const capGeo = new THREE.SphereGeometry(0.135, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2);
  geometries.push(headGeo, capGeo);
  add(group, headGeo, skin).position.set(0, 1.5, 0.03);
  add(group, capGeo, 0xc8372d).position.set(0, 1.52, 0.03);
  const arms: Array<[THREE.Mesh, THREE.Vector3, THREE.Vector3]> = [];
  for (const sx of [-1, 1]) {
    const a = v(sx * 0.17, 1.3, -0.03);
    const hand = v(sx * 0.26, 0.99, 0.36);
    const m = bar(a, hand, 0.075, shirt);
    arms.push([m, a, hand]);
    add(group, unitBox, skin).position.copy(hand);
    (group.children[group.children.length - 1] as THREE.Mesh).scale.set(0.07, 0.07, 0.07);
  }
  const thighs: THREE.Mesh[] = [];
  const shins: THREE.Mesh[] = [];
  const shoes: THREE.Mesh[] = [];
  for (let i = 0; i < 2; i++) {
    thighs.push(add(group, unitBox, pants));
    shins.push(add(group, unitBox, pants));
    const shoe = add(group, unitBox, 0x202226);
    shoe.scale.set(0.09, 0.07, 0.22);
    shoes.push(shoe);
  }

  let wheelAngle = 0;
  let crankAngle = 0;
  const hipV = [v(0.1, 0.9, -0.27), v(-0.1, 0.9, -0.27)];
  const footV = v(0, 0, 0);
  const kneeV = v(0, 0, 0);
  const pedalV = [v(0, 0, 0), v(0, 0, 0)];
  const bbV = v(0, 0, 0);

  const update = (state: RideState, input: RideInput, dt: number) => {
    wheelAngle += (state.speed * dt) / R;
    rearWheel.rotation.x = wheelAngle;
    frontWheel.rotation.x = wheelAngle;
    // pedalowanie: obroty zaleznie od predkosci, na wybiegu korba stoi
    if (input.pedal > 0.1 && state.stamina > 0.01) crankAngle += dt * (3.2 + Math.min(state.speed, 12) * 0.5);

    for (let i = 0; i < 2; i++) {
      const sx = i === 0 ? 1 : -1;
      const ang = crankAngle + (i === 0 ? 0 : Math.PI);
      const py = BB.y + Math.sin(ang) * CRANK;
      const pz = BB.z + Math.cos(ang) * CRANK;
      pedalV[i].set(sx * 0.14, py, pz);
      pedalMeshes[i].position.copy(pedalV[i]);
      bbV.set(sx * 0.1, BB.y, BB.z);
      place(crankArms[i], bbV, pedalV[i], 0.025);
      // noga: biodro -> kolano -> stopa (stopa lekko nad pedalem)
      footV.set(sx * 0.12, py + 0.07, pz - 0.03);
      const knee = legIK({ y: hipV[i].y, z: hipV[i].z }, { y: footV.y, z: footV.z }, THIGH, SHIN);
      kneeV.set(sx * 0.12, knee.y, knee.z);
      place(thighs[i], hipV[i], kneeV, 0.11);
      place(shins[i], kneeV, footV, 0.09);
      shoes[i].position.set(sx * 0.12, py + 0.04, pz + 0.03);
    }
  };

  const dispose = () => {
    for (const g of geometries) g.dispose();
    for (const m of materials.values()) m.dispose();
  };

  return { group, update, dispose };
}
