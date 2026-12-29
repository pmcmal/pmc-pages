import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./globals.css";
// Po globals.css: motywy nadpisuja tokeny Luny przez kolejnosc w kaskadzie.
import "./themes.css";
// Ramki i typografia bloga per motyw (po themes.css, korzysta z jego tokenow).
import "./blog-themes.css";
import "./i18n";

// Kroje wspolne self-hostowane (RODO + brak blokujacego arkusza Google Fonts).
// Inter - tekst wiekszosci motywow; Courier Prime i VT323 uzywa tez sklep i
// wyszukiwarka tekstow. Kroje motywow: src/lib/theme-fonts.ts.
// Inter: tylko latin + latin-ext i font zastepczy na czas ladowania (src/fonts.css).
import "./fonts.css";
import "@fontsource/courier-prime/400.css";
import "@fontsource/courier-prime/700.css";
import "@fontsource/vt323/400.css";

// Po nowym wdrozeniu karta otwarta na starej wersji prosi o chunk, ktorego juz
// nie ma (Vercel oddaje wtedy index.html) i leniwa strona zostawala biala.
// Przeladowanie pobiera aktualny index.html; blokada 10 s chroni przed petla.
window.addEventListener("vite:preloadError", (event) => {
  const KEY = "pmc-preload-reload";
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(KEY) ?? 0);
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* sessionStorage niedostepny - przeladuj mimo to */
  }
  if (Date.now() - last < 10_000) return;
  event.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById("root")!).render(<App />);

// Service worker (vite-plugin-pwa) tylko w buildzie produkcyjnym - w dev
// cache'owanie modulow tylko by przeszkadzalo. registerType "prompt": nowa wersja
// czeka, a toast (src/lib/register-sw.ts) pyta, czy odswiezyc - bez cichego
// przeladowania w trakcie pracy. Modul jest leniwy, wiec nie wchodzi do glownego bundla.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void import("./lib/register-sw").then(({ setupServiceWorker }) => setupServiceWorker());
}
