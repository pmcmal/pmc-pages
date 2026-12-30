// Zapis gry w localStorage. Wszystko w try/catch (tryb prywatny, pelny dysk, SSR),
// a wczytane dane przechodza walidacje: czesci odtwarzamy z katalogu, wiec zepsuty
// albo reczne edytowany zapis nie wprowadzi do gry nieistniejacych czesci.
import type { BikeBuild, Part, PartSlot, SaveState } from "../types";
import { getEntry, startingParts, tierOf } from "./catalog";
import { emptyBuild, ensureMarketCoverage, refreshMarket, SLOTS, unlockedTier } from "./economy";

export const SAVE_KEY = "pmc-erower-save";
export const SAVE_VERSION = 1;

export function newGame(): SaveState {
  const { parts, used } = startingParts(1);
  const build: BikeBuild = emptyBuild();
  for (const p of parts) (build as Record<PartSlot, Part | null>)[p.slot] = p;
  const base: SaveState = {
    version: 1, money: 300, build, inventory: [], market: [], completedChallenges: [],
    bestDistance: 0, ridesCount: 0, bikesSold: 0, nextId: 1 + used, bikeBestDistance: 0,
  };
  return refreshMarket(base);
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number, min = 0) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(min, v) : fallback;

/** Odtwarza czesc z katalogu (id i stan z zapisu). null = niepoprawna. */
function reviveRaw(raw: unknown): Part | null {
  if (!isObj(raw) || typeof raw.id !== "string" || typeof raw.catalogId !== "string") return null;
  const entry = getEntry(raw.catalogId);
  if (!entry) return null;
  const condition = Math.min(1, Math.max(0, num(raw.condition, entry.defaultCondition)));
  return { ...entry.part, id: raw.id, condition } as Part;
}

/** Zwraca poprawny zapis albo null (wtedy wolajacy zaczyna nowa gre). */
export function validateSave(raw: unknown): SaveState | null {
  if (!isObj(raw) || raw.version !== SAVE_VERSION) return null;
  if (!isObj(raw.build) || !Array.isArray(raw.inventory) || !Array.isArray(raw.market)) return null;
  if (!Array.isArray(raw.completedChallenges)) return null;

  const build = emptyBuild() as Record<PartSlot, Part | null>;
  for (const slot of SLOTS) {
    const v = raw.build[slot];
    if (v == null) continue;
    const p = reviveRaw(v);
    if (!p || p.slot !== slot) return null;
    build[slot] = p;
  }
  const list = (arr: unknown[]) => arr.map(reviveRaw).filter((p): p is Part => p !== null);
  const inventory = list(raw.inventory);
  const market = list(raw.market);

  // Unikalne id: licznik musi byc wiekszy od wszystkich uzytych numerow.
  const all = [...Object.values(build).filter((p): p is Part => !!p), ...inventory, ...market];
  const maxUsed = all.reduce((a, p) => Math.max(a, Number(p.id.replace(/\D/g, "")) || 0), 0);
  // ensureMarketCoverage naprawia tez zapisy, ktore utknely przed poprawka (brak opon na targu).
  const save = ensureMarketCoverage({
    version: 1,
    money: num(raw.money, 0),
    build: build as BikeBuild,
    inventory,
    market,
    completedChallenges: raw.completedChallenges.filter((x): x is string => typeof x === "string"),
    bestDistance: num(raw.bestDistance, 0),
    ridesCount: Math.floor(num(raw.ridesCount, 0)),
    bikesSold: Math.floor(num(raw.bikesSold, 0)),
    nextId: Math.max(Math.floor(num(raw.nextId, 1, 1)), maxUsed + 1),
    bikeBestDistance: num(raw.bikeBestDistance, 0),
  });
  // Zapis sprzed zmiany odblokowan (tier 1 za sklep, nie za wiatrak): poziom jest juz odblokowany,
  // a na targu same graty z poziomu 0. Odswiezamy targ od razu, zeby gracz mial co kupic.
  const stale = unlockedTier(save.completedChallenges) > 0 && !save.market.some((p) => tierOf(p) > 0);
  return stale ? refreshMarket(save) : save;
}

export function loadSave(): SaveState {
  try {
    const text = globalThis.localStorage?.getItem(SAVE_KEY);
    if (text) {
      const ok = validateSave(JSON.parse(text));
      if (ok) return ok;
    }
  } catch {
    /* uszkodzony JSON lub brak dostepu do storage: zaczynamy od nowa */
  }
  return newGame();
}

export function storeSave(save: SaveState): void {
  try {
    globalThis.localStorage?.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    /* tryb prywatny / limit miejsca: gra dziala dalej, tylko bez zapisu */
  }
}
