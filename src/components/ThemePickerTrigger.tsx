import { forwardRef, type ButtonHTMLAttributes } from "react";
import { useTranslation } from "react-i18next";
import { useVisualTheme } from "@/hooks/use-visual-theme";
import { PICKER_TEXT, getVisualTheme, localize } from "@/lib/themes";

// Sam przycisk pickera (kolko z kolorami motywu). Wydzielony, bo jest na kazdej
// podstronie od pierwszego renderu, a cala reszta pickera (Radix Popover +
// floating-ui, siatka podgladow) laduje sie dopiero po kliknieciu - patrz
// ThemePickerSlot. forwardRef, bo PopoverTrigger asChild podpina tu ref i handlery.
export const ThemePickerTrigger = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement>>(
  (props, ref) => {
    const { i18n } = useTranslation();
    const lang = i18n.language;
    const { visualTheme } = useVisualTheme();
    const current = getVisualTheme(visualTheme);
    const [c1, c2, c3] = current.swatches;
    return (
      <button
        ref={ref}
        type="button"
        className="site-chrome-btn"
        aria-label={localize(PICKER_TEXT.open, lang)}
        title={`${localize(PICKER_TEXT.title, lang)}: ${localize(current.name, lang)}`}
        {...props}
      >
        <span
          className="theme-swatch-ring"
          style={{ background: `conic-gradient(from 200deg, ${c1}, ${c2}, ${c3}, ${c1})` }}
          aria-hidden
        />
      </button>
    );
  },
);
ThemePickerTrigger.displayName = "ThemePickerTrigger";
