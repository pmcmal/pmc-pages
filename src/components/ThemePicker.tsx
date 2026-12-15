import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from "react";
import { useTheme } from "next-themes";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useVisualTheme, type TransitionOrigin } from "@/hooks/use-visual-theme";
import { PICKER_TEXT, getVisualTheme, localize, type VisualThemeDef } from "@/lib/themes";
import { ensureAllThemeFonts } from "@/lib/theme-fonts";
import { preloadAllBackdrops } from "@/lib/backdrop-loaders";
import { ThemePickerTrigger } from "@/components/ThemePickerTrigger";

// Srodek przycisku jako punkt startu animacji - dla klawiatury (clientX = 0)
// i dla klikniec, zeby kolo zawsze wychodzilo z kafelka, ktory wybrano.
function originOf(el: HTMLElement, e?: MouseEvent): TransitionOrigin {
  if (e && (e.clientX !== 0 || e.clientY !== 0)) return { x: e.clientX, y: e.clientY };
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

// Mini-okienko renderowane z PRAWDZIWYCH tokenow motywu: span dostaje
// data-visual-theme (+ .dark), a themes.css podmienia na nim wszystkie zmienne.
const Preview = ({ theme, dark, variant }: { theme: VisualThemeDef; dark: boolean; variant?: string | null }) => (
  <span
    className={`theme-preview${dark ? " dark" : ""}`}
    data-visual-theme={theme.id}
    data-theme-variant={variant ?? undefined}
    aria-hidden
  >
    <span className="theme-preview-win">
      <span className="theme-preview-title">Aa Bb</span>
      <span className="theme-preview-line" style={{ width: "72%" }} />
      <span className="theme-preview-line" style={{ width: "48%" }} />
    </span>
    <span className="theme-preview-dot" />
    <span className="theme-preview-btn">OK</span>
  </span>
);

// Ladowany leniwie przez ThemePickerSlot (dopiero po kliknieciu), stad
// sterowanie open/onOpenChange z zewnatrz - pierwsze klikniecie ma od razu
// otworzyc popover.
export const ThemePicker = ({ open, onOpenChange }: { open?: boolean; onOpenChange?: (open: boolean) => void }) => {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  const { visualTheme, variant, themes, setVisualTheme, setThemeVariant } = useVisualTheme();
  const gridRef = useRef<HTMLDivElement | null>(null);
  const current = getVisualTheme(visualTheme);

  // Podglady w siatce rysuja sie krojami wszystkich motywow, a wybor motywu
  // przelacza tlo w srodku View Transition (flushSync) - kroje i warstwy tla
  // dociagamy wiec juz przy otwarciu pickera, zanim ktos cokolwiek kliknie.
  useEffect(() => {
    ensureAllThemeFonts();
    preloadAllBackdrops();
  }, []);

  // Strzalki przesuwaja fokus po siatce (Tab nadal przechodzi normalnie).
  // Wybor dopiero Enterem/Spacja, bo kazda zmiana motywu to animacja calej
  // strony - przelaczanie na samo przejscie strzalka byloby meczace.
  const onGridKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const buttons = Array.from(gridRef.current?.querySelectorAll<HTMLButtonElement>(".theme-card") ?? []);
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (idx < 0) return;
    const cols = getComputedStyle(gridRef.current!).gridTemplateColumns.split(" ").length || 1;
    const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols };
    if (e.key in step) {
      e.preventDefault();
      const next = Math.min(buttons.length - 1, Math.max(0, idx + step[e.key]));
      buttons[next].focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      buttons[e.key === "Home" ? 0 : buttons.length - 1].focus();
    }
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <ThemePickerTrigger />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={10}
        collisionPadding={12}
        className="theme-picker w-[min(94vw,34rem)] max-h-[min(80vh,40rem)] overflow-y-auto p-3 sm:p-4"
        onOpenAutoFocus={(e) => {
          // Fokus od razu na aktywnym motywie, a nie na pierwszym z listy.
          e.preventDefault();
          gridRef.current?.querySelector<HTMLButtonElement>('.theme-card[aria-pressed="true"]')?.focus();
        }}
      >
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <p className="font-semibold text-sm">{localize(PICKER_TEXT.title, lang)}</p>
          <p className="text-[11px] text-muted-foreground text-right leading-tight">{localize(PICKER_TEXT.hint, lang)}</p>
        </div>

        <div
          ref={gridRef}
          role="group"
          aria-label={localize(PICKER_TEXT.title, lang)}
          className="theme-picker-grid"
          onKeyDown={onGridKeyDown}
        >
          {themes.map((theme) => {
            const active = theme.id === visualTheme;
            return (
              <button
                key={theme.id}
                type="button"
                className="theme-card"
                aria-pressed={active}
                aria-describedby={`theme-desc-${theme.id}`}
                onClick={(e) => setVisualTheme(theme.id, originOf(e.currentTarget, e))}
              >
                <Preview theme={theme} dark={dark} variant={active ? variant : theme.variants?.[0].id} />
                <span className="flex items-center justify-between gap-1 px-1">
                  <span className="text-[13px] font-semibold leading-tight">{localize(theme.name, lang)}</span>
                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-primary" aria-label={localize(PICKER_TEXT.current, lang)} />}
                </span>
                <span id={`theme-desc-${theme.id}`} className="px-1 text-[11px] leading-snug text-muted-foreground line-clamp-2">
                  {localize(theme.description, lang)}
                </span>
              </button>
            );
          })}
        </div>

        {current.variants && current.variants.length > 1 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
            <span className="text-xs text-muted-foreground">{localize(PICKER_TEXT.variant, lang)}:</span>
            {current.variants.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={variant === v.id}
                onClick={(e) => setThemeVariant(v.id, originOf(e.currentTarget, e))}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring ${
                  variant === v.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-muted/40 hover:bg-muted"
                }`}
              >
                {localize(v.name, lang)}
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
};
