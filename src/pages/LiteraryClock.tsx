import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Link } from "react-router-dom";
import { useProjectPageTitle } from "@/hooks/use-page-title";
import { ChevronLeft, ChevronRight, Home, Maximize, Minimize, MonitorPlay, Shuffle } from "lucide-react";
import {
  MINUTES_PER_DAY,
  coverage,
  licenseLabel,
  localDateKey,
  minuteKey,
  minuteOfDay,
  parseClockData,
  pickQuote,
  quoteSizeClass,
  splitHighlight,
  type ClockData,
  type PickedQuote,
} from "@/lib/literary-clock";

// Polski zegar literacki: co minute cytat z polskiej prozy (Wolne Lektury),
// w ktorym pada aktualna godzina. Dane i ich pochodzenie - src/lib/literary-clock.ts.
//
// Strona celowo nie bierze kolorow z motywu witryny: zegar ma wisiec na
// tablecie albo monitorze noca, wiec zawsze jest ciemny ("nocny druk" z motywu
// Papier: te same barwy i krój Fraunces), niezaleznie od wybranego motywu.

const DATA_URL = `${import.meta.env.BASE_URL}data/zegar-literacki.json`;
const FADE_MS = 550;
const KIOSK_IDLE_MS = 5000;

const palette = {
  "--zl-bg": "30 10% 7%",
  "--zl-bg-hi": "30 12% 11%",
  "--zl-ink": "40 28% 87%",
  "--zl-muted": "38 14% 62%",
  "--zl-line": "30 8% 22%",
  "--zl-accent": "8 72% 68%",
} as CSSProperties;

const SERIF_DISPLAY = "'Fraunces', 'Iowan Old Style', 'Palatino Linotype', Georgia, serif";
const SERIF_TEXT = "'Iowan Old Style', 'Charter', Georgia, 'Cambria', 'Noto Serif', serif";

const SIZE_CLASS: Record<ReturnType<typeof quoteSizeClass>, string> = {
  s: "text-[1.9rem] leading-snug sm:text-5xl lg:text-6xl",
  m: "text-[1.6rem] leading-snug sm:text-4xl lg:text-5xl",
  l: "text-[1.35rem] leading-normal sm:text-3xl lg:text-4xl",
  xl: "text-[1.15rem] leading-relaxed sm:text-2xl lg:text-[2.1rem] lg:leading-snug",
};

type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

const fullscreenElement = () => {
  const d = document as FsDoc;
  return d.fullscreenElement ?? d.webkitFullscreenElement ?? null;
};

const quoteId = (q: PickedQuote) => `${q.quoteKey}#${q.index}#${q.text.length}`;

