"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SiteHomeButton } from "@/components/SiteHomeButton";
import { SiteControls } from "@/components/SiteControls";
import { PageFooter } from "@/components/PageFooter";
import { TunnelGame as Engine, type TunnelState } from "@/lib/tunnel-engine";
import { useProjectPageTitle } from "@/hooks/use-page-title";

type Mode = "auto" | "pc" | "touch";
type Phase = "intro" | "playing" | "crashed";

const BEST_KEY = "pmc-tunnel-best";

const KEY_MAP: Record<string, { axis: "x" | "y"; value: number }> = {
  w: { axis: "y", value: 1 },
  s: { axis: "y", value: -1 },
  a: { axis: "x", value: -1 },
  d: { axis: "x", value: 1 },
};

const detectTouch = () =>
  typeof window !== "undefined" &&
  (window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0);

const INITIAL_STATE: TunnelState = {
  running: false, distance: 0, orbs: 0, orbScore: 0, speed: 0,
  zone: 0, zoneName: "SEKTOR ALFA", combo: 0, shield: false, nearMiss: false,
};

const TunnelGame = () => {
  useProjectPageTitle("tunel");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const heldRef = useRef<Set<string>>(new Set());
  const prevZoneRef = useRef(-1);
  const zoneTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [mode, setMode] = useState<Mode>("auto");
  const [autoTouch, setAutoTouch] = useState(false);
  const [phase, setPhase] = useState<Phase>("intro");
  const [stats, setStats] = useState<TunnelState>(INITIAL_STATE);
  const [best, setBest] = useState(0);
  const [stick, setStick] = useState<{ x: number; y: number } | null>(null);
  const [shake, setShake] = useState(false);
  const [zoneFlash, setZoneFlash] = useState<string | null>(null);

  const isTouch = mode === "auto" ? autoTouch : mode === "touch";

  useEffect(() => {
    setAutoTouch(detectTouch());
    try {
      setBest(Number(localStorage.getItem(BEST_KEY) || 0));
    } catch {
      /* storage unavailable */
    }
  }, []);

  // Banner nowej strefy
  useEffect(() => {
    if (!stats.running) return;
    const zone = stats.zone;
    if (zone !== prevZoneRef.current && zone > 0) {
      prevZoneRef.current = zone;
      setZoneFlash(stats.zoneName);
      if (zoneTimerRef.current) clearTimeout(zoneTimerRef.current);
      zoneTimerRef.current = setTimeout(() => setZoneFlash(null), 2600);
    }
  }, [stats.zone, stats.zoneName, stats.running]);

  const score = Math.round(stats.distance) + stats.orbScore;
  const multiplier = Math.min(5, 1 + Math.floor(stats.combo / 3));

  const handleCrash = useCallback(() => {
    setPhase("crashed");
    setShake(true);
    setTimeout(() => setShake(false), 500);
    setStats((s) => {
      const final = Math.round(s.distance) + s.orbScore;
      setBest((b) => {
        const next = Math.max(b, final);
        try { localStorage.setItem(BEST_KEY, String(next)); } catch { /* storage unavailable */ }
        return next;
      });
      return s;
    });
  }, []);

  // Silnik
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const engine = new Engine(canvas, setStats, handleCrash);
    engineRef.current = engine;
    const resize = () => engine.resize(wrap.clientWidth, wrap.clientHeight);
    resize();
    const obs = new ResizeObserver(resize);
    obs.observe(wrap);
    return () => { obs.disconnect(); engine.dispose(); engineRef.current = null; };
  }, [handleCrash]);

  // Klawiatura
  useEffect(() => {
    if (isTouch) return;
    const held = heldRef.current;

    const apply = () => {
      const engine = engineRef.current;
      if (!engine) return;
      let x = 0, y = 0;
      for (const key of held) {
        const e = KEY_MAP[key];
        if (!e) continue;
        if (e.axis === "x") x += e.value; else y += e.value;
      }
      engine.input = { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
    };

    const isTyping = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
    };

    const onDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (!KEY_MAP[key] || isTyping(e.target) || e.ctrlKey || e.altKey || e.metaKey) return;
      e.preventDefault(); held.add(key); apply();
    };
    const onUp = (e: KeyboardEvent) => { const key = e.key.toLowerCase(); if (!KEY_MAP[key]) return; held.delete(key); apply(); };
    const onBlur = () => { held.clear(); apply(); };

    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
      held.clear();
    };
  }, [isTouch]);

  // Dotyk — wirtualny drążek
  useEffect(() => {
    if (!isTouch) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    let originX = 0, originY = 0, active = false;
    const MAX = 60;
    const setInput = (x: number, y: number) => {
      const engine = engineRef.current;
      if (engine) engine.input = { x, y };
      setStick({ x, y });
    };

    const onDown = (e: PointerEvent) => { active = true; originX = e.clientX; originY = e.clientY; canvas.setPointerCapture(e.pointerId); setInput(0, 0); };
    const onMove = (e: PointerEvent) => {
      if (!active) return;
      setInput(
        Math.max(-MAX, Math.min(MAX, e.clientX - originX)) / MAX,
        -(Math.max(-MAX, Math.min(MAX, e.clientY - originY)) / MAX),
      );
    };
    const onUp = (e: PointerEvent) => { active = false; if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId); setInput(0, 0); setStick(null); };

    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    return () => {
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
    };
  }, [isTouch]);

  // Karta w tle
  useEffect(() => {
    const onVis = () => { if (document.hidden && phase === "playing") { engineRef.current?.stop(); setPhase("crashed"); } };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [phase]);

  const startGame = () => {
    heldRef.current.clear();
    prevZoneRef.current = -1;
    setZoneFlash(null);
    engineRef.current?.start();
    setPhase("playing");
  };

  return (
    <div className="bg-[#05060f] text-sky-100 min-h-screen p-4 pt-16 sm:pt-4">
      <SiteHomeButton />
      <SiteControls />

      <div className="container mx-auto max-w-3xl">
        <header className="text-center mb-3">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-[0.25em] uppercase text-sky-300">Tunel</h1>
          <p className="text-sm text-sky-200/60 mt-1">
            Przelatuj przez bramki, zbieraj kryształy.
            {stats.zone > 0 && <span className="ml-1 text-sky-400/70">Strefa {stats.zone + 1}/4</span>}
          </p>
        </header>

        {/* HUD */}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-sm font-mono">
          <span>DYSTANS <span className="text-sky-200">{Math.round(stats.distance)}</span> m</span>
          <span className="flex items-center gap-1.5">
            <span className="text-amber-300">🟡 {stats.orbs}</span>
            {multiplier > 1 && (
              <span className="text-[10px] bg-amber-500/25 text-amber-300 px-1.5 py-0.5 rounded font-bold">×{multiplier}</span>
            )}
            {stats.shield && (
              <span className="text-cyan-300 text-xs ml-1">🛡</span>
            )}
          </span>
          <span className="text-sky-200/50">REKORD {best}</span>
        </div>

        {/* Canvas */}
        <div
          ref={wrapRef}
          className={`relative w-full h-[75svh] sm:h-auto sm:aspect-video rounded-lg overflow-hidden border-2 transition-colors duration-200 ${
            stats.nearMiss ? "border-yellow-400/70" : "border-sky-900/70"
          } ${shake ? "tunnel-crash-shake" : ""}`}
        >
          <canvas ref={canvasRef} className="block w-full h-full touch-none select-none" />

          {/* Banner nowej strefy */}
          {zoneFlash && phase === "playing" && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center zone-flash-banner">
              <div className="text-center px-4">
                <div className="text-[10px] font-mono tracking-[0.3em] text-white/50 mb-1 uppercase">Nowa strefa</div>
                <div
                  className="text-2xl sm:text-3xl font-bold tracking-widest uppercase"
                  style={{ color: "#fff", textShadow: "0 0 24px rgba(100,220,255,0.9), 0 0 48px rgba(100,220,255,0.4)" }}
                >
                  {zoneFlash}
                </div>
              </div>
            </div>
          )}

          {/* Wirtualny drążek */}
          {isTouch && stick && phase === "playing" && (
            <div className="pointer-events-none absolute bottom-6 left-1/2 -translate-x-1/2 w-20 h-20 rounded-full border border-sky-400/35">
              <div
                className="absolute w-8 h-8 rounded-full bg-sky-400/55 left-1/2 top-1/2"
                style={{ transform: `translate(calc(-50% + ${stick.x * 22}px), calc(-50% + ${-stick.y * 22}px))` }}
              />
            </div>
          )}

          {/* Intro / game over */}
          {phase !== "playing" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-black/85 text-center px-6">
              {phase === "intro" ? (
                <>
                  <div>
                    <p className="text-xl font-bold text-sky-300 mb-1">GOTOWY DO STARTU?</p>
                    <p className="text-sm text-sky-100/70 max-w-sm">
                      {isTouch
                        ? "Przytrzymaj palec i przesuwaj — statek leci za drążkiem."
                        : "Steruj W A S D. Unikaj ostrzy, zbieraj kryształy i tarcze."}
                    </p>
                  </div>
                  <div className="flex gap-5 text-xs text-sky-200/50 font-mono">
                    <span>🟡 kryształ = 50 pkt</span>
                    <span>🛡 tarcza = 1 ocalenie</span>
                  </div>
                  <div className="text-[10px] text-sky-200/35 font-mono">4 strefy · coraz szybciej · bramki zaczynają wirować</div>
                  <Button onClick={startGame} className="mt-1">Start</Button>
                </>
              ) : (
                <>
                  <p className="text-xl font-bold text-rose-400">ROZBICIE</p>
                  <div className="font-mono text-sky-100 text-center space-y-1">
                    <p>{Math.round(stats.distance)} m · {stats.orbs} kryształów</p>
                    <p><span className="text-amber-300 text-lg font-bold">{score} pkt</span></p>
                    <p className="text-xs text-sky-300/50">Strefa: {stats.zoneName}</p>
                  </div>
                  {score >= best && score > 0 && (
                    <p className="text-sm font-bold text-amber-300">✦ Nowy rekord! ✦</p>
                  )}
                  <Button onClick={startGame}>Jeszcze raz</Button>
                </>
              )}
            </div>
          )}
        </div>

        {/* Dolne kontrolki */}
        <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-sky-200/50">Sterowanie:</span>
            {(["auto", "pc", "touch"] as Mode[]).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
                className={`px-3 py-1 rounded-full border text-xs transition-colors ${
                  mode === m
                    ? "bg-sky-400 text-slate-900 border-sky-400 font-semibold"
                    : "border-sky-800 text-sky-200 hover:bg-sky-900/40"
                }`}
              >
                {m === "auto" ? `Auto (${autoTouch ? "dotyk" : "klawisz"})` : m === "pc" ? "Klawiatura" : "Dotyk"}
              </button>
            ))}
          </div>
          <span className="text-xs text-sky-200/35 font-mono">{Math.round(stats.speed)} j/s</span>
        </div>

        <PageFooter />
      </div>
    </div>
  );
};

export default TunnelGame;
