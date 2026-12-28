"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Pause, Settings as SettingsIcon, ShieldCheck } from "lucide-react";
import { SiteHomeButton } from "@/components/SiteHomeButton";
import { SiteControls } from "@/components/SiteControls";
import { PageFooter } from "@/components/PageFooter";
import { useProjectPageTitle } from "@/hooks/use-page-title";
import { KwarantannaClient, type Phase, type Settings } from "@/lib/kwarantanna/client";
import type { HudSnapshot } from "@/lib/kwarantanna/engine";
import type { RunStats, WeaponId } from "@/lib/kwarantanna/types";
import { WEAPONS } from "@/lib/kwarantanna/upgrades";

const SETTINGS_KEY = "pmc-kwarantanna-settings";
const RECORDS_KEY = "pmc-kwarantanna-records";

interface Records {
  bestTime: number;
  bestKills: number;
  bestLevel: number;
  wins: number;
}

const DEFAULT_SETTINGS: Settings = { volume: 0.6, shake: true, damageNumbers: true, reducedMotion: false };
const CARD_KEYS: Record<string, number> = { Digit1: 0, Digit2: 1, Digit3: 2, Numpad1: 0, Numpad2: 1, Numpad3: 2 };
const EMPTY_RECORDS: Records = { bestTime: 0, bestKills: 0, bestLevel: 0, wins: 0 };

// localStorage potrafi rzucic wyjatkiem (tryb prywatny, zablokowane cookies) -
// gra ma wtedy dzialac normalnie, tylko bez zapamietywania
function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...(JSON.parse(raw) as Partial<T>) } : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // brak dostepu do pamieci przegladarki - pomijamy zapis
  }
}

const fmtTime = (s: number) => {
  const t = Math.max(0, Math.floor(s));
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

// przycisk zostaje w fokusie po kliknieciu, a wtedy spacja (zryw) "klikalaby" go ponownie
const blurActive = () => (document.activeElement as HTMLElement | null)?.blur?.();

const detectTouch = () =>
  typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

// ------------------------------------------------------------ elementy w stylu XP

const XpWindow = ({
  title,
  children,
  className = "",
  onClose,
}: {
  title: string;
  children: ReactNode;
  className?: string;
  onClose?: () => void;
}) => (
  <div
    role="dialog"
    aria-label={title}
    className={`rounded-t-[8px] border border-[#0831d9] bg-[#ece9d8] text-[#111] shadow-[0_8px_32px_rgba(0,0,0,0.45)] ${className}`}
    style={{ fontFamily: "Tahoma, 'Segoe UI', Verdana, sans-serif" }}
  >
    <div
      className="flex items-center justify-between gap-2 rounded-t-[7px] px-2 py-1 text-white text-sm font-bold select-none"
      style={{
        background:
          "linear-gradient(180deg,#0997ff 0%,#0053ee 8%,#0050ee 40%,#0066ff 88%,#0066ff 93%,#005bff 95%,#003dd7 96%,#003dd7 100%)",
        textShadow: "1px 1px 0 rgba(0,0,0,0.45)",
      }}
    >
      <span className="flex items-center gap-1.5 truncate">
        <span aria-hidden className="inline-block w-3.5 h-3.5 rounded-sm bg-gradient-to-br from-emerald-300 to-emerald-600 border border-white/60" />
        {title}
      </span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Zamknij"
          className="w-5 h-5 shrink-0 rounded-[3px] border border-white/70 bg-gradient-to-b from-[#e97a5c] to-[#c7381b] text-white text-xs leading-none font-bold"
        >
          ×
        </button>
      )}
    </div>
    <div className="p-3 sm:p-4">{children}</div>
  </div>
);

const XpButton = ({
  children,
  onClick,
  primary = false,
  className = "",
}: {
  children: ReactNode;
  onClick: () => void;
  primary?: boolean;
  className?: string;
}) => (
  <button
    type="button"
    onClick={() => {
      blurActive();
      onClick();
    }}
    className={`min-w-[96px] px-4 py-1.5 rounded-[3px] border text-sm text-[#111] bg-gradient-to-b from-white to-[#e3e0d0] hover:from-[#fffbe8] hover:to-[#f2d98a] transition-colors ${
      primary ? "border-[#003c74] font-bold ring-1 ring-[#7aa7e8]" : "border-[#7a8aa6]"
    } ${className}`}
  >
    {children}
  </button>
);

