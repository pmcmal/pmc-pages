import type { MouseEvent } from "react";
import { useTheme } from "next-themes";
import { useTranslation } from "react-i18next";
import { Languages, Moon, Search, Sun } from "lucide-react";
import { openCommandPalette, preloadCommandPalette } from "@/lib/palette-loader";
import { runThemeTransition } from "@/hooks/use-visual-theme";
import { ThemeBackdrop } from "@/components/ThemeBackdrop";
import { ThemePickerSlot } from "@/components/ThemePickerSlot";

// Kontrolki w prawym gornym rogu kazdej podstrony. Kolory biora z tokenow
// motywu (.site-chrome-btn w themes.css), wiec pasuja do kazdego motywu,
// a ThemeBackdrop montujemy tutaj, bo ten komponent jest na kazdej stronie.
// Tylko do podpisu skrotu na przycisku; sam skrot obsluguje oba (Ctrl i Cmd).
const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

export const SiteControls = () => {
  const { resolvedTheme, setTheme } = useTheme();
  const { t, i18n } = useTranslation();
  const isDark = resolvedTheme === "dark";

  // Jasny/ciemny tez z rozlewajacym sie kolem. Klase .dark ustawiamy sami
  // w srodku przejscia, bo next-themes robi to dopiero w efekcie po renderze,
  // a zrzut "po" musi juz miec nowe kolory.
  const toggleDark = (e: MouseEvent<HTMLButtonElement>) => {
    const next = isDark ? "light" : "dark";
    const origin = e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : undefined;
    runThemeTransition(() => {
      document.documentElement.classList.toggle("dark", next === "dark");
      document.documentElement.style.colorScheme = next;
      setTheme(next);
    }, origin);
  };

  return (
    <>
      <ThemeBackdrop />
      <div className="fixed top-4 right-4 z-[100] flex items-center gap-2 print:hidden">
        {/* Podpowiedz skrotu Ctrl K; na telefonie sam tap otwiera palete (kbd ukryte). */}
        <button
          type="button"
          onClick={openCommandPalette}
          onPointerEnter={preloadCommandPalette}
          onFocus={preloadCommandPalette}
          aria-label={t("palette.open")}
          aria-keyshortcuts="Control+K Meta+K"
          title={t("palette.openHint")}
          className="site-chrome-btn px-3 text-xs font-semibold"
        >
          <Search className="h-4 w-4" aria-hidden />
          <kbd className="hidden font-sans sm:inline" aria-hidden>
            {isMac ? "⌘K" : "Ctrl K"}
          </kbd>
        </button>
        <button
          type="button"
          onClick={() => i18n.changeLanguage(i18n.language === "pl" ? "en" : "pl")}
          aria-label={`${i18n.language === "pl" ? "PL" : "EN"}: ${t("index.langToggle")}`}
          title={t("index.langToggle")}
          className="site-chrome-btn px-3 text-xs font-semibold uppercase"
        >
          <Languages className="h-4 w-4" aria-hidden /> {i18n.language === "pl" ? "PL" : "EN"}
        </button>
        <button
          type="button"
          onClick={toggleDark}
          aria-label={t("index.themeToggle")}
          title={t("index.themeToggle")}
          className="site-chrome-btn"
        >
          {isDark ? <Sun className="h-4 w-4" aria-hidden /> : <Moon className="h-4 w-4" aria-hidden />}
        </button>
        <ThemePickerSlot />
      </div>
    </>
  );
};
