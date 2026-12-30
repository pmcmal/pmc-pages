// Podglad aktualnego roweru w 3D (garaz): powoli sie kreci, przeciagniecie obraca.
// Ladowany przez React.lazy, wiec three.js nie rusza przed pierwszym pokazaniem garazu.
// Renderujemy ~30 fps i tylko gdy karta jest widoczna; po odmontowaniu zwalniamy wszystko.
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Bike } from "lucide-react";
import * as THREE from "three";
import { createBikeModel, type BikeModel } from "../render/rider";
import { createPs1Uniforms } from "../render/ps1";
import type { BikeBuild } from "../types";

export interface BikePreviewProps {
  build: BikeBuild;
  className?: string;
}

const FRAME_MS = 1000 / 30;
const AUTO_SPEED = 0.35; // rad/s
const RESUME_AFTER_MS = 2200;

/** Miekki cien: radialny gradient na plaszczyznie (bez shadow mapy, tanio na telefonie). */
function makeBlobTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, "rgba(0,0,0,0.55)");
  grad.addColorStop(0.6, "rgba(0,0,0,0.22)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface Ctx {
  scene: THREE.Scene;
  pivot: THREE.Group;
  requestFrame: () => void;
}

const BikePreview = ({ build, className }: BikePreviewProps) => {
  const { t } = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const ctxRef = useRef<Ctx | null>(null);
  const [failed, setFailed] = useState(false);

  // --- renderer, scena, petla (raz na zycie komponentu)
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try {
      // antialias + DPR do 2: ostry, gladki obraz (bez pikselozy z trybu jazdy)
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    const canvas = renderer.domElement;
    canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:pan-y;cursor:grab";
    canvas.setAttribute("aria-hidden", "true");
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xfff0d6, 0x3a2a1c, 1.55));
    const key = new THREE.DirectionalLight(0xffc98a, 2.2); // zachodzace slonce
    key.position.set(3, 3.2, 2);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x9ec8ff, 0.7);
    rim.position.set(-3, 2, -3);
    scene.add(rim);

    const blobTex = makeBlobTexture();
    const blob = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 1.5),
      new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false }),
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.003;
    scene.add(blob);
    // plyta podlogi: ciemniejsze kolko pod rowerem, brzeg zanika w tle
    const floorTex = (() => {
      const c = document.createElement("canvas");
      c.width = c.height = 128;
      const g = c.getContext("2d")!;
      const gr = g.createRadialGradient(64, 64, 8, 64, 64, 62);
      gr.addColorStop(0, "rgba(255,190,110,0.30)");
      gr.addColorStop(1, "rgba(255,190,110,0)");
      g.fillStyle = gr;
      g.fillRect(0, 0, 128, 128);
      return new THREE.CanvasTexture(c);
    })();
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(2.2, 48),
      new THREE.MeshBasicMaterial({ map: floorTex, transparent: true, depthWrite: false }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const pivot = new THREE.Group();
    scene.add(pivot);

    const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

    let yaw = 0.6;
    let dragging = false;
    let lastX = 0;
    let lastInteract = -Infinity;
    let raf = 0;
    let last = 0;
    let disposed = false;
    let needsRender = true;

    const resize = () => {
      const w = host.clientWidth || 1;
      const h = host.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // rower (promien ok. 1.15 m) ma zmiescic sie w pionie i w poziomie, wiec dystans z mniejszego fov
      const vfov = (camera.fov * Math.PI) / 180;
      const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
      const dist = 1.0 / Math.sin(Math.min(vfov, hfov) / 2);
      camera.position.set(0, 0.55 + dist * 0.28, dist * 0.96);
      camera.lookAt(0, 0.5, 0);
      camera.updateProjectionMatrix();
      needsRender = true;
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    const tick = (now: number) => {
      raf = 0;
      if (disposed || document.hidden) return; // ukryta karta: petla stoi, wznowi visibilitychange
      raf = requestAnimationFrame(tick);
      if (now - last < FRAME_MS) return;
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      const auto = !reduceMotion && !dragging && now - lastInteract > RESUME_AFTER_MS;
      if (auto) {
        yaw += AUTO_SPEED * dt;
        needsRender = true;
      }
      if (!needsRender) return;
      needsRender = false;
      pivot.rotation.y = yaw;
      renderer.render(scene, camera);
    };
    const start = () => {
      if (!raf && !disposed && !document.hidden) raf = requestAnimationFrame(tick);
    };
    const onVis = () => {
      if (document.hidden) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
      } else start();
    };
    document.addEventListener("visibilitychange", onVis);

    const onDown = (e: PointerEvent) => {
      dragging = true;
      lastX = e.clientX;
      lastInteract = performance.now();
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = "grabbing";
    };
    const onMove = (e: PointerEvent) => {
      if (!dragging) return;
      yaw += (e.clientX - lastX) * 0.012;
      lastX = e.clientX;
      lastInteract = performance.now();
      needsRender = true;
      start();
    };
    const onUp = () => {
      dragging = false;
      lastInteract = performance.now();
      canvas.style.cursor = "grab";
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);

    ctxRef.current = {
      scene,
      pivot,
      requestFrame: () => {
        needsRender = true;
        start();
      },
    };
    start();

    return () => {
      disposed = true;
      ctxRef.current = null;
      if (raf) cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVis);
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      blob.geometry.dispose();
      (blob.material as THREE.Material).dispose();
      floor.geometry.dispose();
      (floor.material as THREE.Material).dispose();
      blobTex.dispose();
      floorTex.dispose();
      renderer.dispose();
      canvas.remove();
    };
  }, []);

  // --- model roweru: przebudowa przy kazdej zmianie skladu
  useEffect(() => {
    const ctx = ctxRef.current;
    if (!ctx) return;
    let model: BikeModel | null = null;
    try {
      // createBikeModel wymaga dzis uniformow PS1 (przyciaganie wierzcholkow). Siatke ustawiamy
      // na bardzo gesta, wiec przyciaganie jest niewidoczne i podglad jest gladki. Gdy
      // drugi argument stanie sie opcjonalny (styl low-poly), wystarczy usunac te dwie linie.
      const ps1 = createPs1Uniforms();
      ps1.uGrid.value.set(8192, 8192);
      model = createBikeModel(build, ps1);
      // postac jezdzca ukrywamy: w garazu liczy sie rower (nazwy wezlow z rider.ts).
      // Twardy cien z modelu (MeshBasic) tez znika: mamy wlasny, miekki.
      model.group.traverse((o) => {
        if (/^(torso|head|thigh|shin|upper|fore)/i.test(o.name)) o.visible = false;
        if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) o.visible = false;
      });
      ctx.pivot.add(model.group);
    } catch {
      model = null;
    }
    ctx.requestFrame();
    return () => {
      if (model) {
        ctx.pivot.remove(model.group);
        model.dispose();
      }
    };
  }, [build]);

  if (failed) {
    return (
      <div className={`flex items-center justify-center ${className ?? ""}`} role="img" aria-label={t("erower.garage.previewLabel")}>
        <Bike className="h-24 w-24 text-amber-200/70" strokeWidth={1.2} aria-hidden="true" />
      </div>
    );
  }
  return <div ref={hostRef} className={className} role="img" aria-label={t("erower.garage.previewLabel")} />;
};

export default BikePreview;
