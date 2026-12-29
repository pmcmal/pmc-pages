import * as THREE from "three";

export interface TunnelState {
  running: boolean;
  distance: number;
  orbs: number;
  orbScore: number;
  speed: number;
  zone: number;
  zoneName: string;
  combo: number;
  shield: boolean;
  nearMiss: boolean;
}

const TUNNEL_RADIUS = 6;
const PLAYER_RADIUS = 0.45;
const RING_SPACING = 6;
const RING_COUNT = 48;
const GATE_SPACING = 26;
const GATE_COUNT = 10;
const ORB_COUNT = 24;
const SHIELD_ORB_MOD = 5; // co 5-ty orb jest tarczowy

const START_SPEED = 26;
const MAX_SPEED = 72;
const ACCEL = 0.9;

const BLADE_HALF_WIDTH = 0.55;
const ORB_PICKUP_RADIUS = 1.5;
const NEAR_MISS_EXTRA = 1.3;

const ZONE_DIST = 400;
const ZONE_FADE = 1.8; // sekund na przejscie strefy

interface ZoneDef {
  name: string;
  bg: number;
  fog: number;
  fogNear: number;
  fogFar: number;
  ringBright: number;
  ringDim: number;
  gateColor: number;
  gateEmit: number;
  ambientColor: number;
  ambientIntensity: number;
  keyColor: number;
  shipGlow: number;
  orbColor: number;
  orbEmit: number;
  shieldOrbColor: number;
  shieldOrbEmit: number;
  gateSpin: number;
}

const ZONES: ZoneDef[] = [
  {
    name: "SEKTOR ALFA",
    bg: 0x05060f, fog: 0x05060f, fogNear: 40, fogFar: 230,
    ringBright: 0x4ad8ff, ringDim: 0x1b3a66,
    gateColor: 0xff3366, gateEmit: 0x8a0f2c,
    ambientColor: 0x8899ff, ambientIntensity: 1.1,
    keyColor: 0x55ccff,
    shipGlow: 0x66f0ff, orbColor: 0xffd34a, orbEmit: 0xffaa00,
    shieldOrbColor: 0x44ffcc, shieldOrbEmit: 0x00ff88,
    gateSpin: 0,
  },
  {
    name: "MGŁAWICA VEGA",
    bg: 0x0d0514, fog: 0x0d0514, fogNear: 35, fogFar: 200,
    ringBright: 0xcc44ff, ringDim: 0x3a1066,
    gateColor: 0xff44cc, gateEmit: 0x8a0060,
    ambientColor: 0xaa66ff, ambientIntensity: 1.2,
    keyColor: 0xcc44ff,
    shipGlow: 0xdd88ff, orbColor: 0xff88ee, orbEmit: 0xcc44aa,
    shieldOrbColor: 0x88ffee, shieldOrbEmit: 0x44ddaa,
    gateSpin: 0.25,
  },
  {
    name: "STREFA OGNIA",
    bg: 0x120500, fog: 0x120500, fogNear: 30, fogFar: 170,
    ringBright: 0xff8800, ringDim: 0x662200,
    gateColor: 0xff5500, gateEmit: 0x882000,
    ambientColor: 0xff8833, ambientIntensity: 1.3,
    keyColor: 0xff6600,
    shipGlow: 0xffaa44, orbColor: 0xffdd44, orbEmit: 0xff8800,
    shieldOrbColor: 0x88ffaa, shieldOrbEmit: 0x44ff88,
    gateSpin: 0.55,
  },
  {
    name: "JĄDRO UKŁADU",
    bg: 0x010a05, fog: 0x010a05, fogNear: 25, fogFar: 150,
    ringBright: 0x00ff88, ringDim: 0x004422,
    gateColor: 0x00ff44, gateEmit: 0x006622,
    ambientColor: 0x44ff88, ambientIntensity: 1.4,
    keyColor: 0x00ff44,
    shipGlow: 0x88ffcc, orbColor: 0x44ffcc, orbEmit: 0x00ff88,
    shieldOrbColor: 0xffffff, shieldOrbEmit: 0xaaffdd,
    gateSpin: 1.0,
  },
];

interface Gate {
  z: number;
  angles: number[];
  spin: number;
  group: THREE.Group;
}

interface Orb {
  mesh: THREE.Mesh;
  taken: boolean;
  isShield: boolean;
  mat: THREE.MeshStandardMaterial;
}

