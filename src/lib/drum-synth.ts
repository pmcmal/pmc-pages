// Silnik automatu perkusyjnego: synteza dzwiekow w Web Audio, planista krokow
// i kodowanie wzoru do linku. Wszystko jest syntetyzowane w locie - zadnych
// plikow z probkami, wiec strona nic nie pobiera i dziala offline.
//
// Ten plik nie importuje niczego z Reacta ani z DOM-u poza typami Web Audio,
// bo te same funkcje sluza do grania na zywo (AudioContext) i do eksportu
// WAV (OfflineAudioContext), a kodowanie wzoru testujemy zwyklym node.

export type TrackId = "kick" | "snare" | "chh" | "ohh" | "clap" | "tom" | "cowbell" | "bass";

export interface TrackInfo {
  id: TrackId;
  name: string;
  short: string;
}

// Kolejnosc ma znaczenie: tak samo sa ulozone sciezki w siatce, w linku i w
// planiscie. Zamkniety hi-hat jest przed otwartym, bo w tym samym kroku
// najpierw planujemy zamkniety - inaczej udusilby otwarty zaczynajacy sie
// w tej samej chwili.
export const TRACKS: TrackInfo[] = [
  { id: "kick", name: "Stopa", short: "Stopa" },
  { id: "snare", name: "Werbel", short: "Werbel" },
  { id: "chh", name: "Hi-hat zamknięty", short: "HH zam." },
  { id: "ohh", name: "Hi-hat otwarty", short: "HH otw." },
  { id: "clap", name: "Klask", short: "Klask" },
  { id: "tom", name: "Tom", short: "Tom" },
  { id: "cowbell", name: "Krowi dzwonek", short: "Dzwonek" },
  { id: "bass", name: "Bas", short: "Bas" },
];

export const TRACK_IDS: TrackId[] = TRACKS.map((t) => t.id);

// 0 = cisza, 1 = uderzenie, 2 = akcent.
export type StepValue = 0 | 1 | 2;
export type PatternLength = 8 | 16 | 32;
export const PATTERN_LENGTHS: PatternLength[] = [8, 16, 32];
export const MAX_STEPS = 32;

export const BPM_MIN = 60;
export const BPM_MAX = 200;
export const SWING_MAX = 60;

// Bas gra z pentatoniki a-moll w dwoch oktawach - w pentatonice trudno
// trafic "zla" nute, wiec kazda kombinacja kliknieta na oslep brzmi znosnie.
export const BASS_NOTES: { name: string; midi: number }[] = [
  { name: "A1", midi: 33 },
  { name: "C2", midi: 36 },
  { name: "D2", midi: 38 },
  { name: "E2", midi: 40 },
  { name: "G2", midi: 43 },
  { name: "A2", midi: 45 },
  { name: "C3", midi: 48 },
  { name: "D3", midi: 50 },
];

export interface Pattern {
  length: PatternLength;
  // Tablice maja zawsze MAX_STEPS elementow niezaleznie od dlugosci wzoru.
  // Dzieki temu skrocenie wzoru do 8 krokow i powrot do 16 nie kasuje
  // drugiej polowy, ktora uzytkownik juz wyklikal.
  steps: Record<TrackId, StepValue[]>;
  // Indeks w BASS_NOTES dla kazdego kroku basu (uzywany tylko gdy krok gra).
  bassNotes: number[];
}

export type Volumes = Record<TrackId, number>; // 0..100

export interface Song {
  pattern: Pattern;
  bpm: number;
  swing: number; // 0..SWING_MAX, procent dlugosci kroku
  volumes: Volumes;
}

export interface Mix {
  volumes: Volumes;
  muted: Record<TrackId, boolean>;
  solo: Record<TrackId, boolean>;
  master: number; // 0..100
}

