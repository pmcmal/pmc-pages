export interface BlogPost {
  slug: string;
  title: string;
  date: string;
  excerpt: string;
  content: string;
  /** Szkic nie pojawia sie na blogu - czeka w panelu na dokonczenie i publikacje. */
  draft: boolean;
}

export function parseFrontmatter(raw: string): { data: Record<string, string>; content: string } {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { data: {}, content: raw };
  const [, frontmatter, content] = match;
  const data: Record<string, string> = {};
  frontmatter.split("\n").forEach((line) => {
    const idx = line.indexOf(":");
    if (idx === -1) return;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    data[key] = value;
  });
  return { data, content: content.trim() };
}

// "*.md" w Vite glob dopasowuje tez "*.en.md" (kropka nie jest specjalna), wiec
// tlumaczenia wykluczamy jawnie w getAllPosts, a czytamy je osobno w getPostTranslation.
const modules = import.meta.glob("/content/blog/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const translationModules = import.meta.glob("/content/blog/*.en.md", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

function readPosts(): BlogPost[] {
  const posts = Object.entries(modules)
    .filter(([path]) => !path.endsWith(".en.md"))
    .map(([path, raw]) => {
      const slug = path.split("/").pop()!.replace(/\.md$/, "");
      const { data, content } = parseFrontmatter(raw);
      return {
        slug,
        title: data.title || slug,
        date: data.date || "",
        excerpt: data.excerpt || "",
        content,
        draft: data.draft === "true",
      };
    });
  return posts.sort((a, b) => (a.date < b.date ? 1 : -1));
}

/**
 * Domyslnie zwraca tylko opublikowane wpisy - blog i strona glowna nie moga
 * pokazac szkicu. Panel admina wola to z `true`, zeby widziec komplet.
 */
export function getAllPosts(includeDrafts = false): BlogPost[] {
  const posts = readPosts();
  return includeDrafts ? posts : posts.filter((p) => !p.draft);
}

/** Szkice czekajace na dokonczenie - uzywane w panelu admina. */
export function getDraftPosts(): BlogPost[] {
  return readPosts().filter((p) => p.draft);
}

export function getPostBySlug(slug: string): BlogPost | undefined {
  return getAllPosts().find((p) => p.slug === slug);
}

// Statyczne tlumaczenie EN, jesli zostalo juz kiedys wygenerowane i zacommitowane
// (patrz translate-blog-post) - zero API call, wczytane od razu z bundla.
export function getPostTranslation(slug: string): BlogPost | undefined {
  const path = `/content/blog/${slug}.en.md`;
  const raw = translationModules[path];
  if (!raw) return undefined;
  const { data, content } = parseFrontmatter(raw);
  return {
    slug,
    title: data.title || slug,
    date: data.date || "",
    excerpt: data.excerpt || "",
    content,
    draft: data.draft === "true",
  };
}

// Dopisuje https:// przed golymi domenami typu "github.com/xxx" (bez protokolu),
// zeby remark-gfm mogl je auto-zlinkowac - GFM z definicji linkuje tylko URL-e
// zaczynajace sie od http(s):// albo www. Wymaga "/" po TLD, zeby nie lapac
// skrotow typu "m.in." czy "np." (nigdy nie maja ukosnika po kropce).
// Istniejace pelne URL-e (np. w <img src="https://xxx.supabase.co/...">) sa
// najpierw wycinane w calosci i zostawiane bez zmian, zeby nie dopasowac
// przypadkiem subdomeny w srodku juz gotowego linku.
export function autoLinkBareDomains(text: string): string {
  const urlPattern = /https?:\/\/[^\s)"'<]+/gi;
  const bareDomainPattern = /\b((?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s)"'<]+)/gi;
  const addProtocol = (m: string) => `https://${m}`;

  let result = "";
  let lastIndex = 0;
  for (const match of text.matchAll(urlPattern)) {
    result += text.slice(lastIndex, match.index).replace(bareDomainPattern, addProtocol);
    result += match[0];
    lastIndex = match.index! + match[0].length;
  }
  result += text.slice(lastIndex).replace(bareDomainPattern, addProtocol);
  return result;
}