/**
 * Sprawdza, czy w tej klatce gracz minal plaszczyzne z = planeZ.
 * Uzywamy odcinka, bo przy duzej predkosci gracz moze przeskoczyc
 * caly plastyr bramki w jednej klatce.
 */
export function crossedPlane(prevZ: number, currZ: number, planeZ: number): boolean {
  return planeZ <= prevZ && planeZ >= currZ;
}

function distanceToBlade(px: number, py: number, angle: number): number {
  const ax = Math.cos(angle);
  const ay = Math.sin(angle);
  const t = Math.max(0, Math.min(TUNNEL_RADIUS, px * ax + py * ay));
  return Math.hypot(px - ax * t, py - ay * t);
}

export class TunnelGame {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private rings: THREE.LineLoop[] = [];
  private ringBrightMats: THREE.LineBasicMaterial[] = [];
  private ringDimMats: THREE.LineBasicMaterial[] = [];
  private gates: Gate[] = [];
  private gateMats: THREE.MeshStandardMaterial[] = [];
  private orbs: Orb[] = [];
  private ship: THREE.Group;
  private shipGlowMat: THREE.MeshBasicMaterial;
  private shipShieldMesh: THREE.Mesh;
  private trailMat: THREE.PointsMaterial;
  private trail: THREE.Points;
  private ambientLight: THREE.AmbientLight;
  private keyLight: THREE.PointLight;

  private px = 0; private py = 0;
  private vx = 0; private vy = 0;
  private pz = 0; private prevPz = 0;
  private speed = START_SPEED;
  private distance = 0;
  private orbCount = 0;
  private orbScore = 0;
  private running = false;
  private raf = 0;
  private lastTime = 0;
  private hudTimer = 0;

  private combo = 0;
  private shield = false;
  private nearMiss = false;
  private nearMissTimer = 0;

  private curZone = 0;
  private prevZone = 0;
  private zoneBlend = 1;

  public input = { x: 0, y: 0 };

  constructor(
    canvas: HTMLCanvasElement,
    private onState: (state: TunnelState) => void,
    private onCrash: () => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setClearColor(ZONES[0].bg);

    this.camera = new THREE.PerspectiveCamera(78, 1, 0.1, 400);

    this.scene.fog = new THREE.Fog(ZONES[0].fog, ZONES[0].fogNear, ZONES[0].fogFar);
    this.ambientLight = new THREE.AmbientLight(ZONES[0].ambientColor, ZONES[0].ambientIntensity);
    this.scene.add(this.ambientLight);
    this.keyLight = new THREE.PointLight(ZONES[0].keyColor, 180, 120);
    this.keyLight.position.set(0, 0, 10);
    this.scene.add(this.keyLight);

    this.buildTunnel();
    this.buildGates();
    this.buildOrbs();

    const ship = this.buildShip();
    this.ship = ship.group;
    this.shipGlowMat = ship.glowMat;
    this.shipShieldMesh = ship.shieldMesh;
    this.scene.add(this.ship);

    const trail = this.buildTrail();
    this.trail = trail.points;
    this.trailMat = trail.mat;
    this.scene.add(this.trail);
  }

  // ── BUILD ──

