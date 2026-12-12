import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { Download, Link2, Play, Save, Square, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SiteHomeButton } from "@/components/SiteHomeButton";
import { SiteControls } from "@/components/SiteControls";
import { PageFooter } from "@/components/PageFooter";
import {
  BASS_NOTES,
  BPM_MAX,
  BPM_MIN,
  DEFAULT_VOLUMES,
  DrumEngine,
  MAX_STEPS,
  PATTERN_LENGTHS,
  PRESETS,
  SWING_MAX,
  TRACKS,
  TRACK_IDS,
  decodeSong,
  encodeSong,
  encodeWav,
  renderSong,
  type EngineState,
  type Pattern,
  type PatternLength,
  type Song,
  type StepValue,
  type TrackId,
  type Volumes,
} from "@/lib/drum-synth";
import { useProjectPageTitle } from "@/hooks/use-page-title";

const SLOT_COUNT = 4;
const SLOTS_KEY = "pmc-drum-machine-slots-v1";

interface Slot {
  code: string;
  savedAt: number;
}

const falseRecord = (): Record<TrackId, boolean> =>
  Object.fromEntries(TRACK_IDS.map((id) => [id, false])) as Record<TrackId, boolean>;

const readHashSong = (): Song | null => {
  const m = /[#&]p=([A-Za-z0-9_-]+)/.exec(window.location.hash);
  return m ? decodeSong(m[1]) : null;
};

const initialSong = (): { song: Song; fromHash: boolean } => {
  const fromHash = readHashSong();
  if (fromHash) return { song: fromHash, fromHash: true };
  const preset = PRESETS.find((p) => p.id === "boombap") ?? PRESETS[0];
  return { song: { ...preset.song(), volumes: { ...DEFAULT_VOLUMES } }, fromHash: false };
};

// localStorage potrafi rzucic wyjatkiem (tryb prywatny Safari, zablokowane
// ciasteczka) - wtedy sloty po prostu nie dzialaja, a reszta strony tak.
const loadSlots = (): (Slot | null)[] => {
  const empty = new Array<Slot | null>(SLOT_COUNT).fill(null);
  try {
    const raw = localStorage.getItem(SLOTS_KEY);
    if (!raw) return empty;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return empty;
    return empty.map((_, i) => {
      const s = parsed[i] as Partial<Slot> | null | undefined;
      return s && typeof s.code === "string" && typeof s.savedAt === "number" ? { code: s.code, savedAt: s.savedAt } : null;
    });
  } catch {
    return empty;
  }
};

const saveSlots = (slots: (Slot | null)[]): boolean => {
  try {
    localStorage.setItem(SLOTS_KEY, JSON.stringify(slots));
    return true;
  } catch {
    return false;
  }
};

// Szerokosc ekranu decyduje, ile krokow miesci sie w jednym rzedzie. Na
// telefonie 16 komorek po ~18 px nie da sie trafic palcem, wiec dzielimy
// siatke na bloki po 8 krokow (jak dwa takty na kartce), a od 640 px
// pokazujemy po 16. Przewijanie w poziomie odpadlo, bo gryzie sie z
// malowaniem krokow przeciaganiem palca.
const useWide = () => {
  const query = "(min-width: 640px)";
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mql = window.matchMedia(query);
    const onChange = () => setWide(mql.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);
  return wide;
};

const isTypingTarget = (t: EventTarget | null) => {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
};

const pillClass = (active: boolean) =>
  `inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-full text-sm border transition-colors ${
    active ? "bg-primary text-primary-foreground border-primary font-medium" : "border-input hover:bg-accent"
  }`;

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Opoznione zwolnienie - niektore przegladarki zaczynaja pobieranie
  // asynchronicznie i natychmiastowy revoke potrafi je przerwac.
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

interface PaintState {
  pointerId: number;
  track: TrackId;
  value: StepValue;
  note: number;
  startStep: number;
  // Dotyk: pierwszy krok zapisujemy dopiero przy puszczeniu palca albo
  // przejechaniu na sasiedni krok. Gdy przegladarka uzna gest za przewijanie
  // strony (pointercancel), nic sie nie zmienia - inaczej kazde przewiniecie
  // po siatce przelaczaloby przypadkowy krok.
  committed: boolean;
  last: number;
}

const DrumMachine = () => {
  useProjectPageTitle("automatPerkusyjny", "Automat perkusyjny");
  const [initial] = useState(initialSong);
  const [pattern, setPattern] = useState<Pattern>(initial.song.pattern);
  const [bpm, setBpm] = useState(initial.song.bpm);
  const [swing, setSwing] = useState(initial.song.swing);
  const [volumes, setVolumes] = useState<Volumes>(initial.song.volumes);
  const [muted, setMuted] = useState(falseRecord);
  const [solo, setSolo] = useState(falseRecord);
  const [master, setMaster] = useState(80);
  const [playing, setPlaying] = useState(false);
  const [playStep, setPlayStep] = useState(-1);
  const [brushNote, setBrushNote] = useState(0);
  const [slots, setSlots] = useState(loadSlots);
  const [exporting, setExporting] = useState(false);
  const wide = useWide();

  // Planista czyta stan przez ref, a nie przez zamkniecie: interwal zyje
  // dluzej niz jeden render i inaczej gralby wzor sprzed pierwszej zmiany.
  const stateRef = useRef<EngineState>({ pattern, bpm, swing });
  useEffect(() => {
    stateRef.current = { pattern, bpm, swing };
  }, [pattern, bpm, swing]);

  const [engine] = useState(() => new DrumEngine(() => stateRef.current));

  useEffect(() => {
    engine.setMix({ volumes, muted, solo, master });
  }, [engine, volumes, muted, solo, master]);

  // Zamkniecie kontekstu przy wyjsciu ze strony - inaczej dzwiek gralby
  // dalej po przejsciu do innej aplikacji w obrebie SPA.
  useEffect(() => () => engine.dispose(), [engine]);

  useEffect(() => {
    if (initial.fromHash) toast.success("Wczytano wzór z linku");
  }, [initial.fromHash]);

  const song = useMemo<Song>(() => ({ pattern, bpm, swing, volumes }), [pattern, bpm, swing, volumes]);

  const applySong = useCallback((next: Song, keepVolumes = false) => {
    setPattern(next.pattern);
    setBpm(next.bpm);
    setSwing(next.swing);
    if (!keepVolumes) setVolumes(next.volumes);
  }, []);

  // Wczytanie presetu czy slotu nadpisuje wyklikany wzor, wiec dajemy
  // "Cofnij" w powiadomieniu zamiast pytania "czy na pewno" przed kazda zmiana.
  const replaceSong = useCallback(
    (next: Song, message: string, keepVolumes = false) => {
      const previous = song;
      applySong(next, keepVolumes);
      toast(message, { action: { label: "Cofnij", onClick: () => applySong(previous) } });
    },
    [song, applySong],
  );

  // Link wklejony do tej samej karty zmienia tylko hash - bez tego
  // nasluchu strona by go zignorowala.
  useEffect(() => {
    const onHash = () => {
      const s = readHashSong();
      if (s) replaceSong(s, "Wczytano wzór z linku");
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [replaceSong]);

  // ---------------------------------------------------------- odtwarzanie

  const togglePlay = useCallback(() => {
    if (engine.playing) {
      engine.stop();
      setPlaying(false);
      return;
    }
    if (!engine.ensureContext()) {
      toast.error("Ta przeglądarka nie obsługuje Web Audio");
      return;
    }
    engine.start();
    setPlaying(true);
  }, [engine]);

  useEffect(() => {
    if (!playing) {
      setPlayStep(-1);
      return;
    }
    let raf = 0;
    const loop = () => {
      const s = engine.currentStep();
      setPlayStep((prev) => (prev === s ? prev : s));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, engine]);

  // Spacja = start/stop. Na focusowanym przycisku spacja normalnie go
  // "klika", wiec blokujemy domyslna akcje i na keydown, i na keyup.
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" || isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      if (!e.repeat) togglePlay();
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.code === "Space" && !isTypingTarget(e.target)) e.preventDefault();
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
    };
  }, [togglePlay]);

  // ------------------------------------------------------------- tempo

  const taps = useRef<number[]>([]);
  const tapTempo = () => {
    const now = performance.now();
    const list = taps.current;
    // Przerwa powyzej 2 s = nowe odliczanie, a nie bardzo wolne tempo.
    if (list.length && now - list[list.length - 1] > 2000) list.length = 0;
    list.push(now);
    if (list.length > 5) list.shift();
    if (list.length < 2) return;
    const avg = (list[list.length - 1] - list[0]) / (list.length - 1);
    setBpm(Math.round(Math.min(BPM_MAX, Math.max(BPM_MIN, 60000 / avg))));
  };

  // --------------------------------------------------------------- siatka

  const setCell = useCallback((track: TrackId, step: number, value: StepValue, note: number) => {
    setPattern((p) => {
      const sameNote = track !== "bass" || p.bassNotes[step] === note || value === 0;
      if (p.steps[track][step] === value && sameNote) return p;
      const steps = { ...p.steps, [track]: p.steps[track].slice() };
      steps[track][step] = value;
      let bassNotes = p.bassNotes;
      if (track === "bass" && value !== 0) {
        bassNotes = p.bassNotes.slice();
        bassNotes[step] = note;
      }
      return { ...p, steps, bassNotes };
    });
  }, []);

  // Dotkniecie kroku: wyl. -> wl. -> akcent -> wyl. Dla basu z inna nuta niz
  // wybrany "pedzel" pierwsze dotkniecie tylko zmienia nute - tak mozna
  // przemalowac linie basu bez kasowania i wlaczania krokow od nowa.
  const nextValue = (track: TrackId, step: number): StepValue => {
    const cur = pattern.steps[track][step];
    if (track === "bass" && cur !== 0 && pattern.bassNotes[step] !== brushNote) return cur;
    return ((cur + 1) % 3) as StepValue;
  };

  const paint = useRef<PaintState | null>(null);

  const cellFromPoint = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y);
    const cell = el instanceof HTMLElement ? el.closest<HTMLElement>("[data-step]") : null;
    if (!cell) return null;
    return { track: cell.dataset.track as TrackId, step: Number(cell.dataset.step) };
  };

  const commitPaint = (p: PaintState) => {
    if (p.committed) return;
    p.committed = true;
    setCell(p.track, p.startStep, p.value, p.note);
    // Odsluch tylko gdy nic nie gra - w trakcie petli dodatkowy dzwiek
    // myli rytm zamiast pomagac.
    if (p.value !== 0 && !engine.playing) engine.preview(p.track, p.value === 2, p.note);
  };

  const onGridPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.target instanceof HTMLElement ? e.target.closest<HTMLElement>("[data-step]") : null;
    if (!target) return;
    const track = target.dataset.track as TrackId;
    const step = Number(target.dataset.step);
    // Pierwszy gest na stronie tworzy kontekst audio, zeby odsluch dzialal
    // od razu (na dotyku i tak ruszy dopiero po puszczeniu palca).
    engine.ensureContext();
    const p: PaintState = {
      pointerId: e.pointerId,
      track,
      value: nextValue(track, step),
      note: brushNote,
      startStep: step,
      committed: false,
      last: step,
    };
    paint.current = p;
    if (e.pointerType !== "touch") commitPaint(p);
  };

  const onGridPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = paint.current;
    if (!p || p.pointerId !== e.pointerId) return;
    const hit = cellFromPoint(e.clientX, e.clientY);
    // Malujemy tylko w obrebie jednej sciezki - przejechanie palcem o pol
    // komorki w pionie nie ma zamalowywac sasiedniego instrumentu.
    if (!hit || hit.track !== p.track || hit.step === p.last) return;
    commitPaint(p);
    p.last = hit.step;
    setCell(p.track, hit.step, p.value, p.note);
  };

  useEffect(() => {
    const end = (e: PointerEvent) => {
      const p = paint.current;
      if (!p || p.pointerId !== e.pointerId) return;
      if (e.type === "pointerup") commitPaint(p);
      paint.current = null;
    };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  });

  // Klawiatura (Enter na focusowanym kroku) - klikniecie z detail === 0
  // pochodzi z klawiatury, bo mysz i dotyk obsluguja juz zdarzenia pointer.
  const onCellClick = (track: TrackId, step: number, detail: number) => {
    if (detail !== 0) return;
    setCell(track, step, nextValue(track, step), brushNote);
  };

  const setLength = (len: PatternLength) => {
    setPattern((p) => {
      if (p.length === len) return p;
      // Przy wydluzaniu: jesli nowa czesc jest pusta, kopiujemy do niej
      // dotychczasowy wzor - zwykle chodzi o wariacje, a nie o cisze.
      if (len > p.length) {
        const tailEmpty = TRACK_IDS.every((id) => p.steps[id].slice(p.length, len).every((v) => v === 0));
        if (tailEmpty) {
          const steps = { ...p.steps };
          const bassNotes = p.bassNotes.slice();
          for (const id of TRACK_IDS) {
            steps[id] = p.steps[id].slice();
            for (let i = p.length; i < len; i++) steps[id][i] = p.steps[id][i % p.length];
          }
          for (let i = p.length; i < len; i++) bassNotes[i] = p.bassNotes[i % p.length];
          return { length: len, steps, bassNotes };
        }
      }
      return { ...p, length: len };
    });
  };

  const clearPattern = () => {
    const steps = {} as Pattern["steps"];
    for (const id of TRACK_IDS) steps[id] = new Array<StepValue>(MAX_STEPS).fill(0);
    replaceSong({ ...song, pattern: { length: pattern.length, steps, bassNotes: new Array<number>(MAX_STEPS).fill(0) } }, "Wyczyszczono wzór");
  };

  // ------------------------------------------------------ udostepnianie

  const copyLink = () => {
    const code = encodeSong(song);
    const url = `${window.location.origin}${window.location.pathname}${window.location.search}#p=${code}`;
    // replaceState zamiast location.hash: nie dokladamy wpisu do historii
    // i nie wywolujemy wlasnego nasluchu hashchange.
    window.history.replaceState(window.history.state, "", url);
    if (!navigator.clipboard) {
      toast.error("Brak dostępu do schowka — link jest w pasku adresu");
      return;
    }
    navigator.clipboard.writeText(url).then(
      () => toast.success("Link skopiowany do schowka"),
      () => toast.error("Nie udało się skopiować — link jest w pasku adresu"),
    );
  };

  const saveSlot = (i: number) => {
    const next = slots.slice();
    next[i] = { code: encodeSong(song), savedAt: Date.now() };
    if (saveSlots(next)) {
      setSlots(next);
      toast.success(`Zapisano w slocie ${i + 1}`);
    } else {
      toast.error("Przeglądarka nie pozwala zapisywać (tryb prywatny?)");
    }
  };

  const loadSlot = (i: number) => {
    const slot = slots[i];
    const s = slot ? decodeSong(slot.code) : null;
    if (!s) {
      toast.error("Ten slot jest pusty albo uszkodzony");
      return;
    }
    replaceSong(s, `Wczytano slot ${i + 1}`);
  };

  // ------------------------------------------------------------- eksport

  const exportWav = async () => {
    setExporting(true);
    try {
      const buffer = await renderSong(song, { volumes, muted, solo, master }, 4);
      const blob = new Blob([encodeWav(buffer)], { type: "audio/wav" });
      downloadBlob(blob, `automat-perkusyjny-${bpm}bpm.wav`);
      toast.success("Gotowe — plik WAV się pobiera");
    } catch {
      toast.error("Nie udało się wyrenderować dźwięku w tej przeglądarce");
    } finally {
      setExporting(false);
    }
  };

  // ------------------------------------------------------------- widok

  const chunkSize = Math.min(pattern.length, wide ? 16 : 8);
  const chunks: number[] = [];
  for (let s = 0; s < pattern.length; s += chunkSize) chunks.push(s);
  const anySolo = TRACK_IDS.some((id) => solo[id]);

  const cellClass = (track: TrackId, step: number) => {
    const v = pattern.steps[track][step];
    const beatShade = Math.floor(step / 4) % 2 === 0 ? "bg-muted" : "bg-muted/50";
    const base =
      "relative h-9 flex-1 min-w-0 rounded-md border text-[10px] leading-none font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
    const state =
      v === 2
        ? "bg-primary border-primary text-primary-foreground"
        : v === 1
          ? "bg-primary/45 border-primary/60 text-foreground"
          : `${beatShade} border-border hover:bg-accent`;
    const head = step === playStep ? "ring-2 ring-ring ring-offset-1 ring-offset-background brightness-110" : "";
    // Odstep po kazdej cwiartce - oko od razu widzi miary, jak na partyturze.
    const gap = step % 4 === 0 && step % chunkSize !== 0 ? "ml-1.5" : "";
    return `${base} ${state} ${head} ${gap}`;
  };

  const stateLabel = (v: StepValue) => (v === 2 ? "akcent" : v === 1 ? "włączony" : "wyłączony");

  return (
    <div className="min-h-screen bg-background container mx-auto p-4 pt-16 sm:pt-4 max-w-3xl xl:max-w-5xl">
      <SiteHomeButton />
      <SiteControls />

      <Card className="w-full">
        <CardHeader>
          <CardTitle className="text-2xl font-bold">Automat perkusyjny</CardTitle>
          <CardDescription>
            16-krokowy sekwencer z syntezowanymi dźwiękami — bez próbek, wszystko powstaje na bieżąco w
            Twojej przeglądarce. Wyklikaj rytm, podziel się linkiem albo nagraj go do pliku WAV.
          </CardDescription>
        </CardHeader>

        {/* Mniejszy margines karty na telefonie: na 360 px kazdy piksel
            szerokosci to szersze komorki siatki pod palcem. */}
        <CardContent className="space-y-6 px-3 sm:px-6">
          {/* ---------------------------------------------- transport */}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={togglePlay} size="lg" className="min-w-[8.5rem]" aria-pressed={playing}>
              {playing ? <Square className="w-5 h-5" /> : <Play className="w-5 h-5" />}
              {playing ? "Stop" : "Graj"}
            </Button>
            <span className="text-xs text-muted-foreground">Spacja = start / stop</span>
            <div className="flex items-center gap-1.5 ml-auto" role="group" aria-label="Długość wzoru">
              <span className="text-sm text-muted-foreground mr-1">Kroki:</span>
              {PATTERN_LENGTHS.map((len) => (
                <button key={len} type="button" onClick={() => setLength(len)} aria-pressed={pattern.length === len} className={pillClass(pattern.length === len)}>
                  {len}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-5 sm:grid-cols-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">Tempo: {bpm} BPM</span>
                <Button variant="outline" size="sm" onClick={tapTempo} title="Stukaj w rytm, żeby ustawić tempo">
                  Tap
                </Button>
              </div>
              <Slider value={[bpm]} min={BPM_MIN} max={BPM_MAX} step={1} onValueChange={(v) => setBpm(v[0])} aria-label="Tempo" />
            </div>
            <div className="space-y-2">
              <div className="text-sm font-medium h-9 flex items-center">
                Swing: {swing}%{swing === 0 ? " (równo)" : ""}
              </div>
              <Slider value={[swing]} min={0} max={SWING_MAX} step={1} onValueChange={(v) => setSwing(v[0])} aria-label="Swing" />
            </div>
            <div className="space-y-2">
              <div className="text-sm font-medium h-9 flex items-center">Głośność główna: {master}%</div>
              <Slider value={[master]} min={0} max={100} step={1} onValueChange={(v) => setMaster(v[0])} aria-label="Głośność główna" />
            </div>
          </div>

          {/* ---------------------------------------------- pedzel basu */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm text-muted-foreground mr-1">Nuta basu:</span>
            {BASS_NOTES.map((n, i) => (
              <button
                key={n.name}
                type="button"
                onClick={() => {
                  setBrushNote(i);
                  engine.preview("bass", false, i);
                }}
                aria-pressed={brushNote === i}
                className={`${pillClass(brushNote === i)} px-2.5 py-1 text-xs`}
              >
                {n.name}
              </button>
            ))}
          </div>

          {/* ---------------------------------------------- siatka */}
          <div
            className="space-y-4 select-none touch-pan-y"
            onPointerDown={onGridPointerDown}
            onPointerMove={onGridPointerMove}
          >
            {chunks.map((start) => (
              <div key={start} className="space-y-1">
                <div className="flex items-center gap-1">
                  <div className="w-14 sm:w-20 shrink-0 text-[10px] text-muted-foreground">
                    {start + 1}–{start + chunkSize}
                  </div>
                  {Array.from({ length: chunkSize }, (_, k) => {
                    const step = start + k;
                    return (
                      <div
                        key={step}
                        className={`flex-1 min-w-0 text-center text-[10px] tabular-nums ${step % 4 === 0 ? "text-foreground font-semibold" : "text-muted-foreground/60"} ${step % 4 === 0 && k !== 0 ? "ml-1.5" : ""}`}
                      >
                        {step % 4 === 0 ? step / 4 + 1 : "·"}
                      </div>
                    );
                  })}
                </div>
                {TRACKS.map((t) => {
                  const silent = muted[t.id] || (anySolo && !solo[t.id]);
                  return (
                    <div key={t.id} className={`flex items-center gap-1 ${silent ? "opacity-50" : ""}`}>
                      <button
                        type="button"
                        onClick={() => engine.preview(t.id, false, brushNote)}
                        className="w-14 sm:w-20 shrink-0 text-left text-[11px] sm:text-sm truncate hover:text-primary"
                        title={`${t.name} — posłuchaj`}
                      >
                        {t.short}
                      </button>
                      {Array.from({ length: chunkSize }, (_, k) => {
                        const step = start + k;
                        const v = pattern.steps[t.id][step];
                        const noteName = t.id === "bass" && v ? BASS_NOTES[pattern.bassNotes[step]]?.name : "";
                        return (
                          <button
                            key={step}
                            type="button"
                            data-track={t.id}
                            data-step={step}
                            onClick={(e) => onCellClick(t.id, step, e.detail)}
                            aria-label={`${t.name}, krok ${step + 1}: ${stateLabel(v)}${noteName ? `, ${noteName}` : ""}`}
                            className={cellClass(t.id, step)}
                          >
                            {noteName}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          <p className="text-xs text-muted-foreground">
            Dotknij kroku: włączony → akcent → wyłączony. Przeciągnij po rzędzie, żeby malować kilka kroków naraz.
            Bas gra nutą wybraną powyżej — dotknięcie kroku z inną nutą tylko ją zmienia.
          </p>

          {/* ---------------------------------------------- presety */}
          <div className="space-y-2">
            <div className="text-sm font-medium">Gotowe rytmy</div>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={pillClass(false)}
                  onClick={() => replaceSong({ ...p.song(), volumes }, `Wczytano: ${p.name}`, true)}
                >
                  {p.name}
                </button>
              ))}
              <button type="button" className={pillClass(false)} onClick={clearPattern}>
                Wyczyść
              </button>
            </div>
          </div>

          {/* ---------------------------------------------- mikser */}
          <div className="space-y-2">
            <div className="text-sm font-medium">Mikser</div>
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {TRACKS.map((t) => (
                <div key={t.id} className="flex items-center gap-2">
                  <span className="w-24 shrink-0 text-sm truncate" title={t.name}>
                    {t.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMuted((m) => ({ ...m, [t.id]: !m[t.id] }))}
                    aria-pressed={muted[t.id]}
                    aria-label={`Wycisz: ${t.name}`}
                    title="Wycisz"
                    className={`w-8 h-8 shrink-0 rounded-md border text-xs font-bold transition-colors ${
                      muted[t.id] ? "bg-destructive text-destructive-foreground border-destructive" : "border-input hover:bg-accent"
                    }`}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    onClick={() => setSolo((s) => ({ ...s, [t.id]: !s[t.id] }))}
                    aria-pressed={solo[t.id]}
                    aria-label={`Solo: ${t.name}`}
                    title="Solo"
                    className={`w-8 h-8 shrink-0 rounded-md border text-xs font-bold transition-colors ${
                      solo[t.id] ? "bg-primary text-primary-foreground border-primary" : "border-input hover:bg-accent"
                    }`}
                  >
                    S
                  </button>
                  <Slider
                    value={[volumes[t.id]]}
                    min={0}
                    max={100}
                    step={1}
                    onValueChange={(v) => setVolumes((vol) => ({ ...vol, [t.id]: v[0] }))}
                    aria-label={`Głośność: ${t.name}`}
                    className="flex-1"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* ---------------------------------------------- zapis i eksport */}
          <div className="space-y-3">
            <div className="text-sm font-medium">Zapis i udostępnianie</div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={copyLink}>
                <Link2 className="w-4 h-4" />
                Kopiuj link
              </Button>
              <Button variant="outline" onClick={exportWav} disabled={exporting}>
                <Download className="w-4 h-4" />
                {exporting ? "Renderuję…" : "Nagraj 4 takty do WAV"}
              </Button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {slots.map((slot, i) => (
                <div key={i} className="flex items-center gap-2 rounded-lg border p-2">
                  <div className="flex-1 min-w-0 text-sm">
                    <div className="font-medium">Slot {i + 1}</div>
                    <div className="text-xs text-muted-foreground truncate">
                      {slot
                        ? new Date(slot.savedAt).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" })
                        : "pusty"}
                    </div>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => saveSlot(i)} title={`Zapisz w slocie ${i + 1}`}>
                    <Save className="w-4 h-4" />
                    Zapisz
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => loadSlot(i)} disabled={!slot} title={`Wczytaj slot ${i + 1}`}>
                    <Upload className="w-4 h-4" />
                    Wczytaj
                  </Button>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Link zawiera wzór, tempo, swing i głośności ścieżek. Sloty są zapisywane tylko w tej przeglądarce.
            </p>
          </div>
        </CardContent>
      </Card>

      <PageFooter />
    </div>
  );
};

export default DrumMachine;
