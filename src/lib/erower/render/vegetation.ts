// Gesta trawa i kwiaty przy drodze: male kepki z kilku zrzynanych ostrzy, doklejone do jednej
// siatki na kawalek (jeden draw call). Kepki leza tylko na terenach trawiastych, w pasie
// do ~15 m od pobocza - dalej i tak zaslania je mgla, a trojkaty byly by zmarnowane.
// Kolysanie na wietrze daje wspolny shader atlasu (aSway rosnie od 0 przy ziemi do 1 na czubku).
import * as THREE from "three";
import { rng, type Track } from "../track";
import { MeshBuilder } from "./builder";
import { fieldTile, forestWeight, inWater, type Item, type Kind } from "./layout";
import { plant, type Plant } from "./nature";
import { PLOTS_END, WATER_BODIES, groundHeight, urbanWeight, worldPos } from "./placement";
import { TILE } from "./textures";

/** Kafelki, na ktorych rosnie trawa (reszta to zboze, orka, piasek...). */
const GRASSY = new Set<number>([TILE.GRASS, TILE.GRASS2, TILE.TUFTS, TILE.MEADOW]);

// te same tony co trawa w shaderze ziemi (ground.ts), zeby kepki z niej "wyrastaly"
const GRASS_COLORS = [0x689a34, 0x76a63a, 0x5a8a2e, 0x84ae42, 0x628f32, 0x8cac44];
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
        if (inWater(track, ss, l)) continue;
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

// ---------------------------------------------------------------- rosliny z gotowych modeli

/** Obiekty, na ktorych miejscu nie sadzimy niczego (polowa obrysu w metrach). */
const SOLID: Partial<Record<Kind, number>> = {
  house: 7, barn: 9, block: 11, shop: 9, petrol: 12, church: 11, warehouse: 12, sklep: 11, windmill: 6, kiosk: 3, vegstand: 3,
  busstop: 3, gazebo: 3, tunnel: 4, bed: 2, haystack: 3, pond: 12, beehive: 1.5, woodpile: 2, stork: 1.5, bale: 1.5, tractor: 3, shrine: 2, well: 2, windbreak: 2, towel: 2, umbrella: 2,
};

/**
 * Dosiewanie przyrody poza planem obiektow: kepy przy poboczu, lany zboza i kukurydzy w rzedach,
 * rzepak, krzaki i kamienie na lakach oraz pas drzew na horyzoncie (zeby za polami nie bylo
 * pustki). Deterministyczne z ziarna trasy i numeru kawalka.
 */
