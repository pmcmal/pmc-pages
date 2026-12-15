import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./globals.css";
// Po globals.css: motywy nadpisuja tokeny Luny przez kolejnosc w kaskadzie.
import "./themes.css";
import "./i18n";

createRoot(document.getElementById("root")!).render(<App />);

// Service worker (vite-plugin-pwa) tylko w buildzie produkcyjnym - w dev
// cache'owanie modulow tylko by przeszkadzalo. autoUpdate: nowa wersja strony
// aktywuje sie sama przy kolejnym wejsciu/odswiezeniu.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void import("virtual:pwa-register").then(({ registerSW }) => registerSW({ immediate: true }));
}
