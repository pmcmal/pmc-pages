// Pomocnik do skladania low-poly modeli: kazdy klocek (box, rura, walec) dostaje
// kolor jako atrybut wierzcholkow i trafia do jednej listy, a na koniec cala lista
// jest sklejana w jedna geometrie (jeden draw call). Dlatego caly rower to
// kilkanascie meshy, a nie kilkaset.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpP = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const tmpD = new THREE.Vector3();
const ONE = new THREE.Quaternion();

/** Kolor wierzcholka z prostym "cieniowaniem": dol ciemniejszy, boki lekko ciemniejsze od gory. */
function paint(g: THREE.BufferGeometry, hex: number) {
  const c = new THREE.Color(hex);
  const n = g.getAttribute("normal");
  const arr = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const ny = n.getY(i);
    const k = (0.7 + 0.3 * (ny * 0.5 + 0.5)) * (1 - 0.07 * Math.abs(n.getX(i)));
    arr[i * 3] = c.r * k;
    arr[i * 3 + 1] = c.g * k;
    arr[i * 3 + 2] = c.b * k;
  }
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
}

export class Mesher {
  readonly parts: THREE.BufferGeometry[] = [];

  /** Dodaje geometrie (przekazana jest zuzywana) po transformacji `m`. */
  add(geo: THREE.BufferGeometry, color: number, m?: THREE.Matrix4) {
    if (m) geo.applyMatrix4(m);
    // wszystkie czesci musza miec ten sam uklad atrybutow, zeby dalo sie je skleic
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.deleteAttribute("uv");
    paint(g, color);
    this.parts.push(g);
  }

  /** Pudelko o srodku (cx,cy,cz) i wymiarach (sx,sy,sz). */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: number) {
    this.add(new THREE.BoxGeometry(1, 1, 1), color, tmpM.compose(tmpP.set(cx, cy, cz), ONE, tmpS.set(sx, sy, sz)).clone());
  }

  /** Pudelko z osia z skierowana wzdluz a->b (dlugosc = |ab|), szerokosc w x, grubosc w y. */
  seg(a: THREE.Vector3, b: THREE.Vector3, w: number, t: number, color: number, len?: number) {
    tmpD.copy(b).sub(a);
    const l = len ?? tmpD.length();
    tmpQ.setFromUnitVectors(Z, tmpD.normalize());
    const mid = a.clone().add(b).multiplyScalar(0.5);
    this.add(new THREE.BoxGeometry(1, 1, 1), color, tmpM.compose(mid, tmpQ, tmpS.set(w, t, Math.max(l, 1e-3))).clone());
  }

  /** Rura (ostroslup scietyc) od a (srednica d) do b (srednica d2). */
  tube(a: THREE.Vector3, b: THREE.Vector3, d: number, color: number, sides = 6, d2 = d) {
    tmpD.copy(b).sub(a);
    const l = tmpD.length();
    tmpQ.setFromUnitVectors(Y, tmpD.normalize());
    const mid = a.clone().add(b).multiplyScalar(0.5);
    this.add(new THREE.CylinderGeometry(d2 / 2, d / 2, 1, sides, 1), color, tmpM.compose(mid, tmpQ, tmpS.set(1, Math.max(l, 1e-3), 1)).clone());
  }

  /** Pudelko z zaokraglonymi krawedziami (promien r). */
  rbox(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, color: number, r = 0.012) {
    this.add(new RoundedBoxGeometry(sx, sy, sz, 1, Math.min(r, sx / 2, sy / 2, sz / 2)), color, new THREE.Matrix4().makeTranslation(cx, cy, cz));
  }

  /** Zaokraglone pudelko z osia z wzdluz a->b, szerokosc w x, grubosc w y. */
  rseg(a: THREE.Vector3, b: THREE.Vector3, w: number, t: number, color: number, r = 0.012) {
    tmpD.copy(b).sub(a);
    const l = Math.max(tmpD.length(), 1e-3);
    tmpQ.setFromUnitVectors(Z, tmpD.normalize());
    const mid = a.clone().add(b).multiplyScalar(0.5);
    this.add(new RoundedBoxGeometry(w, t, l, 1, Math.min(r, w / 2, t / 2, l / 2)), color, tmpM.compose(mid, tmpQ, tmpS.set(1, 1, 1)).clone());
  }

  /** Kulka: zakrywa zlacza rur i konce chwytow. */
  ball(c: THREE.Vector3, radius: number, color: number, seg = 7) {
    this.add(new THREE.SphereGeometry(radius, seg, Math.max(5, seg - 2)), color, new THREE.Matrix4().makeTranslation(c.x, c.y, c.z));
  }

  /** Gladko wygieta rurka przez punkty (kierownica, przewody, lancuch). */
  curve(points: THREE.Vector3[], radius: number, color: number, segments = 16, sides = 8, closed = false) {
    const path = new THREE.CatmullRomCurve3(points, closed, "centripetal");
    this.add(new THREE.TubeGeometry(path, segments, radius, sides, closed), color);
  }

  /** Walec o osi x (os kola / suportu), srodek (cx,cy,cz). */
  cylX(cx: number, cy: number, cz: number, radius: number, length: number, color: number, sides = 8) {
    const g = new THREE.CylinderGeometry(radius, radius, length, sides, 1).rotateZ(Math.PI / 2);
    this.add(g, color, new THREE.Matrix4().makeTranslation(cx, cy, cz));
  }

  /** Walec o osi z (np. lufa wkretarki). */
  cylZ(cx: number, cy: number, cz: number, radius: number, length: number, color: number, sides = 8) {
    const g = new THREE.CylinderGeometry(radius, radius, length, sides, 1).rotateX(Math.PI / 2);
    this.add(g, color, new THREE.Matrix4().makeTranslation(cx, cy, cz));
  }

  /** Dowolna geometria z macierza zlozona z pozycji, obrotu x i skali. */
  shape(geo: THREE.BufferGeometry, color: number, pos: THREE.Vector3, scale: THREE.Vector3, rotX = 0) {
    tmpQ.setFromAxisAngle(new THREE.Vector3(1, 0, 0), rotX);
    this.add(geo, color, tmpM.compose(pos, tmpQ, scale).clone());
  }

  /** Skleja wszystko w jedna geometrie (opcjonalnie przesunieta o -origin). */
  build(origin?: THREE.Vector3): THREE.BufferGeometry {
    const merged = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts.length = 0;
    if (!merged) throw new Error("Nie udalo sie skleic geometrii roweru");
    if (origin) merged.translate(-origin.x, -origin.y, -origin.z);
    return merged;
  }
}

/** Liczba trojkatow geometrii (nieindeksowanej lub indeksowanej). */
export const triCount = (g: THREE.BufferGeometry) => (g.index ? g.index.count : g.getAttribute("position").count) / 3;
