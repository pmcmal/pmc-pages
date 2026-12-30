// Tekstury rysowane w kodzie (bez plikow): jeden atlas z kafelkami rysowanymi w 32x32,
// potem gladko powiekszonymi 2x (1024x1024, filtr liniowy + mipmapy) oraz tablice z napisami.
// Szum jest slaby i miekki - ma dawac delikatna faktura, nie widoczne "pikselki". Atlas = jeden material i jeden
// draw call na caly kawalek swiata, a kazdy kafelek ma "charakter" (cegla, eternit,
// bruzdy pola, lata na asfalcie...). Kafelki z alfa (siatka, sztachety, trzciny)
// sa wycinane przez alphaTest.
import * as THREE from "three";

/** Rozmiar atlasu w pikselach tekstury (po powiekszeniu 2x z rysunku 512x512). */
export const ATLAS_SIZE = 1024;
export const ATLAS_CELLS = 16;
const CELL = 32;
/** Rozmiar rysunku kafelkow przed powiekszeniem. */
const DRAW_SIZE = 512;
const UP = ATLAS_SIZE / DRAW_SIZE;

/** Numery kafelkow (wiersz*16 + kolumna). */
export const TILE = {
  WHITE: 0, ASPHALT_A: 1, ASPHALT_B: 2, GRAVEL: 3, DIRT: 4, SHOULDER: 5, VERGE: 6, GRASS: 7,
  TUFTS: 8, MEADOW: 9, WHEAT: 10, PLOWED: 11, RAPE: 12, POTATO: 13, SOIL: 14, SAND: 15,
  PAVEMENT: 16, CURB: 17, COBBLE: 18, HEDGE: 19, WATER: 20, GRASS2: 21, STUBBLE: 22, CONCRETE: 23,
  BRICK: 24, PLASTER: 25, PLANKS: 26, STONE: 27, CORRUG: 28, ROOFTILE: 29, PANEL: 30, ROOF_FLAT: 31,
  WIN_DARK: 32, WIN_LIT: 33, WIN_CURT: 34, DOOR: 35, SHOPWIN: 36, GATE: 37, CHURCHWIN: 38, BARNDOOR: 39,
  HAY: 40, BALE: 41, MESH: 42, PALING: 43, REED: 44, SUNFLOWER: 45, FLOWER_A: 46, FLOWER_B: 47,
  TALLGRASS: 48, WHEAT_CARD: 49, LEAF: 50, NEEDLE: 51, BARK: 52, BIRCH: 53, STRIPE_R: 54, STRIPE_B: 55,
  COW: 56, ZEBRA: 57, GREENHOUSE: 58, RAPE_CARD: 59,
  SIGN_WARN: 60, SIGN_SPEED: 61, SIGN_STOP: 62, SIGN_PARK: 63,
  SAIL: 64, CARGLASS: 65, LAUNDRY: 66, TARP: 67,
} as const;

/** Napisy w atlasie (kazdy 4x2 komorki = 128x64 px), wylacznie wymyslone nazwy. */
export const SIGN_TEXTS = [
  { text: "SKLEP SPOŻYWCZY", bg: "#c8372d", fg: "#fff6d8" },
  { text: "KIOSK", bg: "#e0a526", fg: "#2a1a08" },
  { text: "WARZYWNIAK", bg: "#2f7d3a", fg: "#f4f0d0" },
  { text: "STACJA PALIW", bg: "#1d4f8c", fg: "#ffe14a" },
  { text: "APTEKA", bg: "#f2f2ea", fg: "#1f7a3a" },
  { text: "PIEKARNIA", bg: "#8a5a2c", fg: "#fbe9c0" },
  { text: "MIĘSNY", bg: "#a02a2a", fg: "#ffffff" },
  { text: "BAR U JANKA", bg: "#2a2a35", fg: "#ffcf40" },
  { text: "FRYZJER", bg: "#6b3a7a", fg: "#ffffff" },
  { text: "GOSPODA", bg: "#4a2d1a", fg: "#f3d9a0" },
  { text: "TANIE OPONY\nWYMIANA OD RĘKI", bg: "#222222", fg: "#ffd21f" },
  { text: "MLEKO ZE WSI\nprosto od krowy", bg: "#e8f0f6", fg: "#1c4f8c" },
  { text: "ZŁOTY KOTLET\nbar przy trasie", bg: "#b8421d", fg: "#fff0c0" },
  { text: "DACHY - REMONTY\npan Zdzisław", bg: "#2f5d3a", fg: "#f6f0d0" },
  { text: "LODY DOMOWE", bg: "#f6c6d8", fg: "#8a1f4a" },
  { text: "PKS", bg: "#1f6e43", fg: "#ffffff" },
] as const;

export const SIGN_SLOT = {
  GROCERY: 0, KIOSK: 1, VEG: 2, PETROL: 3, PHARMACY: 4, BAKERY: 5, BUTCHER: 6, BAR: 7, HAIR: 8, INN: 9,
  AD_TYRES: 10, AD_MILK: 11, AD_CUTLET: 12, AD_ROOF: 13, AD_ICE: 14, PKS: 15,
} as const;

