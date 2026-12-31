// Ekonomia: wartosc i sprzedaz czesci, sprzedaz roweru z premia za zasieg, targ,
// zuzycie po jezdzie i "fucha u sasiada". Funkcje sa czyste: biora SaveState,
// zwracaja nowy (React lubi niemutowany stan, a testy tez).
import { rng } from "../track";
import type { BikeBuild, Part, PartSlot, RideSummary, SaveState } from "../types";
import { CATALOG, entriesFor, makePart, type Tier } from "./catalog";

export const SLOTS: PartSlot[] = ["frame", "motor", "battery", "controller", "tires"];
export const MARKET_SIZE = 10;
export const SIDE_GIG_PAY = 100;
/** Zl premii za kazdy km najlepszego zasiegu roweru. */
export const RANGE_BONUS_PER_KM = 25;
/**
 * Zl za kazdy przejechany km gry ("kursy z paczkami dla sasiadow"). Staly dochod z kazdej
 * jazdy: bez niego po zebraniu nagrod gracz nie mial za co ulepszac roweru.
 */
export const RIDE_PAY_PER_KM = 10;

export const partValue = (p: Part) => Math.round(p.basePrice * (0.3 + 0.6 * p.condition));
export const partSellPrice = (p: Part) => Math.round(partValue(p) * 0.5);
export const offerPrice = (p: Part) => Math.round(p.basePrice * (0.35 + 0.55 * p.condition));

export const mountedParts = (build: BikeBuild): Part[] => SLOTS.flatMap((s) => (build[s] ? [build[s] as Part] : []));
export const buildValue = (build: BikeBuild) => mountedParts(build).reduce((a, p) => a + partValue(p), 0);
export const emptyBuild = (): BikeBuild => ({ frame: null, motor: null, battery: null, controller: null, tires: null });

/**
 * Ktore wyzwanie odblokowuje ktory poziom towaru. Pierwszy prog (sklep, 3 km) startowy rower
 * zawsze osiaga; kolejne leza w zasiegu roweru z poprzedniego poziomu (tier 1: 15-30 km,
 * tier 2: 35-60 km). Wczesniej tier 1 dawal wiatrak (8 km), a start jezdzi 4-7 km: zastoj.
 */
export const TIER_UNLOCKS: Record<string, Tier> = { sklep: 1, miasteczko: 2, powiat: 3 };

/** Najwyzszy odblokowany poziom towaru. */
export function unlockedTier(completed: readonly string[]): Tier {
  return completed.reduce<Tier>((a, id) => Math.max(a, TIER_UNLOCKS[id] ?? 0) as Tier, 0);
}

/** Cena roweru = 70% wartosci czesci + premia za zasieg (nie wiecej niz wartosc czesci). */
export function bikeSellPrice(save: SaveState): number {
  const value = buildValue(save.build);
  if (value <= 0) return 0;
  const km = (save.bikeBestDistance ?? 0) / 1000;
  const bonus = Math.min(value, RANGE_BONUS_PER_KM * km);
  return Math.round(value * 0.7 + bonus);
}

export function sellBike(save: SaveState): { save: SaveState; price: number } {
  const price = bikeSellPrice(save);
  if (mountedParts(save.build).length === 0) return { save, price: 0 };
  return {
    price,
    save: ensureMarketCoverage({
      ...save, money: save.money + price, build: emptyBuild(), bikesSold: save.bikesSold + 1, bikeBestDistance: 0,
    }),
  };
}

export function sellPart(save: SaveState, partId: string): SaveState {
  const p = save.inventory.find((x) => x.id === partId);
  if (!p) return save;
  return ensureMarketCoverage({
    ...save, money: save.money + partSellPrice(p), inventory: save.inventory.filter((x) => x.id !== partId),
  });
}

/**
 * Gwarancja, ze gra sie nie zablokuje: dla kazdego gniazda, w ktorym gracz nie ma czesci
 * (ani na rowerze, ani w magazynie), targ musi miec najtansza czesc z katalogu.
 * Bez tego sprzedaz roweru po jezdzie (targ odswiezony, gdy rower byl kompletny)
 * mogla zostawic gracza bez opon na zawsze. Dopisuje oferty, nie losuje targu od nowa.
 */
export function ensureMarketCoverage(save: SaveState): SaveState {
  let nextId = save.nextId;
  const added: Part[] = [];
  for (const slot of SLOTS) {
    if (save.build[slot] || save.inventory.some((p) => p.slot === slot)) continue;
    const cheapest = entriesFor(slot, 0).reduce((a, b) => (b.part.basePrice < a.part.basePrice ? b : a));
    if (save.market.some((p) => p.catalogId === cheapest.part.catalogId)) continue;
    added.push(makePart(cheapest.part.catalogId, nextId++, cheapest.defaultCondition));
  }
  return added.length ? { ...save, market: [...save.market, ...added], nextId } : save;
}

export function buyPart(save: SaveState, partId: string): SaveState {
  const p = save.market.find((x) => x.id === partId);
  if (!p || save.money < offerPrice(p)) return save;
  return {
    ...save,
    money: save.money - offerPrice(p),
    market: save.market.filter((x) => x.id !== partId),
    inventory: [...save.inventory, p],
  };
}

