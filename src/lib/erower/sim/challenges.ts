// Wyzwania (tabela w docs/gra-erower.md): sprawdzanie po jezdzie i po sprzedazy,
// nagrody w zl i odblokowania poziomow (tier wynika z listy ukonczonych, patrz economy.unlockedTier).
import type { RideSummary, SaveState } from "../types";
import { sellBike } from "./economy";

export interface Challenge {
  id: string;
  /** Nagroda w zl. */
  reward: number;
  /** Poziom towaru odblokowany nagroda (0 = brak). */
  unlocksTier: 0 | 1 | 2 | 3;
  /** Konczy gre (napisy koncowe). */
  ending?: boolean;
}

export interface RideFacts {
  summary: RideSummary;
  /** Masa roweru [kg] w chwili jazdy. */
  bikeMass: number;
}

const reached = (f: RideFacts, id: string) => f.summary.checkpoints.some((c) => c.id === id);
const checkpointTime = (f: RideFacts, id: string) => f.summary.checkpoints.find((c) => c.id === id)?.time;

export const CHALLENGES: Challenge[] = [
  { id: "sklep", reward: 150, unlocksTier: 0 },
  { id: "wiatrak", reward: 300, unlocksTier: 1 },
  { id: "bez-nog", reward: 400, unlocksTier: 0 },
  { id: "miasteczko", reward: 500, unlocksTier: 0 },
  { id: "kurier", reward: 600, unlocksTier: 0 },
  { id: "jezioro", reward: 800, unlocksTier: 2 },
  { id: "handlarz", reward: 300, unlocksTier: 0 },
  { id: "lekkoduch", reward: 700, unlocksTier: 0 },
  { id: "powiat", reward: 1500, unlocksTier: 3 },
  { id: "miasto", reward: 2500, unlocksTier: 0 },
  { id: "morze", reward: 0, unlocksTier: 0, ending: true },
];

/** Czas na "kuriera": do miasteczka w mniej niz 40 minut. */
export const COURIER_LIMIT_S = 40 * 60;

const RIDE_CHECKS: Record<string, (f: RideFacts) => boolean> = {
  sklep: (f) => reached(f, "sklep"),
  wiatrak: (f) => reached(f, "wiatrak"),
  // do sklepu, a nogi daly najwyzej 20% calej energii jazdy
  "bez-nog": (f) => {
    const total = f.summary.pedalEnergyWh + f.summary.energyUsedWh;
    return reached(f, "sklep") && total > 0 && f.summary.pedalEnergyWh / total <= 0.2;
  },
  miasteczko: (f) => reached(f, "miasteczko"),
  kurier: (f) => (checkpointTime(f, "miasteczko") ?? Infinity) < COURIER_LIMIT_S,
  jezioro: (f) => reached(f, "jezioro"),
  lekkoduch: (f) => f.bikeMass < 22 && f.summary.distance > 20_000,
  powiat: (f) => reached(f, "powiat"),
  miasto: (f) => reached(f, "miasto"),
  morze: (f) => reached(f, "morze"),
};

/** Id punktu kontrolnego -> klucz i18n miejsca (zgodny z nameKey w track.ts). */
const PLACE_KEYS: Record<string, string> = {
  sklep: "shop", wiatrak: "windmill", miasteczko: "town", jezioro: "lake", powiat: "county", miasto: "city", morze: "sea",
};
export const placeKeyOf = (checkpointId: string) => `erower.places.${PLACE_KEYS[checkpointId] ?? checkpointId}`;

export const getChallenge = (id: string) => CHALLENGES.find((c) => c.id === id);
export const isGameWon = (save: SaveState) => save.completedChallenges.includes("morze");

/** Wyzwania spelnione tą jazda i jeszcze nieukonczone. */
export function checkRide(save: SaveState, facts: RideFacts): Challenge[] {
  return CHALLENGES.filter((c) => RIDE_CHECKS[c.id]?.(facts) && !save.completedChallenges.includes(c.id));
}

/** Dopisuje wyzwania do zapisu i wyplaca nagrody. Idempotentne (ukonczone pomija). */
export function award(save: SaveState, challenges: Challenge[]): SaveState {
  const fresh = challenges.filter((c) => !save.completedChallenges.includes(c.id));
  if (fresh.length === 0) return save;
  return {
    ...save,
    money: save.money + fresh.reduce((a, c) => a + c.reward, 0),
    completedChallenges: [...save.completedChallenges, ...fresh.map((c) => c.id)],
  };
}

export const HANDLARZ_MIN_PRICE = 1500;

/** Sprzedaz roweru + ewentualne wyzwanie "handlarz". */
export function sellBikeAndCheck(save: SaveState): { save: SaveState; price: number; completed: Challenge[] } {
  const sold = sellBike(save);
  if (sold.price <= 0) return { ...sold, completed: [] };
  const done = sold.price >= HANDLARZ_MIN_PRICE ? CHALLENGES.filter((c) => c.id === "handlarz" && !save.completedChallenges.includes(c.id)) : [];
  return { save: award(sold.save, done), price: sold.price, completed: done };
}
