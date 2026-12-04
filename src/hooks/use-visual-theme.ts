import { useCallback, useEffect, useSyncExternalStore } from "react";

const STORAGE_KEY = "visual-theme";
type VisualTheme = "default" | "y2k";

let current: VisualTheme = "y2k";
const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

function apply(t: VisualTheme) {
  current = t;
  document.documentElement.classList.toggle("y2k", t === "y2k");
  try { localStorage.setItem(STORAGE_KEY, t); } catch { /* storage unavailable */ }
  notify();
}

try {
  const stored = localStorage.getItem(STORAGE_KEY) as VisualTheme | null;
  if (stored === "default") {
    current = "default";
  } else {
    document.documentElement.classList.add("y2k");
  }
} catch { /* storage unavailable */ }

export function useVisualTheme() {
  const theme = useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    () => current,
  );

  useEffect(() => {
    document.documentElement.classList.toggle("y2k", current === "y2k");
  }, []);

  const toggle = useCallback(() => {
    apply(current === "y2k" ? "default" : "y2k");
  }, []);

  return { visualTheme: theme, toggleVisualTheme: toggle } as const;
}