/** Montaz z magazynu; stara czesc z gniazda wraca do magazynu. Zmiana roweru zeruje rekord zasiegu. */
export function mountPart(save: SaveState, partId: string): SaveState {
  const p = save.inventory.find((x) => x.id === partId);
  if (!p) return save;
  const old = save.build[p.slot];
  const inventory = save.inventory.filter((x) => x.id !== partId);
  if (old) inventory.push(old);
  return { ...save, build: { ...save.build, [p.slot]: p }, inventory, bikeBestDistance: 0 };
}

export function unmountPart(save: SaveState, slot: PartSlot): SaveState {
  const old = save.build[slot];
  if (!old) return save;
  return { ...save, build: { ...save.build, [slot]: null }, inventory: [...save.inventory, old], bikeBestDistance: 0 };
}

/**
 * Odswieza targ (MARKET_SIZE ofert, stan 0.5-1.0):
 * - tania oferta w kazdym gniezdzie, w ktorym gracz nic nie ma (zeby nie utknac),
 * - w kazdym gniezdzie oferta z dwoch najwyzszych odblokowanych poziomow,
 *   zeby po kazdej jezdzie bylo czym realnie ulepszyc rower,
 * - reszta losowo, z wagami na korzysc wyzszych poziomow.
 */
export function refreshMarket(save: SaveState): SaveState {
  const maxTier = unlockedTier(save.completedChallenges);
  const rand = rng((save.nextId * 7919 + save.ridesCount * 104729 + save.bikesSold * 31) >>> 0);
  let nextId = save.nextId;
  const offers: Part[] = [];
  const cond = () => 0.5 + rand() * 0.5;
  const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length) % arr.length];

  for (const slot of SLOTS) {
    const have = save.build[slot] || save.inventory.some((p) => p.slot === slot);
    if (have) continue;
    const cheapest = entriesFor(slot, maxTier).reduce((a, b) => (b.part.basePrice < a.part.basePrice ? b : a));
    offers.push(makePart(cheapest.part.catalogId, nextId++, cond()));
  }
  if (maxTier > 0) {
    for (const slot of SLOTS) {
      // dwa najwyzsze poziomy: np. bateria z tieru 3 pasuje tylko do ramy cargo z tieru 2
      const choices = entriesFor(slot, maxTier).filter((e) => e.tier >= Math.max(1, maxTier - 1));
      if (choices.length) offers.push(makePart(pick(choices).part.catalogId, nextId++, cond()));
    }
  }
  const pool = CATALOG.filter((e) => e.tier <= maxTier);
  // Wagi: im wyzszy odblokowany poziom, tym chetniej pojawia sie w ofercie.
  const weights = pool.map((e) => 1 + e.tier);
  const total = weights.reduce((a, b) => a + b, 0);
  while (offers.length < MARKET_SIZE) {
    let r = rand() * total;
    let idx = 0;
    while (idx < pool.length - 1 && r >= weights[idx]) r -= weights[idx++];
    offers.push(makePart(pool[idx].part.catalogId, nextId++, cond()));
  }
  return { ...save, market: offers, nextId };
}

/** Zuzycie po jezdzie: opony 0.4%/km, bateria 1% na jazde, reszta 0.1%/km + dziury. */
export function applyWear(build: BikeBuild, summary: RideSummary): BikeBuild {
  const km = summary.distance / 1000;
  const worn = <P extends Part>(p: P | null, loss: number): P | null =>
    p ? { ...p, condition: Math.max(0.05, p.condition - loss) } : null;
  const hits = summary.obstaclesHit * 0.005;
  return {
    frame: worn(build.frame, 0.001 * km + hits),
    motor: worn(build.motor, 0.001 * km),
    battery: worn(build.battery, 0.01),
    controller: worn(build.controller, 0.001 * km),
    tires: worn(build.tires, 0.004 * km + hits),
  };
}

/** Najtansza pozycja na targu dla gniazda (lub null). */
function cheapestOffer(save: SaveState, slot: PartSlot): number | null {
  const prices = save.market.filter((p) => p.slot === slot).map(offerPrice);
  return prices.length ? Math.min(...prices) : null;
}

/** Utknal: rower niekompletny, brakujacych czesci nie ma w magazynie i nie stac na najtansze oferty. */
export function needsSideGig(save: SaveState): boolean {
  let need = 0;
  let missing = false;
  for (const slot of SLOTS) {
    if (save.build[slot] || save.inventory.some((p) => p.slot === slot)) continue;
    missing = true;
    const c = cheapestOffer(save, slot);
    // brak oferty na targu to tez utkniecie (nie ma za co ani co kupic)
    need += c ?? Number.POSITIVE_INFINITY;
  }
  return missing && save.money < need;
}

export function sideGig(save: SaveState): SaveState {
  return needsSideGig(save) ? ensureMarketCoverage({ ...save, money: save.money + SIDE_GIG_PAY }) : save;
}
