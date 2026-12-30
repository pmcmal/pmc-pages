// Widok jazdy testowej: canvas 3D, HUD, pauza i sterowanie dotykiem. Petla
// requestAnimationFrame ze stalym krokiem symulacji (1/60 s, max 5 krokow na
// klatke), a HUD pisze prosto do elementow DOM przez refy (bez re-renderu Reacta
// 60 razy na sekunde). React odswieza sie tylko przy zdarzeniach: pauza,
// komunikat, zmiana jakosci.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Minus, Pause, Plus, Volume2, VolumeX } from "lucide-react";
import { RideInputController } from "../input";
import { RideAudio, loadSoundEnabled, storeSoundEnabled } from "../render/audio";
import type { QualityLevel } from "../render/quality";
import { RideScene } from "../render/scene";
import { toGameKm, toGameMeters } from "../scale";
import { createRide, stepRide, summarize } from "../sim/ride";
import type { Track } from "../track";
import type { BikeBuild, BikeStats, RideContext, RideState, RideSummary } from "../types";

export interface RideViewProps {
  build: BikeBuild;
  stats: BikeStats;
  track: Track;
  onFinish: (summary: RideSummary) => void;
  onQuit: () => void;
}

const STEP = 1 / 60;
const MAX_STEPS = 5;
const HUD_INTERVAL = 110; // ms

const detectTouch = () =>
  typeof window !== "undefined" &&
  (window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0);

interface Message {
  id: number;
  text: string;
}

/** Elementy HUD zapisywane przez refy (patrz updateHud). */
interface HudEls {
  pct?: HTMLElement | null;
  bar?: HTMLElement | null;
  wh?: HTMLElement | null;
  speed?: HTMLElement | null;
  km?: HTMLElement | null;
  assist?: HTMLElement | null;
  stamina?: HTMLElement | null;
  power?: HTMLElement | null;
  next?: HTMLElement | null;
}

// Dystans z toru jest w metrach swiata; gracz widzi jednostki gry (scale.ts).
const fmtDistance = (worldM: number) => {
  const m = toGameMeters(worldM);
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
};

