import { useMemo, useState, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useTheme } from "next-themes";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { getAllPosts, getPostTranslation } from "@/lib/blog";
import {
  buildItems,
  filterItem,
  parseTerminalCommand,
  terminalAnswerKey,
  type PaletteAction,
  type PaletteGroup,
  type PaletteItem,
} from "@/lib/command-palette";
import { runThemeTransition, setVisualTheme, useVisualTheme } from "@/hooks/use-visual-theme";

const GROUPS: { id: PaletteGroup; labelKey: string }[] = [
  { id: "pages", labelKey: "palette.groupPages" },
  { id: "blog", labelKey: "palette.groupBlog" },
  { id: "themes", labelKey: "palette.groupThemes" },
  { id: "settings", labelKey: "palette.groupSettings" },
];

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocusTo?: RefObject<HTMLElement | null>;
}

export const CommandPalette = ({ open, onOpenChange, returnFocusTo }: Props) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { setTheme } = useTheme();
  const { visualTheme } = useVisualTheme();
  const [query, setQuery] = useState("");
  const lang = i18n.language;
  const isEn = lang.startsWith("en");

  const items = useMemo(() => {
    const posts = getAllPosts().map((p) => ({
      slug: p.slug,
      draft: p.draft,
      // Gdy jest zacommitowane tlumaczenie EN, szukamy po jego tytule.
      title: (isEn && getPostTranslation(p.slug)?.title) || p.title,
    }));
    return buildItems({ lang, t, posts, currentTheme: visualTheme });
  }, [lang, t, isEn, visualTheme]);

  const terminal = parseTerminalCommand(query);

  const close = (next: boolean) => {
    onOpenChange(next);
    // Czyscimy fraze po zamknieciu, zeby kolejne otwarcie startowalo od zera.
    if (!next) setQuery("");
  };

  const run = (action: PaletteAction) => {
    close(false);
    switch (action.type) {
      case "navigate":
        navigate(action.to);
        break;
      case "theme":
        setVisualTheme(action.id);
        break;
      case "lang":
        void i18n.changeLanguage(action.lang);
        break;
      case "mode":
        // To samo co w SiteControls: klase .dark ustawiamy w srodku przejscia,
        // bo next-themes robi to dopiero po renderze.
        runThemeTransition(() => {
          document.documentElement.classList.toggle("dark", action.mode === "dark");
          document.documentElement.style.colorScheme = action.mode;
          setTheme(action.mode);
        });
        break;
    }
  };

  const byGroup = (g: PaletteGroup): PaletteItem[] => items.filter((i) => i.group === g);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={close}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[150] bg-black/60 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          onCloseAutoFocus={(e) => {
            const el = returnFocusTo?.current;
            if (el?.isConnected) {
              e.preventDefault();
              el.focus();
            }
          }}
          className="fixed left-1/2 top-[12vh] z-[151] w-[calc(100vw-1.5rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0"
        >
          <DialogPrimitive.Title className="sr-only">{t("palette.title")}</DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">{t("palette.description")}</DialogPrimitive.Description>
          <Command label={t("palette.title")} filter={filterItem} loop>
            <CommandInput
              value={query}
              onValueChange={setQuery}
              placeholder={t("palette.placeholder")}
              aria-label={t("palette.placeholder")}
            />
            {terminal ? (
              // Easter egg: odpowiedz zamiast listy, bez nawigacji. role=status,
              // zeby czytnik ekranu ja odczytal po wpisaniu komendy.
              <p
                role="status"
                data-testid="palette-terminal"
                className="px-4 py-6 font-mono text-sm leading-relaxed"
              >
                <span className="text-primary" aria-hidden>
                  $ {query.trim()}
                  <br />
                </span>
                {t(terminalAnswerKey(terminal))}
              </p>
            ) : (
              <CommandList className="max-h-[min(60vh,26rem)]">
                <CommandEmpty>{t("palette.empty")}</CommandEmpty>
                {GROUPS.map((g) => {
                  const list = byGroup(g.id);
                  if (list.length === 0) return null;
                  return (
                    <CommandGroup key={g.id} heading={t(g.labelKey)}>
                      {list.map((item) => (
                        <CommandItem
                          key={item.id}
                          value={item.id}
                          keywords={[item.label, ...item.keywords]}
                          onSelect={() => run(item.action)}
                        >
                          {item.label}
                        </CommandItem>
                      ))}
                    </CommandGroup>
                  );
                })}
              </CommandList>
            )}
            <div className="hidden border-t border-border px-3 py-2 text-xs text-muted-foreground sm:block">
              {t("palette.keyboardHint")}
            </div>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};
