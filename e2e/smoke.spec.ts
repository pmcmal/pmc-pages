import { test, expect } from "./fixtures";
import { pickTestPost, escapeRegex } from "./content";

// Test dymny kazdej trasy z src/App.tsx: strona sie laduje, #root ma tresc, jest naglowek,
// tytul karty jest ustawiony i nic nie rzuca wyjatku (pageerror to automatyczna porazka,
// patrz fixtures.ts). Zlapalby bialy ekran, jak /tunel w grudniu 2026.
test.describe.configure({ mode: "parallel" });

// Po polsku, bo z locale pl-PL (patrz playwright.config.ts) i18n wybiera PL.
interface Route {
  path: string;
  /** Oczekiwany tytul karty; bez tego sprawdzamy tylko wzorzec "X — PMCmalec". */
  title?: RegExp;
  /** Wymagany <h1>; domyslnie wystarczy jakikolwiek naglowek (shadcn CardTitle to <div>). */
  h1?: boolean;
  /**
   * Strony bez semantycznego naglowka (luka a11y, nie awaria): zamiast <h1> wymagamy
   * widocznego elementu pasujacego do tego selektora.
   */
  noHeading?: string;
  /** Komunikaty console.error, ktore ta strona loguje celowo. */
  allowErrors?: RegExp[];
}

const POST = pickTestPost();
const BLOG_SLUG = POST.slug;

const routes: Route[] = [
  { path: "/", title: /^PMCmalec$/, h1: true },
  { path: "/powershell-generator" },
  { path: "/philosopher-coach" },
  { path: "/recipe-generator", title: /Przepis/i },
  { path: "/story-generator" },
  { path: "/electronic-project-generator" },
  { path: "/short-ai-course" },
  { path: "/weather-forecast-ai" },
  { path: "/portfolio-store" },
  { path: "/blog", title: /^Blog — PMCmalec$/, h1: true },
  { path: `/blog/${BLOG_SLUG}`, title: new RegExp(`^${escapeRegex(POST.title)} — PMCmalec$`), h1: true },
  { path: "/blog/nie-ma-takiego-wpisu", title: /— PMCmalec$/, h1: true },
  { path: "/admin", title: /^Panel admina — PMCmalec$/, h1: true },
  { path: "/laboratorium", h1: true },
  { path: "/lyrics-finder", h1: true },
  { path: "/cv-generator" },
  { path: "/tunel", h1: true },
  { path: "/sprawa-magazynu" },
  { path: "/narzedzia" },
  { path: "/kalendarz-cytatow" },
  { path: "/galeria", allowErrors: [/Gallery fetch error/] },
  { path: "/kwarantanna", h1: true },
  { path: "/zegar-literacki", h1: true },
  // pelnoekranowa gra: h1 jest sr-only, a widocznym "naglowkiem" ekranu jest przycisk JEDZ
  { path: "/e-rower", noHeading: "button[aria-label=\"Jazda testowa\"]" },
  {
    path: "/takiej/strony/nie-ma",
    title: /^404 — PMCmalec$/,
    h1: true,
    allowErrors: [/404 Error: User attempted to access non-existent route/],
  },
];

for (const route of routes) {
  test.describe(route.path, () => {
    test.use({ allowedConsoleErrors: route.allowErrors ?? [] });

    test("laduje sie i renderuje tresc", async ({ page, isMobile }) => {
      await page.goto(route.path);

      const root = page.locator("#root");
      await expect(root).toBeVisible();
      await expect(root.locator("*").first()).toBeAttached();

      const heading = route.noHeading
        ? page.locator(route.noHeading).first()
        : route.h1
          ? page.locator("h1").first()
          : page.locator("h1, h2, h3, [role=heading]").first();
      await expect(heading).toBeVisible();
      await expect(heading).not.toHaveText("");

      // Dokladnie jeden landmark <main> (a11y: landmark-one-main, bez zagniezdzen).
      await expect(page.locator("main")).toHaveCount(1);

      // Tytul: ustawiany w useEffect, wiec web-first assertion (z ponawianiem).
      if (route.title) {
        await expect(page).toHaveTitle(route.title);
      } else {
        await expect(page).toHaveTitle(/^.+ — PMCmalec$/);
      }

      // Strona ma realna tresc, nie sam pusty kontener.
      const text = await root.innerText();
      expect(text.trim().length, "tekst widoczny w #root").toBeGreaterThan(20);

      if (isMobile) {
        const overflow = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          inner: window.innerWidth,
        }));
        expect(overflow.scroll, "poziome przewijanie na mobile").toBeLessThanOrEqual(overflow.inner + 1);
      }
    });
  });
}
