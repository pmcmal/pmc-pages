// Tekstury rysowane na <canvas> (bez plikow): ziarno terenu i tablice z napisami.
// NearestFilter, zeby przy skalowaniu do niskiej rozdzielczosci zostaly "piksele".
import * as THREE from "three";

const make = (w: number, h: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext("2d")! };
};

const finish = (canvas: HTMLCanvasElement, repeat: boolean) => {
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
};

/** Szare ziarno 32x32 mnozone z kolorem wierzcholkow (asfalt/trawa "nie sa gladkie"). */
export function grainTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = make(32, 32);
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let y = 0; y < 32; y++) {
    for (let x = 0; x < 32; x++) {
      const v = 200 + Math.floor(rnd() * 56);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return finish(canvas, true);
}

export interface SignStyle {
  bg: string;
  fg: string;
  border?: string;
}

/** Tablica: duzy napis i opcjonalny maly podpis. Proporcje 2:1 (256x128). */
export function signTexture(text: string, sub: string | undefined, style: SignStyle): THREE.CanvasTexture {
  const { canvas, ctx } = make(256, 128);
  ctx.fillStyle = style.border ?? style.fg;
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = style.bg;
  ctx.fillRect(6, 6, 244, 116);
  ctx.fillStyle = style.fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  // dobieramy rozmiar tak, by napis zmiescil sie w tablicy
  let size = sub ? 54 : 70;
  ctx.font = `bold ${size}px sans-serif`;
  while (ctx.measureText(text).width > 228 && size > 14) {
    size -= 2;
    ctx.font = `bold ${size}px sans-serif`;
  }
  ctx.fillText(text, 128, sub ? 50 : 66);
  if (sub) {
    ctx.font = "bold 30px sans-serif";
    ctx.fillText(sub, 128, 98);
  }
  return finish(canvas, false);
}
