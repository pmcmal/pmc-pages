import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { isOpenShortcut } from "@/lib/command-palette";
import { OPEN_PALETTE_EVENT, loadPalette, preloadCommandPalette } from "@/lib/palette-loader";

// Maly "host" palety komend: tylko nasluchuje skrotow i zdarzenia z przycisku.
// Sama paleta (cmdk + Radix Dialog + lista wpisow bloga) siedzi w osobnym
// chunku i pobiera sie przy pierwszym otwarciu (albo gdy przegladarka jest
// bezczynna), wiec glowny bundle prawie nie rosnie.
const CommandPalette = lazy(() => loadPalette().then((m) => ({ default: m.CommandPalette })));

function isEditable(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}

export const CommandPaletteHost = () => {
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  // Element, ktory mial fokus w chwili otwarcia: tam oddajemy fokus po zamknieciu
  // (przy lazy-load Radix bywa juz po utracie fokusu przez przycisk).
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const show = () => {
      const el = document.activeElement;
      if (!opener.current?.isConnected || el !== document.body) opener.current = el instanceof HTMLElement ? el : null;
      setMounted(true);
      setOpen(true);
    };
    const onKey = (e: KeyboardEvent) => {
      if (
        isOpenShortcut({
          key: e.key,
          ctrlKey: e.ctrlKey,
          metaKey: e.metaKey,
          altKey: e.altKey,
          shiftKey: e.shiftKey,
          defaultPrevented: e.defaultPrevented,
          isComposing: e.isComposing,
          inEditable: isEditable(document.activeElement),
        })
      ) {
        // Bez tego Ctrl+K w Firefoksie fokusuje pasek wyszukiwania, a "/" -
        // szybkie wyszukiwanie.
        e.preventDefault();
        show();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_PALETTE_EVENT, show);

    // Pobranie chunka "na zapas", gdy nic sie nie dzieje: pierwsze otwarcie
    // jest wtedy natychmiastowe, a nie blokuje startu strony.
    const idle = window.requestIdleCallback
      ? window.requestIdleCallback(preloadCommandPalette, { timeout: 5000 })
      : window.setTimeout(preloadCommandPalette, 3000);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_PALETTE_EVENT, show);
      if (window.requestIdleCallback) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    };
  }, []);

  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <CommandPalette open={open} onOpenChange={setOpen} returnFocusTo={opener} />
    </Suspense>
  );
};