  private buildTunnel() {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * TUNNEL_RADIUS, Math.sin(a) * TUNNEL_RADIUS, 0));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);

    for (let i = 0; i < RING_COUNT; i++) {
      const bright = i % 4 === 0;
      const mat = new THREE.LineBasicMaterial({
        color: bright ? ZONES[0].ringBright : ZONES[0].ringDim,
        transparent: true,
        opacity: bright ? 0.9 : 0.5,
      });
      if (bright) this.ringBrightMats.push(mat);
      else this.ringDimMats.push(mat);
      const ring = new THREE.LineLoop(geo, mat);
      ring.position.z = -i * RING_SPACING;
      this.rings.push(ring);
      this.scene.add(ring);
    }
  }

  private buildGates() {
    const bladeGeo = new THREE.BoxGeometry(TUNNEL_RADIUS, BLADE_HALF_WIDTH * 2, 0.7);
    bladeGeo.translate(TUNNEL_RADIUS / 2, 0, 0);

    for (let i = 0; i < GATE_COUNT; i++) {
      const group = new THREE.Group();
      const gate: Gate = { z: -120 - i * GATE_SPACING, angles: [], spin: 0, group };
      for (let b = 0; b < 3; b++) {
        const mat = new THREE.MeshStandardMaterial({
          color: ZONES[0].gateColor, emissive: ZONES[0].gateEmit,
          emissiveIntensity: 0.9, roughness: 0.4,
        });
        this.gateMats.push(mat);
        group.add(new THREE.Mesh(bladeGeo, mat));
      }
      this.scene.add(group);
      this.gates.push(gate);
      this.randomizeGate(gate, gate.z);
    }
  }

  private buildOrbs() {
    const normalGeo = new THREE.IcosahedronGeometry(0.42, 0);
    const shieldGeo = new THREE.OctahedronGeometry(0.52, 0);

    for (let i = 0; i < ORB_COUNT; i++) {
      const isShield = i % SHIELD_ORB_MOD === SHIELD_ORB_MOD - 1;
      const mat = new THREE.MeshStandardMaterial({
        color: isShield ? ZONES[0].shieldOrbColor : ZONES[0].orbColor,
        emissive: isShield ? ZONES[0].shieldOrbEmit : ZONES[0].orbEmit,
        emissiveIntensity: isShield ? 2.0 : 1.4,
      });
      const mesh = new THREE.Mesh(isShield ? shieldGeo : normalGeo, mat);
      this.scene.add(mesh);
      this.orbs.push({ mesh, taken: false, isShield, mat });
      this.placeOrb(this.orbs[i], -40 - i * 14);
    }
  }

  private buildShip() {
    const group = new THREE.Group();
    // rotation w Object3D jest wlasnoscia tylko do odczytu - Object.assign z
    // { rotation } rzucal TypeError i gra w ogole nie startowala.
    const hull = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 1.5, 4),
      new THREE.MeshStandardMaterial({ color: 0x9fe8ff, emissive: 0x2a7fa8, emissiveIntensity: 1.1 }),
    );
    hull.rotation.x = -Math.PI / 2;
    group.add(hull);

    const glowMat = new THREE.MeshBasicMaterial({ color: ZONES[0].shipGlow });
    const glow = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 12), glowMat);
    glow.position.z = 0.8;
    group.add(glow);

    // Tarcza energetyczna — domyslnie ukryta
    const shieldMesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.9, 1),
      new THREE.MeshBasicMaterial({ color: 0x44ffcc, transparent: true, opacity: 0.28, wireframe: true }),
    );
    shieldMesh.visible = false;
    group.add(shieldMesh);

    return { group, glowMat, shieldMesh };
  }

  private buildTrail() {
    const count = 160;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const mat = new THREE.PointsMaterial({ color: ZONES[0].shipGlow, size: 0.18, transparent: true, opacity: 0.72, sizeAttenuation: true });
    return { points: new THREE.Points(geo, mat), mat };
  }

  // ── PLACEMENT ──

  private randomizeGate(gate: Gate, z: number) {
    gate.z = z;
    gate.spin = 0;
    gate.group.position.z = z;
    gate.group.rotation.z = 0;
    const base = Math.random() * Math.PI * 2;
    gate.angles = [base, base + (Math.PI * 2) / 3, base + (Math.PI * 4) / 3];
    gate.group.children.forEach((blade, i) => { (blade as THREE.Object3D).rotation.z = gate.angles[i]; });
  }

  private placeOrb(orb: Orb, z: number) {
    const angle = Math.random() * Math.PI * 2;
    const radius = 1.4 + Math.random() * (TUNNEL_RADIUS - 2.6);
    orb.mesh.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, z);
    orb.mesh.visible = true;
    orb.taken = false;
  }

  // ── LIFECYCLE ──

  resize(width: number, height: number) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  start() {
    this.px = 0; this.py = 2.6;
    this.vx = 0; this.vy = 0;
    this.pz = 0; this.prevPz = 0;
    this.speed = START_SPEED;
    this.distance = 0; this.orbCount = 0; this.orbScore = 0;
    this.combo = 0; this.shield = false;
    this.nearMiss = false; this.nearMissTimer = 0;
    this.curZone = 0; this.prevZone = 0; this.zoneBlend = 1;
    this.input = { x: 0, y: 0 };

    this.shipShieldMesh.visible = false;
    this.applyZoneColors(1);

    this.rings.forEach((r, i) => (r.position.z = -i * RING_SPACING));
    this.gates.forEach((g, i) => this.randomizeGate(g, -120 - i * GATE_SPACING));

    // Pierwsza bramka z luką przy pozycji startowej (0, 2.6)
    const first = this.gates[0];
    const base = Math.PI / 6;
    first.angles = [base, base + (Math.PI * 2) / 3, base + (Math.PI * 4) / 3];
    first.group.children.forEach((b, i) => { (b as THREE.Object3D).rotation.z = first.angles[i]; });

    this.orbs.forEach((o, i) => this.placeOrb(o, -40 - i * 14));

    this.running = true;
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  dispose() {
    this.stop();
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    });
    this.renderer.dispose();
  }

  // ── LOOP ──

  private loop = (now: number) => {
    if (!this.running) return;
    // Znacznik z rAF bywa o kilka ms starszy niz performance.now() z start() - bez Math.max
    // dt wychodzilo ujemne, dystans < 0, strefa -1 i ZONES[-1].bg rzucalo wyjatek (sporadycznie).
    const dt = Math.min(0.045, Math.max(0, now - this.lastTime) / 1000);
    this.lastTime = now;
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.loop);
  };

  private update(dt: number) {
    this.prevPz = this.pz;
    this.speed = Math.min(MAX_SPEED, this.speed + ACCEL * dt);
    this.pz -= this.speed * dt;
    this.distance += this.speed * dt;

    const accel = 52;
    const friction = 0.86;
    this.vx = (this.vx + this.input.x * accel * dt) * friction;
    this.vy = (this.vy + this.input.y * accel * dt) * friction;
    this.px += this.vx * dt * 12;
    this.py += this.vy * dt * 12;

    // Odbicie od sciany — resetuje combo
    const limit = TUNNEL_RADIUS - PLAYER_RADIUS - 0.15;
    const dist = Math.hypot(this.px, this.py);
    if (dist > limit) {
      const k = limit / dist;
      this.px *= k; this.py *= k;
      this.vx *= -0.25; this.vy *= -0.25;
      this.combo = 0;
    }

    // Near-miss timer
    if (this.nearMissTimer > 0) {
      this.nearMissTimer -= dt;
      if (this.nearMissTimer <= 0) this.nearMiss = false;
    }

    // Zmiana strefy
    const targetZone = Math.min(ZONES.length - 1, Math.floor(this.distance / ZONE_DIST));
    if (targetZone !== this.curZone) {
      this.prevZone = this.curZone;
      this.curZone = targetZone;
      this.zoneBlend = 0;
    }
    if (this.zoneBlend < 1) {
      this.zoneBlend = Math.min(1, this.zoneBlend + dt / ZONE_FADE);
      this.applyZoneColors(this.zoneBlend);
    }

    // Rotacja bramek w pozniejszych strefach
    const spin = ZONES[this.curZone].gateSpin;
    if (spin > 0) {
      for (const gate of this.gates) {
        const delta = spin * dt;
        gate.spin += delta;
        gate.group.rotation.z = gate.spin;
      }
    }

    this.recycleRings();
    this.updateGates();
    this.updateOrbs(dt);
    this.updateShip(dt);

    this.hudTimer += dt;
    if (this.hudTimer >= 0.1) {
      this.hudTimer = 0;
      this.onState({
        running: this.running,
        distance: this.distance,
        orbs: this.orbCount,
        orbScore: this.orbScore,
        speed: this.speed,
        zone: this.curZone,
        zoneName: ZONES[this.curZone].name,
        combo: this.combo,
        shield: this.shield,
        nearMiss: this.nearMiss,
      });
    }
  }

  private applyZoneColors(blend: number) {
    const f = ZONES[this.prevZone];
    const t = ZONES[this.curZone];
    const c = (a: number, b: number) => new THREE.Color(a).lerp(new THREE.Color(b), blend);

    this.renderer.setClearColor(c(f.bg, t.bg));
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(c(f.fog, t.fog));
    fog.near = f.fogNear + (t.fogNear - f.fogNear) * blend;
    fog.far = f.fogFar + (t.fogFar - f.fogFar) * blend;

    this.ambientLight.color.copy(c(f.ambientColor, t.ambientColor));
    this.ambientLight.intensity = f.ambientIntensity + (t.ambientIntensity - f.ambientIntensity) * blend;
    this.keyLight.color.copy(c(f.keyColor, t.keyColor));

    const glowCol = c(f.shipGlow, t.shipGlow);
    this.shipGlowMat.color.copy(glowCol);
    this.trailMat.color.copy(glowCol);

    for (const mat of this.ringBrightMats) mat.color.copy(c(f.ringBright, t.ringBright));
    for (const mat of this.ringDimMats) mat.color.copy(c(f.ringDim, t.ringDim));
    for (const mat of this.gateMats) {
      mat.color.copy(c(f.gateColor, t.gateColor));
      mat.emissive.copy(c(f.gateEmit, t.gateEmit));
    }
    for (const orb of this.orbs) {
      if (orb.isShield) {
        orb.mat.color.copy(c(f.shieldOrbColor, t.shieldOrbColor));
        orb.mat.emissive.copy(c(f.shieldOrbEmit, t.shieldOrbEmit));
      } else {
        orb.mat.color.copy(c(f.orbColor, t.orbColor));
        orb.mat.emissive.copy(c(f.orbEmit, t.orbEmit));
      }
    }
  }

  private recycleRings() {
    const behind = this.pz + 12;
    for (const ring of this.rings) {
      if (ring.position.z > behind) ring.position.z -= RING_COUNT * RING_SPACING;
    }
  }

  private updateGates() {
    for (const gate of this.gates) {
      if (gate.z > this.pz + 12) {
        this.randomizeGate(gate, gate.z - GATE_COUNT * GATE_SPACING);
        continue;
      }
      if (!crossedPlane(this.prevPz, this.pz, gate.z)) continue;

      let closest = Infinity;
      for (const angle of gate.angles) {
        const worldAngle = angle + gate.spin;
        const d = distanceToBlade(this.px, this.py, worldAngle);
        if (d < closest) closest = d;
      }

      const crashThreshold = BLADE_HALF_WIDTH + PLAYER_RADIUS;
      if (closest < crashThreshold) {
        if (this.shield) {
          this.shield = false;
          this.shipShieldMesh.visible = false;
          this.combo = 0;
        } else {
          this.running = false;
          cancelAnimationFrame(this.raf);
          this.onCrash();
          return;
        }
      } else if (closest < crashThreshold + NEAR_MISS_EXTRA) {
        this.nearMiss = true;
        this.nearMissTimer = 0.35;
      }
    }
  }

  private updateOrbs(dt: number) {
    for (const orb of this.orbs) {
      orb.mesh.rotation.x += dt * (orb.isShield ? 1.4 : 2.2);
      orb.mesh.rotation.y += dt * (orb.isShield ? 2.0 : 1.6);

      if (orb.mesh.position.z > this.pz + 12) {
        this.placeOrb(orb, orb.mesh.position.z - ORB_COUNT * 14);
        continue;
      }
      if (orb.taken) continue;
      if (
        crossedPlane(this.prevPz, this.pz, orb.mesh.position.z) &&
        Math.hypot(orb.mesh.position.x - this.px, orb.mesh.position.y - this.py) < ORB_PICKUP_RADIUS
      ) {
        orb.taken = true;
        orb.mesh.visible = false;
        this.orbCount += 1;
        if (orb.isShield) {
          this.shield = true;
          this.shipShieldMesh.visible = true;
        } else {
          this.combo += 1;
          const mult = Math.min(5, 1 + Math.floor(this.combo / 3));
          this.orbScore += 50 * mult;
        }
      }
    }
  }

  private updateShip(dt: number) {
    this.ship.position.set(this.px, this.py, this.pz - 1.5);
    this.ship.rotation.z = THREE.MathUtils.lerp(this.ship.rotation.z, -this.vx * 0.5, 0.15);
    this.ship.rotation.x = THREE.MathUtils.lerp(this.ship.rotation.x, this.vy * 0.3, 0.15);

    if (this.shield) {
      this.shipShieldMesh.rotation.x += dt * 1.5;
      this.shipShieldMesh.rotation.y += dt * 2.1;
    }

    this.camera.position.set(this.px * 0.55, this.py * 0.55, this.pz + 7);
    this.camera.lookAt(this.px, this.py, this.pz - 18);

    const positions = this.trail.geometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = positions.array as Float32Array;
    arr.copyWithin(3, 0, arr.length - 3);
    arr[0] = this.px;
    arr[1] = this.py;
    arr[2] = this.pz - 1.2;
    positions.needsUpdate = true;
    void dt;
  }
}
