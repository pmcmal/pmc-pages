import { defineConfig, devices } from "@playwright/test";

// Testy dymne na zbudowanej stronie (vite preview), bez sieci zewnetrznej - zapytania
// do Supabase/OpenWeatherMap/fontow sa przechwytywane w e2e/fixtures.ts.
// Lokalnie: BROWSER_PATH wskazuje Chromium/Thorium (Playwright nie zawsze ma wlasny),
// w CI uzywany jest Chromium z "playwright install".
const executablePath = process.env.BROWSER_PATH || undefined;
// E2E_PORT: gdy kilka worktree naraz uruchamia testy, port 4173 bywa zajety cudzym podgladem.
const PORT = Number(process.env.E2E_PORT) || 4173;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    // SW z vite-plugin-pwa cache'owalby odpowiedzi miedzy testami.
    serviceWorkers: "block",
    // i18n wybiera jezyk z navigator.language; testy zakladaja polski interfejs.
    locale: "pl-PL",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], launchOptions: { executablePath, args: ["--mute-audio"] } },
    },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"], launchOptions: { executablePath, args: ["--mute-audio"] } },
    },
  ],
  webServer: {
    command: `pnpm exec vite preview --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: !process.env.CI,
  },
});
