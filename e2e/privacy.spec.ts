import { test, expect } from "./fixtures";

// /prywatnosc: strona z polityka i link do niej w stopce (PageFooter).
test.describe("polityka prywatnosci", () => {
  test("ma naglowek i sekcje o localStorage oraz brak analityki", async ({ page }) => {
    await page.goto("/prywatnosc");
    await expect(page.locator("h1")).toHaveText("Polityka prywatności");
    await expect(page.getByRole("heading", { name: /Pamięć przeglądarki/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Analityka i reklamy/ })).toBeVisible();
    await expect(page.locator("code", { hasText: "pmc-lang" })).toBeVisible();
  });

  test("link w stopce prowadzi do polityki", async ({ page }) => {
    await page.goto("/laboratorium");
    await page.getByRole("link", { name: "Prywatność" }).click();
    await expect(page).toHaveURL(/\/prywatnosc$/);
    await expect(page.locator("h1")).toHaveText("Polityka prywatności");
  });
});