export const RideView = ({ build, stats, track, onFinish, onQuit }: RideViewProps) => {
  const { t } = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const hud = useRef<HudEls>({});
  const resumeRef = useRef<HTMLButtonElement>(null);
  const controllerRef = useRef<RideInputController | null>(null);
  const audioRef = useRef<RideAudio | null>(null);
  const pausedRef = useRef(false);
  const finishRef = useRef<() => void>(() => undefined);
  const propsRef = useRef({ build, stats, track, onFinish });
  propsRef.current = { build, stats, track, onFinish };
  const tRef = useRef(t);
  tRef.current = t;

  const [paused, setPausedState] = useState(false);
  const [sound, setSound] = useState(loadSoundEnabled);
  const [failed, setFailed] = useState(false);
  const [quality, setQuality] = useState<QualityLevel>("medium");
  const [messages, setMessages] = useState<Message[]>([]);
  const [touch] = useState(detectTouch);
  const [portrait, setPortrait] = useState(false);
  const msgId = useRef(0);
  const lastMsg = useRef({ text: "", at: 0 });
  const msgTimers = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  const placeNames = useMemo(() => {
    const names: Record<string, string> = {
      plots: t("erower.places.plots"),
      village: t("erower.places.village"),
    };
    for (const cp of track.checkpoints) names[cp.id] = t(cp.nameKey);
    return names;
    // jezyk zmieniony w trakcie jazdy nie przebudowuje tablic - dotyczy nastepnej jazdy
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [track]);

  const pushMessage = useCallback((text: string) => {
    const now = performance.now();
    if (lastMsg.current.text === text && now - lastMsg.current.at < 1200) return;
    lastMsg.current = { text, at: now };
    const id = ++msgId.current;
    setMessages((m) => [...m.slice(-2), { id, text }]);
    msgTimers.current.push(
      setTimeout(() => setMessages((m) => m.filter((x) => x.id !== id)), 2800),
    );
  }, []);

  const setPaused = useCallback((value: boolean) => {
    pausedRef.current = value;
    setPausedState(value);
    controllerRef.current?.setEnabled(!value);
    audioRef.current?.setPaused(value);
  }, []);

  // ---------------------------------------------------------------- petla gry

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const { build: b, stats: st, track: tr } = propsRef.current;
    const ctx: RideContext = { stats: st, track: tr };

    const canvas = document.createElement("canvas");
    canvas.className = "block"; // rozmiar i polozenie ustawia RideScene (calkowite skalowanie)
    canvas.style.imageRendering = "pixelated";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", tRef.current("erower.ride.canvasLabel"));
    host.appendChild(canvas);

    // Tylko dev (w buildzie znika): ?start=<m> zaczyna jazde dalej na trasie, ?q=low|medium|high
    // blokuje jakosc. Pozwala ogladac swiat (sklep, wiatrak, miasto) bez godzin jazdy.
    const dbg = import.meta.env.DEV ? new URLSearchParams(window.location.search) : null;
    const dbgQuality = dbg?.get("q");
    let scene: RideScene;
    try {
      scene = new RideScene({
        canvas,
        track: tr,
        build: b,
        placeNames,
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        fixedQuality: dbgQuality === "low" || dbgQuality === "medium" || dbgQuality === "high" ? dbgQuality : undefined,
        onQualityChange: setQuality,
      });
    } catch {
      host.removeChild(canvas);
      setFailed(true);
      return;
    }
    setQuality(scene.quality);

    const state: RideState = createRide(ctx);
    const dbgStart = Number(dbg?.get("start"));
    if (dbgStart > 0) state.s = dbgStart;
    const controller = new RideInputController({
      onPause: () => setPaused(!pausedRef.current),
      initialAssist: state.assist,
    });
    controllerRef.current = controller;
    controller.attach();
    const audio = new RideAudio(loadSoundEnabled());
    audioRef.current = audio;
    audio.unlock();
    const unlock = () => audio.unlock();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);

    const resize = () => {
      scene.resize(host.clientWidth || 640, host.clientHeight || 360);
      if (pausedRef.current) scene.redraw();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    const onVisibility = () => {
      if (document.hidden) setPaused(true);
    };
    document.addEventListener("visibilitychange", onVisibility);

    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let lastHud = 0;
    let done = false;
    let input = controller.read();

    const finish = () => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      propsRef.current.onFinish(summarize(state, ctx));
    };
    finishRef.current = finish;

    const handleEvent = (ev: string) => {
      const tt = tRef.current;
      audio.event(ev);
      if (ev === "pothole") {
        scene.impulse(1);
        pushMessage(tt("erower.ride.msg.pothole"));
      } else if (ev === "bump") {
        scene.impulse(0.5);
        pushMessage(tt("erower.ride.msg.bump"));
      } else if (ev === "puddle") pushMessage(tt("erower.ride.msg.puddle"));
      else if (ev === "battery:20") pushMessage(tt("erower.ride.msg.battery20"));
      else if (ev === "battery:5") pushMessage(tt("erower.ride.msg.battery5"));
      else if (ev === "battery:empty") pushMessage(tt("erower.ride.msg.batteryEmpty"));
      else if (ev === "tired") pushMessage(tt("erower.ride.msg.tired"));
      else if (ev.startsWith("checkpoint:")) {
        const id = ev.slice("checkpoint:".length);
        const cp = tr.checkpoints.find((c) => c.id === id);
        pushMessage(tt("erower.ride.msg.checkpoint", { name: placeNames[id] ?? id, km: cp ? Math.round(toGameKm(cp.s)) : "" }));
      }
    };

    const updateHud = () => {
      const h = hud.current;
      const cap = Math.max(1, st.energyWh);
      const pct = Math.max(0, Math.min(100, (state.energyWh / cap) * 100));
      if (h.pct) h.pct.textContent = `${Math.round(pct)}%`;
      if (h.bar) {
        h.bar.style.width = `${pct}%`;
        h.bar.style.background = pct < 5 ? "#ef4444" : pct < 20 ? "#f59e0b" : "#4ade80";
      }
      if (h.wh) h.wh.textContent = String(Math.round(state.energyWh));
      if (h.speed) h.speed.textContent = String(Math.round(state.speed * 3.6));
      if (h.km) h.km.textContent = toGameKm(state.s).toFixed(2);
      if (h.assist) h.assist.textContent = `${state.assist}/5`;
      if (h.stamina) h.stamina.style.width = `${Math.max(0, Math.min(1, state.stamina)) * 100}%`;
      if (h.power) h.power.textContent = String(Math.round(state.motorPower));
      if (h.next) {
        const next = tr.checkpoints.find((c) => c.s > state.s);
        h.next.textContent = next ? `${placeNames[next.id] ?? next.id} · ${fmtDistance(next.s - state.s)}` : tRef.current("erower.ride.hud.nextNone");
      }
    };
    updateHud();

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const frameDt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (pausedRef.current || done) return;

      acc += frameDt;
      let steps = 0;
      while (acc >= STEP && steps < MAX_STEPS) {
        input = controller.read();
        stepRide(state, input, STEP, ctx);
        for (const ev of state.events) handleEvent(ev);
        acc -= STEP;
        steps++;
        if (state.finished) break;
      }
      if (steps === MAX_STEPS) acc = 0; // po dlugiej przerwie nie nadganiamy

      scene.frame(state, input, frameDt);
      audio.update(state, st.maxWheelPower);
      if (now - lastHud > HUD_INTERVAL) {
        lastHud = now;
        updateHud();
      }
      if (state.finished) finish();
    };
    raf = requestAnimationFrame(tick);

    return () => {
      done = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      controller.detach();
      controllerRef.current = null;
      audio.dispose();
      audioRef.current = null;
      scene.dispose();
      if (canvas.parentNode === host) host.removeChild(canvas);
      for (const id of msgTimers.current) clearTimeout(id);
      msgTimers.current = [];
    };
    // petla startuje raz na montowanie: dane roweru i trasy sa w propsRef
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------- pozostale efekty

  useEffect(() => {
    if (paused) resumeRef.current?.focus();
  }, [paused]);

  useEffect(() => {
    if (!touch) return;
    const mq = window.matchMedia("(orientation: portrait)");
    const on = () => setPortrait(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [touch]);

  const toggleSound = () => {
    const next = !sound;
    setSound(next);
    storeSoundEnabled(next);
    audioRef.current?.setEnabled(next);
  };

  // Tab krazy po przyciskach okna pauzy (modal bez zewnetrznej biblioteki).
  const trapTab = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Tab") return;
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("button"));
    if (!items.length) return;
    const first = items[0];
    const lastEl = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      lastEl.focus();
    } else if (!e.shiftKey && document.activeElement === lastEl) {
      e.preventDefault();
      first.focus();
    }
  };

  if (failed) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1a1612] p-6 text-center text-amber-50">
        <div className="max-w-md space-y-4">
          <h2 className="text-xl font-bold">{t("erower.ride.error.title")}</h2>
          <p className="text-sm opacity-80">{t("erower.ride.error.body")}</p>
          <button type="button" onClick={onQuit} className="rounded bg-amber-500 px-4 py-2 font-semibold text-black">
            {t("erower.ride.error.back")}
          </button>
        </div>
      </div>
    );
  }

  const setRef = (key: keyof HudEls) => (el: HTMLElement | null) => {
    hud.current[key] = el;
  };
  const chip = "rounded bg-black/45 px-2 py-1 backdrop-blur-[1px]";

  return (
    <div className="fixed inset-0 z-50 select-none overflow-hidden bg-black text-white" style={{ touchAction: "none" }}>
      <div ref={hostRef} className="absolute inset-0 overflow-hidden" />

      {/* HUD */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start gap-2 p-2 text-xs font-semibold [text-shadow:0_1px_2px_#000] sm:text-sm">
        <div className={chip} aria-label={t("erower.ride.hud.battery")}>
          <div className="flex items-baseline gap-2">
            <span className="opacity-80">{t("erower.ride.hud.battery")}</span>
            <span ref={setRef("pct")} className="text-base font-bold tabular-nums">100%</span>
            <span className="opacity-80 tabular-nums"><span ref={setRef("wh")}>0</span> {t("erower.ride.hud.wh")}</span>
          </div>
          <div className="mt-1 h-2 w-36 overflow-hidden rounded-sm bg-white/25 sm:w-44">
            <div ref={setRef("bar")} className="h-full w-full" style={{ background: "#4ade80" }} />
          </div>
        </div>
        <div className={chip}>
          <span ref={setRef("speed")} className="text-xl font-bold tabular-nums sm:text-2xl">0</span>{" "}
          <span className="opacity-80">{t("erower.ride.hud.kmh")}</span>
        </div>
        <div className={chip}>
          <span className="opacity-80">{t("erower.ride.hud.distance")} </span>
          <span ref={setRef("km")} className="tabular-nums">0.00</span> {t("erower.ride.hud.km")}
        </div>
        <div className={chip}>
          <span className="opacity-80">{t("erower.ride.hud.assist")} </span>
          <span ref={setRef("assist")} className="tabular-nums">2/5</span>
        </div>
        <div className={chip}>
          <span className="opacity-80">{t("erower.ride.hud.power")} </span>
          <span ref={setRef("power")} className="tabular-nums">0</span> {t("erower.ride.hud.watt")}
        </div>
        <div className={`${chip} min-w-[7rem]`}>
          <div className="opacity-80">{t("erower.ride.hud.stamina")}</div>
          <div className="mt-1 h-2 overflow-hidden rounded-sm bg-white/25">
            <div ref={setRef("stamina")} className="h-full w-full bg-sky-300" />
          </div>
        </div>
        <div className={`${chip} max-w-[60vw]`}>
          <span className="opacity-80">{t("erower.ride.hud.next")}: </span>
          <span ref={setRef("next")} />
        </div>
      </div>

      {/* Przycisk pauzy */}
      <button
        type="button"
        onClick={() => setPaused(true)}
        aria-label={t("erower.ride.hud.pause")}
        title={`${t("erower.ride.hud.pause")} (Esc)`}
        className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded bg-black/55 text-white hover:bg-black/75 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300"
      >
        <Pause className="h-5 w-5" aria-hidden />
      </button>

      {/* Komunikaty zdarzen */}
      <div aria-live="polite" className="pointer-events-none absolute inset-x-0 top-1/4 flex flex-col items-center gap-1">
        {messages.map((m) => (
          <div key={m.id} className="rounded bg-black/60 px-3 py-1 text-lg font-bold text-amber-200 [text-shadow:0_1px_2px_#000] sm:text-2xl">
            {m.text}
          </div>
        ))}
      </div>

      {touch && portrait && (
        <div className="pointer-events-none absolute inset-x-0 top-16 mx-auto w-fit max-w-[90vw] rounded bg-amber-300 px-3 py-2 text-center text-sm font-semibold text-black">
          {t("erower.ride.rotate")}
        </div>
      )}

      {touch && !paused && <TouchControls controllerRef={controllerRef} />}

      {paused && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/70 p-4" onKeyDown={trapTab}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="erower-pause-title"
            className="w-full max-w-md space-y-4 rounded-lg bg-[#2a221a] p-5 text-amber-50 shadow-xl"
          >
            <h2 id="erower-pause-title" className="text-2xl font-bold">{t("erower.ride.pause.title")}</h2>
            <div className="flex flex-col gap-2">
              <button
                ref={resumeRef}
                type="button"
                onClick={() => setPaused(false)}
                className="rounded bg-amber-500 px-4 py-3 text-base font-bold text-black hover:bg-amber-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
              >
                {t("erower.ride.pause.resume")}
              </button>
              <button
                type="button"
                onClick={() => finishRef.current()}
                className="rounded border border-amber-200/50 px-4 py-3 text-base font-semibold hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
              >
                {t("erower.ride.pause.finish")}
                <span className="block text-xs font-normal opacity-70">{t("erower.ride.pause.finishHint")}</span>
              </button>
              <button
                type="button"
                onClick={toggleSound}
                aria-pressed={sound}
                className="flex items-center justify-center gap-2 rounded border border-amber-200/30 px-4 py-2 text-sm hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
              >
                {sound ? <Volume2 className="h-4 w-4" aria-hidden /> : <VolumeX className="h-4 w-4" aria-hidden />}
                {sound ? t("erower.ride.pause.soundOn") : t("erower.ride.pause.soundOff")}
              </button>
            </div>
            <div className="space-y-1 text-xs opacity-80">
              <p className="font-semibold">{t("erower.ride.pause.controlsTitle")}</p>
              <p>{t("erower.ride.pause.keys")}</p>
              <p>{t("erower.ride.pause.pad")}</p>
              <p>{t("erower.ride.pause.touch")}</p>
              <p className="opacity-70">{t(`erower.ride.quality.${quality}`)}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ------------------------------------------------------------------ dotyk

interface TouchControlsProps {
  controllerRef: React.MutableRefObject<RideInputController | null>;
}

const TouchControls = ({ controllerRef }: TouchControlsProps) => {
  const { t } = useTranslation();
  const knobRef = useRef<HTMLDivElement>(null);
  const origin = useRef<{ id: number; x: number } | null>(null);
  const RANGE = 55; // px wychylenia = pelny skret

  const setSteer = (v: number) => {
    controllerRef.current?.setTouch({ steer: v });
    if (knobRef.current) knobRef.current.style.transform = `translateX(${v * 36}px)`;
  };

  const onSteerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    origin.current = { id: e.pointerId, x: e.clientX };
  };
  const onSteerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const o = origin.current;
    if (!o || o.id !== e.pointerId) return;
    setSteer(Math.max(-1, Math.min(1, (e.clientX - o.x) / RANGE)));
  };
  const onSteerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (origin.current?.id === e.pointerId) origin.current = null;
    setSteer(0);
  };

  /** Przycisk trzymany: ustawia os na 1 po wcisnieciu, na 0 po puszczeniu. */
  const hold = (axis: "pedal" | "brake") => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      controllerRef.current?.setTouch({ [axis]: 1 });
    },
    onPointerUp: () => controllerRef.current?.setTouch({ [axis]: 0 }),
    onPointerCancel: () => controllerRef.current?.setTouch({ [axis]: 0 }),
    onLostPointerCapture: () => controllerRef.current?.setTouch({ [axis]: 0 }),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const btn = "flex items-center justify-center rounded-xl border border-white/40 bg-black/50 font-bold text-white active:bg-white/30 select-none";

  const bump = (d: number) => {
    const c = controllerRef.current;
    if (c) c.setAssist(c.assist + d);
  };

  return (
    <>
      {/* lewy kciuk: pozioma galka skretu */}
      <div
        className="absolute bottom-3 left-3 flex h-28 w-[42vw] max-w-sm items-center justify-center rounded-2xl border border-white/30 bg-black/30"
        style={{ touchAction: "none" }}
        onPointerDown={onSteerDown}
        onPointerMove={onSteerMove}
        onPointerUp={onSteerEnd}
        onPointerCancel={onSteerEnd}
        role="group"
        aria-label={t("erower.ride.touch.steer")}
      >
        <div className="absolute h-1 w-3/4 rounded bg-white/30" />
        <div ref={knobRef} className="h-14 w-14 rounded-full border-2 border-white/70 bg-white/35" />
        <span className="pointer-events-none absolute bottom-1 text-[10px] opacity-70">{t("erower.ride.touch.steer")}</span>
      </div>

      {/* prawa strona: pedaluj (duzy), hamulec, wspomaganie */}
      <div className="absolute bottom-3 right-3 flex items-end gap-2">
        <div className="flex flex-col gap-2">
          <button type="button" aria-label={t("erower.ride.touch.assistUp")} className={`${btn} h-12 w-12`} onClick={() => bump(1)}>
            <Plus className="h-5 w-5" aria-hidden />
          </button>
          <button type="button" aria-label={t("erower.ride.touch.assistDown")} className={`${btn} h-12 w-12`} onClick={() => bump(-1)}>
            <Minus className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <button type="button" className={`${btn} h-24 w-20 text-sm`} style={{ touchAction: "none" }} {...hold("brake")}>
          {t("erower.ride.touch.brake")}
        </button>
        <button type="button" className={`${btn} h-28 w-32 bg-amber-500/60 text-lg`} style={{ touchAction: "none" }} {...hold("pedal")}>
          {t("erower.ride.touch.pedal")}
        </button>
      </div>
    </>
  );
};

export default RideView;