/** Numer kafelka dla slotu napisu: 4 sloty w wierszu, kazdy 4x2 komorki, od wiersza 8. */
export const signTileId = (slot: number) => (8 + 2 * Math.floor(slot / 4)) * ATLAS_CELLS + (slot % 4) * 4;

/** Prostokat kafelka w komorkach atlasu (napisy sa 4x2, reszta 1x1). */
export function tileRect(id: number): { col: number; row: number; w: number; h: number } {
  const col = id % ATLAS_CELLS;
  const row = Math.floor(id / ATLAS_CELLS);
  return row >= 8 ? { col, row, w: 4, h: 2 } : { col, row, w: 1, h: 1 };
}

// ---------------------------------------------------------------- rysowanie pikseli

type Color = number;
const r8 = (c: Color) => (c >> 16) & 255;
const g8 = (c: Color) => (c >> 8) & 255;
const b8 = (c: Color) => c & 255;
const mix = (a: Color, b: Color, t: number): Color =>
  (Math.round(r8(a) + (r8(b) - r8(a)) * t) << 16) | (Math.round(g8(a) + (g8(b) - g8(a)) * t) << 8) | Math.round(b8(a) + (b8(b) - b8(a)) * t);
const shade = (c: Color, f: number): Color =>
  (Math.min(255, Math.round(r8(c) * f)) << 16) | (Math.min(255, Math.round(g8(c) * f)) << 8) | Math.min(255, Math.round(b8(c) * f));

interface Pen {
  set(x: number, y: number, c: Color, a?: number): void;
  rect(x: number, y: number, w: number, h: number, c: Color, a?: number): void;
  /** Jak rect, ale miesza z tym, co juz narysowane (a = krycie 0..255), zamiast ustawiac alfe. */
  blend(x: number, y: number, w: number, h: number, c: Color, a: number): void;
  fill(c: Color): void;
  noise(amount: number): void;
  speck(c: Color, n: number, size?: number): void;
  line(x0: number, y0: number, x1: number, y1: number, c: Color): void;
  /** Przezroczyste tlo, ale z kolorem (bez ciemnej obwodki w mipmapach). */
  clear(c: Color): void;
  rnd(): number;
}

