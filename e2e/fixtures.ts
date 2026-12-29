import { test as base, expect } from "@playwright/test";

export { expect };

export interface NetworkStub {
  status: number;
  /** Tresc odpowiedzi; obiekt idzie jako JSON, string jako text/plain. */
  body: unknown;
}

// Domyslnie Supabase "nie dziala": 503 z JSON-em, tak jak zwracaja funkcje przy bledzie.
export const SUPABASE_DOWN: NetworkStub = { status: 503, body: { error: "test" } };

// Komunikaty konsoli, ktore NIE wywalaja testu. Lista ma byc krotka - kazdy wpis
// to dziura w siatce, przez ktora moglby przejsc prawdziwy blad.
const ALLOWED_CONSOLE_ERRORS: RegExp[] = [
  // Przegladarka sama loguje "Failed to load resource" dla zablokowanych przez nas
  // zapytan zewnetrznych (503 / abort). Filtrujemy je dodatkowo po adresie - patrz nizej.
];

const isLocal = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);

interface Fixtures {
  /** Odpowiedz podstawiana za kazde zapytanie do Supabase (*.supabase.co, /functions/v1/). */
  supabaseStub: NetworkStub;
  /** Dodatkowe dozwolone komunikaty console.error dla jednego testu (np. celowo wywolany blad). */
  allowedConsoleErrors: RegExp[];
  /** Zbierane bledy strony; auto-fixture sprawdza je po tescie. */
  pageErrors: string[];
}

export const test = base.extend<Fixtures>({
  supabaseStub: [SUPABASE_DOWN, { option: true }],
  allowedConsoleErrors: [[], { option: true }],
  pageErrors: [
    async ({ page, supabaseStub, allowedConsoleErrors }, use) => {
      const errors: string[] = [];

      page.on("pageerror", (err) => errors.push(`pageerror: ${err.stack ?? err.message}`));
      page.on("console", (msg) => {
        if (msg.type() !== "error") return;
        const text = msg.text();
        // "Failed to load resource" wywoluje zablokowane przez nas zapytanie zewnetrzne;
        // to samo z adresu localhost (np. 404 na wlasny plik) jest prawdziwym bledem. Wyjatek:
        // /functions/v1/ (stub Supabase), bo bez VITE_SUPABASE_URL w buildzie to adres wzgledny.
        const url = msg.location().url;
        if (/Failed to load resource/.test(text) && (!isLocal(url) || /\/functions\/v1\//.test(url))) return;
        if ([...ALLOWED_CONSOLE_ERRORS, ...allowedConsoleErrors].some((re) => re.test(text))) return;
        errors.push(`console.error: ${text}`);
      });

      const fulfillStub = (route: import("@playwright/test").Route) =>
        route.fulfill({
          status: supabaseStub.status,
          contentType: typeof supabaseStub.body === "string" ? "text/plain; charset=utf-8" : "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: typeof supabaseStub.body === "string" ? supabaseStub.body : JSON.stringify(supabaseStub.body),
        });

      // Supabase takze po sciezce: bez VITE_SUPABASE_URL w buildzie adres to wzgledne
      // "undefined/functions/v1/...", czyli to samo origin - i tak ma trafic w stub.
      await page.route(/\/functions\/v1\//, (route) =>
        route.request().method() === "OPTIONS"
          ? route.fulfill({
              status: 204,
              headers: {
                "access-control-allow-origin": "*",
                "access-control-allow-headers": "*",
                "access-control-allow-methods": "*",
              },
            })
          : fulfillStub(route),
      );

      await page.route("**/*", (route) => {
        const url = route.request().url();
        if (isLocal(url) || !/^https?:/.test(url)) return route.fallback();
        const host = new URL(url).hostname;
        if (host.endsWith(".supabase.co")) {
          return route.request().method() === "OPTIONS"
            ? route.fulfill({
                status: 204,
                headers: {
                  "access-control-allow-origin": "*",
                  "access-control-allow-headers": "*",
                  "access-control-allow-methods": "*",
                },
              })
            : fulfillStub(route);
        }
        if (host === "api.openweathermap.org") {
          return route.fulfill({
            status: 503,
            contentType: "application/json",
            headers: { "access-control-allow-origin": "*" },
            body: JSON.stringify({ error: "test" }),
          });
        }
        // Fonty Google i cala reszta swiata: bez sieci zewnetrznej.
        return route.abort();
      });

      await use(errors);

      expect(errors, "bledy strony (pageerror / console.error)").toEqual([]);
    },
    { auto: true },
  ],
});
