// Bronie, ulepszenia pasywne, ewolucje i losowanie kart awansu.
// Statystyki poziomow sa tabelami liczonymi raz przy imporcie modulu,
// zeby petla gry tylko odczytywala gotowe obiekty (zero alokacji na krok).

import type { PassiveId, PlayerStats, UpgradeOffer, WeaponId } from "./types";
import type { Rng } from "./rng";

export const MAX_LEVEL = 5;
export const WEAPON_SLOTS = 6;
export const PASSIVE_SLOTS = 6;

export interface WeaponLevel {
  dmg: number;
  cd: number;
  /** liczba pociskow / tarcz / pulapek / przeskokow / wiazek - zalezy od broni */
  count: number;
  /** promien / dlugosc / zasieg - zalezy od broni */
  range: number;
  /** szerokosc wiazki, rozmiar tarczy, przebicie itd. */
  extra: number;
  /** czas trwania efektu (spowolnienie, pulapka) */
  dur: number;
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  glyph: string;
  color: string;
  blurb: string;
  /** opis zmiany przy wejsciu na dany poziom (indeks 0 = zdobycie) */
  levelDesc: string[];
  levels: WeaponLevel[];
  evolved?: boolean;
}

const L = (dmg: number, cd: number, count: number, range: number, extra: number, dur: number): WeaponLevel => ({
  dmg, cd, count, range, extra, dur,
});

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  skaner: {
    id: "skaner",
    name: "Skaner",
    glyph: "⌖",
    color: "#38bdf8",
    blurb: "Automatycznie strzela w najbliższe zagrożenie.",
    levelDesc: [
      "Pocisk namierza najbliższego wroga.",
      "+1 pocisk.",
      "+40% obrażeń.",
      "+1 pocisk, przebija 1 wroga.",
      "+30% obrażeń, szybszy ostrzał, przebicie 2.",
    ],
    // extra = przebicie, range = predkosc pocisku
    levels: [
      L(10, 0.62, 1, 460, 0, 0),
      L(10, 0.62, 2, 460, 0, 0),
      L(14, 0.62, 2, 480, 0, 0),
      L(14, 0.58, 3, 500, 1, 0),
      L(18, 0.5, 3, 520, 2, 0),
    ],
  },
  firewall: {
    id: "firewall",
    name: "Firewall",
    glyph: "▦",
    color: "#fb923c",
    blurb: "Tarcze krążące wokół procesu ochrony.",
    levelDesc: [
      "Dwie tarcze krążą wokół Ciebie.",
      "+1 tarcza.",
      "+45% obrażeń, większy promień.",
      "+1 tarcza.",
      "+30% obrażeń, +1 tarcza, szybszy obrót.",
    ],
    // count = tarcze, range = promien orbity, extra = predkosc katowa
    levels: [
      L(9, 0.5, 2, 66, 3.0, 0),
      L(9, 0.5, 3, 66, 3.0, 0),
      L(13, 0.5, 3, 76, 3.1, 0),
      L(13, 0.5, 4, 76, 3.2, 0),
      L(17, 0.45, 5, 80, 3.8, 0),
    ],
  },
  kwarantanna: {
    id: "kwarantanna",
    name: "Kwarantanna",
    glyph: "◎",
    color: "#facc15",
    blurb: "Okresowy impuls wokół Ciebie, spowalnia wrogów.",
    levelDesc: [
      "Impuls rani i spowalnia pobliskich wrogów.",
      "+20% zasięgu.",
      "+60% obrażeń, częstsze impulsy.",
      "+20% zasięgu, dłuższe spowolnienie.",
      "+50% obrażeń, silniejsze spowolnienie.",
    ],
    // range = promien, extra = sila spowolnienia (ulamek predkosci odjety)
    levels: [
      L(10, 3.2, 1, 100, 0.45, 1.5),
      L(10, 3.2, 1, 120, 0.45, 1.5),
      L(16, 2.8, 1, 120, 0.45, 1.5),
      L(16, 2.8, 1, 145, 0.5, 2.2),
      L(24, 2.3, 1, 150, 0.65, 2.4),
    ],
  },
  latka: {
    id: "latka",
    name: "Łatka",
    glyph: "╋",
    color: "#4ade80",
    blurb: "Przebijająca wiązka w kierunku ruchu.",
    levelDesc: [
      "Wiązka przebija wszystko na swojej drodze.",
      "+30% obrażeń.",
      "Szersza i dłuższa wiązka.",
      "Druga wiązka do tyłu.",
      "+40% obrażeń, częściej, wiązki w 4 strony.",
    ],
    // count = liczba wiazek, range = dlugosc, extra = szerokosc
    levels: [
      L(20, 1.5, 1, 240, 12, 0),
      L(26, 1.5, 1, 240, 12, 0),
      L(26, 1.45, 1, 290, 18, 0),
      L(26, 1.4, 2, 290, 18, 0),
      L(36, 1.1, 4, 300, 20, 0),
    ],
  },
  sandbox: {
    id: "sandbox",
    name: "Sandbox",
    glyph: "▣",
    color: "#e2b86b",
    blurb: "Zrzuca piaskownice, które więżą i trawią wrogów.",
    levelDesc: [
      "Pułapka unieruchamia wrogów w środku.",
      "+1 pułapka.",
      "Większa pułapka, +75% obrażeń.",
      "+1 pułapka, działa dłużej.",
      "+55% obrażeń, częściej.",
    ],
    // count = pulapki, range = promien, dmg = obrazenia na tik (0.5 s)
    levels: [
      L(4, 4.0, 1, 42, 0, 3.5),
      L(4, 4.0, 2, 42, 0, 3.5),
      L(7, 4.0, 2, 54, 0, 3.5),
      L(7, 4.0, 3, 54, 0, 5),
      L(11, 3.0, 3, 58, 0, 5),
    ],
  },
  defrag: {
    id: "defrag",
    name: "Defragmentator",
    glyph: "ϟ",
    color: "#a5b4fc",
    blurb: "Błyskawica przeskakująca między wrogami.",
    levelDesc: [
      "Wyładowanie przeskakuje między 3 wrogami.",
      "+1 przeskok.",
      "+40% obrażeń.",
      "+2 przeskoki, częściej.",
      "+40% obrażeń, +2 przeskoki, dłuższe skoki.",
    ],
    // count = liczba celow, range = zasieg pierwszego celu, extra = dlugosc przeskoku
    levels: [
      L(14, 1.7, 3, 300, 140, 0),
      L(14, 1.7, 4, 300, 140, 0),
      L(20, 1.7, 4, 300, 140, 0),
      L(20, 1.4, 6, 320, 150, 0),
      L(28, 1.4, 8, 340, 170, 0),
    ],
  },
  heur: {
    id: "heur",
    name: "Analiza heurystyczna",
    glyph: "✦",
    color: "#22d3ee",
    blurb: "Ewolucja Skanera: namierzające pociski, które zawsze trafiają krytycznie przy pierwszym trafieniu.",
    levelDesc: ["Skaner + Heurystyka ewoluowały."],
    levels: [L(24, 0.45, 4, 560, 3, 0)],
    evolved: true,
  },
  dmz: {
    id: "dmz",
    name: "Strefa DMZ",
    glyph: "⬢",
    color: "#f97316",
    blurb: "Ewolucja Firewalla: dwa przeciwbieżne pierścienie, które spowalniają i odpychają.",
    levelDesc: ["Firewall + Kwarantanna ewoluowały."],
    levels: [L(26, 0.35, 6, 70, 3.6, 1.2)],
    evolved: true,
  },
};

