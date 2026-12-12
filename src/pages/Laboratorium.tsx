import type { ElementType } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowRight,
  CircuitBoard,
  Drum,
  FlaskConical,
  Headphones,
  Images,
  MessageSquareWarning,
  Route,
  Zap,
} from "lucide-react";
import { SiteHomeButton } from "@/components/SiteHomeButton";
import { SiteControls } from "@/components/SiteControls";
import { PageFooter } from "@/components/PageFooter";
import { sandboxApps, type SandboxApp } from "@/lib/sandbox-apps";
import { usePageTitle } from "@/hooks/use-page-title";

// Publiczna wersja piaskownicy z panelu admina. Lista idzie wprost z
// sandbox-apps.ts, wiec apka znika stad sama, gdy promote-sandbox-app
// przeniesie ja na strone glowna (albo delete-sandbox-app ja usunie).
// Samych podstron piaskownicy dalej nie indeksujemy (Disallow w robots.txt) -
// indeksowana jest tylko ta lista.

const REPO_ISSUES = "https://github.com/pmcmal/pmc-pages/issues/new";
const SITE = "https://pmcmalec.vercel.app";

// Ikony i opisy EN trzymamy tutaj, a nie w sandbox-apps.ts: tamten plik
// edytuja regexami funkcje promote/delete-sandbox-app i lepiej nie zmieniac
// jego ksztaltu. Nowa apka bez wpisu dostaje kolbe i polski opis.
const ICONS: Record<string, ElementType> = {
  galeria: Images,
  "laboratorium-sluchawek": Headphones,
  "kalkulator-elektronika": CircuitBoard,
  obwod: Zap,
  komiwojazer: Route,
  "automat-perkusyjny": Drum,
};

const EN: Record<string, { title: string; description: string }> = {
  galeria: { title: "Collection gallery", description: "Photos of my IT, phone and electronics collection." },
  "laboratorium-sluchawek": {
    title: "Headphone lab",
    description: "Channel and phase test, sweep, hearing test, DAP power and SD-card capacity calculators.",
  },
  "kalkulator-elektronika": {
    title: "Electronics calculator",
    description: "Resistor colour code, LED resistor, voltage divider, 555 timer, Ohm's law.",
  },
  obwod: {
    title: "Circuit — a puzzle",
    description: "Rotate the tracks so the current reaches every LED. Daily puzzle and level codes.",
  },
  komiwojazer: {
    title: "Travelling salesman — live evolution",
    description: "A genetic algorithm solving the TSP live, on a map of Poland, compared with a heuristic.",
  },
  "automat-perkusyjny": {
    title: "Drum machine",
    description: "16-step sequencer with synthesised sounds, swing, shareable pattern links and WAV export.",
  },
};

function feedbackUrl(app: SandboxApp, title: string): string {
  const params = new URLSearchParams({
    title: `[Laboratorium] ${title}: `,
    body: `Strona: ${SITE}${app.path}\n\nCo sie stalo / co poprawic:\n\n\nPrzegladarka / urzadzenie:\n`,
  });
  return `${REPO_ISSUES}?${params.toString()}`;
}

const LabCard = ({ app }: { app: SandboxApp }) => {
  const { t, i18n } = useTranslation();
  const en = i18n.language.startsWith("en") ? EN[app.key] : undefined;
  const title = en?.title ?? app.title;
  const description = en?.description ?? app.description;
  const Icon = ICONS[app.key] ?? FlaskConical;

  return (
    <div className="theme-tile group relative flex flex-col rounded-xl border border-border bg-card text-card-foreground overflow-hidden">
      <div className="h-1 bg-gradient-to-r from-amber-400 via-pink-500 to-violet-500" />
      <div className="flex flex-col flex-grow p-5">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="w-10 h-10 rounded-lg flex items-center justify-center text-amber-600 dark:text-amber-400 bg-amber-500/10">
            <Icon className="w-5 h-5" aria-hidden />
          </div>
          <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
            {t("lab.beta")}
          </span>
        </div>
        <h2 className="font-semibold mb-1">{title}</h2>
        <p className="text-sm text-muted-foreground flex-grow">{description}</p>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link
            to={app.path}
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline underline-offset-2"
          >
            {t("lab.open")} <ArrowRight className="w-3.5 h-3.5" aria-hidden />
          </Link>
          <a
            href={feedbackUrl(app, app.title)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors"
          >
            <MessageSquareWarning className="w-3.5 h-3.5" aria-hidden /> {t("lab.feedback")}
          </a>
        </div>
      </div>
    </div>
  );
};

const Laboratorium = () => {
  const { t } = useTranslation();
  usePageTitle(t("lab.title"));

  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHomeButton />
      <SiteControls />
      <div className="container mx-auto max-w-5xl px-4 py-16">
        <header className="mb-10 text-center flex flex-col items-center">
          <div className="w-12 h-12 rounded-xl flex items-center justify-center text-amber-600 dark:text-amber-400 bg-amber-500/10 mb-4">
            <FlaskConical className="w-6 h-6" aria-hidden />
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">{t("lab.title")}</h1>
          <p className="text-muted-foreground mt-2 max-w-2xl">{t("lab.subtitle")}</p>
        </header>

        {sandboxApps.length === 0 ? (
          <p className="text-center text-muted-foreground">{t("lab.empty")}</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {sandboxApps.map((app) => (
              <LabCard key={app.key} app={app} />
            ))}
          </div>
        )}

        <p className="mt-8 text-center text-xs text-muted-foreground max-w-2xl mx-auto">{t("lab.note")}</p>

        <div className="mt-16">
          <PageFooter />
        </div>
      </div>
    </div>
  );
};

export default Laboratorium;
