"use client";

import { useId, useState } from "react";
import type { ElementType, ReactNode } from "react";
import {
  Check,
  Eraser,
  Info,
  Lightbulb,
  Minus,
  Palette,
  Plus,
  SplitSquareVertical,
  Timer,
  TriangleAlert,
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
  DIGIT_COLORS,
  DIVIDER_RANGES,
  FIRST_DIGIT_COLORS,
  LED_PRESETS,
  MULTIPLIER_COLORS,
  TOLERANCE_COLORS,
  astable555,
  colorInfo,
  decodeBands,
  designAstable555,
  dividerOutput,
  encodeValue,
  formatDecimal,
  formatPercent,
  formatSi,
  formatSiInput,
  formatWattage,
  isInSeries,
  ledResistor,
  monostable555,
  nearestStandard,
  parseSi,
  parseWithDefaultFactor,
  recommendWattage,
  solveOhm,
  suggestDivider,
  type BandColor,
  type BandCount,
  type ColorInfo,
  type ESeries,
  type LedOption,
  type OhmKey,
  type ResistorBands,
} from "@/lib/electronics-calc";
import { useProjectPageTitle } from "@/hooks/use-page-title";

type Tab = "paski" | "led" | "dzielnik" | "555" | "ohm";

const TABS: { id: Tab; label: string; icon: ElementType }[] = [
  { id: "paski", label: "Kod paskowy", icon: Palette },
  { id: "led", label: "Rezystor do LED", icon: Lightbulb },
  { id: "dzielnik", label: "Dzielnik napięcia", icon: SplitSquareVertical },
  { id: "555", label: "Timer 555", icon: Timer },
  { id: "ohm", label: "Prawo Ohma", icon: Zap },
];

// ---------------------------------------------------------------- wspolne klocki

const pillClass = (active: boolean) =>
  `inline-flex items-center gap-1.5 min-h-9 px-3 py-1.5 rounded-full text-sm border transition-colors ${
    active ? "bg-primary text-primary-foreground border-primary font-medium" : "border-input hover:bg-accent"
  }`;