function paintAtlas(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = DRAW_SIZE;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(DRAW_SIZE, DRAW_SIZE);
  const data = img.data;
  let seed = 987654321;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  const tile = (id: number, fn: (p: Pen) => void) => {
    const ox = (id % ATLAS_CELLS) * CELL;
    const oy = Math.floor(id / ATLAS_CELLS) * CELL;
    const put = (x: number, y: number, c: Color, a = 255) => {
      x = ((x % CELL) + CELL) % CELL;
      y = ((y % CELL) + CELL) % CELL;
      const k = ((oy + y) * DRAW_SIZE + ox + x) * 4;
      data[k] = r8(c);
      data[k + 1] = g8(c);
      data[k + 2] = b8(c);
      data[k + 3] = a;
    };
    const pen: Pen = {
      set: put,
      rect: (x, y, w, h, c, a = 255) => {
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(x + i, y + j, c, a);
      },
      blend: (x, y, w, h, c, a) => {
        for (let j = 0; j < h; j++) {
          for (let i = 0; i < w; i++) {
            const xx = (((x + i) % CELL) + CELL) % CELL;
            const yy = (((y + j) % CELL) + CELL) % CELL;
            const k = ((oy + yy) * DRAW_SIZE + ox + xx) * 4;
            if (data[k + 3] === 0) {
              put(xx, yy, c);
              continue;
            }
            const t = a / 255;
            data[k] = data[k] + (r8(c) - data[k]) * t;
            data[k + 1] = data[k + 1] + (g8(c) - data[k + 1]) * t;
            data[k + 2] = data[k + 2] + (b8(c) - data[k + 2]) * t;
          }
        }
      },
      fill: (c) => pen.rect(0, 0, CELL, CELL, c),
      noise: (amount0) => {
        const amount = amount0 * 0.4; // slaby szum: faktura bez ziarnistosci
        for (let y = 0; y < CELL; y++) {
          for (let x = 0; x < CELL; x++) {
            const k = ((oy + y) * DRAW_SIZE + ox + x) * 4;
            const f = 1 + (rnd() - 0.5) * amount;
            data[k] = Math.min(255, data[k] * f);
            data[k + 1] = Math.min(255, data[k + 1] * f);
            data[k + 2] = Math.min(255, data[k + 2] * f);
          }
        }
      },
      speck: (c, n, size = 1) => {
        for (let i = 0; i < Math.ceil(n * 0.45); i++) pen.blend(Math.floor(rnd() * CELL), Math.floor(rnd() * CELL), size, size, c, 150);
      },
      line: (x0, y0, x1, y1, c) => {
        const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
        for (let i = 0; i <= n; i++) put(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), c);
      },
      clear: (c) => pen.rect(0, 0, CELL, CELL, c, 0),
      rnd,
    };
    fn(pen);
  };

  const T = TILE;
  // ---- drogi
  const crack = (p: Pen, c: Color) => {
    let x = Math.floor(p.rnd() * 32);
    let y = Math.floor(p.rnd() * 32);
    const n = 8 + Math.floor(p.rnd() * 12);
    for (let i = 0; i < n; i++) {
      p.set(x, y, c);
      x += p.rnd() < 0.5 ? 1 : p.rnd() < 0.5 ? 0 : -1;
      y += p.rnd() < 0.7 ? 1 : 0;
    }
  };
  // Asfalt: czysta, ciemna nawierzchnia z delikatnymi koleinami, jasne linie krawedzi
  // i slaba przerywana linia srodkowa (kafelek obejmuje cala szerokosc jezdni).
  const asphalt = (p: Pen, base: number, rut: number) => {
    p.fill(base);
    p.blend(7, 0, 6, 32, rut, 120);
    p.blend(19, 0, 6, 32, rut, 120);
    p.noise(0.1);
    p.blend(2, 0, 2, 32, 0xe6e2d2, 215);
    p.blend(28, 0, 2, 32, 0xe6e2d2, 215);
    p.blend(15, 2, 2, 12, 0xcfcab8, 110);
    p.blend(15, 18, 2, 12, 0xcfcab8, 110);
  };
  tile(T.ASPHALT_A, (p) => asphalt(p, 0x5b5d63, 0x52545a));
  tile(T.ASPHALT_B, (p) => asphalt(p, 0x606268, 0x56585e));
  // Szuter i ziemia: gladko podbarwione powierzchnie z jasnym srodkiem i ciemniejszymi koleinami.
  tile(T.GRAVEL, (p) => {
    p.fill(0xb8aa86);
    p.blend(7, 0, 6, 32, 0xa89a78, 140);
    p.blend(19, 0, 6, 32, 0xa89a78, 140);
    p.noise(0.14);
    p.speck(0xd2c6a4, 18);
    p.blend(0, 0, 2, 32, 0x9a8e6c, 110);
    p.blend(30, 0, 2, 32, 0x9a8e6c, 110);
  });
  tile(T.DIRT, (p) => {
    p.fill(0x8c6a46);
    p.blend(6, 0, 6, 32, 0x7a5a3a, 150);
    p.blend(20, 0, 6, 32, 0x7a5a3a, 150);
    p.noise(0.16);
    p.speck(0xa4825a, 12);
    p.blend(9, 20, 3, 2, 0x7ba0b8, 130); // kaluza
    p.blend(21, 6, 3, 2, 0x7ba0b8, 130);
    p.blend(0, 0, 2, 32, 0x6a4e32, 100);
    p.blend(30, 0, 2, 32, 0x6a4e32, 100);
  });
  tile(T.SHOULDER, (p) => {
    p.fill(0x8f8566);
    p.noise(0.24);
    p.speck(0xb8ae90, 30);
    p.speck(0x5e5642, 26);
    p.speck(0x4f7a2f, 10); // chwasty
  });
  tile(T.VERGE, (p) => {
    p.fill(0x477a2e);
    p.noise(0.2);
    for (let i = 0; i < 18; i++) {
      const x = Math.floor(p.rnd() * 32);
      const y = Math.floor(p.rnd() * 29);
      p.rect(x, y, 1, 3, p.rnd() < 0.5 ? 0x2f5e20 : 0x6aa044);
    }
    p.speck(0x7a6a3a, 8);
  });
  tile(T.GRASS, (p) => {
    p.fill(0x5b9b3c);
    p.noise(0.16);
    p.speck(0x4c8530, 40, 2);
    p.speck(0x73b04a, 30);
  });
  tile(T.GRASS2, (p) => {
    p.fill(0x63a040);
    p.noise(0.14);
    p.speck(0x528a34, 36, 2);
    p.speck(0x80b850, 24);
    p.speck(0x8a9a3c, 8, 2);
  });
  tile(T.TUFTS, (p) => {
    p.fill(0x57953a);
    p.noise(0.14);
    for (let i = 0; i < 26; i++) {
      const x = Math.floor(p.rnd() * 32);
      const y = Math.floor(p.rnd() * 29);
      const c = p.rnd() < 0.5 ? 0x7cc050 : 0x2f6a24;
      p.rect(x, y + 2, 1, 1, c);
      p.rect(x - 1, y, 1, 2, c);
      p.rect(x + 1, y, 1, 2, c);
    }
  });
  tile(T.MEADOW, (p) => {
    p.fill(0x5fa03c);
    p.noise(0.16);
    p.speck(0x4c8530, 30, 2);
    for (const c of [0xf6e04a, 0xffffff, 0xe86a8a, 0x7a9af0, 0xf6e04a]) p.speck(c, 7, 2);
  });
  tile(T.WHEAT, (p) => {
    p.fill(0xc8aa48);
    for (let x = 0; x < 32; x += 8) {
      p.rect(x, 0, 2, 32, 0x9c8230); // rzedy
      p.rect(x + 2, 0, 1, 32, 0xb89a3a);
      p.rect(x + 5, 0, 2, 32, 0xdcc060);
    }
    p.noise(0.2);
    p.speck(0xeed880, 30);
    p.speck(0x8a7228, 20);
  });
  tile(T.STUBBLE, (p) => {
    p.fill(0xcdb464);
    for (let x = 0; x < 32; x += 4) p.rect(x, 0, 1, 32, 0xb69a4c);
    p.noise(0.22);
    p.speck(0xe6d088, 24);
  });
  tile(T.PLOWED, (p) => {
    for (let x = 0; x < 32; x += 8) {
      p.rect(x, 0, 3, 32, 0x7a5532);
      p.rect(x + 3, 0, 2, 32, 0x5a3c22);
      p.rect(x + 5, 0, 3, 32, 0x44301b);
    }
    p.noise(0.26);
    p.speck(0x9a7248, 22);
  });
  tile(T.RAPE, (p) => {
    p.fill(0xe8d020);
    p.noise(0.2);
    for (let x = 0; x < 32; x += 8) p.rect(x + 3, 0, 1, 32, 0x7aa028);
    p.speck(0xf8ec5a, 40, 2);
    p.speck(0xc0a810, 20);
  });
  tile(T.POTATO, (p) => {
    p.fill(0x5a3d25);
    for (let x = 0; x < 32; x += 8) {
      p.rect(x + 2, 0, 4, 32, 0x7a5632);
      for (let y = 0; y < 32; y += 6) p.rect(x + 3, y, 2, 3, p.rnd() < 0.5 ? 0x4a8a2e : 0x5fa23c);
    }
    p.noise(0.2);
  });
  tile(T.SOIL, (p) => {
    p.fill(0x5c4028);
    p.noise(0.3);
    p.speck(0x7a5a38, 30);
    p.speck(0x3e2a18, 24);
  });
  tile(T.SAND, (p) => {
    p.fill(0xe0cc92);
    p.noise(0.12);
    p.speck(0xf0dfa8, 40);
    p.speck(0xc4ae74, 36);
    for (let i = 0; i < 4; i++) p.rect(Math.floor(p.rnd() * 24), Math.floor(p.rnd() * 32), 8, 1, 0xcdb67c);
  });
  tile(T.PAVEMENT, (p) => {
    p.fill(0xb8b6ae);
    for (let i = 0; i < 32; i += 16) {
      p.rect(i, 0, 1, 32, 0x8a887f);
      p.rect(0, i, 32, 1, 0x8a887f);
    }
    p.noise(0.14);
    p.speck(0x9a988f, 16);
  });
  tile(T.CURB, (p) => {
    p.fill(0xc8c5ba);
    p.rect(0, 0, 32, 2, 0x8a887f);
    p.rect(0, 30, 32, 2, 0x9a978c);
    for (let x = 0; x < 32; x += 16) p.rect(x, 0, 1, 32, 0x8a887f);
    p.noise(0.1);
  });
  tile(T.COBBLE, (p) => {
    p.fill(0x7e7a70);
    for (let y = 0; y < 32; y += 8) {
      for (let x = (y / 8) % 2 ? 4 : 0; x < 36; x += 8) p.rect(x, y, 7, 7, p.rnd() < 0.5 ? 0xa8a090 : 0xb4ac9c);
    }
    p.noise(0.12);
  });
  tile(T.HEDGE, (p) => {
    p.fill(0x2f6428);
    p.noise(0.3);
    p.speck(0x4c8a38, 50, 2);
    p.speck(0x1f4a1c, 40, 2);
  });
  tile(T.WATER, (p) => {
    p.fill(0xd2e8f4);
    for (let i = 0; i < 12; i++) p.rect(Math.floor(p.rnd() * 28), Math.floor(p.rnd() * 32), 3 + Math.floor(p.rnd() * 3), 1, 0xffffff);
    for (let i = 0; i < 10; i++) p.rect(Math.floor(p.rnd() * 28), Math.floor(p.rnd() * 32), 4, 1, 0xa8cde0);
  });
  tile(T.CONCRETE, (p) => {
    p.fill(0x9a9890);
    p.noise(0.2);
    p.speck(0x7a786f, 20);
    p.rect(0, 15, 32, 1, 0x82807a);
  });
  // ---- sciany i dachy (jasne, zeby kolor wierzcholkow je barwil)
  tile(T.BRICK, (p) => {
    p.fill(0xc9c0a8);
    for (let y = 0; y < 32; y += 4) {
      const off = (y / 4) % 2 ? 4 : 0;
      for (let x = -8; x < 32; x += 8) {
        const c = p.rnd() < 0.5 ? 0x9a4a36 : 0xa85840;
        p.rect(x + off, y, 7, 3, p.rnd() < 0.2 ? shade(c, 0.8) : c);
      }
    }
    p.noise(0.1);
  });
  tile(T.PLASTER, (p) => {
    p.fill(0xf2eee2);
    p.noise(0.1);
    p.speck(0xdcd6c6, 18, 2);
    p.rect(0, 29, 32, 3, 0xdcd4c0); // cokol
    p.speck(0xc8c0ac, 8);
  });
  tile(T.PLANKS, (p) => {
    for (let x = 0; x < 32; x += 4) {
      p.rect(x, 0, 3, 32, shade(0xd8c0a0, 0.86 + p.rnd() * 0.22));
      p.rect(x + 3, 0, 1, 32, 0x7a6048);
    }
    for (let i = 0; i < 6; i++) p.rect(Math.floor(p.rnd() * 8) * 4 + 1, Math.floor(p.rnd() * 32), 1, 2, 0x8a6e50);
  });
  tile(T.STONE, (p) => {
    p.fill(0xa8a498);
    for (let y = 0; y < 32; y += 8) {
      let x = (y * 3) % 8;
      while (x < 32) {
        const w = 6 + Math.floor(p.rnd() * 5);
        p.rect(x, y, w, 7, shade(0xc8c4b8, 0.8 + p.rnd() * 0.3));
        x += w + 1;
      }
    }
    p.noise(0.12);
  });
  tile(T.CORRUG, (p) => {
    for (let x = 0; x < 32; x += 4) {
      p.rect(x, 0, 1, 32, 0xe6e6e6);
      p.rect(x + 1, 0, 2, 32, 0xc4c4c4);
      p.rect(x + 3, 0, 1, 32, 0x9a9a9a);
    }
    p.noise(0.12);
    p.speck(0xa8844a, 8); // rdza
    p.rect(0, 15, 32, 1, 0xb0b0b0);
  });
  tile(T.ROOFTILE, (p) => {
    p.fill(0xd8d8d8);
    for (let y = 0; y < 32; y += 6) {
      const off = (y / 6) % 2 ? 4 : 0;
      p.rect(0, y + 4, 32, 2, 0x9a9a9a);
      for (let x = off; x < 32 + off; x += 8) p.rect(x, y, 1, 4, 0xa8a8a8);
    }
    p.noise(0.16);
    p.speck(0x7a8a5a, 5);
  });
  tile(T.PANEL, (p) => {
    p.fill(0xd6d2c6);
    p.noise(0.1);
    p.rect(0, 0, 32, 1, 0xa8a496);
    p.rect(0, 0, 1, 32, 0xa8a496);
    p.rect(16, 0, 1, 32, 0xc0bcae);
    p.speck(0xbab6a8, 14, 2);
  });
  tile(T.ROOF_FLAT, (p) => {
    p.fill(0x6a6a6c);
    p.noise(0.2);
    p.rect(0, 15, 32, 1, 0x58585a);
    p.speck(0x84848a, 18);
  });
  // ---- okna, drzwi
  const frame = (p: Pen, c: Color) => {
    p.rect(0, 0, 32, 2, c);
    p.rect(0, 30, 32, 2, c);
    p.rect(0, 0, 2, 32, c);
    p.rect(30, 0, 2, 32, c);
    p.rect(15, 0, 2, 32, c);
    p.rect(0, 15, 32, 2, c);
  };
  tile(T.WIN_DARK, (p) => {
    p.fill(0x587f9c);
    for (let i = 0; i < 12; i++) p.line(2 + i, 14, 14 + i, 2, 0x86aec4);
    frame(p, 0xeeeee6);
    p.rect(0, 30, 32, 2, 0xbdbdb0);
  });
  tile(T.WIN_LIT, (p) => {
    p.fill(0xffd870);
    p.rect(2, 2, 13, 13, 0xffe898);
    frame(p, 0xeeeee6);
  });
  tile(T.WIN_CURT, (p) => {
    p.fill(0x7a9cb0);
    p.rect(2, 2, 5, 28, 0xf0e6c8);
    p.rect(25, 2, 5, 28, 0xf0e6c8);
    p.rect(7, 2, 1, 28, 0xd8ccaa);
    p.rect(24, 2, 1, 28, 0xd8ccaa);
    frame(p, 0xeeeee6);
  });
  tile(T.DOOR, (p) => {
    p.fill(0x6a4528);
    p.noise(0.16);
    p.rect(4, 4, 10, 10, 0x56361e);
    p.rect(18, 4, 10, 10, 0x56361e);
    p.rect(4, 18, 10, 10, 0x56361e);
    p.rect(18, 18, 10, 10, 0x56361e);
    p.rect(14, 15, 3, 3, 0xd8b848);
    frame(p, 0x3e2a18);
  });
  tile(T.SHOPWIN, (p) => {
    p.fill(0x8cb4cc);
    for (let i = 0; i < 6; i++) p.rect(3 + i * 5, 18, 4, 7 + (i % 3), [0xd8503a, 0xe0b030, 0x4a8a3a, 0xc8c8d0, 0xb04a8a, 0x3a6ab0][i]);
    p.rect(0, 26, 32, 3, 0x5a5048);
    p.rect(0, 0, 32, 2, 0x4a4038);
    p.rect(0, 0, 2, 32, 0x4a4038);
    p.rect(30, 0, 2, 32, 0x4a4038);
    for (let i = 0; i < 10; i++) p.line(3 + i, 12, 12 + i, 3, 0xb4d4e4);
  });
  tile(T.GATE, (p) => {
    p.fill(0x8d949c);
    for (let y = 0; y < 32; y += 4) p.rect(0, y, 32, 1, 0x6a7078);
    p.noise(0.1);
    p.rect(0, 0, 32, 2, 0x4a4f55);
  });
  tile(T.CHURCHWIN, (p) => {
    p.fill(0x3a5a96);
    p.rect(0, 0, 32, 8, 0x2a2a30);
    p.rect(6, 4, 20, 6, 0x3a5a96);
    p.rect(8, 2, 16, 2, 0x3a5a96);
    p.rect(12, 0, 8, 2, 0x3a5a96);
    p.rect(15, 0, 2, 32, 0xe8e0c8);
    p.rect(0, 14, 32, 2, 0xe8e0c8);
    p.speck(0xd8c060, 8);
    p.rect(0, 0, 32, 1, 0xe8e0c8);
  });
  tile(T.BARNDOOR, (p) => {
    for (let x = 0; x < 32; x += 4) {
      p.rect(x, 0, 3, 32, shade(0xd8c0a0, 0.86 + p.rnd() * 0.2));
      p.rect(x + 3, 0, 1, 32, 0x6a5038);
    }
    p.line(1, 1, 30, 30, 0x6a5038);
    p.line(30, 1, 1, 30, 0x6a5038);
    p.rect(0, 0, 32, 2, 0x5a4430);
    p.rect(0, 30, 32, 2, 0x5a4430);
    p.rect(15, 0, 2, 32, 0x5a4430);
  });
  // ---- slama, belki, sprite'y z alfa
  tile(T.HAY, (p) => {
    p.fill(0xd8bc58);
    for (let i = 0; i < 40; i++) {
      const x = Math.floor(p.rnd() * 30);
      const y = Math.floor(p.rnd() * 30);
      p.line(x, y, x + 2, y + 2, p.rnd() < 0.5 ? 0xb89a38 : 0xeed480);
    }
    p.noise(0.1);
  });
  tile(T.BALE, (p) => {
    p.fill(0xe8ecee);
    for (let y = 3; y < 32; y += 6) p.rect(0, y, 32, 1, 0xb4c4cc);
    p.noise(0.08);
    p.speck(0xc8d4da, 14);
  });
  tile(T.MESH, (p) => {
    p.clear(0x808890);
    for (let i = -32; i < 64; i += 4) {
      p.line(i, 0, i + 32, 32, 0x9aa2aa);
      p.line(i + 32, 0, i, 32, 0x9aa2aa);
    }
    p.rect(0, 0, 32, 1, 0x7a8288);
    p.rect(0, 31, 32, 1, 0x7a8288);
  });
  tile(T.PALING, (p) => {
    p.clear(0xe6d6ac);
    for (let x = 0; x < 32; x += 4) {
      p.rect(x, 8, 3, 22, shade(0xece0bc, 0.9 + p.rnd() * 0.15));
      p.rect(x + 1, 6, 1, 2, 0xece0bc); // szpic
    }
    p.rect(0, 12, 32, 2, 0xb8a47a);
    p.rect(0, 24, 32, 2, 0xb8a47a);
  });
  tile(T.REED, (p) => {
    p.clear(0x5a7a30);
    for (let i = 0; i < 9; i++) {
      const x = 2 + i * 3 + Math.floor(p.rnd() * 2);
      const h = 18 + Math.floor(p.rnd() * 13);
      p.rect(x, 32 - h, 1, h, p.rnd() < 0.5 ? 0x6a8a30 : 0x8a9a40);
      if (p.rnd() < 0.5) p.rect(x - 1, 32 - h, 3, 4, 0x6a4a2a);
    }
  });
  tile(T.SUNFLOWER, (p) => {
    p.clear(0x5a8a30);
    for (const x of [8, 22]) {
      p.rect(x, 12, 2, 20, 0x4f7a2a);
      p.rect(x - 3, 20, 3, 2, 0x4f7a2a);
      p.rect(x + 2, 24, 3, 2, 0x4f7a2a);
      p.rect(x - 4, 3, 10, 10, 0xf4c820);
      p.rect(x - 2, 5, 6, 6, 0x5a3a18);
      p.rect(x - 1, 6, 4, 4, 0x3e2810);
    }
  });
  const flowers = (id: number, a: Color, b: Color) =>
    tile(id, (p) => {
      p.clear(0x4f8a30);
      for (let i = 0; i < 10; i++) {
        const x = 1 + i * 3;
        const h = 8 + Math.floor(p.rnd() * 16);
        p.rect(x, 32 - h, 1, h, 0x4f8a30);
        p.rect(x - 1, 31 - h, 3, 3, i % 2 ? a : b);
      }
    });
  flowers(T.FLOWER_A, 0xe03a3a, 0xf6f0e0);
  flowers(T.FLOWER_B, 0x5a7af0, 0xf6e04a);
  tile(T.TALLGRASS, (p) => {
    p.clear(0x4f8a30);
    for (let i = 0; i < 12; i++) {
      const x = 1 + i * 2 + Math.floor(p.rnd() * 2);
      const h = 10 + Math.floor(p.rnd() * 20);
      p.rect(x, 32 - h, 1, h, p.rnd() < 0.5 ? 0x4f8a30 : 0x78b04a);
    }
  });
  tile(T.WHEAT_CARD, (p) => {
    p.clear(0xb89a3a);
    for (let i = 0; i < 11; i++) {
      const x = 1 + i * 3;
      const h = 20 + Math.floor(p.rnd() * 10);
      p.rect(x, 32 - h, 1, h, 0xa08a38);
      p.rect(x - 1, 32 - h, 3, 6, 0xe0c660);
    }
  });
  tile(T.RAPE_CARD, (p) => {
    p.clear(0x7aa028);
    for (let i = 0; i < 11; i++) {
      const x = 1 + i * 3;
      const h = 18 + Math.floor(p.rnd() * 12);
      p.rect(x, 32 - h, 1, h, 0x6a9a28);
      p.rect(x - 1, 32 - h, 3, 7, 0xf0dc20);
    }
  });
  // ---- liscie, kora
  tile(T.LEAF, (p) => {
    p.fill(0xd8d8d8);
    p.noise(0.34);
    p.speck(0xffffff, 40, 2);
    p.speck(0x9a9a9a, 40, 2);
  });
  tile(T.NEEDLE, (p) => {
    p.fill(0xcfcfcf);
    for (let y = 0; y < 32; y += 4) p.rect(0, y, 32, 1, 0x9a9a9a);
    p.noise(0.3);
    p.speck(0xffffff, 30);
  });
  tile(T.BARK, (p) => {
    p.fill(0xb8b8b8);
    for (let x = 0; x < 32; x += 3) p.rect(x, 0, 1, 32, shade(0x8a8a8a, 0.8 + p.rnd() * 0.4));
    p.noise(0.2);
  });
  tile(T.BIRCH, (p) => {
    p.fill(0xf0eee4);
    for (let i = 0; i < 9; i++) p.rect(Math.floor(p.rnd() * 28), Math.floor(p.rnd() * 30), 3 + Math.floor(p.rnd() * 3), 1 + Math.floor(p.rnd() * 2), 0x2a2a2a);
    p.noise(0.08);
  });
  const stripe = (id: number, c: Color) =>
    tile(id, (p) => {
      for (let x = 0; x < 32; x += 8) {
        p.rect(x, 0, 4, 32, 0xf4f0e4);
        p.rect(x + 4, 0, 4, 32, c);
      }
      p.noise(0.06);
    });
  stripe(T.STRIPE_R, 0xd8402e);
  stripe(T.STRIPE_B, 0x2e64c0);
  tile(T.COW, (p) => {
    p.fill(0xf2f0ea);
    for (let i = 0; i < 5; i++) p.rect(Math.floor(p.rnd() * 24), Math.floor(p.rnd() * 26), 5 + Math.floor(p.rnd() * 7), 4 + Math.floor(p.rnd() * 6), 0x24221f);
    p.noise(0.06);
  });
  tile(T.ZEBRA, (p) => {
    p.clear(0xe8e8e0);
    for (let x = 0; x < 32; x += 8) p.rect(x, 0, 5, 32, 0xece8dc);
  });
  tile(T.GREENHOUSE, (p) => {
    p.fill(0xe2f0ea);
    p.noise(0.08);
    for (let x = 0; x < 32; x += 8) p.rect(x, 0, 1, 32, 0xa8bcb2); // zebra tunelu
    p.speck(0x6aa050, 36, 2);
    p.speck(0xd8503a, 6);
  });
  // ---- znaki drogowe (alfa)
  tile(T.SIGN_WARN, (p) => {
    p.clear(0xd02020);
    for (let y = 0; y < 28; y++) {
      const half = Math.floor((y / 28) * 15);
      for (let x = 16 - half; x <= 16 + half; x++) p.set(x, 3 + y, 0xd02020);
    }
    for (let y = 5; y < 25; y++) {
      const half = Math.floor((y / 28) * 15) - 3;
      for (let x = 16 - half; x <= 16 + half; x++) if (half > 0) p.set(x, 3 + y, 0xf6f2e0);
    }
    p.rect(15, 12, 3, 8, 0x1a1a1a);
    p.rect(15, 22, 3, 2, 0x1a1a1a);
  });
  tile(T.SIGN_SPEED, (p) => {
    p.clear(0xd02020);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const d = Math.hypot(x - 15.5, y - 15.5);
        if (d < 15.5) p.set(x, y, d < 11 ? 0xf6f2e0 : 0xd02020);
      }
    }
    p.rect(9, 11, 5, 10, 0x1a1a1a); // "30"
    p.rect(11, 14, 3, 1, 0xf6f2e0);
    p.rect(17, 11, 6, 10, 0x1a1a1a);
    p.rect(19, 13, 2, 6, 0xf6f2e0);
  });
  tile(T.SIGN_STOP, (p) => {
    p.clear(0xd02020);
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const dx = Math.abs(x - 15.5);
        const dy = Math.abs(y - 15.5);
        if (dx + dy < 23 && dx < 15.5 && dy < 15.5) p.set(x, y, dx + dy < 20 && dx < 13 && dy < 13 ? 0xd02020 : 0xf6f2e0);
      }
    }
    for (const [x, y, w, h] of [[7, 11, 18, 2], [7, 15, 18, 2], [7, 19, 18, 2]] as const) p.rect(x, y, w, h, 0xf6f2e0);
  });
  tile(T.SIGN_PARK, (p) => {
    p.fill(0x1f4fa0);
    p.rect(2, 2, 28, 28, 0xf6f2e0);
    p.rect(4, 4, 24, 24, 0x1f4fa0);
    p.rect(11, 8, 4, 16, 0xf6f2e0);
    p.rect(11, 8, 9, 4, 0xf6f2e0);
    p.rect(11, 14, 9, 3, 0xf6f2e0);
    p.rect(18, 9, 3, 7, 0xf6f2e0);
  });
  tile(T.SAIL, (p) => {
    p.fill(0xf4f0e4);
    p.rect(0, 10, 32, 1, 0xd0ccc0);
    p.rect(0, 21, 32, 1, 0xd0ccc0);
    p.noise(0.05);
  });
  tile(T.CARGLASS, (p) => {
    p.fill(0x3a4a5c);
    for (let i = 0; i < 10; i++) p.line(2 + i, 18, 14 + i, 4, 0x6a82a0);
    p.rect(0, 0, 32, 2, 0x20262e);
    p.rect(0, 30, 32, 2, 0x20262e);
  });
  tile(T.LAUNDRY, (p) => {
    p.fill(0xf0f0f0);
    for (let x = 0; x < 32; x += 8) p.rect(x, 0, 1, 32, 0xc8c8c8);
    p.noise(0.1);
  });
  tile(T.TARP, (p) => {
    p.fill(0x3a6aa8);
    p.noise(0.14);
    p.rect(0, 15, 32, 1, 0x2a508a);
    p.rect(15, 0, 1, 32, 0x2a508a);
  });
  // biala komorka 0: solidny kolor z wierzcholkow
  tile(T.WHITE, (p) => p.fill(0xffffff));

  ctx.putImageData(img, 0, 0);

  // Gladkie powiekszenie 2x: miekkie przejscia zamiast ostrych pikseli (filtr dwuliniowy canvasa).
  const big = document.createElement("canvas");
  big.width = big.height = ATLAS_SIZE;
  const bctx = big.getContext("2d")!;
  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = "high";
  bctx.drawImage(canvas, 0, 0, ATLAS_SIZE, ATLAS_SIZE);
  // napisy rysujemy juz na duzym canvasie (wspolrzedne w jednostkach 512, skala UP): ostry tekst
  bctx.scale(UP, UP);
  return paintSigns(big, bctx);
}

