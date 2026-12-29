import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { COLOR_OPTIONS, ICON_OPTIONS } from "../../../src/lib/promote-options";

// Funkcja importuje z deno.land i woła serve() na poziomie modulu, wiec nie da sie jej
// zaimportowac. Czytamy ja jako tekst, wycinamy czesc z czystymi funkcjami (od ALLOWED_ICONS
// do getFile), transpilujemy TypeScriptem i wykonujemy - testy dzialaja na prawdziwym kodzie.
const root = path.resolve(__dirname, "../../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

const fnSource = read("supabase/functions/promote-sandbox-app/index.ts");
const start = fnSource.indexOf("const ALLOWED_ICONS");
const end = fnSource.indexOf("async function getFile");
if (start < 0 || end < 0) throw new Error("Zmienil sie uklad index.ts promote-sandbox-app - popraw wycinanie w tescie");

const js = ts.transpileModule(fnSource.slice(start, end), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None },
}).outputText;

const api = new Function(
  `${js}\nreturn { ALLOWED_ICONS, ALLOWED_COLORS, validateBody, validateDraft, addIconImport, addProjectMetaEntry, insertProjectTranslations, removeSandboxAppEntry, removeRobotsDisallow };`,
)() as {
  ALLOWED_ICONS: string[];
  ALLOWED_COLORS: string[];
  validateBody: (b: Record<string, unknown>) => string | null;
  validateDraft: (d: unknown) => string | null;
  addIconImport: (s: string, icon: string) => string;
  addProjectMetaEntry: (s: string, e: Record<string, string>) => string;
  insertProjectTranslations: (s: string, k: string, a: string, b: string, c: string, d: string) => string;
  removeSandboxAppEntry: (s: string, key: string) => string;
  removeRobotsDisallow: (s: string, p: string) => string;
};

describe("promote-sandbox-app: listy zgodne z promote-options", () => {
  it("ALLOWED_ICONS == klucze ICON_OPTIONS (ten sam zbior i kolejnosc)", () => {
    expect(api.ALLOWED_ICONS).toEqual(Object.keys(ICON_OPTIONS));
  });

  it("ALLOWED_COLORS == COLOR_OPTIONS", () => {
    expect(api.ALLOWED_COLORS).toEqual([...COLOR_OPTIONS]);
  });
});

describe("promote-sandbox-app: kotwice w plikach zrodlowych", () => {
  const index = read("src/pages/Index.tsx");
  const i18n = read("src/i18n.ts");
  const sandbox = read("src/lib/sandbox-apps.ts");
  const robots = read("public/robots.txt");

  it("Index.tsx: import z lucide-react i tablica projectsMeta", () => {
    expect(index).toMatch(/import\s*\{([^}]*)\}\s*from\s*"lucide-react";/);
    expect(index).toMatch(/(const projectsMeta: ProjectMeta\[\] = \[)([\s\S]*?)(\n\];)/);
  });

  it("i18n.ts: granica pl/en oraz blok projects przed footer w obu jezykach", () => {
    const idx = i18n.indexOf("\n  en: {\n");
    expect(idx).toBeGreaterThan(0);
    const projectsBlock = /(\s*projects:\s*\{)([\s\S]*?)(\n(\s*)\},\n\s*footer:)/;
    expect(i18n.slice(0, idx)).toMatch(projectsBlock);
    expect(i18n.slice(idx)).toMatch(projectsBlock);
  });

  it("sandbox-apps.ts: wpisy maja forme { \\n key: ..., \\n },", () => {
    expect(sandbox).toMatch(/\{\s*\n\s*key:\s*"([^"]+)"[\s\S]*?\n\s*\},/);
    expect(sandbox).toMatch(/\];/);
  });

  it("robots.txt: kazda apka z piaskownicy ma linie Disallow", () => {
    for (const m of sandbox.matchAll(/path:\s*"([^"]+)"/g)) {
      expect(robots, m[1]).toContain(`\nDisallow: ${m[1]}`);
    }
  });

  it("pelny przebieg na prawdziwych plikach nie rzuca wyjatku", () => {
    const sandboxKey = /key:\s*"([^"]+)"/.exec(sandbox)![1];
    const sandboxPath = /path:\s*"([^"]+)"/.exec(sandbox)![1];
    const icon = "Rocket";
    const newIndex = api.addProjectMetaEntry(api.addIconImport(index, icon), {
      key: "testowaApka",
      path: sandboxPath,
      icon,
      accent: "text-sky-500 bg-sky-500/10",
      bar: "bg-sky-500",
      category: "other",
    });
    expect(newIndex).toContain('key: "testowaApka"');
    const newI18n = api.insertProjectTranslations(i18n, "testowaApka", "Tytul", "Opis", "Title", "Desc");
    expect(newI18n.match(/testowaApka: \{ title:/g)).toHaveLength(2);
    expect(api.removeSandboxAppEntry(sandbox, sandboxKey)).not.toContain(`key: "${sandboxKey}"`);
    expect(api.removeRobotsDisallow(robots, sandboxPath)).not.toContain(`Disallow: ${sandboxPath}\n`);
  });
});

