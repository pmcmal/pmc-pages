"use client";

import { useEffect, useMemo, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent } from "react";
import { CalendarDays, Check, Copy, Link2, RotateCcw, Shuffle, Trophy, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SiteHomeButton } from "@/components/SiteHomeButton";
import { SiteControls } from "@/components/SiteControls";
import { PageFooter } from "@/components/PageFooter";
import {
  DAILY_SIZE,
  DIRS,
  E,
  N,
  S,
  W,
  computePower,
  dailySeed,
  dateKey,
  encodeLevelCode,
  generatePuzzle,
  isSolved,
  mod4,
  parMoves,
  parseLevelCode,
  randomSeed,
  rotateMask,
  type Puzzle,
} from "@/lib/circuit-game";
import { useProjectPageTitle } from "@/hooks/use-page-title";

// ---------------------------------------------------------------- poziomy

interface Level {
  id: string;
  label: string;
  size: number;
  wrap: boolean;
}

const LEVELS: Level[] = [
  { id: "5", label: "Łatwa", size: 5, wrap: false },
  { id: "7", label: "Średnia", size: 7, wrap: false },
  { id: "9", label: "Trudna", size: 9, wrap: false },
  { id: "9z", label: "Ekspert", size: 9, wrap: true },
];

const levelId = (size: number, wrap: boolean) => `${size}${wrap ? "z" : ""}`;

const levelLabel = (size: number, wrap: boolean) => {
  const known = LEVELS.find((l) => l.id === levelId(size, wrap));
  const dims = `${size}×${size}`;
  if (known) return `${known.label} ${dims}${wrap ? " z zawijaniem" : ""}`;
  return `${dims}${wrap ? " z zawijaniem" : ""}`;
};

// ---------------------------------------------------------------- zapis

interface Result {
  time: number;
  moves: number;
}

const BEST_KEY = "obwod-rekordy-v1";
const DAILY_KEY = "obwod-dzienne-v1";

// localStorage potrafi rzucic wyjatkiem (tryb prywatny Safari, zablokowane
// ciasteczka, pelny limit) - gra ma dzialac dalej, tylko bez rekordow.
const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    // "null" albo liczba w storage (reczna edycja, stara wersja) wywalilaby
    // pozniej bests[id] - bierzemy tylko zwykly obiekt
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
};

const writeJson = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // brak miejsca albo zablokowany storage - rekord po prostu nie przetrwa odswiezenia
  }
};

// ---------------------------------------------------------------- formatowanie

const formatTime = (ms: number) => {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
};

// polska odmiana: 1 ruch, 2-4 ruchy (ale 12-14 ruchow), reszta ruchow
const movesWord = (n: number) => {
  if (n === 1) return "ruch";
  const last = n % 10;
  const lastTwo = n % 100;
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return "ruchy";
  return "ruchów";
};

const movesText = (n: number) => `${n} ${movesWord(n)}`;

// ---------------------------------------------------------------- stan gry

interface Game {
  puzzle: Puzzle;
  // Obroty sa nieograniczone (moga byc ujemne albo > 3), logika bierze mod 4.
  // Dzieki temu CSS-owa animacja zawsze kreci w kierunku klikniecia, zamiast
  // cofac sie o 270 stopni przy przejsciu z 3 na 0.
  turns: number[];
  history: { i: number; delta: number }[];
  startedAt: number | null;
  finishedAt: number | null;
  daily: string | null;
  // zmienia sie przy kazdej nowej planszy - wymusza swiezy montaz SVG, zeby
  // plytki nowej planszy nie "dokrecaly sie" animacja z poprzedniej
  nonce: number;
}

let nonceCounter = 0;

const createGame = (puzzle: Puzzle, daily: string | null = null): Game => ({
  puzzle,
  turns: [...puzzle.start],
  history: [],
  startedAt: null,
  finishedAt: null,
  daily,
  nonce: ++nonceCounter,
});

