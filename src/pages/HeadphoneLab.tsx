import { useEffect, useMemo, useRef, useState } from "react";
import type { ElementType, ReactNode } from "react";
import {
  AudioWaveform,
  Ear,
  Flag,
  HardDrive,
  Headphones,
  Play,
  Square,
  TriangleAlert,
  Volume2,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SiteHomeButton } from "@/components/SiteHomeButton";
import { SiteControls } from "@/components/SiteControls";
import { PageFooter } from "@/components/PageFooter";
import {
  CARD_SIZES_GB,
  DEFAULT_LEVEL_DB,
  FORMAT_PRESETS,
  FREQ_TICKS,
  F_MAX,
  F_MIN,
  HEADPHONE_PRESETS,
  HEARING_STEPS,
  MAX_LEVEL_DB,
  MIN_LEVEL_DB,
  cardCapacity,
  dapPerformance,
  dbToGain,
  fillPinkNoise,
  formatFixed,
  formatHz,
  formatInt,
  formatSmart,
  freqFromPosition,
  headroomVerdict,
  hearingAgeNote,
  isPositive,
  parseNum,
  positionFromFreq,
  requiredDrive,
  toDbPerMw,
  toDbPerV,
  voltageFromPower,
  type SensitivityUnit,
  type Verdict,
} from "@/lib/headphone-lab";
import { useProjectPageTitle } from "@/hooks/use-page-title";

type Tab = "kanaly" | "sweep" | "sluch" | "moc" | "karta";

const TABS: { id: Tab; label: string; icon: ElementType }[] = [
  { id: "kanaly", label: "Kanały i faza", icon: Headphones },
  { id: "sweep", label: "Przemiatanie", icon: AudioWaveform },
  { id: "sluch", label: "Test słyszenia", icon: Ear },
  { id: "moc", label: "Kalkulator mocy", icon: Zap },
  { id: "karta", label: "Pojemność karty", icon: HardDrive },
];

// Zakladki, ktore graja - tylko nad nimi pokazujemy ostrzezenie i suwak poziomu.
const AUDIO_TABS: Tab[] = ["kanaly", "sweep", "sluch"];

type Channels = "L" | "B" | "R";
const CHANNEL_GAINS: Record<Channels, [number, number]> = { L: [1, 0], B: [1, 1], R: [0, 1] };
const CHANNEL_LABELS: { id: Channels; label: string }[] = [
  { id: "L", label: "Lewy" },
  { id: "B", label: "Oba" },
  { id: "R", label: "Prawy" },
];

// ---------------------------------------------------------------- silnik audio

type Signal = "noise" | "tone";

interface Voice {
  source: AudioScheduledSourceNode;
  env: GainNode;
  left: GainNode;
  right: GainNode;
  nodes: AudioNode[];
  released: boolean;
  onEnd?: () => void;
}

interface ToneHandle {
  setFrequency: (f: number) => void;
  setChannels: (l: number, r: number) => void;
  stop: () => void;
}

/** Obwiednia: liniowe wejscie i wyjscie, bo skok z 0 do pelnej amplitudy slychac jako trzask. */
const shapeEnvelope = (p: AudioParam, t0: number, duration: number, fade: number) => {
  p.setValueAtTime(0, t0);
  p.linearRampToValueAtTime(1, t0 + fade);
  p.setValueAtTime(1, t0 + duration - fade);
  p.linearRampToValueAtTime(0, t0 + duration);
};

/**
 * Jeden wspolny AudioContext dla calej strony. Tworzony leniwie przy pierwszym klikniesciu,
 * bo przegladarki i tak trzymaja kontekst uspiony do gestu uzytkownika, a na telefonie
 * kazdy dodatkowy kontekst to realny koszt baterii.
 *
 * Kazdy dzwiek to "glos": zrodlo -> obwiednia -> osobne wzmocnienie L i P -> ChannelMerger -> master.
 * Osobne wzmocnienia kanalow daja za darmo lewy/prawy/przeciwfaze (wzmocnienie -1 = odwrocona polaryzacja),
 * czego StereoPanner nie umie.
 */
