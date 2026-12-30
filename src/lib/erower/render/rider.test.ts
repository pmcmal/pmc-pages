import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { BikeBuild, Part, PartSlot, RideInput, RideState } from "../types";
import { CATALOG, makePart } from "../sim/catalog";
import { emptyBuild } from "../sim/economy";
import { createPs1Uniforms } from "./ps1";
import { ANKLE, createBikeModel, legIK } from "./rider";

describe("legIK", () => {
  const dist = (a: { y: number; z: number }, b: { y: number; z: number }) => Math.hypot(a.y - b.y, a.z - b.z);

  it("kolano jest w odleglosci l1 od biodra i l2 od stopy", () => {
    const hip = { y: 0.9, z: -0.27 };
    for (const foot of [{ y: 0.15, z: -0.08 }, { y: 0.45, z: 0.09 }, { y: 0.3, z: -0.25 }]) {
      const k = legIK(hip, foot, 0.4, 0.42);
      expect(dist(hip, k)).toBeCloseTo(0.4, 3);
      expect(dist(k, foot)).toBeCloseTo(0.42, 3);
    }
  });

  it("kolano zgina sie do przodu (z wieksze niz na osi biodro-stopa)", () => {
    const hip = { y: 0.9, z: -0.27 };
    const foot = { y: 0.4, z: -0.1 };
    const k = legIK(hip, foot, 0.4, 0.42);
    expect(k.z).toBeGreaterThan((hip.z + foot.z) / 2);
  });

  it("zbyt daleko stopa nie daje NaN (noga prosta)", () => {
    const k = legIK({ y: 1, z: 0 }, { y: 0, z: 0 }, 0.4, 0.42);
    expect(Number.isFinite(k.y) && Number.isFinite(k.z)).toBe(true);
  });
});

describe("createBikeModel", () => {
  const uniforms = createPs1Uniforms();
  const buildOf = (ids: Record<string, string | null>): BikeBuild => {
    const b = emptyBuild() as Record<PartSlot, Part | null>;
    let i = 1;
    for (const [slot, id] of Object.entries(ids)) b[slot as PartSlot] = id ? makePart(id, i++) : null;
    return b as BikeBuild;
  };
  const input: RideInput = { steer: 0, pedal: 1, brake: 0, assist: 0 };
  const state = (over: Partial<RideState> = {}): RideState =>
    ({ s: 0, lateral: 0, speed: 6, lean: 0, energyWh: 100, stamina: 1, assist: 0, motorPower: 0, time: 0, surface: "asphalt", finished: false, events: [], ...over }) as RideState;
  const ids = (slot: PartSlot) => CATALOG.filter((e) => e.part.slot === slot).map((e) => e.part.catalogId);

  it("kazda czesc z katalogu buduje model, animuje sie i zwalnia zasoby", () => {
    const frames = ids("frame"), motors = ids("motor"), bats = ids("battery"), ctrls = ids("controller"), tires = ids("tires");
    const n = Math.max(frames.length, motors.length, bats.length, ctrls.length, tires.length);
    for (let i = 0; i < n; i++) {
      const build = buildOf({
        frame: frames[i % frames.length], motor: motors[i % motors.length], battery: bats[i % bats.length],
        controller: ctrls[i % ctrls.length], tires: tires[i % tires.length],
      });
      const model = createBikeModel(build, uniforms);
      model.update(state(), input, 1 / 60);
      expect(model.info!.triangles).toBeGreaterThan(500);
      expect(model.info!.triangles).toBeLessThan(4500);
      expect(model.info!.drawCalls).toBeLessThan(30);
      model.dispose();
    }
  });

  it("pusty rower (bez czesci) tez sie buduje", () => {
    const model = createBikeModel(buildOf({ frame: null, motor: null, battery: null, controller: null, tires: null }), uniforms);
    model.update(state(), input, 1 / 60);
    model.dispose();
  });

  it("dispose zwalnia wszystkie geometrie i materialy", () => {
    const model = createBikeModel(buildOf({ frame: "goral", motor: "hub250", battery: "pack36", controller: "ster22", tires: "terenowe" }), uniforms);
    const disposed: string[] = [];
    let total = 0;
    const mats = new Set<THREE.Material>();
    model.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      total++;
      m.geometry.addEventListener("dispose", () => disposed.push("g"));
      mats.add(m.material as THREE.Material);
    });
    let matDisposed = 0;
    for (const mat of mats) mat.addEventListener("dispose", () => matDisposed++);
    model.dispose();
    expect(disposed.length).toBeGreaterThanOrEqual(total - 0);
    expect(matDisposed).toBe(mats.size);
  });

  it("nogi trzymaja pedaly: kostka konczy sie przy pedale w kazdej fazie korby", () => {
    const model = createBikeModel(buildOf({ frame: "trekking", motor: "hub250", battery: "pack36", controller: "ster22", tires: "trekkingowe" }), uniforms);
    const find = (name: string) => model.group.getObjectByName(name) as THREE.Mesh;
    for (let step = 0; step < 60; step++) {
      model.update(state(), input, 1 / 30);
      for (let i = 0; i < 2; i++) {
        const shin = find(`shin${i}`);
        const pedal = find(`pedal${i}`);
        // koniec piszczeli = srodek + os y * pol dlugosci (mesh jest jednostkowym walcem rozciagnietym w y)
        const end = new THREE.Vector3(0, 0.5 * shin.scale.y, 0).applyQuaternion(shin.quaternion).add(shin.position);
        const expected = pedal.position.clone().add(new THREE.Vector3(0, ANKLE.y, ANKLE.z));
        expect(end.distanceTo(expected)).toBeLessThan(0.01);
      }
    }
    model.dispose();
  });

  it("bez pedalowania korba staje poziomo (pedaly na wysokosci suportu)", () => {
    const model = createBikeModel(buildOf({ frame: "trekking", motor: null, battery: null, controller: null, tires: null }), uniforms);
    for (let i = 0; i < 40; i++) model.update(state(), input, 1 / 30);
    for (let i = 0; i < 120; i++) model.update(state(), { ...input, pedal: 0 }, 1 / 30);
    const crank = model.group.getObjectByName("crank") as THREE.Mesh;
    const p0 = model.group.getObjectByName("pedal0") as THREE.Mesh;
    expect(Math.abs(p0.position.y - crank.position.y)).toBeLessThan(0.01);
    model.dispose();
  });

  it("przechyl w prawo (lean > 0) pochyla tulow w ta sama strone, a skret obraca glowe", () => {
    const model = createBikeModel(buildOf({ frame: "trekking", motor: null, battery: null, controller: null, tires: null }), uniforms);
    for (let i = 0; i < 60; i++) model.update(state({ lean: 0.3 }), { ...input, steer: 1 }, 1 / 30);
    const torso = model.group.getObjectByName("torso")!.parent!;
    expect(torso.rotation.z).toBeGreaterThan(0.05);
    expect(model.group.getObjectByName("head")!.parent!.rotation.y).toBeLessThan(-0.05);
    model.dispose();
  });
});