const todayDaily = () => {
  const key = dateKey(new Date());
  return { key, puzzle: generatePuzzle(DAILY_SIZE, false, dailySeed(key)) };
};

const initialGame = (): Game => {
  // ?kod=7-ABC123 w adresie otwiera konkretna plansze - tak dziala link
  // "rzuc wyzwanie", ktory gracz moze wyslac znajomemu
  try {
    const code = new URLSearchParams(window.location.search).get("kod");
    const parsed = code ? parseLevelCode(code) : null;
    if (parsed) return createGame(generatePuzzle(parsed.size, parsed.wrap, parsed.seed));
  } catch {
    // brak window (prerender) albo dziwny adres - zwykla losowa plansza
  }
  return createGame(generatePuzzle(7, false, randomSeed()));
};

// ---------------------------------------------------------------- rysowanie

// koniec sciezki na srodku kazdej krawedzi plytki 100x100
const EDGE: Record<number, [number, number]> = {
  [N]: [50, 0],
  [E]: [100, 50],
  [S]: [50, 100],
  [W]: [0, 50],
};

// Style planszy w jednym bloku, bo SVG-owe atrybuty fill/stroke nie
// rozumieja var(), a klasy CSS tak - tylko tak kolory ida za motywem strony.
// Dlugosc pol-sciezki (50) to dokladnie dwa okresy kreskowania (8+17), wiec
// kreski "pradu" przechodza z plytki na plytke bez przeskoku fazy.
const BOARD_CSS = `
.obwod-board-bg { fill: hsl(var(--muted)); }
.obwod-wrap-edge { fill: none; stroke: hsl(var(--primary) / 0.55); stroke-width: 6; stroke-dasharray: 18 14; }
.obwod-tile { cursor: pointer; }
.obwod-tile-bg { fill: hsl(var(--card)); transition: fill .15s; }
.obwod-on .obwod-tile-bg { fill: hsl(var(--primary) / 0.07); }
@media (hover: hover) {
  .obwod-tile:hover .obwod-tile-bg { fill: hsl(var(--primary) / 0.14); }
}
.obwod-rot { transform-box: fill-box; transform-origin: center; transition: transform .16s ease-out; }
.obwod-trace { fill: none; stroke: hsl(var(--muted-foreground) / 0.45); stroke-width: 14; transition: stroke .2s; }
.obwod-joint { fill: hsl(var(--muted-foreground) / 0.45); transition: fill .2s; }
.obwod-on .obwod-trace { stroke: hsl(var(--primary)); }
.obwod-on .obwod-joint { fill: hsl(var(--primary)); }
.obwod-flow { fill: none; stroke: hsl(var(--primary-foreground) / 0.9); stroke-width: 4; stroke-linecap: round;
  stroke-dasharray: 8 17; opacity: 0; animation: obwod-flow .8s linear infinite; }
.obwod-on .obwod-flow { opacity: 1; }
@keyframes obwod-flow { from { stroke-dashoffset: 25; } to { stroke-dashoffset: 0; } }
.obwod-batt-body { fill: hsl(140 55% 36%); stroke: hsl(140 60% 22%); stroke-width: 2; }
.obwod-batt-mark { stroke: hsl(0 0% 100%); stroke-width: 4; stroke-linecap: round; fill: none; }
.obwod-led { fill: hsl(var(--muted)); stroke: hsl(var(--muted-foreground) / 0.7); stroke-width: 3; transition: fill .25s, stroke .25s; }
.obwod-led-on { fill: hsl(45 100% 58%); stroke: hsl(36 100% 42%); }
.obwod-led-shine { fill: hsl(0 0% 100% / 0.55); }
.obwod-led-glow { opacity: 0; transition: opacity .25s; }
.obwod-led-glow.is-lit { opacity: 1; }
.obwod-won .obwod-led-glow.is-lit { animation: obwod-pulse 1.1s ease-in-out infinite; }
@keyframes obwod-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }
.obwod-cursor { fill: none; stroke: hsl(var(--ring)); stroke-width: 6; }
.obwod-spark { position: absolute; width: 9px; height: 9px; margin: -4.5px 0 0 -4.5px; border-radius: 9999px;
  opacity: 0; pointer-events: none; animation: obwod-burst 1.2s cubic-bezier(.15,.75,.3,1) forwards; }
@keyframes obwod-burst {
  0% { opacity: 1; transform: translate(0, 0) scale(1.3); }
  75% { opacity: .9; }
  100% { opacity: 0; transform: translate(var(--dx), var(--dy)) scale(.3); }
}
.obwod-win-panel { animation: obwod-pop .35s ease-out; }
@keyframes obwod-pop { from { opacity: 0; transform: translateY(6px) scale(.98); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .obwod-flow, .obwod-won .obwod-led-glow.is-lit, .obwod-win-panel { animation: none; }
  .obwod-rot { transition: none; }
  .obwod-spark { display: none; }
}
`;

