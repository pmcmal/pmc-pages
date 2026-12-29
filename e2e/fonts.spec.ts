import { test, expect } from "./fixtures";

// Kroje sa self-hostowane (Fontsource) - zadne zapytanie nie moze isc do Google
// (RODO + wydajnosc), a kroj motywu ma sie faktycznie zaladowac z naszego origin.
// Fixture abortuje caly ruch zewnetrzny, wiec tu sprawdzamy, ze NIE BYLO proby.
const THEMES: { id: string; family: string }[] = [
  { id: "y2k", family: "Orbitron Variable" },
  { id: "terminal", family: "JetBrains Mono Variable" },
  { id: "papier", family: "Fraunces Variable" },
  { id: "synthwave", family: "Audiowide" },
];

for (const { id, family } of THEMES) {
  test(`fonty self-hostowane: motyw ${id}`, async ({ page }) => {
    const googleRequests: string[] = [];
    page.on("request", (req) => {
      if (/fonts\.(googleapis|gstatic)\.com/.test(req.url())) googleRequests.push(req.url());
    });
    await page.addInitScript((theme) => localStorage.setItem("visual-theme", theme), id);
    await page.goto("/");
    await expect(page.locator("h1").first()).toBeVisible();
    // Dynamiczny import CSS + pobranie woff2 chwile trwa - czekamy na faktyczny stan.
    await expect
      .poll(() => page.evaluate(async (f) => {
        await document.fonts.load(`16px "${f}"`, "Zażółć gęślą jaźń");
        return document.fonts.check(`16px "${f}"`);
      }, family))
      .toBe(true);
    await expect
      .poll(() => page.evaluate(async () => {
        await document.fonts.load('16px "Inter Variable"', "Zażółć gęślą jaźń");
        return document.fonts.check('16px "Inter Variable"');
      }))
      .toBe(true);
    expect(googleRequests, "zapytania do Google Fonts").toEqual([]);
  });
}
