// Geometria statyczna roweru zalezna od zlozonego BikeBuild: rama (5 typow),
// silnik, bateria, sterownik, opony. Wszystko w ukladzie roweru: +z do przodu,
// +y w gore, +x to LEWA strona jezdzca (patrzac zza roweru). Zwraca juz sklejone
// geometrie: korpus (nieruchomy), uklad kierowniczy (obraca sie ze skretem),
// dwa kola i korbe (obracaja sie same).
import * as THREE from "three";
import type { BikeBuild } from "../types";
import { Mesher } from "./bike-mesh";

type V3 = THREE.Vector3;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export type BarStyle = "flat" | "upright" | "drop";

export interface FrameSpec {
  color: number;
  /** Promien kola [m]. */
  R: number;
  rear: number;
  front: number;
  bbY: number;
  bbZ: number;
  /** Zlacze rury podsiodlowej z gorna (y,z). */
  joint: [number, number];
  headTop: [number, number];
  headBottom: [number, number];
  tube: number;
  bars: BarStyle;
  /** Przechyl tulowia od pionu [rad] - punkt wyjscia, a potem dopasowany do zasiegu ramion. */
  pitch: number;
  /** Wysokosc siodla nad suportem. */
  saddleH: number;
  rack: "none" | "short" | "long";
  fenders: boolean;
  suspension: boolean;
  crate: boolean;
  hinge: boolean;
}

const SPECS: Record<string, FrameSpec> = {
  wigry: { color: 0x3a8f4a, R: 0.25, rear: -0.42, front: 0.44, bbY: 0.25, bbZ: -0.04, joint: [0.58, -0.14], headTop: [0.76, 0.33], headBottom: [0.58, 0.35], tube: 0.045, bars: "upright", pitch: 0.5, saddleH: 0.64, rack: "short", fenders: false, suspension: false, crate: false, hinge: true },
  goral: { color: 0xc0392b, R: 0.35, rear: -0.54, front: 0.54, bbY: 0.31, bbZ: -0.07, joint: [0.74, -0.19], headTop: [0.8, 0.37], headBottom: [0.64, 0.4], tube: 0.062, bars: "flat", pitch: 0.7, saddleH: 0.64, rack: "none", fenders: false, suspension: true, crate: false, hinge: false },
  trekking: { color: 0x2c6fb0, R: 0.34, rear: -0.52, front: 0.52, bbY: 0.3, bbZ: -0.08, joint: [0.76, -0.2], headTop: [0.8, 0.35], headBottom: [0.64, 0.38], tube: 0.045, bars: "upright", pitch: 0.5, saddleH: 0.64, rack: "short", fenders: true, suspension: false, crate: false, hinge: false },
  cargo: { color: 0xd9a21b, R: 0.31, rear: -0.72, front: 0.74, bbY: 0.29, bbZ: -0.2, joint: [0.72, -0.33], headTop: [0.78, 0.52], headBottom: [0.6, 0.56], tube: 0.062, bars: "upright", pitch: 0.5, saddleH: 0.62, rack: "long", fenders: false, suspension: false, crate: true, hinge: false },
  szosa: { color: 0xdcdfe6, R: 0.34, rear: -0.5, front: 0.5, bbY: 0.3, bbZ: -0.07, joint: [0.8, -0.2], headTop: [0.78, 0.34], headBottom: [0.64, 0.37], tube: 0.03, bars: "drop", pitch: 1.0, saddleH: 0.67, rack: "none", fenders: false, suspension: false, crate: false, hinge: false },
};

const FALLBACK_COLORS = [0xc0392b, 0x2c6fb0, 0x3a8f4a, 0xd9a21b, 0x8a8f98, 0xe07a1f, 0x7b4ab0];
const hashStr = (s: string) => {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
};

/** Specyfikacja ramy: z tabeli, a dla nieznanego id (np. nowa rama) wariant trekkingowy z kolorem z hasha. */
export function frameSpecFor(build: BikeBuild): FrameSpec {
  const f = build.frame;
  if (!f) return { ...SPECS.trekking, color: 0x777777, rack: "none", fenders: false };
  const known = SPECS[f.catalogId];
  if (known) return known;
  return { ...SPECS.trekking, color: FALLBACK_COLORS[hashStr(f.catalogId) % FALLBACK_COLORS.length], rack: f.maxBatteryMass >= 10 ? "long" : "short" };
}

