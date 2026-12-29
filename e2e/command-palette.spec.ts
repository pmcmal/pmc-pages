import { test, expect } from "./fixtures";

// Paleta komend: skrot, wyszukiwanie + nawigacja, zamykanie i easter egg.
// Skrot klawiszowy testujemy tylko na desktopie (telefon nie ma klawiatury),
// a przycisk w SiteControls na obu projektach.
const dialog = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: "Paleta komend" });

test.describe("paleta komend", () => {
  test("Ctrl+K otwiera, fraza + Enter nawiguje", async ({ page, isMobile }) => {
    test.skip(isMobile, "skrot klawiszowy - tylko desktop");
    await page.goto("/");
    await page.keyboard.press("Control+k");
    await expect(dialog(page)).toBeVisible();
    // Fokus od razu w polu wyszukiwania.
    await expect(page.getByPlaceholder("Szukaj strony, wpisu, motywu…")).toBeFocused();

    await page.keyboard.type("tunel");
    await expect(page.getByRole("option")).toHaveCount(1);
    // cmdk zaznacza pierwsza opcje dopiero w kolejnej klatce po filtrowaniu;
    // Enter wcisniety wczesniej (pod obciazeniem CI) nic by nie wybral.
    await expect(page.getByRole("option")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/tunel$/);
    await expect(dialog(page)).toBeHidden();
  });

  test("Esc zamyka, a fokus wraca na przycisk", async ({ page }) => {
    await page.goto("/");
    const trigger = page.getByRole("button", { name: "Otwórz paletę komend" });
    await trigger.click();
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('"/" otwiera poza polem, ale w polu wpisuje ukosnik', async ({ page, isMobile }) => {
    test.skip(isMobile, "skrot klawiszowy - tylko desktop");
    await page.goto("/");
    const search = page.getByPlaceholder("Szukaj projektu…");
    await search.focus();
    await page.keyboard.press("/");
    await expect(dialog(page)).toBeHidden();
    await expect(search).toHaveValue("/");

    await page.locator("body").click({ position: { x: 5, y: 5 } });
    await page.keyboard.press("/");
    await expect(dialog(page)).toBeVisible();
  });

  test("wpis bloga i motyw w palecie", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Otwórz paletę komend" }).click();
    await page.getByPlaceholder("Szukaj strony, wpisu, motywu…").fill("blueprint");
    await page.getByRole("option", { name: "Blueprint" }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(page.locator("html")).toHaveAttribute("data-visual-theme", "blueprint");
  });

  // Po zmianie na EN strona glowna prosi o tlumaczenia wpisow (stub 503) - to oczekiwany blad.
  test.describe("jezyk", () => {
    test.use({ allowedConsoleErrors: [/Blog translation failed/] });
    test("przelaczenie jezyka z palety", async ({ page }) => {
      await page.goto("/");
      await page.getByRole("button", { name: "Otwórz paletę komend" }).click();
      await page.getByPlaceholder("Szukaj strony, wpisu, motywu…").fill("angielski");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("button", { name: "Open command palette" })).toBeVisible();
    });
  });

  test("komenda help pokazuje odpowiedz i nie nawiguje", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Otwórz paletę komend" }).click();
    await page.getByPlaceholder("Szukaj strony, wpisu, motywu…").fill("help");
    await expect(page.getByTestId("palette-terminal")).toContainText("sudo, ls, whoami");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/$/);
    await expect(dialog(page)).toBeVisible();

    await page.getByPlaceholder("Szukaj strony, wpisu, motywu…").fill("sudo rm -rf /");
    await expect(page.getByTestId("palette-terminal")).toContainText("Nice try");
  });
});
