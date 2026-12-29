// Rejestracja tlumaczen gry w i18next. Dwa pliki z tekstami (jazda i garaz)
// pisza dwa niezalezne moduly, wiec format drugiego czytamy defensywnie:
// bierzemy pierwszy eksport bedacy obiektem z kluczami pl i en i akceptujemy
// oba ksztalty: { pl: { erower: {...} } } oraz { pl: {...tresc...} } (wtedy
// owijamy w klucz `erower`).
export interface LangBundles {
  pl: Record<string, unknown>;
  en: Record<string, unknown>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Pierwszy eksport modulu wygladajacy jak { pl, en } (obiekty), albo null. */
export function findBundle(mod: Record<string, unknown>): LangBundles | null {
  for (const value of Object.values(mod)) {
    if (isObject(value) && isObject(value.pl) && isObject(value.en)) {
      return { pl: value.pl, en: value.en };
    }
  }
  return null;
}

/** Zapewnia, ze tresc lezy pod kluczem `erower`. */
export function underErower(lang: Record<string, unknown>): Record<string, unknown> {
  return "erower" in lang && isObject(lang.erower) ? lang : { erower: lang };
}

interface I18nLike {
  addResourceBundle(lng: string, ns: string, resources: unknown, deep?: boolean, overwrite?: boolean): unknown;
}

/** Rejestruje paczki w kolejnosci: pozniejsze nadpisuja wczesniejsze (garaz > domyslne z jazdy). */
export function registerBundles(i18n: I18nLike, ...bundles: Array<LangBundles | null>) {
  for (const b of bundles) {
    if (!b) continue;
    for (const lng of ["pl", "en"] as const) {
      i18n.addResourceBundle(lng, "translation", underErower(b[lng]), true, true);
    }
  }
}
