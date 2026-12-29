// Prosty skladacz geometrii: pudelka i graniastoslupy z kolorem na wierzcholek,
// zlaczone w jedna siatke. Dzieki temu plot, domek czy wiatrak to jeden draw call
// na kawalek swiata, a nie kilkadziesiat osobnych meshy.
import * as THREE from "three";

const BOX_FACES: ReadonlyArray<readonly [number, number, number, number]> = [
  [4, 5, 6, 7], // +Z
  [1, 0, 3, 2], // -Z
  [5, 1, 2, 6], // +X
  [0, 4, 7, 3], // -X
  [7, 6, 2, 3], // +Y
  [0, 1, 5, 4], // -Y
];

export class MeshBuilder {
  private pos: number[] = [];
  private col: number[] = [];
  private tmp = new THREE.Color();

  get empty() {
    return this.pos.length === 0;
  }

  private tri(a: number[], b: number[], c: number[], color: THREE.Color) {
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i++) this.col.push(color.r, color.g, color.b);
  }

  private quad(a: number[], b: number[], c: number[], d: number[], color: THREE.Color) {
    this.tri(a, b, c, color);
    this.tri(a, c, d, color);
  }

  /** Pudelko o srodku (cx,cy,cz), rozmiarach (sx,sy,sz), obrocone o rotY wokol Y. */
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, rotY: number, color: number) {
    const c = this.tmp.set(color).clone();
    const cos = Math.cos(rotY);
    const sin = Math.sin(rotY);
    const v: number[][] = [];
    for (const [x, y, z] of [
      [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
      [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
    ]) {
      const lx = (x * sx) / 2;
      const lz = (z * sz) / 2;
      v.push([cx + lx * cos + lz * sin, cy + (y * sy) / 2, cz - lx * sin + lz * cos]);
    }
    for (const [a, b, cc, d] of BOX_FACES) this.quad(v[a], v[b], v[cc], v[d], c);
  }

  /** Scieta pryzma (n bokow): podstawa na y0, promien dolny rb, gorny rt (0 = ostroslup/stozek). */
  prism(cx: number, y0: number, cz: number, rb: number, rt: number, h: number, sides: number, rotY: number, color: number) {
    const c = this.tmp.set(color).clone();
    const bottom: number[][] = [];
    const top: number[][] = [];
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2 + rotY;
      bottom.push([cx + Math.sin(a) * rb, y0, cz + Math.cos(a) * rb]);
      top.push([cx + Math.sin(a) * rt, y0 + h, cz + Math.cos(a) * rt]);
    }
    const apex = [cx, y0 + h, cz];
    for (let k = 0; k < sides; k++) {
      const n = (k + 1) % sides;
      if (rt > 0) {
        this.quad(bottom[k], bottom[n], top[n], top[k], c);
        this.tri(apex, top[k], top[n], c);
      } else {
        this.tri(bottom[k], bottom[n], apex, c);
      }
    }
  }

  build(): THREE.BufferGeometry | null {
    if (this.empty) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}
