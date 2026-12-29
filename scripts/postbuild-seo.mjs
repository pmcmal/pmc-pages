// SEO po `vite build`: sitemap.xml, rss.xml i statyczne "skorupy" HTML dla
// wpisow bloga. Strona jest czystym SPA, wiec bez tego crawler i podglad linku
// (Messenger, Facebook, LinkedIn) widza tylko ogolne <title> i og:* z index.html.
//
// To samo dla kazdej trasy z src/App.tsx (apki, laboratorium, panel): bez
// skorupy crawler dostawal pod /narzedzia czy /tunel ten sam ogolny index.html
// (tytul "PMCmalec", ogolny opis, brak canonical) - 16 identycznych stron.
//
// Skorupa = kopia dist/index.html z podmienionymi meta tagami + <noscript> ze
// streszczeniem wpisu. React startuje na niej normalnie (ten sam bundle), wiec
// to nie jest SSR - tylko poprawna glowka i tresc dla botow bez JS.
//
// Vercel najpierw sprawdza system plikow, a dopiero potem stosuje rewrite
// z vercel.json. Zeby nie polegac na tym, czy /blog/<slug> (bez ukosnika)
// trafi w katalogowy index.html, vercel.json ma jawne rewrite /blog i
// /blog/:slug na te pliki, a reszta tras ma rewrite /:path -> /:path/index.html.
// vercel.json celowo NIE ma juz catch-all na /index.html: rewrite do pliku,
// ktorego nie ma, przechodzil do catch-all i kazdy zly adres dawal 200
// (soft 404). Teraz nieznana trasa, slug albo szkic -> Vercel zwraca prawdziwe
// 404 z dist/404.html, czyli ta sama SPA z noindex (pokaze "nie znaleziono").
// Dlatego kazda trasa z App.tsx MUSI miec plik - skrypt sprawdza to na koncu.
//
// Celowo bez zaleznosci - czyste node:fs, zeby dzialalo w CI bez instalacji.

import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const BLOG_DIR = join(ROOT, "content", "blog");
const SITE = "https://pmcmalec.vercel.app";
const SITE_NAME = "PMCmalec";

// --- frontmatter: to samo co src/lib/blog.ts (+ odescapowanie wartosci w cudzyslowie,
// ktore zapisuje _shared/frontmatter.ts w edge functions) ---------------------------

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { data: {}, content: raw };
  const [, frontmatter, content] = match;
  const data = {};
  for (const line of frontmatter.split("\n")) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      value = value.slice(1, -1).replace(/\\(["\\])/g, "$1");
    } else if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
      value = value.slice(1, -1);
    }
    data[key] = value;
  }
  return { data, content: content.trim() };
}

