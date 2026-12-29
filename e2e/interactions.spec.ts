import { test, expect } from "./fixtures";
import { pickTestPost } from "./content";

// Kilka najwazniejszych przeplywow. Testy sa krotkie i niezalezne (kazdy ma swoj kontekst
// przegladarki, wiec localStorage/sessionStorage startuje pusty).
test.describe.configure({ mode: "parallel" });

const tiles = (page: import("@playwright/test").Page) => page.locator("a.theme-tile");

test.describe("strona glowna", () => {
  test("wyszukiwarka filtruje kafelki", async ({ page }) => {
    await page.goto("/");
    await expect(tiles(page).first()).toBeVisible();
    const all = await tiles(page).count();
    expect(all).toBeGreaterThan(5);

    await page.getByPlaceholder("Szukaj projektu…").fill("tunel");
    await expect(tiles(page)).toHaveCount(1);
    await expect(tiles(page).first()).toContainText("Tunel");

    // Brak wynikow + przycisk czyszczenia.
    await page.getByPlaceholder("Szukaj projektu…").fill("zzzzqqqq");
    await expect(page.getByText("Nic nie pasuje do wybranych filtrów.")).toBeVisible();
    await page.getByRole("button", { name: "Wyczyść filtry" }).click();
    await expect(tiles(page)).toHaveCount(all);
  });

  test("filtr kategorii zmienia widoczne kafelki", async ({ page }) => {
    await page.goto("/");
    const all = await tiles(page).count();

    const games = page.getByRole("button", { name: "Gry", exact: true });
    await games.click();
    await expect(games).toHaveAttribute("aria-pressed", "true");
    await expect(tiles(page)).toHaveCount(3); // Tunel + Kwarantanna + E-rower
    await expect(tiles(page).filter({ hasText: "Tunel" })).toHaveCount(1);

    await page.getByRole("button", { name: "Wszystko", exact: true }).click();
    await expect(tiles(page)).toHaveCount(all);
  });

  test("klikniecie kafelka przechodzi na podstrone", async ({ page }) => {
    await page.goto("/");
    await tiles(page).filter({ hasText: "Drobne narzedzia" }).click();
    await expect(page).toHaveURL(/\/narzedzia$/);
    await expect(page.getByText("Drobne narzędzia").first()).toBeVisible();
  });
});

test.describe("jezyk i motyw", () => {
  // W EN pasek bloga na stronie glownej tlumaczy wpisy bez gotowego tlumaczenia przez
  // Supabase; przy 503 aplikacja loguje blad i zostaje przy oryginale - to dozwolone.
  test.use({ allowedConsoleErrors: [/Blog translation failed/] });

  test("przelaczanie PL <-> EN zmienia tekst", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Wsparte na AI" })).toBeVisible();

    const toggle = page.getByRole("button", { name: "Zmień język" });
    await toggle.click();
    await expect(page.getByRole("heading", { name: "AI-powered" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Change language" })).toContainText("EN");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");

    // Wybor jezyka zostaje po odswiezeniu (localStorage pmc-lang).
    await page.reload();
    await expect(page.getByRole("heading", { name: "AI-powered" })).toBeVisible();

    await page.getByRole("button", { name: "Change language" }).click();
    await expect(page.getByRole("heading", { name: "Wsparte na AI" })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "pl");
  });

  test("wybor motywu wizualnego zmienia <html> i zostaje po odswiezeniu", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-visual-theme", /.+/);
    const before = await html.getAttribute("data-visual-theme");

    await page.getByRole("button", { name: "Zmien motyw wizualny" }).click();
    // Pierwsza karta, ktora nie jest aktywna.
    const card = page.locator('.theme-card[aria-pressed="false"]').first();
    await expect(card).toBeVisible();
    await card.click();

    await expect(html).not.toHaveAttribute("data-visual-theme", before ?? "");
    const after = await html.getAttribute("data-visual-theme");
    expect(await page.evaluate(() => localStorage.getItem("visual-theme"))).toBe(after);

    await page.reload();
    await expect(html).toHaveAttribute("data-visual-theme", after ?? "");
  });

  test("przelacznik jasny/ciemny dodaje klase dark i zostaje po odswiezeniu", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    const html = page.locator("html");
    await expect(html).not.toHaveClass(/\bdark\b/);
    await page.getByRole("button", { name: "Przełącz motyw" }).click();
    await expect(html).toHaveClass(/\bdark\b/);
    await page.reload();
    await expect(html).toHaveClass(/\bdark\b/);
  });
});