// bateria i iskry maja wlasne, stale kolory: --accent w motywie Y2K jest
// bladoblekitny albo prawie czarny, a bateria ma byc zawsze "ta zielona"
const SPARK_COLORS = ["hsl(var(--primary))", "hsl(45 100% 58%)", "hsl(140 55% 45%)", "hsl(12 90% 60%)"];

// Iskry rozlatujace sie od baterii. Pozycje liczone z indeksu, nie z
// Math.random, zeby render byl czysty i przewidywalny.
const Sparks = ({ x, y }: { x: number; y: number }) => (
  // overflow-hidden: przesuniete iskry zostaja w DOM po animacji, a wystajac
  // poza ekran telefonu dawalyby poziomy pasek przewijania
  <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-xl" aria-hidden="true">
    {Array.from({ length: 30 }, (_, k) => {
      const angle = (k / 30) * Math.PI * 2 + (k % 3) * 0.17;
      const dist = 70 + ((k * 37) % 90);
      const style = {
        left: `${x}%`,
        top: `${y}%`,
        background: SPARK_COLORS[k % SPARK_COLORS.length],
        animationDelay: `${(k % 5) * 70}ms`,
        "--dx": `${Math.round(Math.cos(angle) * dist)}px`,
        "--dy": `${Math.round(Math.sin(angle) * dist)}px`,
      } as CSSProperties;
      return <span key={k} className="obwod-spark" style={style} />;
    })}
  </div>
);

const BatteryIcon = () => (
  <g pointerEvents="none">
    <rect className="obwod-batt-body" x={27} y={34} width={40} height={32} rx={6} />
    <rect className="obwod-batt-body" x={67} y={43} width={7} height={14} rx={2} />
    <path className="obwod-batt-mark" d="M34 50h9" />
    <path className="obwod-batt-mark" d="M51 50h10M56 45v10" />
  </g>
);

// Diody leza w osobnej warstwie nad wszystkimi plytkami: poswiata wychodzi
// poza swoje pole, a rysowana razem z plytka bylaby przykryta przez tlo
// sasiadow z prawej i z dolu (pozniej w DOM), czyli swiecilaby krzywo.
const LedLayer = ({ puzzle, powered }: { puzzle: Puzzle; powered: boolean[] }) => {
  const leds = puzzle.kinds.flatMap((kind, i) => (kind === "led" ? [i] : []));
  const at = (i: number) => `translate(${(i % puzzle.size) * 100} ${Math.floor(i / puzzle.size) * 100})`;
  return (
    <g pointerEvents="none">
      {leds.map((i) => (
        <circle
          key={`g${i}`}
          transform={at(i)}
          className={`obwod-led-glow${powered[i] ? " is-lit" : ""}`}
          cx={50}
          cy={50}
          r={46}
          fill="url(#obwod-glow)"
        />
      ))}
      {leds.map((i) => (
        <g key={`b${i}`} transform={at(i)}>
          <circle className={`obwod-led${powered[i] ? " obwod-led-on" : ""}`} cx={50} cy={50} r={17} />
          <circle className="obwod-led-shine" cx={44} cy={44} r={5} />
        </g>
      ))}
    </g>
  );
};

