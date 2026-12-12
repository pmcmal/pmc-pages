// Efekty dzwiekowe syntetyzowane w Web Audio - bez plikow audio.
// AudioContext tworzymy leniwie przy pierwszym gescie uzytkownika (przegladarki
// blokuja autoodtwarzanie) i zamykamy przy odmontowaniu strony.
// Dzwieki sa dlawione per typ: przy 600 wrogach "trafienie" padaloby setki
// razy na sekunde i zlewalo sie w szum oraz zjadalo CPU.

import type { GameEventType } from "./types";

type Ctor = typeof AudioContext;

const THROTTLE: Partial<Record<GameEventType, number>> = {
  shoot: 0.07,
  hit: 0.05,
  kill: 0.045,
  pickup: 0.035,
  popup: 0.25,
  zap: 0.1,
  beam: 0.1,
  pulse: 0.2,
  trap: 0.2,
  dash: 0.1,
  hurt: 0.15,
};

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private volume = 0.6;
  private readonly last = new Map<GameEventType, number>();
  private pickupStreak = 0;
  private pickupLast = 0;

  /** Wolac z obslugi klikniecia/klawisza - wtedy przegladarka pozwala na dzwiek. */
  unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
      const AC = w.AudioContext ?? w.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
      } catch {
        // brak audio (np. zablokowane przez polityke) - gra dziala bez dzwieku
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume * 0.5;
      this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 0.5);
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => undefined);
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.volume * 0.5, this.ctx.currentTime, 0.02);
  }

  suspend(): void {
    if (this.ctx && this.ctx.state === "running") void this.ctx.suspend().catch(() => undefined);
  }

  resume(): void {
    if (this.ctx && this.ctx.state === "suspended") void this.ctx.resume().catch(() => undefined);
  }

  dispose(): void {
    if (this.ctx) void this.ctx.close().catch(() => undefined);
    this.ctx = null;
    this.master = null;
  }

  play(type: GameEventType): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.volume <= 0 || ctx.state !== "running") return;
    const now = ctx.currentTime;
    const thr = THROTTLE[type];
    if (thr) {
      const l = this.last.get(type) ?? -1;
      if (now - l < thr) return;
      this.last.set(type, now);
    }
    switch (type) {
      case "shoot":
        this.tone("square", 900, 500, 0.05, 0.035);
        break;
      case "hit":
        this.tone("triangle", 240, 160, 0.04, 0.05);
        break;
      case "kill":
        this.burst(1400, 0.07, 0.08, "bandpass");
        break;
      case "pickup": {
        // rosnaca wysokosc przy serii zbieranych bitow - satysfakcjonujace "dzyn-dzyn"
        this.pickupStreak = now - this.pickupLast < 0.4 ? Math.min(this.pickupStreak + 1, 14) : 0;
        this.pickupLast = now;
        const f = 880 * Math.pow(2, this.pickupStreak / 12);
        this.tone("sine", f, f * 1.5, 0.06, 0.05);
        break;
      }
      case "levelup":
        this.arp([523, 659, 784, 1047, 1319], 0.07, "square", 0.06);
        break;
      case "evolve":
        this.arp([392, 523, 659, 784, 1047, 1319, 1568], 0.06, "sawtooth", 0.05);
        break;
      case "dash":
        this.burst(2400, 0.14, 0.08, "highpass");
        break;
      case "hurt":
        this.tone("sawtooth", 180, 70, 0.22, 0.12);
        break;
      case "pulse":
        this.tone("sine", 220, 55, 0.3, 0.14);
        break;
      case "beam":
        this.tone("sawtooth", 500, 1400, 0.12, 0.04);
        break;
      case "zap":
        this.tone("square", 1800, 300, 0.09, 0.035);
        this.burst(3000, 0.06, 0.04, "highpass");
        break;
      case "trap":
        this.tone("triangle", 140, 90, 0.15, 0.08);
        break;
      case "popup":
        // "dzwiek systemowy" okienka - dwa krotkie tony
        this.tone("sine", 660, 660, 0.06, 0.05);
        this.tone("sine", 990, 990, 0.08, 0.05, 0.07);
        break;
      case "wave":
        this.tone("square", 440, 440, 0.1, 0.05);
        this.tone("square", 440, 440, 0.1, 0.05, 0.16);
        break;
      case "boss":
        for (let i = 0; i < 3; i++) {
          this.tone("sawtooth", 520, 520, 0.16, 0.07, i * 0.36);
          this.tone("sawtooth", 390, 390, 0.16, 0.07, i * 0.36 + 0.18);
        }
        break;
      case "bossdie":
        this.burst(800, 0.9, 0.22, "lowpass");
        this.tone("sine", 160, 30, 0.9, 0.2);
        break;
      case "item":
        this.arp([784, 1175, 1568], 0.05, "triangle", 0.07);
        break;
      case "death":
        this.tone("sawtooth", 440, 40, 1.2, 0.14);
        this.burst(600, 0.8, 0.12, "lowpass");
        break;
      case "victory":
        this.arp([523, 659, 784, 1047, 784, 1047, 1319, 1568], 0.11, "triangle", 0.09);
        break;
    }
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0): void {
    const ctx = this.ctx as AudioContext;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master as GainNode);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(freq: number, dur: number, vol: number, kind: BiquadFilterType): void {
    const ctx = this.ctx as AudioContext;
    if (!this.noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = kind;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master as GainNode);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  private arp(notes: number[], step: number, type: OscillatorType, vol: number): void {
    for (let i = 0; i < notes.length; i++) this.tone(type, notes[i], notes[i], step * 1.6, vol, i * step);
  }
}
