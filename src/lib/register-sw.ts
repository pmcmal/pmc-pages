// Rejestracja service workera z monitem o nowej wersji. Ladowana leniwie z
// main.tsx (poza glownym bundlem), tylko w buildzie produkcyjnym.
//
// registerType "prompt": nowy SW instaluje sie i CZEKA - strona nadal dziala na
// starej wersji, wiec nic nie przeladowuje sie samo w trakcie pisania w
// generatorze czy gry. Dopiero klik w toast wysyla SKIP_WAITING i przeladowuje
// (updateSW(true) z vite-plugin-pwa).
import { registerSW } from "virtual:pwa-register";
import { toast } from "sonner";
import i18n from "@/i18n";
import { shouldCheckForUpdate } from "./pwa-update";

// Stale id: powtorne onNeedRefresh podmienia ten sam toast zamiast stackowac nowe.
const TOAST_ID = "pwa-update";

export function setupServiceWorker(): void {
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      toast(i18n.t("pwa.updateAvailable"), {
        id: TOAST_ID,
        // Bez automatycznego znikania - decyzja nalezy do odwiedzajacego.
        duration: Infinity,
        // "Pozniej" chowa toast; wroci przy nastepnym wykryciu nowej wersji.
        cancel: { label: i18n.t("pwa.later"), onClick: () => {} },
        action: {
          label: i18n.t("pwa.refresh"),
          onClick: () => {
            void updateSW(true);
          },
        },
      });
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      let last = Date.now();
      const check = () => {
        last = Date.now();
        // Blad sieci (offline) nie jest problemem - sprobujemy przy nastepnej okazji.
        registration.update().catch(() => {});
      };
      // Dlugo otwarta karta/PWA bez przeladowania: sprawdzaj co godzine...
      window.setInterval(() => {
        if (document.visibilityState === "visible") check();
      }, 60 * 60 * 1000);
      // ...i po powrocie na karte, jesli minela godzina od ostatniego sprawdzenia.
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && shouldCheckForUpdate(Date.now(), last)) check();
      });
    },
  });
}
