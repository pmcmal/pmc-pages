import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

export const PageFooter = () => {
  const { t } = useTranslation();
  return (
    <div className="text-center mt-8 text-muted-foreground text-sm space-y-1">
      <div>
        {t("footer.createdBy")} ·{" "}
        <a
          href="https://pl.linkedin.com/in/pmcmalec"
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline underline-offset-2 hover:no-underline"
        >
          LinkedIn
        </a>{" "}
        ·{" "}
        <a
          href="https://github.com/pmcmal"
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline underline-offset-2 hover:no-underline"
        >
          GitHub
        </a>{" "}
        ·{" "}
        {/* Piaskownica = publiczna lista eksperymentow (beta) pod /laboratorium. */}
        <Link to="/laboratorium" className="text-primary underline underline-offset-2 hover:no-underline">
          {t("footer.sandbox")}
        </Link>{" "}
        ·{" "}
        <Link to="/prywatnosc" className="text-primary underline underline-offset-2 hover:no-underline">
          {t("footer.privacy")}
        </Link>
      </div>
      <div>
        {t("footer.support")}{" "}
        <a
          href="https://tipped.pl/pmcmalec"
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline underline-offset-2 hover:no-underline"
        >
          tipped.pl/pmcmalec
        </a>
      </div>
    </div>
  );
};
