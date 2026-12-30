// Rowerzysta z gotowego modelu CC0 (Quaternius, rigged). Nie uzywamy jego animacji:
// kosci ustawiamy co klatke w kodzie, bo stopy musza trafiac w pedaly, a dlonie
// w uchwyty kazdej ramy. Dziala tylko z modelem z cache (preload), inaczej
// rider.ts rysuje stara, klockowa postac.
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { jointIK, legIK } from "./ik";

export const RIDER_MODEL = "characters/rider.glb";
/** Model ma 1.8 m; lekko zmniejszony pasuje do ram w tej grze. */
const SCALE = 0.95;

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

export interface RiderPose {
  /** Miejsce siedzenia na siodle (uklad roweru). */
  hip: THREE.Vector3;
  /** Pochylenie tulowia od pionu [rad], + = do przodu. */
  pitch: number;
  /** Przechyl w bok [rad] wokol osi z. */
  roll: number;
  headYaw: number;
  /** Uchwyty kierownicy (lewy, prawy), w ukladzie roweru, juz ze skretem. */
  grips: [THREE.Vector3, THREE.Vector3];
  /** Srodki pedalow (lewy, prawy). */
  pedals: [THREE.Vector3, THREE.Vector3];
}

export interface SkinnedRider {
  group: THREE.Group;
  /** Odleglosc od biodra do barku i dlugosc reki (do doboru pochylenia). */
  torsoLength: number;
  armLength: number;
  shoulderHalf: number;
  /** `space` = grupa roweru; wszystkie punkty pozy sa w jej ukladzie. */
  pose(space: THREE.Object3D, p: RiderPose): void;
  dispose(): void;
}

/** Kolory ubrania: nazwa siatki + nazwa materialu z pliku. */
function colorFor(mesh: string, material: string): number {
  if (material === "Skin") return mesh.includes("Legs") ? 0x37598a : 0xe2a878; // gole lydki staja sie nogawkami
  if (mesh.includes("Legs")) return 0x37598a; // dzinsy
  if (mesh.includes("Feet")) return material === "White" ? 0xd9d6cc : 0x4a3524; // brazowe buty, jasna podeszwa
  if (material === "Purple") return 0xd8641f; // pomaranczowa bluza
  if (material === "Hair" || material === "Eyebrows") return 0x5a3a22;
  if (material === "Eye") return 0x1d1612;
  return 0xd8d4c8;
}

