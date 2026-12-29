"use client";

import { Suspense, lazy, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
import { SiteHomeButton } from "@/components/SiteHomeButton";
import { SiteControls } from "@/components/SiteControls";
import { PageFooter } from "@/components/PageFooter";
import { useProjectPageTitle } from "@/hooks/use-page-title";
import { createTrack } from "@/lib/erower/track";
import { computeStats } from "@/lib/erower/sim/bike";
import { loadSave, storeSave } from "@/lib/erower/sim/save";
import { Garage } from "@/lib/erower/ui/Garage";
import { RideResult } from "@/lib/erower/ui/RideResult";
import { rideI18n } from "@/lib/erower/i18n-ride";
import * as garageModule from "@/lib/erower/i18n-garage";
import { findBundle, registerBundles } from "@/lib/erower/i18n-register";
import type { RideSummary, SaveState } from "@/lib/erower/types";

// Tlumaczenia gry ida z chunkiem strony (nie z glownego bundla). Najpierw jazda
// (m.in. domyslne nazwy miejsc), potem garaz - on nadpisuje wspolne klucze.
registerBundles(i18n, findBundle({ rideI18n }), findBundle(garageModule));

// Ciezki widok 3D (three.js) ladujemy dopiero przy pierwszej jezdzie: garaz
// otwiera sie bez pobierania silnika graficznego.
const RideView = lazy(() => import("@/lib/erower/ui/RideView"));

type Phase = "garage" | "ride" | "result";

const ERower = () => {
  useProjectPageTitle("erower");
  const { t } = useTranslation();
  const [phase, setPhase] = useState<Phase>("garage");
  const [save, setSave] = useState<SaveState>(loadSave);
  const [summary, setSummary] = useState<RideSummary | null>(null);
  // Jedna trasa na sesje: ta sama dla fizyki i renderu (seed 1990 z projektu gry).
  const track = useMemo(() => createTrack(1990), []);
  const stats = useMemo(() => computeStats(save.build), [save.build]);

  // Zapis po kazdej zmianie (garaz, wynik): localStorage jest tani, a utrata
  // postepu po zamknieciu karty boli bardziej niz kilka zbednych zapisow.
  const update = useCallback((next: SaveState) => {
    setSave(next);
    storeSave(next);
  }, []);

  const finishRide = useCallback((s: RideSummary) => {
    setSummary(s);
    setPhase("result");
  }, []);

  if (phase === "ride") {
    return (
      <>
        <h1 className="sr-only">{t("projects.erower.title")}</h1>
        <Suspense fallback={<div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1a1612] text-amber-100">…</div>}>
          <RideView build={save.build} stats={stats} track={track} onFinish={finishRide} onQuit={() => setPhase("garage")} />
        </Suspense>
      </>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-amber-50 to-orange-100 text-stone-900 dark:from-[#1d1812] dark:to-[#120f0b] dark:text-amber-50">
      <SiteHomeButton />
      <SiteControls />
      <div className="container mx-auto max-w-5xl px-4 pb-8 pt-16">
        <header className="mb-4">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{t("projects.erower.title")}</h1>
          <p className="mt-1 text-sm opacity-70">{t("projects.erower.description")}</p>
        </header>
        {phase === "garage" && <Garage save={save} onChange={update} onStartRide={() => setPhase("ride")} />}
        {phase === "result" && summary && (
          <RideResult save={save} summary={summary} onChange={update} onContinue={() => setPhase("garage")} />
        )}
        <PageFooter />
      </div>
    </div>
  );
};

export default ERower;