function readPosts() {
  return readdirSync(BLOG_DIR)
    .filter((f) => f.endsWith(".md") && !f.endsWith(".en.md"))
    .map((f) => {
      const slug = f.replace(/\.md$/, "");
      const { data, content } = parseFrontmatter(readFileSync(join(BLOG_DIR, f), "utf8"));
      return {
        slug,
        title: data.title || slug,
        date: data.date || "",
        excerpt: data.excerpt || "",
        content,
        draft: data.draft === "true",
      };
    })
    .filter((p) => !p.draft)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

// --- apki: sciezki z projectsMeta (Index.tsx) minus piaskownica i panel ------------

function readPromotedPaths() {
  const index = readFileSync(join(ROOT, "src", "pages", "Index.tsx"), "utf8");
  const block = index.match(/const projectsMeta: ProjectMeta\[\] = \[([\s\S]*?)\n\];/);
  if (!block) throw new Error("postbuild-seo: nie znaleziono projectsMeta w Index.tsx");
  const paths = [...block[1].matchAll(/path:\s*"([^"]+)"/g)].map((m) => m[1]);

  const sandbox = readFileSync(join(ROOT, "src", "lib", "sandbox-apps.ts"), "utf8");
  const sandboxPaths = new Set([...sandbox.matchAll(/path:\s*"([^"]+)"/g)].map((m) => m[1]));
  return paths.filter((p) => !sandboxPaths.has(p) && !p.startsWith("/admin"));
}

// --- metadane tras: tytul i opis z i18n (PL) dla kazdej apki ------------------------

const camelKey = (key) => key.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

// Wartosci w i18n.ts to zwykle literaly "..." - wystarczy odescapowac \" i \\.
const unquote = (v) => v.replace(/\\(["\\])/g, "$1");

function readAppMeta() {
  const index = readFileSync(join(ROOT, "src", "pages", "Index.tsx"), "utf8");
  const block = index.match(/const projectsMeta: ProjectMeta\[\] = \[([\s\S]*?)\n\];/);
  const entries = [...block[1].matchAll(/key:\s*"([^"]+)",\s*path:\s*"([^"]+)"/g)].map((m) => ({
    key: m[1],
    path: m[2],
  }));

  // Pierwszy blok "projects: {" w i18n.ts to PL (EN jest drugi).
  const i18n = readFileSync(join(ROOT, "src", "i18n.ts"), "utf8");
  const start = i18n.indexOf("projects: {");
  const pl = i18n.slice(start, i18n.indexOf("footer:", start));
  const texts = new Map(
    [...pl.matchAll(/^\s*([A-Za-z0-9_]+): \{ title: "((?:[^"\\]|\\.)*)", description: "((?:[^"\\]|\\.)*)" \}/gm)].map(
      (m) => [m[1], { title: unquote(m[2]), description: unquote(m[3]) }],
    ),
  );

  const sandbox = readFileSync(join(ROOT, "src", "lib", "sandbox-apps.ts"), "utf8");
  const sandboxApps = [
    ...sandbox.matchAll(/title:\s*"((?:[^"\\]|\\.)*)",\s*description:\s*"((?:[^"\\]|\\.)*)",\s*path:\s*"([^"]+)"/g),
  ].map((m) => ({ path: m[3], title: unquote(m[1]), description: unquote(m[2]), noindex: true }));

  const meta = new Map();
  for (const { key, path } of entries) {
    const t = texts.get(camelKey(key));
    if (t) meta.set(path, t);
  }
  for (const app of sandboxApps) meta.set(app.path, app);

  // /laboratorium nie jest kafelkiem - tytul i podtytul z sekcji "lab" (PL).
  const lab = i18n.match(/lab: \{\s*title: "((?:[^"\\]|\\.)*)",\s*subtitle: "((?:[^"\\]|\\.)*)"/);
  if (lab) meta.set("/laboratorium", { title: unquote(lab[1]), description: unquote(lab[2]) });

  // /prywatnosc - tytul i opis z sekcji "privacy" (PL).
  const privacy = i18n.match(/privacy: \{\s*metaTitle: "((?:[^"\\]|\\.)*)",\s*metaDescription: "((?:[^"\\]|\\.)*)"/);
  if (privacy) meta.set("/prywatnosc", { title: unquote(privacy[1]), description: unquote(privacy[2]) });
  return meta;
}

// Statyczne trasy z App.tsx (bez "/", "*" i parametrow typu /blog/:slug).
function readRoutes() {
  const app = readFileSync(join(ROOT, "src", "App.tsx"), "utf8");
  const all = [...app.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]);
  // Kazdy <Route musi dac sie sparsowac - trasa zapisana inaczej (apostrofy,
  // path={...}) nie dostalaby skorupy i na Vercelu dalaby 404, a vite preview
  // (e2e) tego nie pokaze, bo ma wlasny SPA fallback.
  const total = (app.match(/<Route[\s>]/g) ?? []).length;
  if (total !== all.length) {
    throw new Error(`postbuild-seo: App.tsx ma ${total} <Route>, sparsowano ${all.length} - zapisz path="..." w jednej linii`);
  }
  const routes = all.filter((p) => p !== "/" && p !== "*" && !p.startsWith("/blog"));
  // vercel.json przepisuje tylko jeden segment bez kropki (/:path -> /:path/index.html).
  const bad = routes.filter((p) => !/^\/[^/.:*]+$/.test(p));
  if (bad.length) {
    throw new Error(`postbuild-seo: trasy ${bad.join(", ")} nie pasuja do rewrite w vercel.json - dodaj tam regule`);
  }
  return routes;
}

// Sciezki wylaczone w robots.txt (piaskownica, panel) - ich skorupy dostaja noindex.
function readDisallowed() {
  const robots = readFileSync(join(ROOT, "public", "robots.txt"), "utf8");
  return new Set([...robots.matchAll(/^Disallow:\s*(\S+)/gm)].map((m) => m[1]));
}

// --- pomocnicze ---------------------------------------------------------------------

const escapeXml = (s) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const escapeHtml = escapeXml;

const postUrl = (slug) => `${SITE}/blog/${encodeURIComponent(slug)}`;

// RFC 822 dla RSS; data z frontmattera to sam dzien (YYYY-MM-DD) - przyjmujemy poludnie UTC,
// zeby strefa czasowa czytnika nie przesunela wpisu na poprzedni dzien.
function rfc822(date) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T12:00:00Z`) : new Date(date);
  return Number.isNaN(d.getTime()) ? new Date().toUTCString() : d.toUTCString();
}

// Markdown -> zwykly tekst do <noscript> i meta description. Nie musi byc idealny,
// ma tylko nie wypuscic znacznikow i skladni markdownu.
function markdownToText(md) {
  return md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/[*_~`|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(text, max) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

// --- sitemap.xml -------------------------------------------------------------------

function buildSitemap(posts, appPaths) {
  const newest = posts[0]?.date;
  const entries = [
    { loc: `${SITE}/`, lastmod: newest, priority: "1.0" },
    { loc: `${SITE}/blog`, lastmod: newest, priority: "0.8" },
    { loc: `${SITE}/laboratorium`, priority: "0.4" },
    { loc: `${SITE}/prywatnosc`, priority: "0.2" },
    ...appPaths.map((p) => ({ loc: `${SITE}${p}`, priority: "0.7" })),
    ...posts.map((p) => ({ loc: postUrl(p.slug), lastmod: p.date, priority: "0.6" })),
  ];
  const body = entries
    .map(
      (e) =>
        `  <url>\n    <loc>${escapeXml(e.loc)}</loc>\n` +
        (e.lastmod ? `    <lastmod>${escapeXml(e.lastmod)}</lastmod>\n` : "") +
        `    <priority>${e.priority}</priority>\n  </url>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

// --- rss.xml (wpisy PL) --------------------------------------------------------------

function buildRss(posts) {
  const items = posts
    .map((p) => {
      const url = postUrl(p.slug);
      const description = p.excerpt || truncate(markdownToText(p.content), 300);
      return [
        "    <item>",
        `      <title>${escapeXml(p.title)}</title>`,
        `      <link>${escapeXml(url)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(url)}</guid>`,
        `      <pubDate>${rfc822(p.date)}</pubDate>`,
        `      <description>${escapeXml(description)}</description>`,
        "    </item>",
      ].join("\n");
    })
    .join("\n");
  const lastBuild = posts[0] ? rfc822(posts[0].date) : new Date().toUTCString();
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${SITE_NAME} - blog</title>
    <link>${SITE}/blog</link>
    <description>Notatki Pawła Malca o projektach, DAP-ach i drobnych narzędziach.</description>
    <language>pl</language>
    <lastBuildDate>${lastBuild}</lastBuildDate>
    <atom:link href="${SITE}/rss.xml" rel="self" type="application/rss+xml" />
${items}
  </channel>
</rss>
`;
}

// --- skorupy HTML wpisow --------------------------------------------------------------

function setMeta(html, attr, key, value) {
  const re = new RegExp(`<meta\\s+${attr}="${key}"\\s+content="[^"]*"\\s*/?>`);
  const tag = `<meta ${attr}="${key}" content="${escapeHtml(value)}" />`;
  if (re.test(html)) return html.replace(re, () => tag);
  return addToHead(html, tag);
}

// Dokleja tag przed </head> z tym samym wcieciem co reszta glowki.
function addToHead(html, tag) {
  return html.replace(/\n?[ \t]*<\/head>/, () => `\n    ${tag}\n  </head>`);
}

function buildPostShell(template, post) {
  const url = postUrl(post.slug);
  const text = markdownToText(post.content);
  const description = truncate(post.excerpt || text, 200);
  const title = `${post.title} — ${SITE_NAME}`;

  let html = template.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
  html = setMeta(html, "name", "description", description);
  html = setMeta(html, "property", "og:title", post.title);
  html = setMeta(html, "property", "og:description", description);
  html = setMeta(html, "property", "og:type", "article");
  html = setMeta(html, "property", "og:url", url);
  if (post.date) html = setMeta(html, "property", "article:published_time", post.date);
  html = addToHead(html, `<link rel="canonical" href="${escapeHtml(url)}" />`);

  const noscript = `
    <noscript>
      <article style="max-width:42rem;margin:2rem auto;padding:0 1rem;font-family:system-ui,sans-serif;line-height:1.6">
        <p><a href="/blog">← Blog</a></p>
        <h1>${escapeHtml(post.title)}</h1>
        <p><time datetime="${escapeHtml(post.date)}">${escapeHtml(post.date)}</time></p>
        ${post.excerpt ? `<p><strong>${escapeHtml(post.excerpt)}</strong></p>` : ""}
        <p>${escapeHtml(truncate(text, 1500))}</p>
        <p>Pełna wersja wymaga JavaScriptu.</p>
      </article>
    </noscript>`;
  return html.replace('<div id="root"></div>', () => `<div id="root"></div>${noscript}`);
}

// Skorupa dowolnej trasy apki. Bez metadanych (np. /sprawa-magazynu) zostaje
// ogolny tytul z index.html, ale i tak trzeba pliku, inaczej trasa da 404.
function buildRouteShell(template, path, meta, noindex) {
  const url = `${SITE}${path}`;
  let html = template;
  if (meta) {
    const title = `${meta.title} — ${SITE_NAME}`;
    html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
    html = setMeta(html, "name", "description", meta.description);
    html = setMeta(html, "property", "og:title", meta.title);
    html = setMeta(html, "property", "og:description", meta.description);
  }
  html = setMeta(html, "property", "og:url", url);
  if (noindex) return addToHead(html, '<meta name="robots" content="noindex" />');
  return addToHead(html, `<link rel="canonical" href="${escapeHtml(url)}" />`);
}

// Strona glowna: canonical + dane strukturalne (WebSite + Person), zeby Google
// laczyl strone z profilami (GitHub, LinkedIn - oba linkowane w stopce) przy
// wyszukiwaniu po nazwie/nicku.
// Tylko do dist/index.html - ten plik jest tez szablonem skorup, wiec nie w zrodle.
function buildHome(template) {
  const ld = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", "@id": `${SITE}/#website`, url: `${SITE}/`, name: SITE_NAME, inLanguage: "pl", publisher: { "@id": `${SITE}/#person` } },
      { "@type": "Person", "@id": `${SITE}/#person`, name: "Paweł Malec", alternateName: "PMCmalec", url: `${SITE}/`, sameAs: ["https://github.com/pmcmal", "https://pl.linkedin.com/in/pmcmalec"] },
    ],
  };
  // "<" w JSON-LD escapujemy, zeby zadna wartosc nie zamknela <script>.
  const json = JSON.stringify(ld).replace(/</g, "\\u003c");
  let html = addToHead(template, `<link rel="canonical" href="${SITE}/" />`);
  return addToHead(html, `<script type="application/ld+json">${json}</script>`);
}

// Lista wpisow (/blog) - ta sama sztuczka, w <noscript> linki do wszystkich wpisow.
function buildBlogListShell(template, posts) {
  const url = `${SITE}/blog`;
  const description = "Notatki Pawła Malca o projektach, DAP-ach i drobnych narzędziach.";
  let html = template.replace(/<title>[^<]*<\/title>/, `<title>Blog — ${SITE_NAME}</title>`);
  html = setMeta(html, "name", "description", description);
  html = setMeta(html, "property", "og:title", `Blog — ${SITE_NAME}`);
  html = setMeta(html, "property", "og:description", description);
  html = setMeta(html, "property", "og:url", url);
  html = addToHead(html, `<link rel="canonical" href="${url}" />`);
  const list = posts
    .map((p) => `<li><a href="/blog/${encodeURIComponent(p.slug)}">${escapeHtml(p.title)}</a> (${escapeHtml(p.date)})</li>`)
    .join("\n          ");
  const noscript = `
    <noscript>
      <main style="max-width:42rem;margin:2rem auto;padding:0 1rem;font-family:system-ui,sans-serif;line-height:1.6">
        <h1>Blog</h1>
        <ul>
          ${list}
        </ul>
      </main>
    </noscript>`;
  return html.replace('<div id="root"></div>', () => `<div id="root"></div>${noscript}`);
}

// --- start -------------------------------------------------------------------------

const indexPath = join(DIST, "index.html");
if (!existsSync(indexPath)) {
  console.error("postbuild-seo: brak dist/index.html - najpierw vite build");
  process.exit(1);
}
// Zdejmujemy to, co dopisuje ten skrypt, zeby drugie uruchomienie bez vite build
// nie dublowalo canonical / JSON-LD / noindex w kazdej skorupie.
const template = readFileSync(indexPath, "utf8")
  .replace(/\n?[ \t]*<link rel="canonical"[^>]*>/g, "")
  .replace(/\n?[ \t]*<meta name="robots"[^>]*>/g, "")
  .replace(/\n?[ \t]*<script type="application\/ld\+json">[\s\S]*?<\/script>/g, "");
for (const needle of ["<title>", '<div id="root"></div>', "</head>"]) {
  if (!template.includes(needle)) throw new Error(`postbuild-seo: w dist/index.html brakuje ${needle}`);
}

const posts = readPosts();
const appPaths = readPromotedPaths();

writeFileSync(join(DIST, "sitemap.xml"), buildSitemap(posts, appPaths));
writeFileSync(join(DIST, "rss.xml"), buildRss(posts));
for (const post of posts) {
  const dir = join(DIST, "blog", post.slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), buildPostShell(template, post));
}
mkdirSync(join(DIST, "blog"), { recursive: true });
writeFileSync(join(DIST, "blog", "index.html"), buildBlogListShell(template, posts));
const appMeta = readAppMeta();
const disallowed = readDisallowed();
const routes = readRoutes();
for (const path of routes) {
  const noindex = disallowed.has(path) || appMeta.get(path)?.noindex === true;
  const dir = join(DIST, path.slice(1));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "index.html"), buildRouteShell(template, path, appMeta.get(path), noindex));
}
// Kazda apka z sitemap musi miec metadane, a kazda trasa plik - inaczej po
// usunieciu catch-all w vercel.json trasa dalaby 404. Lepiej wywalic build.
const missingMeta = appPaths.filter((p) => !appMeta.has(p));
if (missingMeta.length) throw new Error(`postbuild-seo: brak tytulu/opisu w i18n dla: ${missingMeta.join(", ")}`);
const missingFiles = routes.filter((p) => !existsSync(join(DIST, p.slice(1), "index.html")));
if (missingFiles.length) throw new Error(`postbuild-seo: brak skorupy dla: ${missingFiles.join(", ")}`);

writeFileSync(indexPath, buildHome(template));
// Strona 404 Vercela = SPA (status 404, bez indeksowania).
writeFileSync(join(DIST, "404.html"), addToHead(template, '<meta name="robots" content="noindex" />'));

console.log(
  `postbuild-seo: sitemap.xml (${4 + appPaths.length + posts.length} URL), rss.xml (${posts.length} wpisow), ${posts.length + 1} skorup HTML w dist/blog/, ${routes.length} skorup tras`,
);