export interface PassiveDef {
  id: PassiveId;
  name: string;
  glyph: string;
  color: string;
  desc: string;
}

export const PASSIVES: Record<PassiveId, PassiveDef> = {
  ram: { id: "ram", name: "Pamięć RAM", glyph: "▤", color: "#f87171", desc: "+20 maks. ochrony" },
  autonaprawa: { id: "autonaprawa", name: "Autonaprawa", glyph: "✚", color: "#34d399", desc: "+0,3 ochrony na sekundę" },
  overclock: { id: "overclock", name: "Overclocking", glyph: "»", color: "#60a5fa", desc: "+8% szybkości ruchu" },
  watki: { id: "watki", name: "Wielowątkowość", glyph: "≡", color: "#c084fc", desc: "−7% czasu odnowienia broni" },
  rozdzielczosc: { id: "rozdzielczosc", name: "Wyższa rozdzielczość", glyph: "⛶", color: "#fbbf24", desc: "+10% obszaru działania" },
  indeks: { id: "indeks", name: "Indeksowanie", glyph: "⊕", color: "#2dd4bf", desc: "+25% zasięgu zbierania bitów" },
  heurystyka: { id: "heurystyka", name: "Heurystyka", glyph: "◈", color: "#f472b6", desc: "+6% szansy na trafienie krytyczne" },
  kompilator: { id: "kompilator", name: "Kompilator JIT", glyph: "⚙", color: "#fb7185", desc: "+10% obrażeń" },
};

export interface EvolutionDef {
  result: WeaponId;
  base: WeaponId;
  needWeapon?: WeaponId;
  needPassive?: PassiveId;
}