class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private voices = new Set<Voice>();
  private levelDb = DEFAULT_LEVEL_DB;

  static get supported() {
    return typeof window !== "undefined" && ("AudioContext" in window || "webkitAudioContext" in window);
  }

  now() {
    return this.ctx?.currentTime ?? 0;
  }

  get sampleRate() {
    return this.ctx?.sampleRate ?? 48000;
  }

  ensure(): AudioContext | null {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      let ctx: AudioContext;
      try {
        ctx = new Ctor();
      } catch {
        // limit kontekstow albo polityka przegladarki - testy po prostu nie zagraja
        return null;
      }
      const master = ctx.createGain();
      master.gain.value = dbToGain(this.levelDb);
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => undefined);
    return this.ctx;
  }

  setLevel(db: number) {
    this.levelDb = db;
    // setTargetAtTime zamiast przypisania - przesuwanie suwaka w trakcie tonu nie trzeszczy.
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(dbToGain(db), this.ctx.currentTime, 0.03);
  }

  private noiseBuffer(ctx: AudioContext) {
    if (!this.noise) {
      // 8 s wystarcza na najdluzszy pokaz A/B bez zapetlenia, wiec nie ma slyszalnego szwu.
      const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * 8), ctx.sampleRate);
      fillPinkNoise(buffer.getChannelData(0));
      this.noise = buffer;
    }
    return this.noise;
  }

  private makeSource(ctx: AudioContext, signal: Signal, freq = 440): AudioScheduledSourceNode {
    if (signal === "noise") {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer(ctx);
      src.loop = true;
      return src;
    }
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;
    return osc;
  }

  private spawn(ctx: AudioContext, source: AudioScheduledSourceNode, l: number, r: number, onEnd?: () => void) {
    const env = ctx.createGain();
    env.gain.value = 0;
    const left = ctx.createGain();
    left.gain.value = l;
    const right = ctx.createGain();
    right.gain.value = r;
    const merger = ctx.createChannelMerger(2);
    source.connect(env);
    env.connect(left);
    env.connect(right);
    left.connect(merger, 0, 0);
    right.connect(merger, 0, 1);
    merger.connect(this.master!);
    const voice: Voice = { source, env, left, right, nodes: [source, env, left, right, merger], released: false, onEnd };
    source.onended = () => {
      this.release(voice);
      voice.nodes.forEach((n) => n.disconnect());
    };
    this.voices.add(voice);
    return voice;
  }

  // Zwolnienie glosu od razu wola onEnd, nawet jesli fizycznie jeszcze wygasa - dzieki temu
  // UI nie dostaje spoznionego "skonczylem" od starego dzwieku juz po starcie nowego.
  private release(voice: Voice) {
    if (voice.released) return;
    voice.released = true;
    this.voices.delete(voice);
    voice.onEnd?.();
  }

  private stop(voice: Voice, fade = 0.04) {
    if (voice.released || !this.ctx) return;
    const t = this.ctx.currentTime;
    const g = voice.env.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0, t + fade);
    try {
      voice.source.stop(t + fade + 0.02);
    } catch {
      // zrodlo moglo juz zostac zatrzymane - nic do zrobienia
    }
    this.release(voice);
  }

  stopAll() {
    [...this.voices].forEach((v) => this.stop(v));
  }

  close() {
    this.stopAll();
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    this.noise = null;
    if (ctx) void ctx.close().catch(() => undefined);
  }

  /** Krotki impuls na wybranych kanalach; r = -1 oznacza odwrocona polaryzacje prawego kanalu. */
  burst(signal: Signal, l: number, r: number, duration: number, onEnd?: () => void) {
    const ctx = this.ensure();
    if (!ctx) return false;
    const src = this.makeSource(ctx, signal);
    const v = this.spawn(ctx, src, l, r, onEnd);
    const t0 = ctx.currentTime + 0.02;
    shapeEnvelope(v.env.gain, t0, duration, 0.03);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
    return true;
  }

  /**
   * Naprzemiennie faza / przeciwfaza. Na granicy segmentow sciszamy calosc do zera i dopiero
   * wtedy odwracamy prawy kanal - przelaczenie polaryzacji "na zywo" dawaloby trzask.
   * Zwraca czas startu, zeby UI moglo pokazac, ktory segment wlasnie gra.
   */
  abPhase(signal: Signal, segment: number, count: number, onEnd?: () => void): number | null {
    const ctx = this.ensure();
    if (!ctx) return null;
    const src = this.makeSource(ctx, signal);
    const v = this.spawn(ctx, src, 1, 1, onEnd);
    const t0 = ctx.currentTime + 0.02;
    const fade = 0.025;
    for (let k = 0; k < count; k++) {
      const ts = t0 + k * segment;
      v.right.gain.setValueAtTime(k % 2 === 0 ? 1 : -1, ts);
      shapeEnvelope(v.env.gain, ts, segment, fade);
    }
    src.start(t0);
    src.stop(t0 + count * segment + 0.02);
    return t0;
  }

  /** Przemiatanie wykladnicze - kazda oktawa trwa tyle samo, tak jak to slyszymy. */
  sweep(fMin: number, fMax: number, duration: number, onEnd?: () => void): number | null {
    const ctx = this.ensure();
    if (!ctx) return null;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    const v = this.spawn(ctx, osc, 1, 1, onEnd);
    const t0 = ctx.currentTime + 0.03;
    osc.frequency.setValueAtTime(fMin, t0);
    osc.frequency.exponentialRampToValueAtTime(fMax, t0 + duration);
    shapeEnvelope(v.env.gain, t0, duration, 0.05);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
    return t0;
  }

  /** Ton ciagly z mozliwoscia zmiany czestotliwosci i kanalow w locie (generator reczny). */
  tone(freq: number, l: number, r: number, onEnd?: () => void): ToneHandle | null {
    const ctx = this.ensure();
    if (!ctx) return null;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;
    const v = this.spawn(ctx, osc, l, r, onEnd);
    const t0 = ctx.currentTime + 0.02;
    v.env.gain.setValueAtTime(0, t0);
    v.env.gain.linearRampToValueAtTime(1, t0 + 0.05);
    osc.start(t0);
    return {
      setFrequency: (f) => osc.frequency.setTargetAtTime(f, ctx.currentTime, 0.02),
      setChannels: (nl, nr) => {
        v.left.gain.setTargetAtTime(nl, ctx.currentTime, 0.02);
        v.right.gain.setTargetAtTime(nr, ctx.currentTime, 0.02);
      },
      stop: () => this.stop(v),
    };
  }

  /**
   * Kilka impulsow tonu do testu sluchu. Dlugie (80 ms) zbocza sa celowe: krotkie zbocze
   * rozmywa widmo w dol i wtedy "slyszy sie" klikniecie zamiast tonu 18 kHz, co falszuje wynik.
   * Impulsy zamiast ciaglego tonu, bo przerywany dzwiek duzo latwiej wylowic przy progu.
   */
  pulses(freq: number, count: number, l: number, r: number, onEnd?: () => void) {
    const ctx = this.ensure();
    if (!ctx) return false;
    const osc = this.makeSource(ctx, "tone", freq);
    const v = this.spawn(ctx, osc, l, r, onEnd);
    const on = 0.45;
    const off = 0.3;
    const t0 = ctx.currentTime + 0.03;
    for (let k = 0; k < count; k++) shapeEnvelope(v.env.gain, t0 + k * (on + off), on, 0.08);
    osc.start(t0);
    osc.stop(t0 + count * (on + off));
    return true;
  }
}

// ---------------------------------------------------------------- drobne elementy UI

