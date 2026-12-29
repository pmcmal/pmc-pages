import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { autoLinkBareDomains, getAllPosts, getDraftPosts, getPostBySlug, getPostTranslation, parseFrontmatter } from "./blog";

const BLOG_DIR = path.resolve(__dirname, "../../content/blog");
const files = fs.readdirSync(BLOG_DIR).filter((f) => f.endsWith(".md"));
const plFiles = files.filter((f) => !f.endsWith(".en.md"));
const enFiles = files.filter((f) => f.endsWith(".en.md"));

describe("integralnosc tresci bloga", () => {
  const all = getAllPosts(true);

  it("kazdy wpis PL ma tytul, date ISO i zajawke", () => {
    expect(all.length).toBe(plFiles.length);
    for (const p of all) {
      expect(p.title, p.slug).not.toBe("");
      expect(p.title, `${p.slug}: brak title we frontmatter`).not.toBe(p.slug);
      expect(p.date, p.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isNaN(Date.parse(p.date)), p.slug).toBe(false);
      expect(p.excerpt.length, `${p.slug}: pusta zajawka`).toBeGreaterThan(0);
      expect(p.content.length, `${p.slug}: pusta tresc`).toBeGreaterThan(0);
    }
  });

  it("sluga nie zawieraja .en ani spacji", () => {
    for (const p of all) expect(p.slug).toMatch(/^[^\s]+$/);
    expect(all.some((p) => p.slug.endsWith(".en"))).toBe(false);
  });

  it("sluga sa unikalne", () => {
    const slugs = all.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("getAllPosts wyklucza szkice, a getDraftPosts je zwraca", () => {
    const published = getAllPosts();
    expect(published.every((p) => !p.draft)).toBe(true);
    expect(published.length + getDraftPosts().length).toBe(all.length);
  });

  it("getAllPosts nie zwraca tlumaczen *.en.md", () => {
    expect(all.length).toBe(plFiles.length);
    expect(all.some((p) => p.slug.endsWith(".en"))).toBe(false);
  });

  it("wpisy sa posortowane malejaco po dacie", () => {
    const dates = all.map((p) => p.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it("kazde tlumaczenie <slug>.en.md ma oryginal PL", () => {
    for (const f of enFiles) {
      const slug = f.replace(/\.en\.md$/, "");
      expect(plFiles, `brak oryginalu dla ${f}`).toContain(`${slug}.md`);
    }
  });

  it("getPostTranslation zwraca tlumaczenie z tytulem i data, a dla braku undefined", () => {
    for (const f of enFiles) {
      const slug = f.replace(/\.en\.md$/, "");
      const t = getPostTranslation(slug);
      expect(t, slug).toBeDefined();
      expect(t!.slug).toBe(slug);
      expect(t!.title).not.toBe(slug);
      expect(t!.excerpt.length).toBeGreaterThan(0);
    }
    expect(getPostTranslation("nie-ma-takiego")).toBeUndefined();
  });

  it("tlumaczenie ma te sama date co oryginal", () => {
    for (const f of enFiles) {
      const slug = f.replace(/\.en\.md$/, "");
      expect(getPostTranslation(slug)!.date, slug).toBe(getPostBySlug(slug)?.date ?? getPostTranslation(slug)!.date);
    }
  });

  it("getPostBySlug zwraca opublikowany wpis, undefined dla nieznanego", () => {
    const first = getAllPosts()[0];
    expect(getPostBySlug(first.slug)).toEqual(first);
    expect(getPostBySlug("nie-ma")).toBeUndefined();
  });
});

describe("parseFrontmatter", () => {
  it("parsuje pola i zwraca tresc", () => {
    const r = parseFrontmatter("---\ntitle: Tytul\ndate: 2026-01-02\n---\n\nTresc\n");
    expect(r.data).toEqual({ title: "Tytul", date: "2026-01-02" });
    expect(r.content).toBe("Tresc");
  });

  it("brak frontmatter -> caly tekst jako tresc", () => {
    expect(parseFrontmatter("Sama tresc")).toEqual({ data: {}, content: "Sama tresc" });
  });

  it("dwukropek w wartosci zostaje (dzieli po pierwszym)", () => {
    const r = parseFrontmatter("---\ntitle: DNA: dlaczego to zrobilem\n---\nx");
    expect(r.data.title).toBe("DNA: dlaczego to zrobilem");
  });

  it("zdejmuje cudzyslowy pojedyncze i podwojne, zachowuje wewnetrzne", () => {
    const r = parseFrontmatter(`---\na: "Cytat: x"\nb: 'to jest ok'\nc: "on powiedzial \\"hej\\""\n---\nx`);
    expect(r.data.a).toBe("Cytat: x");
    expect(r.data.b).toBe("to jest ok");
    expect(r.data.c).toContain("hej");
  });

  it("niesparowany cudzyslow zostaje", () => {
    expect(parseFrontmatter('---\na: "abc\n---\nx').data.a).toBe('"abc');
  });

  it("CRLF we frontmatter nie psuje wartosci", () => {
    const r = parseFrontmatter("---\r\ntitle: Tytul\r\ndraft: true\r\n---\r\nTresc");
    expect(r.data.title).toBe("Tytul");
    expect(r.data.draft).toBe("true");
    expect(r.content).toBe("Tresc");
  });

  it("linie bez dwukropka sa pomijane", () => {
    expect(parseFrontmatter("---\nsmieci\ntitle: x\n---\ny").data).toEqual({ title: "x" });
  });

  it("pusta wartosc", () => {
    expect(parseFrontmatter("---\ntitle:\n---\ny").data.title).toBe("");
  });
});

describe("autoLinkBareDomains", () => {
  it("dopisuje https:// przed golymi domenami z sciezka", () => {
    expect(autoLinkBareDomains("zobacz github.com/pmcmal/repo")).toBe("zobacz https://github.com/pmcmal/repo");
  });

  it("nie rusza pelnych URL-i", () => {
    const t = "https://github.com/x/y oraz http://a.pl/b";
    expect(autoLinkBareDomains(t)).toBe(t);
  });

  it("nie rusza subdomen wewnatrz atrybutow src", () => {
    const t = '<img src="https://xxx.supabase.co/storage/a.png">';
    expect(autoLinkBareDomains(t)).toBe(t);
  });

  it("nie lapie skrotow ani domen bez ukosnika", () => {
    const t = "m.in. np. example.com oraz e.g. cos";
    expect(autoLinkBareDomains(t)).toBe(t);
  });

  it("nie lapie adresow e-mail bez sciezki", () => {
    const t = "pisz na jan@example.com";
    expect(autoLinkBareDomains(t)).toBe(t);
  });

  it("zostawia nawias zamykajacy poza linkiem", () => {
    expect(autoLinkBareDomains("(github.com/x/y)")).toBe("(https://github.com/x/y)");
  });

  it("tekst z URL-em i golymi domenami naraz", () => {
    expect(autoLinkBareDomains("https://a.pl/x i b.pl/y")).toBe("https://a.pl/x i https://b.pl/y");
  });

  it("pusty tekst", () => {
    expect(autoLinkBareDomains("")).toBe("");
  });

  it("jest idempotentne", () => {
    const once = autoLinkBareDomains("zobacz github.com/x/y");
    expect(autoLinkBareDomains(once)).toBe(once);
  });
});
