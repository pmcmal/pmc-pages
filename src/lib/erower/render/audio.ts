// Dzwiek jazdy: czysta synteza Web Audio, bez plikow. Silnik (dwa oscylatory),
// wiatr i chrzest nawierzchni (szum filtrowany), jednorazowe efekty (dziura,
// kaluza, pikniecie baterii). Kontekst powstaje dopiero po gescie uzytkownika
// (polityka autoplay), a w pauzie jest zawieszany.
import type { RideState } from "../types";

export interface AudioParams {
  engineFreq: number;
  engineGain: number;
  windGain: number;
  windFreq: number;
  /** Chrzest nawierzchni nieasfaltowej. */
  roadGain: number;
}

/** Odwzorowanie stanu jazdy na parametry dzwieku (czyste, do testow). */
export function audioParams(state: Pick<RideState, "speed" | "motorPower" | "surface">, maxPower = 500): AudioParams {
  const v = Math.max(0, state.speed);
  const power = Math.min(1, Math.max(0, state.motorPower) / maxPower);
  const rough = state.surface === "asphalt" ? 0 : state.surface === "gravel" ? 1 : state.surface === "dirt" ? 0.9 : 0.7;
  return {
    // silnik elektryczny: wycie rosnace z predkoscia, cichy, gdy nie pracuje
    engineFreq: 90 + v * 16,
    engineGain: power > 0.01 ? 0.015 + power * 0.07 : 0,
    windGain: Math.min(0.22, (v / 12) ** 2 * 0.1),
    windFreq: 400 + v * 60,
    roadGain: Math.min(0.12, rough * Math.min(1, v / 8) * 0.09),
  };
}

export interface AmbienceParams {
  /** Szum deszczu (0 = sucho). */
  rainGain: number;
  /** Dodatek do szumu wiatru od wiatru zdarzen: w twarz mocniej niz w plecy. */
  windBoost: number;
  /** Warkot traktora: glosnosc zalezy od odleglosci, wysokosc od predkosci. */
  tractorGain: number;
  tractorFreq: number;
}

/** Dzwieki zdarzen na trasie z RideState (czyste, do testow). */
export function ambienceParams(state: Pick<RideState, "s" | "wind" | "rain" | "tractor">): AmbienceParams {
  const rain = Math.min(1, Math.max(0, state.rain ?? 0));
  const wind = state.wind ?? 0;
  const tr = state.tractor;
  const dist = tr?.active ? Math.abs(tr.s + 2.8 - state.s) : Infinity;
  return {
    rainGain: rain * 0.2,
    windBoost: Math.min(0.14, Math.max(0, -wind) * 0.035 + Math.max(0, wind) * 0.012),
    tractorGain: tr?.active ? Math.max(0, 1 - dist / 70) ** 2 * 0.16 : 0,
    tractorFreq: 38 + (tr?.speed ?? 3.6) * 4,
  };
}

const MUTE_KEY = "pmc-erower-sound";

export const loadSoundEnabled = (): boolean => {
  try {
    return localStorage.getItem(MUTE_KEY) !== "off";
  } catch {
    return true;
  }
};

export const storeSoundEnabled = (on: boolean): void => {
  try {
    localStorage.setItem(MUTE_KEY, on ? "on" : "off");
  } catch {
    // brak dostepu do pamieci przegladarki - preferencja nie przetrwa odswiezenia
  }
};