function Pills<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { id: T; label: ReactNode }[];
  value: T | null;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          onClick={() => onChange(o.id)}
          aria-pressed={value === o.id}
          className={pillClass(value === o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

interface SiFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  unit: string;
  placeholder?: string;
  hint?: string;
  /** Pole wyliczone (prawo Ohma) - inny wyglad i zaznaczenie calosci przy wejsciu. */
  computed?: boolean;
  parse?: (text: string) => number | null;
  /** Jednostka do podgladu "= ...", gdy parse zwraca wartosc w innej skali niz pole (mA -> A). */
  displayUnit?: string;
}

// Jedno pole na wszystkie wielkosci: przyjmuje "4k7", "100n", "2,2M" i od razu
// pokazuje pod spodem, jak zostalo zrozumiane - przy przedrostkach m/M pomylka
// o 9 rzedow wielkosci jest zbyt latwa, zeby liczyc po cichu.
const SiField = ({ id, label, value, onChange, unit, placeholder, hint, computed, parse = parseSi, displayUnit }: SiFieldProps) => {
  const parsed = parse(value);
  const invalid = value.trim() !== "" && parsed === null;
  return (
    <div className="grid gap-1.5 content-start">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={computed ? (e) => e.target.select() : undefined}
          placeholder={placeholder}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={invalid}
          className={`pr-12 font-mono ${invalid ? "border-destructive focus-visible:ring-destructive" : ""} ${
            computed ? "bg-muted/60 font-semibold" : ""
          }`}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
          {unit}
        </span>
      </div>
      <p className="text-xs text-muted-foreground min-h-4">
        {invalid ? (
          <span className="text-destructive">Nie rozumiem — wpisz np. 4k7, 100n, 2,2M</span>
        ) : parsed !== null ? (
          <>
            {computed ? "obliczone: " : "= "}
            {formatSi(parsed, displayUnit ?? unit, 4)}
          </>
        ) : (
          hint
        )}
      </p>
    </div>
  );
};

const Stat = ({ label, value, sub, highlight }: { label: string; value: ReactNode; sub?: ReactNode; highlight?: boolean }) => (
  <div className={`p-3 rounded-lg border ${highlight ? "border-primary bg-primary/10" : "bg-muted/40"}`}>
    <div className="text-xs text-muted-foreground">{label}</div>
    <div className="text-lg font-mono tabular-nums break-words">{value}</div>
    {sub && <div className="text-xs text-muted-foreground mt-0.5">{sub}</div>}
  </div>
);

const Notice = ({ tone = "info", children }: { tone?: "info" | "warn"; children: ReactNode }) => {
  const Icon = tone === "warn" ? TriangleAlert : Info;
  return (
    <div
      className={`flex gap-2 p-3 rounded-lg border text-sm ${
        tone === "warn" ? "border-destructive/60 bg-destructive/10" : "bg-muted/40 text-muted-foreground"
      }`}
    >
      <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${tone === "warn" ? "text-destructive" : ""}`} />
      <div>{children}</div>
    </div>
  );
};

const Explain = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);

// Wymiarowka na wykresach SVG: kreska z "wasami" i podpisem.
const Dim = ({ x1, x2, y, label, below }: { x1: number; x2: number; y: number; label: ReactNode; below?: boolean }) => (
  <g>
    <path d={`M${x1} ${y} H${x2} M${x1} ${y - 4} V${y + 4} M${x2} ${y - 4} V${y + 4}`} className="stroke-muted-foreground" fill="none" />
    <text x={(x1 + x2) / 2} y={below ? y + 14 : y - 6} textAnchor="middle" className="fill-muted-foreground" fontSize="11">
      {label}
    </text>
  </g>
);

// ---------------------------------------------------------------- kod paskowy

const DEFAULT_BANDS: Record<BandCount, ResistorBands> = {
  4: { digits: ["yellow", "violet"], multiplier: "red", tolerance: "gold" },
  5: { digits: ["yellow", "violet", "black"], multiplier: "brown", tolerance: "brown" },
};

const multiplierText = (c: ColorInfo) => {
  const factor = 10 ** (c.exp ?? 0);
  return `×${factor >= 1 ? formatSi(factor) : formatDecimal(factor, 2)}`;
};

// Rysunek rezystora. Kolory korpusu i paskow sa celowo "prawdziwe", a nie z
// motywu: kod paskowy trzeba porownac z elementem trzymanym w reku.
const ResistorSvg = ({ bands, bandCount }: { bands: ResistorBands; bandCount: BandCount }) => {
  const uid = useId().replace(/:/g, "");
  const valueBands = [...bands.digits, bands.multiplier];
  const positions = bandCount === 4 ? [70, 106, 130] : [68, 102, 122, 142];
  const body = bandCount === 4 ? "#e2c58f" : "#8db6dc";
  const shape =
    "M62 14 h26 q6 0 10 4 h104 q4 -4 10 -4 h26 q12 0 12 13 v26 q0 13 -12 13 h-26 q-6 0 -10 -4 h-104 q-4 4 -10 4 h-26 q-12 0 -12 -13 v-26 q0 -13 12 -13 z";
  const names = [...valueBands, bands.tolerance].map((c) => colorInfo(c).name).join(", ");
  return (
    <svg viewBox="0 0 300 80" className="w-full max-w-md mx-auto block" role="img" aria-label={`Rezystor z paskami: ${names}`}>
      <defs>
        <clipPath id={`${uid}-body`}>
          <path d={shape} />
        </clipPath>
        <linearGradient id={`${uid}-shine`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.5" />
          <stop offset="0.4" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity="0.3" />
        </linearGradient>
      </defs>
      <rect x="0" y="37" width="300" height="6" rx="3" fill="#a9abae" />
      <g clipPath={`url(#${uid}-body)`}>
        <rect x="40" y="0" width="220" height="80" fill={body} />
        {valueBands.map((c, i) => (
          <rect key={i} x={positions[i]} y="0" width="12" height="80" fill={colorInfo(c).hex} />
        ))}
        <rect x="216" y="0" width="12" height="80" fill={colorInfo(bands.tolerance).hex} />
        <rect x="40" y="0" width="220" height="80" fill={`url(#${uid}-shine)`} />
      </g>
      <path d={shape} fill="none" stroke="#000" strokeOpacity="0.3" />
    </svg>
  );
};

const SwatchRow = ({
  label,
  detail,
  options,
  value,
  onPick,
  caption,
}: {
  label: string;
  detail: string;
  options: BandColor[];
  value: BandColor;
  onPick: (id: BandColor) => void;
  caption: (c: ColorInfo) => string;
}) => (
  <div className="grid gap-1.5">
    <div className="text-sm">
      <span className="font-medium">{label}</span> <span className="text-muted-foreground">— {detail}</span>
    </div>
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label}>
      {options.map((id) => {
        const c = colorInfo(id);
        const active = id === value;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={c.name}
            title={c.name}
            onClick={() => onPick(id)}
            className={`h-9 w-9 rounded-full border-2 border-muted-foreground/40 text-[11px] font-semibold transition-transform ${
              active ? "ring-2 ring-primary ring-offset-2 ring-offset-background scale-110" : "hover:scale-105"
            }`}
            style={{ backgroundColor: c.hex, color: c.ink }}
          >
            {caption(c)}
          </button>
        );
      })}
    </div>
  </div>
);

