import { useEffect } from "react";
import { useTranslation } from "react-i18next";

const SITE_NAME = "PMCmalec";

// Tytul karty przegladarki per podstrona: "X — PMCmalec". Bez tytulu (strona
// glowna) zostaje sama nazwa strony. Nie przywracamy poprzedniego tytulu przy
// odmontowaniu - kazda podstrona ustawia swoj, wiec nastepna i tak go nadpisze.
export function usePageTitle(title?: string | null) {
  useEffect(() => {
    document.title = title ? `${title} — ${SITE_NAME}` : SITE_NAME;
  }, [title]);
}

// Wygodny wariant dla apek z kafelkiem: tytul z i18n (`projects.<key>.title`),
// wiec idzie za jezykiem strony. `fallback` dla apek z piaskownicy, ktore
// nie maja jeszcze klucza w i18n - po promocji same przejda na tlumaczenie.
export function useProjectPageTitle(projectKey: string, fallback?: string) {
  const { t } = useTranslation();
  usePageTitle(t(`projects.${projectKey}.title`, { defaultValue: fallback ?? projectKey }));
}