export const DEFAULT_VOLUMES: Volumes = {
  kick: 85,
  snare: 75,
  chh: 60,
  ohh: 55,
  clap: 70,
  tom: 70,
  cowbell: 55,
  bass: 70,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export const emptyPattern = (length: PatternLength = 16): Pattern => {
  const steps = {} as Record<TrackId, StepValue[]>;
  for (const id of TRACK_IDS) steps[id] = new Array<StepValue>(MAX_STEPS).fill(0);
  return { length, steps, bassNotes: new Array<number>(MAX_STEPS).fill(0) };
};

// ------------------------------------------------------------------ presety

interface PresetDef {
  id: string;
  name: string;
  bpm: number;
  swing: number;
  // "X" = akcent, "x" = uderzenie, kropka = cisza. Bas: cyfra 1-8 to nuta
  // z BASS_NOTES; cyfry nie maja wielkich liter, wiec bas w presetach gra
  // bez akcentow - akcent latwo dodac pozniej drugim dotknieciem.
  rows: Partial<Record<Exclude<TrackId, "bass">, string>>;
  bass?: string;
}

// Wlasne, proste groove'y - nie kopie konkretnych utworow, tylko typowe
// schematy gatunkow, zeby bylo od czego zaczac.
const PRESET_DEFS: PresetDef[] = [
  {
    id: "four",
    name: "Cztery na podłogę",
    bpm: 124,
    swing: 0,
    rows: {
      kick: "X...X...X...X...",
      clap: "....X.......X...",
      chh: "x.x.x.x.x.x.x.x.",
      ohh: "..X...X...X...X.",
    },
    bass: "..1...1...1..41.",
  },
  {
    id: "break",
    name: "Breakbeat",
    bpm: 102,
    swing: 10,
    rows: {
      kick: "X.........X..x..",
      snare: "....X..x.x..X..x",
      chh: "x.x.x.x.x.x.x...",
      ohh: "..............X.",
      tom: "...........x.x..",
    },
    bass: "1.........3..1..",
  },
  {
    id: "boombap",
    name: "Boom bap",
    bpm: 88,
    swing: 28,
    rows: {
      kick: "X......x..X.....",
      snare: "....X.......X...",
      chh: "x.x.x.x.x.x.x.xx",
      cowbell: "...............x",
    },
    bass: "1......1..5.....",
  },
  {
    id: "dembow",
    name: "Reggaeton",
    bpm: 95,
    swing: 0,
    rows: {
      kick: "X...X...X...X...",
      snare: "...X..X....X..X.",
      chh: "x.x.x.x.x.x.x.x.",
      tom: "..............x.",
    },
    bass: "1.....1.4.....3.",
  },
  {
    id: "empty",
    name: "Pusty",
    bpm: 120,
    swing: 0,
    rows: {},
  },
];

const parseRow = (row: string | undefined): StepValue[] => {
  const out = new Array<StepValue>(MAX_STEPS).fill(0);
  if (!row) return out;
  // Wzor 16-krokowy powielamy na 32 kroki, zeby po przelaczeniu na 32
  // od razu gralo cos sensownego zamiast ciszy w drugiej polowie.
  for (let i = 0; i < MAX_STEPS; i++) {
    const ch = row[i % row.length];
    out[i] = ch === "X" ? 2 : ch === "x" ? 1 : 0;
  }
  return out;
};

export const PRESETS: { id: string; name: string; song: () => Omit<Song, "volumes"> }[] = PRESET_DEFS.map((def) => ({
  id: def.id,
  name: def.name,
  song: () => {
    const pattern = emptyPattern(16);
    for (const id of TRACK_IDS) {
      if (id === "bass") continue;
      pattern.steps[id] = parseRow(def.rows[id]);
    }
    if (def.bass) {
      for (let i = 0; i < MAX_STEPS; i++) {
        const ch = def.bass[i % def.bass.length];
        const n = Number.parseInt(ch, 10);
        if (n >= 1 && n <= BASS_NOTES.length) {
          pattern.steps.bass[i] = 1;
          pattern.bassNotes[i] = n - 1;
        }
      }
    }
    return { pattern, bpm: def.bpm, swing: def.swing };
  },
}));

// ------------------------------------------------- kodowanie wzoru do linku

// Format binarny (potem base64url), wersja 1:
//   [0] wersja, [1] bpm, [2] swing, [3] dlugosc wzoru,
//   [4..11] glosnosci 8 sciezek (0..100),
//   potem dla kazdej sciezki ceil(dlugosc/4) bajtow - 2 bity na krok,
//   na koncu nuty basu: ceil(dlugosc/2) bajtow - 4 bity na krok.
// Binarnie, bo 16 krokow zajmuje ~64 znaki zamiast kilkuset przy JSON-ie -
// link mozna wkleic w komunikator bez zawijania na trzy linijki.
// Kodujemy tylko kroki w obrebie dlugosci wzoru; reszta to i tak niewidoczne
// "zapasy" z dluzszej wersji, ktorych odbiorca nie potrzebuje.
const FORMAT_VERSION = 1;

const toBase64Url = (bytes: Uint8Array): string => {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const fromBase64Url = (s: string): Uint8Array | null => {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
};

export const encodeSong = (song: Song): string => {
  const len = song.pattern.length;
  const drumBytes = Math.ceil(len / 4);
  const bassBytes = Math.ceil(len / 2);
  const bytes = new Uint8Array(4 + TRACKS.length + TRACKS.length * drumBytes + bassBytes);
  bytes[0] = FORMAT_VERSION;
  bytes[1] = clamp(Math.round(song.bpm), BPM_MIN, BPM_MAX);
  bytes[2] = clamp(Math.round(song.swing), 0, SWING_MAX);
  bytes[3] = len;
  let o = 4;
  for (const id of TRACK_IDS) bytes[o++] = clamp(Math.round(song.volumes[id] ?? 0), 0, 100);
  for (const id of TRACK_IDS) {
    const steps = song.pattern.steps[id];
    for (let i = 0; i < len; i++) {
      bytes[o + (i >> 2)] |= (steps[i] & 3) << ((i & 3) * 2);
    }
    o += drumBytes;
  }
  for (let i = 0; i < len; i++) {
    bytes[o + (i >> 1)] |= (song.pattern.bassNotes[i] & 15) << ((i & 1) * 4);
  }
  return toBase64Url(bytes);
};

// Zwraca null przy kazdym bledzie - link moze byc uciety przez komunikator
// albo recznie poprawiony, a zly link ma dac zwykly wzor, nie wywrotke strony.
export const decodeSong = (code: string): Song | null => {
  const bytes = fromBase64Url(code.trim());
  if (!bytes || bytes.length < 4 + TRACKS.length) return null;
  if (bytes[0] !== FORMAT_VERSION) return null;
  const bpm = bytes[1];
  const swing = bytes[2];
  const len = bytes[3] as PatternLength;
  if (bpm < BPM_MIN || bpm > BPM_MAX || swing > SWING_MAX) return null;
  if (!PATTERN_LENGTHS.includes(len)) return null;
  const drumBytes = Math.ceil(len / 4);
  const bassBytes = Math.ceil(len / 2);
  if (bytes.length !== 4 + TRACKS.length + TRACKS.length * drumBytes + bassBytes) return null;

  const volumes = { ...DEFAULT_VOLUMES };
  let o = 4;
  for (const id of TRACK_IDS) volumes[id] = Math.min(100, bytes[o++]);

  const pattern = emptyPattern(len);
  for (const id of TRACK_IDS) {
    for (let i = 0; i < len; i++) {
      const v = (bytes[o + (i >> 2)] >> ((i & 3) * 2)) & 3;
      pattern.steps[id][i] = (v > 2 ? 2 : v) as StepValue;
    }
    o += drumBytes;
  }
  for (let i = 0; i < len; i++) {
    const n = (bytes[o + (i >> 1)] >> ((i & 1) * 4)) & 15;
    pattern.bassNotes[i] = n < BASS_NOTES.length ? n : 0;
  }
  // Krotszy wzor rozkladamy na cale 32 kroki, tak samo jak presety - po
  // wydluzeniu wzoru uzytkownik slyszy powtorzenie zamiast ciszy.
  for (let i = len; i < MAX_STEPS; i++) {
    for (const id of TRACK_IDS) pattern.steps[id][i] = pattern.steps[id][i % len];
    pattern.bassNotes[i] = pattern.bassNotes[i % len];
  }
  return { pattern, bpm, swing, volumes };
};

// --------------------------------------------------------------- synteza

export interface SynthGraph {
  ctx: BaseAudioContext;
  noise: AudioBuffer;
  trackGains: Record<TrackId, GainNode>;
  master: GainNode;
  compressor: DynamicsCompressorNode;
  // Ostatni otwarty hi-hat: zamkniety hi-hat go "dusi", jak w prawdziwej
  // perkusji, gdzie oba to ten sam talerz.
  openHat: { choke: GainNode; start: number } | null;
}

const makeNoise = (ctx: BaseAudioContext): AudioBuffer => {
  // Jedna sekunda bialego szumu wystarcza dla wszystkich dzwiekow szumowych;
  // kazde uderzenie startuje od innego miejsca bufora, wiec nie brzmi
  // identycznie jak kopiuj-wklej.
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buf;
};

export const createGraph = (ctx: BaseAudioContext): SynthGraph => {
  const compressor = ctx.createDynamicsCompressor();
  // Kompresor dziala tu jak miekki limiter: przy kilku akcentach naraz suma
  // przekracza 0 dBFS, a obcinanie w przegladarce brzmi jak trzask.
  compressor.threshold.value = -12;
  compressor.knee.value = 8;
  compressor.ratio.value = 6;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.2;
  compressor.connect(ctx.destination);

  const master = ctx.createGain();
  master.gain.value = 0.8;
  master.connect(compressor);

  const trackGains = {} as Record<TrackId, GainNode>;
  for (const id of TRACK_IDS) {
    const g = ctx.createGain();
    g.connect(master);
    trackGains[id] = g;
  }
  return { ctx, noise: makeNoise(ctx), trackGains, master, compressor, openHat: null };
};

// Glosnosc 0..100 na wzmocnienie: kwadrat daje bardziej "sluchowa" skale
// niz liniowa - polowa suwaka to wyraznie ciszej, a nie prawie tak samo.
const volToGain = (v: number) => {
  const x = clamp(v, 0, 100) / 100;
  return x * x;
};

export const applyMix = (graph: SynthGraph, mix: Mix, smooth = true) => {
  const anySolo = TRACK_IDS.some((id) => mix.solo[id]);
  const now = graph.ctx.currentTime;
  for (const id of TRACK_IDS) {
    const audible = !mix.muted[id] && (!anySolo || mix.solo[id]);
    const target = audible ? volToGain(mix.volumes[id]) : 0;
    const p = graph.trackGains[id].gain;
    // Plynne przejscie zamiast skoku - skok wartosci w trakcie dzwieku daje
    // slyszalne klikniecie.
    if (smooth) p.setTargetAtTime(target, now, 0.015);
    else p.value = target;
  }
  const m = volToGain(mix.master) * 1.2;
  if (smooth) graph.master.gain.setTargetAtTime(m, now, 0.015);
  else graph.master.gain.value = m;
};

const noiseSource = (g: SynthGraph, time: number, dur: number) => {
  const src = g.ctx.createBufferSource();
  src.buffer = g.noise;
  const offset = Math.random() * Math.max(0, g.noise.duration - dur - 0.05);
  src.start(time, offset);
  src.stop(time + dur + 0.05);
  return src;
};

// Obwiednia przez setTargetAtTime, a nie exponentialRampToValueAtTime: rampa
// wykladnicza nie moze dojsc do zera, a setTarget zaczyna sie od momentu
// startu, wiec duszenie hi-hatu (kolejny setTarget pozniej) nie psuje
// wczesniejszej czesci krzywej.
const envGain = (g: SynthGraph, time: number, peak: number, decay: number, attack = 0.001) => {
  const gain = g.ctx.createGain();
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(peak, time + attack);
  gain.gain.setTargetAtTime(0, time + attack, decay / 4);
  return gain;
};

const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export interface VoiceOptions {
  note?: number; // indeks w BASS_NOTES
  duration?: number; // dlugosc nuty basu w sekundach
}

export const triggerVoice = (g: SynthGraph, track: TrackId, time: number, accent: boolean, opts: VoiceOptions = {}) => {
  const ctx = g.ctx;
  const out = g.trackGains[track];
  const vel = accent ? 1 : 0.62;

  switch (track) {
    case "kick": {
      // Sinus z opadajaca wysokoscia - szybki zjazd 160 -> 45 Hz daje
      // "uderzenie", a dlugi ogon niskiej czestotliwosci daje mase.
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(160, time);
      osc.frequency.exponentialRampToValueAtTime(45, time + 0.12);
      const amp = envGain(g, time, vel, 0.5);
      osc.connect(amp).connect(out);
      osc.start(time);
      osc.stop(time + 0.7);
      // Krotki klik szumu na poczatku - bez niego stopa ginie na malych
      // glosnikach telefonu, ktore nie odtwarzaja 50 Hz.
      const click = noiseSource(g, time, 0.01);
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 1500;
      const clickAmp = envGain(g, time, vel * 0.25, 0.012);
      click.connect(hp).connect(clickAmp).connect(out);
      break;
    }
    case "snare": {
      const noise = noiseSource(g, time, 0.3);
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 1200;
      const nAmp = envGain(g, time, vel * 0.7, 0.2);
      noise.connect(hp).connect(nAmp).connect(out);
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(220, time);
      osc.frequency.exponentialRampToValueAtTime(170, time + 0.08);
      const oAmp = envGain(g, time, vel * 0.6, 0.1);
      osc.connect(oAmp).connect(out);
      osc.start(time);
      osc.stop(time + 0.3);
      break;
    }
    case "chh":
    case "ohh": {
      // Zamkniety hi-hat dusi otwarty, jesli ten jeszcze brzmi.
      if (track === "chh" && g.openHat && g.openHat.start < time) {
        g.openHat.choke.gain.setTargetAtTime(0, time, 0.008);
        g.openHat = null;
      }
      const open = track === "ohh";
      const dur = open ? 0.6 : 0.08;
      const noise = noiseSource(g, time, dur);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 10000;
      bp.Q.value = 0.8;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 7000;
      const amp = envGain(g, time, vel * (open ? 0.45 : 0.5), open ? 0.45 : 0.05);
      const choke = ctx.createGain();
      noise.connect(bp).connect(hp).connect(amp).connect(choke).connect(out);
      if (open) g.openHat = { choke, start: time };
      break;
    }
    case "clap": {
      // Klask to kilka szybkich "klapniec" (rozne dlonie nie trafiaja
      // idealnie razem) i dopiero potem dluzszy ogon poglosu.
      const noise = noiseSource(g, time, 0.35);
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 1400;
      bp.Q.value = 1.2;
      const amp = ctx.createGain();
      const p = amp.gain;
      p.setValueAtTime(0, time);
      for (let i = 0; i < 3; i++) {
        const t = time + i * 0.011;
        p.setValueAtTime(vel, t);
        p.setTargetAtTime(0.05, t + 0.001, 0.003);
      }
      p.setValueAtTime(vel * 0.8, time + 0.035);
      p.setTargetAtTime(0, time + 0.036, 0.05);
      noise.connect(bp).connect(amp).connect(out);
      break;
    }
    case "tom": {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.setValueAtTime(150, time);
      osc.frequency.exponentialRampToValueAtTime(90, time + 0.3);
      const amp = envGain(g, time, vel * 0.9, 0.4);
      osc.connect(amp).connect(out);
      osc.start(time);
      osc.stop(time + 0.6);
      break;
    }
    case "cowbell": {
      // Klasyczny przepis z automatow lat 80.: dwa prostokaty w
      // nieharmonicznym stosunku przez filtr pasmowy.
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 800;
      bp.Q.value = 2;
      const amp = envGain(g, time, vel * 0.35, 0.3);
      for (const f of [540, 800]) {
        const osc = ctx.createOscillator();
        osc.type = "square";
        osc.frequency.value = f;
        osc.connect(bp);
        osc.start(time);
        osc.stop(time + 0.5);
      }
      bp.connect(amp).connect(out);
      break;
    }
    case "bass": {
      const note = BASS_NOTES[clamp(opts.note ?? 0, 0, BASS_NOTES.length - 1)];
      const dur = Math.max(0.06, opts.duration ?? 0.2);
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = midiToHz(note.midi);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.Q.value = accent ? 8 : 4;
      // Filtr otwiera sie na poczatku nuty i szybko zamyka - to daje
      // charakterystyczne "mlasniecie" basu z automatu; akcent otwiera go
      // mocniej, wiec brzmi jasniej, nie tylko glosniej.
      const peak = accent ? 2400 : 1200;
      lp.frequency.setValueAtTime(peak, time);
      lp.frequency.setTargetAtTime(180, time + 0.005, 0.06);
      const amp = ctx.createGain();
      const level = vel * 0.55;
      amp.gain.setValueAtTime(0, time);
      amp.gain.linearRampToValueAtTime(level, time + 0.004);
      amp.gain.setValueAtTime(level, time + dur);
      amp.gain.linearRampToValueAtTime(0, time + dur + 0.03);
      osc.connect(lp).connect(amp).connect(out);
      osc.start(time);
      osc.stop(time + dur + 0.05);
      break;
    }
  }
};

export const stepDuration = (bpm: number) => 60 / clamp(bpm, BPM_MIN, BPM_MAX) / 4;

// Swing opoznia co drugi krok (nieparzyste szesnastki) o procent dlugosci
// kroku. 33% to mniej wiecej feel triolowy, 60% to juz mocne "kulanie".
export const swingOffset = (stepIndex: number, stepDur: number, swing: number) =>
  stepIndex % 2 === 1 ? (stepDur * clamp(swing, 0, SWING_MAX)) / 100 : 0;

export const scheduleStep = (g: SynthGraph, pattern: Pattern, step: number, time: number, stepDur: number) => {
  for (const id of TRACK_IDS) {
    const v = pattern.steps[id][step];
    if (!v) continue;
    triggerVoice(g, id, time, v === 2, {
      note: pattern.bassNotes[step],
      duration: stepDur * 0.85,
    });
  }
};

// --------------------------------------------------------------- planista

export interface EngineState {
  pattern: Pattern;
  bpm: number;
  swing: number;
}

// Planista wedlug "A Tale of Two Clocks" (Chris Wilson): zegar JS (setInterval)
// jest niedokladny i potrafi sie spoznic o dziesiatki ms, ale co 25 ms
// planujemy wszystkie kroki z najblizszych ~120 ms na zegarze audio, ktory
// jest probkowo dokladny. Pojedyncze spoznienie timera nic nie psuje, bo
// nuty i tak sa juz zaplanowane z wyprzedzeniem.
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD = 0.12;

export class DrumEngine {
  private ctx: AudioContext | null = null;
  private graph: SynthGraph | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private step = 0;
  private nextBaseTime = 0;
  private queue: { step: number; time: number }[] = [];
  private shownStep = -1;
  private mix: Mix | null = null;
  private readonly getState: () => EngineState;
  playing = false;

  constructor(getState: () => EngineState) {
    this.getState = getState;
  }

  // Kontekst tworzymy dopiero przy pierwszym gescie uzytkownika - przegladarki
  // i tak trzymaja go wstrzymanego do klikniecia, a niepotrzebny kontekst
  // na telefonie potrafi blokowac dzwiek innych aplikacji.
  ensureContext(): AudioContext | null {
    if (!this.ctx) {
      const AC: typeof AudioContext | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC({ latencyHint: "interactive" });
      } catch {
        // np. limit jednoczesnych kontekstow - strona pokaze "brak Web Audio"
        return null;
      }
      this.graph = createGraph(this.ctx);
      if (this.mix) applyMix(this.graph, this.mix, false);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume().catch(() => undefined);
    return this.ctx;
  }

  setMix(mix: Mix) {
    this.mix = mix;
    if (this.graph) applyMix(this.graph, mix);
  }

  start() {
    const ctx = this.ensureContext();
    if (!ctx || this.playing) return;
    this.playing = true;
    this.step = 0;
    this.queue = [];
    this.shownStep = -1;
    this.nextBaseTime = ctx.currentTime + 0.06;
    this.tick();
    this.timer = setInterval(() => this.tick(), LOOKAHEAD_MS);
  }

  stop() {
    this.playing = false;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.queue = [];
    this.shownStep = -1;
  }

  private tick() {
    const ctx = this.ctx;
    const g = this.graph;
    if (!ctx || !g || !this.playing) return;
    // Karta w tle: przegladarka dlawi setInterval do ~1 s. Zamiast nadrabiac
    // zaleglosci (wszystkie nuty naraz w jednej chwili) przeskakujemy do teraz.
    if (this.nextBaseTime < ctx.currentTime - 0.05) this.nextBaseTime = ctx.currentTime + 0.02;
    while (this.nextBaseTime < ctx.currentTime + SCHEDULE_AHEAD) {
      // Stan czytamy przy kazdym kroku, wiec zmiana kroku, tempa czy dlugosci
      // w trakcie grania slychac od razu w nastepnym takcie, bez restartu.
      const { pattern, bpm, swing } = this.getState();
      if (this.step >= pattern.length) this.step = 0;
      const dur = stepDuration(bpm);
      const t = this.nextBaseTime + swingOffset(this.step, dur, swing);
      scheduleStep(g, pattern, this.step, t, dur);
      this.queue.push({ step: this.step, time: t });
      // Kolejke zdejmuje petla rAF, ktora w ukrytej karcie stoi - bez limitu
      // rosla by przez cala sesje grania w tle.
      if (this.queue.length > 64) this.queue.splice(0, this.queue.length - 64);
      this.nextBaseTime += dur;
      this.step = (this.step + 1) % pattern.length;
    }
  }

  // Krok, ktory wlasnie slychac - do podswietlenia w siatce. Kolejka
  // zaplanowanych krokow jest zdejmowana wedlug zegara audio, a nie wedlug
  // timera JS, wiec podswietlenie zgadza sie z dzwiekiem.
  currentStep(): number {
    const ctx = this.ctx;
    if (!ctx || !this.playing) return -1;
    const now = ctx.currentTime;
    while (this.queue.length && this.queue[0].time <= now) {
      this.shownStep = this.queue.shift()!.step;
    }
    return this.shownStep;
  }

  preview(track: TrackId, accent: boolean, note?: number) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const fire = () => {
      if (this.ctx !== ctx || !this.graph) return;
      triggerVoice(this.graph, track, ctx.currentTime + 0.005, accent, { note, duration: 0.22 });
    };
    // Pierwsze klikniecie na stronie trafia na wstrzymany kontekst - czekamy
    // na resume, zeby odsluch nie przepadl. Jesli przegladarka odmowi (gest
    // nie liczy sie jako aktywacja), dzwiek po prostu sie nie odezwie.
    if (ctx.state === "running") fire();
    else ctx.resume().then(fire, () => undefined);
  }

  dispose() {
    this.stop();
    const ctx = this.ctx;
    this.ctx = null;
    this.graph = null;
    if (ctx) void ctx.close().catch(() => undefined);
  }
}

// ------------------------------------------------------------ eksport WAV

export const STEPS_PER_BAR = 16;

export const renderSong = async (song: Song, mix: Mix, bars = 4): Promise<AudioBuffer> => {
  const sampleRate = 44100;
  const dur = stepDuration(song.bpm);
  const totalSteps = bars * STEPS_PER_BAR;
  // Ogon 1,5 s, zeby otwarty hi-hat i bas z ostatniego kroku wybrzmialy.
  const seconds = totalSteps * dur + 1.5;
  const OAC: typeof OfflineAudioContext | undefined =
    window.OfflineAudioContext ??
    (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!OAC) throw new Error("OfflineAudioContext niedostepny");
  const ctx = new OAC(2, Math.ceil(seconds * sampleRate), sampleRate);
  const g = createGraph(ctx);
  applyMix(g, mix, false);
  // Ten sam graf i te same funkcje co na zywo - eksport brzmi tak jak odsluch.
  for (let i = 0; i < totalSteps; i++) {
    const step = i % song.pattern.length;
    const t = 0.01 + i * dur + swingOffset(i, dur, song.swing);
    scheduleStep(g, song.pattern, step, t, dur);
  }
  return ctx.startRendering();
};

export interface PcmSource {
  numberOfChannels: number;
  sampleRate: number;
  length: number;
  getChannelData(channel: number): Float32Array;
}

// Minimalny koder WAV PCM 16-bit (naglowek RIFF 44 bajty + probki
// przeplatane kanalami). Wlasny, bo to 30 linijek, a biblioteka byla by
// dodatkowa zaleznoscia tylko do tego.
export const encodeWav = (buf: PcmSource): ArrayBuffer => {
  const ch = buf.numberOfChannels;
  const frames = buf.length;
  const dataSize = frames * ch * 2;
  const out = new ArrayBuffer(44 + dataSize);
  const v = new DataView(out);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, "RIFF");
  v.setUint32(4, 36 + dataSize, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, ch, true);
  v.setUint32(24, buf.sampleRate, true);
  v.setUint32(28, buf.sampleRate * ch * 2, true);
  v.setUint16(32, ch * 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, dataSize, true);
  const chans: Float32Array[] = [];
  for (let c = 0; c < ch; c++) chans.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < ch; c++) {
      const s = clamp(chans[c][i], -1, 1);
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return out;
};
