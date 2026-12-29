import { test, expect } from "./fixtures";

// Gra /e-rower: garaz -> jazda 3D -> pauza -> wynik. WebGL w headless Chromium idzie
// przez SwiftShader (flagi w playwright.config.ts); gdyby mimo to nie ruszylo, gra
// pokazuje komunikat o bledzie i test jest pomijany z opisem, a nie czerwony.
test.describe("/e-rower", () => {
  test("garaz, jazda, pauza i ekran wyniku", async ({ page, isMobile }) => {
    await page.goto("/e-rower");
    await expect(page.locator("h1").first()).toBeVisible();

    await page.getByRole("button", { name: /Jazda testowa/i }).click();

    const noGl = page.getByText("Nie udało się uruchomić grafiki 3D");
    const canvas = page.locator("canvas");
    await expect(canvas.or(noGl)).toBeVisible({ timeout: 15_000 });
    test.skip(await noGl.isVisible(), "WebGL niedostepne w tej przegladarce (SwiftShader wylaczony)");
    await expect(canvas).toBeVisible();

    // HUD: predkosc, bateria i nastepny cel
    await expect(page.getByText("km/h")).toBeVisible();
    await expect(page.getByText(/Następny cel:/)).toBeVisible();

    // kilka sekund jazdy z wcisnietym pedalem (na telefonie jazda sama sie nie rusza - tylko render)
    if (!isMobile) await page.keyboard.down("KeyW");
    await page.waitForTimeout(3000);
    if (!isMobile) await page.keyboard.up("KeyW");

    // Esc -> pauza, Wznow, ponownie Esc
    await page.keyboard.press("Escape");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Wznów" })).toBeFocused();
    await dialog.getByRole("button", { name: "Wznów" }).click();
    await expect(dialog).toBeHidden();

    await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /Wracam/ }).click();

    // koniec jazdy: widok 3D znika, wracamy do ekranu wyniku (strona z naglowkiem)
    await expect(canvas).toHaveCount(0);
    await expect(page.locator("h1").first()).toBeVisible();
  });

  test("dotyk: sterowanie ekranowe pokazuje sie na urzadzeniu dotykowym", async ({ page, isMobile }) => {
    test.skip(!isMobile, "tylko projekt mobilny");
    await page.goto("/e-rower");
    await page.getByRole("button", { name: /Jazda testowa/i }).click();
    const noGl = page.getByText("Nie udało się uruchomić grafiki 3D");
    await expect(page.getByRole("button", { name: "Pedałuj" }).or(noGl)).toBeVisible({ timeout: 15_000 });
    test.skip(await noGl.isVisible(), "WebGL niedostepne w tej przegladarce");
    await expect(page.getByRole("button", { name: "Hamuj" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Pauza" })).toBeVisible();
  });
});
