import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { VitePWA } from "vite-plugin-pwa";
import path from "path";

// Strony, ktore i tak nie dzialaja bez sieci (generatory AI, pogoda, teksty
// piosenek, kalendarz cytatow - wszystko przez edge functions) albo sa za ciezkie
// na precache przy pierwszym wejsciu (Tunel = three.js ~550 kB, klient Supabase,
// markdown bloga). Trafiaja do cache dopiero, gdy ktos je faktycznie otworzy.
// Panel admina nie trafia do cache w ogole.
const PRECACHE_IGNORE = [
  "**/Admin-*.js",
  "**/TunnelGame-*.js",
  "**/client-*.js",
  "**/markdown-*.js",
  "**/PowershellScriptGenerator-*.js",
  "**/PhilosopherCoach-*.js",
  "**/RecipeGenerator-*.js",
  "**/StoryGenerator-*.js",
  "**/ElectronicProjectGenerator-*.js",
  "**/WeatherForecastAI-*.js",
  "**/LyricsFinder-*.js",
  "**/QuoteCalendar-*.js",
  // Skorupy SEO z postbuild-seo.mjs - nawigacje i tak obsluguje index.html.
  "blog/**",
  "placeholder.svg",
];

export default defineConfig(() => ({
  server: {
    host: "::",
    port: 8080,
  },
  build: {
    rollupOptions: {
      output: {
        // react-markdown + remark/rehype (~340 kB) wychodzi jako "index-*.js",
        // tak samo jak glowny bundel. Nazywamy go po imieniu, zeby dalo sie go
        // wykluczyc z precache i zeby raport z builda byl czytelny.
        chunkFileNames: (chunk) =>
          chunk.moduleIds.some((id) => /[\\/]node_modules[\\/]react-markdown[\\/]/.test(id))
            ? "assets/markdown-[hash].js"
            : "assets/[name]-[hash].js",
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      // Rejestracja recznie w main.tsx, tylko w produkcji (w dev SW tylko by przeszkadzal).
      injectRegister: false,
      // Ikony i tak lapie globPatterns - bez tego trafialyby do precache dwa razy.
      includeManifestIcons: false,
      manifest: {
        name: "PMCmalec",
        short_name: "PMCmalec",
        description: "Kolekcja i portfolio projektów Pawła Malca: mini-apki, narzędzia, gry i blog.",
        lang: "pl",
        start_url: "/",
        scope: "/",
        display: "standalone",
        // Domyslny motyw (Y2K, jasny) - patrz metaColor w src/lib/themes.ts.
        theme_color: "#F2F4FA",
        background_color: "#F2F4FA",
        icons: [
          { src: "/pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "/pwa-512x512.png", sizes: "512x512", type: "image/png" },
          { src: "/pwa-maskable-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,svg,ico}"],
        globIgnores: PRECACHE_IGNORE,
        navigateFallback: "/index.html",
        // Nawigacje, ktorych SW nie moze podmienic na SPA: panel, funkcje Vercela
        // oraz pliki generowane po buildzie (sitemap, RSS, robots).
        navigateFallbackDenylist: [/^\/admin/, /^\/api\//, /\.(xml|txt)$/],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Arkusz CSS z Google Fonts zmienia sie rzadko, ale nie jest wersjonowany.
            urlPattern: ({ url }) => url.origin === "https://fonts.googleapis.com",
            handler: "StaleWhileRevalidate",
            options: { cacheName: "google-fonts-stylesheets" },
          },
          {
            urlPattern: ({ url }) => url.origin === "https://fonts.gstatic.com",
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts-webfonts",
              cacheableResponse: { statuses: [0, 200] },
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
          {
            // Dane JSON z public/data (np. cytaty zegara literackiego) - nie sa w
            // precache, a bez nich zegar offline pokazywal "Zegar stanal".
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/data/"),
            handler: "StaleWhileRevalidate",
            options: { cacheName: "site-data" },
          },
          {
            // Reszta chunkow z /assets (nazwy z hashem, wiec CacheFirst jest bezpieczny)
            // - poza panelem admina. Wywolania Supabase (*.supabase.co) celowo nie
            // pasuja do zadnej reguly, wiec zawsze ida prosto do sieci.
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin && url.pathname.startsWith("/assets/") && !url.pathname.includes("/Admin-"),
            handler: "CacheFirst",
            options: {
              cacheName: "lazy-assets",
              expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