function paintSigns(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): HTMLCanvasElement {
  // ---- napisy: tla i tekst
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  SIGN_TEXTS.forEach((sg, k) => {
    const id = signTileId(k);
    const x0 = (id % ATLAS_CELLS) * CELL;
    const y0 = Math.floor(id / ATLAS_CELLS) * CELL;
    ctx.fillStyle = sg.fg;
    ctx.fillRect(x0, y0, 128, 64);
    ctx.fillStyle = sg.bg;
    ctx.fillRect(x0 + 3, y0 + 3, 122, 58);
    ctx.fillStyle = sg.fg;
    const lines = sg.text.split("\n");
    let size = lines.length > 1 ? 15 : 22;
    ctx.font = `bold ${size}px sans-serif`;
    while (lines.some((ln) => ctx.measureText(ln).width > 116) && size > 8) {
      size -= 1;
      ctx.font = `bold ${size}px sans-serif`;
    }
    lines.forEach((ln, i) => ctx.fillText(ln, x0 + 64, y0 + 32 + (i - (lines.length - 1) / 2) * (size + 3)));
  });
  return canvas;
}

/** Atlas z filtrem liniowym i mipmapami: gladko z bliska, bez migotania z daleka. */
export function atlasTexture(): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(paintAtlas());
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4; // droga ogladana pod malym katem nie rozmywa sie w dali
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; // zawijanie robi shader (fract)
  return tex;
}

// ---------------------------------------------------------------- tablice z napisami

const make = (w: number, h: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext("2d")! };
};

export interface SignStyle {
  bg: string;
  fg: string;
  border?: string;
}

/** Tablica: duzy napis i opcjonalny maly podpis. Proporcje 2:1 (128x64). */
export function signTexture(text: string, sub: string | undefined, style: SignStyle): THREE.CanvasTexture {
  const { canvas, ctx } = make(256, 128);
  ctx.scale(2, 2); // rysujemy w jednostkach 128x64, tekstura ma 2x wiecej pikseli (ostry napis)
  ctx.fillStyle = style.border ?? style.fg;
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = style.bg;
  ctx.fillRect(3, 3, 122, 58);
  ctx.fillStyle = style.fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let size = sub ? 27 : 35;
  ctx.font = `bold ${size}px sans-serif`;
  while (ctx.measureText(text).width > 114 && size > 8) {
    size -= 1;
    ctx.font = `bold ${size}px sans-serif`;
  }
  ctx.fillText(text, 64, sub ? 25 : 33);
  if (sub) {
    ctx.font = "bold 15px sans-serif";
    ctx.fillText(sub, 64, 49);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export { mix as mixColor, shade as shadeColor };
