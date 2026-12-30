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

function wheelGeometry(R: number, tire: TireSpec, rearGear: boolean, hubMotor: number): THREE.BufferGeometry {
  const m = new Mesher();
  const tr = tire.tubeR;
  // opona: torus o osi x
  m.add(new THREE.TorusGeometry(R - tr, tr, 8, 28).rotateY(Math.PI / 2), tire.color);
  // bieznik: wezszy, jasniejszy pas na czubku opony - kolo nie jest jednolita czarna obwarzanka
  m.add(new THREE.TorusGeometry(R - tr * 0.02, tr * 0.55, 4, 28).rotateY(Math.PI / 2).scale(1, 1, 1), shadeTread(tire.color));
  if (tire.knobs) {
    // klocki bieznika: naprzemiennie z lewej i prawej strony, zeby profil byl zebaty
    const n = 22;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const side = i % 2 === 0 ? 1 : -1;
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a);
      const p = new THREE.Vector3(side * tr * 0.45, 0, R - 0.006).applyQuaternion(q);
      m.add(new THREE.BoxGeometry(1, 1, 1), 0x3a3b33, new THREE.Matrix4().compose(p, q, new THREE.Vector3(tr * 0.85, 0.022, 0.03)));
    }
  }
  if (tire.stripe !== null) m.add(new THREE.TorusGeometry(R - tr, 0.006, 3, 18).rotateY(Math.PI / 2).translate(tr * 0.92, 0, 0), tire.stripe);
  // obreczy i szprychy
  const rimR = R - 2 * tr + 0.004;
  m.add(new THREE.TorusGeometry(rimR, 0.012, 5, 28).rotateY(Math.PI / 2), 0xb9bcc2);
  for (let k = 0; k < 9; k++) {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), (k * Math.PI) / 9);
    m.add(new THREE.BoxGeometry(1, 1, 1), 0x9ea2a9, new THREE.Matrix4().compose(new THREE.Vector3(0, 0, 0), q, new THREE.Vector3(0.006, 2 * rimR, 0.006)));
  }
  m.cylX(0, 0, 0, 0.03, 0.1, 0x8a8e96);
  if (hubMotor > 0) {
    // silnik w piascie: gruby walec z jasniejszym wiekiem i pierscieniem
    const len = hubMotor > 0.1 ? 0.13 : 0.1;
    m.cylX(0, 0, 0, hubMotor, len, 0x3b3f46, 10);
    m.cylX(0.5 * len + 0.004, 0, 0, hubMotor * 0.82, 0.012, 0xc8a24a, 10);
    m.cylX(-0.5 * len - 0.004, 0, 0, hubMotor * 0.82, 0.012, 0x6a6f78, 10);
  }
  if (rearGear) m.cylX(-0.062, 0, 0, 0.042, 0.02, 0x7d828a, 8);
  return m.build();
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
  const frontAxle = v(0, R, front);
  const fc = spec.color;
  const dark = 0x2a2c30;
  const d = spec.tube;
  const pivot = headTop.clone();

  // --- rama
  body.tube(bb, joint, d, fc);
  body.tube(joint, headTop, d * 0.95, fc);
  body.tube(bb, headBottom, d * 1.3, fc);
  body.tube(headBottom, headTop.clone().add(v(0, 0.02, 0)), d * 1.15, 0x2d3036);
  for (const sx of [1, -1]) {
    body.tube(v(sx * 0.03, bbY, bbZ), v(sx * 0.06, R, rear), d * 0.6, fc, 5);
    body.tube(v(sx * 0.02, joint.y - 0.02, joint.z), v(sx * 0.055, R + 0.01, rear), d * 0.5, fc, 5);
    body.box(sx * 0.06, R, rear, 0.02, 0.04, 0.03, dark);
  }
  body.cylX(0, bbY, bbZ, 0.03, 0.12, 0x555a62);
  if (spec.hinge) body.box(0, joint.y + 0.0, joint.z + 0.1, 0.05, 0.07, 0.05, 0xd0d3d8);

  // siodlo: na przedluzeniu rury podsiodlowej
  const seatDir = joint.clone().sub(bb).normalize();
  const saddleY = bbY + spec.saddleH;
  const post = bb.clone().add(seatDir.clone().multiplyScalar((saddleY - bbY) / seatDir.y));
  body.tube(joint.clone().add(seatDir.clone().multiplyScalar(-0.05)), post, 0.03, 0x9ea2a9, 5);
  body.box(0, saddleY + 0.015, post.z - 0.02, 0.15, 0.045, 0.27, 0x1c1d20);
  body.box(0, saddleY + 0.035, post.z - 0.1, 0.12, 0.03, 0.1, 0x25262a);
  const hip = v(0, saddleY + 0.1, post.z - 0.03);

  // lancuch (prawa strona = -x), tylna kaseta i przerzutka
  const chainX = -0.075;
  const ringR = 0.085;
  const cogR = 0.042;
  body.tube(v(chainX, bbY + ringR, bbZ), v(chainX, R + cogR, rear), 0.011, 0x33353a, 4);
  body.tube(v(chainX, bbY - ringR, bbZ), v(chainX, R - cogR, rear), 0.011, 0x33353a, 4);
  body.box(-0.07, R - 0.075, rear - 0.01, 0.025, 0.07, 0.04, 0x44474d);

  // tylne swiatlo
  body.box(0, saddleY - 0.1, post.z - 0.04, 0.04, 0.03, 0.02, 0xd02020);

  // --- bagaznik
  const rackY = 2 * R + 0.05;
  const hasRack = spec.rack !== "none";
  const rackSpan = spec.rack === "long" ? [rear - 0.4, rear + 0.2] : [rear - 0.26, rear + 0.14];
  const rackW = spec.rack === "long" ? 0.26 : 0.14;
  const buildRack = () => {
    const zc = (rackSpan[0] + rackSpan[1]) / 2;
    const zl = rackSpan[1] - rackSpan[0];
    body.box(0, rackY, zc, rackW, 0.02, zl, 0x5a5f66);
    for (const sx of [1, -1]) {
      body.tube(v(sx * (rackW / 2 - 0.01), rackY, rackSpan[0] + 0.03), v(sx * 0.06, R + 0.02, rear), 0.014, 0x5a5f66, 4);
      body.tube(v(sx * (rackW / 2 - 0.01), rackY, rackSpan[1] - 0.03), v(sx * 0.06, R + 0.02, rear), 0.014, 0x5a5f66, 4);
      if (spec.rack === "long") body.box(sx * (rackW / 2), rackY + 0.06, zc, 0.015, 0.12, zl, 0x5a5f66);
    }
  };
  if (hasRack) buildRack();

  // blotniki (trekking): luk z kilku plaskich segmentow
  const arc = (m: Mesher, cy: number, cz: number, r: number, a0: number, a1: number, off: V3, color: number) => {
    const n = 7;
    for (let i = 0; i < n; i++) {
      const t0 = a0 + ((a1 - a0) * i) / n;
      const t1 = a0 + ((a1 - a0) * (i + 1)) / n;
      m.seg(v(0, cy + r * Math.cos(t0), cz + r * Math.sin(t0)).add(off), v(0, cy + r * Math.cos(t1), cz + r * Math.sin(t1)).add(off), 0.075, 0.012, color);
    }
  };
  if (spec.fenders) arc(body, R, rear, R + 0.03, -1.35, 0.9, v(0, 0, 0), fc);

  // --- bateria
  const bat = build.battery;
  const dt = headBottom.clone().sub(bb);
  const dtLen = dt.length();
  const dtDir = dt.clone().normalize();
  const upv = v(0, dtDir.z, -dtDir.y).normalize();
  const onDownTube = (t: number, len: number, w: number, h: number, color: number, lift = 0) => {
    const c = bb.clone().add(dtDir.clone().multiplyScalar(dtLen * t)).add(upv.clone().multiplyScalar(d * 0.65 + h / 2 + lift));
    const a = c.clone().add(dtDir.clone().multiplyScalar(-len / 2));
    const b = c.clone().add(dtDir.clone().multiplyScalar(len / 2));
    body.seg(a, b, w, h, color);
    return { a, b, c };
  };
  if (bat) {
    switch (bat.catalogId) {
      case "zelowe": {
        // dwa akumulatory zelowe w skrzynce na bagazniku
        if (!hasRack) {
          const zc = rear - 0.06;
          body.box(0, rackY, zc, 0.16, 0.02, 0.36, 0x5a5f66);
          for (const sx of [1, -1]) body.tube(v(sx * 0.06, rackY, zc - 0.15), v(sx * 0.06, R + 0.02, rear), 0.014, 0x5a5f66, 4);
          for (const sx of [1, -1]) body.tube(v(sx * 0.06, rackY, zc + 0.15), v(sx * 0.06, R + 0.02, rear), 0.014, 0x5a5f66, 4);
        }
        const zc = hasRack ? (rackSpan[0] + rackSpan[1]) / 2 : rear - 0.06;
        const cy = rackY + 0.01;
        body.box(0, cy + 0.01, zc, 0.2, 0.02, 0.3, 0x6b4f2a);
        for (const sz of [1, -1]) {
          body.box(0, cy + 0.075, zc + sz * 0.075, 0.18, 0.11, 0.135, 0x1b1c1f);
          body.box(0.05, cy + 0.135, zc + sz * 0.075, 0.025, 0.015, 0.025, 0xd02020);
          body.box(-0.05, cy + 0.135, zc + sz * 0.075, 0.025, 0.015, 0.025, 0x303030);
        }
        body.box(0, cy + 0.09, zc, 0.205, 0.015, 0.02, 0xc8a24a);
        break;
      }
      case "laptopowe": {
        // pakiet 18650 owiniety tasma izolacyjna
        const r = onDownTube(0.52, 0.26, 0.07, 0.06, 0xcab98a);
        for (const t of [-0.09, 0, 0.09]) {
          const c = r.c.clone().add(dtDir.clone().multiplyScalar(t));
          body.seg(c.clone().add(dtDir.clone().multiplyScalar(-0.012)), c.clone().add(dtDir.clone().multiplyScalar(0.012)), 0.078, 0.068, 0x4a4535);
        }
        body.tube(r.a, r.a.clone().add(v(0.05, 0.03, -0.1)), 0.01, 0xd02020, 4);
        break;
      }
      case "pack36":
      case "pack48":
      case "pack52": {
        const big = bat.catalogId !== "pack36";
        const r = onDownTube(0.5, big ? 0.4 : 0.3, big ? 0.09 : 0.08, big ? 0.085 : 0.07, 0x1d2027);
        const stripe = bat.catalogId === "pack52" ? 0xd8342a : big ? 0xf2862a : 0x2f9fe0;
        const top = upv.clone().multiplyScalar(big ? 0.045 : 0.037);
        body.seg(r.a.clone().add(top), r.b.clone().add(top), 0.04, 0.008, stripe);
        body.seg(r.b.clone().add(dtDir.clone().multiplyScalar(-0.005)), r.b.clone().add(dtDir.clone().multiplyScalar(0.012)), 0.095, big ? 0.09 : 0.075, 0x7d828a);
        break;
      }
      case "lifepo48": {
        // duza skrzynka w trojkacie ramy
        const c = bb.clone().add(joint).add(headTop).multiplyScalar(1 / 3).add(v(0, -0.02, 0.0));
        body.box(0, c.y, c.z + 0.01, 0.15, 0.17, 0.3, 0x2f9a62);
        body.box(0, c.y, c.z - 0.145, 0.156, 0.175, 0.03, 0x1d2027);
        body.box(0, c.y, c.z + 0.165, 0.156, 0.175, 0.03, 0x1d2027);
        body.box(0, c.y, c.z + 0.01, 0.158, 0.03, 0.12, 0xe8e8ee);
        break;
      }
      default: {
        // nieznana bateria: neutralna skrzynka na dolnej rurze, kolor wg chemii
        const color = bat.chemistry === "lead" ? 0x41546e : bat.chemistry === "lifepo4" ? 0x2f9a62 : 0x20242c;
        onDownTube(0.5, 0.3, 0.08, 0.07, color);
      }
    }
  }

  // --- silnik
  const motor = build.motor;
  let hubMotor = 0;
  if (motor) {
    if (motor.kind === "hub") hubMotor = motor.ratedPower >= 400 ? 0.115 : 0.085;
    if (motor.catalogId === "wkretarka") {
      // wkretarka przywiazana trytytkami do rury przy suporcie
      body.box(0.08, bbY + 0.07, bbZ + 0.12, 0.075, 0.07, 0.2, 0xe6b422);
      body.box(0.08, bbY + 0.03, bbZ + 0.12, 0.078, 0.025, 0.2, 0x25262a);
      body.box(0.08, bbY - 0.02, bbZ + 0.17, 0.06, 0.15, 0.07, 0x25262a);
      body.box(0.08, bbY - 0.1, bbZ + 0.17, 0.07, 0.05, 0.09, 0xe6b422);
      body.cylZ(0.08, bbY + 0.07, bbZ + 0.25, 0.022, 0.07, 0x7d828a);
      for (const t of [0.12, 0.2]) {
        const c = bb.clone().add(dtDir.clone().multiplyScalar(0.05 + t * 0.5));
        body.box(0.04, c.y + 0.0, c.z, 0.13, 0.014, 0.014, 0x111111);
      }
      body.tube(v(0.08, bbY + 0.07, bbZ + 0.02), v(0.0, bbY + 0.02, bbZ - 0.02), 0.025, 0x44474d, 5);
    } else if (motor.kind === "mid") {
      const big = motor.ratedPower >= 500;
      body.box(0, bbY + 0.015, bbZ + 0.07, big ? 0.15 : 0.13, big ? 0.18 : 0.15, big ? 0.22 : 0.18, 0x3b3f46);
      body.cylX(0, bbY, bbZ, big ? 0.075 : 0.065, big ? 0.17 : 0.15, 0x51565f, 10);
      body.box(0, bbY + 0.1, bbZ + 0.05, 0.1, 0.02, 0.1, big ? 0xc8a24a : 0x2f9fe0);
    }
  }

  // --- sterownik pod gorna rura + kable
  if (build.controller) {
    const c = joint.clone().lerp(headTop, 0.5).add(v(0, -0.075, 0));
    body.box(0, c.y, c.z, 0.06, 0.05, 0.11, 0x2a3038);
    body.box(0, c.y - 0.027, c.z + 0.03, 0.02, 0.006, 0.02, 0x30d050);
    body.tube(c.clone().add(v(0.02, -0.02, -0.04)), v(0.04, bbY + 0.05, bbZ + 0.02), 0.012, 0x111111, 4);
    body.tube(c.clone().add(v(-0.02, -0.02, 0.04)), v(0.0, headBottom.y - 0.1, headBottom.z - 0.08), 0.012, 0x111111, 4);
  }

  // ====== uklad kierowniczy (w ukladzie roweru, na koniec przesuniety o -pivot)
  const steerTop = headTop.clone().add(v(0, 0.07, 0.0));
  steer.tube(headBottom.clone().add(v(0, -0.03, 0)), steerTop, 0.03, 0x9ea2a9, 5);
  // widelec: dwie golenie od glowki do osi kola
  for (const sx of [1, -1]) {
    const crown = headBottom.clone().add(v(sx * 0.055, -0.02, 0.0));
    const axle = v(sx * 0.055, R, front);
    if (spec.suspension) {
      const mid = crown.clone().lerp(axle, 0.45);
      steer.tube(crown, mid, 0.04, 0x9ea2a9, 6);
      steer.tube(mid.clone().add(v(0, -0.01, 0)), axle, 0.05, 0x25262a, 6);
    } else {
      steer.tube(crown, axle, 0.028, spec.bars === "drop" ? fc : 0x2d3036, 5);
    }
  }
  steer.box(0, headBottom.y - 0.02, headBottom.z, 0.14, 0.03, 0.04, 0x2d3036);
  // latarka z przodu glowki
  steer.box(0, headTop.y + 0.0, headTop.z + 0.06, 0.04, 0.035, 0.03, 0xf5f0c8);

  // kierownica
  const barY = headTop.y + (spec.bars === "drop" ? 0.09 : spec.bars === "flat" ? 0.17 : 0.24);
  const barZ = headTop.z + (spec.bars === "upright" ? 0.0 : 0.06);
  const stemFrom = steerTop.clone();
  const stemTo = v(0, barY, barZ + 0.03);
  steer.tube(stemFrom, stemTo, 0.035, 0x9ea2a9, 5);
  const grips: [V3, V3] = [v(0, 0, 0), v(0, 0, 0)];
  const skin = 0xe0b08a;
  for (let i = 0; i < 2; i++) {
    const sx = i === 0 ? 1 : -1;
    if (spec.bars === "flat") {
      steer.tube(v(sx * 0.02, barY, barZ + 0.03), v(sx * 0.3, barY, barZ + 0.03), 0.024, 0x2d3036, 5);
      steer.cylX(sx * 0.255, barY, barZ + 0.03, 0.019, 0.11, 0x111214, 6);
      grips[i].set(sx * 0.255, barY, barZ + 0.03);
    } else if (spec.bars === "upright") {
      const a = v(sx * 0.02, barY, barZ + 0.03);
      const b = v(sx * 0.2, barY, barZ + 0.03);
      const c = v(sx * 0.29, barY - 0.01, barZ - 0.1);
      steer.tube(a, b, 0.024, 0x2d3036, 5);
      steer.tube(b, c, 0.024, 0x2d3036, 5);
      steer.tube(c.clone().add(v(-sx * 0.02, 0.0, 0.03)), c.clone().add(v(0, 0, -0.07)), 0.034, 0x111214, 6);
      grips[i].copy(c.clone().add(v(0, 0.0, -0.02)));
    } else {
      const a = v(sx * 0.02, barY, barZ + 0.03);
      const b = v(sx * 0.2, barY, barZ + 0.03);
      const c = v(sx * 0.2, barY - 0.01, barZ + 0.13);
      const e = v(sx * 0.2, barY - 0.13, barZ + 0.15);
      const f = v(sx * 0.2, barY - 0.16, barZ + 0.06);
      steer.tube(a, b, 0.024, 0x2d3036, 5);
      steer.tube(b, c, 0.024, 0x2d3036, 5);
      steer.tube(c, e, 0.024, 0x2d3036, 5);
      steer.tube(e, f, 0.024, 0x2d3036, 5);
      steer.box(sx * 0.2, barY + 0.01, barZ + 0.1, 0.045, 0.06, 0.1, 0x111214);
      grips[i].set(sx * 0.2, barY + 0.015, barZ + 0.1);
    }
    // dlon: skorzany klocek na uchwycie
    const g = grips[i];
    steer.box(g.x, g.y + 0.012, g.z, 0.06, 0.05, 0.075, skin);
    // dzwonek / hamulec
    if (i === 1 && spec.bars !== "drop") steer.box(g.x - 0.01, g.y + 0.04, g.z + 0.05, 0.03, 0.02, 0.03, 0xd0d3d8);
  }

  if (spec.fenders) arc(steer, R, front, R + 0.03, -0.9, 1.35, v(0, 0, 0), fc);
  if (spec.crate) {
    // skrzynia z przodu (cargo): drewniana, otwarta od gory
    const cy = 2 * R + 0.15;
    const cz = front + 0.06;
    steer.box(0, cy - 0.1, cz, 0.36, 0.02, 0.4, 0x8a5f33);
    steer.box(0.18, cy, cz, 0.02, 0.2, 0.4, 0xa9783f);
    steer.box(-0.18, cy, cz, 0.02, 0.2, 0.4, 0xa9783f);
    steer.box(0, cy, cz + 0.2, 0.36, 0.2, 0.02, 0xa9783f);
    steer.box(0, cy, cz - 0.2, 0.36, 0.2, 0.02, 0xa9783f);
    for (const sx of [1, -1]) steer.tube(v(sx * 0.06, R + 0.03, front), v(sx * 0.14, cy - 0.11, cz - 0.1), 0.02, 0x5a5f66, 4);
  }
  const steerGeo = steer.build(pivot);

  // --- korba: zebatka + dwa ramiona (obraca sie jako calosc)
  const crank = new Mesher();
  crank.cylX(-0.075, 0, 0, ringR, 0.012, 0x7d828a, 12);
  crank.cylX(-0.075, 0, 0, ringR * 0.55, 0.014, 0x33353a, 8);
  crank.cylX(0, 0, 0, 0.022, 0.2, 0x7d828a, 6);
  crank.tube(v(0.115, 0, 0), v(0.115, 0, CRANK_R), 0.03, 0x9ea2a9, 5, 0.022);
  crank.tube(v(-0.115, 0, 0), v(-0.115, 0, -CRANK_R), 0.03, 0x9ea2a9, 5, 0.022);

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
