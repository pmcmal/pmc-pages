import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SiteHomeButton } from "@/components/SiteHomeButton";
import { SiteControls } from "@/components/SiteControls";
import { PageFooter } from "@/components/PageFooter";
import { usePageTitle } from "@/hooks/use-page-title";

// Polityka prywatnosci. Tresc siedzi w i18n (privacy.*), a lista kluczy
// localStorage ponizej odzwierciedla kod - przy dodaniu nowego klucza w apce
// trzeba dopisac go tutaj i w i18n.ts (privacy.storage.*).
//
// Klucze w tablicach DATA/RECIPIENTS/STORAGE sa celowo jawne (a nie wyliczane z
// obiektu tlumaczen): kolejnosc na stronie to kolejnosc w kodzie.

const DATA = ["logs", "ai", "lyrics", "calendar", "weather", "gallery", "admin"] as const;
const RECIPIENTS = ["vercel", "supabase", "openrouter", "gemini", "openweather", "lyrics"] as const;

// [id tlumaczenia, klucz w przegladarce]
const STORAGE: ReadonlyArray<readonly [string, string]> = [
  ["lang", "pmc-lang"],
  ["theme", "theme"],
  ["visualTheme", "visual-theme, visual-theme-variant.*"],
  ["cv", "pmc-cv-generator-data"],
  ["tunnel", "pmc-tunnel-best"],
  ["kwarantanna", "pmc-kwarantanna-settings, pmc-kwarantanna-records"],
  ["quote", "pmc-quote-calendar-RRRR-MM"],
  ["weather", "pmc-tile-weather"],
  ["auth", "sb-*-auth-token"],
  ["filter", "pmc-home-filter"],
  ["reload", "pmc-preload-reload"],
];

const linkClass = "text-primary underline underline-offset-2 hover:no-underline";

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mb-8">
    <h2 className="text-xl font-semibold mb-3">{title}</h2>
    <div className="space-y-3 text-muted-foreground leading-relaxed">{children}</div>
  </section>
);

const Privacy = () => {
  const { t } = useTranslation();
  usePageTitle(t("privacy.metaTitle"));

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHomeButton />
      <SiteControls />
      <div className="container mx-auto max-w-3xl px-4 py-16">
        <header className="mb-10">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">{t("privacy.title")}</h1>
          <p className="mt-2 text-sm text-muted-foreground">{t("privacy.updated")}</p>
          <p className="mt-4 text-muted-foreground leading-relaxed">{t("privacy.intro")}</p>
        </header>

        <Section title={t("privacy.whoTitle")}>
          <p>{t("privacy.whoBody")}</p>
        </Section>

        <Section title={t("privacy.dataTitle")}>
          <p>{t("privacy.dataIntro")}</p>
          <ul className="list-disc pl-5 space-y-2">
            {DATA.map((id) => (
              <li key={id}>{t(`privacy.data.${id}`)}</li>
            ))}
          </ul>
        </Section>

        <Section title={t("privacy.recipientsTitle")}>
          <p>{t("privacy.recipientsIntro")}</p>
          <ul className="list-disc pl-5 space-y-2">
            {RECIPIENTS.map((id) => (
              <li key={id}>{t(`privacy.recipients.${id}`)}</li>
            ))}
          </ul>
        </Section>

        <Section title={t("privacy.storageTitle")}>
          <p>{t("privacy.storageIntro")}</p>
          <ul className="space-y-2">
            {STORAGE.map(([id, keys]) => (
              <li key={id} className="rounded-md border border-border bg-card/50 px-3 py-2">
                <code className="font-mono text-sm text-foreground break-all">{keys}</code>
                <span className="block text-sm">{t(`privacy.storage.${id}`)}</span>
              </li>
            ))}
          </ul>
          <p>{t("privacy.storageNote")}</p>
        </Section>

        <Section title={t("privacy.retentionTitle")}>
          <p>{t("privacy.retentionBody")}</p>
        </Section>

        <Section title={t("privacy.analyticsTitle")}>
          <p>{t("privacy.analyticsBody")}</p>
        </Section>

        <Section title={t("privacy.rightsTitle")}>
          <p>{t("privacy.rightsBody")}</p>
        </Section>

        <Section title={t("privacy.contactTitle")}>
          <p>
            {t("privacy.contactBody")}{" "}
            <a href="https://github.com/pmcmal" target="_blank" rel="noopener noreferrer" className={linkClass}>
              GitHub
            </a>{" "}
            /{" "}
            <a href="https://pl.linkedin.com/in/pmcmalec" target="_blank" rel="noopener noreferrer" className={linkClass}>
              LinkedIn
            </a>
            .
          </p>
        </Section>

        <PageFooter />
      </div>
    </div>
  );
};

export default Privacy;