export function createSkinnedRider(gltf: GLTF): SkinnedRider {
  const model = cloneSkinned(gltf.scene) as THREE.Group;
  const group = new THREE.Group();
  group.name = "rider";
  group.add(model);
  model.scale.multiplyScalar(SCALE);

  const materials: THREE.Material[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const skeletons = new Set<THREE.Skeleton>();
  const cache = new Map<number, THREE.MeshLambertMaterial>();
  const lambert = (color: number) => {
    let m = cache.get(color);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color });
      cache.set(color, m);
      materials.push(m);
    }
    return m;
  };
  model.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    const src = mesh.material as THREE.Material;
    const owner = `${mesh.parent?.name ?? ""} ${mesh.name}`;
    mesh.material = lambert(colorFor(owner, src.name));
    mesh.frustumCulled = false; // bryla ograniczajaca z pozy T nie pasuje do pozy na rowerze
    if (mesh.skeleton) skeletons.add(mesh.skeleton);
  });

  const bone = (name: string): THREE.Object3D => {
    const b = model.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name));
    if (!b) throw new Error(`Brak kosci ${name} w modelu rowerzysty`);
    return b;
  };
  const body = bone("Body");
  const abdomen = bone("Abdomen");
  const torso = bone("Torso");
  const chest = bone("Chest");
  const neck = bone("Neck");
  const head = bone("Head");
  const legs = ["L", "R"].map((s) => ({
    upper: bone(`UpperLeg.${s}`),
    lower: bone(`LowerLeg.${s}`),
    end: bone(`LowerLeg.${s}_end`),
    foot: bone(`Foot.${s}`),
    toe: bone(`Foot.${s}_end`),
  }));
  const arms = ["L", "R"].map((s) => ({
    upper: bone(`UpperArm.${s}`),
    lower: bone(`LowerArm.${s}`),
    wrist: bone(`Wrist.${s}`),
    middle: bone(`Middle2.${s}`),
    index: bone(`Index2.${s}`),
    pinky: bone(`Pinky2.${s}`),
    fingers: ["Index", "Middle", "Ring", "Pinky"].flatMap((f) => [2, 3].map((i) => bone(`${f}${i}.${s}`))),
  }));

  // --- pomocnicze: obroty zadane w ukladzie swiata (niezaleznie od osi kosci w pliku)
  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  const qc = new THREE.Quaternion();
  const va = new THREE.Vector3();
  const vb = new THREE.Vector3();
  const vc = new THREE.Vector3();
  const rotateWorld = (b: THREE.Object3D, q: THREE.Quaternion) => {
    b.getWorldQuaternion(qb);
    b.parent!.getWorldQuaternion(qc).invert();
    b.quaternion.copy(qc).multiply(q).multiply(qb);
  };
  const turn = (b: THREE.Object3D, axis: THREE.Vector3, angle: number) => rotateWorld(b, new THREE.Quaternion().setFromAxisAngle(axis, angle));
  const aim = (b: THREE.Object3D, child: THREE.Object3D, target: THREE.Vector3) => {
    b.getWorldPosition(va);
    child.getWorldPosition(vb).sub(va).normalize();
    vc.copy(target).sub(va).normalize();
    rotateWorld(b, qa.setFromUnitVectors(vb, vc));
  };
  const vf = new THREE.Vector3();
  /** Kat obrotu wokol osi `axis`, ktory ustawia kciuk dloni do srodka (dlon grzbietem do gory). */
  const palmTwist = (arm: { wrist: THREE.Object3D; index: THREE.Object3D; pinky: THREE.Object3D }, axis: THREE.Vector3, inward: THREE.Vector3) => {
    arm.index.getWorldPosition(va);
    va.sub(arm.pinky.getWorldPosition(vb)).addScaledVector(axis, -va.dot(axis)).normalize();
    vc.copy(inward).addScaledVector(axis, -inward.dot(axis)).normalize();
    return Math.atan2(vf.crossVectors(va, vc).dot(axis), va.dot(vc));
  };
  const posOf = (b: THREE.Object3D) => b.getWorldPosition(new THREE.Vector3());

  // --- poza wyjsciowa z pliku to klatka animacji (biodra skrecone): prostujemy ja raz
  group.updateMatrixWorld(true);
  const square = (b: THREE.Object3D, l: THREE.Object3D, r: THREE.Object3D) => {
    const d = posOf(l).sub(posOf(r)).normalize();
    rotateWorld(b, new THREE.Quaternion().setFromUnitVectors(d, X));
    group.updateMatrixWorld(true);
  };
  square(body, legs[0].upper, legs[1].upper);
  square(chest, arms[0].upper, arms[1].upper);
  // kregoslup w pionie, glowa prosto
  aim(abdomen, head, posOf(abdomen).add(Y));
  group.updateMatrixWorld(true);

  const rest: Array<[THREE.Object3D, THREE.Vector3, THREE.Quaternion]> = [];
  model.traverse((o) => {
    if ((o as THREE.Bone).isBone) rest.push([o, o.position.clone(), o.quaternion.clone()]);
  });

  const len = (a: THREE.Object3D, b: THREE.Object3D) => posOf(a).distanceTo(posOf(b));
  const thigh = len(legs[0].upper, legs[0].lower);
  const shin = len(legs[0].lower, legs[0].end);
  const upperArm = len(arms[0].upper, arms[0].lower);
  const foreArm = len(arms[0].lower, arms[0].wrist);
  const mid = posOf(legs[0].upper).add(posOf(legs[1].upper)).multiplyScalar(0.5);
  const sh = posOf(arms[0].upper).add(posOf(arms[1].upper)).multiplyScalar(0.5);
  const torsoLength = sh.y - mid.y;
  const shoulderHalf = Math.abs(posOf(arms[0].upper).x);

  // --- czapka z daszkiem przyczepiona do glowy
  {
    const capMat = lambert(0xc03a2c);
    const brimMat = lambert(0x8f2a20);
    const headPos = posOf(head);
    const top = posOf(bone("Head_end"));
    const h = top.y - headPos.y;
    const cap = new THREE.Group();
    const dome = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const brim = new THREE.CylinderGeometry(1, 1, 1, 16, 1, false, -Math.PI / 2, Math.PI);
    const button = new THREE.SphereGeometry(1, 8, 6);
    geometries.push(dome, brim, button);
    const d = new THREE.Mesh(dome, capMat);
    d.scale.set(h * 0.54, h * 0.36, h * 0.6);
    const b = new THREE.Mesh(brim, brimMat);
    b.scale.set(h * 0.38, h * 0.045, h * 0.45);
    b.position.set(0, h * 0.02, h * 0.55);
    b.rotation.x = 0.12;
    const t = new THREE.Mesh(button, brimMat);
    t.scale.setScalar(h * 0.07);
    t.position.y = h * 0.36;
    cap.add(d, b, t);
    cap.position.set(headPos.x, top.y - h * 0.27, headPos.z + h * 0.06);
    group.add(cap);
    cap.updateMatrixWorld(true);
    head.attach(cap);
  }

  const gq = new THREE.Quaternion();
  const axisX = new THREE.Vector3();
  const axisY = new THREE.Vector3();
  const axisZ = new THREE.Vector3();
  const hipW = new THREE.Vector3();
  const target = new THREE.Vector3();
  const local = new THREE.Vector3();
  const knee = new THREE.Vector3();
  const elbow = new THREE.Vector3();
  const wrist = new THREE.Vector3();
  const shoulder = new THREE.Vector3();
  const ankle = new THREE.Vector3();
  const pole = new THREE.Vector3();
  const axis = new THREE.Vector3();
  const inward = new THREE.Vector3();

  const pose = (space: THREE.Object3D, p: RiderPose) => {
    for (const [o, pos, q] of rest) {
      o.position.copy(pos);
      o.quaternion.copy(q);
    }
    space.updateWorldMatrix(true, true);
    space.getWorldQuaternion(gq);
    axisX.copy(X).applyQuaternion(gq);
    axisY.copy(Y).applyQuaternion(gq);
    axisZ.copy(Z).applyQuaternion(gq);

    // miednica na siodle (stawy biodrowe tuz pod punktem siedzenia)
    target.copy(p.hip);
    target.y -= 0.02;
    target.z += 0.02;
    space.localToWorld(target);
    legs[0].upper.getWorldPosition(hipW);
    legs[1].upper.getWorldPosition(va);
    hipW.add(va).multiplyScalar(0.5);
    body.getWorldPosition(va).add(target).sub(hipW);
    body.position.copy(body.parent!.worldToLocal(va));

    // kregoslup: pochylenie rozlozone na trzy kosci, zeby plecy byly lekko zaokraglone
    turn(abdomen, axisX, p.pitch * 0.42);
    turn(torso, axisX, p.pitch * 0.38);
    turn(chest, axisX, p.pitch * 0.2);
    turn(abdomen, axisZ, p.roll);
    // glowa patrzy przed siebie mimo pochylenia
    turn(neck, axisX, -p.pitch * 0.4);
    turn(head, axisX, -p.pitch * 0.45);
    turn(head, axisY, p.headYaw);
    turn(head, axisZ, -p.roll * 0.5);

    for (let i = 0; i < 2; i++) {
      const sx = i === 0 ? 1 : -1;
      // noga: IK w plaszczyznie yz ukladu roweru, stopa (piata) za i nad pedalem
      const leg = legs[i];
      ankle.copy(p.pedals[i]);
      ankle.x = sx * 0.14;
      ankle.y += 0.035;
      ankle.z -= 0.085;
      space.worldToLocal(leg.upper.getWorldPosition(local));
      const k = legIK(local, ankle, thigh, shin);
      knee.set(sx * 0.14, k.y, k.z);
      aim(leg.upper, leg.lower, space.localToWorld(knee));
      aim(leg.lower, leg.end, space.localToWorld(target.copy(ankle)));
      leg.foot.position.copy(leg.foot.parent!.worldToLocal(space.localToWorld(target.copy(ankle))));
      space.localToWorld(target.set(ankle.x, ankle.y, ankle.z + 0.2));
      aim(leg.foot, leg.toe, target);

      // reka: nadgarstek tuz za i nad uchwytem, lokiec lekko na zewnatrz i w dol
      const arm = arms[i];
      space.worldToLocal(arm.upper.getWorldPosition(shoulder));
      wrist.copy(p.grips[i]);
      va.copy(shoulder).sub(wrist).normalize();
      wrist.addScaledVector(va, 0.07);
      wrist.y += 0.035;
      pole.set(sx * 0.8, -0.7, -0.25);
      jointIK(shoulder, wrist, upperArm, foreArm, pole, elbow);
      aim(arm.upper, arm.lower, space.localToWorld(target.copy(elbow)));
      aim(arm.lower, arm.wrist, space.localToWorld(target.copy(wrist)));
      // dlon lezy na chwycie od gory, palce owiniete wokol niego
      target.copy(p.grips[i]);
      target.y += 0.012;
      target.z += 0.02;
      space.localToWorld(target);
      aim(arm.wrist, arm.middle, target);
      // obrot dloni rozlozony na przedramie i nadgarstek, inaczej skora skreca sie jak cukierek
      inward.copy(axisX).multiplyScalar(-sx);
      arm.wrist.getWorldPosition(axis).sub(arm.lower.getWorldPosition(shoulder)).normalize();
      turn(arm.lower, axis, palmTwist(arm, axis, inward) * 0.6);
      aim(arm.wrist, arm.middle, target);
      arm.middle.getWorldPosition(axis).sub(arm.wrist.getWorldPosition(shoulder)).normalize();
      turn(arm.wrist, axis, palmTwist(arm, axis, inward));
      for (const f of arm.fingers) turn(f, axisX, 0.85);
    }
  };

  return {
    group,
    torsoLength,
    armLength: upperArm + foreArm,
    shoulderHalf,
    pose,
    dispose: () => {
      for (const m of materials) m.dispose();
      for (const g of geometries) g.dispose();
      for (const s of skeletons) s.dispose(); // tekstura kosci; geometria modelu zostaje w cache
    },
  };
}