const usePrefersReducedMotion = () => {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(
    () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(query).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia(query);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
};

const ControlButton = ({
  onClick,
  label,
  icon: Icon,
  pressed,
  disabled,
  title,
}: {
  onClick: () => void;
  label: string;
  icon: typeof Shuffle;
  pressed?: boolean;
  disabled?: boolean;
  title?: string;
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    aria-pressed={pressed}
    aria-label={label}
    title={title ?? label}
    className={
      "inline-flex h-10 items-center gap-2 rounded-sm border px-3 text-sm transition-colors " +
      "border-[hsl(var(--zl-line))] text-[hsl(var(--zl-muted))] hover:border-[hsl(var(--zl-muted))] hover:text-[hsl(var(--zl-ink))] " +
      "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[hsl(var(--zl-accent))] " +
      "disabled:cursor-not-allowed disabled:opacity-40 " +
      (pressed ? "border-[hsl(var(--zl-accent)/0.6)] text-[hsl(var(--zl-ink))]" : "")
    }
  >
    <Icon className="h-4 w-4 shrink-0" aria-hidden />
    <span className="hidden sm:inline">{label}</span>
  </button>
);

const LiteraryClock = () => {
  const [data, setData] = useState<ClockData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const [preview, setPreview] = useState<number | null>(null);
  // "inny cytat" dotyczy tylko biezacej minuty: przy zmianie minuty licznik
  // sam wraca do zera, bo trzymamy go razem z kluczem minuty
  const [shiftState, setShiftState] = useState<{ key: string; n: number }>({ key: "", n: 0 });
  const [kiosk, setKiosk] = useState(false);
  const [idle, setIdle] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const reduceMotion = usePrefersReducedMotion();

  const [shown, setShown] = useState<PickedQuote | null>(null);
  const [visible, setVisible] = useState(true);
  const shownRef = useRef<PickedQuote | null>(null);

  useProjectPageTitle("zegarLiteracki");

  // ---------------------------------------------------------------- dane
  useEffect(() => {
    const ctrl = new AbortController();
    setError(null);
    fetch(DATA_URL, { signal: ctrl.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((json) => setData(parseClockData(json)))
      .catch((e: unknown) => {
        if (ctrl.signal.aborted) return;
        setError(e instanceof Error ? e.message : String(e));
      });
    return () => ctrl.abort();
  }, [attempt]);

  // ---------------------------------------------------------------- czas
  // Budzimy sie tuz po pelnej minucie, zamiast co sekunde. Po powrocie do
  // karty (tablet wybudzony ze snu) timery bywaja zamrozone - wtedy od razu
  // liczymy czas od nowa.
  useEffect(() => {
    let timer = 0;
    const schedule = () => {
      const d = new Date();
      setNow(d);
      timer = window.setTimeout(schedule, 60000 - (d.getSeconds() * 1000 + d.getMilliseconds()) + 50);
    };
    schedule();
    const onVisible = () => {
      if (document.hidden) return;
      window.clearTimeout(timer);
      schedule();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const liveMinute = minuteOfDay(now);
  const dateKey = localDateKey(now);
  const activeMinute = preview ?? liveMinute;
  const activeKey = minuteKey(activeMinute);
  const shift = shiftState.key === activeKey ? shiftState.n : 0;

  const picked = useMemo(
    () => (data ? pickQuote(data, dateKey, activeMinute, shift) : null),
    [data, dateKey, activeMinute, shift],
  );

  // ---------------------------------------------------------------- przenikanie
  // Stary cytat gasnie, podmieniamy tekst, nowy sie rozjasnia. Przy
  // prefers-reduced-motion podmiana jest natychmiastowa.
  useEffect(() => {
    if (!picked) return;
    const current = shownRef.current;
    if (current && quoteId(current) === quoteId(picked)) {
      // ten sam cytat, ale np. inna minuta podgladu (fallback) - same metadane
      shownRef.current = picked;
      setShown(picked);
      // szybkie klikniecia moga wrocic do cytatu, ktory wlasnie gasl - cleanup
      // anulowal timer rozjasnienia, wiec bez tego zostalby niewidoczny
      setVisible(true);
      return;
    }
    if (!current || reduceMotion) {
      shownRef.current = picked;
      setShown(picked);
      setVisible(true);
      return;
    }
    setVisible(false);
    const t = window.setTimeout(() => {
      shownRef.current = picked;
      setShown(picked);
      setVisible(true);
    }, FADE_MS);
    return () => window.clearTimeout(t);
  }, [picked, reduceMotion]);

  // ---------------------------------------------------------------- pelny ekran
  const fsSupported =
    typeof document !== "undefined" &&
    !!(document.documentElement.requestFullscreen || (document.documentElement as FsEl).webkitRequestFullscreen);

  useEffect(() => {
    const onChange = () => setIsFullscreen(!!fullscreenElement());
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
    };
  }, []);

  const toggleFullscreen = useCallback(() => {
    // Fullscreen API potrafi rzucic synchronicznie (stary WebView) albo
    // odrzucic obietnice (brak gestu uzytkownika, iframe) - oba przypadki
    // po cichu ignorujemy, zegar dziala dalej w oknie.
    try {
      const d = document as FsDoc;
      if (fullscreenElement()) {
        const r = d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.();
        if (r && typeof (r as Promise<void>).catch === "function") (r as Promise<void>).catch(() => {});
      } else {
        const el = document.documentElement as FsEl;
        const r = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen?.();
        if (r && typeof (r as Promise<void>).catch === "function") (r as Promise<void>).catch(() => {});
      }
    } catch {
      /* ignoruj */
    }
  }, []);

  // ---------------------------------------------------------------- kiosk
  // W trybie kiosku kontrolki i kursor znikaja po 5 s bez ruchu; dowolny
  // ruch, dotyk albo klawisz je przywraca. Esc wylacza tryb.
  useEffect(() => {
    if (!kiosk) {
      setIdle(false);
      return;
    }
    let timer = 0;
    const wake = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), KIOSK_IDLE_MS);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setKiosk(false);
      else wake();
    };
    const events = ["mousemove", "pointerdown", "touchstart", "wheel"] as const;
    events.forEach((ev) => window.addEventListener(ev, wake, { passive: true }));
    window.addEventListener("keydown", onKey);
    wake();
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, wake));
      window.removeEventListener("keydown", onKey);
    };
  }, [kiosk]);

  const toggleKiosk = () => {
    // kiosk pokazuje biezaca godzine - podglad innej minuty by tu mylil
    if (!kiosk) setPreview(null);
    setKiosk(!kiosk);
  };

  const nextQuote = () => setShiftState({ key: activeKey, n: shift + 1 });
  const stepPreview = (delta: number) =>
    setPreview((p) => (((p ?? liveMinute) + delta) % MINUTES_PER_DAY + MINUTES_PER_DAY) % MINUTES_PER_DAY);

  const cov = useMemo(() => (data ? coverage(data) : null), [data]);
  const hideChrome = kiosk && idle;
  const chromeClass =
    "transition-opacity duration-500 motion-reduce:transition-none " +
    (hideChrome ? "pointer-events-none opacity-0" : "opacity-100");

  // ---------------------------------------------------------------- widok
  let body: ReactNode;
  if (error) {
    body = (
      <div className="mx-auto max-w-md text-center" role="alert">
        <p className="text-2xl" style={{ fontFamily: SERIF_DISPLAY }}>
          Zegar stanął.
        </p>
        <p className="mt-3 text-[hsl(var(--zl-muted))]">
          Nie udało się wczytać cytatów ({error}). Sprawdź połączenie i spróbuj jeszcze raz.
        </p>
        <button
          type="button"
          onClick={() => setAttempt((a) => a + 1)}
          className="mt-6 h-10 rounded-sm border border-[hsl(var(--zl-line))] px-4 text-sm hover:border-[hsl(var(--zl-muted))]"
        >
          Spróbuj ponownie
        </button>
      </div>
    );
  } else if (!data || !shown) {
    body = (
      <p
        className="text-center text-xl text-[hsl(var(--zl-muted))] motion-safe:animate-pulse"
        style={{ fontFamily: SERIF_DISPLAY }}
        role="status"
      >
        Nakręcam zegar…
      </p>
    );
  } else {
    const { before, mark, after } = splitHighlight(shown.text, shown.start, shown.end);
    const size = SIZE_CLASS[quoteSizeClass(shown.text.length)];
    body = (
      <figure
        className={
          "mx-auto w-full max-w-4xl transition-opacity ease-in-out motion-reduce:transition-none " +
          (visible ? "opacity-100" : "opacity-0")
        }
        style={{ transitionDuration: `${FADE_MS}ms` }}
        aria-live="polite"
      >
        <blockquote
          className={size + " text-balance font-medium tracking-[-0.01em]"}
          style={{ fontFamily: SERIF_DISPLAY, fontVariationSettings: "'opsz' 72" }}
        >
          {shown.partial && <span className="text-[hsl(var(--zl-muted))]">… </span>}„{before}
          <mark className="rounded-none bg-transparent font-semibold text-[hsl(var(--zl-accent))] underline decoration-[hsl(var(--zl-accent)/0.35)] decoration-1 underline-offset-[0.2em]">
            {mark}
          </mark>
          {after}”{shown.partial && <span className="text-[hsl(var(--zl-muted))]"> …</span>}
        </blockquote>
        <figcaption className="mt-6 sm:mt-8" style={{ fontFamily: SERIF_TEXT }}>
          <div className="text-lg sm:text-xl">
            — {shown.author},{" "}
            <a
              href={shown.url}
              target="_blank"
              rel="noopener noreferrer"
              className="italic underline-offset-4 hover:underline"
            >
              {shown.title}
            </a>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[hsl(var(--zl-muted))]">
            <span>
              {licenseLabel(shown.license)} · tekst:{" "}
              <a
                href="https://wolnelektury.pl"
                target="_blank"
                rel="noopener noreferrer"
                className="underline-offset-4 hover:underline"
              >
                Wolne Lektury
              </a>
            </span>
            {!shown.exact && <span>· najbliższy cytat: {shown.quoteKey}</span>}
            {shown.ambiguous && (
              <span
                className="cursor-help"
                title="Z tekstu nie wynika, czy to rano, czy wieczorem — ten cytat pasuje do obu godzin na tarczy."
              >
                · pora dnia niepewna
              </span>
            )}
          </div>
        </figcaption>
      </figure>
    );
  }

  return (
    <div
      style={{
        ...palette,
        background: "radial-gradient(120% 90% at 50% 35%, hsl(var(--zl-bg-hi)), hsl(var(--zl-bg)) 70%)",
        backgroundColor: "hsl(var(--zl-bg))",
        colorScheme: "dark",
      }}
      className={"min-h-[100dvh] text-[hsl(var(--zl-ink))] " + (hideChrome ? "cursor-none" : "")}
    >
      <section className="flex min-h-[100dvh] flex-col px-4 py-4 sm:px-8 sm:py-6">
        {/* gorny pasek */}
        <header className={"flex items-center justify-between gap-2 " + chromeClass}>
          <h1 className="sr-only">Zegar literacki</h1>
          <Link
            to="/"
            aria-label="Wszystkie projekty"
            title="Wszystkie projekty"
            className="inline-flex h-10 w-10 items-center justify-center rounded-sm border border-[hsl(var(--zl-line))] text-[hsl(var(--zl-muted))] hover:text-[hsl(var(--zl-ink))]"
          >
            <Home className="h-4 w-4" aria-hidden />
          </Link>
          <div className="flex flex-wrap justify-end gap-2">
            <ControlButton
              onClick={nextQuote}
              label="inny cytat"
              icon={Shuffle}
              disabled={!shown || shown.count < 2}
              title={
                shown && shown.count > 1
                  ? `inny cytat (${shown.index + 1} z ${shown.count})`
                  : "dla tej minuty jest tylko jeden cytat"
              }
            />
            <ControlButton
              onClick={toggleFullscreen}
              label={isFullscreen ? "zamknij pełny ekran" : "pełny ekran"}
              icon={isFullscreen ? Minimize : Maximize}
              disabled={!fsSupported}
              title={fsSupported ? undefined : "pełny ekran niedostępny w tej przeglądarce"}
            />
            <ControlButton
              onClick={toggleKiosk}
              label="tryb kiosku"
              icon={MonitorPlay}
              pressed={kiosk}
              title={kiosk ? "wyłącz tryb kiosku (Esc)" : "tryb kiosku: kontrolki znikają po 5 s bez ruchu"}
            />
          </div>
        </header>

        <div className="flex flex-1 items-center py-8 sm:py-12">{body}</div>

        {/* dolny pasek: zegar w rogu + podglad innej minuty */}
        <div className="flex flex-col-reverse gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div
            className="tabular-nums leading-none"
            style={{ fontFamily: SERIF_DISPLAY }}
            aria-label={preview === null ? `Jest ${activeKey}` : `Podgląd: ${activeKey}`}
          >
            <span className="text-4xl text-[hsl(var(--zl-ink)/0.85)] sm:text-5xl">{activeKey}</span>
            {preview !== null && (
              <span className="ml-3 align-middle text-xs uppercase tracking-[0.2em] text-[hsl(var(--zl-accent))]">
                podgląd
              </span>
            )}
          </div>

          {!kiosk && data && (
            <div className={"w-full sm:max-w-md " + chromeClass}>
              <label htmlFor="zl-scrub" className="mb-1 block text-xs tracking-wide text-[hsl(var(--zl-muted))]">
                podejrzyj inną godzinę
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => stepPreview(-1)}
                  aria-label="minuta wcześniej"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-[hsl(var(--zl-line))] text-[hsl(var(--zl-muted))] hover:text-[hsl(var(--zl-ink))]"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden />
                </button>
                <input
                  id="zl-scrub"
                  type="range"
                  min={0}
                  max={MINUTES_PER_DAY - 1}
                  step={1}
                  value={activeMinute}
                  onChange={(e) => setPreview(Number(e.target.value))}
                  aria-valuetext={activeKey}
                  className="h-10 min-w-0 flex-1 cursor-pointer accent-[hsl(var(--zl-accent))]"
                />
                <button
                  type="button"
                  onClick={() => stepPreview(1)}
                  aria-label="minuta później"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-sm border border-[hsl(var(--zl-line))] text-[hsl(var(--zl-muted))] hover:text-[hsl(var(--zl-ink))]"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  disabled={preview === null}
                  className="h-10 shrink-0 rounded-sm border border-[hsl(var(--zl-line))] px-3 text-sm text-[hsl(var(--zl-muted))] hover:text-[hsl(var(--zl-ink))] disabled:opacity-40"
                >
                  teraz
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {!kiosk && (
        <footer
          className="mx-auto max-w-3xl space-y-3 border-t border-[hsl(var(--zl-line))] px-4 pb-10 pt-6 text-sm leading-relaxed text-[hsl(var(--zl-muted))] sm:px-8"
          style={{ fontFamily: SERIF_TEXT }}
        >
          <p>
            Zegar co minutę pokazuje fragment polskiej prozy (albo polskiego przekładu), w którym pada właśnie ta
            godzina — cytaty wyłowił automatycznie regułowy ekstraktor z ok. tysiąca książek z{" "}
            <a
              href="https://wolnelektury.pl"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[hsl(var(--zl-ink))] underline underline-offset-4"
            >
              Wolnych Lektur (wolnelektury.pl)
            </a>
            . Pokazujemy przede wszystkim cytaty, w których z kontekstu wynika pora dnia; tam, gdzie takich brak,
            trafia cytat pasujący i rano, i wieczorem, oznaczony jako „pora dnia niepewna”.
          </p>
          {cov && (
            <p>
              Cytaty pokrywają ok. {Math.round(cov.percent)}% minut doby ({cov.minutes} z {MINUTES_PER_DAY}, w tym{" "}
              {cov.resolved} z pewną porą dnia); dla pozostałych pokazujemy najbliższy wcześniejszy. Licencja jest
              podana przy każdym cytacie.
            </p>
          )}
        </footer>
      )}
    </div>
  );
};

export default LiteraryClock;