const ResistorTool = () => {
  const [bandCount, setBandCount] = useState<BandCount>(4);
  const [bands, setBands] = useState<ResistorBands>(DEFAULT_BANDS[4]);
  const [valueText, setValueText] = useState("4,7k");
  const [note, setNote] = useState<{ tone: "info" | "warn"; text: string } | null>(null);

  const decoded = decodeBands(bands);

  // Dwa kierunki, jedno zrodlo prawdy: paski. Klikniecie koloru nadpisuje pole
  // wartosci, a wpisanie wartosci przestawia paski - bez efektow, zeby nie bylo
  // petli aktualizacji.
  const pickBands = (next: ResistorBands) => {
    setBands(next);
    const d = decodeBands(next);
    setValueText(d ? formatSiInput(d.ohms) : "");
    setNote(null);
  };

  const typeValue = (text: string) => {
    setValueText(text);
    const ohms = parseSi(text);
    if (ohms === null) {
      setNote(null);
      return;
    }
    const enc = encodeValue(ohms, bandCount);
    if (enc.ok === false) {
      setNote({ tone: "warn", text: enc.error });
      return;
    }
    setBands({ ...bands, digits: enc.digits, multiplier: enc.multiplier });
    setNote(
      enc.exact
        ? null
        : {
            tone: "info",
            text: `Na ${bandCount} paskach mieszczą się ${bandCount === 4 ? "2 cyfry" : "3 cyfry"} — zaokrąglono do ${formatSi(enc.ohms, "Ω")}.`,
          },
    );
  };

  const switchCount = (count: BandCount) => {
    if (count === bandCount) return;
    setBandCount(count);
    // Tolerancja przestawia sie na typowa dla danego rodzaju: 4 paski to zwykle
    // weglowe ±5%, 5 paskow - metalizowane ±1%.
    const base = { ...DEFAULT_BANDS[count] };
    const enc = decoded ? encodeValue(decoded.ohms, count) : null;
    if (enc?.ok) {
      setBands({ ...base, digits: enc.digits, multiplier: enc.multiplier });
      setValueText(formatSiInput(enc.ohms));
      setNote(enc.exact ? null : { tone: "info", text: `Zaokrąglono do ${formatSi(enc.ohms, "Ω")}.` });
    } else {
      pickBands(base);
    }
  };

  const setDigit = (index: number, id: BandColor) => {
    const digits = [...bands.digits];
    digits[index] = id;
    pickBands({ ...bands, digits });
  };

  const series: ESeries[] = ["E12", "E24", "E96"];

  return (
    <div className="space-y-5">
      <Explain>
        Wybierz kolory pasków albo wpisz wartość — działa w obie strony. Czytaj od strony, przy której paski są
        ciaśniej; złoty lub srebrny pasek tolerancji jest zwykle odsunięty i na końcu.
      </Explain>

      <Pills
        label="Liczba pasków"
        value={String(bandCount) as "4" | "5"}
        onChange={(id) => switchCount(Number(id) as BandCount)}
        options={[
          { id: "4", label: "4 paski (±5%, ±10%)" },
          { id: "5", label: "5 pasków (±1% i dokładniejsze)" },
        ]}
      />

      <div className="rounded-lg border bg-muted/30 p-3">
        <ResistorSvg bands={bands} bandCount={bandCount} />
        <div className="text-center mt-2">
          <div className="text-2xl font-mono font-semibold tabular-nums">
            {decoded ? `${formatSi(decoded.ohms, "Ω", 4)} ±${formatDecimal(decoded.tolerance, 2)}%` : "—"}
          </div>
          {decoded && (
            <div className="text-xs text-muted-foreground">
              rzeczywista wartość: {formatSi(decoded.min, "Ω", 4)} – {formatSi(decoded.max, "Ω", 4)}
            </div>
          )}
        </div>
      </div>

      <SiField
        id="res-value"
        label="Wartość → paski"
        value={valueText}
        onChange={(t) => typeValue(t)}
        unit="Ω"
        placeholder="np. 4k7, 470R, 1M"
        hint="Przyjmuje 4k7, 4,7k, 470R, R47, 1M"
      />
      {note && <Notice tone={note.tone}>{note.text}</Notice>}

      <div className="grid gap-4">
        {bands.digits.map((c, i) => (
          <SwatchRow
            key={`d${i}`}
            label={`${i + 1}. cyfra`}
            detail={`${colorInfo(c).name} (${colorInfo(c).digit})`}
            options={i === 0 ? FIRST_DIGIT_COLORS : DIGIT_COLORS}
            value={c}
            onPick={(id) => setDigit(i, id)}
            caption={(ci) => String(ci.digit ?? "")}
          />
        ))}
        <SwatchRow
          label="Mnożnik"
          detail={`${colorInfo(bands.multiplier).name} (${multiplierText(colorInfo(bands.multiplier))})`}
          options={MULTIPLIER_COLORS}
          value={bands.multiplier}
          onPick={(id) => pickBands({ ...bands, multiplier: id })}
          caption={(ci) => (ci.exp !== null && ci.exp < 0 ? String(ci.exp).replace("-", "−") : String(ci.digit ?? ""))}
        />
        <SwatchRow
          label="Tolerancja"
          detail={`${colorInfo(bands.tolerance).name} (±${formatDecimal(colorInfo(bands.tolerance).tolerance ?? 0, 2)}%)`}
          options={TOLERANCE_COLORS}
          value={bands.tolerance}
          onPick={(id) => pickBands({ ...bands, tolerance: id })}
          caption={(ci) => formatDecimal(ci.tolerance ?? 0, 2)}
        />
      </div>

      {decoded && (
        <div className="space-y-2">
          <div className="text-sm font-medium">Szeregi wartości standardowych</div>
          <div className="grid gap-2 sm:grid-cols-3">
            {series.map((s) => {
              const nearest = nearestStandard(decoded.ohms, s)!;
              const dev = (nearest - decoded.ohms) / decoded.ohms;
              return (
                <div key={s} className="p-3 rounded-lg border bg-muted/40 text-sm">
                  <div className="text-xs text-muted-foreground">{s}</div>
                  {isInSeries(decoded.ohms, s) ? (
                    <div className="inline-flex items-center gap-1 font-medium">
                      <Check className="w-4 h-4 text-primary" /> jest w szeregu
                    </div>
                  ) : (
                    <div>
                      najbliżej <span className="font-mono">{formatSi(nearest, "Ω", 4)}</span>{" "}
                      <span className="text-muted-foreground">
                        ({dev > 0 ? "+" : ""}
                        {formatPercent(dev)})
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            E12 i E24 to typowe wartości rezystorów ±10% i ±5%, E96 — precyzyjnych ±1%. Jeśli wyszła wartość spoza
            szeregu, łatwo o pomyłkę w odczycie koloru.
          </p>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- rezystor do LED

const LedCard = ({ title, option, highlight }: { title: string; option: LedOption; highlight?: boolean }) => (
  <div className={`p-3 rounded-lg border space-y-1 ${highlight ? "border-primary bg-primary/10" : "bg-muted/40"}`}>
    <div className="text-xs text-muted-foreground">{title}</div>
    <div className="text-xl font-mono font-semibold tabular-nums">{formatSi(option.ohms, "Ω", 4)}</div>
    <div className="text-sm grid grid-cols-[auto_1fr] gap-x-3">
      <span className="text-muted-foreground">prąd</span>
      <span className="font-mono tabular-nums">{formatSi(option.currentA, "A")}</span>
      <span className="text-muted-foreground">moc strat</span>
      <span className="font-mono tabular-nums">{formatSi(option.powerW, "W")}</span>
      <span className="text-muted-foreground">rezystor</span>
      <span className="font-medium">{option.wattage === null ? "> 1 W — za dużo" : `min. ${formatWattage(option.wattage)}`}</span>
    </div>
  </div>
);

const LedTool = () => {
  const [supply, setSupply] = useState("5");
  const [vf, setVf] = useState("2");
  const [presetId, setPresetId] = useState<string | null>("red");
  const [current, setCurrent] = useState("20");
  const [count, setCount] = useState(1);

  const parseMa = (t: string) => parseWithDefaultFactor(t, 1e-3);
  const supplyV = parseSi(supply);
  const vfV = parseSi(vf);
  const currentA = parseMa(current);
  const ready = supplyV !== null && vfV !== null && currentA !== null;
  const result = ready ? ledResistor(supplyV, vfV, currentA, count) : null;

  return (
    <div className="space-y-5">
      <Explain>
        Rezystor ogranicza prąd diody: R = (U<sub>zas</sub> − n·V<sub>f</sub>) / I. Wynik zaokrąglamy w górę do
        wartości z szeregu — trochę mniejszy prąd jest niezauważalny dla oka, a dioda żyje dłużej.
      </Explain>

      <div className="grid gap-2">
        <Label>Kolor diody (typowe V<sub>f</sub>)</Label>
        <Pills
          label="Kolor diody"
          value={presetId}
          onChange={(id) => {
            const preset = LED_PRESETS.find((p) => p.id === id)!;
            setPresetId(id);
            setVf(formatDecimal(preset.vf));
          }}
          options={LED_PRESETS.map((p) => ({
            id: p.id,
            label: (
              <>
                <span
                  className="inline-block w-3 h-3 rounded-full border border-muted-foreground/40"
                  style={{ backgroundColor: p.hex }}
                  aria-hidden
                />
                {p.label} · {p.vf.toFixed(1).replace(".", ",")} V
              </>
            ),
          }))}
        />
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <SiField id="led-supply" label="Napięcie zasilania" value={supply} onChange={setSupply} unit="V" placeholder="5" />
        <SiField
          id="led-vf"
          label="Napięcie przewodzenia diody Vf"
          value={vf}
          onChange={(t) => {
            setVf(t);
            setPresetId(null);
          }}
          unit="V"
          placeholder="2"
          hint="Dokładne Vf jest w karcie katalogowej"
        />
        <SiField
          id="led-current"
          label="Prąd diody"
          value={current}
          onChange={setCurrent}
          unit="mA"
          placeholder="20"
          hint="Zwykła dioda 3/5 mm: 5–20 mA"
          parse={parseMa}
          displayUnit="A"
        />
        <div className="grid gap-1.5 content-start">
          <Label>Diody w szeregu</Label>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              className="h-10 w-10"
              onClick={() => setCount((n) => Math.max(1, n - 1))}
              disabled={count <= 1}
              aria-label="Mniej diod"
            >
              <Minus className="w-4 h-4" />
            </Button>
            <div className="h-10 min-w-12 px-3 flex items-center justify-center rounded-md border font-mono text-lg tabular-nums">
              {count}
            </div>
            <Button
              variant="outline"
              size="icon"
              className="h-10 w-10"
              onClick={() => setCount((n) => Math.min(20, n + 1))}
              disabled={count >= 20}
              aria-label="Więcej diod"
            >
              <Plus className="w-4 h-4" />
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Równolegle? Każda dioda dostaje własny rezystor.</p>
        </div>
      </div>

      {!ready && <Notice>Uzupełnij napięcie zasilania, V<sub>f</sub> i prąd.</Notice>}
      {result && result.ok === false && <Notice tone="warn">{result.error}</Notice>}
      {result && result.ok && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Spadek na diodach" value={formatSi(result.totalVf, "V")} />
            <Stat label="Napięcie na rezystorze" value={formatSi(result.dropV, "V")} />
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <LedCard title="Dokładnie z wzoru" option={result.exact} />
            <LedCard title="E24, w górę" option={result.e24} />
            <LedCard title="E12, w górę (najłatwiej kupić)" option={result.e12} highlight />
          </div>
          <p className="text-xs text-muted-foreground">
            Moc rezystora dobrana z dwukrotnym zapasem — przy pełnym obciążeniu nominalnym rezystor robi się bardzo
            gorący.
          </p>
          {result.lowHeadroom && (
            <Notice tone="warn">
              Na rezystorze zostaje tylko {formatSi(result.dropV, "V")}. Prąd będzie mocno zależał od rozrzutu V
              <sub>f</sub> i wahań zasilania — lepiej podnieść napięcie, zmniejszyć liczbę diod albo użyć źródła
              prądowego.
            </Notice>
          )}
          {currentA !== null && currentA > 0.03 && (
            <Notice tone="warn">
              Ponad 30 mA to za dużo dla zwykłej diody 3/5 mm. Wyższe prądy tylko dla diod mocy — sprawdź kartę
              katalogową.
            </Notice>
          )}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- dzielnik napiecia

// Schemat w konwencji europejskiej (prostokaty zamiast zygzakow) - tak jak w
// polskich podrecznikach. Kolor z motywu, bo to tylko rysunek pomocniczy.
const DividerSchematic = ({ vin, r1, r2, vout }: { vin: string; r1: string; r2: string; vout: string }) => (
  <svg
    viewBox="0 0 170 220"
    className="w-40 sm:w-44 mx-auto text-foreground"
    role="img"
    aria-label="Schemat: Vin, R1 u góry, wyjście Vout między R1 i R2, R2 do masy"
  >
    <g fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="40" cy="14" r="4" />
      <path d="M40 18 V40 M40 90 V130 M40 180 V198 M40 110 H112 M24 198 H56 M30 204 H50 M36 210 H44" />
      <rect x="30" y="40" width="20" height="50" />
      <rect x="30" y="130" width="20" height="50" />
      <circle cx="116" cy="110" r="4" />
    </g>
    <circle cx="40" cy="110" r="3.5" fill="currentColor" />
    <g fill="currentColor" fontSize="12">
      <text x="50" y="18" fontWeight="600">
        Vin <tspan className="fill-muted-foreground" fontWeight="400">{vin}</tspan>
      </text>
      <text x="58" y="62" fontWeight="600">R1</text>
      <text x="58" y="78" className="fill-muted-foreground" fontSize="11">{r1}</text>
      <text x="58" y="152" fontWeight="600">R2</text>
      <text x="58" y="168" className="fill-muted-foreground" fontSize="11">{r2}</text>
      <text x="92" y="100" fontWeight="600">Vout</text>
      <text x="92" y="128" className="fill-muted-foreground" fontSize="11">{vout}</text>
    </g>
  </svg>
);

type DividerMode = "calc" | "design";

const DividerTool = () => {
  const [mode, setMode] = useState<DividerMode>("calc");
  const [vin, setVin] = useState("12");
  const [r1, setR1] = useState("10k");
  const [r2, setR2] = useState("4k7");
  const [rLoad, setRLoad] = useState("");
  const [target, setTarget] = useState("3,3");
  const [rangeId, setRangeId] = useState("mid");

  const vinV = parseSi(vin);
  const r1V = parseSi(r1);
  const r2V = parseSi(r2);
  const loadV = parseSi(rLoad);
  const calc = vinV !== null && r1V !== null && r2V !== null ? dividerOutput(vinV, r1V, r2V, loadV) : null;

  const targetV = parseSi(target);
  const range = DIVIDER_RANGES.find((r) => r.id === rangeId)!;
  const suggestion = vinV !== null && targetV !== null ? suggestDivider(vinV, targetV, range) : null;

  const applyPair = (a: number, b: number) => {
    setR1(formatSiInput(a));
    setR2(formatSiInput(b));
    setMode("calc");
  };

  return (
    <div className="space-y-5">
      <Explain>
        Dwa rezystory w szeregu dzielą napięcie: V<sub>out</sub> = V<sub>in</sub> · R2 / (R1 + R2). Policz wyjście
        albo podaj, ile chcesz dostać, a kalkulator dobierze parę z szeregu E24.
      </Explain>

      <Pills<DividerMode>
        label="Tryb dzielnika"
        value={mode}
        onChange={setMode}
        options={[
          { id: "calc", label: "Oblicz Vout" },
          { id: "design", label: "Dobierz rezystory" },
        ]}
      />

      {mode === "calc" && (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[11rem_1fr] items-start">
            <DividerSchematic
              vin={vinV !== null ? formatSi(vinV, "V") : "?"}
              r1={r1V !== null ? formatSi(r1V, "Ω") : "?"}
              r2={r2V !== null ? formatSi(r2V, "Ω") : "?"}
              vout={calc ? formatSi(calc.vout, "V") : "?"}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <SiField id="div-vin" label="Napięcie wejściowe Vin" value={vin} onChange={setVin} unit="V" />
              <SiField id="div-r1" label="R1 (górny)" value={r1} onChange={setR1} unit="Ω" />
              <SiField id="div-r2" label="R2 (dolny)" value={r2} onChange={setR2} unit="Ω" />
              <SiField
                id="div-load"
                label="Obciążenie (opcjonalnie)"
                value={rLoad}
                onChange={setRLoad}
                unit="Ω"
                placeholder="np. 100k"
                hint="Rezystancja wejścia, które podłączysz"
              />
            </div>
          </div>

          {calc ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <Stat label="Vout (bez obciążenia)" value={formatSi(calc.vout, "V", 4)} highlight />
                <Stat label="Stosunek R2/(R1+R2)" value={formatDecimal(calc.ratio, 4)} />
                <Stat label="Prąd dzielnika" value={formatSi(calc.currentA, "A")} />
                <Stat label="Moc w R1" value={formatSi(calc.p1, "W")} />
                <Stat label="Moc w R2" value={formatSi(calc.p2, "W")} />
                <Stat label="Rezystancja wyjściowa" value={formatSi(calc.rOut, "Ω")} sub="R1 ∥ R2" />
                {calc.voutLoaded !== null && (
                  <Stat
                    label="Vout z obciążeniem"
                    value={formatSi(calc.voutLoaded, "V", 4)}
                    sub={`spadek o ${formatPercent((calc.vout - calc.voutLoaded) / calc.vout)}`}
                    highlight
                  />
                )}
              </div>
              <Notice>
                Dzielnik to nie zasilacz: obciążenie podłączone do Vout leży równolegle do R2 i obniża napięcie. Przy
                obciążeniu ≥ 10 × R1∥R2 (tu ≥ {formatSi(calc.rOut * 10, "Ω")}) spadek to ok. 9%, przy 100× — ok. 1%.
                Dzielnik nadaje się do pomiaru (wejście ADC, komparator) i polaryzacji; do zasilania użyj stabilizatora.
              </Notice>
            </>
          ) : (
            <Notice>Uzupełnij Vin, R1 i R2.</Notice>
          )}
        </div>
      )}

      {mode === "design" && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <SiField id="div-vin2" label="Napięcie wejściowe Vin" value={vin} onChange={setVin} unit="V" />
            <SiField id="div-target" label="Docelowe Vout" value={target} onChange={setTarget} unit="V" />
          </div>
          <div className="grid gap-2">
            <Label>Zakres rezystancji</Label>
            <Pills
              label="Zakres rezystancji"
              value={rangeId}
              onChange={setRangeId}
              options={DIVIDER_RANGES.map((r) => ({ id: r.id, label: r.label }))}
            />
            <p className="text-xs text-muted-foreground">
              Niższe wartości = większy prąd, ale dzielnik mniej „czuje” obciążenie. Do wejścia ADC zwykle 1–100 kΩ.
            </p>
          </div>

          {!suggestion && <Notice>Podaj Vin i docelowe Vout.</Notice>}
          {suggestion && suggestion.ok === false && <Notice tone="warn">{suggestion.error}</Notice>}
          {suggestion && suggestion.ok && (
            <div className="space-y-2">
              {suggestion.pairs.map((p, i) => (
                <div
                  key={`${p.r1}-${p.r2}`}
                  className={`flex flex-wrap items-center gap-x-4 gap-y-1 p-3 rounded-lg border ${
                    i === 0 ? "border-primary bg-primary/10" : "bg-muted/40"
                  }`}
                >
                  <div className="font-mono tabular-nums">
                    <span className="text-xs text-muted-foreground font-sans">R1 </span>
                    {formatSi(p.r1, "Ω")}
                    <span className="text-xs text-muted-foreground font-sans"> · R2 </span>
                    {formatSi(p.r2, "Ω")}
                  </div>
                  <div className="text-sm">
                    Vout <span className="font-mono">{formatSi(p.vout, "V", 4)}</span>{" "}
                    <span className="text-muted-foreground">
                      ({p.errorPct > 0 ? "+" : ""}
                      {formatDecimal(p.errorPct, 2)}%) · {formatSi(p.currentA, "A")}
                    </span>
                  </div>
                  <Button variant="outline" size="sm" className="ml-auto" onClick={() => applyPair(p.r1, p.r2)}>
                    Sprawdź
                  </Button>
                </div>
              ))}
              <p className="text-xs text-muted-foreground">
                Pierwsza para ma najmniejszy błąd. Rezystory ±5% mogą przesunąć wynik o kilka procent — gdy liczy się
                precyzja, użyj ±1% albo potencjometru montażowego.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- timer 555

const AstableWave = ({ duty }: { duty: number }) => {
  const x0 = 34;
  const width = 276;
  const periods = 3;
  const pw = width / periods;
  const hi = 30;
  const lo = 82;
  const h = Math.min(Math.max(duty, 0.03), 0.97) * pw;
  let d = `M${x0} ${lo} L${x0} ${hi}`;
  for (let k = 0; k < periods; k++) {
    const s = x0 + k * pw;
    d += ` L${s + h} ${hi} L${s + h} ${lo} L${s + pw} ${lo}`;
    if (k < periods - 1) d += ` L${s + pw} ${hi}`;
  }
  return (
    <svg viewBox="0 0 320 116" className="w-full max-w-md mx-auto block text-primary" role="img" aria-label="Przebieg wyjścia w trybie astabilnym">
      <line x1={x0} y1={lo} x2={x0 + width} y2={lo} className="stroke-border" strokeDasharray="3 3" />
      <path d={d} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
      <g className="fill-muted-foreground" fontSize="11">
        <text x="2" y={hi + 4}>Vcc</text>
        <text x="16" y={lo + 4}>0</text>
      </g>
      <Dim
        x1={x0}
        x2={x0 + h}
        y={18}
        label={
          <>
            t<tspan fontSize="8" dy="3">H</tspan>
          </>
        }
      />
      <Dim
        x1={x0 + h}
        x2={x0 + pw}
        y={96}
        below
        label={
          <>
            t<tspan fontSize="8" dy="3">L</tspan>
          </>
        }
      />
    </svg>
  );
};

const MonoWave = () => (
  <svg viewBox="0 0 320 124" className="w-full max-w-md mx-auto block text-primary" role="img" aria-label="Przebieg w trybie monostabilnym">
    <g className="fill-muted-foreground" fontSize="10">
      <text x="2" y="36">TRIG</text>
      <text x="2" y="84">OUT</text>
    </g>
    <line x1="70" y1="46" x2="70" y2="94" className="stroke-border" strokeDasharray="3 3" />
    <path d="M40 22 H70 V46 H80 V22 H312" fill="none" className="stroke-muted-foreground" strokeWidth="2" strokeLinejoin="round" />
    <path d="M40 94 H70 V64 H240 V94 H312" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
    <Dim x1={70} x2={240} y={106} below label="t = 1,1 · R · C" />
  </svg>
);

type TimerMode = "astable" | "design" | "mono";

const Timer555Tool = () => {
  const [mode, setMode] = useState<TimerMode>("astable");
  const [r1, setR1] = useState("1k");
  const [r2, setR2] = useState("10k");
  const [c, setC] = useState("10u");
  const [freq, setFreq] = useState("1k");
  const [duty, setDuty] = useState("60");
  const [cDesign, setCDesign] = useState("100n");
  const [rMono, setRMono] = useState("100k");
  const [cMono, setCMono] = useState("10u");

  // Wypelnienie wpisuje sie w procentach; do wzorow idzie ulamek.
  const parseDutyPct = (t: string) => parseSi(t.replace("%", ""));

  const r1V = parseSi(r1);
  const r2V = parseSi(r2);
  const cV = parseSi(c);
  const astable = r1V !== null && r2V !== null && cV !== null ? astable555(r1V, r2V, cV) : null;

  const freqV = parseSi(freq);
  const dutyPct = parseDutyPct(duty);
  const dutyV = dutyPct === null ? null : dutyPct / 100;
  const cDesignV = parseSi(cDesign);
  const design = freqV !== null && dutyV !== null && cDesignV !== null ? designAstable555(freqV, dutyV, cDesignV) : null;

  const rMonoV = parseSi(rMono);
  const cMonoV = parseSi(cMono);
  const mono = rMonoV !== null && cMonoV !== null ? monostable555(rMonoV, cMonoV) : null;

  return (
    <div className="space-y-5">
      <Explain>
        NE555 ładuje kondensator od ⅓ do ⅔ napięcia zasilania. W trybie astabilnym robi z tego prostokąt o stałej
        częstotliwości (miganie, dźwięk, zegar), w monostabilnym — jeden impuls o zadanej długości po wyzwoleniu.
      </Explain>

      <Pills<TimerMode>
        label="Tryb pracy 555"
        value={mode}
        onChange={setMode}
        options={[
          { id: "astable", label: "Astabilny" },
          { id: "design", label: "Astabilny — dobierz R" },
          { id: "mono", label: "Monostabilny" },
        ]}
      />

      {mode === "astable" && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <SiField id="t-r1" label="R1 (Vcc → pin 7)" value={r1} onChange={setR1} unit="Ω" />
            <SiField id="t-r2" label="R2 (pin 7 → pin 6)" value={r2} onChange={setR2} unit="Ω" />
            <SiField id="t-c" label="C (pin 6 → masa)" value={c} onChange={setC} unit="F" hint="np. 10u, 100n, 4n7" />
          </div>
          {astable ? (
            <>
              <AstableWave duty={astable.duty} />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <Stat label="Częstotliwość" value={formatSi(astable.freq, "Hz", 4)} highlight />
                <Stat label="Okres T" value={formatSi(astable.period, "s")} />
                <Stat label="Wypełnienie" value={formatPercent(astable.duty)} />
                <Stat label="tH (stan wysoki)" value={formatSi(astable.tHigh, "s")} sub="0,693 · (R1 + R2) · C" />
                <Stat label="tL (stan niski)" value={formatSi(astable.tLow, "s")} sub="0,693 · R2 · C" />
              </div>
              <Notice>
                Wypełnienie jest zawsze powyżej 50%, bo C ładuje się przez R1 + R2, a rozładowuje tylko przez R2. Żeby
                zbliżyć się do 50%, daj R2 dużo większe od R1 (ale R1 nie mniej niż ok. 1 kΩ).
              </Notice>
            </>
          ) : (
            <Notice>Uzupełnij R1, R2 i C.</Notice>
          )}
        </div>
      )}

      {mode === "design" && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <SiField id="d-f" label="Częstotliwość" value={freq} onChange={setFreq} unit="Hz" hint="np. 1k, 440, 0,5" />
            <SiField id="d-duty" label="Wypełnienie" value={duty} onChange={setDuty} unit="%" parse={parseDutyPct} hint="51–99%" />
            <SiField id="d-c" label="Kondensator C" value={cDesign} onChange={setCDesign} unit="F" hint="Wybierz C, R policzymy" />
          </div>
          {!design && <Notice>Uzupełnij częstotliwość, wypełnienie i C.</Notice>}
          {design && design.ok === false && <Notice tone="warn">{design.error}</Notice>}
          {design && design.ok && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Stat
                  label="R1"
                  value={formatSi(design.r1Std, "Ω")}
                  sub={`z wzoru: ${formatSi(design.r1, "Ω", 4)}`}
                  highlight
                />
                <Stat
                  label="R2"
                  value={formatSi(design.r2Std, "Ω")}
                  sub={`z wzoru: ${formatSi(design.r2, "Ω", 4)}`}
                  highlight
                />
                <Stat
                  label="Częstotliwość z E24"
                  value={formatSi(design.actual.freq, "Hz", 4)}
                  sub={`${(design.actual.freq - freqV!) / freqV! > 0 ? "+" : ""}${formatPercent((design.actual.freq - freqV!) / freqV!)} od celu`}
                />
                <Stat label="Wypełnienie z E24" value={formatPercent(design.actual.duty)} />
              </div>
              <AstableWave duty={design.actual.duty} />
              {design.warnings.map((w) => (
                <Notice key={w} tone="warn">
                  {w}
                </Notice>
              ))}
              <div className="flex flex-wrap gap-2 items-center">
                <Button
                  variant="outline"
                  onClick={() => {
                    setR1(formatSiInput(design.r1Std));
                    setR2(formatSiInput(design.r2Std));
                    setC(cDesign);
                    setMode("astable");
                  }}
                >
                  Przenieś do kalkulatora
                </Button>
                <span className="text-xs text-muted-foreground">
                  Kondensatory mają tolerancję ±10–20% — przy dokładnych częstotliwościach daj potencjometr w miejsce R2.
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {mode === "mono" && (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <SiField id="m-r" label="R (Vcc → pin 6/7)" value={rMono} onChange={setRMono} unit="Ω" />
            <SiField id="m-c" label="C (pin 6/7 → masa)" value={cMono} onChange={setCMono} unit="F" />
          </div>
          <MonoWave />
          {mono !== null ? (
            <div className="grid grid-cols-2 gap-2">
              <Stat label="Czas impulsu t" value={formatSi(mono, "s", 4)} highlight sub="1,1 · R · C" />
              <Stat label="Odpowiada częstotliwości" value={formatSi(1 / mono, "Hz")} sub="gdyby powtarzać bez przerw" />
            </div>
          ) : (
            <Notice>Uzupełnij R i C.</Notice>
          )}
          <Notice>
            Impuls startuje, gdy TRIG (pin 2) spadnie poniżej ⅓ V<sub>cc</sub>. Impuls wyzwalający musi być krótszy niż
            t, inaczej wyjście zostanie w stanie wysokim dłużej. Przy dużych C (elektrolity) czas wydłuża upływność.
          </Notice>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------- prawo Ohma

const OHM_FIELDS: { key: OhmKey; label: string; unit: string; placeholder: string }[] = [
  { key: "v", label: "Napięcie U", unit: "V", placeholder: "np. 12" },
  { key: "i", label: "Prąd I", unit: "A", placeholder: "np. 20m" },
  { key: "r", label: "Rezystancja R", unit: "Ω", placeholder: "np. 4k7" },
  { key: "p", label: "Moc P", unit: "W", placeholder: "np. 0,25" },
];

const EMPTY_OHM: Record<OhmKey, string> = { v: "", i: "", r: "", p: "" };

const OhmTool = () => {
  const [raw, setRaw] = useState<Record<OhmKey, string>>({ ...EMPTY_OHM, v: "12", r: "220" });
  // Kolejnosc ostatnich edycji: dwie ostatnio wpisane wielkosci sa dane, dwie
  // pozostale liczymy. Dzieki temu wystarczy nadpisac dowolne pole, zeby zmienic
  // "pytanie", bez przelacznikow trybu.
  const [recent, setRecent] = useState<OhmKey[]>(["r", "v"]);

  const givenKeys = recent.filter((k) => raw[k].trim() !== "").slice(0, 2);
  const given: Partial<Record<OhmKey, number>> = {};
  let invalid = false;
  for (const k of givenKeys) {
    const v = parseSi(raw[k]);
    if (v === null) invalid = true;
    else given[k] = v;
  }
  const solution = !invalid && givenKeys.length === 2 ? solveOhm(given) : null;
  const nonPositive = !invalid && givenKeys.length === 2 && solution === null;

  const change = (key: OhmKey, text: string) => {
    setRaw((r) => ({ ...r, [key]: text }));
    setRecent((r) => [key, ...r.filter((k) => k !== key)]);
  };

  const wattage = solution ? recommendWattage(solution.p) : null;

  return (
    <div className="space-y-5">
      <Explain>
        Wpisz dowolne dwie wielkości — pozostałe dwie policzą się same. Żeby zmienić, co jest dane, po prostu nadpisz
        inne pole: liczone są zawsze dwa ostatnio wpisane.
      </Explain>

      <div className="grid gap-3 grid-cols-1 min-[420px]:grid-cols-2">
        {OHM_FIELDS.map((f) => {
          const isGiven = givenKeys.includes(f.key);
          const computedValue = !isGiven && solution ? solution[f.key] : null;
          return (
            <SiField
              key={f.key}
              id={`ohm-${f.key}`}
              label={f.label}
              value={computedValue !== null ? formatSiInput(computedValue, 4) : isGiven ? raw[f.key] : ""}
              onChange={(t) => change(f.key, t)}
              unit={f.unit}
              placeholder={f.placeholder}
              computed={computedValue !== null}
              hint={isGiven ? "dane" : "do obliczenia"}
            />
          );
        })}
      </div>

      <div className="flex flex-wrap gap-2 items-center">
        <Button
          variant="outline"
          onClick={() => {
            setRaw({ ...EMPTY_OHM });
            setRecent([]);
          }}
        >
          <Eraser className="w-4 h-4 mr-1.5" />
          Wyczyść
        </Button>
        {givenKeys.length < 2 && <span className="text-sm text-muted-foreground">Brakuje jeszcze {2 - givenKeys.length} wartości.</span>}
      </div>

      {nonPositive && <Notice tone="warn">Podaj wartości większe od zera.</Notice>}

      {solution && (
        <div className="grid grid-cols-2 gap-2">
          <Stat
            label="Rezystor na tę moc"
            value={wattage === null ? "> 1 W" : `min. ${formatWattage(wattage)}`}
            sub="z dwukrotnym zapasem"
          />
          <Stat label="Najbliższe R z E24" value={formatSi(nearestStandard(solution.r, "E24"), "Ω")} />
        </div>
      )}

      <div className="p-3 rounded-lg border bg-muted/40 text-sm font-mono grid gap-1 sm:grid-cols-2">
        <div>U = I · R</div>
        <div>I = U / R</div>
        <div>P = U · I</div>
        <div>P = I² · R = U² / R</div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- strona

const ElectronicsCalc = () => {
  useProjectPageTitle("kalkulatorElektronika", "Kalkulator elektronika");
  const [tab, setTab] = useState<Tab>("paski");

  return (
    <div className="min-h-screen bg-background container mx-auto p-4 pt-16 sm:pt-4 max-w-3xl xl:max-w-5xl">
      <SiteHomeButton />
      <SiteControls />

      <Card className="w-full">
        <CardHeader>
          <CardTitle className="text-2xl font-bold">Kalkulator elektronika</CardTitle>
          <CardDescription>
            Pięć rzeczy liczonych przy każdym projekcie na płytce stykowej. Pola rozumieją zapis z przedrostkami: 4k7,
            100n, 2,2M, 20m. Wszystko liczy się w Twojej przeglądarce.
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
                  className={pillClass(tab === t.id)}
                >
                  <Icon className="w-4 h-4" />
                  {t.label}
                </button>
              );
            })}
          </div>

          {tab === "paski" && <ResistorTool />}
          {tab === "led" && <LedTool />}
          {tab === "dzielnik" && <DividerTool />}
          {tab === "555" && <Timer555Tool />}
          {tab === "ohm" && <OhmTool />}
        </CardContent>
      </Card>

      <PageFooter />
    </div>
  );
};

export default ElectronicsCalc;
