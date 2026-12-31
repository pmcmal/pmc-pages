// Proste IK dwoch kosci, wspolne dla obu wersji rowerzysty.
import * as THREE from "three";

/** Kolano dla nogi z biodrem w `hip` i stopa w `foot` (plaszczyzna z = do przodu, y = w gore). Kolano zawsze do przodu. */
export function legIK(
  hip: { y: number; z: number },
  foot: { y: number; z: number },
  l1: number,
  l2: number,
): { y: number; z: number } {
  const dz = foot.z - hip.z;
  const dy = foot.y - hip.y;
  const dist = Math.hypot(dz, dy);
  // zbyt daleko / zbyt blisko: ograniczamy, zeby noga sie nie "zlamala" na NaN
  const d = Math.min(Math.max(dist, Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const ux = dist > 1e-6 ? dz / dist : 0;
  const uy = dist > 1e-6 ? dy / dist : -1;
  const baseZ = hip.z + ux * a;
  const baseY = hip.y + uy * a;
  // dwie symetryczne propozycje; wybieramy ta bardziej "do przodu"
  const k1 = { z: baseZ - uy * h, y: baseY + ux * h };
  const k2 = { z: baseZ + uy * h, y: baseY - ux * h };
  return k1.z >= k2.z ? k1 : k2;
}

/** IK w 3D: staw (lokiec) lezy na plaszczyznie wyznaczonej osia a-b i wektorem `pole`. */
export function jointIK(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const dir = b.clone().sub(a);
  const dist = dir.length();
  const dc = Math.min(Math.max(dist, Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-3);
  if (dist > 1e-6) dir.divideScalar(dist);
  else dir.set(0, -1, 0);
  const aa = (l1 * l1 - l2 * l2 + dc * dc) / (2 * dc);
  const h = Math.sqrt(Math.max(0, l1 * l1 - aa * aa));
  const perp = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (perp.lengthSq() < 1e-8) perp.set(0, 0, 1).addScaledVector(dir, -dir.z);
  perp.normalize();
  return out.copy(a).addScaledVector(dir, aa).addScaledVector(perp, h);
}
