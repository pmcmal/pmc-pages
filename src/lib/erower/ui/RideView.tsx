// Widok jazdy testowej: canvas 3D, HUD, pauza i sterowanie dotykiem. Petla
// requestAnimationFrame ze stalym krokiem symulacji (1/60 s, max 5 krokow na
// klatke), a HUD pisze prosto do elementow DOM przez refy (bez re-renderu Reacta
// 60 razy na sekunde). React odswieza sie tylko przy zdarzeniach: pauza,
// komunikat, zmiana jakosci. Komunikaty to male toasty przy gornej krawedzi: nie moga
// zaslaniac drogi ani rowerzysty (uwaga wlasciciela z testu na telefonie).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ArrowUp, BatteryFull, CloudRain, Coins, FastForward, Flag, Minus, Package, Pause, Plus, Volume2, VolumeX, Wind, Zap } from "lucide-react";
import { RideInputController } from "../input";
import { preloadRideAssets } from "../render/assets";
import { RideAudio, loadSoundEnabled, storeSoundEnabled } from "../render/audio";
import type { QualityLevel } from "../render/quality";
import { RideScene } from "../render/scene";
import { toGameKm, toGameMeters } from "../scale";
import { forcedEvents } from "../route-events";
import { createRide, getPickupProgress, stepRide, summarize } from "../sim/ride";
import { CARRY_LIMIT, DELIVERY_VALUE } from "../track-pickups";
import type { Track } from "../track";
import { loadTimeScale, nextTimeScale, storeTimeScale, type TimeScale } from "../time-scale";
import { STOPPED_SPEED, createPacer, steerForTempo, updatePacer } from "../pacing";
import type { BikeBuild, BikeStats, RideContext, RideState, RideSummary } from "../types";
import { RideLoading } from "./RideLoading";

export interface RideViewProps {
  build: BikeBuild;
  stats: BikeStats;
  track: Track;
  /** Numer jazdy: kolejne jazdy maja inne zdarzenia na trasie (route-events.ts). */
  rideSeed?: number;
  onFinish: (summary: RideSummary) => void;
  onQuit: () => void;
}

const STEP = 1 / 60;
const MAX_STEPS = 5;
const HUD_INTERVAL = 110; // ms

/** Dwie klatki przegladarki: tyle trzeba, zeby to, co ustawilismy, faktycznie trafilo na ekran. */
const painted = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
/** Czas wygaszania ekranu ladowania (RideLoading: duration-500) z malym zapasem [ms]. */
const FADE_MS = 550;

const detectTouch = () =>
  typeof window !== "undefined" &&
  (window.matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 0);

interface Message {
  id: number;
  text: string;
  /** Wazny (punkt kontrolny, bateria): troche wiekszy, dluzej i nie wypychany przez drobne. */
  important: boolean;
}

/** Naraz widac najwyzej tyle toastow. */
const MAX_TOASTS = 2;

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
  nextBar?: HTMLElement | null;
  dots?: HTMLElement | null;
  tempoBtn?: HTMLElement | null;
  tempo?: HTMLElement | null;
  cond?: HTMLElement | null;
  windBox?: HTMLElement | null;
  windArrow?: HTMLElement | null;
  windVal?: HTMLElement | null;
  rainBox?: HTMLElement | null;
  money?: HTMLElement | null;
  parcels?: HTMLElement | null;
}

// Dystans z toru jest w metrach swiata; gracz widzi jednostki gry (scale.ts).
const fmtDistance = (worldM: number) => {
  const m = toGameMeters(worldM);
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
};