const XpProgress = ({ value, color = "#3ac53a", blocks = true }: { value: number; color?: string; blocks?: boolean }) => (
  <div className="h-full w-full rounded-[3px] border border-[#5a6b8c] bg-white/90 p-[1px] overflow-hidden">
    <div
      className="h-full rounded-[2px] transition-[width] duration-100"
      style={{
        width: `${Math.max(0, Math.min(1, value)) * 100}%`,
        background: blocks
          ? `repeating-linear-gradient(90deg, ${color} 0 7px, transparent 7px 9px)`
          : color,
      }}
    />
  </div>
);

const SettingsPanel = ({ settings, onChange }: { settings: Settings; onChange: (s: Settings) => void }) => (
  <fieldset className="border border-[#b8b5a5] rounded-[3px] px-3 pb-3 pt-1 text-sm space-y-2">
    <legend className="px-1 text-[#0b3d91]">Ustawienia</legend>
    <label className="flex items-center gap-3">
      <span className="w-28 shrink-0">Głośność</span>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(settings.volume * 100)}
        onChange={(e) => onChange({ ...settings, volume: Number(e.target.value) / 100 })}
        className="flex-1 accent-[#0053ee]"
        aria-label="Głośność"
      />
      <span className="w-9 text-right tabular-nums">{Math.round(settings.volume * 100)}%</span>
    </label>
    {(
      [
        ["shake", "Wstrząsy ekranu"],
        ["damageNumbers", "Liczby obrażeń"],
        ["reducedMotion", "Ograniczony ruch (mniej błysków i cząsteczek)"],
      ] as const
    ).map(([key, label]) => (
      <label key={key} className="flex items-center gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={settings[key]}
          onChange={(e) => onChange({ ...settings, [key]: e.target.checked })}
          className="w-4 h-4 accent-[#0053ee]"
        />
        {label}
      </label>
    ))}
  </fieldset>
);