test.describe("blog", () => {
  const POST = pickTestPost();
  const SLUG = POST.slug;

  test("lista -> wpis -> tresc", async ({ page }) => {
    await page.goto("/blog");
    await page.locator(`a[href="/blog/${SLUG}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/blog/${SLUG}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(POST.title);
    // Tresc markdown: akapity renderuja sie w artykule.
    await expect(page.locator("article p").first()).toBeVisible();
    expect(await page.locator("article p").count()).toBeGreaterThan(2);
  });

  test("wpis ma gotowe tlumaczenie EN (bez wywolania Supabase)", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("pmc-lang", "en"));
    await page.goto(`/blog/${SLUG}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(POST.titleEn);
    await expect(page.getByText("Translating this post")).toHaveCount(0);
    await expect(page).toHaveTitle(`${POST.titleEn} — PMCmalec`);
  });
});

test.describe("gry i zegar", () => {
  test("/tunel: start gry, canvas, brak bledow po ~1 s rozgrywki", async ({ page }) => {
    await page.goto("/tunel");
    const canvas = page.locator("canvas");
    await expect(canvas).toBeVisible();
    await page.getByRole("button", { name: "Start", exact: true }).click();
    await expect(page.getByRole("button", { name: "Start", exact: true })).toBeHidden();
    // Silnik rysuje klatki w requestAnimationFrame - dajemy mu chwile; ewentualny wyjatek
    // w petli renderu zlapie fixture (pageerror).
    await page.keyboard.down("d");
    await page.waitForTimeout(1000);
    await page.keyboard.up("d");
    await expect(canvas).toBeVisible();
    await expect(page.getByText(/DYSTANS/)).toBeVisible();
  });

  test("/kwarantanna: start, brak bledow", async ({ page }) => {
    await page.goto("/kwarantanna");
    await page.getByRole("button", { name: "Rozpocznij skanowanie" }).click();
    await expect(page.getByRole("button", { name: "Rozpocznij skanowanie" })).toBeHidden();
    await expect(page.locator("canvas").first()).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(page.locator("canvas").first()).toBeVisible();
  });

  test("/zegar-literacki: wyswietla cytat z /data/zegar-literacki.json", async ({ page }) => {
    const dataResponse = page.waitForResponse((r) => r.url().endsWith("/data/zegar-literacki.json"));
    await page.goto("/zegar-literacki");
    expect((await dataResponse).ok()).toBe(true);
    const quote = page.locator("blockquote");
    await expect(quote).toBeVisible();
    expect((await quote.innerText()).trim().length).toBeGreaterThan(10);
    await expect(page.getByText("Zegar stanął.")).toHaveCount(0);
  });
});

test.describe("generator AI (/recipe-generator)", () => {
  test.describe("Supabase niedostepny (503)", () => {
    // Strona celowo loguje blad do konsoli, gdy funkcja zwroci 503.
    test.use({ allowedConsoleErrors: [/Błąd generowania przepisu/] });

    test("pokazuje czytelny blad zamiast wywrocic strone", async ({ page }) => {
      await page.goto("/recipe-generator");
      await page.getByLabel("Dostępne składniki:").fill("jajka, maka");
      await page.getByRole("button", { name: "Generuj Przepis" }).click();
      // Toast z komunikatem z JSON-a stuba ({ error: "test" }).
      await expect(page.getByText("Błąd podczas generowania przepisu: test")).toBeVisible();
      // Strona dalej zyje: przycisk wrocil do stanu wyjsciowego.
      await expect(page.getByRole("button", { name: "Generuj Przepis" })).toBeEnabled();
    });
  });

  test.describe("Supabase zwraca tekst z sekcjami", () => {
    test.use({
      supabaseStub: {
        status: 200,
        body: "### PRZEPIS\nJajecznica testowa z maslem.\n\n### PRZELICZNIKI\n1 lyzka masla = 15 g\n",
      },
    });

    test("wynik sie renderuje (przepis i przeliczniki)", async ({ page }) => {
      await page.goto("/recipe-generator");
      await page.getByLabel("Dostępne składniki:").fill("jajka, maslo");
      await page.getByRole("button", { name: "Generuj Przepis" }).click();
      await expect(page.getByText("Jajecznica testowa z maslem.")).toBeVisible();
      await expect(page.getByText("1 lyzka masla = 15 g")).toBeVisible();
      // Naglowki sekcji nie trafiaja do wyswietlanego tekstu.
      await expect(page.getByText("### PRZEPIS")).toHaveCount(0);
    });
  });
});

test.describe("narzedzia", () => {
  test("konwerter jednostek liczy i zamienia jednostki", async ({ page }) => {
    await page.goto("/narzedzia");
    await page.getByRole("button", { name: "Konwerter" }).click();
    // Domyslnie dlugosc: milimetr -> metr.
    await page.locator("#conv-value").fill("1500");
    await expect(page.getByText("1.5", { exact: true })).toBeVisible();
    // Zamiana jednostek: 1500 m -> mm.
    await page.getByRole("button", { name: "Zamień jednostki miejscami" }).click();
    await expect(page.getByText("1500000", { exact: true })).toBeVisible();
  });
});

test.describe("admin", () => {
  test("pokazuje formularz logowania (bez logowania)", async ({ page }) => {
    await page.goto("/admin");
    await expect(page.getByRole("heading", { name: "Panel admina" })).toBeVisible();
    await expect(page.getByLabel("E-mail")).toBeVisible();
    await expect(page.getByLabel("Hasło")).toHaveAttribute("type", "password");
    await expect(page.getByRole("button", { name: "Zaloguj" })).toBeVisible();
  });
});

test.describe("ErrorBoundary", () => {
  // SW (precache) odpowiadalby z cache z pominieciem page.route, wiec go blokujemy.
  test.use({
    serviceWorkers: "block",
    allowedConsoleErrors: [/ErrorBoundary|Failed to load resource|dynamically imported module|reading .default./],
  });

  test("nieudany chunk lazy pokazuje komunikat zamiast bialej strony", async ({ page }) => {
    // Chunk strony /tunel nie dochodzi (jak po deployu ze starym indexem).
    test.setTimeout(30_000);
    await page.route(/\/assets\/TunnelGame[^/]*\.js/, (route) => route.abort());
    // main.tsx przy pierwszym bledzie chunka robi jedno przeladowanie (blokada 10 s),
    // dopiero drugi blad trafia do ErrorBoundary - stad dluzszy timeout.
    await page.goto("/tunel");
    const alert = page.getByRole("alert");
    await expect(alert).toBeVisible({ timeout: 15_000 });
    await expect(alert.getByRole("button", { name: "Odśwież" })).toBeVisible();
    await expect(alert.getByRole("link", { name: "Strona główna" })).toBeVisible();
    await expect(page.locator("main")).toHaveCount(1);
  });
});
