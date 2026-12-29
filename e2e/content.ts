import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";

// Wpis do testow bloga wybierany z content/blog, a nie wpisany na sztywno: zmiana
// nazwy, szkic albo usuniecie jednego wpisu nie moze wywalic CI. Bierzemy najnowszy
// opublikowany wpis, ktory ma tlumaczenie EN (testy sprawdzaja tez przelacznik jezyka).
const BLOG_DIR = join(process.cwd(), "content", "blog");

function field(raw: string, key: string): string {
  const m = raw.match(new RegExp(`^${key}:\\s*(.*)$`, "m"));
  if (!m) return "";
  const v = m[1].trim();
  return /^(["']).*\1$/.test(v) ? v.slice(1, -1).replace(/\\(["\\])/g, "$1") : v;
}

export interface TestPost {
  slug: string;
  title: string;
  titleEn: string;
}

export function pickTestPost(): TestPost {
  const posts = readdirSync(BLOG_DIR)
    .filter((f) => f.endsWith(".md") && !f.endsWith(".en.md"))
    .map((f) => {
      const slug = f.slice(0, -3);
      const raw = readFileSync(join(BLOG_DIR, f), "utf8");
      const enPath = join(BLOG_DIR, `${slug}.en.md`);
      return {
        slug,
        title: field(raw, "title"),
        date: field(raw, "date"),
        draft: field(raw, "draft") === "true",
        titleEn: existsSync(enPath) ? field(readFileSync(enPath, "utf8"), "title") : "",
      };
    })
    .filter((p) => !p.draft && p.titleEn && p.title)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!posts.length) throw new Error("e2e: brak opublikowanego wpisu z tlumaczeniem EN w content/blog");
  const { slug, title, titleEn } = posts[0];
  return { slug, title, titleEn };
}

export const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