const StatsTable = ({ stats }: { stats: RunStats }) => {
  const dmg = (Object.entries(stats.damage) as [WeaponId, number][]).sort((a, b) => b[1] - a[1]);
  const top = dmg[0]?.[1] ?? 1;
  return (
    <div className="space-y-3 text-sm">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1">
        <span>Czas: <b>{fmtTime(stats.time)}</b></span>
        <span>Usunięte: <b>{stats.kills}</b></span>
        <span>Poziom: <b>{stats.level}</b></span>
        <span>Najdłuższe combo: <b>{stats.maxCombo}</b></span>
        <span>Zebrane bity: <b>{stats.bits}</b></span>
        <span>Bossowie: <b>{stats.bossesKilled}</b></span>
      </div>
      {dmg.length > 0 && (
        <div>
          <div className="text-xs uppercase tracking-wide opacity-70 mb-1">Obrażenia według modułu</div>
          <div className="space-y-1">
            {dmg.map(([id, v]) => (
              <div key={id} className="flex items-center gap-2">
                <span className="w-6 text-center" style={{ color: WEAPONS[id].color }} aria-hidden>
                  {WEAPONS[id].glyph}
                </span>
                <span className="w-36 sm:w-44 truncate">{WEAPONS[id].name}</span>
                <div className="flex-1 h-3">
                  <XpProgress value={v / top} color={WEAPONS[id].color} blocks={false} />
                </div>
                <span className="w-16 text-right tabular-nums">{v.toLocaleString("pl-PL")}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

// ------------------------------------------------------------ strona

const Kwarantanna = () => {
  useProjectPageTitle("kwarantanna");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const clientRef = useRef<KwarantannaClient | null>(null);

  const [phase, setPhase] = useState<Phase>("menu");
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [stats, setStats] = useState<RunStats | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [records, setRecords] = useState<Records>(EMPTY_RECORDS);
  const [newRecord, setNewRecord] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [isTouch, setIsTouch] = useState(false);
  const [cardsArmed, setCardsArmed] = useState(false);
  // numer kolejnego zestawu kart: przy kilku zaleglych awansach faza zostaje
  // "levelup", a poziom w HUD juz sie nie zmienia - bez tego licznika karty
  // nastepnego zestawu bylyby od razu aktywne i szybki dwuklik wybieral dwie
  const [offerSeq, setOfferSeq] = useState(0);
  // ref, bo drugi klik moze przyjsc, zanim React zdazy przerenderowac disabled
  const armedRef = useRef(false);
  const settingsRef = useRef(settings);
  const recordsRef = useRef(records);

  useEffect(() => {
    const s = loadJson(SETTINGS_KEY, DEFAULT_SETTINGS);
    setSettings(s);
    settingsRef.current = s;
    const r = loadJson(RECORDS_KEY, EMPTY_RECORDS);
    setRecords(r);
    recordsRef.current = r;
    setIsTouch(detectTouch());
  }, []);

  const handlePhase = useCallback((p: Phase, s: RunStats | null) => {
    setPhase(p);
    if (p === "levelup") setOfferSeq((n) => n + 1);
    if (!s) return;
    setStats(s);
    // rekordy przez ref, nie przez updater setState - updater musi byc czysty
    // (StrictMode wywoluje go dwa razy), a tu zapisujemy do localStorage
    const r = recordsRef.current;
    const next: Records = {
      bestTime: Math.max(r.bestTime, s.time),
      bestKills: Math.max(r.bestKills, s.kills),
      bestLevel: Math.max(r.bestLevel, s.level),
      wins: r.wins + (p === "victory" ? 1 : 0),
    };
    recordsRef.current = next;
    setRecords(next);
    setNewRecord(s.time > r.bestTime || s.kills > r.bestKills);
    saveJson(RECORDS_KEY, next);
  }, []);

  // silnik zyje poza Reactem; tworzymy go raz i sprzatamy przy odmontowaniu
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const client = new KwarantannaClient(canvas, wrap, { onHud: setHud, onPhase: handlePhase }, settingsRef.current);
    clientRef.current = client;
    return () => {
      client.dispose();
      clientRef.current = null;
    };
  }, [handlePhase]);

  const updateSettings = useCallback((s: Settings) => {
    setSettings(s);
    settingsRef.current = s;
    clientRef.current?.setSettings(s);
    saveJson(SETTINGS_KEY, s);
  }, []);

  // karty awansu aktywne dopiero po chwili - zeby klikniecie/klawisz z rozgrywki
  // nie wybral karty, ktorej gracz nawet nie zdazyl przeczytac
  useEffect(() => {
    armedRef.current = false;
    setCardsArmed(false);
    if (phase !== "levelup") return;
    const t = setTimeout(() => {
      armedRef.current = true;
      setCardsArmed(true);
    }, 350);
    return () => clearTimeout(t);
  }, [phase, offerSeq]);

  const pickCard = useCallback((i: number) => {
    // klawisz 3 przy dwoch kartach nie moze rozbroic dialogu na stale
    if (!armedRef.current || !clientRef.current?.game.offers[i]) return;
    armedRef.current = false;
    setCardsArmed(false);
    blurActive();
    clientRef.current?.choose(i);
  }, []);

  const offers = phase === "levelup" ? clientRef.current?.game.offers ?? [] : [];

  // skroty klawiszowe dla dialogow
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const c = clientRef.current;
      if (!c) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (phase === "levelup") {
        const n = CARD_KEYS[e.code];
        if (n !== undefined) {
          e.preventDefault();
          pickCard(n);
        }
      } else if ((phase === "menu" || phase === "dead") && e.code === "Enter") {
        e.preventDefault();
        blurActive();
        c.start();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, pickCard]);

  const start = () => {
    setStats(null);
    setNewRecord(false);
    setShowSettings(false);
    clientRef.current?.start();
  };

  const hpFrac = hud ? hud.hp / hud.maxHp : 1;
  const showDash = isTouch || !!clientRef.current?.touchUsed;

  return (
    <div className="min-h-screen bg-background text-foreground p-4 pt-16 sm:pt-4">
      <SiteHomeButton />
      <SiteControls />

      <div className="container mx-auto max-w-5xl px-0">
        <header className="text-center mb-3">
          <h1 className="text-3xl sm:text-4xl font-bold">Kwarantanna</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Jesteś ostatnim działającym antywirusem. Przetrwaj 15 minut, aż system zostanie wyczyszczony.
          </p>
        </header>

        {/* okno gry w stylu XP */}
        <div className="rounded-t-[8px] border border-[#0831d9] shadow-xl overflow-hidden bg-[#0b1f4a]">
          <div
            className="flex items-center justify-between px-2 py-1 text-white text-xs sm:text-sm font-bold select-none"
            style={{
              background: "linear-gradient(180deg,#0997ff 0%,#0053ee 8%,#0050ee 40%,#0066ff 88%,#003dd7 100%)",
              textShadow: "1px 1px 0 rgba(0,0,0,0.45)",
            }}
          >
            <span className="truncate">Kwarantanna — ochrona w czasie rzeczywistym</span>
            <span className="flex gap-1" aria-hidden>
              <span className="w-4 h-4 rounded-[2px] border border-white/60 bg-[#2a6cf0]" />
              <span className="w-4 h-4 rounded-[2px] border border-white/60 bg-[#2a6cf0]" />
              <span className="w-4 h-4 rounded-[2px] border border-white/60 bg-[#d6461e]" />
            </span>
          </div>

          <div
            ref={wrapRef}
            className={`relative w-full h-[72svh] min-h-[420px] sm:h-auto sm:aspect-video sm:min-h-[460px] overflow-hidden select-none ${
              phase === "playing" ? "touch-none" : ""
            }`}
          >
            <canvas ref={canvasRef} className="absolute inset-0 block w-full h-full" />

            {/* HUD */}
            {hud && phase !== "menu" && (
              <div className="pointer-events-none absolute inset-0 text-white" style={{ fontFamily: "Tahoma, Verdana, sans-serif" }}>
                <div className="absolute top-0 inset-x-0 h-2.5">
                  <XpProgress value={hud.xp / hud.xpNext} color="#4ade80" />
                </div>
                <div className="absolute top-4 left-2 right-2 flex items-start justify-between gap-2">
                  <div className="w-[38%] max-w-[240px] space-y-1">
                    <div className="h-4 relative">
                      <XpProgress value={hpFrac} color={hpFrac < 0.3 ? "#ef4444" : "#22c55e"} blocks={false} />
                      <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-[#111]">
                        {Math.ceil(hud.hp)} / {hud.maxHp}
                      </span>
                    </div>
                    <div className="text-xs font-bold drop-shadow-[1px_1px_0_rgba(0,0,0,0.8)]">
                      Poz. {hud.level}
                      {hud.endless && <span className="ml-2 text-amber-300">∞ bez końca</span>}
                    </div>
                  </div>
                  <div className="text-center">
                    <div className="text-xl sm:text-2xl font-bold tabular-nums drop-shadow-[2px_2px_0_rgba(0,0,0,0.7)]">
                      {fmtTime(hud.time)}
                    </div>
                    {hud.boss && (
                      <div className="mt-1 w-[min(46vw,320px)]">
                        <div className="text-[11px] font-bold text-red-200 drop-shadow-[1px_1px_0_rgba(0,0,0,0.9)]">⚠ {hud.boss.name}</div>
                        <div className="h-3">
                          <XpProgress value={hud.boss.hp / hud.boss.maxHp} color="#dc2626" blocks={false} />
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="w-[38%] max-w-[240px] flex flex-col items-end gap-1">
                    <button
                      type="button"
                      aria-label="Pauza"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => {
                        blurActive();
                        clientRef.current?.togglePause();
                      }}
                      className="pointer-events-auto w-8 h-8 flex items-center justify-center rounded-[3px] border border-white/70 bg-[#0053ee]/80 text-white"
                    >
                      <Pause className="w-4 h-4" />
                    </button>
                    <div className="text-xs font-bold tabular-nums drop-shadow-[1px_1px_0_rgba(0,0,0,0.8)]">
                      Usunięte: {hud.kills}
                    </div>
                    {hud.combo >= 10 && (
                      <div className="text-sm font-bold text-amber-300 tabular-nums drop-shadow-[1px_1px_0_rgba(0,0,0,0.8)]">
                        combo ×{hud.combo}
                      </div>
                    )}
                  </div>
                </div>

                {/* moduly i ulepszenia */}
                <div className="absolute bottom-2 left-2 flex flex-col gap-1 max-w-[70%]">
                  <div className="flex flex-wrap gap-1">
                    {hud.weapons.map((w) => (
                      <div
                        key={w.id}
                        title={`${w.name} (poz. ${w.level})`}
                        className={`w-8 h-9 rounded-[3px] bg-[#0b1f4a]/80 border flex flex-col items-center justify-between py-0.5 ${
                          w.evolved ? "border-amber-300" : "border-white/40"
                        }`}
                      >
                        <span className="text-sm leading-none" style={{ color: w.color }}>{w.glyph}</span>
                        <span className="flex gap-[1px]">
                          {Array.from({ length: w.evolved ? 1 : 5 }, (_, i) => (
                            <span
                              key={i}
                              className={`w-1 h-1 rounded-full ${w.evolved ? "bg-amber-300 w-4" : i < w.level ? "bg-white" : "bg-white/25"}`}
                            />
                          ))}
                        </span>
                      </div>
                    ))}
                  </div>
                  {hud.passives.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {hud.passives.map((p) => (
                        <div
                          key={p.id}
                          title={`${p.name} (poz. ${p.level})`}
                          className="w-6 h-6 rounded-[3px] bg-[#0b1f4a]/70 border border-white/25 flex items-center justify-center text-[11px] relative"
                          style={{ color: p.color }}
                        >
                          {p.glyph}
                          <span className="absolute -bottom-1 -right-1 text-[8px] text-white bg-black/70 rounded px-[2px]">{p.level}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* baner fali / bossa */}
                {hud.banner && phase === "playing" && (
                  <div key={hud.bannerKey} className="absolute inset-x-0 top-[28%] flex justify-center zone-flash-banner">
                    <div className="px-4 py-1.5 rounded-[3px] bg-[#0b1f4a]/80 border border-white/40 text-lg sm:text-2xl font-bold tracking-wide">
                      {hud.banner}
                    </div>
                  </div>
                )}

                {showDash && phase === "playing" && (
                  <button
                    type="button"
                    aria-label="Zryw"
                    onPointerDown={(e) => {
                      // zatrzymujemy, zeby tapniecie przycisku nie startowalo drazka
                      e.stopPropagation();
                      clientRef.current?.dash();
                    }}
                    className="pointer-events-auto absolute bottom-4 right-4 w-16 h-16 rounded-full border-2 border-white/80 text-white text-xs font-bold"
                    style={{
                      background: `conic-gradient(#38bdf8 ${hud.dashReady * 360}deg, rgba(11,31,74,0.75) 0deg)`,
                    }}
                  >
                    ZRYW
                  </button>
                )}
              </div>
            )}

            {/* menu glowne */}
            {phase === "menu" && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/35 p-3 overflow-y-auto">
                <XpWindow title="Centrum ochrony — Kwarantanna" className="w-full max-w-lg">
                  <div className="space-y-3 text-sm">
                    <div className="flex gap-3 items-start">
                      <ShieldCheck aria-hidden className="w-10 h-10 shrink-0 text-[#0053ee]" />
                      <p>
                        Pulpit jest pod ostrzałem: wirusy, robaki, trojany i natrętne reklamy. Twoje moduły
                        ochrony strzelają same — Ty tylko unikasz, zbierasz <b>bity</b> i wybierasz aktualizacje.
                        Wytrzymaj <b>15 minut</b>, a system zostanie wyczyszczony.
                      </p>
                    </div>
                    <div className="rounded-[3px] border border-[#b8b5a5] bg-white/70 p-2 text-xs space-y-0.5">
                      {isTouch ? (
                        <>
                          <div><b>Ruch:</b> przeciągnij palcem po lewej połowie ekranu</div>
                          <div><b>Zryw:</b> przycisk ZRYW, tapnięcie prawej połowy albo dwuklik</div>
                        </>
                      ) : (
                        <>
                          <div><b>Ruch:</b> W A S D lub strzałki · <b>Zryw:</b> spacja · <b>Pauza:</b> P / Esc</div>
                          <div><b>Karty aktualizacji:</b> klawisze 1 / 2 / 3</div>
                        </>
                      )}
                    </div>
                    {(records.bestTime > 0 || records.wins > 0) && (
                      <div className="text-xs">
                        Rekordy: najdłużej <b>{fmtTime(records.bestTime)}</b> · najwięcej usuniętych{" "}
                        <b>{records.bestKills}</b> · najwyższy poziom <b>{records.bestLevel}</b>
                        {records.wins > 0 && <> · wyczyszczenia systemu <b>{records.wins}</b></>}
                      </div>
                    )}
                    {showSettings && <SettingsPanel settings={settings} onChange={updateSettings} />}
                    <div className="flex flex-wrap justify-end gap-2 pt-1">
                      <XpButton onClick={() => setShowSettings((v) => !v)}>
                        <span className="inline-flex items-center gap-1">
                          <SettingsIcon className="w-3.5 h-3.5" /> Ustawienia
                        </span>
                      </XpButton>
                      <XpButton primary onClick={start}>Rozpocznij skanowanie</XpButton>
                    </div>
                  </div>
                </XpWindow>
              </div>
            )}

            {/* pauza */}
            {phase === "paused" && hud && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/45 p-3 overflow-y-auto">
                <XpWindow title="Skanowanie wstrzymane" className="w-full max-w-md" onClose={() => clientRef.current?.resume()}>
                  <div className="space-y-3 text-sm">
                    <p>
                      Czas <b>{fmtTime(hud.time)}</b> · poziom <b>{hud.level}</b> · usunięte <b>{hud.kills}</b>
                    </p>
                    <SettingsPanel settings={settings} onChange={updateSettings} />
                    <div className="flex flex-wrap justify-end gap-2">
                      <XpButton onClick={() => clientRef.current?.toMenu()}>Zakończ</XpButton>
                      <XpButton primary onClick={() => clientRef.current?.resume()}>Wznów</XpButton>
                    </div>
                  </div>
                </XpWindow>
              </div>
            )}

            {/* awans - karty aktualizacji */}
            {phase === "levelup" && hud && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/40 p-3 overflow-y-auto">
                <XpWindow title={`Dostępna aktualizacja ochrony — poziom ${hud.level}`} className="w-full max-w-lg">
                  <p className="text-sm mb-2">Wybierz jedną aktualizację do zainstalowania:</p>
                  <div className="space-y-2">
                    {offers.map((o, i) => (
                      <button
                        key={`${o.id}-${i}`}
                        type="button"
                        disabled={!cardsArmed}
                        onClick={() => pickCard(i)}
                        className={`w-full text-left flex items-center gap-3 rounded-[3px] border p-2 bg-white hover:bg-[#fff7d6] hover:border-[#e5a01a] transition-colors disabled:opacity-70 ${
                          o.kind === "evo" ? "border-amber-500 ring-2 ring-amber-300" : "border-[#7a8aa6]"
                        }`}
                      >
                        <span
                          aria-hidden
                          className="w-11 h-11 shrink-0 rounded-[3px] flex items-center justify-center text-2xl bg-[#0b1f4a]"
                          style={{ color: o.color }}
                        >
                          {o.glyph}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="flex items-center gap-2 flex-wrap">
                            <b className="text-[#0b3d91]">{o.title}</b>
                            {o.kind === "evo" ? (
                              <span className="text-[10px] font-bold px-1.5 rounded bg-amber-400 text-black">EWOLUCJA</span>
                            ) : o.isNew ? (
                              <span className="text-[10px] font-bold px-1.5 rounded bg-emerald-600 text-white">NOWOŚĆ</span>
                            ) : o.kind !== "bonus" ? (
                              <span className="text-[10px] px-1.5 rounded bg-[#dbe6fb] text-[#0b3d91]">poz. {o.level}</span>
                            ) : null}
                            {o.kind === "passive" && <span className="text-[10px] opacity-60">pasywne</span>}
                          </span>
                          <span className="block text-xs text-[#333] mt-0.5">{o.desc}</span>
                        </span>
                        {!isTouch && <span className="text-xs text-[#666] shrink-0">[{i + 1}]</span>}
                      </button>
                    ))}
                  </div>
                </XpWindow>
              </div>
            )}

            {/* zwyciestwo */}
            {phase === "victory" && stats && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/40 p-3 overflow-y-auto">
                <XpWindow title="Skanowanie zakończone" className="w-full max-w-lg">
                  <div className="space-y-3">
                    <div className="flex items-center gap-3">
                      <span aria-hidden className="w-10 h-10 shrink-0 rounded-full bg-emerald-600 text-white flex items-center justify-center text-2xl">✓</span>
                      <div>
                        <div className="font-bold text-[#0b3d91]">Nie znaleziono zagrożeń.</div>
                        <div className="text-sm">System został wyczyszczony. Możesz zostać na straży w trybie bez końca.</div>
                      </div>
                    </div>
                    <StatsTable stats={stats} />
                    <div className="flex flex-wrap justify-end gap-2">
                      <XpButton onClick={() => clientRef.current?.toMenu()}>Menu</XpButton>
                      <XpButton primary onClick={() => clientRef.current?.continueEndless()}>Tryb bez końca</XpButton>
                    </div>
                  </div>
                </XpWindow>
              </div>
            )}

            {/* przegrana - niebieski ekran */}
            {phase === "dead" && stats && (
              <div
                className="absolute inset-0 overflow-y-auto bg-[#0a28a8] text-white p-4 sm:p-8 text-[12px] sm:text-sm leading-relaxed"
                style={{ fontFamily: "'Lucida Console', Consolas, 'Courier New', monospace" }}
              >
                <p>Wykryto problem i proces ochrony został zatrzymany, aby zapobiec dalszemu rozprzestrzenianiu się infekcji.</p>
                <p className="mt-3 font-bold">KWARANTANNA_NARUSZONA</p>
                <p className="mt-3">
                  Jeśli ten ekran widzisz po raz pierwszy, uruchom skanowanie ponownie. Jeśli pojawi się znowu, wykonaj następujące kroki:
                </p>
                <p className="mt-2">
                  * zainstaluj więcej łatek, zanim zrobi się tłoczno,<br />
                  * nie stój w miejscu — robaki tylko na to czekają,<br />
                  * nie klikaj w okienka „WYGRANA!”.
                </p>
                <p className="mt-3">Informacje techniczne:</p>
                <p className="mt-1">
                  *** STOP: 0x0000DEAD (czas {fmtTime(stats.time)}, poziom {stats.level}, usunięte {stats.kills}, combo {stats.maxCombo})
                </p>
                {Object.keys(stats.damage).length > 0 && (
                  <p className="mt-1">
                    ***{" "}
                    {(Object.entries(stats.damage) as [WeaponId, number][])
                      .sort((a, b) => b[1] - a[1])
                      .map(([id, v]) => `${WEAPONS[id].name.toUpperCase()}.SYS ${v.toLocaleString("pl-PL")}`)
                      .join(" · ")}
                  </p>
                )}
                {newRecord && <p className="mt-3 bg-white text-[#0a28a8] inline-block px-1 font-bold">NOWY REKORD ZAPISANY W PAMIĘCI</p>}
                <p className="mt-3">Zrzut pamięci fizycznej zakończony.</p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      blurActive();
                      start();
                    }}
                    className="px-3 py-1 border border-white bg-white text-[#0a28a8] font-bold"
                  >
                    Uruchom ponownie {isTouch ? "" : "[Enter]"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      blurActive();
                      clientRef.current?.toMenu();
                    }}
                    className="px-3 py-1 border border-white text-white"
                  >
                    Menu główne
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <p className="text-xs text-muted-foreground mt-2 text-center">
          Wszystko jest rysowane i syntezowane na żywo w przeglądarce — bez grafik, bez plików dźwiękowych, bez sieci.
        </p>

        <PageFooter />
      </div>
    </div>
  );
};

export default Kwarantanna;
