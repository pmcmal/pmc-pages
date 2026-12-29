import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { resources } from "@/i18n";
import {
  PALETTE_PAGES,
  buildItems,
  filterItem,
  isOpenShortcut,
  normalizeText,
  parseTerminalCommand,
  terminalAnswerKey,
  type KeyInfo,
} from "./command-palette";
import { VISUAL_THEMES } from "./themes";

const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

type Tree = { [k: string]: string | Tree };
const lookup = (tree: Tree, key: string): string | undefined => {
  let cur: string | Tree | undefined = tree;
  for (const part of key.split(".")) cur = typeof cur === "object" ? cur[part] : undefined;
  return typeof cur === "string" ? cur : undefined;
};
const tFor = (lang: "pl" | "en") => (key: string, opts?: Record<string, unknown>) => {
  const raw = lookup(resources[lang].translation as Tree, key) ?? `MISSING:${key}`;
  return raw.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(opts?.[k] ?? ""));
};

const posts = [
  { slug: "a", title: "Pierwszy wpis" },
  { slug: "b", title: "Szkic", draft: true },
];

describe("PALETTE_PAGES", () => {
  it("pokrywa trasy z App.tsx poza /blog/:slug, * i Disallow z robots.txt", () => {
    const routes = [...read("src/App.tsx").matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]);
    const hidden = new Set([...read("public/robots.txt").matchAll(/^Disallow: (\S+)/gm)].map((m) => m[1]));
    const expected = routes.filter((r) => !hidden.has(r) && r !== "*" && !r.includes(":")).sort();
    expect(PALETTE_PAGES.map((p) => p.path).sort()).toEqual(expected);
  });

  it("pokrywa kafelki z Index.tsx", () => {
    const tiles = [...read("src/pages/Index.tsx").matchAll(/key: "(\w+)", path: "([^"]+)"/g)];
    expect(tiles.length).toBeGreaterThan(10);
    for (const [, key, p] of tiles) {
      expect(PALETTE_PAGES.find((x) => x.path === p)?.titleKey, p).toBe(`projects.${key}.title`);
    }
  });

  it("kazdy tytul ma tlumaczenie PL i EN", () => {
    for (const lang of ["pl", "en"] as const) {
      const t = tFor(lang);
      for (const page of PALETTE_PAGES) expect(t(page.titleKey), page.titleKey).not.toMatch(/^MISSING/);
    }
  });
});

describe("buildItems", () => {
  const input = { lang: "pl", t: tFor("pl"), posts, currentTheme: "luna" as const };
  const items = buildItems(input);

  it("zawiera wszystkie cztery grupy", () => {
    expect(new Set(items.map((i) => i.group))).toEqual(new Set(["pages", "blog", "themes", "settings"]));
  });

  it("pomija szkice w grupie Blog", () => {
    const blog = items.filter((i) => i.group === "blog");
    expect(blog.map((i) => i.action)).toEqual([{ type: "navigate", to: "/blog/a" }]);
  });

  it("nie proponuje aktualnego motywu, reszte tak", () => {
    const themes = items.filter((i) => i.group === "themes");
    expect(themes).toHaveLength(VISUAL_THEMES.length - 1);
    expect(themes.some((i) => i.id === "theme:luna")).toBe(false);
  });

  it("id sa unikalne", () => {
    const ids = items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("jezyk: proponuje ten drugi, w jezyku interfejsu", () => {
    const pl = items.find((i) => i.id === "lang:en");
    expect(pl?.label).toBe("Przełącz język na angielski");
    const en = buildItems({ ...input, lang: "en", t: tFor("en") }).find((i) => i.id === "lang:pl");
    expect(en?.label).toBe("Switch language to Polish");
    expect(en?.action).toEqual({ type: "lang", lang: "pl" });
  });
});

describe("filterItem", () => {
  it("ignoruje polskie znaki i wielkosc liter", () => {
    expect(normalizeText("Łódź Żółć")).toBe("lodz zolc");
    expect(filterItem("x", "przelacz", ["Przełącz język"])).toBeGreaterThan(0);
  });

  it("wymaga wszystkich slow, w dowolnej kolejnosci", () => {
    expect(filterItem("id", "zegar lit", ["Zegar literacki"])).toBeGreaterThan(0);
    expect(filterItem("id", "literacki zegar", ["Zegar literacki"])).toBeGreaterThan(0);
    expect(filterItem("id", "zegar tunel", ["Zegar literacki"])).toBe(0);
  });

  it("trafienie na poczatku etykiety jest wyzej niz w srodku", () => {
    const start = filterItem("a", "blog", ["Blog"]);
    const mid = filterItem("b", "blog", ["Wpis o blogu"]);
    expect(start).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(0);
  });

  it("pusta fraza pasuje do wszystkiego, szukanie po slowie kluczowym tez dziala", () => {
    expect(filterItem("id", "  ", ["Cokolwiek"])).toBe(1);
    expect(filterItem("id", "paper", ["Papier", "Paper"])).toBeGreaterThan(0);
  });
});

describe("komendy terminalowe", () => {
  it("rozpoznaje sudo, ls, whoami i help (takze z argumentami i wielkimi literami)", () => {
    expect(parseTerminalCommand("sudo")).toBe("sudo");
    expect(parseTerminalCommand("  LS -la ")).toBe("ls");
    expect(parseTerminalCommand("sudo rm -rf /")).toBe("sudo");
    expect(parseTerminalCommand("whoami")).toBe("whoami");
    expect(parseTerminalCommand("help me")).toBe("help");
  });

  it("zwykle frazy nie sa komendami", () => {
    expect(parseTerminalCommand("")).toBeNull();
    expect(parseTerminalCommand("tunel")).toBeNull();
    expect(parseTerminalCommand("lsd")).toBeNull();
    expect(parseTerminalCommand("blog help")).toBeNull();
  });

  it("kazda komenda ma odpowiedz PL i EN", () => {
    for (const cmd of ["sudo", "ls", "whoami", "help"] as const) {
      for (const lang of ["pl", "en"] as const) {
        expect(tFor(lang)(terminalAnswerKey(cmd)), `${lang}.${cmd}`).not.toMatch(/^MISSING/);
      }
    }
  });
});

describe("isOpenShortcut", () => {
  const base: KeyInfo = { key: "", ctrlKey: false, metaKey: false, altKey: false, inEditable: false };
  it("Ctrl+K i Cmd+K otwieraja takze w polu tekstowym", () => {
    expect(isOpenShortcut({ ...base, key: "k", ctrlKey: true, inEditable: true })).toBe(true);
    expect(isOpenShortcut({ ...base, key: "K", metaKey: true })).toBe(true);
  });
  it("sam K nie otwiera, Alt+Ctrl+K tez nie", () => {
    expect(isOpenShortcut({ ...base, key: "k" })).toBe(false);
    expect(isOpenShortcut({ ...base, key: "k", ctrlKey: true, altKey: true })).toBe(false);
  });
  it('"/" otwiera tylko poza polami edycji', () => {
    expect(isOpenShortcut({ ...base, key: "/" })).toBe(true);
    expect(isOpenShortcut({ ...base, key: "/", inEditable: true })).toBe(false);
    expect(isOpenShortcut({ ...base, key: "/", ctrlKey: true })).toBe(false);
  });
  it("ignoruje zdarzenia juz obsluzone i kompozycje IME", () => {
    expect(isOpenShortcut({ ...base, key: "k", ctrlKey: true, defaultPrevented: true })).toBe(false);
    expect(isOpenShortcut({ ...base, key: "/", isComposing: true })).toBe(false);
  });
});
