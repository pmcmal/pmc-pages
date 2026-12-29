import { defineConfig } from "vitest/config";
import path from "path";

// Osobny config zamiast vite.config.ts: testy nie potrzebuja wtyczki PWA ani Reacta,
// a import.meta.glob (blog.ts) i alias "@" dzialaja tu tak samo jak w buildzie.
export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  test: {
    include: ["src/**/*.test.ts", "supabase/functions/**/*.test.ts", "scripts/**/*.test.{ts,mjs}"],
    environment: "node",
  },
});