export function scatterNature(track: Track, index: number, s0: number, s1: number, items: readonly Item[], density: number): Plant[] {
  const out: Plant[] = [];
  const rand = rng((Math.imul(track.seed, 374761393) ^ (index * 668265263 + 5)) >>> 0);
  const sea = WATER_BODIES[1];
  const solid = items.filter((it) => SOLID[it.k] !== undefined);
  const from = Math.max(s0, 0);

  const free = (s: number, l: number) => !solid.some((it) => Math.hypot(it.s - s, it.l - l) < SOLID[it.k]!) && !inWater(track, s, l);
  const put = (m: string, s: number, l: number, scale: number, tall = 1) => {
    const p = worldPos(track, s, l);
    const item = plant(m, p.x, groundHeight(track, s, l) - 0.04, p.z, rand(), rand(), scale, tall);
    out.push(item);
    return item;
  };

  for (const side of [-1, 1]) {
    for (let s = from; s < s1; s += 1) {
      const hw = track.halfWidthAt(s);
      if (urbanWeight(track, s) > 0.5 || Math.abs(s - sea.s) < sea.halfLength + 40) continue;
      // kepy przy poboczu: gestsze tuz za krawedzia, kwiaty skupiskami
      const n = Math.floor(2.2 * density + rand());
      for (let i = 0; i < n; i++) {
        const l = side * (hw + 0.9 + rand() * rand() * 11);
        const ss = s + rand();
        if (!GRASSY.has(fieldTile(track, ss, l)) || !free(ss, l)) continue;
        const patchy = hash2(Math.floor(ss / 9), Math.floor(l / 6));
        const roll = rand();
        if (patchy < 0.22 && roll < 0.6) put(patchy < 0.07 ? "cornflower" : "flowers", ss, l, 0.6 + rand() * 0.5);
        else if (roll < 0.14 && Math.abs(l) > hw + 2.5) put("tallgrass", ss, l, 0.8 + rand() * 0.5);
        else put("grass", ss, l, 0.7 + rand() * 0.7, 0.8 + rand() * 0.4);
      }
    }
  }

  // uprawy w rzedach wzdluz drogi (tylko blisko drogi; dalej wystarcza faktura ziemi)
  for (const side of [-1, 1]) {
    for (let lane = 0; lane < 10; lane++) {
      const off = 5.4 + lane * 1.5;
      for (let s = Math.ceil(from / 1.3) * 1.3; s < s1; s += 1.3) {
        const l = side * (track.halfWidthAt(s) + off);
        const tile = fieldTile(track, s, l);
        if (tile !== TILE.WHEAT && tile !== TILE.RAPE && tile !== TILE.POTATO) continue;
        // kukurydza na czesci pol ziemniakow, na reszcie zostaje sama faktura
        const corn = tile === TILE.POTATO;
        if (corn && (lane % 2 !== 0 || hash2(Math.floor(s / 64), side * 3 + Math.floor(off / 30)) > 0.6)) continue;
        if (rand() > density || !free(s, l)) continue;
        const ss = s + (rand() - 0.5) * 0.4;
        const ll = l + (rand() - 0.5) * 0.3;
        if (tile === TILE.WHEAT) put("wheat", ss, ll, 1.5 + rand() * 0.4, 0.65);
        else if (corn) put("corn", ss, ll, 0.95 + rand() * 0.3);
        else put("rape", ss, ll, 1.5 + rand() * 0.4, 0.8);
      }
    }
  }

  // krzaki, kamienie i pniaki rozrzucone po lakach
  for (let i = 0; i < Math.round(46 * density); i++) {
    const s = from + rand() * (s1 - from);
    const side = rand() < 0.5 ? -1 : 1;
    const l = side * (track.halfWidthAt(s) + 5 + rand() * 40);
    if (s >= s1 || urbanWeight(track, s) > 0.3 || (s < PLOTS_END + 12 && Math.abs(l) < 30)) continue;
    if (!GRASSY.has(fieldTile(track, s, l)) || !free(s, l)) continue;
    const roll = rand();
    if (roll < 0.55) {
      // kepa krzakow zamiast pojedynczej kulki
      const n = 1 + Math.floor(rand() * 3);
      for (let k = 0; k < n; k++) put(roll < 0.25 ? "bush_a" : "bush_b", s + (rand() - 0.5) * 2.5, l + side * rand() * 2, 0.7 + rand() * 0.9);
    } else if (roll < 0.62) put("bush_c", s, l, 0.8 + rand() * 0.5);
    else if (roll < 0.78) put(rand() < 0.5 ? "rock_a" : "rock_b", s, l, 0.5 + rand());
    else if (roll < 0.84) put("stump", s, l, 0.9 + rand() * 0.5);
    else put("tallgrass", s, l, 1 + rand() * 0.6);
  }

  // linia drzew na horyzoncie
  for (const side of [-1, 1]) {
    for (let s = from; s < s1; s += 7) {
      if (urbanWeight(track, s) > 0.2 || Math.abs(s - sea.s) < sea.halfLength + 60) continue;
      if (forestWeight(s, side) <= 0.4 && hash2(Math.floor(s / 90), side + 13) >= 0.45) continue;
      const conifer = hash2(Math.floor(s / 160), side + 29) < 0.45;
      for (let i = 0; i < 2; i++) {
        const ss = s + rand() * 7;
        const l = side * (42 + i * 8 + rand() * 7);
        if (ss >= s1 || !free(ss, l) || fieldTile(track, ss, l) === TILE.SAND) continue;
        const roll = rand();
        const m = conifer ? (roll < 0.6 ? "spruce_a" : roll < 0.85 ? "pine_a" : "birch_a") : roll < 0.65 ? "oak_a" : roll < 0.85 ? "birch_a" : "spruce_a";
        put(m, ss, l, 0.9 + rand() * 0.5);
      }
    }
  }
  return out;
}
