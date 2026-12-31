// Wspolne ladowanie modeli GLB (gotowe modele CC0 w public/erower/models/).
// Jazda startuje dopiero po preloadRideAssets(): potem moduly biora gotowe modele synchronicznie przez getModel(),
// wiec budowanie swiata w petli klatek nie czeka na siec i nie ma "dziur" w trakcie jazdy.
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

export const MODEL_BASE = "/erower/models/";

/** Pliki przyrody i terenu (drzewa, krzaki, trawa, kwiaty, kamienie, uprawy). Sciezki wzgledem MODEL_BASE. */
export const NATURE_MODELS: string[] = ["nature/nature.glb"];
/** Zwierzeta gospodarskie (critters.ts). */
export const FARM_MODELS: string[] = ["farm/farm.glb"];
/** Pliki postaci (rowerzysta, pies). Sciezki wzgledem MODEL_BASE. */
export const CHARACTER_MODELS: string[] = ["characters/rider.glb", "characters/dog.glb"];

let loader: GLTFLoader | null = null;
const pending = new Map<string, Promise<GLTF>>();
const ready = new Map<string, GLTF>();

function getLoader(): GLTFLoader {
  if (!loader) {
    loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
  }
  return loader;
}

/** Laduje (raz) model; kolejne wywolania zwracaja ta sama obietnice. */
export function loadModel(path: string): Promise<GLTF> {
  let p = pending.get(path);
  if (!p) {
    p = getLoader()
      .loadAsync(MODEL_BASE + path)
      .then((g) => {
        ready.set(path, g);
        return g;
      });
    pending.set(path, p);
    // nieudane ladowanie nie moze zostac w cache na zawsze (np. chwilowy brak sieci)
    p.catch(() => pending.delete(path));
  }
  return p;
}

/** Model zaladowany wczesniej przez preload; undefined, gdy jeszcze go nie ma (wtedy modul rysuje zastepstwo). */
export function getModel(path: string): GLTF | undefined {
  return ready.get(path);
}

/** Wszystko, czego potrzebuje jazda. onProgress dostaje 0..1. */
export async function preloadRideAssets(onProgress?: (k: number) => void): Promise<void> {
  const all = [...NATURE_MODELS, ...FARM_MODELS, ...CHARACTER_MODELS];
  if (all.length === 0) {
    onProgress?.(1);
    return;
  }
  let done = 0;
  await Promise.all(
    all.map((p) =>
      loadModel(p).then(() => {
        done++;
        onProgress?.(done / all.length);
      }),
    ),
  );
}

/** Zbiera siatki modelu (z transformacjami wzgledem korzenia) - wygodne do InstancedMesh i laczenia geometrii. */
export function meshesOf(root: THREE.Object3D): Array<{ geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; matrix: THREE.Matrix4 }> {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const out: Array<{ geometry: THREE.BufferGeometry; material: THREE.Material | THREE.Material[]; matrix: THREE.Matrix4 }> = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) out.push({ geometry: m.geometry, material: m.material, matrix: new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld) });
  });
  return out;
}