const Pill = ({
  active,
  onClick,
  children,
  disabled,
  title,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  title?: string;
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={title}
    aria-pressed={active}
    className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-9 rounded-full text-sm border transition-colors disabled:opacity-50 disabled:pointer-events-none ${
      active ? "bg-primary text-primary-foreground border-primary font-medium" : "border-input hover:bg-accent"
    }`}
  >
    {children}
  </button>
);

const Section = ({ title, children, hint }: { title: string; hint?: ReactNode; children: ReactNode }) => (
  <section className="space-y-3 rounded-lg border p-3 sm:p-4">
    <div>
      <h3 className="font-semibold">{title}</h3>
      {hint && <p className="text-sm text-muted-foreground mt-1">{hint}</p>}
    </div>
    {children}
  </section>
);

const Stat = ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
  <div className="p-3 rounded-lg border bg-muted/40 min-w-0">
    <div className="text-xs text-muted-foreground">{label}</div>
    <div className="text-lg sm:text-xl font-mono tabular-nums break-words">{value}</div>
    {sub && <div className="text-xs text-muted-foreground mt-0.5">{sub}</div>}
  </div>
);

const NumberField = ({
  id,
  label,
  value,
  onChange,
  suffix,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  suffix?: string;
}) => (
  <div className="grid gap-1.5 min-w-0">
    <Label htmlFor={id}>{label}</Label>
    <div className="flex items-center gap-2">
      <Input id={id} value={value} inputMode="decimal" onChange={(e) => onChange(e.target.value)} />
      {suffix && <span className="text-sm text-muted-foreground whitespace-nowrap">{suffix}</span>}
    </div>
  </div>
);

// ---------------------------------------------------------------- ostrzezenie i poziom

const LevelPanel = ({
  acknowledged,
  onAcknowledge,
  levelDb,
  onLevel,
  onStop,
}: {
  acknowledged: boolean;
  onAcknowledge: () => void;
  levelDb: number;
  onLevel: (db: number) => void;
  onStop: () => void;
}) => {
  if (!AudioEngine.supported) {
    return (
      <div className="rounded-lg border p-4 text-sm">
        Ta przeglądarka nie obsługuje Web Audio — testy dźwiękowe nie zadziałają. Kalkulatory działają normalnie.
      </div>
    );
  }

  if (!acknowledged) {
    return (
      <div className="rounded-lg border-2 border-destructive/60 bg-destructive/10 p-4 space-y-3">
        <div className="flex items-center gap-2 text-lg font-semibold">
          <TriangleAlert className="w-6 h-6 text-destructive shrink-0" />
          Najpierw ścisz!
        </div>
        <ul className="text-sm list-disc pl-5 space-y-1">
          <li>Ustaw głośność odtwarzacza / systemu nisko, zanim cokolwiek zagra.</li>
          <li>Przy pierwszym dźwięku trzymaj słuchawki lekko odsunięte od uszu.</li>
          <li>
            Czyste tony w okolicy 2–5 kHz brzmią dużo głośniej niż muzyka o tym samym poziomie. Startujemy od{" "}
            {DEFAULT_LEVEL_DB} dBFS — podgłaśniaj stopniowo.
          </li>
          <li>Dokanałówki o wysokiej czułości potrafią być bardzo głośne nawet przy niskim poziomie.</li>
        </ul>
        <Button onClick={onAcknowledge} className="w-full sm:w-auto">
          Rozumiem, ściszyłem — odblokuj dźwięk
        </Button>
      </div>
    );
  }

  return (
    <div className="rounded-lg border bg-muted/40 p-3 flex flex-col sm:flex-row gap-3 sm:items-center">
      <div className="flex items-center gap-2 sm:w-56 shrink-0">
        <Volume2 className="w-5 h-5 shrink-0" />
        <Label htmlFor="lab-level" className="font-mono tabular-nums">
          Poziom: {levelDb} dBFS
        </Label>
      </div>
      <input
        id="lab-level"
        type="range"
        min={MIN_LEVEL_DB}
        max={MAX_LEVEL_DB}
        step={1}
        value={levelDb}
        onChange={(e) => onLevel(Number(e.target.value))}
        className="w-full accent-primary h-8"
      />
      <Button variant="outline" onClick={onStop} className="shrink-0">
        <Square className="w-4 h-4" />
        Stop
      </Button>
    </div>
  );
};

// ---------------------------------------------------------------- 1. kanaly i faza

type ChannelMode = "left" | "right" | "in" | "out" | "ab";

const CHANNEL_MODES: { id: Exclude<ChannelMode, "ab">; label: string; l: number; r: number; expect: string }[] = [
  { id: "left", label: "Tylko lewy", l: 1, r: 0, expect: "Dźwięk wyłącznie w lewym uchu." },
  { id: "right", label: "Tylko prawy", l: 0, r: 1, expect: "Dźwięk wyłącznie w prawym uchu." },
  {
    id: "in",
    label: "Oba — w fazie",
    l: 1,
    r: 1,
    expect: "Skupione źródło na środku głowy (albo lekko przed czołem), pełny bas.",
  },
  {
    id: "out",
    label: "Oba — przeciwfaza",
    l: 1,
    r: -1,
    expect: "Rozmyte, „w środku czaszki” albo z obu stron naraz; wyraźnie mniej basu.",
  },
];

const AB_SEGMENT = 1.5;
const AB_COUNT = 4;

const ChannelsTab = ({ engine, ready }: { engine: AudioEngine; ready: boolean }) => {
  const [signal, setSignal] = useState<Signal>("noise");
  const [playing, setPlaying] = useState<ChannelMode | null>(null);
  const [abSegment, setAbSegment] = useState(-1);
  const abStart = useRef(0);

  // Odczyt aktualnego segmentu A/B prosto z zegara AudioContext - setTimeout by sie rozjezdzal.
  useEffect(() => {
    if (playing !== "ab") return;
    const id = window.setInterval(() => {
      setAbSegment(Math.floor((engine.now() - abStart.current) / AB_SEGMENT));
    }, 80);
    return () => window.clearInterval(id);
  }, [playing, engine]);

  const play = (mode: ChannelMode) => {
    if (!ready) return;
    const wasPlaying = playing === mode;
    engine.stopAll();
    // Drugie klikniecie w ten sam przycisk zatrzymuje - wygodne na telefonie.
    if (wasPlaying) return;
    const done = () => setPlaying((p) => (p === mode ? null : p));
    if (mode === "ab") {
      const t0 = engine.abPhase(signal, AB_SEGMENT, AB_COUNT, done);
      if (t0 === null) return;
      abStart.current = t0;
      setAbSegment(-1);
      setPlaying("ab");
      return;
    }
    const m = CHANNEL_MODES.find((c) => c.id === mode)!;
    if (engine.burst(signal, m.l, m.r, 2, done)) setPlaying(mode);
  };

  const abLabel =
    playing === "ab" && abSegment >= 0 && abSegment < AB_COUNT
      ? abSegment % 2 === 0
        ? "teraz: w fazie"
        : "teraz: przeciwfaza"
      : "faza ↔ przeciwfaza, 4 × 1,5 s";

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Szybki test po przelutowaniu kabla, wymianie gniazda albo modzie wzmacniacza: czy lewy jest lewym, prawy
        prawym i czy oba przetworniki pracują w tej samej polaryzacji.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">Sygnał:</span>
        <Pill active={signal === "noise"} onClick={() => setSignal("noise")}>
          Szum różowy
        </Pill>
        <Pill active={signal === "tone"} onClick={() => setSignal("tone")}>
          Ton 440 Hz
        </Pill>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {CHANNEL_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            disabled={!ready}
            onClick={() => play(m.id)}
            aria-pressed={playing === m.id}
            className={`text-left rounded-lg border p-3 min-h-[4.5rem] transition-colors disabled:opacity-50 ${
              playing === m.id ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-accent"
            }`}
          >
            <div className="flex items-center gap-2 font-medium">
              {playing === m.id ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {m.label}
            </div>
            <div className={`text-xs mt-1 ${playing === m.id ? "opacity-90" : "text-muted-foreground"}`}>
              {m.expect}
            </div>
          </button>
        ))}
        <button
          type="button"
          disabled={!ready}
          onClick={() => play("ab")}
          aria-pressed={playing === "ab"}
          className={`sm:col-span-2 text-left rounded-lg border p-3 min-h-[4rem] transition-colors disabled:opacity-50 ${
            playing === "ab" ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-accent"
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {playing === "ab" ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            Porównanie A/B
          </div>
          <div className={`text-xs mt-1 ${playing === "ab" ? "opacity-90" : "text-muted-foreground"}`}>{abLabel}</div>
        </button>
      </div>

      <div className="rounded-lg border bg-muted/40 p-3 text-sm space-y-2">
        <p className="font-medium">Jak czytać wynik</p>
        <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
          <li>„Tylko lewy” gra z prawej? Kanały są zamienione (kabel, wtyk albo słuchawki założone odwrotnie).</li>
          <li>
            „W fazie” brzmi rozmyto, a „przeciwfaza” skupiona na środku? Jeden przetwornik ma odwróconą polaryzację —
            klasyczny błąd po przelutowaniu (zamienione + i − po jednej stronie).
          </li>
          <li>
            W przeciwfazie niskie częstotliwości się znoszą, dlatego szum różowy pokazuje różnicę wyraźniej niż ton.
          </li>
        </ul>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- 2. przemiatanie

const SWEEP_DURATIONS = [5, 10, 20, 30, 60];
const TONE_PRESETS = [50, 100, 440, 1000, 3000, 10000, 15000];
const SLIDER_STEPS = 1000;

const FreqAxis = ({ progress, marks, running }: { progress: number; marks: number[]; running: boolean }) => (
  <div>
    <div className="relative h-12 rounded-md border bg-muted overflow-hidden">
      <div className="absolute inset-y-0 left-0 bg-primary/30" style={{ width: `${progress * 100}%` }} />
      {FREQ_TICKS.slice(1, -1).map((t) => (
        <div
          key={t.f}
          className={`absolute inset-y-0 w-px ${t.minor ? "bg-border/60" : "bg-border"}`}
          style={{ left: `${positionFromFreq(t.f) * 100}%` }}
        />
      ))}
      {marks.map((f, i) => (
        <div
          key={`${f}-${i}`}
          className="absolute top-0 h-full w-0.5 bg-foreground"
          style={{ left: `${positionFromFreq(f) * 100}%` }}
          title={formatHz(f)}
        >
          <Flag className="absolute -left-0.5 top-0.5 w-3 h-3" />
        </div>
      ))}
      {(running || progress > 0) && (
        <div className="absolute inset-y-0 w-0.5 bg-primary" style={{ left: `calc(${progress * 100}% - 1px)` }} />
      )}
    </div>
    <div className="relative h-5 mt-1 text-[10px] sm:text-xs text-muted-foreground font-mono">
      {FREQ_TICKS.map((t, i) => {
        const pos = positionFromFreq(t.f) * 100;
        // Skrajne etykiety dosuwamy do krawedzi, zeby nie wychodzily poza pasek na waskim ekranie.
        const align = i === 0 ? "" : i === FREQ_TICKS.length - 1 ? "-translate-x-full" : "-translate-x-1/2";
        return (
          <span
            key={t.f}
            className={`absolute ${align} ${t.minor ? "hidden sm:inline" : ""}`}
            style={{ left: `${pos}%` }}
          >
            {t.label}
          </span>
        );
      })}
    </div>
  </div>
);

const SweepTab = ({ engine, ready }: { engine: AudioEngine; ready: boolean }) => {
  // --- przemiatanie
  const [duration, setDuration] = useState(20);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [marks, setMarks] = useState<number[]>([]);
  const startRef = useRef(0);
  const durRef = useRef(20);

  const readProgress = () => Math.min(1, Math.max(0, (engine.now() - startRef.current) / durRef.current));

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    const tick = () => {
      setProgress(Math.min(1, Math.max(0, (engine.now() - startRef.current) / durRef.current)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running, engine]);

  const startSweep = () => {
    if (!ready) return;
    engine.stopAll();
    const t0 = engine.sweep(F_MIN, F_MAX, duration, () => {
      setProgress(readProgress());
      setRunning(false);
    });
    if (t0 === null) return;
    startRef.current = t0;
    durRef.current = duration;
    setProgress(0);
    setMarks([]);
    setRunning(true);
  };

  const currentFreq = freqFromPosition(progress);

  // --- generator tonu
  const [pos, setPos] = useState(() => Math.round(positionFromFreq(1000) * SLIDER_STEPS));
  const [channels, setChannels] = useState<Channels>("B");
  const [toneOn, setToneOn] = useState(false);
  const toneRef = useRef<ToneHandle | null>(null);
  const toneFreq = freqFromPosition(pos / SLIDER_STEPS);

  useEffect(() => {
    toneRef.current?.setFrequency(toneFreq);
  }, [toneFreq]);

  useEffect(() => {
    const [l, r] = CHANNEL_GAINS[channels];
    toneRef.current?.setChannels(l, r);
  }, [channels]);

  const toggleTone = () => {
    if (!ready) return;
    if (toneOn) {
      toneRef.current?.stop();
      return;
    }
    engine.stopAll();
    const [l, r] = CHANNEL_GAINS[channels];
    let handle: ToneHandle | null = null;
    handle = engine.tone(toneFreq, l, r, () => {
      if (toneRef.current === handle) toneRef.current = null;
      setToneOn(false);
    });
    if (!handle) return;
    toneRef.current = handle;
    setToneOn(true);
  };

  return (
    <div className="space-y-4">
      <Section
        title="Przemiatanie sinusem 20 Hz – 20 kHz"
        hint="Ton płynnie rośnie wykładniczo — każda oktawa trwa tyle samo. Słuchaj, czy narasta gładko: brzęczenie, trzaski albo nagłe dołki i górki głośności przy jednej częstotliwości mogą zdradzić rezonans obudowy, luźny element albo problem po modzie."
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">Czas:</span>
          {SWEEP_DURATIONS.map((d) => (
            <Pill key={d} active={duration === d} onClick={() => setDuration(d)} disabled={running}>
              {d} s
            </Pill>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-3 sm:justify-between">
          <div>
            <div className="text-xs text-muted-foreground">Częstotliwość teraz</div>
            <div className="text-4xl font-mono tabular-nums" aria-live="off">
              {running || progress > 0 ? formatHz(currentFreq) : "—"}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {running ? (
              <Button variant="destructive" onClick={() => engine.stopAll()}>
                <Square className="w-4 h-4" />
                Zatrzymaj
              </Button>
            ) : (
              <Button onClick={startSweep} disabled={!ready}>
                <Play className="w-4 h-4" />
                Start
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => setMarks((m) => [...m, currentFreq])}
              disabled={!running}
              title="Zaznacz miejsce, w którym coś usłyszałeś"
            >
              <Flag className="w-4 h-4" />
              Oznacz
            </Button>
          </div>
        </div>

        <FreqAxis progress={progress} marks={marks} running={running} />

        {marks.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Oznaczone:</span>
            {marks.map((f, i) => (
              <span key={`${f}-${i}`} className="px-2 py-0.5 rounded-full border bg-muted/40 font-mono">
                {formatHz(f)}
              </span>
            ))}
            <button type="button" className="text-xs underline text-muted-foreground" onClick={() => setMarks([])}>
              wyczyść
            </button>
          </div>
        )}

        <p className="text-xs text-muted-foreground">
          Poniżej ~30 Hz i powyżej ~16 kHz ton naturalnie zanika (słuch + przetwornik) — to normalne. Środek pasma
          będzie się wydawał najgłośniejszy, bo ucho jest najczulsze w okolicy 2–5 kHz.
        </p>
      </Section>

      <Section title="Generator tonu" hint="Stały sinus do szukania konkretnego rezonansu albo sprawdzenia balansu kanałów na jednej częstotliwości.">
        <div className="flex items-baseline justify-between gap-3">
          <div className="text-3xl font-mono tabular-nums">{formatHz(toneFreq)}</div>
          <Button onClick={toggleTone} disabled={!ready} variant={toneOn ? "destructive" : "default"}>
            {toneOn ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {toneOn ? "Stop" : "Graj"}
          </Button>
        </div>

        <div className="grid gap-1">
          <Label htmlFor="tone-freq" className="sr-only">
            Częstotliwość (skala logarytmiczna)
          </Label>
          <input
            id="tone-freq"
            type="range"
            min={0}
            max={SLIDER_STEPS}
            step={1}
            value={pos}
            onChange={(e) => setPos(Number(e.target.value))}
            className="w-full accent-primary h-8"
          />
          <div className="flex justify-between text-[10px] sm:text-xs text-muted-foreground font-mono">
            <span>20 Hz</span>
            <span>200 Hz</span>
            <span>2 kHz</span>
            <span>20 kHz</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {TONE_PRESETS.map((f) => (
            <Pill
              key={f}
              active={Math.abs(toneFreq - f) / f < 0.004}
              onClick={() => setPos(Math.round(positionFromFreq(f) * SLIDER_STEPS))}
            >
              {formatHz(f)}
            </Pill>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">Kanał:</span>
          {CHANNEL_LABELS.map((c) => (
            <Pill key={c.id} active={channels === c.id} onClick={() => setChannels(c.id)}>
              {c.label}
            </Pill>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          Głośność generatora ustawiasz wspólnym suwakiem poziomu nad zakładkami.
        </p>
      </Section>
    </div>
  );
};

// ---------------------------------------------------------------- 3. test slyszenia

type HearingPhase = "idle" | "test" | "done";

const HearingTab = ({ engine, ready }: { engine: AudioEngine; ready: boolean }) => {
  const [ear, setEar] = useState<Channels>("B");
  const [phase, setPhase] = useState<HearingPhase>("idle");
  const [idx, setIdx] = useState(0);
  const [result, setResult] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);

  const playStep = (i: number) => {
    engine.stopAll();
    const [l, r] = CHANNEL_GAINS[ear];
    if (engine.pulses(HEARING_STEPS[i], 3, l, r, () => setPlaying(false))) setPlaying(true);
  };

  const start = () => {
    if (!ready || !engine.ensure()) return;
    // Przy probkowaniu 32 kHz (zdarza sie na starszych telefonach) 20 kHz po prostu nie da sie zagrac.
    const nyquist = engine.sampleRate / 2;
    const first = HEARING_STEPS.findIndex((f) => f < nyquist - 200);
    const i = first < 0 ? HEARING_STEPS.length - 1 : first;
    setIdx(i);
    setResult(null);
    setPhase("test");
    playStep(i);
  };

  const heard = () => {
    engine.stopAll();
    setResult(HEARING_STEPS[idx]);
    setPhase("done");
  };

  const notHeard = () => {
    const next = idx + 1;
    if (next >= HEARING_STEPS.length) {
      engine.stopAll();
      setResult(null);
      setPhase("done");
      return;
    }
    setIdx(next);
    playStep(next);
  };

  const earName = ear === "B" ? "oboje uszu" : ear === "L" ? "lewego ucha" : "prawego ucha";

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Zaczynamy od 20 kHz i schodzimy w dół. Przy każdym kroku zagrają trzy krótkie piski — odpowiedz, czy je
        słyszysz. Najlepiej w cichym pokoju, na przewodowych słuchawkach (Bluetooth i MP3 często obcinają górę powyżej
        ~16 kHz).
      </p>

      {phase === "idle" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">Ucho:</span>
            {CHANNEL_LABELS.map((c) => (
              <Pill key={c.id} active={ear === c.id} onClick={() => setEar(c.id)}>
                {c.label}
              </Pill>
            ))}
          </div>
          <Button onClick={start} disabled={!ready} size="lg" className="w-full sm:w-auto">
            <Play className="w-4 h-4" />
            Rozpocznij test
          </Button>
        </div>
      )}

      {phase === "test" && (
        <div className="space-y-4">
          <div className="rounded-lg border bg-muted/40 p-4 text-center space-y-1">
            <div className="text-xs text-muted-foreground">
              Krok {idx + 1} z {HEARING_STEPS.length} · test dla {earName}
            </div>
            <div className="text-4xl font-mono tabular-nums">{formatHz(HEARING_STEPS[idx])}</div>
            <div className="text-xs text-muted-foreground h-4">{playing ? "gra…" : " "}</div>
            <div className="h-1.5 rounded-full bg-muted overflow-hidden mt-2">
              <div
                className="h-full bg-primary transition-all"
                style={{ width: `${((idx + 1) / HEARING_STEPS.length) * 100}%` }}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button size="lg" onClick={heard} className="h-14 text-base">
              Słyszę
            </Button>
            <Button size="lg" variant="outline" onClick={notHeard} className="h-14 text-base">
              Nie słyszę
            </Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" size="sm" onClick={() => playStep(idx)}>
              Zagraj ponownie
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                engine.stopAll();
                setPhase("idle");
              }}
            >
              Przerwij
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Jeśli zamiast pisku słyszysz cichy trzask, szum albo niższy ton — to zniekształcenia toru, nie ten dźwięk.
            Odpowiedz wtedy „Nie słyszę”. Nie podgłaśniaj ponad komfort, żeby „dogonić” wysokie tony.
          </p>
        </div>
      )}

      {phase === "done" && (
        <div className="space-y-4">
          <div className="rounded-lg border bg-muted/40 p-4 space-y-2">
            <div className="text-xs text-muted-foreground">Najwyższy usłyszany ton ({earName})</div>
            <div className="text-4xl font-mono tabular-nums">{result === null ? "< 8 kHz" : formatHz(result)}</div>
            <p className="text-sm">{hearingAgeNote(result)}</p>
          </div>
          <div className="rounded-lg border-2 border-dashed p-3 text-sm space-y-1">
            <p className="font-semibold">To nie jest badanie słuchu.</p>
            <p className="text-muted-foreground">
              Wynik zależy od głośności, słuchawek, przetwornika DAC, przeglądarki i hałasu otoczenia. Widełki wiekowe są
              bardzo orientacyjne i różnią się między osobami. Jeśli coś Cię niepokoi (szumy uszne, przytłumienie,
              różnica między uszami) — zgłoś się do laryngologa lub audiologa.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setPhase("idle")}>Jeszcze raz</Button>
            <span className="text-xs text-muted-foreground self-center">
              Wskazówka: powtórz osobno dla lewego i prawego ucha.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- 4. kalkulator mocy

const VERDICT_UI: Record<Verdict, { icon: string; title: string; cls: string }> = {
  ok: { icon: "✓", title: "Wystarczy", cls: "border-primary bg-primary/10" },
  edge: { icon: "⚠", title: "Na granicy", cls: "border-border bg-muted" },
  weak: { icon: "✗", title: "Za słaby", cls: "border-destructive bg-destructive/10" },
};

const SPL_SCALE_MIN = 70;
const SPL_SCALE_MAX = 140;
const splPos = (spl: number) =>
  Math.min(100, Math.max(0, ((spl - SPL_SCALE_MIN) / (SPL_SCALE_MAX - SPL_SCALE_MIN)) * 100));

const PowerTab = () => {
  const [zRaw, setZRaw] = useState("32");
  const [sRaw, setSRaw] = useState("102");
  const [unit, setUnit] = useState<SensitivityUnit>("mW");
  const [splRaw, setSplRaw] = useState("110");

  const [dapMode, setDapMode] = useState<"V" | "mW">("V");
  const [vRaw, setVRaw] = useState("2");
  const [pRaw, setPRaw] = useState("100");
  const [rRaw, setRRaw] = useState("32");
  const [zoRaw, setZoRaw] = useState("0");

  const z = parseNum(zRaw);
  const s = parseNum(sRaw);
  const spl = parseNum(splRaw);
  const headphoneOk = isPositive(z) && Number.isFinite(s) && Number.isFinite(spl);

  const sMw = headphoneOk ? toDbPerMw(s, unit, z) : NaN;
  const sV = headphoneOk ? toDbPerV(s, unit, z) : NaN;
  const need = headphoneOk ? requiredDrive(z, sMw, spl) : null;

  const zo = parseNum(zoRaw);
  const vOpen =
    dapMode === "V"
      ? parseNum(vRaw)
      : isPositive(parseNum(pRaw)) && isPositive(parseNum(rRaw))
        ? voltageFromPower(parseNum(pRaw), parseNum(rRaw))
        : NaN;
  const dap =
    headphoneOk && isPositive(vOpen) ? dapPerformance(vOpen, isPositive(zo) ? zo : 0, z, sMw, spl) : null;
  const verdict = dap ? headroomVerdict(dap.headroomDb) : null;
  const ratedLoad = parseNum(rRaw);

  return (
    <div className="space-y-4">
      <Section
        title="Słuchawki: ile trzeba, żeby zagrały"
        hint="Docelowe 110 dB SPL to szczyty — zapas na dynamikę dobrze nagranej muzyki. Średni poziom słuchania to zwykle 75–85 dB."
      >
        <div className="flex flex-wrap gap-2">
          {HEADPHONE_PRESETS.map((p) => (
            <Pill
              key={p.label}
              active={z === p.impedance && s === p.sensitivity && unit === p.unit}
              onClick={() => {
                setZRaw(String(p.impedance));
                setSRaw(String(p.sensitivity));
                setUnit(p.unit);
              }}
            >
              {p.label}
            </Pill>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <NumberField id="hp-z" label="Impedancja" value={zRaw} onChange={setZRaw} suffix="Ω" />
          <div className="grid gap-1.5 min-w-0">
            <Label htmlFor="hp-s">Czułość</Label>
            <Input id="hp-s" value={sRaw} inputMode="decimal" onChange={(e) => setSRaw(e.target.value)} />
            <div className="flex gap-1">
              <Pill active={unit === "mW"} onClick={() => setUnit("mW")}>
                dB/mW
              </Pill>
              <Pill active={unit === "V"} onClick={() => setUnit("V")}>
                dB/V
              </Pill>
            </div>
          </div>
          <NumberField id="hp-spl" label="Docelowy szczyt SPL" value={splRaw} onChange={setSplRaw} suffix="dB" />
        </div>

        {need ? (
          <>
            <div className="grid grid-cols-1 min-[400px]:grid-cols-3 gap-2">
              <Stat label="Napięcie" value={`${formatSmart(need.vrms)} Vrms`} />
              <Stat label="Prąd" value={`${formatSmart(need.currentMa)} mA`} />
              <Stat label="Moc" value={`${formatSmart(need.powerMw)} mW`} />
            </div>
            <p className="text-xs text-muted-foreground">
              Czułość w obu jednostkach: {formatFixed(sMw)} dB/mW = {formatFixed(sV)} dB/V (przy {formatSmart(z)} Ω).
              Przeliczenie: dB/mW = dB/V + 10·log₁₀(Z / 1000 Ω).
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Uzupełnij impedancję, czułość i docelowy SPL.</p>
        )}
      </Section>

      <Section
        title="Twój DAP: czy da radę?"
        hint="Wpisz moc wyjścia słuchawkowego ze specyfikacji. Liczymy, jaki maksymalny SPL osiągną słuchawki z góry."
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">Specyfikacja podana jako:</span>
          <Pill active={dapMode === "V"} onClick={() => setDapMode("V")}>
            Vrms
          </Pill>
          <Pill active={dapMode === "mW"} onClick={() => setDapMode("mW")}>
            mW @ Ω
          </Pill>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {dapMode === "V" ? (
            <NumberField id="dap-v" label="Napięcie wyjściowe" value={vRaw} onChange={setVRaw} suffix="Vrms" />
          ) : (
            <>
              <NumberField id="dap-p" label="Moc" value={pRaw} onChange={setPRaw} suffix="mW" />
              <NumberField id="dap-r" label="przy obciążeniu" value={rRaw} onChange={setRRaw} suffix="Ω" />
            </>
          )}
          <NumberField id="dap-zo" label="Impedancja wyjściowa" value={zoRaw} onChange={setZoRaw} suffix="Ω" />
        </div>

        {dap && verdict ? (
          <div className="space-y-3">
            <div className={`rounded-lg border-2 p-4 ${VERDICT_UI[verdict].cls}`}>
              <div className="text-xl font-semibold">
                {VERDICT_UI[verdict].icon} {VERDICT_UI[verdict].title}
              </div>
              <div className="text-sm mt-1">
                Maks. {formatFixed(dap.maxSpl)} dB SPL, zapas względem celu{" "}
                <span className="font-mono">
                  {dap.headroomDb >= 0 ? "+" : "−"}
                  {formatFixed(Math.abs(dap.headroomDb))} dB
                </span>
              </div>
            </div>

            <div aria-hidden>
              <div className="relative h-4 rounded-full bg-muted overflow-hidden border">
                <div className="absolute inset-y-0 left-0 bg-primary/60" style={{ width: `${splPos(dap.maxSpl)}%` }} />
                <div className="absolute inset-y-0 w-0.5 bg-foreground" style={{ left: `${splPos(spl)}%` }} />
              </div>
              <div className="flex justify-between text-[10px] sm:text-xs text-muted-foreground font-mono mt-1">
                <span>{SPL_SCALE_MIN} dB</span>
                <span>kreska = cel {formatSmart(spl)} dB</span>
                <span>{SPL_SCALE_MAX} dB</span>
              </div>
            </div>

            <div className="grid grid-cols-1 min-[400px]:grid-cols-3 gap-2">
              <Stat label="Napięcie na słuchawkach" value={`${formatSmart(dap.vLoad)} Vrms`} />
              <Stat label="Prąd" value={`${formatSmart(dap.currentMa)} mA`} />
              <Stat label="Moc w słuchawkach" value={`${formatSmart(dap.powerMw)} mW`} />
            </div>

            <ul className="text-xs text-muted-foreground list-disc pl-5 space-y-1">
              <li>Werdykt: zapas ≥ 3 dB — wystarczy; od −3 do +3 dB — na granicy; poniżej −3 dB — za słaby.</li>
              <li>
                Zakładamy, że wyjście ogranicza napięcie (typowe dla DAP). Gain „high” w odtwarzaczu to zwykle inne,
                wyższe napięcie — sprawdź specyfikację dla obu trybów.
              </li>
              {dapMode === "mW" && isPositive(ratedLoad) && z < ratedLoad && (
                <li>
                  Słuchawki mają niższą impedancję niż punkt pomiaru ({formatSmart(ratedLoad)} Ω) — wzmacniacz może
                  wcześniej trafić na limit prądu, więc wynik jest optymistyczny.
                </li>
              )}
              {Number.isFinite(dap.dampingFactor) && dap.dampingFactor < 8 && (
                <li>
                  Impedancja wyjściowa jest większa niż 1/8 impedancji słuchawek (współczynnik tłumienia{" "}
                  {formatSmart(dap.dampingFactor)}). Przy wielodrożnych dokanałówkach zmieni to brzmienie — charakterystyka
                  zacznie zależeć od wykresu impedancji.
                </li>
              )}
            </ul>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Uzupełnij dane słuchawek powyżej i parametry wyjścia DAP.</p>
        )}
      </Section>
    </div>
  );
};

// ---------------------------------------------------------------- 5. pojemnosc karty

const CardTab = () => {
  const [sizeRaw, setSizeRaw] = useState("256");
  const [formatId, setFormatId] = useState(FORMAT_PRESETS[0].id);
  const [albumRaw, setAlbumRaw] = useState("45");

  const size = parseNum(sizeRaw);
  const albumMin = parseNum(albumRaw);
  const valid = isPositive(size) && isPositive(albumMin);
  const format = FORMAT_PRESETS.find((f) => f.id === formatId)!;

  const rows = useMemo(
    () =>
      valid ? FORMAT_PRESETS.map((f) => ({ format: f, cap: cardCapacity(size, f.kbps, albumMin) })) : [],
    [valid, size, albumMin],
  );
  const maxHours = Math.max(1, ...rows.map((r) => r.cap.hours));
  const current = rows.find((r) => r.format.id === formatId)?.cap;

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Rozmiar karty</Label>
        <div className="flex flex-wrap gap-2">
          {CARD_SIZES_GB.map((g) => (
            <Pill key={g} active={size === g} onClick={() => setSizeRaw(String(g))}>
              {g >= 1024 ? "1 TB" : `${g} GB`}
            </Pill>
          ))}
        </div>
        <div className="grid gap-3 grid-cols-2 max-w-md">
          <NumberField id="card-size" label="Własny rozmiar" value={sizeRaw} onChange={setSizeRaw} suffix="GB" />
          <NumberField id="card-album" label="Średni album" value={albumRaw} onChange={setAlbumRaw} suffix="min" />
        </div>
      </div>

      <div className="space-y-2">
        <Label>Format</Label>
        <div className="flex flex-wrap gap-2">
          {FORMAT_PRESETS.map((f) => (
            <Pill key={f.id} active={formatId === f.id} onClick={() => setFormatId(f.id)}>
              {f.label}
            </Pill>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {format.label}: średnio ~{formatInt(format.kbps)} kb/s — {format.note}.
        </p>
      </div>

      {valid && current ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Stat
              label="Muzyki na karcie"
              value={`${formatSmart(current.hours)} h`}
              sub={current.hours >= 48 ? `≈ ${formatSmart(current.hours / 24)} dni non stop` : undefined}
            />
            <Stat
              label="Albumów"
              value={`≈ ${formatInt(current.albums)}`}
              sub={`po ${formatSmart(albumMin)} min`}
            />
          </div>

          <div className="space-y-2">
            <div className="text-sm font-medium">Porównanie formatów ({formatSmart(size)} GB)</div>
            {rows.map(({ format: f, cap }) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFormatId(f.id)}
                className={`w-full text-left rounded-md border p-2 transition-colors ${
                  f.id === formatId ? "border-primary bg-accent" : "hover:bg-accent"
                }`}
              >
                <div className="flex justify-between gap-2 text-sm">
                  <span className="font-medium">{f.label}</span>
                  <span className="font-mono tabular-nums text-right">
                    {formatSmart(cap.hours)} h · {formatInt(cap.albums)} alb.
                  </span>
                </div>
                <div className="h-1.5 mt-1.5 rounded-full bg-muted overflow-hidden">
                  <div className="h-full bg-primary" style={{ width: `${(cap.hours / maxHours) * 100}%` }} />
                </div>
              </button>
            ))}
          </div>

          <ul className="text-xs text-muted-foreground list-disc pl-5 space-y-1">
            <li>
              Producenci liczą GB dziesiętnie (1 GB = 10⁹ B). System pokaże tę kartę jako ok.{" "}
              {formatSmart(current.shownGiB)} „GB” (naprawdę GiB) — to nie jest oszustwo, tylko inna jednostka.
            </li>
            <li>Odejmujemy ~3% na system plików (exFAT/FAT32), okładki i pliki indeksu odtwarzacza.</li>
            <li>
              FLAC kompresuje różnie zależnie od muzyki: klasyka i jazz zajmują mniej, głośny rock i elektronika więcej.
              Traktuj wynik jako szacunek ±20%.
            </li>
          </ul>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Podaj rozmiar karty i długość albumu.</p>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- strona

const HeadphoneLab = () => {
  useProjectPageTitle("laboratoriumSluchawek", "Laboratorium słuchawek");
  const [tab, setTab] = useState<Tab>("kanaly");
  const [engine] = useState(() => new AudioEngine());
  const [acknowledged, setAcknowledged] = useState(false);
  const [levelDb, setLevelDb] = useState(DEFAULT_LEVEL_DB);

  useEffect(() => {
    engine.setLevel(levelDb);
  }, [engine, levelDb]);

  // Zmiana zakladki ucisza wszystko - dzwiek grajacy "spod spodu" innej zakladki bylby mylacy,
  // a przy tescie sluchu wrecz nieprzyjemny.
  useEffect(() => () => engine.stopAll(), [engine, tab]);

  // Przy wyjsciu ze strony zamykamy kontekst, zeby przegladarka zwolnila urzadzenie audio.
  useEffect(() => () => engine.close(), [engine]);

  const ready = acknowledged && AudioEngine.supported;

  return (
    <div className="min-h-screen bg-background container mx-auto p-4 pt-16 sm:pt-4 max-w-3xl xl:max-w-5xl">
      <SiteHomeButton />
      <SiteControls />

      <Card className="w-full">
        <CardHeader>
          <CardTitle className="text-2xl font-bold">Laboratorium słuchawek</CardTitle>
          <CardDescription>
            Testy kanałów, fazy i pasma oraz kalkulatory dla każdego, kto dłubie w odtwarzaczach. Dźwięk generuje Twoja
            przeglądarka — nic nie jest pobierane ani wysyłane.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="flex flex-wrap gap-2">
            {TABS.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  aria-pressed={tab === t.id}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-9 rounded-full text-sm border transition-colors ${
                    tab === t.id
                      ? "bg-primary text-primary-foreground border-primary font-medium"
                      : "border-input hover:bg-accent"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {t.label}
                </button>
              );
            })}
          </div>

          {AUDIO_TABS.includes(tab) && (
            <LevelPanel
              acknowledged={acknowledged}
              onAcknowledge={() => {
                // Gest uzytkownika - dobry moment, zeby od razu utworzyc i odblokowac AudioContext.
                engine.ensure();
                setLevelDb(DEFAULT_LEVEL_DB);
                setAcknowledged(true);
              }}
              levelDb={levelDb}
              onLevel={setLevelDb}
              onStop={() => engine.stopAll()}
            />
          )}

          {tab === "kanaly" && <ChannelsTab engine={engine} ready={ready} />}
          {tab === "sweep" && <SweepTab engine={engine} ready={ready} />}
          {tab === "sluch" && <HearingTab engine={engine} ready={ready} />}
          {tab === "moc" && <PowerTab />}
          {tab === "karta" && <CardTab />}
        </CardContent>
      </Card>

      <PageFooter />
    </div>
  );
};

export default HeadphoneLab;
