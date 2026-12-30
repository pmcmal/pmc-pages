// Gesta trawa i kwiaty przy drodze: male kepki z kilku zrzynanych ostrzy, doklejone do jednej
// siatki na kawalek (jeden draw call). Kepki leza tylko na terenach trawiastych, w pasie
// do ~15 m od pobocza - dalej i tak zaslania je mgla, a trojkaty byly by zmarnowane.
// Kolysanie na wietrze daje wspolny shader atlasu (aSway rosnie od 0 przy ziemi do 1 na czubku).
import * as THREE from "three";
import { rng, type Track } from "../track";
import { MeshBuilder } from "./builder";
import { fieldTile, inWater } from "./layout";
import { WATER_BODIES, groundHeight, urbanWeight, worldPos } from "./placement";
import { TILE } from "./textures";

/** Kafelki, na ktorych rosnie trawa (reszta to zboze, orka, piasek...). */
const GRASSY = new Set<number>([TILE.GRASS, TILE.GRASS2, TILE.TUFTS, TILE.MEADOW]);

const GRASS_COLORS = [0x5e9a34, 0x6fa83c, 0x4f8a2f, 0x80b044, 0x5a8f3a, 0x93b84a];
const DRY_COLORS = [0xa8a24c, 0xb8aa58, 0x98a048];
const FLOWER_COLORS = [0xf6f2e4, 0xf2c630, 0xe66a8c, 0x7a8ee8, 0xb878d8, 0xf08a3c];

const hash2 = (a: number, b: number) => {
  const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const mulColor = (c: number, f: number) => {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((c >> 8) & 255) * f));
  const b = Math.min(255, Math.round((c & 255) * f));
  return (r << 16) | (g << 8) | b;
};

/**
 * Geometria kepek trawy dla kawalka `index`. density = mnoznik jakosci (0 = brak).
 * Deterministyczne z ziarna trasy i numeru kawalka.
 */
export function buildTufts(track: Track, index: number, s0: number, s1: number, density: number): THREE.BufferGeometry | null {
  if (density <= 0) return null;
  const rand = rng((Math.imul(track.seed, 2654435761) ^ (index * 40503 + 977)) >>> 0);
  const b = new MeshBuilder();
  b.tex(TILE.WHITE);
  const sea = WATER_BODIES[1];
  // ile prob na metr kwadratowy pasa; gestosc maleje liniowo z odlegloscia od drogi
  const PER_M2 = 0.55 * density;
  for (const side of [-1, 1]) {
    for (let s = Math.max(s0, 0); s < s1; s += 1) {
      if (s < 2) continue;
      const hw = track.halfWidthAt(s);
      if (urbanWeight(track, s) > 0.5) continue;
      if (Math.abs(s - sea.s) < sea.halfLength + 40) continue;
      const band = 14;
      const tries = PER_M2 * band * 1.0;
      let n = Math.floor(tries);
      if (rand() < tries - n) n++;
      for (let i = 0; i < n; i++) {
        const d = rand() * rand() * band * 1.4; // czesciej blisko drogi, rzadziej dalej
        if (d > band) continue;
        const l = side * (hw + 1.7 + d);
        const ss = s + rand();
        const tile = fieldTile(track, ss, l);
        if (!GRASSY.has(tile)) continue;
        if (inWater(track, ss, Math.abs(l)) && l > 0) continue;
        const p = worldPos(track, ss, l);
        const y = groundHeight(track, ss, l);
        emitTuft(b, p.x, y, p.z, ss, l, rand);
      }
    }
  }
  const g = b.build();
  if (!g) return null;
  // normalne w gore: kepka cieniuje sie jak ziemia pod nia, a nie losowo wg kierunku ostrza
  const nrm = g.getAttribute("normal") as THREE.BufferAttribute;
  for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
  nrm.needsUpdate = true;
  return g;
}

function emitTuft(b: MeshBuilder, x: number, y: number, z: number, s: number, l: number, rand: () => number) {
  // plamy: kolor i kwiaty zalezne od komorki 7x7 m, zeby tworzyly skupiska zamiast rownego sitka
  const cell = hash2(Math.floor(s / 7), Math.floor(l / 7));
  const dry = hash2(Math.floor(s / 23), Math.floor(l / 19)) < 0.22;
  const base = dry ? DRY_COLORS[Math.floor(rand() * DRY_COLORS.length)] : GRASS_COLORS[Math.floor(rand() * GRASS_COLORS.length)];
  const tall = 0.2 + rand() * 0.28 + (cell > 0.8 ? 0.12 : 0);
  const blades = 3;
  const yaw0 = rand() * Math.PI;
  for (let k = 0; k < blades; k++) {
    const a = yaw0 + (k / blades) * Math.PI;
    const w = 0.1 + rand() * 0.05;
    const h = tall * (0.7 + rand() * 0.5);
    const lean = (rand() - 0.5) * 0.25;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const c = new THREE.Color(mulColor(base, 0.78 + rand() * 0.4));
    // ostrze: szeroka podstawa, czubek przesuniety o lean; aSway 0 u dolu, 1 na czubku
    b.triUv(
      [x - dx * w, y, z - dz * w],
      [x + dx * w, y, z + dz * w],
      [x + dz * lean, y + h, z - dx * lean],
      c,
      [0, 0],
      [1, 0],
      [0.5, 1],
      [0, 0, 2.6],
      true,
    );
  }
  // kwiaty rosna w "plamach" (cell) i tylko na czesci kepek
  if (!dry && cell < 0.3 && rand() < 0.55) {
    const col = FLOWER_COLORS[Math.floor(hash2(Math.floor(s / 7) + 3, Math.floor(l / 7)) * FLOWER_COLORS.length)];
    const fh = tall * (0.9 + rand() * 0.4);
    const r = 0.09 + rand() * 0.04;
    const fx = x + (rand() - 0.5) * 0.12;
    const fz = z + (rand() - 0.5) * 0.12;
    const c = new THREE.Color(col);
    // lodyga (cienki trojkat) i kwiatek jako romb, na czubku sway = 1
    b.triUv([fx - 0.012, y, fz], [fx + 0.012, y, fz], [fx, y + fh, fz], new THREE.Color(0x4a8a30), [0, 0], [1, 0], [0.5, 1], [0, 0, 2.6], true);
    for (const [ax, az] of [[1, 0], [0, 1]] as const) {
      b.triUv([fx - r * ax, y + fh, fz - r * az], [fx + r * ax, y + fh, fz + r * az], [fx, y + fh + r * 1.1, fz], c, [0, 0], [1, 0], [0.5, 1], [2.6, 2.6, 2.6], true);
      b.triUv([fx - r * ax, y + fh, fz - r * az], [fx + r * ax, y + fh, fz + r * az], [fx, y + fh - r * 1.1, fz], c, [0, 0], [1, 0], [0.5, 1], [2.6, 2.6, 2.6], true);
    }
  }
}