// ---------------------------------------------------------------- strona

interface WinInfo {
  time: number;
  moves: number;
  par: number;
  recordTime: boolean;
  recordMoves: boolean;
}

const CircuitGame = () => {
  useProjectPageTitle("obwod", "Obwód");
  const [game, setGame] = useState<Game>(initialGame);
  const [cursor, setCursor] = useState(() => game.puzzle.battery);
  const [kbActive, setKbActive] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [win, setWin] = useState<WinInfo | null>(null);
  const [codeInput, setCodeInput] = useState("");
  const [bests, setBests] = useState<Record<string, Result>>(() => readJson(BEST_KEY, {}));
  const [dailyDone, setDailyDone] = useState<Record<string, Result>>(() => readJson(DAILY_KEY, {}));

  const { puzzle, turns } = game;
  const size = puzzle.size;
  const power = useMemo(() => computePower(puzzle, turns), [puzzle, turns]);
  const code = encodeLevelCode(puzzle.size, puzzle.wrap, puzzle.seed);
  const currentLevel = levelId(puzzle.size, puzzle.wrap);
  const best = bests[currentLevel];
  const won = game.finishedAt !== null;
  const today = dateKey(new Date());
  const todayResult = dailyDone[today];

  // zegar tyka dopiero od pierwszego ruchu - czas na obejrzenie planszy
  // przed startem jest darmowy, jak w wiekszosci lamiglowek na czas
  useEffect(() => {
    if (game.startedAt === null || game.finishedAt !== null) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [game.startedAt, game.finishedAt]);

  const elapsed = game.startedAt === null ? 0 : (game.finishedAt ?? Math.max(now, game.startedAt)) - game.startedAt;

  const startGame = (next: Game) => {
    setGame(next);
    setCursor(next.puzzle.battery);
    setWin(null);
  };

  const newBoard = (boardSize: number, wrap: boolean) =>
    startGame(createGame(generatePuzzle(boardSize, wrap, randomSeed())));

  const startDaily = () => {
    const daily = todayDaily();
    startGame(createGame(daily.puzzle, daily.key));
  };

  const registerWin = (finished: Game, time: number) => {
    const moves = finished.history.length;
    const id = levelId(finished.puzzle.size, finished.puzzle.wrap);
    const prev = bests[id];
    const recordTime = !prev || time < prev.time;
    const recordMoves = !prev || moves < prev.moves;
    // czas i ruchy to osobne rekordy - najszybsze ulozenie rzadko bywa
    // tym najoszczedniejszym, a oba warto miec do pobicia
    const nextBest = {
      ...bests,
      [id]: { time: recordTime ? time : prev.time, moves: recordMoves ? moves : prev.moves },
    };
    setBests(nextBest);
    writeJson(BEST_KEY, nextBest);

    if (finished.daily) {
      const prevDaily = dailyDone[finished.daily];
      if (!prevDaily || time < prevDaily.time) {
        const nextDaily = { ...dailyDone, [finished.daily]: { time, moves } };
        setDailyDone(nextDaily);
        writeJson(DAILY_KEY, nextDaily);
      }
    }

    setWin({
      time,
      moves,
      par: parMoves(finished.puzzle, finished.puzzle.start),
      recordTime: recordTime && !!prev,
      recordMoves: recordMoves && !!prev,
    });
  };

  const rotate = (i: number, delta: number) => {
    if (won) return;
    const nextTurns = turns.slice();
    nextTurns[i] += delta;
    const stamp = Date.now();
    const next: Game = {
      ...game,
      turns: nextTurns,
      history: [...game.history, { i, delta }],
      startedAt: game.startedAt ?? stamp,
      finishedAt: null,
    };
    if (isSolved(puzzle, nextTurns)) {
      next.finishedAt = stamp;
      registerWin(next, stamp - (next.startedAt ?? stamp));
    }
    setNow(stamp);
    setGame(next);
  };

  const undo = () => {
    if (won || game.history.length === 0) return;
    const last = game.history[game.history.length - 1];
    const nextTurns = turns.slice();
    nextTurns[last.i] -= last.delta;
    setGame({ ...game, turns: nextTurns, history: game.history.slice(0, -1) });
    setCursor(last.i);
  };

  // Restart wraca do ulozenia startowego najkrotsza droga (max pol obrotu na
  // plytke), wiec animacja pokazuje "odkrecanie", a nie wirowanie plytek.
  const restart = () => {
    const back = turns.map((t, i) => {
      const diff = mod4(puzzle.start[i] - t);
      return t + (diff === 3 ? -1 : diff);
    });
    setGame({ ...game, turns: back, history: [], startedAt: null, finishedAt: null });
    setWin(null);
  };

  const loadCode = () => {
    const parsed = parseLevelCode(codeInput);
    if (!parsed) {
      toast.error("Nieprawidłowy kod poziomu. Przykład: 7-1K9QZ0");
      return;
    }
    const puzzleFromCode = generatePuzzle(parsed.size, parsed.wrap, parsed.seed);
    const daily = parsed.size === DAILY_SIZE && !parsed.wrap && parsed.seed === dailySeed(today) ? today : null;
    startGame(createGame(puzzleFromCode, daily));
    setCodeInput("");
  };

  const copyText = (text: string, what: string) => {
    if (!navigator.clipboard) {
      toast.error("Schowek niedostępny w tej przeglądarce");
      return;
    }
    navigator.clipboard.writeText(text).then(
      () => toast.success(`${what} skopiowany do schowka`),
      () => toast.error("Nie udało się skopiować"),
    );
  };

  const challengeLink = () => `${window.location.origin}${window.location.pathname}?kod=${encodeURIComponent(code)}`;

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const k = e.key;
    const lower = k.toLowerCase();
    const move = (dx: number, dy: number) => {
      const x = cursor % size;
      const y = (cursor - x) / size;
      // kursor zawija sie zawsze - na klawiaturze to po prostu wygodniejsze
      setCursor(((y + dy + size) % size) * size + ((x + dx + size) % size));
    };
    let handled = true;
    if ((e.ctrlKey || e.metaKey) && lower === "z") undo();
    else if (e.ctrlKey || e.metaKey || e.altKey) handled = false;
    else if (k === "ArrowUp" || lower === "w") move(0, -1);
    else if (k === "ArrowDown" || lower === "s") move(0, 1);
    else if (k === "ArrowLeft" || lower === "a") move(-1, 0);
    else if (k === "ArrowRight" || lower === "d") move(1, 0);
    else if (k === " " || k === "Enter" || lower === "e") rotate(cursor, e.shiftKey ? -1 : 1);
    else if (lower === "q") rotate(cursor, -1);
    else if (k === "Backspace" || lower === "u") undo();
    else handled = false;
    if (handled) {
      // strzalki i spacja inaczej przewijalyby strone
      e.preventDefault();
      setKbActive(true);
    }
  };

  const onTileClick = (i: number) => (e: ReactMouseEvent) => {
    setCursor(i);
    rotate(i, e.shiftKey ? -1 : 1);
  };

  // prawy przycisk = obrot w lewo; na telefonie dlugie przytrzymanie tez
  // wywoluje contextmenu, wiec dziala jako obrot w druga strone
  const onTileContext = (i: number) => (e: ReactMouseEvent) => {
    e.preventDefault();
    setCursor(i);
    rotate(i, -1);
  };

  const batteryX = (((puzzle.battery % size) + 0.5) / size) * 100;
  const batteryY = ((Math.floor(puzzle.battery / size) + 0.5) / size) * 100;
  const view = size * 100;

  const pill = (active: boolean) =>
    `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm border transition-colors ${
      active ? "bg-primary text-primary-foreground border-primary font-medium" : "border-input hover:bg-accent"
    }`;

  return (
    <div className="min-h-screen bg-background container mx-auto p-4 pt-16 sm:pt-4 max-w-3xl xl:max-w-5xl">
      <SiteHomeButton />
      <SiteControls />
      <style>{BOARD_CSS}</style>

      <Card className="w-full">
        <CardHeader className="p-4 sm:p-6">
          <CardTitle className="text-2xl font-bold">Obwód</CardTitle>
          <CardDescription>
            Płytka drukowana się rozsypała. Obracaj kawałki ścieżek tak, żeby prąd z baterii dotarł do każdej diody.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-5 p-3 pt-0 sm:p-6 sm:pt-0">
          <div className="flex flex-wrap gap-2">
            {LEVELS.map((l) => (
              <button
                key={l.id}
                onClick={() => newBoard(l.size, l.wrap)}
                aria-pressed={!game.daily && currentLevel === l.id}
                title={l.wrap ? "Ścieżki mogą wychodzić za krawędź i wracać z drugiej strony" : undefined}
                className={pill(!game.daily && currentLevel === l.id)}
              >
                {l.label} {l.size}×{l.size}
                {l.wrap && <span className="text-xs opacity-80">↻</span>}
              </button>
            ))}
            <button onClick={startDaily} aria-pressed={!!game.daily} className={pill(!!game.daily)}>
              <CalendarDays className="w-4 h-4" />
              Dzienna łamigłówka
              {todayResult && <Check className="w-4 h-4" aria-label="ułożona dzisiaj" />}
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2.5 rounded-lg border bg-muted/40">
              <div className="text-xs text-muted-foreground">Ruchy</div>
              <div className="text-lg font-mono tabular-nums">{game.history.length}</div>
            </div>
            <div className="p-2.5 rounded-lg border bg-muted/40">
              <div className="text-xs text-muted-foreground">Czas</div>
              <div className="text-lg font-mono tabular-nums">{formatTime(elapsed)}</div>
            </div>
            <div className="p-2.5 rounded-lg border bg-muted/40">
              <div className="text-xs text-muted-foreground">Świecące diody</div>
              <div className="text-lg font-mono tabular-nums" aria-live="polite">
                {power.litLeds}/{puzzle.ledCount}
              </div>
            </div>
            <div className="p-2.5 rounded-lg border bg-muted/40">
              <div className="text-xs text-muted-foreground">Rekord ({levelLabel(puzzle.size, puzzle.wrap)})</div>
              <div className="text-sm font-mono tabular-nums leading-7">
                {best ? `${formatTime(best.time)} · ${movesText(best.moves)}` : "—"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={undo} disabled={won || game.history.length === 0}>
              <Undo2 className="w-4 h-4 mr-1.5" />
              Cofnij
            </Button>
            <Button variant="outline" size="sm" onClick={restart} disabled={game.history.length === 0 && !won}>
              <RotateCcw className="w-4 h-4 mr-1.5" />
              Od nowa
            </Button>
            <Button size="sm" onClick={() => newBoard(puzzle.size, puzzle.wrap)}>
              <Shuffle className="w-4 h-4 mr-1.5" />
              Nowa plansza
            </Button>
            {game.daily && (
              <span className="self-center text-xs text-muted-foreground">
                Łamigłówka dnia {game.daily}
                {todayResult && game.daily === today && ` · Twój wynik: ${formatTime(todayResult.time)}`}
              </span>
            )}
          </div>

          {win && (
            <div
              className="obwod-win-panel rounded-lg border border-primary/40 bg-primary/10 p-4 space-y-3"
              role="status"
            >
              <div className="flex items-center gap-2 text-lg font-semibold">
                <Trophy className="w-5 h-5 text-primary" />
                Obwód zamknięty — wszystkie diody świecą!
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                <span>
                  Czas: <strong className="font-mono">{formatTime(win.time)}</strong>
                  {win.recordTime && <span className="ml-1.5 text-primary font-medium">nowy rekord!</span>}
                </span>
                <span>
                  Ruchy: <strong className="font-mono">{win.moves}</strong>
                  {win.recordMoves && <span className="ml-1.5 text-primary font-medium">nowy rekord!</span>}
                </span>
                <span className="text-muted-foreground">
                  Wzorcowo: {movesText(win.par)}
                  {win.moves <= win.par && " — perfekcyjnie"}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => newBoard(puzzle.size, puzzle.wrap)}>
                  <Shuffle className="w-4 h-4 mr-1.5" />
                  Następna plansza
                </Button>
                <Button size="sm" variant="outline" onClick={restart}>
                  <RotateCcw className="w-4 h-4 mr-1.5" />
                  Zagraj jeszcze raz
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    copyText(
                      `Obwód ${code}: ${formatTime(win.time)}, ${movesText(win.moves)}. Dasz radę szybciej? ${challengeLink()}`,
                      "Wynik",
                    )
                  }
                >
                  <Copy className="w-4 h-4 mr-1.5" />
                  Rzuć wyzwanie
                </Button>
              </div>
            </div>
          )}

          <div className="relative mx-auto w-full" style={{ maxWidth: size * 64 }}>
            <div
              tabIndex={0}
              role="application"
              aria-label="Plansza obwodu. Strzałki przesuwają kursor, spacja obraca płytkę w prawo, Shift+spacja w lewo."
              onKeyDown={onKeyDown}
              onPointerDown={() => setKbActive(false)}
              className="rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <svg
                key={game.nonce}
                viewBox={`-6 -6 ${view + 12} ${view + 12}`}
                className={`block w-full h-auto select-none touch-manipulation${won ? " obwod-won" : ""}`}
                role="img"
                aria-label={`Plansza ${size}×${size}, świeci ${power.litLeds} z ${puzzle.ledCount} diod`}
              >
                <defs>
                  <radialGradient id="obwod-glow">
                    <stop offset="0%" stopColor="hsl(45 100% 60%)" stopOpacity={0.85} />
                    <stop offset="45%" stopColor="hsl(45 100% 60%)" stopOpacity={0.35} />
                    <stop offset="100%" stopColor="hsl(45 100% 60%)" stopOpacity={0} />
                  </radialGradient>
                </defs>
                <rect className="obwod-board-bg" x={-6} y={-6} width={view + 12} height={view + 12} rx={18} />
                {puzzle.wrap && <rect className="obwod-wrap-edge" x={-3} y={-3} width={view + 6} height={view + 6} rx={16} />}

                {puzzle.solution.map((mask, i) => {
                  const on = power.powered[i];
                  const t = turns[i];
                  const kind = puzzle.kinds[i];
                  const baseDirs = DIRS.filter((d) => mask & d);
                  return (
                    <g
                      key={i}
                      transform={`translate(${(i % size) * 100} ${Math.floor(i / size) * 100})`}
                      className={`obwod-tile${on ? " obwod-on" : ""}`}
                      onClick={onTileClick(i)}
                      onContextMenu={onTileContext(i)}
                    >
                      <rect className="obwod-tile-bg" x={3} y={3} width={94} height={94} rx={12} />
                      <g className="obwod-rot" style={{ transform: `rotate(${t * 90}deg)` }}>
                        {/* pelny przezroczysty kwadrat: ustala srodek obrotu (fill-box)
                            na srodku plytki, niezaleznie od ksztaltu sciezek */}
                        <rect width={100} height={100} fill="transparent" />
                        {baseDirs.map((d) => (
                          <line key={d} className="obwod-trace" x1={50} y1={50} x2={EDGE[d][0]} y2={EDGE[d][1]} />
                        ))}
                        <circle className="obwod-joint" cx={50} cy={50} r={7} />
                        {baseDirs.map((d) => {
                          const [ex, ey] = EDGE[d];
                          // prad wplywa ta sciezka, ktora po obrocie patrzy na
                          // rodzica w drzewie zasilania - tam kreski ida do srodka
                          const incoming = on && rotateMask(d, t) === power.inDir[i];
                          return (
                            <path
                              key={`f${d}`}
                              className="obwod-flow"
                              d={incoming ? `M${ex} ${ey}L50 50` : `M50 50L${ex} ${ey}`}
                            />
                          );
                        })}
                      </g>
                      {kind === "battery" && <BatteryIcon />}
                      {kbActive && cursor === i && (
                        <rect className="obwod-cursor" x={5} y={5} width={90} height={90} rx={11} pointerEvents="none" />
                      )}
                    </g>
                  );
                })}
                <LedLayer puzzle={puzzle} powered={power.powered} />
              </svg>
            </div>
            {win && <Sparks key={`${game.nonce}-${game.finishedAt ?? 0}`} x={batteryX} y={batteryY} />}
          </div>

          {puzzle.wrap && (
            <p className="text-xs text-center text-muted-foreground">
              Przerywana ramka: krawędzie się zawijają — ścieżka wychodząca w prawo wraca z lewej strony.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">Kod poziomu:</span>
            <code className="font-mono px-2 py-1 rounded border bg-muted/40">{code}</code>
            <Button variant="ghost" size="sm" onClick={() => copyText(code, "Kod")}>
              <Copy className="w-4 h-4 mr-1.5" />
              Kopiuj
            </Button>
            <Button variant="ghost" size="sm" onClick={() => copyText(challengeLink(), "Link")}>
              <Link2 className="w-4 h-4 mr-1.5" />
              Link
            </Button>
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              loadCode();
            }}
          >
            <Input
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="Wpisz kod, np. 9Z-3F7KQ1"
              aria-label="Kod poziomu do wczytania"
              className="font-mono"
              autoCapitalize="characters"
              spellCheck={false}
            />
            <Button type="submit" variant="outline" disabled={!codeInput.trim()}>
              Wczytaj
            </Button>
          </form>

          <section className="space-y-2 text-sm">
            <h2 className="text-base font-semibold">Jak grać</h2>
            <ul className="list-disc pl-5 space-y-1 text-muted-foreground">
              <li>
                Zielona <strong className="text-foreground">bateria</strong> zasila obwód. Każda ścieżka połączona z
                nią z obu stron świeci, a po ścieżkach płynie prąd.
              </li>
              <li>
                Obróć płytki tak, by zaświeciły się <strong className="text-foreground">wszystkie diody</strong>.
                Ścieżki łączą się tylko wtedy, gdy obie sąsiednie płytki „patrzą” na siebie.
              </li>
              <li>
                Telefon: dotknięcie obraca w prawo, przytrzymanie — w lewo. Komputer: lewy przycisk w prawo, prawy w
                lewo. Klawiatura: strzałki lub WSAD przesuwają kursor, spacja obraca (Shift+spacja w lewo), Ctrl+Z
                cofa.
              </li>
              <li>
                Podpowiedź: zacznij od rogów i krawędzi — tam płytka ma najmniej sensownych ustawień. W trybie
                Ekspert krawędzi nie ma, plansza zawija się jak torus.
              </li>
              <li>
                Kod poziomu odtwarza dokładnie tę samą planszę — wyślij go znajomemu i porównajcie czasy. Dzienna
                łamigłówka jest taka sama dla wszystkich graczy danego dnia.
              </li>
            </ul>
          </section>
        </CardContent>
      </Card>

      <PageFooter />
    </div>
  );
};

export default CircuitGame;
