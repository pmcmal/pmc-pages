import { Suspense, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useVisualTheme } from "@/hooks/use-visual-theme";
import { getVisualTheme, type BackdropKind } from "@/lib/themes";
import { getUnderlay, isUnderlay, type UnderlayKind } from "@/lib/backdrop-loaders";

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

function Underlay({ kind, paused }: { kind: UnderlayKind; paused: boolean }) {
  const Layer = getUnderlay(kind);
  return (
    <Suspense fallback={null}>
      <Layer paused={paused} />
    </Suspense>
  );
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

const OVERLAYS: BackdropKind[] = ["scanlines", "crt", "paper"];

export const ThemeBackdrop = () => {
  const { visualTheme } = useVisualTheme();
  const paused = usePageHidden();
  const kind = getVisualTheme(visualTheme).backdrop;

  if (kind === "none" || typeof document === "undefined") return null;

  const pausedAttr = paused ? { "data-paused": "" } : {};
  return createPortal(
    <>
      {isUnderlay(kind) && (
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