interface TireSpec {
  tubeR: number;
  color: number;
  knobs: boolean;
  stripe: number | null;
}
function tireSpecFor(build: BikeBuild): TireSpec {
  const t = build.tires;
  if (!t) return { tubeR: 0.03, color: 0x17181a, knobs: false, stripe: null };
  switch (t.catalogId) {
    case "lyse": return { tubeR: 0.022, color: 0x2a2a2c, knobs: false, stripe: null };
    case "slick": return { tubeR: 0.02, color: 0x111214, knobs: false, stripe: 0xe8e8ee };
    case "trekkingowe": return { tubeR: 0.032, color: 0x17181a, knobs: false, stripe: 0x9aa0a8 };
    case "terenowe": return { tubeR: 0.056, color: 0x20211c, knobs: true, stripe: null };
    case "pancerne": return { tubeR: 0.05, color: 0x1d2420, knobs: false, stripe: 0x2fa064 };
    default:
      return { tubeR: t.offroadGrip >= 0.9 ? 0.055 : t.rollingFactor < 0.8 ? 0.022 : 0.034, color: 0x17181a, knobs: t.offroadGrip >= 0.9, stripe: null };
  }
}

export interface BikeParts {
  spec: FrameSpec;
  R: number;
  body: THREE.BufferGeometry;
  steer: THREE.BufferGeometry;
  /** Os obrotu ukladu kierowniczego (punkt w ukladzie roweru). */
  pivot: V3;
  frontWheel: THREE.BufferGeometry;
  rearWheel: THREE.BufferGeometry;
  crank: THREE.BufferGeometry;
  /** Uchwyty kierownicy (lewy x>0, prawy x<0), w ukladzie roweru przy skrecie 0. */
  grips: [V3, V3];
  /** Miejsce biodra na siodle. */
  hip: V3;
}

const CRANK_R = 0.17;

/** Jasniejszy odcien opony na bieznik (kolor wierzcholkow, wiec bez tekstury). */
function shadeTread(c: number) {
  const f = 1.7;
  return (Math.min(255, Math.round(((c >> 16) & 255) * f) + 8) << 16) | (Math.min(255, Math.round(((c >> 8) & 255) * f) + 8) << 8) | Math.min(255, Math.round((c & 255) * f) + 8);
}

/** Obrecz, opona i szprychy krzyzowane z kolnierzy piasty. */
function wheelGeometry(R: number, tire: TireSpec, rearGear: boolean, hubMotor: number): THREE.BufferGeometry {
  const m = new Mesher();
  const tr = tire.tubeR;
  const ring = (r: number, t: number, radial: number, color: number, widen = 1, x = 0) =>
    m.add(new THREE.TorusGeometry(r, t, radial, 32).rotateY(Math.PI / 2).scale(widen, 1, 1).translate(x, 0, 0), color);
  ring(R - tr, tr, 8, tire.color);
  // bieznik: wezszy, jasniejszy pas na czubku opony - kolo nie jest jednolita czarna obwarzanka
  ring(R - tr * 0.45, tr * 0.5, 6, shadeTread(tire.color), 1.1);
  if (tire.knobs) {
    // klocki bieznika: naprzemiennie z lewej i prawej strony, zeby profil byl zebaty
    const n = 26;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const side = i % 2 === 0 ? 1 : -1;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a);
      const p = new THREE.Vector3(side * tr * 0.45, 0, R - 0.006).applyQuaternion(q);
      m.add(new THREE.BoxGeometry(1, 1, 1), 0x3a3b33, new THREE.Matrix4().compose(p, q, new THREE.Vector3(tr * 0.8, 0.02, 0.028)));
    }
  }
  if (tire.stripe !== null) for (const sx of [1, -1]) ring(R - tr * 1.05, 0.005, 4, tire.stripe, 1, sx * tr * 0.95);
  // obrecz: szeroki srebrny profil z ciemnym srodkiem
  const rimR = R - 2 * tr + 0.002;
  ring(rimR - 0.006, 0.012, 6, 0xc9cdd3, 1.5);
  ring(rimR - 0.018, 0.005, 4, 0x6b7079, 1.6);
  const hubR = hubMotor > 0 ? hubMotor * 0.92 : 0.028;
  const spokes = 20;
  const spokeR = rimR - 0.016;
  for (let k = 0; k < spokes; k++) {
    const side = k % 2 === 0 ? 1 : -1;
    const a = (k / spokes) * Math.PI * 2;
    // przesuniecie katowe miedzy piasta a obrecza daje krzyzowanie jak w prawdziwym kole
    const h = a + (k % 4 < 2 ? 1 : -1) * (hubMotor > 0 ? 0.35 : 1.1);
    m.tube(
      new THREE.Vector3(side * 0.032, Math.cos(h) * hubR, Math.sin(h) * hubR),
      new THREE.Vector3(side * 0.004, Math.cos(a) * spokeR, Math.sin(a) * spokeR),
      0.0045,
      0xb8bcc4,
      3,
    );
  }
  m.cylX(0, 0, 0, 0.017, 0.12, 0x8a8e96, 10);
  for (const sx of [1, -1]) m.cylX(sx * 0.032, 0, 0, 0.03, 0.008, 0x9aa0a8, 14);
  if (hubMotor > 0) {
    // silnik w piascie: gruby beben z zaokraglonymi brzegami, wieczkiem i srubami
    const len = hubMotor > 0.1 ? 0.11 : 0.085;
    m.cylX(0, 0, 0, hubMotor, len, 0x34383f, 24);
    for (const sx of [1, -1]) {
      ring(hubMotor - 0.008, 0.009, 6, 0x4a4f58, 1, (sx * len) / 2);
      m.cylX(sx * (len / 2 + 0.006), 0, 0, hubMotor * 0.62, 0.014, sx > 0 ? 0xd9a93c : 0x6a6f78, 20);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        m.cylX(sx * (len / 2 + 0.004), Math.cos(a) * hubMotor * 0.8, Math.sin(a) * hubMotor * 0.8, 0.006, 0.012, 0xc9cdd3, 6);
      }
    }
  }
  if (rearGear) for (const [x, r] of [[-0.05, 0.05], [-0.062, 0.04], [-0.073, 0.03]] as const) m.cylX(x, 0, 0, r, 0.007, 0x8d929a, 16);
  return m.build();
}

