// Kierunek slonca wspolny dla swiatla, nieba i wody (blyski na wodzie musza byc tam, gdzie tarcza).
// Scena ustawia go wg pory dnia (tod.ts) przed zbudowaniem nieba i wody.
import * as THREE from "three";

export const SUN_DIR = new THREE.Vector3(-0.5, 0.5, 0.7).normalize();
