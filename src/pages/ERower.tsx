"use client";

import { Suspense, lazy, useCallback, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import i18n from "@/i18n";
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
          <RideView build={save.build} stats={stats} track={track} rideSeed={save.ridesCount} onFinish={finishRide} onQuit={() => setPhase("garage")} />
        </Suspense>
      </>
    );
  }

  // Garaz i wynik to pelnoekranowa "aplikacja": bez naglowka strony, stopki i opisu.
  // Kolumna ma max 480 px (telefon), a w poziomie szeroka (dwa panele w Garage/RideResult).
  // h1 zostaje sr-only dla czytnikow ekranu i SEO.
  return (
    // W normalnym przeplywie (nie fixed): #root ma wtedy wysokosc, a ekran i tak wypelnia h-dvh.
    <div className="flex h-dvh w-full justify-center overflow-hidden bg-[#0a150e]">
      <h1 className="sr-only">{t("projects.erower.title")}</h1>
      <div className="relative h-dvh w-full overflow-hidden portrait:max-w-[480px] landscape:max-w-[1100px]">
        {phase === "garage" && <Garage save={save} onChange={update} onStartRide={() => setPhase("ride")} />}
        {phase === "result" && summary && (
          <RideResult save={save} summary={summary} onChange={update} onContinue={() => setPhase("garage")} />
        )}
      </div>
    </div>
  );
};

export default ERower;
