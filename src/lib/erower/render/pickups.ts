// Znajdzki w scenie: monety (instancing, wirujace zlote dyski), paczki (kartony z tasma),
// punkty dostawy (swiecacy pierscien + skrzynka + strzalka nad nia, gdy wozisz paczke).
// Po jednej siatce instancyjnej na typ = kilka draw calli niezaleznie od liczby obiektow.
// Dane bierzemy z track.*Between (te same co w sim), a stan "zebrane" ze zbioru z sim/ride.ts.
import * as THREE from "three";
import type { Track } from "../track";
import type { TrackCoin, TrackDelivery, TrackParcel } from "../types";
import type { PickupProgress } from "../sim/ride";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MeshBuilder } from "./builder";
import { worldPos } from "./placement";

/** Okno zapytania wokol gracza [m swiata]: z tylu troche (pop), z przodu w zasiegu mgly. */
const BEHIND = 15;
const AHEAD = 330;
/** Okno przeliczamy dopiero po przejechaniu tylu metrow. */
const REFRESH = 40;
const MAX_COINS = 160;
const MAX_PARCELS = 12;
const MAX_DELIVERIES = 6;
const MAX_POPS = 12;
const POP_TIME = 0.28;
// moneta ~0.9 m srednicy: wyrazna z daleka, ale nie wieksza od kola roweru (1.4 zaslanialo pol drogi)
const COIN_SCALE = 0.75;

const GOLD = 0xffc62b;
const GREEN = new THREE.Color(0x5dffa6);
const AMBER = new THREE.Color(0xffc060);
const AMBER_DIM = new THREE.Color(0xffc060).multiplyScalar(0.45);

