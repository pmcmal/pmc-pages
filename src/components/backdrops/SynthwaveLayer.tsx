import { useEffect, useRef } from "react";

// Warstwa tla motywu ladowana leniwie przez ThemeBackdrop (osobny chunk na motyw).

function reducedMotion() {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Synthwave: niebo, slonce z paskami i gory rysujemy raz do bufora (przy
// zmianie rozmiaru/trybu), a co klatke tylko przewijamy siatke podlogi -
// kilkadziesiat linii, wiec koszt klatki jest pomijalny.
const SynthwaveCanvas = ({ paused }: { paused: boolean }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let w = 0;
    let h = 0;
    let dpr = 1;
    let horizon = 0;
    let dark = document.documentElement.classList.contains("dark");
    const staticLayer = document.createElement("canvas");
    let raf = 0;
    let last = 0;
    const still = reducedMotion();

    const paintStatic = () => {
      const sctx = staticLayer.getContext("2d");
      if (!sctx) return;
      staticLayer.width = canvas.width;
      staticLayer.height = canvas.height;
      sctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const sky = sctx.createLinearGradient(0, 0, 0, horizon);
      if (dark) {
        sky.addColorStop(0, "#0b0420");
        sky.addColorStop(0.55, "#2a0b4a");
        sky.addColorStop(1, "#6b1a6e");
      } else {
        sky.addColorStop(0, "#f3e1ff");
        sky.addColorStop(0.6, "#ffd3e8");
        sky.addColorStop(1, "#ffc9a8");
      }
      sctx.fillStyle = sky;
      sctx.fillRect(0, 0, w, horizon);

      // Gwiazdy tylko w ciemnym - stale ziarno, zeby nie migotaly przy resize.
      if (dark) {
        let seed = 7;
        const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
        sctx.fillStyle = "rgba(255,255,255,0.8)";
        for (let i = 0; i < 90; i++) {
          const r = rnd() * 1.3 + 0.2;
          sctx.globalAlpha = 0.3 + rnd() * 0.6;
          sctx.fillRect(rnd() * w, rnd() * horizon * 0.85, r, r);
        }
        sctx.globalAlpha = 1;
      }

      // Slonce z poziomymi szczelinami w dolnej polowie.
      const sunR = Math.min(w * 0.22, h * 0.24, 220);
      const sunY = horizon - sunR * 0.35;
      const sun = sctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
      sun.addColorStop(0, dark ? "#ffe66d" : "#ffd36b");
      sun.addColorStop(0.5, dark ? "#ff8a3d" : "#ff8f6b");
      sun.addColorStop(1, dark ? "#ff2fa0" : "#ff5fa8");
      sctx.save();
      sctx.beginPath();
      sctx.arc(w / 2, sunY, sunR, 0, Math.PI * 2);
      sctx.clip();
      sctx.globalAlpha = dark ? 0.75 : 0.6;
      sctx.fillStyle = sun;
      sctx.fillRect(w / 2 - sunR, sunY - sunR, sunR * 2, sunR * 2);
      sctx.globalAlpha = 1;
      sctx.globalCompositeOperation = "destination-out";
      for (let i = 0; i < 7; i++) {
        const t = i / 7;
        const y = sunY + sunR * (0.05 + t * 0.95);
        sctx.fillRect(w / 2 - sunR, y, sunR * 2, 2 + t * 7);
      }
      sctx.restore();

      // Pasmo gor na horyzoncie.
      sctx.beginPath();
      sctx.moveTo(0, horizon);
      const peaks = 9;
      for (let i = 0; i <= peaks; i++) {
        const x = (i / peaks) * w;
        const height = (Math.sin(i * 2.1) * 0.5 + 0.7) * Math.min(70, h * 0.08);
        sctx.lineTo(x, horizon - (i % 2 === 0 ? height * 0.35 : height));
      }
      sctx.lineTo(w, horizon);
      sctx.closePath();
      sctx.fillStyle = dark ? "#1a0630" : "#e9b6d8";
      sctx.fill();
      sctx.strokeStyle = dark ? "rgba(255,62,165,0.55)" : "rgba(200,40,130,0.35)";
      sctx.lineWidth = 1;
      sctx.stroke();

      // Podloga.
      const floor = sctx.createLinearGradient(0, horizon, 0, h);
      floor.addColorStop(0, dark ? "#1a0630" : "#ffe3ef");
      floor.addColorStop(1, dark ? "#07020f" : "#fff4ea");
      sctx.fillStyle = floor;
      sctx.fillRect(0, horizon, w, h - horizon);
    };

    const resize = () => {
      // DPR max 1.5: roznica w ostrosci siatki jest niewidoczna, a pikseli
      // do zapelnienia na ekranach 3x jest 4x mniej.
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = window.innerWidth;
      h = window.innerHeight;
      horizon = Math.round(h * 0.62);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      paintStatic();
    };

    const draw = (time: number) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(staticLayer, 0, 0);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const lineColor = dark ? "rgba(255,62,165,0.75)" : "rgba(214,40,140,0.45)";
      const cx = w / 2;
      const depth = h - horizon;
      ctx.strokeStyle = lineColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      // Linie zbiegajace sie w punkcie zbiegu na horyzoncie.
      const spread = w * 2.2;
      for (let i = -14; i <= 14; i++) {
        const xb = cx + (i / 14) * spread;
        ctx.moveTo(cx + (i / 14) * w * 0.06, horizon);
        ctx.lineTo(xb, h);
      }
      // Poziome linie: perspektywa 1/z, przesuw w czasie daje "jazde".
      const phase = still ? 0.35 : ((time / 1000) * 0.45) % 1;
      for (let i = 0; i < 16; i++) {
        const z = (i + 1 - phase) / 16;
        const y = horizon + depth * Math.pow(z, 2.2);
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
      }
      ctx.stroke();

      // Poswiata horyzontu.
      const glow = ctx.createLinearGradient(0, horizon - 2, 0, horizon + 40);
      glow.addColorStop(0, dark ? "rgba(255,62,165,0.55)" : "rgba(255,120,180,0.4)");
      glow.addColorStop(1, "rgba(255,62,165,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, horizon - 2, w, 42);
    };

    const loop = (time: number) => {
      raf = requestAnimationFrame(loop);
      // ~30 kl/s wystarczy do plynnego przesuwu siatki, a polowi prace GPU.
      if (time - last < 32) return;
      last = time;
      draw(time);
    };

    resize();
    draw(performance.now());
    if (!still && !paused) raf = requestAnimationFrame(loop);

    const onResize = () => {
      resize();
      draw(performance.now());
    };
    window.addEventListener("resize", onResize);

    // Przelaczenie jasny/ciemny = przemalowanie bufora.
    const mo = new MutationObserver(() => {
      const nowDark = document.documentElement.classList.contains("dark");
      if (nowDark !== dark) {
        dark = nowDark;
        paintStatic();
        draw(performance.now());
      }
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      mo.disconnect();
    };
  }, [paused]);

  return <canvas ref={ref} className="synth-canvas" aria-hidden />;
};

const SynthwaveLayer = ({ paused }: { paused: boolean }) => (
  <>
    <SynthwaveCanvas paused={paused} />
    <div className="synth-scrim" />
  </>
);

export default SynthwaveLayer;
