// Zglasza adresy z sitemap do IndexNow (Bing, Yandex, Seznam, Naver - wspolny endpoint).
// Google IndexNow nie obsluguje - tam Search Console (sitemap.xml + "Popros o zindeksowanie").
//
// Dowod wlasnosci domeny = plik public/<klucz>.txt z kluczem w tresci (lezy na stronie
// po wdrozeniu). Uruchamiac RECZNIE po deployu, gdy pojawi sie nowy wpis/apka:
//   node scripts/indexnow.mjs            -> wszystkie adresy z zywej sitemap
//   node scripts/indexnow.mjs /blog/x    -> tylko podane sciezki
// Wysyla tylko publiczne adresy strony, nic wiecej.

const SITE = "https://pmcmalec.vercel.app";
const KEY = "810f597a7d54b9dc19afe42e27ef2323";

async function urlsFromSitemap() {
  const res = await fetch(`${SITE}/sitemap.xml`);
  if (!res.ok) throw new Error(`sitemap.xml: HTTP ${res.status}`);
  return [...(await res.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
}

const args = process.argv.slice(2);
const urlList = args.length ? args.map((p) => new URL(p, SITE).href) : await urlsFromSitemap();

// Plik klucza musi juz byc na zywej stronie, inaczej IndexNow odrzuci zgloszenie (403).
const keyRes = await fetch(`${SITE}/${KEY}.txt`);
if (!keyRes.ok || (await keyRes.text()).trim() !== KEY) {
  console.error("indexnow: plik klucza nie jest jeszcze wdrozony - najpierw deploy.");
  process.exit(1);
}

const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify({ host: new URL(SITE).host, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList }),
});
console.log(`indexnow: ${urlList.length} adresow -> HTTP ${res.status} (200/202 = przyjete)`);
if (!res.ok && res.status !== 202) process.exit(1);