describe("promote-sandbox-app: przepisywanie zrodel", () => {
  it("addIconImport dopisuje ikone raz", () => {
    const src = 'import {\n  Code,\n  Cpu,\n} from "lucide-react";\nx';
    const once = api.addIconImport(src, "Rocket");
    expect(once).toContain("Rocket");
    expect(api.addIconImport(once, "Rocket")).toBe(once);
    expect(api.addIconImport(src, "Code")).toBe(src);
  });

  it("addIconImport rzuca bez importu lucide-react", () => {
    expect(() => api.addIconImport("nic", "Rocket")).toThrow();
  });

  it("addProjectMetaEntry dodaje wpis na koncu tablicy i odmawia duplikatu", () => {
    const src = 'const projectsMeta: ProjectMeta[] = [\n  { key: "a", path: "/a" },\n];\n';
    const entry = { key: "b", path: "/b", icon: "Code", accent: "x", bar: "y", category: "ai" };
    const out = api.addProjectMetaEntry(src, entry);
    expect(out).toContain('{ key: "b", path: "/b", icon: Code');
    expect(out.indexOf('key: "a"')).toBeLessThan(out.indexOf('key: "b"'));
    expect(() => api.addProjectMetaEntry(out, entry)).toThrow(/juz/);
  });

  it("insertProjectTranslations escapuje cudzyslowy i backslashe", () => {
    const src =
      'x\n  pl: {\n    projects: {\n      a: { title: "A", description: "a" },\n    },\n    footer: {}\n  },\n  en: {\n    projects: {\n      a: { title: "A", description: "a" },\n    },\n    footer: {}\n  },\n';
    const out = api.insertProjectTranslations(src, "b", 'Tytul "x"', "C:\\temp", "T", "D");
    expect(out).toContain('b: { title: "Tytul \\"x\\"", description: "C:\\\\temp" },');
    expect(() => api.insertProjectTranslations(out, "b", "t", "d", "t", "d")).toThrow(/juz/);
  });

  it("removeSandboxAppEntry usuwa tylko wskazany wpis; rzuca gdy brak", () => {
    const src =
      'export const sandboxApps = [\n  {\n    key: "a",\n    path: "/a",\n  },\n\n  {\n    key: "b",\n    path: "/b",\n  },\n];\n';
    const out = api.removeSandboxAppEntry(src, "a");
    expect(out).not.toContain('key: "a"');
    expect(out).toContain('key: "b"');
    expect(() => api.removeSandboxAppEntry(src, "zzz")).toThrow();
    expect(api.removeSandboxAppEntry(out, "b")).toMatch(/\[\s*\];/);
  });

  it("removeRobotsDisallow usuwa linie ze wszystkich sekcji i rzuca gdy brak", () => {
    const src = "User-agent: *\nDisallow: /admin\nDisallow: /galeria\n\nUser-agent: X\nDisallow: /galeria\n";
    const out = api.removeRobotsDisallow(src, "/galeria");
    expect(out).not.toContain("galeria");
    expect(out).toContain("Disallow: /admin");
    expect(() => api.removeRobotsDisallow(src, "/nie-ma")).toThrow();
  });

  it("removeRobotsDisallow nie ucina dluzszej sciezki o tym samym prefiksie", () => {
    const src = "User-agent: *\nDisallow: /gal\nDisallow: /galeria\n";
    const out = api.removeRobotsDisallow(src, "/gal");
    expect(out).toBe("User-agent: *\nDisallow: /galeria\n");
  });

  it("removeRobotsDisallow usuwa linie ze spacja albo komentarzem na koncu", () => {
    const src = "User-agent: *\nDisallow: /galeria   # piaskownica\r\nDisallow: /x\n";
    expect(api.removeRobotsDisallow(src, "/galeria")).toBe("User-agent: *\r\nDisallow: /x\n");
  });
});

describe("promote-sandbox-app: walidacja wejscia", () => {
  const ok = {
    key: "mojaApka",
    sandboxKey: "moja-apka",
    path: "/moja-apka",
    icon: "Rocket",
    color: "sky",
    category: "ai",
    titlePl: "T",
    descriptionPl: "D",
    titleEn: "T",
    descriptionEn: "D",
  };

  it("poprawne body przechodzi", () => {
    expect(api.validateBody(ok)).toBeNull();
  });

  it.each([
    ["key", { key: "1abc" }],
    ["key z cudzyslowem", { key: 'a"b' }],
    ["sandboxKey", { sandboxKey: "Moja_Apka" }],
    ["path bez ukosnika", { path: "moja" }],
    ["path z podkatalogiem", { path: "/a/b" }],
    ["nieznana ikona", { icon: "Evil" }],
    ["nieznany kolor", { color: "chartreuse" }],
    ["category", { category: "x" }],
    ["pusty tytul", { titlePl: "  " }],
    ["za dlugi opis", { descriptionEn: "x".repeat(201) }],
  ])("odrzuca: %s", (_n, patch) => {
    expect(api.validateBody({ ...ok, ...patch })).not.toBeNull();
  });

  it("validateDraft: slug, tytul, tresc, dlugosc", () => {
    expect(api.validateDraft(undefined)).toBeNull();
    expect(api.validateDraft({ slug: "ok-1", title: "t", content: "c" })).toBeNull();
    expect(api.validateDraft({ slug: "Zly Slug", title: "t", content: "c" })).not.toBeNull();
    expect(api.validateDraft({ slug: "ok", title: " ", content: "c" })).not.toBeNull();
    expect(api.validateDraft({ slug: "ok", title: "t", content: "" })).not.toBeNull();
    expect(api.validateDraft({ slug: "ok", title: "t", content: "x".repeat(20001) })).not.toBeNull();
  });
});