export const RideView = ({ build, stats, track, rideSeed, onFinish, onQuit }: RideViewProps) => {
  const { t } = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const hud = useRef<HudEls>({});
  const resumeRef = useRef<HTMLButtonElement>(null);
  const controllerRef = useRef<RideInputController | null>(null);
  const audioRef = useRef<RideAudio | null>(null);
  const pausedRef = useRef(false);
  const finishRef = useRef<() => void>(() => undefined);
  const propsRef = useRef({ build, stats, track, rideSeed, onFinish });
  propsRef.current = { build, stats, track, rideSeed, onFinish };
  const tRef = useRef(t);
  tRef.current = t;

  const [paused, setPausedState] = useState(false);
  const [sound, setSound] = useState(loadSoundEnabled);
  const [failed, setFailed] = useState(false);
  const [quality, setQuality] = useState<QualityLevel>("medium");
  const [messages, setMessages] = useState<Message[]>([]);
  const [touch] = useState(detectTouch);
  const [portrait, setPortrait] = useState(false);
  const [timeScale, setTimeScaleState] = useState<TimeScale>(loadTimeScale);
  const timeScaleRef = useRef<TimeScale>(timeScale);
  // ladowanie: ekran zaslania canvas, dopoki scena nie jest naprawde narysowana
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [veil, setVeil] = useState(true);
  const [glLost, setGlLost] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // stan jazdy przezywa ponowne uruchomienie grafiki (przycisk po utracie kontekstu WebGL)
  const rideRef = useRef<{ ctx: RideContext; state: RideState } | null>(null);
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

  const pushMessage = useCallback((text: string, important = false) => {
    const now = performance.now();
    if (lastMsg.current.text === text && now - lastMsg.current.at < 1200) return;
    lastMsg.current = { text, at: now };
    const id = ++msgId.current;
    setMessages((m) => {
      const next = [...m, { id, text, important }];
      // za duzo: najpierw znika najstarszy drobny komunikat, dopiero potem wazny
      while (next.length > MAX_TOASTS) {
        const i = next.findIndex((x) => !x.important);
        next.splice(i >= 0 && i < next.length - 1 ? i : 0, 1);
      }
      return next;
    });
    msgTimers.current.push(
      setTimeout(() => setMessages((m) => m.filter((x) => x.id !== id)), important ? 2800 : 1800),
    );
  }, []);

  const cycleTimeScale = useCallback(() => {
    const next = nextTimeScale(timeScaleRef.current);
    timeScaleRef.current = next;
    setTimeScaleState(next);
    storeTimeScale(next);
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
    const { build: b, stats: st, track: tr, rideSeed: seed } = propsRef.current;
    const ctx: RideContext = rideRef.current?.ctx ?? { stats: st, track: tr, rideSeed: seed };

    const canvas = document.createElement("canvas");
    canvas.className = "block h-full w-full"; // wypelnia hosta; bufor i dpr ustawia RideScene
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", tRef.current("erower.ride.canvasLabel"));
    host.appendChild(canvas);

    // Tylko dev (w buildzie znika): ?start=<m> zaczyna jazde dalej na trasie, ?q=low|medium|high
    // blokuje jakosc. Pozwala ogladac swiat (sklep, wiatrak, miasto) bez godzin jazdy.
    const dbg = import.meta.env.DEV ? new URLSearchParams(window.location.search) : null;
    const dbgQuality = dbg?.get("q");
    let scene: RideScene | null = null;
    let preparing: Promise<void> | null = null;
    let cancelled = false;
    let running = false;
    let lost = false;

    // dev ?ev=rain|wind|wind-tail|dog|tractor: wymusza zdarzenie od miejsca startu (do zrzutow ekranu)
    const dbgEv = dbg?.get("ev");
    if (dbgEv === "rain" || dbgEv === "wind" || dbgEv === "wind-tail" || dbgEv === "dog" || dbgEv === "tractor") {
      ctx.routeEvents = forcedEvents(dbgEv, Math.max(0, Number(dbg?.get("start")) || 0) + 5);
    }

    let state: RideState;
    if (rideRef.current) state = rideRef.current.state;
    else {
      state = createRide(ctx);
      const dbgStart = Number(dbg?.get("start"));
      if (dbgStart > 0) state.s = dbgStart;
      rideRef.current = { ctx, state };
    }
    const controller = new RideInputController({
      onPause: () => {
        if (running) setPaused(!pausedRef.current);
      },
      initialAssist: state.assist,
    });
    controllerRef.current = controller;
    controller.attach();
    controller.setEnabled(!pausedRef.current);
    const audio = new RideAudio(loadSoundEnabled());
    audioRef.current = audio;
    audio.unlock();
    if (pausedRef.current) audio.setPaused(true);
    const unlock = () => audio.unlock();
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);

    const resize = () => scene?.resize(host.clientWidth || 640, host.clientHeight || 360);
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    // F: tempo jazdy (Auto/x1/x2/x10), tak jak przycisk w rogu
    const onKey = (e: KeyboardEvent) => {
      if (e.code === "KeyF" && !e.repeat && !pausedRef.current) cycleTimeScale();
    };
    window.addEventListener("keydown", onKey);

    const onVisibility = () => {
      if (document.hidden) setPaused(true);
    };
    document.addEventListener("visibilitychange", onVisibility);

    // Utrata kontekstu WebGL (telefon zabral pamiec GPU): zamiast zamrozonej czarnej plamy pauza i ekran z przyciskiem
    const onLost = (e: Event) => {
      e.preventDefault();
      lost = true;
      setPaused(true);
      setGlLost(true);
    };
    const onRestored = () => {
      lost = false;
      setGlLost(false);
      scene?.redraw();
    };
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);

    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let lastHud = 0;
    let done = false;
    const pacer = createPacer();
    let tempo = 1; // tempo z ostatniej klatki (HUD i kamera)
    let input = controller.read();
    const simInput = { ...input };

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
        scene?.impulse(1);
        pushMessage(tt("erower.ride.msg.pothole"));
      } else if (ev === "bump") {
        scene?.impulse(0.5);
        pushMessage(tt("erower.ride.msg.bump"));
      } else if (ev === "puddle") pushMessage(tt("erower.ride.msg.puddle"));
      else if (ev === "battery:20") pushMessage(tt("erower.ride.msg.battery20"), true);
      else if (ev === "battery:5") pushMessage(tt("erower.ride.msg.battery5"), true);
      else if (ev === "battery:empty") pushMessage(tt("erower.ride.msg.batteryEmpty"), true);
      else if (ev === "tired") pushMessage(tt("erower.ride.msg.tired"));
      else if (ev === "wind:head") pushMessage(tt("erower.ride.msg.windHead"));
      else if (ev === "wind:tail") pushMessage(tt("erower.ride.msg.windTail"));
      else if (ev === "rain:start") pushMessage(tt("erower.ride.msg.rainStart"));
      else if (ev === "rain:end") pushMessage(tt("erower.ride.msg.rainEnd"));
      else if (ev === "dog:start") pushMessage(tt("erower.ride.msg.dogStart"));
      else if (ev === "dog:escaped") pushMessage(tt("erower.ride.msg.dogEscaped"));
      else if (ev === "dog:caught") {
        scene?.impulse(0.8);
        pushMessage(tt("erower.ride.msg.dogCaught"));
      } else if (ev === "tractor:start") pushMessage(tt("erower.ride.msg.tractorStart"));
      else if (ev === "tractor:hit") {
        scene?.impulse(1);
        pushMessage(tt("erower.ride.msg.tractorHit"));
      } else if (ev === "tractor:passed") pushMessage(tt("erower.ride.msg.tractorPassed"));
      else if (ev === "tractor:off") pushMessage(tt("erower.ride.msg.tractorOff"));
      else if (ev === "regen") pushMessage(tt("erower.ride.msg.regen", { wh: (state.regenWh ?? 0).toFixed(1) }));
      else if (ev === "parcel") pushMessage(tt("erower.ride.msg.parcel", { n: getPickupProgress(state)?.carried ?? 1, max: CARRY_LIMIT }));
      else if (ev === "delivery") pushMessage(tt("erower.ride.msg.delivery", { amount: DELIVERY_VALUE }));
      else if (ev === "deliveryFull") pushMessage(tt("erower.ride.msg.deliveryFull"));
      else if (ev.startsWith("checkpoint:")) {
        const id = ev.slice("checkpoint:".length);
        const cp = tr.checkpoints.find((c) => c.id === id);
        pushMessage(tt("erower.ride.msg.checkpoint", { name: placeNames[id] ?? id, km: cp ? Math.round(toGameKm(cp.s)) : "" }), true);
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
      if (h.assist) h.assist.textContent = String(state.assist);
      if (h.dots) {
        const kids = h.dots.children;
        for (let i = 0; i < kids.length; i++) (kids[i] as HTMLElement).style.opacity = i < state.assist ? "1" : "0.25";
      }
      if (h.stamina) h.stamina.style.width = `${Math.max(0, Math.min(1, state.stamina)) * 100}%`;
      if (h.power) h.power.textContent = String(Math.round(state.motorPower));
      // chip warunkow: wiatr (strzalka w gore = w plecy, w dol = w twarz) i deszcz; ukryty, gdy spokojnie
      const wnd = state.wind ?? 0;
      const rn = state.rain ?? 0;
      const showWind = Math.abs(wnd) >= 0.5;
      const showRain = rn > 0.05;
      if (h.cond) h.cond.style.display = showWind || showRain ? "flex" : "none";
      if (h.windBox) h.windBox.style.display = showWind ? "flex" : "none";
      if (h.windArrow) h.windArrow.style.transform = `rotate(${wnd < 0 ? 180 : 0}deg)`;
      if (h.windVal) h.windVal.textContent = `${Math.abs(wnd).toFixed(1)} ${tRef.current("erower.ride.hud.ms")}`;
      if (h.rainBox) h.rainBox.style.display = showRain ? "flex" : "none";
      if (h.next) {
        const i = tr.checkpoints.findIndex((c) => c.s > state.s);
        const next = i >= 0 ? tr.checkpoints[i] : undefined;
        h.next.textContent = next ? `${placeNames[next.id] ?? next.id} · ${fmtDistance(next.s - state.s)}` : tRef.current("erower.ride.hud.nextNone");
        if (h.nextBar) {
          // postep od poprzedniego punktu (albo startu) do nastepnego
          const from = i > 0 ? tr.checkpoints[i - 1].s : 0;
          const p = next ? (state.s - from) / Math.max(1, next.s - from) : 1;
          h.nextBar.style.width = `${Math.max(0, Math.min(1, p)) * 100}%`;
        }
      }
      // tempo: w Auto pokazujemy aktualny mnoznik, gdy jazda faktycznie przyspiesza
      const auto = timeScaleRef.current === "auto";
      if (auto && h.tempo) h.tempo.textContent = tempo >= 1.5 ? `Auto ×${Math.round(tempo)}` : "Auto";
      if (h.tempoBtn) h.tempoBtn.dataset.fast = String(tempo >= 1.5);
      const pk = getPickupProgress(state);
      if (pk) {
        if (h.money) h.money.textContent = String(pk.bonusMoney);
        if (h.parcels) h.parcels.textContent = `${pk.carried}/${CARRY_LIMIT}`;
      }
    };
    updateHud();

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const frameDt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (pausedRef.current || done || lost || !scene) return;

      // Przyspieszenie: wiecej krokow tym samym STEP, wiec fizyka i wynik sa jak w x1.
      // Gdy rower prawie stoi (start, postoj), dziala x1: ruszanie i zatrzymanie w x10 byly nieczytelne.
      // Wejscie czytamy raz na klatke (w tym czasie i tak sie nie zmienia, a odczyt pada kosztuje).
      input = controller.read();
      const mode = timeScaleRef.current;
      let scale: number;
      if (mode === "auto") scale = updatePacer(pacer, state, input, ctx, frameDt);
      else {
        scale = state.speed < STOPPED_SPEED ? 1 : mode;
        pacer.scale = 1;
      }
      tempo = scale;
      acc += frameDt * scale;
      const maxSteps = Math.ceil(MAX_STEPS * scale);
      let steps = 0;
      while (acc >= STEP && steps < maxSteps) {
        // skret tlumiony przy przyspieszeniu (pacing.ts), inaczej suwak jest za czuly
        simInput.steer = steerForTempo(input.steer, scale);
        simInput.pedal = input.pedal;
        simInput.brake = input.brake;
        simInput.assist = input.assist;
        stepRide(state, simInput, STEP, ctx);
        for (const ev of state.events) handleEvent(ev);
        acc -= STEP;
        steps++;
        if (state.finished) break;
      }
      if (steps === maxSteps) acc = 0; // po dlugiej przerwie nie nadganiamy

      scene.timeScale = scale;
      scene.frame(state, input, frameDt);
      audio.update(state, st.maxWheelPower);
      if (now - lastHud > HUD_INTERVAL) {
        lastHud = now;
        updateHud();
      }
      if (state.finished) finish();
    };

    // Start: modele, swiat i shadery pod ekranem ladowania; symulacja i kamera ruszaja dopiero po odslonieciu.
    const boot = async () => {
      try {
        await preloadRideAssets((k) => {
          if (!cancelled) setProgress(k * 0.6);
        });
      } catch {
        // brak sieci: moduly narysuja zastepcze modele, jazda i tak ma ruszyc
      }
      await painted(); // ekran ladowania musi byc widoczny przed ciezka, blokujaca budowa sceny
      if (cancelled) return;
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
      } catch (e) {
        // bez logu blad konstrukcji sceny wygladalby jak brak WebGL - a to moze byc zwykly blad w kodzie
        console.error("e-rower: nie udalo sie zbudowac sceny", e);
        host.removeChild(canvas);
        setFailed(true);
        return;
      }
      setQuality(scene.quality);
      resize();
      setProgress(0.75);
      await painted();
      if (cancelled) return;
      preparing = scene.prepare(state, input);
      await preparing.catch(() => undefined); // nieudana rozgrzewka to tylko wolniejsza pierwsza klatka
      if (cancelled) return;
      setProgress(1);
      await painted();
      if (cancelled) return;
      running = true;
      setReady(true);
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };
    void boot();

    return () => {
      done = true;
      cancelled = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onRestored);
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("keydown", onKey);
      controller.detach();
      controllerRef.current = null;
      audio.dispose();
      audioRef.current = null;
      // w trakcie kompilacji three odpytuje programy: sprzatamy dopiero po jej zakonczeniu
      const old = scene;
      if (preparing) void preparing.catch(() => undefined).then(() => old?.dispose());
      else old?.dispose();
      if (canvas.parentNode === host) host.removeChild(canvas);
      for (const id of msgTimers.current) clearTimeout(id);
      msgTimers.current = [];
    };
    // petla startuje raz na montowanie (i po "sprobuj ponownie"): dane roweru i trasy sa w propsRef
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  useEffect(() => {
    if (!ready) return;
    const id = setTimeout(() => setVeil(false), FADE_MS);
    return () => clearTimeout(id);
  }, [ready]);

  const retryGraphics = () => {
    setGlLost(false);
    setReady(false);
    setVeil(true);
    setProgress(0);
    setAttempt((a) => a + 1);
  };

  // ---------------------------------------------------------------- pozostale efekty

  useEffect(() => {
    if (paused) resumeRef.current?.focus();
  }, [paused]);

  // Podpowiedz "obroc telefon" znika po kilku sekundach: w pionie da sie jechac,
  // a staly baner zaslanial droge.
  const [rotateHint, setRotateHint] = useState(true);
  useEffect(() => {
    if (!ready) return; // liczymy od odsloniecia jazdy, nie od poczatku ladowania
    const id = setTimeout(() => setRotateHint(false), 4500);
    return () => clearTimeout(id);
  }, [ready]);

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

  const tempoLabel = timeScale === "auto" ? t("erower.ride.hud.timeAuto") : t("erower.ride.hud.timeScale", { x: timeScale });
  const setRef = (key: keyof HudEls) => (el: HTMLElement | null) => {
    hud.current[key] = el;
  };
  const card = "rounded-2xl bg-black/40 px-3 py-2 shadow-lg ring-1 ring-white/10 backdrop-blur-md";
  const assistBtn = "flex h-10 w-10 items-center justify-center rounded-full bg-white/15 active:scale-95 active:bg-white/30";
  const bumpAssist = (d: number) => {
    const c = controllerRef.current;
    if (c) c.setAssist(c.assist + d);
  };
  const roundBtn =
    "flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white shadow-lg ring-1 ring-white/15 backdrop-blur-md active:scale-95 hover:bg-black/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300";

  return (
    <div className="fixed inset-0 z-50 select-none overflow-hidden bg-[#0f2218] text-white" style={{ touchAction: "none" }}>
      <div ref={hostRef} className="absolute inset-0 overflow-hidden" />

      {/* HUD: kompaktowe karty jak w grze mobilnej. Lewo: bateria + sily, srodek: predkosc
          i cel z paskiem postepu, prawo: przyspieszenie i pauza. Wartosci pisze updateHud przez refy. */}
      <div
        className="pointer-events-none absolute inset-x-0 top-0 grid grid-cols-[1fr_auto_1fr] items-start gap-2 p-2 text-white [text-shadow:0_1px_2px_rgba(0,0,0,.6)]"
        style={{
          paddingTop: "max(0.5rem, env(safe-area-inset-top))",
          paddingLeft: "max(0.5rem, env(safe-area-inset-left))",
          paddingRight: "max(0.5rem, env(safe-area-inset-right))",
        }}
      >
        <div className={`${card} w-fit min-w-[7.5rem] max-w-[11rem]`} aria-label={t("erower.ride.hud.battery")}>
          <div className="flex items-center gap-1.5">
            <BatteryFull className="h-4 w-4 shrink-0 opacity-90" aria-hidden />
            <span ref={setRef("pct")} className="text-lg font-black tabular-nums leading-none">100%</span>
            <span className="ml-auto whitespace-nowrap text-[11px] opacity-75 tabular-nums">
              <span ref={setRef("wh")}>0</span> {t("erower.ride.hud.wh")}
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/20">
            <div ref={setRef("bar")} className="h-full w-full rounded-full" style={{ background: "#4ade80" }} />
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide opacity-80">
            <span>{t("erower.ride.hud.stamina")}</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/20">
              <div ref={setRef("stamina")} className="h-full w-full rounded-full bg-sky-300" />
            </div>
          </div>
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <div className={`${card} flex min-w-[6.5rem] flex-col items-center px-4 py-1.5`}>
            <div className="flex items-baseline gap-1">
              <span ref={setRef("speed")} className="text-4xl font-black tabular-nums leading-none">0</span>
              <span className="text-xs font-semibold opacity-80">{t("erower.ride.hud.kmh")}</span>
            </div>
            <div className="mt-0.5 flex items-center gap-2 whitespace-nowrap text-[11px] font-semibold tabular-nums opacity-85">
              <span>
                <span ref={setRef("km")}>0.00</span> {t("erower.ride.hud.km")}
              </span>
              <span className="flex items-center gap-0.5" aria-label={t("erower.ride.hud.power")}>
                <Zap className="h-3 w-3 text-amber-300" aria-hidden />
                <span ref={setRef("power")}>0</span>
                {t("erower.ride.hud.watt")}
              </span>
            </div>
          </div>
          <div className={`${card} w-[min(16rem,36vw)] px-3 py-1`}>
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <Flag className="h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden />
              <span className="sr-only">{t("erower.ride.hud.next")}: </span>
              <span ref={setRef("next")} className="truncate" />
            </div>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/20">
              <div ref={setRef("nextBar")} className="h-full w-0 rounded-full bg-amber-300" />
            </div>
          </div>
          {/* warunki na trasie: wiatr (strzalka + sila) i deszcz; widoczne tylko, gdy cos wieje lub pada */}
          <div
            ref={setRef("cond")}
            style={{ display: "none" }}
            className={`${card} items-center gap-2.5 px-3 py-1 text-xs font-bold tabular-nums`}
            aria-label={t("erower.ride.hud.conditions")}
          >
            <span ref={setRef("windBox")} style={{ display: "none" }} className="items-center gap-1">
              <Wind className="h-3.5 w-3.5 text-sky-200" aria-hidden />
              <span ref={setRef("windArrow")} className="inline-flex transition-transform duration-300" aria-hidden>
                <ArrowUp className="h-3.5 w-3.5 text-amber-300" />
              </span>
              <span ref={setRef("windVal")}>0</span>
            </span>
            <span ref={setRef("rainBox")} style={{ display: "none" }} className="items-center gap-1" aria-label={t("erower.ride.hud.rain")}>
              <CloudRain className="h-4 w-4 text-sky-300" aria-hidden />
            </span>
          </div>
        </div>

        <div className="pointer-events-auto flex flex-col-reverse items-end justify-end gap-2 min-[560px]:flex-row min-[560px]:items-start">
          <button
            ref={setRef("tempoBtn")}
            type="button"
            onClick={cycleTimeScale}
            aria-label={tempoLabel}
            title={`${tempoLabel} (F)`}
            className={`${roundBtn} w-auto min-w-11 gap-1 whitespace-nowrap px-2 text-xs font-black min-[560px]:px-3 min-[560px]:text-sm tabular-nums [text-shadow:none] data-[fast=true]:bg-amber-400/90 data-[fast=true]:text-black`}
          >
            {/* na waskim telefonie sam napis: z ikona "Auto ×40" wypychalo przyciski za ekran */}
            <FastForward className="hidden h-4 w-4 shrink-0 min-[560px]:block" aria-hidden />
            <span ref={setRef("tempo")}>{timeScale === "auto" ? "Auto" : `×${timeScale}`}</span>
          </button>
          <button
            type="button"
            onClick={() => setPaused(true)}
            aria-label={t("erower.ride.hud.pause")}
            title={`${t("erower.ride.hud.pause")} (Esc)`}
            className={roundBtn}
          >
            <Pause className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </div>

      {/* Znajdzki: zarobek z monet i dostaw oraz paczki w bagazniku (pod kartą baterii; wartości pisze updateHud) */}
      <div
        className={`${card} pointer-events-none absolute left-2 flex items-center gap-3 px-3 py-1.5 text-sm font-black tabular-nums [text-shadow:0_1px_2px_rgba(0,0,0,.6)]`}
        style={{ top: "calc(max(0.5rem, env(safe-area-inset-top)) + 5.6rem)", marginLeft: "env(safe-area-inset-left)" }}
      >
        <span className="flex items-center gap-1" aria-label={t("erower.ride.hud.earned")}>
          <Coins className="h-4 w-4 text-amber-300" aria-hidden />
          <span ref={setRef("money")}>0</span>
          <span className="text-[11px] font-semibold opacity-80">{t("erower.ride.hud.pln")}</span>
        </span>
        <span className="flex items-center gap-1" aria-label={t("erower.ride.hud.parcels")}>
          <Package className="h-4 w-4 text-orange-300" aria-hidden />
          <span ref={setRef("parcels")}>0/{CARRY_LIMIT}</span>
        </span>
      </div>

      {/* Wspomaganie: kropki 0-5. Na dotyku z przyciskami -/+ po bokach, nad pedalem;
          na komputerze sam wskaznik na dole posrodku (zmiana klawiszami Q/E lub 1-5). */}
      <div
        className={`absolute flex items-center gap-2 text-white ${card} ${
          touch ? "pointer-events-auto bottom-[8.25rem] right-3 px-1.5 py-1" : "pointer-events-none bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5"
        }`}
        style={{ marginBottom: "env(safe-area-inset-bottom)", marginRight: touch ? "env(safe-area-inset-right)" : undefined }}
      >
        {touch && (
          <button type="button" aria-label={t("erower.ride.touch.assistDown")} className={assistBtn} onClick={() => bumpAssist(-1)}>
            <Minus className="h-4 w-4" aria-hidden />
          </button>
        )}
        <span className="text-[10px] font-semibold uppercase tracking-wide opacity-80">{t("erower.ride.hud.assist")}</span>
        <span ref={setRef("dots")} className="flex gap-1" aria-hidden>
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} className="h-2.5 w-2.5 rounded-full bg-amber-300" style={{ opacity: i < 2 ? 1 : 0.25 }} />
          ))}
        </span>
        <span ref={setRef("assist")} className="sr-only">2</span>
        {touch && (
          <button type="button" aria-label={t("erower.ride.touch.assistUp")} className={assistBtn} onClick={() => bumpAssist(1)}>
            <Plus className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>

      {/* Toasty zdarzen: pod gornym rzedem HUD. Na niskim ekranie w poziomie w prawym gornym rogu
          (pod przyciskami), bo pod kartami srodka zaslanialyby juz droge. */}
      <div
        aria-live="polite"
        data-testid="ride-toasts"
        className="pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top)+10.75rem)] flex flex-col items-center gap-1 px-2 [@media(orientation:landscape)_and_(max-height:560px)]:left-auto [@media(orientation:landscape)_and_(max-height:560px)]:right-[env(safe-area-inset-right)] [@media(orientation:landscape)_and_(max-height:560px)]:top-[calc(env(safe-area-inset-top)+3.75rem)] [@media(orientation:landscape)_and_(max-height:560px)]:max-w-[min(17rem,32vw)] [@media(orientation:landscape)_and_(max-height:560px)]:items-end"
      >
        {touch && portrait && rotateHint && (
          <div className="max-w-full rounded-full bg-amber-300/95 px-3 py-1 text-center text-xs font-semibold text-black shadow">
            {t("erower.ride.rotate")}
          </div>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
            className={`max-w-full rounded-2xl text-center shadow backdrop-blur-md ${
              m.important ? "bg-amber-400/95 px-3.5 py-1.5 text-sm font-black text-black" : "bg-black/55 px-3 py-1 text-xs font-bold text-amber-100"
            }`}
          >
            {m.text}
          </div>
        ))}
      </div>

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

      {(veil || glLost) && (
        <RideLoading progress={progress} fading={ready && !glLost} lost={glLost} onRetry={retryGraphics} onQuit={onQuit} />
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

  const btn =
    "flex select-none items-center justify-center rounded-full font-black text-white shadow-xl ring-1 ring-white/25 backdrop-blur-md transition-transform active:scale-95";
  const safe = { marginBottom: "env(safe-area-inset-bottom)" };

  return (
    <>
      {/* lewy kciuk: pozioma galka skretu */}
      <div
        className="absolute bottom-3 left-3 flex h-24 w-[min(40vw,22rem)] items-center justify-center rounded-full bg-black/30 ring-1 ring-white/20 backdrop-blur-md"
        style={{ touchAction: "none", ...safe, marginLeft: "env(safe-area-inset-left)" }}
        onPointerDown={onSteerDown}
        onPointerMove={onSteerMove}
        onPointerUp={onSteerEnd}
        onPointerCancel={onSteerEnd}
        role="group"
        aria-label={t("erower.ride.touch.steer")}
      >
        <div className="absolute h-1 w-3/4 rounded bg-white/30" />
        <div ref={knobRef} className="h-14 w-14 rounded-full bg-white/40 shadow-lg ring-2 ring-white/70" />
        <span className="pointer-events-none absolute bottom-1.5 text-[10px] font-semibold uppercase tracking-wide opacity-70">{t("erower.ride.touch.steer")}</span>
      </div>

      {/* prawa strona: hamulec i duzy pedal (wspomaganie -/+ jest nad nimi, w HUD) */}
      <div className="absolute bottom-3 right-3 flex items-end gap-2.5" style={{ ...safe, marginRight: "env(safe-area-inset-right)" }}>
        <button type="button" className={`${btn} h-[4.5rem] w-[4.5rem] bg-black/45 text-sm`} style={{ touchAction: "none" }} {...hold("brake")}>
          {t("erower.ride.touch.brake")}
        </button>
        <button
          type="button"
          className={`${btn} h-28 w-28 bg-gradient-to-b from-amber-400/90 to-orange-500/90 text-lg text-black ring-amber-200/60`}
          style={{ touchAction: "none" }}
          {...hold("pedal")}
        >
          {t("erower.ride.touch.pedal")}
        </button>
      </div>
    </>
  );
};

export default RideView;
