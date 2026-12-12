import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Home } from "lucide-react";

// Przycisk byl wczesniej na stale polprzezroczysta czarna pastylka, wiec na
// jasnym motywie odcinal sie jak naklejka z innej strony. Teraz ma te sama
// klase co kontrolki z prawej (.site-chrome-btn w themes.css), czyli kolory,
// ksztalt i hover z aktualnego motywu wizualnego.
export const SiteHomeButton = () => {
  const { t } = useTranslation();
  const label = t("index.allProjects");

  return (
    <Link to="/" aria-label={label} title={label} className="site-chrome-btn fixed top-4 left-4 z-[100] print:hidden">
      <Home className="w-4 h-4" aria-hidden />
    </Link>
  );
};
