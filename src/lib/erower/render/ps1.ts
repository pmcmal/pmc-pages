// Styl PS1: wierzcholki przyciagane do siatki ekranu (stad "falowanie" geometrii
// w ruchu), plaskie kolory, mgla. Robimy to przez onBeforeCompile na zwyklych
// materialach three (Lambert/Basic), zeby zachowac mgle, instancing i kolory
// wierzcholkow bez pisania wlasnego shadera od zera.
import * as THREE from "three";

export interface Ps1Uniforms {
  /** Liczba "komorek" siatki w poziomie i pionie (polowa rozdzielczosci bufora). */
  uGrid: { value: THREE.Vector2 };
}

export const createPs1Uniforms = (): Ps1Uniforms => ({ uGrid: { value: new THREE.Vector2(160, 120) } });

/** Dopisuje przyciaganie wierzcholkow do materialu. Zwraca ten sam material. */
export function applyPs1<T extends THREE.Material>(material: T, uniforms: Ps1Uniforms): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGrid = uniforms.uGrid;
    shader.vertexShader = shader.vertexShader
      .replace("void main() {", () => "uniform vec2 uGrid;\nvoid main() {")
      .replace(
        "#include <project_vertex>",
        () => `#include <project_vertex>
  // przyciaganie do siatki: jak w PS1 brak podpikselowej precyzji wierzcholkow
  if (gl_Position.w > 0.0) {
    vec2 ndc = gl_Position.xy / gl_Position.w;
    ndc = floor(ndc * uGrid + 0.5) / uGrid;
    gl_Position.xy = ndc * gl_Position.w;
  }`,
      );
  };
  // Klucz cache: bez niego three moglby wspoldzielic program miedzy materialami z i bez przyciagania.
  material.customProgramCacheKey = () => "ps1-snap";
  return material;
}
