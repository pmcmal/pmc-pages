// Pies: gotowy model CC0 (Quaternius, Shiba Inu) z animacjami, a bez niego
// (testy, brak sieci) stary pies z klockow. Ustawianie na trasie robi events-view.
import * as THREE from "three";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { getModel } from "./assets";
import { Mesher } from "./bike-mesh";

export const DOG_MODEL = "characters/dog.glb";
/** Wysokosc kosci glowy w pozie wyjsciowej [m]: sredni wiejski kundel, lekko powiekszony dla czytelnosci. */
const HEAD_HEIGHT = 0.68;

export interface DogModel {
  group: THREE.Group;
  /** mode jak w symulacji: 1 czeka, 2 goni, 3 zlapal, 4 odpuscil. */
  update(mode: number, dt: number, time: number): void;
  dispose(): void;
}

export function createDogModel(): DogModel {
  return skinnedDog() ?? boxDog();
}

function skinnedDog(): DogModel | null {
  const gltf = getModel(DOG_MODEL);
  if (!gltf) return null;
  const model = cloneSkinned(gltf.scene) as THREE.Group;
  const group = new THREE.Group();
  group.add(model);
  group.updateMatrixWorld(true);
  const head = model.getObjectByName("Head");
  const headY = head ? head.getWorldPosition(new THREE.Vector3()).y : 2.6;
  model.scale.multiplyScalar(HEAD_HEIGHT / headY);

  // kolory: rudo-brazowy kundel z jasnym brzuchem
  const colors: Record<string, number> = { Main: 0x9a5a26, Main_Light: 0xe8d3ab, Black: 0x1c1612, Eyes_White: 0xf2eee6, Eyes_Pupil: 0x1c1612, Eyes_Black: 0x0d0b0a };
  const materials = new Map<string, THREE.MeshLambertMaterial>();
  const skeletons = new Set<THREE.Skeleton>();
  model.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    const name = (mesh.material as THREE.Material).name;
    let m = materials.get(name);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color: colors[name] ?? 0x9a5a26 });
      materials.set(name, m);
    }
    mesh.material = m;
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    if (mesh.skeleton) skeletons.add(mesh.skeleton);
  });

  const mixer = new THREE.AnimationMixer(model);
  const action = (name: string) => {
    const clip = THREE.AnimationClip.findByName(gltf.animations, name);
    return clip ? mixer.clipAction(clip) : null;
  };
  const actions = { idle: action("Idle"), run: action("Gallop"), bite: action("Attack") };
  let current: THREE.AnimationAction | null = null;
  group.visible = false;

  return {
    group,
    update(mode, dt) {
      const next = mode === 2 ? actions.run : mode === 3 ? actions.bite : actions.idle;
      if (next && next !== current) {
        next.reset().play();
        if (current) current.crossFadeTo(next, 0.2, false);
        current = next;
      }
      mixer.update(dt);
    },
    dispose() {
      mixer.stopAllAction();
      for (const m of materials.values()) m.dispose();
      for (const s of skeletons) s.dispose();
    },
  };
}

const DOG_SCALE = 1.7;
const V3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function pivotMesh(m: Mesher, pivot: THREE.Vector3, mat: THREE.Material, geos: THREE.BufferGeometry[]): THREE.Mesh {
  const g = m.build(pivot);
  geos.push(g);
  const mesh = new THREE.Mesh(g, mat);
  mesh.position.copy(pivot);
  return mesh;
}

/** Pies: korpus, glowa, uszy, ogon i dwie pary nog (osobne meshe, zeby machac nimi w biegu). Patrzy w +z. */
function boxDog(): DogModel {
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
  let phase = 0;
  return {
    group,
    update(mode, dt, time) {
      const running = mode === 2 || mode === 3;
      if (running) phase += dt * 15;
      const swing = running ? Math.sin(phase) * 0.9 : 0;
      legsF.rotation.x = swing;
      legsB.rotation.x = -swing;
      tailMesh.rotation.y = Math.sin(time * (running ? 18 : 7)) * (running ? 0.5 : 0.7);
    },
    dispose: () => {
      for (const g of geos) g.dispose();
      mat.dispose();
    },
  };
}
