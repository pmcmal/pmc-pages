import { useEffect, useRef, useState } from "react";
import type { MouseEvent, PointerEvent, ReactNode } from "react";
import {
  Circle,
  GitCompareArrows,
  Grid3x3,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  Shuffle,
  StepForward,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { SiteHomeButton } from "@/components/SiteHomeButton";
import { SiteControls } from "@/components/SiteControls";
import { PageFooter } from "@/components/PageFooter";
import {
  DEFAULT_PARAMS,
  TspGA,
  WORLD_H,
  WORLD_W,
  circleCities,
  gridCities,
  nearestNeighborTwoOpt,
  polandCities,
  randomCities,
  type CitySet,
  type CrossoverKind,
  type GaParams,
  type MutationKind,
} from "@/lib/tsp-evolution";
import { useProjectPageTitle } from "@/hooks/use-page-title";

// ---------------------------------------------------------------- stale

// Budzet czasu na obliczenia w jednej klatce. 8 ms z ~16 ms klatki przy 60 Hz
// zostawia przegladarce reszte na rysowanie i obsluge suwakow - strona nie
// "zamarza" nawet przy 200 miastach i duzej populacji.
const FRAME_BUDGET_MS = 8;
const MAX_CITIES = 250;
const MIN_CITIES = 4;

// Tempo jako "ile generacji na klatke". Ulamki pozwalaja ogladac ewolucje
// w zwolnionym tempie - to najlepszy tryb do nauki, bo widac kazda zmiane trasy.
const SPEEDS: { perFrame: number; label: string }[] = [
  { perFrame: 1 / 20, label: "≈ 3 gen./s" },
  { perFrame: 0.1, label: "≈ 6 gen./s" },
  { perFrame: 0.25, label: "≈ 15 gen./s" },
  { perFrame: 0.5, label: "≈ 30 gen./s" },
  { perFrame: 1, label: "≈ 60 gen./s" },
  { perFrame: 2, label: "≈ 120 gen./s" },
  { perFrame: 5, label: "≈ 300 gen./s" },
  { perFrame: 15, label: "≈ 900 gen./s" },
  { perFrame: 50, label: "≈ 3000 gen./s" },
  { perFrame: Infinity, label: "maks. (8 ms na klatkę)" },
];
const DEFAULT_SPEED = 5;

const CROSSOVER_OPTIONS: { id: CrossoverKind; label: string; hint: string }[] = [
  { id: "ox", label: "OX", hint: "Order crossover — wycinek z jednego rodzica, reszta w kolejności z drugiego" },
  { id: "pmx", label: "PMX", hint: "Partially mapped crossover — wycinek + zamiany według mapowania" },
  { id: "erx", label: "ERX", hint: "Edge recombination — dziecko składa się z krawędzi obu rodziców" },
];

const MUTATION_OPTIONS: { id: MutationKind; label: string }[] = [
  { id: "inversion", label: "inwersja odcinka" },
  { id: "swap", label: "zamiana dwóch miast" },
];

// Startujemy od mapy Polski - podpisane miasta od razu mowia "o co chodzi",
// a dlugosc w kilometrach jest bardziej namacalna niz abstrakcyjne jednostki.
const INITIAL_SET: CitySet = polandCities();

// ---------------------------------------------------------------- kolory

interface Colors {
  primary: string;
  foreground: string;
  muted: string;
  accent: string;
  card: string;
  border: string;
}

// Canvas nie rozumie klas Tailwinda, wiec czytamy zmienne CSS motywu wprost.
// W globals.css sa zapisane jako "H S% L%" (format shadcn), stad owijka hsl().
// Dzieki temu plansza wyglada dobrze w XP, ciemnym i Y2K bez osobnych palet.
const readColors = (): Colors => {
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => {
    const raw = cs.getPropertyValue(name).trim();
    return raw ? `hsl(${raw})` : fallback;
  };
  return {
    primary: v("--primary", "#2563eb"),
    foreground: v("--foreground", "#111"),
    muted: v("--muted-foreground", "#777"),
    accent: v("--accent", "#2e8b57"),
    card: v("--card", "#fff"),
    border: v("--border", "#ccc"),
  };
};

// ---------------------------------------------------------------- stan symulacji

interface Heuristic {
  tour: Int32Array;
  length: number;
}

// Wszystko, co zmienia sie 60 razy na sekunde, siedzi w jednym mutowalnym
// obiekcie w useRef, a nie w stanie Reacta. Re-render calej strony w kazdej
// klatce bylby marnotrawstwem - React dostaje tylko co ~120 ms migawke statystyk.
interface Sim {
  engine: TspGA;
  set: CitySet;
  params: GaParams;
  running: boolean;
  speedIdx: number;
  acc: number;
  elapsed: number;
  heuristic: Heuristic | null;
  showHeuristic: boolean;
  colors: Colors | null;
  dirty: boolean;
  hoverIdx: number | null;
  lastPublish: number;
}

interface Stats {
  n: number;
  generation: number;
  best: number;
  initial: number;
  elapsed: number;
}

const snapshot = (sim: Sim): Stats => ({
  n: sim.engine.n,
  generation: sim.engine.generation,
  best: sim.engine.bestEverLength,
  initial: sim.engine.initialBestLength,
  elapsed: sim.elapsed,
});

// Polska odmiana: 1 miasto, 2-4 miasta (ale 12-14 miast), reszta miast.
const citiesLabel = (n: number) =>
  `${n} ${n === 1 ? "miasto" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "miasta" : "miast"}`;

const nf0 = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const formatLength = (v: number, kmPerUnit?: number) => {
  if (!Number.isFinite(v)) return "—";
  return kmPerUnit ? `${nf0.format(v * kmPerUnit)} km` : nf0.format(v);
};

// ---------------------------------------------------------------- rysowanie

const prepare = (canvas: HTMLCanvasElement) => {
  const ctx = canvas.getContext("2d");
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!ctx || w === 0 || h === 0) return null;
  const dpr = canvas.width / w;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
};

