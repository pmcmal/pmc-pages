import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useVisualTheme } from "@/hooks/use-visual-theme";
import { getVisualTheme, type BackdropKind } from "@/lib/themes";

// Globalne dekoracje motywu. Montowane z SiteControls (jest na kazdej
// podstronie), renderowane portalem do <body>, zeby zaden przodek z
// transform/filter nie zlapal fixed-a ani z-indexu. Style - src/themes.css.
//
// Wydajnosc: animacje to wylacznie transform/opacity (kompozytor), jedyny
// canvas (Synthwave) ma limit DPR i ~30 kl/s, a przy ukrytej karcie wszystko
// stoi. prefers-reduced-motion = statyczna klatka / zatrzymany CSS.

function usePageHidden() {
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  useEffect(() => {
    const onChange = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return hidden;
}

function reducedMotion() {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Bokeh rozrzucony recznie (a nie losowo), zeby uklad byl stabilny miedzy
// podstronami i nie skakal przy kazdej nawigacji.
const BOKEH = [
  { x: "8%", y: "18%", s: "90px", d: "14s", delay: "-2s" },
  { x: "78%", y: "12%", s: "140px", d: "18s", delay: "-6s" },
  { x: "62%", y: "62%", s: "70px", d: "12s", delay: "-1s" },
  { x: "20%", y: "70%", s: "120px", d: "20s", delay: "-9s" },
  { x: "88%", y: "78%", s: "60px", d: "11s", delay: "-4s" },
  { x: "40%", y: "34%", s: "50px", d: "16s", delay: "-7s" },
  { x: "4%", y: "48%", s: "40px", d: "13s", delay: "-3s" },
  { x: "52%", y: "86%", s: "100px", d: "22s", delay: "-11s" },
  { x: "70%", y: "38%", s: "36px", d: "10s", delay: "-5s" },
  { x: "30%", y: "8%", s: "64px", d: "17s", delay: "-8s" },
];

const AeroLayer = () => (
  <>
    <div className="aero-sky" />
    <div className="aero-ribbon aero-ribbon-1" />
    <div className="aero-ribbon aero-ribbon-2" />
    {BOKEH.map((b, i) => (
      <span
        key={i}
        className="aero-bokeh"
        style={{ "--x": b.x, "--y": b.y, "--s": b.s, "--d": b.d, "--delay": b.delay } as CSSProperties}
      />
    ))}
  </>
);

const AuroraLayer = () => (
  <div className="aurora-mesh">
    <span className="aurora-blob aurora-blob-1" />
    <span className="aurora-blob aurora-blob-2" />
    <span className="aurora-blob aurora-blob-3" />
    <span className="aurora-blob aurora-blob-4" />
  </div>
);

const BlueprintLayer = () => (
  <>
    <div className="bp-grid" />
    {/* Kolo zebate z wymiarami - czysta kreska, bez wypelnien. */}
    <svg className="bp-art bp-art-1" viewBox="0 0 400 300" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
      <circle cx="200" cy="140" r="90" />
      <circle cx="200" cy="140" r="62" strokeDasharray="6 4" />
      <circle cx="200" cy="140" r="18" />
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        const x1 = 200 + Math.cos(a) * 90;
        const y1 = 140 + Math.sin(a) * 90;
        const x2 = 200 + Math.cos(a) * 104;
        const y2 = 140 + Math.sin(a) * 104;
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth="6" strokeLinecap="square" />;
      })}
      <line x1="80" y1="140" x2="320" y2="140" strokeDasharray="14 4 2 4" />
      <line x1="200" y1="20" x2="200" y2="260" strokeDasharray="14 4 2 4" />
      <line x1="96" y1="270" x2="304" y2="270" />
      <line x1="96" y1="262" x2="96" y2="278" />
      <line x1="304" y1="262" x2="304" y2="278" />
      <path d="M96 270l10-4v8zM304 270l-10-4v8z" fill="currentColor" />
      <text x="200" y="292" fontSize="12" textAnchor="middle">Ø 208</text>
      <rect x="300" y="8" width="96" height="44" />
      <line x1="300" y1="26" x2="396" y2="26" />
      <text x="306" y="21" fontSize="10">PMC / ARK. 01</text>
      <text x="306" y="42" fontSize="10">SKALA 1:1</text>
    </svg>
    <svg className="bp-art bp-art-2" viewBox="0 0 200 200" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden>
      <rect x="30" y="30" width="140" height="100" />
      <line x1="30" y1="30" x2="170" y2="130" strokeDasharray="4 4" />
      <line x1="170" y1="30" x2="30" y2="130" strokeDasharray="4 4" />
      <circle cx="100" cy="80" r="24" />
      <line x1="30" y1="150" x2="170" y2="150" />
      <path d="M30 150l8-3v6zM170 150l-8-3v6z" fill="currentColor" />
      <text x="100" y="166" fontSize="11" textAnchor="middle">140</text>
      <line x1="185" y1="30" x2="185" y2="130" />
      <text x="192" y="84" fontSize="11">100</text>
    </svg>
  </>
);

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

function Underlay({ kind, paused }: { kind: BackdropKind; paused: boolean }) {
  switch (kind) {
    case "aero":
      return <AeroLayer />;
    case "aurora":
      return <AuroraLayer />;
    case "blueprint":
      return <BlueprintLayer />;
    case "synthwave":
      return (
        <>
          <SynthwaveCanvas paused={paused} />
          <div className="synth-scrim" />
        </>
      );
    default:
      return null;
  }
}

function Overlay({ kind }: { kind: BackdropKind }) {
  switch (kind) {
    case "scanlines":
      return <div className="y2k-scanlines" />;
    case "crt":
      return (
        <>
          <div className="crt-vignette" />
          <div className="crt-scanlines" />
          <div className="crt-sweep" />
        </>
      );
    case "paper":
      return (
        <>
          <div className="paper-light" />
          <div className="paper-grain" />
        </>
      );
    default:
      return null;
  }
}

const UNDERLAYS: BackdropKind[] = ["aero", "aurora", "blueprint", "synthwave"];
const OVERLAYS: BackdropKind[] = ["scanlines", "crt", "paper"];

export const ThemeBackdrop = () => {
  const { visualTheme } = useVisualTheme();
  const paused = usePageHidden();
  const kind = getVisualTheme(visualTheme).backdrop;

  if (kind === "none" || typeof document === "undefined") return null;

  const pausedAttr = paused ? { "data-paused": "" } : {};
  return createPortal(
    <>
      {UNDERLAYS.includes(kind) && (
        <div className="theme-underlay" data-backdrop={kind} aria-hidden {...pausedAttr}>
          <Underlay kind={kind} paused={paused} />
        </div>
      )}
      {OVERLAYS.includes(kind) && (
        <div className="theme-overlay" data-backdrop={kind} aria-hidden {...pausedAttr}>
          <Overlay kind={kind} />
        </div>
      )}
    </>,
    document.body,
  );
};