function paintGeo(g: THREE.BufferGeometry, hex: number) {
  g.deleteAttribute("uv");
  const c = new THREE.Color(hex);
  const arr = new Float32Array(g.getAttribute("position").count * 3);
  for (let i = 0; i < arr.length; i += 3) {
    arr[i] = c.r;
    arr[i + 1] = c.g;
    arr[i + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return g;
}

interface Pop {
  x: number;
  y: number;
  z: number;
  t: number;
}

export class Pickups {
  readonly group = new THREE.Group();
  private readonly coins: THREE.InstancedMesh;
  /** Miekka zlota poswiata wokol monety: widac ja z daleka, zanim moneta jest czytelna. */
  private readonly halo: THREE.InstancedMesh;
  private readonly parcels: THREE.InstancedMesh;
  private readonly ringDisc: THREE.InstancedMesh;
  private readonly ringEdge: THREE.InstancedMesh;
  private readonly beam: THREE.InstancedMesh;
  private readonly mailbox: THREE.InstancedMesh;
  private readonly arrow: THREE.InstancedMesh;
  private readonly disposables: Array<{ dispose(): void }> = [];

  private cacheS = -1e9;
  private coinList: TrackCoin[] = [];
  private parcelList: TrackParcel[] = [];
  private deliveryList: TrackDelivery[] = [];
  private readonly pops: Pop[] = [];
  private readonly popped = new Set<number>();
  private time = 0;

  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly pv = new THREE.Vector3();
  private readonly sv = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);

  constructor(private readonly track: Track) {
    const keep = <T extends { dispose(): void }>(d: T) => {
      this.disposables.push(d);
      return d;
    };
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number) => {
      const im = new THREE.InstancedMesh(keep(geo), keep(mat), n);
      im.count = 0;
      im.frustumCulled = false; // okno jest male, a bounding sfera instancji i tak nie bylaby aktualna
      this.group.add(im);
      return im;
    };

    // moneta: moneta stoi na krawedzi (os dysku wzdluz Z), wiruje wokol Y
    const coinGeo = new THREE.CylinderGeometry(0.6, 0.6, 0.14, 12);
    coinGeo.rotateX(Math.PI / 2);
    // obrzeze jako osobny, jasniejszy walec (kolory wierzcholkow): moneta ma wyrazny kontur, nie plaska plame
    const rimGeo = new THREE.TorusGeometry(0.6, 0.07, 6, 16);
    const mergedCoin = mergeGeometries([coinGeo.toNonIndexed(), rimGeo.toNonIndexed()].map((g, i) => paintGeo(g, i === 0 ? GOLD : 0xfff0a0)), false)!;
    this.coins = mk(mergedCoin, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0xc88a10, emissiveIntensity: 0.9 }), MAX_COINS + MAX_POPS);
    const haloMat = new THREE.MeshBasicMaterial({ color: 0xffc83a, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false });
    this.halo = mk(new THREE.SphereGeometry(1, 10, 8), haloMat, MAX_COINS);

    // paczka: karton + jasna tasma (kolory wierzcholkow, jedna siatka)
    const pb = new MeshBuilder();
    pb.box(0, 0.32, 0, 0.9, 0.64, 0.72, 0, 0xb27a43);
    pb.box(0, 0.33, 0, 0.18, 0.67, 0.75, 0, 0xe9d29b); // tasma w poprzek
    pb.box(0, 0.33, 0, 0.93, 0.67, 0.14, 0, 0xe9d29b); // tasma wzdluz
    pb.box(0.2, 0.655, 0.15, 0.3, 0.012, 0.2, 0.3, 0xffffff); // naklejka z adresem
    this.parcels = mk(pb.build()!, new THREE.MeshLambertMaterial({ vertexColors: true }), MAX_PARCELS);

    // punkt dostawy: dysk + obrys na ziemi, przezroczysty walec swiatla, skrzynka, strzalka
    const discGeo = new THREE.CircleGeometry(1, 36);
    discGeo.rotateX(-Math.PI / 2);
    const edgeGeo = new THREE.RingGeometry(0.72, 1, 40);
    edgeGeo.rotateX(-Math.PI / 2);
    const glow = (opacity: number, side: THREE.Side = THREE.FrontSide) =>
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity, depthWrite: false, side });
    this.ringDisc = mk(discGeo, glow(0.45), MAX_DELIVERIES);
    this.ringEdge = mk(edgeGeo, glow(0.95), MAX_DELIVERIES);
    this.beam = mk(new THREE.CylinderGeometry(1, 1, 7, 28, 1, true), glow(0.4, THREE.DoubleSide), MAX_DELIVERIES);

    const mb = new MeshBuilder();
    mb.box(0, 0.45, 0, 0.12, 0.9, 0.12, 0, 0x6b4a2b); // slupek
    mb.box(0, 1.05, 0, 0.62, 0.34, 0.44, 0, 0x2f6fd6); // skrzynka
    mb.box(0, 1.24, 0, 0.64, 0.05, 0.46, 0, 0x5b94ee); // wieczko
    mb.box(0.34, 1.2, 0, 0.04, 0.26, 0.04, 0, 0xe24b3a); // chorazek
    mb.box(0.36, 1.31, 0.05, 0.08, 0.1, 0.12, 0, 0xe24b3a);
    this.mailbox = mk(mb.build()!, new THREE.MeshLambertMaterial({ vertexColors: true }), MAX_DELIVERIES);

    const arrowGeo = new THREE.ConeGeometry(0.8, 1.6, 6);
    arrowGeo.rotateX(Math.PI); // czubek w dol
    this.arrow = mk(arrowGeo, new THREE.MeshLambertMaterial({ color: 0xffffff, emissive: 0x2a7a4a }), MAX_DELIVERIES);
    // bufor kolorow instancji od razu: pojawiajac sie dopiero w trasie, wymuszalby nowy shader w trakcie jazdy
    for (const im of [this.ringDisc, this.ringEdge, this.beam, this.arrow]) im.setColorAt(0, GREEN);
  }

  private refresh(s: number) {
    if (Math.abs(s - this.cacheS) < REFRESH) return;
    this.cacheS = s;
    const t = this.track;
    this.coinList = t.coinsBetween(s - BEHIND, s + AHEAD);
    this.parcelList = t.parcelsBetween(s - BEHIND, s + AHEAD);
    this.deliveryList = t.deliveriesBetween(s - BEHIND - 4, s + AHEAD);
  }

  /** Co klatke po stepRide: pozycje, wirowanie, znikanie zebranych. dt w sekundach. */
  update(s: number, progress: PickupProgress | null, dt: number) {
    this.time += dt;
    this.refresh(s);
    const t = this.track;
    const time = this.time;
    const { m, q, e, pv, sv, one } = this;
    const place = (im: THREE.InstancedMesh, i: number, x: number, y: number, z: number, rotY: number, scale: number | THREE.Vector3) => {
      pv.set(x, y, z);
      q.setFromEuler(e.set(0, rotY, 0));
      if (typeof scale === "number") sv.set(scale, scale, scale);
      else sv.copy(scale);
      im.setMatrixAt(i, m.compose(pv, q, sv));
    };

    // monety
    let n = 0;
    for (const c of this.coinList) {
      if (n >= MAX_COINS) break;
      const taken = progress?.collectedCoins.has(c.id) ?? false;
      if (taken) {
        if (!this.popped.has(c.id)) {
          this.popped.add(c.id);
          const p = worldPos(t, c.s, c.lateral);
          if (this.pops.length < MAX_POPS) this.pops.push({ x: p.x, y: p.y + 0.9, z: p.z, t: 0 });
        }
        continue;
      }
      const p = worldPos(t, c.s, c.lateral);
      const cy = p.y + 0.85 + Math.sin(time * 3 + c.id) * 0.06;
      place(this.coins, n, p.x, cy, p.z, time * 3.2 + c.id * 0.7, COIN_SCALE);
      // poswiata pulsuje (migotanie), zeby moneta "iskrzyla"
      place(this.halo, n, p.x, cy, p.z, 0, 0.78 + Math.sin(time * 5 + c.id * 1.7) * 0.1);
      n++;
    }
    const coinsOnly = n;
    // "pop": rozblysk (rosnie i znika) w miejscu zebranej monety
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const pop = this.pops[i];
      pop.t += dt;
      if (pop.t >= POP_TIME) {
        this.pops.splice(i, 1);
        continue;
      }
      const k = pop.t / POP_TIME;
      place(this.coins, n++, pop.x, pop.y + k * 0.7, pop.z, time * 14, COIN_SCALE * (1 + k * 1.1) * (1 - k * k));
    }
    this.coins.count = n;
    this.coins.instanceMatrix.needsUpdate = true;
    this.halo.count = coinsOnly;
    this.halo.instanceMatrix.needsUpdate = true;
    if (this.popped.size > 400) this.popped.clear(); // zbior tylko do wykrywania nowych zebran

    // paczki
    n = 0;
    for (const pc of this.parcelList) {
      if (n >= MAX_PARCELS) break;
      if (progress?.collectedParcels.has(pc.id)) continue;
      const p = worldPos(t, pc.s, pc.lateral);
      place(this.parcels, n++, p.x, p.y + 0.18 + Math.sin(time * 2.2 + pc.id) * 0.08, p.z, p.heading + Math.sin(time * 1.1 + pc.id) * 0.35, 1.5);
    }
    this.parcels.count = n;
    this.parcels.instanceMatrix.needsUpdate = true;

    // dostawy
    const carrying = (progress?.carried ?? 0) > 0;
    n = 0;
    for (const d of this.deliveryList) {
      if (n >= MAX_DELIVERIES) break;
      const done = progress?.doneDeliveries.has(d.id) ?? false;
      const p = worldPos(t, d.s, d.lateral);
      const pulse = 1 + Math.sin(time * 3 + d.id) * 0.035;
      const col = done ? AMBER_DIM : carrying ? GREEN : AMBER;
      sv.set(d.radius * pulse, 1, d.radius * pulse);
      place(this.ringDisc, n, p.x, p.y + 0.05, p.z, p.heading, sv);
      place(this.ringEdge, n, p.x, p.y + 0.06, p.z, p.heading, sv);
      this.ringDisc.setColorAt(n, col);
      this.ringEdge.setColorAt(n, col);
      sv.set(d.radius * pulse, carrying && !done ? 1 : 0.2, d.radius * pulse);
      place(this.beam, n, p.x, p.y + (carrying && !done ? 3.5 : 0.5), p.z, 0, sv);
      this.beam.setColorAt(n, col);
      // skrzynka dalej od drogi, po tej samej stronie, zwrocona otworem do jezdni
      const mp = worldPos(t, d.s, d.side * (Math.abs(d.lateral) + d.radius + 0.9));
      place(this.mailbox, n, mp.x, mp.y, mp.z, mp.heading + (d.side > 0 ? -Math.PI / 2 : Math.PI / 2), 2);
      // strzalka nad skrzynka, tylko gdy jest co dostarczyc
      const ay = mp.y + 4.6 + Math.sin(time * 4) * 0.25;
      place(this.arrow, n, mp.x, done || !carrying ? -1000 : ay, mp.z, time * 2, 1);
      this.arrow.setColorAt(n, GREEN);
      n++;
    }
    for (const im of [this.ringDisc, this.ringEdge, this.beam, this.mailbox, this.arrow]) {
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    for (const im of [this.coins, this.halo, this.parcels, this.ringDisc, this.ringEdge, this.beam, this.mailbox, this.arrow]) im.dispose();
  }
}