// Dwie ewolucje: jedna bron+pasyw, jedna bron+bron - zeby oplacalo sie
// swiadomie budowac zestaw, a nie brac karty na slepo.
export const EVOLUTIONS: EvolutionDef[] = [
  { result: "heur", base: "skaner", needPassive: "heurystyka" },
  { result: "dmz", base: "firewall", needWeapon: "kwarantanna" },
];

export const BASE_WEAPONS: WeaponId[] = ["skaner", "firewall", "kwarantanna", "latka", "sandbox", "defrag"];
export const ALL_PASSIVES = Object.keys(PASSIVES) as PassiveId[];

export function computeStats(passives: Map<PassiveId, number>): PlayerStats {
  const lv = (id: PassiveId) => passives.get(id) ?? 0;
  return {
    maxHpBonus: lv("ram") * 20,
    regen: lv("autonaprawa") * 0.3,
    speed: 1 + lv("overclock") * 0.08,
    cooldown: 1 - lv("watki") * 0.07,
    area: 1 + lv("rozdzielczosc") * 0.1,
    magnet: 1 + lv("indeks") * 0.25,
    crit: 0.03 + lv("heurystyka") * 0.06,
    might: 1 + lv("kompilator") * 0.1,
  };
}

function evoReady(evo: EvolutionDef, weapons: Map<WeaponId, number>, passives: Map<PassiveId, number>): boolean {
  if ((weapons.get(evo.base) ?? 0) < MAX_LEVEL) return false;
  if (weapons.has(evo.result)) return false;
  if (evo.needPassive && (passives.get(evo.needPassive) ?? 0) < MAX_LEVEL) return false;
  if (evo.needWeapon && (weapons.get(evo.needWeapon) ?? 0) < MAX_LEVEL) return false;
  return true;
}

/**
 * Losuje do 3 kart awansu. Gotowa ewolucja zawsze trafia na liste - gracz,
 * ktory wymaksowal zestaw, nie powinien czekac na szczescie w losowaniu.
 */
export function rollOffers(
  rng: Rng,
  weapons: Map<WeaponId, number>,
  passives: Map<PassiveId, number>,
): UpgradeOffer[] {
  const offers: UpgradeOffer[] = [];

  for (const evo of EVOLUTIONS) {
    if (!evoReady(evo, weapons, passives)) continue;
    const d = WEAPONS[evo.result];
    offers.push({
      kind: "evo", id: evo.result, level: 1, title: d.name, desc: d.blurb,
      glyph: d.glyph, color: d.color, isNew: true,
    });
  }

  type Cand = { offer: UpgradeOffer; w: number };
  const pool: Cand[] = [];
  // bron bazowa zastapiona ewolucja nie wraca do puli
  const replaced = new Set<WeaponId>();
  for (const evo of EVOLUTIONS) if (weapons.has(evo.result)) replaced.add(evo.base);
  const weaponCount = weapons.size;

  for (const id of BASE_WEAPONS) {
    if (replaced.has(id)) continue;
    const cur = weapons.get(id) ?? 0;
    if (cur >= MAX_LEVEL) continue;
    if (cur === 0 && weaponCount >= WEAPON_SLOTS) continue;
    const d = WEAPONS[id];
    pool.push({
      w: cur === 0 ? 1.0 : 1.3,
      offer: {
        kind: "weapon", id, level: cur + 1,
        title: d.name, desc: cur === 0 ? d.blurb : d.levelDesc[cur],
        glyph: d.glyph, color: d.color, isNew: cur === 0,
      },
    });
  }
  for (const id of ALL_PASSIVES) {
    const cur = passives.get(id) ?? 0;
    if (cur >= MAX_LEVEL) continue;
    if (cur === 0 && passives.size >= PASSIVE_SLOTS) continue;
    const d = PASSIVES[id];
    pool.push({
      w: 0.9,
      offer: {
        kind: "passive", id, level: cur + 1, title: d.name, desc: d.desc,
        glyph: d.glyph, color: d.color, isNew: cur === 0,
      },
    });
  }

  while (offers.length < 3 && pool.length > 0) {
    let total = 0;
    for (const c of pool) total += c.w;
    let r = rng.next() * total;
    let idx = 0;
    for (; idx < pool.length - 1; idx++) {
      r -= pool[idx].w;
      if (r <= 0) break;
    }
    offers.push(pool[idx].offer);
    pool.splice(idx, 1);
  }

  // wszystko wymaksowane - karta pocieszenia, zeby awans dalej cos dawal
  if (offers.length === 0) {
    offers.push({
      kind: "bonus", id: "bonus", level: 0, title: "Kopia zapasowa",
      desc: "Przywraca 40 ochrony.", glyph: "♥", color: "#f87171", isNew: false,
    });
  }
  return offers;
}

export function xpForLevel(level: number): number {
  const l = level - 1;
  return Math.floor(5 + l * 4 + l * l * 0.32);
}