export class RideAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private roadGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private tractorGain: GainNode | null = null;
  private tractorOsc: OscillatorNode | null = null;
  private noise: AudioBuffer | null = null;
  private enabled: boolean;
  private paused = false;

  constructor(enabled = true) {
    this.enabled = enabled;
  }

  get isEnabled() {
    return this.enabled;
  }

  /** Wywolac z gestu uzytkownika (klik, klawisz, dotyk): tworzy lub wznawia kontekst. */
  unlock() {
    if (!this.enabled || this.paused) return;
    if (!this.ctx) this.init();
    if (this.ctx && this.ctx.state === "suspended") void this.ctx.resume().catch(() => undefined);
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (on) this.unlock();
    this.applyMaster();
  }

  setPaused(paused: boolean) {
    this.paused = paused;
    if (!this.ctx) return;
    if (paused) void this.ctx.suspend().catch(() => undefined);
    else this.unlock();
  }

  private applyMaster() {
    if (!this.ctx || !this.master) return;
    this.master.gain.setTargetAtTime(this.enabled ? 0.8 : 0, this.ctx.currentTime, 0.05);
  }

  private init() {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.connect(ctx.destination);
    this.applyMaster();

    // szum bialy 2 s w petli: wspolne zrodlo dla wiatru, chrzestu i efektow
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buf;

    // silnik: pila + kwadrat oktawe wyzej przez dolnoprzepust
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1400;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = "sawtooth";
    this.engineOsc2 = ctx.createOscillator();
    this.engineOsc2.type = "square";
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    this.engineOsc.connect(lp);
    this.engineOsc2.connect(g2).connect(lp);
    lp.connect(this.engineGain).connect(this.master);
    this.engineOsc.start();
    this.engineOsc2.start();

    // wiatr: szum przez pasmowy
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = "bandpass";
    this.windFilter.frequency.value = 500;
    this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.noiseSource().connect(this.windFilter).connect(this.windGain).connect(this.master);

    // chrzest szutru/ziemi: szum przez dolnoprzepust
    const roadLp = ctx.createBiquadFilter();
    roadLp.type = "lowpass";
    roadLp.frequency.value = 900;
    this.roadGain = ctx.createGain();
    this.roadGain.gain.value = 0;
    this.noiseSource().connect(roadLp).connect(this.roadGain).connect(this.master);

    // deszcz: szum przez gorno- i dolnoprzepust (syczenie kropel)
    const rainHp = ctx.createBiquadFilter();
    rainHp.type = "highpass";
    rainHp.frequency.value = 1600;
    const rainLp = ctx.createBiquadFilter();
    rainLp.type = "lowpass";
    rainLp.frequency.value = 7000;
    this.rainGain = ctx.createGain();
    this.rainGain.gain.value = 0;
    this.noiseSource().connect(rainHp).connect(rainLp).connect(this.rainGain).connect(this.master);

    // traktor: niska pila przez dolnoprzepust, modulowana amplituda ("pykanie" diesla)
    const trLp = ctx.createBiquadFilter();
    trLp.type = "lowpass";
    trLp.frequency.value = 260;
    this.tractorOsc = ctx.createOscillator();
    this.tractorOsc.type = "sawtooth";
    this.tractorOsc.frequency.value = 52;
    const am = ctx.createGain();
    am.gain.value = 0.55;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 12;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.45;
    lfo.connect(lfoDepth).connect(am.gain);
    this.tractorGain = ctx.createGain();
    this.tractorGain.gain.value = 0;
    this.tractorOsc.connect(trLp).connect(am).connect(this.tractorGain).connect(this.master);
    this.tractorOsc.start();
    lfo.start();
  }

  private noiseSource() {
    const src = this.ctx!.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start();
    return src;
  }

  /** Co klatke: dostraja ciagle dzwieki do stanu jazdy. */
  update(state: RideState, maxPower?: number) {
    const ctx = this.ctx;
    if (!ctx || !this.enabled || this.paused || ctx.state !== "running") return;
    const p = audioParams(state, maxPower);
    const t = ctx.currentTime;
    this.engineOsc!.frequency.setTargetAtTime(p.engineFreq, t, 0.05);
    this.engineOsc2!.frequency.setTargetAtTime(p.engineFreq * 2.01, t, 0.05);
    this.engineGain!.gain.setTargetAtTime(p.engineGain, t, 0.08);
    const a = ambienceParams(state);
    this.windGain!.gain.setTargetAtTime(p.windGain + a.windBoost, t, 0.1);
    this.rainGain!.gain.setTargetAtTime(a.rainGain, t, 0.3);
    this.tractorGain!.gain.setTargetAtTime(a.tractorGain, t, 0.15);
    this.tractorOsc!.frequency.setTargetAtTime(a.tractorFreq, t, 0.2);
    this.windFilter!.frequency.setTargetAtTime(p.windFreq, t, 0.1);
    this.roadGain!.gain.setTargetAtTime(p.roadGain, t, 0.1);
  }

  /** Efekty jednorazowe po nazwie zdarzenia z RideState.events. */
  event(name: string) {
    const ctx = this.ctx;
    if (!ctx || !this.enabled || this.paused || ctx.state !== "running") return;
    if (name === "pothole") this.thump();
    else if (name === "bump") this.thump(0.5);
    else if (name === "puddle") this.splash();
    else if (name === "battery:20" || name === "battery:5") this.beep(name === "battery:5" ? 3 : 2);
    else if (name.startsWith("checkpoint:")) this.beep(1, 880);
    else if (name === "dog:start") this.bark(2, 0.9);
    else if (name === "dog:caught") { this.bark(3, 1.3); this.thump(0.5); }
    else if (name === "dog:escaped") this.beep(1, 1568);
    else if (name === "tractor:hit") { this.thump(1.2); this.noiseBurst(0.3, 350, 0.3, "bandpass"); }
    else if (name === "tractor:start") this.noiseBurst(0.9, 160, 0.2, "lowpass");
    else if (name === "wind:head" || name === "wind:tail") this.whoosh(name === "wind:head" ? 1 : 0.6);
    else if (name === "rain:start") this.noiseBurst(1.2, 400, 0.18, "lowpass");
    else if (name === "regen") this.chime([660, 990], 0.09, "sine");
    else if (name === "coin") this.coinBlip();
    else if (name === "parcel") this.chime([523, 659], 0.09, "triangle");
    else if (name === "delivery") this.chime([523, 659, 784, 1047], 0.11, "triangle");
    else if (name === "deliveryFull") this.beep(2, 440);
  }

  /** Szczekniecie: krotki ton w dol przez pasmowy (formant) plus szum; kilka pod rzad. */
  private bark(count: number, loud: number) {
    const ctx = this.ctx!;
    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + i * 0.27;
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(520 - i * 20, t);
      osc.frequency.exponentialRampToValueAtTime(210, t + 0.13);
      const f = ctx.createBiquadFilter();
      f.type = "bandpass";
      f.frequency.value = 900;
      f.Q.value = 1.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.32 * loud, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
      osc.connect(f).connect(g).connect(this.master!);
      osc.start(t);
      osc.stop(t + 0.2);
      this.noiseBurst(0.08, 1800, 0.1 * loud, "bandpass");
    }
  }

  /** Podmuch: szum przez pasmowy z filtrem przesuwanym w gore i w dol. */
  private whoosh(strength: number) {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = 0.9;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(1300, t + 0.7);
    f.frequency.exponentialRampToValueAtTime(400, t + 1.6);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3 * strength, t + 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.7);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t, Math.random());
    src.stop(t + 1.8);
  }

  /** Krotkie "bling" monety: dwa szybkie tony w gore (kwadrat, cichy, zeby nie meczyl przy seriach). */
  private coinBlip() {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(988, t);
    osc.frequency.setValueAtTime(1319, t + 0.06);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + 0.22);
  }

  /** Jingle: kolejne tony arpeggio co `step` s (odbior paczki, dostawa). */
  private chime(freqs: number[], step: number, type: OscillatorType) {
    const ctx = this.ctx!;
    freqs.forEach((f, i) => {
      const t = ctx.currentTime + i * step;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + step * 2.6);
      osc.connect(g).connect(this.master!);
      osc.start(t);
      osc.stop(t + step * 2.7);
    });
  }

  private thump(strength = 1) {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.18);
    g.gain.setValueAtTime(0.5 * strength, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + 0.25);
    this.noiseBurst(0.12, 700, 0.25 * strength, "lowpass");
  }

  private splash() {
    this.noiseBurst(0.35, 2200, 0.28, "bandpass");
    this.noiseBurst(0.2, 900, 0.2, "lowpass");
  }

  private noiseBurst(duration: number, freq: number, gain: number, type: BiquadFilterType) {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t, Math.random());
    src.stop(t + duration + 0.05);
  }

  private beep(count: number, freq = 1250) {
    const ctx = this.ctx!;
    for (let i = 0; i < count; i++) {
      const t = ctx.currentTime + i * 0.16;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "square";
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
      osc.connect(g).connect(this.master!);
      osc.start(t);
      osc.stop(t + 0.13);
    }
  }

  dispose() {
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) void ctx.close().catch(() => undefined);
  }
}