/** Siodlo: splaszczona elipsoida zwezona w nos, zamiast klocka. */
function saddleGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 16, 10);
  const p = g.getAttribute("position") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const nose = THREE.MathUtils.smoothstep(z, -0.5, 0.55);
    p.setXYZ(i, x * (0.092 - 0.07 * nose), y * (y > 0 ? 0.03 : 0.022) - nose * 0.004, z * 0.145);
  }
  g.computeVertexNormals();
  return g;
}

export function buildBikeParts(build: BikeBuild): BikeParts {
  const spec = frameSpecFor(build);
  const { R, rear, front, bbY, bbZ } = spec;
  const tire = tireSpecFor(build);
  const body = new Mesher();
  const steer = new Mesher();

  const bb = v(0, bbY, bbZ);
  const joint = v(0, spec.joint[0], spec.joint[1]);
  const headTop = v(0, spec.headTop[0], spec.headTop[1]);
  const headBottom = v(0, spec.headBottom[0], spec.headBottom[1]);
  const rearAxle = v(0, R, rear);
  const fc = spec.color;
  const dark = 0x24262a;
  const chrome = 0xc4c8ce;
  const d = spec.tube;
  const pivot = headTop.clone();

  // --- rama: okragle rury i kulki w zlaczach (bez szczelin miedzy rurami)
  body.tube(bb, joint, d, fc, 12);
  body.tube(joint, headTop, d * 0.95, fc, 12);
  body.tube(bb, headBottom, d * 1.25, fc, 12);
  const headDir = headTop.clone().sub(headBottom).normalize();
  body.tube(headBottom.clone().addScaledVector(headDir, -0.02), headTop.clone().addScaledVector(headDir, 0.02), d * 1.35, fc, 14);
  for (const t of [-0.026, 0.026]) {
    const c = t < 0 ? headBottom : headTop;
    body.tube(c.clone().addScaledVector(headDir, t - 0.008), c.clone().addScaledVector(headDir, t + 0.008), d * 1.55, chrome, 14);
  }
  body.ball(joint, d * 0.56, fc, 10);
  for (const sx of [1, -1]) {
    const drop = rearAxle.clone().add(v(sx * 0.058, 0, 0));
    body.tube(v(sx * 0.03, bbY, bbZ), drop, Math.max(0.022, d * 0.55), fc, 8);
    body.tube(v(sx * 0.018, joint.y - 0.03, joint.z + 0.008), drop, Math.max(0.018, d * 0.42), fc, 8);
    body.cylX(sx * 0.062, R, rear, 0.022, 0.016, chrome, 10);
  }
  body.cylX(0, bbY, bbZ, Math.max(0.038, d * 0.75), 0.11, fc, 14);
  body.cylX(0, bbY, bbZ, 0.026, 0.135, chrome, 10);
  if (spec.hinge) {
    const h = joint.clone().lerp(headTop, 0.45);
    body.cylX(0, h.y, h.z, d * 0.7, d * 1.5, chrome, 10);
    body.tube(h.clone().add(v(0.04, -0.02, 0)), h.clone().add(v(0.045, 0.05, 0.01)), 0.012, dark, 6);
  }

  // siodlo: na przedluzeniu rury podsiodlowej
  const seatDir = joint.clone().sub(bb).normalize();
  const saddleY = bbY + spec.saddleH;
  const post = bb.clone().add(seatDir.clone().multiplyScalar((saddleY - bbY) / seatDir.y));
  body.tube(joint.clone().add(seatDir.clone().multiplyScalar(-0.04)), post, 0.028, chrome, 10);
  body.tube(joint, joint.clone().add(seatDir.clone().multiplyScalar(0.02)), d * 1.2, dark, 12);
  body.add(saddleGeometry(), 0x2a2422, new THREE.Matrix4().makeTranslation(0, saddleY + 0.022, post.z - 0.01));
  for (const sx of [1, -1]) body.curve([v(sx * 0.02, saddleY + 0.01, post.z + 0.08), v(sx * 0.028, saddleY - 0.008, post.z), v(sx * 0.045, saddleY + 0.008, post.z - 0.1)], 0.005, chrome, 8, 5);
  const hip = v(0, saddleY + 0.1, post.z - 0.03);

  // lancuch (prawa strona = -x): zamknieta petla wokol zebatki i kasety, przerzutka i nozka
  const chainX = -0.07;
  const ringR = 0.085;
  const cogR = 0.042;
  const chain: V3[] = [];
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * Math.PI; // przod zebatki: od gory do dolu
    chain.push(v(chainX, bbY + Math.cos(a) * ringR, bbZ + Math.sin(a) * ringR));
  }
  chain.push(v(chainX, (bbY - ringR + R - cogR) / 2 - 0.012, (bbZ + rear) / 2));
  for (let i = 0; i <= 4; i++) {
    const a = Math.PI + (i / 4) * Math.PI;
    chain.push(v(chainX, R + Math.cos(a) * cogR, rear + Math.sin(a) * cogR));
  }
  chain.push(v(chainX, (bbY + ringR + R + cogR) / 2, (bbZ + rear) / 2));
  body.curve(chain, 0.007, 0x4a4d54, 60, 5, true);
  body.tube(v(-0.066, R, rear), v(-0.07, R - 0.085, rear + 0.015), 0.018, dark, 6);
  for (const y of [R - 0.055, R - 0.095]) body.cylX(-0.07, y, rear + 0.012, 0.018, 0.012, 0x55595f, 10);
  body.tube(v(0.035, bbY - 0.02, bbZ - 0.1), v(0.15, 0.015, bbZ - 0.22), 0.016, dark, 6);

  // tylne swiatlo
  body.rbox(0, saddleY - 0.07, post.z - 0.055, 0.045, 0.032, 0.022, 0xe02820, 0.008);

  // --- bagaznik: rurki zamiast plyt
  const rackY = 2 * R + 0.05;
  const hasRack = spec.rack !== "none";
  const rackSpan = spec.rack === "long" ? [rear - 0.4, rear + 0.2] : [rear - 0.26, rear + 0.14];
  const rackW = spec.rack === "long" ? 0.26 : 0.15;
  const steel = 0x50555d;
  const buildRack = (z0: number, z1: number, w: number) => {
    for (const sx of [1, -1]) {
      body.curve([v(sx * (w / 2), rackY, z0), v(sx * (w / 2), rackY, (z0 + z1) / 2), v(sx * (w / 2), rackY, z1)], 0.008, steel, 4, 6);
      body.tube(v(sx * (w / 2 - 0.005), rackY, z0 + 0.04), v(sx * 0.066, R + 0.02, rear), 0.014, steel, 6);
      body.tube(v(sx * (w / 2 - 0.005), rackY, z1 - 0.04), v(sx * 0.066, R + 0.02, rear), 0.014, steel, 6);
      body.tube(v(sx * (w / 2), rackY, z1), v(sx * 0.02, joint.y - 0.06, joint.z - 0.02), 0.012, steel, 5);
    }
    for (let i = 0; i <= 3; i++) {
      const z = z0 + ((z1 - z0) * i) / 3;
      body.tube(v(-w / 2, rackY, z), v(w / 2, rackY, z), 0.012, steel, 6);
    }
  };
  if (hasRack) {
    buildRack(rackSpan[0], rackSpan[1], rackW);
    if (spec.rack === "long") {
      for (const sx of [1, -1]) {
        body.curve([v(sx * (rackW / 2), rackY, rackSpan[0]), v(sx * (rackW / 2 + 0.01), rackY + 0.13, rackSpan[0] + 0.04), v(sx * (rackW / 2 + 0.01), rackY + 0.13, rackSpan[1] - 0.04), v(sx * (rackW / 2), rackY, rackSpan[1])], 0.008, steel, 24, 6);
      }
    }
  }

  // blotniki: wygiete pasy (splaszczony torus) z drucikami do osi
  const fender = (m: Mesher, cz: number, a0: number, a1: number, stays: number) => {
    const r = R + 0.032;
    m.add(new THREE.TorusGeometry(r, 0.012, 6, 28, a1 - a0).rotateZ(Math.PI / 2 + a0).rotateY(Math.PI / 2).scale(3, 1, 1).translate(0, R, cz), fc);
    for (const sx of [1, -1]) m.tube(v(sx * 0.03, R + Math.cos(stays) * r, cz + Math.sin(stays) * r), v(sx * 0.062, R, cz), 0.006, chrome, 4);
  };
  if (spec.fenders) fender(body, rear, -1.35, 0.8, -1.1);

  // --- bateria
  const bat = build.battery;
  const down = headBottom.clone().sub(bb);
  const dtLen = down.length();
  const dtDir = down.clone().normalize();
  const upv = v(0, dtDir.z, -dtDir.y).normalize();
  const along = (c: V3, t: number) => c.clone().addScaledVector(dtDir, t);
  const onDownTube = (t: number, len: number, w: number, h: number, color: number, r = 0.022) => {
    const c = bb.clone().addScaledVector(dtDir, dtLen * t).addScaledVector(upv, d * 0.65 + h / 2);
    const a = along(c, -len / 2);
    const b = along(c, len / 2);
    body.rseg(a, b, w, h, color, r);
    return { a, b, c };
  };
  const cable = (pts: V3[], color = 0x141416, r = 0.006) => body.curve(pts, r, color, 20, 5);
  const motorIn = () => (build.motor?.kind === "hub" ? v(0.05, R + 0.02, rear + 0.02) : v(0.05, bbY + 0.05, bbZ + 0.02));
  if (bat) {
    switch (bat.catalogId) {
      case "zelowe": {
        // dwa akumulatory zelowe w skrzynce na bagazniku
        const zc = hasRack ? (rackSpan[0] + rackSpan[1]) / 2 : rear - 0.06;
        if (!hasRack) buildRack(zc - 0.18, zc + 0.18, 0.15);
        const cy = rackY + 0.01;
        body.rbox(0, cy + 0.015, zc, 0.2, 0.025, 0.31, 0x8a6434, 0.006);
        for (const sz of [1, -1]) {
          body.rbox(0, cy + 0.085, zc + sz * 0.074, 0.175, 0.115, 0.138, 0x30343c, 0.016);
          body.cylX(0.05, cy + 0.148, zc + sz * 0.074, 0.012, 0.022, 0xd8342a, 8);
          body.cylX(-0.05, cy + 0.148, zc + sz * 0.074, 0.012, 0.022, 0x17181a, 8);
          body.rbox(0, cy + 0.085, zc + sz * 0.074, 0.178, 0.045, 0.09, 0xe8e4d8, 0.004); // naklejka
        }
        for (const z of [-0.035, 0.035]) body.rbox(0, cy + 0.09, zc + z * 3.4, 0.19, 0.125, 0.018, 0xf0a020, 0.008); // pasy
        cable([v(0.05, cy + 0.155, zc + 0.074), v(0, cy + 0.19, zc), v(-0.05, cy + 0.155, zc - 0.074)], 0xd8342a, 0.008);
        cable([v(0.05, cy + 0.155, zc - 0.074), v(0.09, cy + 0.12, zc + 0.14), v(0.04, joint.y - 0.08, joint.z), motorIn()]);
        break;
      }
      case "laptopowe": {
        // pakiet 18650 owiniety tasma izolacyjna: widac wypuklosci ogniw
        const r = onDownTube(0.52, 0.26, 0.075, 0.062, 0xd9c48c, 0.03);
        for (const t of [-0.09, 0, 0.09]) body.rseg(along(r.c, t - 0.018), along(r.c, t + 0.018), 0.082, 0.07, 0x35332c, 0.02);
        for (const sx of [1, -1]) cable([r.a.clone().add(v(sx * 0.02, 0, 0)), r.a.clone().add(v(sx * 0.06, -0.02, -0.03)), motorIn()], sx > 0 ? 0xd8342a : 0x141416);
        break;
      }
      case "pack36":
      case "pack48":
      case "pack52": {
        const big = bat.catalogId !== "pack36";
        const w = big ? 0.095 : 0.082;
        const h = big ? 0.09 : 0.074;
        const r = onDownTube(0.5, big ? 0.38 : 0.3, w, h, 0x23262e, 0.032);
        const stripe = bat.catalogId === "pack52" ? 0xe2382c : big ? 0xf2862a : 0x2f9fe0;
        body.rseg(along(r.a, 0.045), along(r.b, -0.045), w + 0.006, 0.02, stripe, 0.006);
        for (const c of [along(r.a, 0.008), along(r.b, -0.008)]) body.rseg(along(c, -0.016), along(c, 0.016), w + 0.008, h + 0.008, 0x8a9099, 0.03);
        cable([along(r.a, 0.01), bb.clone().add(v(0.055, 0.08, 0)), motorIn()], 0x141416, 0.008);
        break;
      }
      case "lifepo48": {
        // duza skrzynka w trojkacie ramy
        const c = bb.clone().add(joint).add(headTop).multiplyScalar(1 / 3).add(v(0, -0.02, 0.0));
        body.rbox(0, c.y, c.z + 0.01, 0.14, 0.17, 0.29, 0x2f9a62, 0.028);
        for (const z of [-0.135, 0.155]) body.rbox(0, c.y, c.z + z, 0.15, 0.18, 0.035, 0x23262e, 0.016);
        body.rbox(0, c.y, c.z + 0.01, 0.146, 0.05, 0.14, 0xf0efe8, 0.006);
        cable([v(0.04, c.y + 0.085, c.z + 0.08), v(0.08, c.y + 0.03, c.z - 0.1), motorIn()], 0xd8342a, 0.009);
        break;
      }
      default: {
        // nieznana bateria: neutralna skrzynka na dolnej rurze, kolor wg chemii
        const color = bat.chemistry === "lead" ? 0x41546e : bat.chemistry === "lifepo4" ? 0x2f9a62 : 0x2a2f3a;
        onDownTube(0.5, 0.3, 0.085, 0.074, color);
      }
    }
  }

  // --- silnik
  const motor = build.motor;
  let hubMotor = 0;
  if (motor) {
    if (motor.kind === "hub") {
      hubMotor = motor.ratedPower >= 400 ? 0.115 : 0.085;
      cable([v(0.07, R, rear + 0.01), v(0.065, (R + bbY) / 2 + 0.03, (rear + bbZ) / 2), v(0.045, bbY + 0.04, bbZ - 0.03)], 0x141416, 0.007);
    }
    if (motor.catalogId === "wkretarka") {
      // wkretarka przywiazana trytytkami przy suporcie
      const x = 0.085;
      body.rbox(x, bbY + 0.07, bbZ + 0.12, 0.072, 0.075, 0.17, 0xf0b41c, 0.03);
      body.rbox(x, bbY + 0.07, bbZ + 0.045, 0.076, 0.07, 0.05, 0x2a2c30, 0.02);
      body.rbox(x, bbY - 0.01, bbZ + 0.15, 0.048, 0.12, 0.055, 0x2a2c30, 0.018);
      body.rbox(x, bbY - 0.085, bbZ + 0.155, 0.068, 0.05, 0.085, 0xf0b41c, 0.012);
      body.cylZ(x, bbY + 0.07, bbZ + 0.225, 0.028, 0.045, dark, 14);
      body.cylZ(x, bbY + 0.07, bbZ + 0.265, 0.016, 0.045, chrome, 10);
      for (const t of [0.14, 0.26]) {
        const c = bb.clone().addScaledVector(dtDir, t);
        body.curve([v(-d, c.y, c.z), v(0, c.y - d, c.z), v(x, c.y - 0.02, c.z), v(x + 0.04, c.y + 0.03, c.z), v(x, c.y + 0.08, c.z), v(0, c.y + d, c.z)], 0.005, 0x16171a, 24, 5, true);
      }
      body.curve([v(x, bbY + 0.07, bbZ + 0.02), v(0.05, bbY + 0.03, bbZ - 0.01), v(0, bbY, bbZ)], 0.012, 0x55595f, 10, 6);
    } else if (motor.kind === "mid") {
      const big = motor.ratedPower >= 500;
      const r = big ? 0.08 : 0.068;
      body.rbox(0, bbY + 0.02, bbZ + 0.06, big ? 0.135 : 0.118, big ? 0.13 : 0.11, big ? 0.2 : 0.17, 0x34383f, 0.045);
      body.cylX(0, bbY, bbZ, r, big ? 0.155 : 0.135, 0x454a53, 24);
      for (const sx of [1, -1]) body.cylX(sx * (big ? 0.08 : 0.07), bbY, bbZ, r * 0.68, 0.012, big ? 0xd9a93c : 0x2f9fe0, 20);
      cable([v(0.04, bbY + 0.09, bbZ + 0.08), v(0.04, bbY + 0.16, bbZ + 0.1), joint.clone().lerp(headTop, 0.55).add(v(0.02, -0.05, 0))]);
    }
  }

  // --- sterownik pod gorna rura + kable
  if (build.controller) {
    const c = joint.clone().lerp(headTop, 0.5).add(v(0, -0.065, 0));
    body.rbox(0, c.y, c.z, 0.062, 0.052, 0.12, 0x9aa1ab, 0.012);
    for (const z of [-0.035, 0, 0.035]) body.rbox(0, c.y, c.z + z, 0.066, 0.042, 0.012, 0x6d737d, 0.003); // zebra radiatora
    body.rbox(0, c.y - 0.028, c.z + 0.042, 0.016, 0.008, 0.016, 0x30e050, 0.002);
    cable([c.clone().add(v(0.02, -0.015, -0.06)), c.clone().add(v(0.04, -0.09, -0.09)), v(0.045, bbY + 0.06, bbZ + 0.03)]);
    cable([c.clone().add(v(-0.02, -0.015, 0.06)), c.clone().add(v(-0.03, -0.06, 0.13)), headBottom.clone().add(v(-0.03, -0.01, -0.02))], 0xd8342a);
  }

  // ====== uklad kierowniczy (w ukladzie roweru, na koniec przesuniety o -pivot)
  const steerTop = headTop.clone().add(v(0, 0.07, 0.0));
  steer.tube(headBottom.clone().add(v(0, -0.03, 0)), steerTop, 0.028, chrome, 10);
  // widelec: dwie golenie od glowki do osi kola, lekko wygiete do przodu przy osi
  for (const sx of [1, -1]) {
    const x = sx * Math.max(0.05, tire.tubeR + 0.016);
    const crown = headBottom.clone().add(v(x, -0.035, 0.008));
    const axle = v(x, R, front);
    if (spec.suspension) {
      const mid = crown.clone().lerp(axle, 0.45);
      steer.tube(crown, mid, 0.032, chrome, 10);
      steer.tube(mid, axle, 0.048, dark, 10);
      steer.ball(mid, 0.027, dark);
    } else {
      const bend = crown.clone().lerp(axle, 0.7).add(v(0, 0, -0.012));
      steer.curve([crown, bend, axle], 0.014, spec.bars === "drop" || spec.hinge ? fc : 0x2d3036, 12, 8);
    }
    steer.cylX(x * 1.08, R, front, 0.018, 0.016, chrome, 8);
  }
  const forkW = Math.max(0.05, tire.tubeR + 0.016);
  steer.rbox(0, headBottom.y - 0.036, headBottom.z + 0.008, forkW * 2 + 0.035, 0.03, 0.045, spec.suspension ? dark : fc, 0.012);
  // lampka z soczewka
  const lampZ = headTop.z + 0.065;
  steer.cylZ(0, headTop.y - 0.005, lampZ, 0.028, 0.045, dark, 14);
  steer.cylZ(0, headTop.y - 0.005, lampZ + 0.025, 0.022, 0.008, 0xfff3c0, 14);
  steer.tube(v(0, headTop.y - 0.02, headTop.z), v(0, headTop.y - 0.01, lampZ), 0.012, dark, 5);

  // kierownica
  const barY = headTop.y + (spec.bars === "drop" ? 0.09 : spec.bars === "flat" ? 0.17 : 0.24);
  const barZ = headTop.z + (spec.bars === "upright" ? 0.0 : 0.06);
  const stemTo = v(0, barY, barZ + 0.03);
  steer.curve([steerTop.clone(), steerTop.clone().lerp(stemTo, 0.6).add(v(0, 0.02, -0.01)), stemTo], 0.016, chrome, 8, 8);
  steer.ball(steerTop, 0.022, chrome);
  steer.cylX(0, barY, barZ + 0.03, 0.022, 0.05, dark, 10);
  const barColor = spec.bars === "drop" ? 0x2a2c30 : chrome;
  const grip = (from: V3, to: V3) => {
    steer.tube(from, to, 0.038, 0x1d1b1a, 12);
    steer.ball(to, 0.019, 0x1d1b1a, 10);
    const collar = from.clone().lerp(to, 0.04);
    steer.tube(from, collar, 0.046, 0x3a3c42, 12);
  };
  const grips: [V3, V3] = [v(0, 0, 0), v(0, 0, 0)];
  for (let i = 0; i < 2; i++) {
    const sx = i === 0 ? 1 : -1;
    const lever = (at: V3) => {
      steer.curve([at.clone().add(v(-sx * 0.055, 0, 0.01)), at.clone().add(v(-sx * 0.03, -0.015, 0.06)), at.clone().add(v(sx * 0.03, -0.022, 0.055))], 0.007, dark, 10, 5);
      steer.curve([at.clone().add(v(-sx * 0.055, 0.01, 0.01)), v(sx * 0.04, barY - 0.02, barZ + 0.11), headTop.clone().add(v(sx * 0.02, -0.03, 0.03))], 0.004, 0x141416, 14, 4);
    };
    if (spec.bars === "flat") {
      steer.tube(v(0, barY, barZ + 0.03), v(sx * 0.21, barY, barZ + 0.03), 0.022, barColor, 10);
      grip(v(sx * 0.2, barY, barZ + 0.03), v(sx * 0.31, barY, barZ + 0.03));
      grips[i].set(sx * 0.255, barY, barZ + 0.03);
      lever(grips[i]);
    } else if (spec.bars === "upright") {
      const c = v(sx * 0.29, barY - 0.01, barZ - 0.1);
      const g0 = c.clone().add(v(-sx * 0.018, 0.002, 0.03));
      steer.curve([v(0, barY, barZ + 0.03), v(sx * 0.13, barY + 0.006, barZ + 0.035), v(sx * 0.23, barY + 0.002, barZ + 0.005), g0], 0.011, barColor, 20, 8);
      grip(g0, c.clone().add(v(sx * 0.006, -0.002, -0.07)));
      grips[i].copy(c.clone().add(v(0, 0.0, -0.02)));
      lever(grips[i]);
    } else {
      // baranek: jedna wygieta rura z owijka
      steer.curve([v(0, barY, barZ + 0.03), v(sx * 0.16, barY, barZ + 0.035), v(sx * 0.2, barY, barZ + 0.1), v(sx * 0.2, barY - 0.035, barZ + 0.165), v(sx * 0.2, barY - 0.13, barZ + 0.14), v(sx * 0.2, barY - 0.15, barZ + 0.05)], 0.013, 0x23252a, 36, 8);
      steer.rbox(sx * 0.2, barY + 0.012, barZ + 0.115, 0.038, 0.055, 0.075, 0x141416, 0.016);
      steer.curve([v(sx * 0.2, barY + 0.01, barZ + 0.15), v(sx * 0.2, barY - 0.05, barZ + 0.19), v(sx * 0.2, barY - 0.11, barZ + 0.17)], 0.007, chrome, 10, 5);
      grips[i].set(sx * 0.2, barY + 0.015, barZ + 0.1);
    }
    // dzwonek
    if (i === 1 && spec.bars !== "drop") steer.ball(v(sx * 0.14, barY + 0.028, barZ + 0.035), 0.028, 0xdfe3e8, 10);
  }

  if (spec.fenders) fender(steer, front, -0.75, 1.3, 1.05);
  if (spec.crate) {
    // skrzynia z przodu (cargo): deski z przerwami
    const cy = 2 * R + 0.15;
    const cz = front + 0.06;
    steer.rbox(0, cy - 0.1, cz, 0.36, 0.022, 0.4, 0x8a5f33, 0.006);
    for (const y of [cy - 0.05, cy + 0.015, cy + 0.08]) {
      for (const sx of [1, -1]) steer.rbox(sx * 0.18, y, cz, 0.018, 0.052, 0.4, 0xb98548, 0.006);
      for (const sz of [1, -1]) steer.rbox(0, y, cz + sz * 0.2, 0.36, 0.052, 0.018, 0xb98548, 0.006);
    }
    for (const sx of [1, -1]) for (const sz of [1, -1]) steer.rbox(sx * 0.17, cy, cz + sz * 0.19, 0.03, 0.23, 0.03, 0x7a5028, 0.006);
    for (const sx of [1, -1]) steer.tube(v(sx * 0.06, R + 0.03, front), v(sx * 0.14, cy - 0.11, cz - 0.1), 0.02, steel, 8);
  }
  const steerGeo = steer.build(pivot);

  // --- korba: zebatka z zebami i ramionami (obraca sie jako calosc)
  const crank = new Mesher();
  const gearX = -0.07;
  crank.add(new THREE.TorusGeometry(ringR - 0.008, 0.007, 5, 32).rotateY(Math.PI / 2).translate(gearX, 0, 0), chrome);
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a);
    crank.add(new THREE.BoxGeometry(1, 1, 1), chrome, new THREE.Matrix4().compose(v(gearX, 0, ringR + 0.001).applyQuaternion(q), q, v(0.006, 0.009, 0.01)));
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    crank.tube(v(gearX, 0, 0), v(gearX, Math.sin(a) * (ringR - 0.008), Math.cos(a) * (ringR - 0.008)), 0.015, 0x6f757e, 6);
  }
  crank.cylX(gearX, 0, 0, 0.03, 0.016, 0x6f757e, 16);
  crank.cylX(0, 0, 0, 0.014, 0.2, chrome, 8);
  for (const [x, z] of [[0.095, CRANK_R], [-0.095, -CRANK_R]] as const) {
    crank.tube(v(x, 0, 0), v(x, 0, z), 0.032, 0x3a3d44, 10, 0.022);
    crank.cylX(x, 0, 0, 0.022, 0.022, 0x3a3d44, 12);
    crank.cylX(x, 0, z, 0.014, 0.022, 0x3a3d44, 10);
  }

  return {
    spec,
    R,
    body: body.build(),
    steer: steerGeo,
    pivot,
    frontWheel: wheelGeometry(R, tire, false, 0),
    rearWheel: wheelGeometry(R, tire, true, hubMotor),
    crank: crank.build(),
    grips,
    hip,
  };
}

export const CRANK_LENGTH = CRANK_R;