const drawMap = (canvas: HTMLCanvasElement, sim: Sim) => {
  const p = prepare(canvas);
  const c = sim.colors;
  if (!p || !c) return;
  const { ctx, w } = p;
  const s = w / WORLD_W;
  const cities = sim.set.cities;
  const n = cities.length;
  const engine = sim.engine;

  const strokeTour = (t: Int32Array) => {
    if (t.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(cities[t[0]].x * s, cities[t[0]].y * s);
    for (let i = 1; i < t.length; i++) ctx.lineTo(cities[t[i]].x * s, cities[t[i]].y * s);
    ctx.closePath();
    ctx.stroke();
  };

  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  if (n >= 2) {
    // Kilka slabszych osobnikow w tle - widac, jak populacja "zbiega sie"
    // do jednej trasy i jak mutacje ciagle probuja czegos nowego.
    ctx.globalAlpha = 0.16;
    ctx.strokeStyle = c.muted;
    ctx.lineWidth = 1;
    for (const t of engine.sample(4)) strokeTour(t);

    if (sim.heuristic && sim.showHeuristic) {
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      strokeTour(sim.heuristic.tour);
      ctx.setLineDash([]);
    }

    ctx.globalAlpha = 1;
    ctx.strokeStyle = c.primary;
    ctx.lineWidth = n > 100 ? 2 : 2.5;
    strokeTour(engine.bestTour);
  }

  ctx.globalAlpha = 1;
  ctx.fillStyle = c.foreground;
  const r = n > 120 ? 2.5 : n > 50 ? 3 : 4;
  for (const city of cities) {
    ctx.beginPath();
    ctx.arc(city.x * s, city.y * s, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Podpisy z "halo" w kolorze karty - tekst pozostaje czytelny nawet
  // gdy przecina go linia trasy.
  ctx.font = `${w < 480 ? 10 : 12}px system-ui, sans-serif`;
  ctx.textBaseline = "middle";
  ctx.lineWidth = 3;
  ctx.strokeStyle = c.card;
  for (const city of cities) {
    if (!city.name) continue;
    const x = city.x * s + r + 3;
    const y = city.y * s - r - 2;
    ctx.strokeText(city.name, x, y);
    ctx.fillText(city.name, x, y);
  }
};

const drawChart = (canvas: HTMLCanvasElement, sim: Sim) => {
  const p = prepare(canvas);
  const c = sim.colors;
  if (!p || !c) return;
  const { ctx, w, h } = p;
  const hist = sim.engine.history;
  const m = hist.gens.length;
  ctx.font = "11px system-ui, sans-serif";

  if (m < 2) {
    ctx.fillStyle = c.muted;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("Wykres ruszy po pierwszych pokoleniach", w / 2, h / 2);
    ctx.textAlign = "left";
    return;
  }

  const refs: number[] = [];
  if (sim.heuristic) refs.push(sim.heuristic.length);
  if (sim.set.knownOptimum) refs.push(sim.set.knownOptimum);
  let lo = Math.min(...hist.best, ...refs);
  let hi = Math.max(...hist.avg);
  const span = hi - lo || 1;
  lo -= span * 0.05;
  hi += span * 0.05;
  const padT = 18;
  const padB = 18;
  const g0 = hist.gens[0];
  const g1 = hist.gens[m - 1];
  const x = (g: number) => ((g - g0) / (g1 - g0 || 1)) * (w - 2) + 1;
  const y = (v: number) => padT + ((hi - v) / (hi - lo)) * (h - padT - padB);

  // Siatka i osie celowo blade - liczy sie ksztalt krzywych, nie linijka.
  ctx.strokeStyle = c.border;
  ctx.lineWidth = 1;
  for (let k = 0; k <= 2; k++) {
    const yy = Math.round(padT + (k / 2) * (h - padT - padB)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, yy);
    ctx.lineTo(w, yy);
    ctx.stroke();
  }

  const hline = (v: number, color: string, dash: number[]) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(0, y(v));
    ctx.lineTo(w, y(v));
    ctx.stroke();
    ctx.setLineDash([]);
  };
  if (sim.set.knownOptimum) hline(sim.set.knownOptimum, c.foreground, [2, 3]);
  if (sim.heuristic) hline(sim.heuristic.length, c.accent, [6, 5]);

  const series = (values: number[], color: string) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = "round";
    ctx.beginPath();
    for (let i = 0; i < m; i++) {
      if (i === 0) ctx.moveTo(x(hist.gens[i]), y(values[i]));
      else ctx.lineTo(x(hist.gens[i]), y(values[i]));
    }
    ctx.stroke();
  };
  series(hist.avg, c.muted);
  series(hist.best, c.primary);

  const km = sim.set.kmPerUnit;
  ctx.fillStyle = c.muted;
  ctx.textBaseline = "top";
  ctx.fillText(formatLength(hi, km), 2, 2);
  ctx.textBaseline = "bottom";
  ctx.fillText(formatLength(lo, km), 2, h - 2);
  ctx.textAlign = "right";
  ctx.fillText(`pokolenie ${nf0.format(g1)}`, w - 2, h - 2);
  ctx.textAlign = "left";

  const hover = sim.hoverIdx;
  if (hover !== null && hover < m) {
    const xx = Math.round(x(hist.gens[hover])) + 0.5;
    ctx.strokeStyle = c.muted;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(xx, padT);
    ctx.lineTo(xx, h - padB);
    ctx.stroke();
    for (const [vals, col] of [
      [hist.avg, c.muted],
      [hist.best, c.primary],
    ] as const) {
      ctx.beginPath();
      ctx.arc(xx, y(vals[hover]), 4, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = c.card;
      ctx.stroke();
    }
  }
};

// ---------------------------------------------------------------- drobne komponenty

const ParamSlider = ({
  id,
  label,
  value,
  display,
  min,
  max,
  step = 1,
  onChange,
  hint,
}: {
  id: string;
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  hint?: string;
}) => (
  <div className="grid gap-2">
    <div className="flex items-baseline justify-between gap-2">
      <Label htmlFor={id}>{label}</Label>
      <span className="text-sm font-mono tabular-nums text-muted-foreground">{display}</span>
    </div>
    <Slider id={id} min={min} max={max} step={step} value={[value]} onValueChange={([v]) => onChange(v)} />
    {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
  </div>
);

const Chip = ({
  active,
  onClick,
  title,
  children,
}: {
  active: boolean;
  onClick: () => void;
  title?: string;
  children: ReactNode;
}) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    aria-pressed={active}
    className={`px-3 py-1.5 rounded-full text-sm border transition-colors ${
      active ? "bg-primary text-primary-foreground border-primary font-medium" : "border-input hover:bg-accent"
    }`}
  >
    {children}
  </button>
);

const StatTile = ({ label, value }: { label: string; value: string }) => (
  <div className="p-3 rounded-lg border bg-muted/40 min-w-0">
    <div className="text-xs text-muted-foreground">{label}</div>
    <div className="text-lg font-mono tabular-nums truncate">{value}</div>
  </div>
);

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="space-y-4">
    <h2 className="text-base font-semibold">{title}</h2>
    {children}
  </section>
);

// ---------------------------------------------------------------- strona

const TspEvolution = () => {
  useProjectPageTitle("komiwojazer", "Komiwojażer");
  const simRef = useRef<Sim | null>(null);
  if (!simRef.current) {
    simRef.current = {
      engine: new TspGA(INITIAL_SET.cities, DEFAULT_PARAMS),
      set: INITIAL_SET,
      params: DEFAULT_PARAMS,
      running: false,
      speedIdx: DEFAULT_SPEED,
      acc: 0,
      elapsed: 0,
      heuristic: null,
      showHeuristic: true,
      colors: null,
      dirty: true,
      hoverIdx: null,
      lastPublish: 0,
    };
  }
  const mapRef = useRef<HTMLCanvasElement>(null);
  const chartRef = useRef<HTMLCanvasElement>(null);

  const [citySet, setCitySet] = useState<CitySet>(INITIAL_SET);
  const [params, setParams] = useState<GaParams>(DEFAULT_PARAMS);
  const [running, setRunning] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(DEFAULT_SPEED);
  const [randomN, setRandomN] = useState(40);
  const [stats, setStats] = useState<Stats>(() => snapshot(simRef.current!));
  const [heuristicLen, setHeuristicLen] = useState<number | null>(null);
  const [showHeuristic, setShowHeuristic] = useState(true);
  const [tooltip, setTooltip] = useState<{ left: number; flip: boolean; gen: number; best: number; avg: number } | null>(null);

  // Petla animacji startuje raz i zyje do odmontowania strony. Czyta wszystko
  // z simRef, wiec nie trzeba jej restartowac przy kazdej zmianie parametru.
  useEffect(() => {
    const sim = simRef.current!;
    const map = mapRef.current;
    const chart = chartRef.current;
    if (!map || !chart) return;
    sim.colors = readColors();

    // Bufor canvasa w pikselach urzadzenia, a rysowanie w pikselach CSS -
    // inaczej na telefonach z dpr 2-3 linie bylyby rozmyte.
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      for (const cv of [map, chart]) {
        const r = cv.getBoundingClientRect();
        cv.width = Math.max(1, Math.round(r.width * dpr));
        cv.height = Math.max(1, Math.round(r.height * dpr));
      }
      sim.dirty = true;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(map);
    ro.observe(chart);

    // Motyw zmienia sie przez klasy na <html> (dark, y2k) - wtedy trzeba
    // ponownie odczytac zmienne CSS, bo canvas sam sie nie przemaluje.
    const mo = new MutationObserver(() => {
      sim.colors = readColors();
      sim.dirty = true;
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-visual-theme"] });

    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      // Limit dt: po powrocie z innej karty nie doliczamy minut "przerwy" do czasu.
      const dt = Math.min(100, now - last);
      last = now;
      if (sim.running) {
        const t0 = performance.now();
        sim.acc = Math.min(sim.acc + SPEEDS[sim.speedIdx].perFrame, 1e9);
        let steps = 0;
        while (sim.acc >= 1 && (steps === 0 || performance.now() - t0 < FRAME_BUDGET_MS)) {
          sim.engine.step();
          sim.acc -= 1;
          steps++;
        }
        // Gdy zabraklo budzetu, nie zbieramy "dlugu" generacji - inaczej po
        // zmniejszeniu tempa symulacja jeszcze dlugo pedzilaby na zapas.
        if (sim.acc >= 1) sim.acc = 0;
        sim.elapsed += dt;
        sim.dirty = true;
        if (now - sim.lastPublish > 120) {
          sim.lastPublish = now;
          setStats(snapshot(sim));
        }
      }
      if (sim.dirty) {
        sim.dirty = false;
        drawMap(map, sim);
        drawChart(chart, sim);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  const sim = simRef.current;
  const km = citySet.kmPerUnit;
  const n = citySet.cities.length;
  const canRun = n >= MIN_CITIES;

  const publish = () => {
    sim.dirty = true;
    setStats(snapshot(sim));
  };

  const setRun = (on: boolean) => {
    sim.running = on;
    setRunning(on);
  };

  const applyCities = (set: CitySet) => {
    // Nowy zestaw miast = nowa populacja. Wstawianie miasta do starych tras
    // byloby mozliwe, ale ewolucja "od zera" jest czytelniejsza na wykresie.
    sim.set = set;
    sim.engine = new TspGA(set.cities, sim.params);
    sim.elapsed = 0;
    sim.acc = 0;
    sim.heuristic = null;
    sim.hoverIdx = null;
    setHeuristicLen(null);
    setTooltip(null);
    setCitySet(set);
    if (set.cities.length < MIN_CITIES) setRun(false);
    publish();
  };

  const updateParams = (patch: Partial<GaParams>) => {
    const next = { ...params, ...patch };
    next.elitism = Math.min(next.elitism, next.populationSize - 1);
    setParams(next);
    sim.params = next;
    // Parametry dzialaja od nastepnego pokolenia - bez resetu, zeby bylo widac,
    // jak zmiana np. mutacji wplywa na juz trwajaca ewolucje.
    sim.engine.setParams(next);
    publish();
  };

  const addCity = (e: MouseEvent<HTMLCanvasElement>) => {
    if (n >= MAX_CITIES) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * WORLD_W;
    const y = ((e.clientY - rect.top) / rect.height) * WORLD_H;
    // Recznie dodane miasto psuje znane optimum (okrag/siatka), ale skala km
    // mapy Polski nadal obowiazuje.
    applyCities({ cities: [...citySet.cities, { x, y }], kmPerUnit: citySet.kmPerUnit });
  };

  const step = () => {
    if (!canRun) return;
    sim.engine.step();
    publish();
  };

  const reset = () => {
    setRun(false);
    sim.engine.reset();
    sim.elapsed = 0;
    sim.acc = 0;
    sim.hoverIdx = null;
    setTooltip(null);
    publish();
  };

  const compare = () => {
    const h = nearestNeighborTwoOpt(sim.set.cities);
    sim.heuristic = h;
    sim.showHeuristic = true;
    setHeuristicLen(h.length);
    setShowHeuristic(true);
    sim.dirty = true;
  };

  const toggleHeuristic = (on: boolean) => {
    sim.showHeuristic = on;
    setShowHeuristic(on);
    sim.dirty = true;
  };

  const onChartMove = (e: PointerEvent<HTMLDivElement>) => {
    const hist = sim.engine.history;
    const m = hist.gens.length;
    if (m < 2) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const target = hist.gens[0] + frac * (hist.gens[m - 1] - hist.gens[0]);
    let idx = 0;
    for (let i = 1; i < m; i++) {
      if (Math.abs(hist.gens[i] - target) < Math.abs(hist.gens[idx] - target)) idx = i;
    }
    sim.hoverIdx = idx;
    sim.dirty = true;
    setTooltip({
      left: frac * rect.width,
      flip: frac > 0.5,
      gen: hist.gens[idx],
      best: hist.best[idx],
      avg: hist.avg[idx],
    });
  };

  const onChartLeave = () => {
    sim.hoverIdx = null;
    sim.dirty = true;
    setTooltip(null);
  };

  const improvement =
    Number.isFinite(stats.initial) && stats.initial > 0 ? ((stats.initial - stats.best) / stats.initial) * 100 : 0;
  const gapTo = (ref: number) => (stats.best / ref - 1) * 100;
  const describeGap = (gap: number) =>
    Math.abs(gap) < 0.05
      ? "GA ma tę samą długość"
      : gap > 0
        ? `GA jest o ${nf1.format(gap)}% dłuższy`
        : `GA jest o ${nf1.format(-gap)}% krótszy`;

  return (
    <div className="min-h-screen bg-background container mx-auto p-4 pt-16 sm:pt-4 max-w-3xl xl:max-w-5xl">
      <SiteHomeButton />
      <SiteControls />

      <Card className="w-full">
        <CardHeader>
          <CardTitle className="text-2xl font-bold">Komiwojażer — ewolucja na żywo</CardTitle>
          <CardDescription>
            Na studiach napisałem solver problemu komiwojażera oparty na algorytmie genetycznym. To jego
            nowoczesna wersja: trasy rozmnażają się, mutują i konkurują na Twoich oczach. Klikaj w planszę, żeby
            dodawać miasta, i kręć parametrami w trakcie ewolucji.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
            {/* ---------- lewa kolumna: plansza, statystyki, wykres */}
            <div className="space-y-4 min-w-0">
              <div className="relative w-full aspect-[10/7] rounded-lg border bg-muted/30 overflow-hidden">
                <canvas
                  ref={mapRef}
                  onClick={addCity}
                  className="absolute inset-0 w-full h-full cursor-crosshair"
                  style={{ touchAction: "manipulation" }}
                  aria-label="Plansza z miastami — kliknij, aby dodać miasto"
                />
                {n < MIN_CITIES && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-muted-foreground">
                    Kliknij lub dotknij planszę, aby dodać miasta (potrzeba co najmniej {MIN_CITIES}) — albo wybierz
                    gotowy zestaw poniżej.
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-5 h-[3px] rounded bg-primary" /> najlepsza trasa w pokoleniu
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-5 h-px bg-muted-foreground/50" /> inne osobniki populacji
                </span>
                {heuristicLen !== null && showHeuristic && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-5 border-t-2 border-dashed border-accent" /> najbliższy sąsiad +
                    2-opt
                  </span>
                )}
                <span className="ml-auto">
                  {citiesLabel(n)}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <StatTile label="Generacja" value={nf0.format(stats.generation)} />
                <StatTile label="Najlepsza długość" value={formatLength(stats.best, km)} />
                <StatTile label="Poprawa od startu" value={`${nf1.format(improvement)}%`} />
                <StatTile label="Czas" value={`${nf1.format(stats.elapsed / 1000)} s`} />
              </div>

              <div className="flex flex-wrap gap-2">
                <Button onClick={() => setRun(!running)} disabled={!canRun} className="min-w-[7rem]">
                  {running ? <Pause className="w-4 h-4 mr-1.5" /> : <Play className="w-4 h-4 mr-1.5" />}
                  {running ? "Pauza" : "Start"}
                </Button>
                <Button variant="outline" onClick={step} disabled={!canRun || running}>
                  <StepForward className="w-4 h-4 mr-1.5" />
                  Krok
                </Button>
                <Button variant="outline" onClick={reset} disabled={n === 0}>
                  <RotateCcw className="w-4 h-4 mr-1.5" />
                  Reset
                </Button>
              </div>

              <ParamSlider
                id="tsp-speed"
                label="Tempo"
                value={speedIdx}
                display={SPEEDS[speedIdx].label}
                min={0}
                max={SPEEDS.length - 1}
                onChange={(v) => {
                  setSpeedIdx(v);
                  sim.speedIdx = v;
                }}
                hint="Wolne tempo jest najlepsze do nauki — widać każdą zmianę trasy. Szybkie pokazuje, dokąd ewolucja zmierza."
              />

              <div className="space-y-2">
                <div
                  className="relative h-36 rounded-lg border bg-muted/30"
                  onPointerMove={onChartMove}
                  onPointerLeave={onChartLeave}
                >
                  <canvas ref={chartRef} className="block w-full h-full" aria-label="Wykres długości trasy w kolejnych pokoleniach" />
                  {tooltip && (
                    <div
                      className="pointer-events-none absolute top-1 z-10 rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm whitespace-nowrap"
                      style={{
                        left: tooltip.left,
                        transform: `translateX(${tooltip.flip ? "calc(-100% - 8px)" : "8px"})`,
                      }}
                    >
                      <div className="font-medium">Pokolenie {nf0.format(tooltip.gen)}</div>
                      <div>najlepsza: {formatLength(tooltip.best, km)}</div>
                      <div className="text-muted-foreground">średnia: {formatLength(tooltip.avg, km)}</div>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-4 h-0.5 bg-primary" /> najlepsza w pokoleniu
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="inline-block w-4 h-0.5 bg-muted-foreground" /> średnia populacji
                  </span>
                  {heuristicLen !== null && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block w-4 border-t-2 border-dashed border-accent" /> NN + 2-opt
                    </span>
                  )}
                  {citySet.knownOptimum && (
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-block w-4 border-t-2 border-dotted border-foreground" /> optimum
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* ---------- prawa kolumna: miasta, parametry, porownanie */}
            <div className="space-y-8 min-w-0">
              <Section title="Miasta">
                <ParamSlider
                  id="tsp-n"
                  label="Liczba miast"
                  value={randomN}
                  display={String(randomN)}
                  min={5}
                  max={200}
                  onChange={setRandomN}
                  hint="Dotyczy losowych miast, okręgu i siatki."
                />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => applyCities(randomCities(randomN))}>
                    <Shuffle className="w-4 h-4 mr-1.5" />
                    Losowe miasta
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => applyCities(circleCities(randomN))}>
                    <Circle className="w-4 h-4 mr-1.5" />
                    Okrąg
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => applyCities(gridCities(randomN))}>
                    <Grid3x3 className="w-4 h-4 mr-1.5" />
                    Siatka
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => applyCities(polandCities())}>
                    <MapPin className="w-4 h-4 mr-1.5" />
                    Mapa Polski
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => applyCities({ cities: [] })}>
                    <Trash2 className="w-4 h-4 mr-1.5" />
                    Wyczyść
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Możesz też klikać lub stukać w planszę (do {MAX_CITIES} miast). Każda zmiana miast zaczyna ewolucję od
                  nowa.
                </p>
                {citySet.knownOptimum && stats.generation > 0 && (
                  <p className="text-sm">
                    Znane optimum: <span className="font-mono">{formatLength(citySet.knownOptimum, km)}</span> —{" "}
                    {describeGap(gapTo(citySet.knownOptimum))}.
                  </p>
                )}
              </Section>

              <Section title="Parametry algorytmu">
                <ParamSlider
                  id="tsp-pop"
                  label="Wielkość populacji"
                  value={params.populationSize}
                  display={String(params.populationSize)}
                  min={10}
                  max={500}
                  step={10}
                  onChange={(v) => updateParams({ populationSize: v })}
                />
                <ParamSlider
                  id="tsp-mut"
                  label="Prawdopodobieństwo mutacji"
                  value={Math.round(params.mutationRate * 100)}
                  display={`${Math.round(params.mutationRate * 100)}%`}
                  min={0}
                  max={100}
                  onChange={(v) => updateParams({ mutationRate: v / 100 })}
                />
                <ParamSlider
                  id="tsp-elite"
                  label="Elitaryzm"
                  value={params.elitism}
                  display={params.elitism === 0 ? "wyłączony" : `${params.elitism} najlepszych`}
                  min={0}
                  max={Math.min(20, params.populationSize - 1)}
                  onChange={(v) => updateParams({ elitism: v })}
                />
                <ParamSlider
                  id="tsp-tour"
                  label="Rozmiar turnieju"
                  value={params.tournamentSize}
                  display={String(params.tournamentSize)}
                  min={2}
                  max={10}
                  onChange={(v) => updateParams({ tournamentSize: v })}
                />

                <div className="grid gap-2">
                  <span className="text-sm font-medium">Krzyżowanie</span>
                  <div className="flex flex-wrap gap-2">
                    {CROSSOVER_OPTIONS.map((o) => (
                      <Chip
                        key={o.id}
                        active={params.crossover === o.id}
                        title={o.hint}
                        onClick={() => updateParams({ crossover: o.id })}
                      >
                        {o.label}
                      </Chip>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {CROSSOVER_OPTIONS.find((o) => o.id === params.crossover)?.hint}
                  </p>
                </div>

                <div className="grid gap-2">
                  <span className="text-sm font-medium">Mutacja</span>
                  <div className="flex flex-wrap gap-2">
                    {MUTATION_OPTIONS.map((o) => (
                      <Chip key={o.id} active={params.mutation === o.id} onClick={() => updateParams({ mutation: o.id })}>
                        {o.label}
                      </Chip>
                    ))}
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <Switch
                    id="tsp-2opt"
                    checked={params.localSearch}
                    onCheckedChange={(v) => updateParams({ localSearch: v })}
                  />
                  <div className="grid gap-1">
                    <Label htmlFor="tsp-2opt">Lokalne ulepszanie 2-opt</Label>
                    <p className="text-xs text-muted-foreground">
                      Wariant memetyczny: każde dziecko jest dodatkowo „rozplątywane”. Zwykle dużo szybciej dochodzi do
                      dobrej trasy.
                    </p>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">Zmiany działają od następnego pokolenia, bez resetu.</p>
              </Section>

              <Section title="Porównanie">
                <Button variant="outline" onClick={compare} disabled={n < 3} className="w-full h-auto whitespace-normal py-2">
                  <GitCompareArrows className="w-4 h-4 mr-1.5 shrink-0" />
                  Porównaj z najbliższym sąsiadem + 2-opt
                </Button>
                {heuristicLen !== null && (
                  <div className="space-y-3">
                    <p className="text-sm">
                      Klasyczna heurystyka: <span className="font-mono">{formatLength(heuristicLen, km)}</span>.{" "}
                      {stats.generation > 0 ? `${describeGap(gapTo(heuristicLen))}.` : "Uruchom ewolucję, żeby porównać."}
                    </p>
                    <div className="flex items-center gap-3">
                      <Switch id="tsp-show-h" checked={showHeuristic} onCheckedChange={toggleHeuristic} />
                      <Label htmlFor="tsp-show-h">Pokaż na mapie (linia przerywana)</Label>
                    </div>
                  </div>
                )}
              </Section>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="w-full mt-6">
        <CardHeader>
          <CardTitle className="text-xl font-bold">Jak to działa</CardTitle>
          <CardDescription>Algorytm genetyczny w pięciu krokach — bez wzorów.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm leading-relaxed">
          <p>
            <strong>Problem.</strong> Komiwojażer chce odwiedzić każde miasto dokładnie raz i wrócić do domu, przejeżdżając
            jak najmniej. Brzmi niewinnie, ale dla 20 miast możliwych tras jest około 6·10<sup>16</sup> — sprawdzenie
            wszystkich zajęłoby lata. Dlatego zamiast szukać idealnie, szukamy sprytnie.
          </p>
          <p>
            <strong>Populacja.</strong> Każdy „osobnik” to jedna trasa, czyli kolejność odwiedzania miast. Na start
            losujemy całą populację takich tras — prawie wszystkie są fatalne, pełne zygzaków. Im krótsza trasa, tym
            lepiej „przystosowany” osobnik.
          </p>
          <p>
            <strong>Selekcja turniejowa.</strong> Żeby wybrać rodzica, losujemy kilka tras (to jest rozmiar turnieju)
            i bierzemy najkrótszą. Dobre trasy częściej mają dzieci, ale słabsze też czasem wygrywają — to ważne, bo
            mogą nieść przydatne fragmenty. Większy turniej to silniejsza presja: szybszy postęp, ale większe ryzyko, że
            cała populacja utknie przy jednym, przeciętnym rozwiązaniu.
          </p>
          <p>
            <strong>Krzyżowanie.</strong> Dziecko dziedziczy kawałki tras po obojgu rodzicach. Nie można po prostu skleić
            połówek, bo jakieś miasto wypadłoby dwa razy, a innego by zabrakło. Stąd specjalne operatory:{" "}
            <em>OX</em> bierze odcinek z jednego rodzica i dopisuje resztę miast w kolejności z drugiego, <em>PMX</em>{" "}
            naprawia konflikty przez zamiany, a <em>ERX</em> buduje dziecko z połączeń (krawędzi) występujących
            u rodziców — dla komiwojażera to często najlepszy wybór, bo liczy się, kto z kim sąsiaduje.
          </p>
          <p>
            <strong>Mutacja.</strong> Czasem dziecku coś się „psuje”: dwa miasta zamieniają się miejscami albo odcinek
            trasy zostaje odwrócony. Inwersja zmienia tylko dwa połączenia, więc działa delikatniej i zwykle lepiej.
            Mutacja utrzymuje różnorodność — bez niej populacja szybko staje się zbiorem klonów i przestaje się
            poprawiać. Za dużo mutacji z kolei zamienia ewolucję w losowe błądzenie.
          </p>
          <p>
            <strong>Elitaryzm.</strong> Kilka najlepszych tras przechodzi do następnego pokolenia bez zmian. Dzięki temu
            najlepszy wynik nigdy się nie pogorszy. Ustaw elitaryzm na „wyłączony” i popatrz na wykres — linia najlepszej trasy
            zacznie skakać, bo najlepsza trasa może po prostu zginąć.
          </p>
          <p>
            <strong>2-opt i wariant memetyczny.</strong> 2-opt to prosta sztuczka: jeśli dwie krawędzie trasy się
            krzyżują, odwracamy odcinek między nimi i skrzyżowanie znika (a trasa się skraca). Połączenie algorytmu
            genetycznego z takim lokalnym ulepszaniem nazywa się algorytmem memetycznym — ewolucja szuka dobrych
            „okolic”, a 2-opt dopieszcza szczegóły.
          </p>
          <p>
            <strong>Uczciwe porównanie.</strong> Przycisk porównania liczy klasyczną heurystykę: zaczynamy w mieście
            i zawsze jedziemy do najbliższego nieodwiedzonego, a potem rozplątujemy trasę 2-optem. To szybkie i zaskakująco
            dobre — algorytm genetyczny nie daje gwarancji optimum, ale za to łatwo go dostosować do problemów, na które
            gotowej heurystyki nie ma.
          </p>
          <div className="rounded-lg border bg-muted/40 p-3">
            <p className="font-medium mb-1">Do wypróbowania</p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Okrąg z 60 miastami: optimum jest znane — ile pokoleń potrzeba, żeby do niego dojść?</li>
              <li>Mutacja 0% kontra 50%: która populacja szybciej „zastyga”?</li>
              <li>ERX kontra OX na 150 losowych miastach — różnica jest wyraźna na wykresie.</li>
              <li>Włącz 2-opt w trakcie biegu i zobacz, jak linia najlepszej trasy nagle spada.</li>
            </ul>
          </div>
        </CardContent>
      </Card>

      <PageFooter />
    </div>
  );
};

export default TspEvolution;
