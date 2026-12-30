// Ekran ladowania jazdy (i awarii grafiki): niebo o zachodzie w kolorach gry zamiast czarnego canvasu.
// Bez three.js, bo sluzy tez jako fallback Suspense, zanim chunk widoku 3D sie pobierze.
import { useTranslation } from "react-i18next";
import { Bike } from "lucide-react";
import { UI } from "./app-kit";

export interface RideLoadingProps {
  /** Postep 0..1. */
  progress?: number;
  /** Scena gotowa: ekran wygasa i przepuszcza dotyk. */
  fading?: boolean;
  /** Utracony kontekst WebGL. */
  lost?: boolean;
  onRetry?: () => void;
  onQuit?: () => void;
}

export function RideLoading({ progress = 0, fading = false, lost = false, onRetry, onQuit }: RideLoadingProps) {
  const { t } = useTranslation();
  const pct = Math.round(Math.max(0, Math.min(1, progress)) * 100);
  return (
    <div
      data-testid="ride-loading"
      role={lost ? "alert" : "status"}
      aria-live={lost ? "assertive" : "polite"}
      className={`fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-[linear-gradient(180deg,#14304a_0%,#3d6478_38%,#e39a52_68%,#ffcf85_74%,#21452f_74.2%,#0f2218_100%)] p-6 text-center text-[#fff3dc] transition-opacity duration-500 motion-reduce:transition-none [text-shadow:0_1px_3px_rgba(0,0,0,.6)] ${fading ? "pointer-events-none opacity-0" : "opacity-100"}`}
    >
      <div className="relative grid h-20 w-20 place-items-center">
        {!lost && (
          <div aria-hidden="true" className="absolute inset-0 animate-spin rounded-full border-4 border-white/20 border-t-[#ffb84d] motion-reduce:animate-none" />
        )}
        <Bike className="h-9 w-9 text-[#ffb84d]" aria-hidden="true" />
      </div>
      <p className="text-xl font-extrabold">{t(lost ? "erower.ride.loading.lost" : "erower.ride.loading.title")}</p>
      <p className="max-w-sm text-sm opacity-85">{t(lost ? "erower.ride.loading.lostHint" : "erower.ride.loading.hint")}</p>
      {lost ? (
        <div className="flex flex-wrap justify-center gap-3">
          <button type="button" onClick={onRetry} className={`min-h-[48px] px-5 ${UI.btnPrimary} ${UI.press}`}>
            {t("erower.ride.loading.retry")}
          </button>
          <button type="button" onClick={onQuit} className={`min-h-[48px] px-5 ${UI.btnSecondary} ${UI.press}`}>
            {t("erower.ride.loading.back")}
          </button>
        </div>
      ) : (
        <div
          role="progressbar"
          aria-label={t("erower.ride.loading.title")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className="h-2 w-56 max-w-full overflow-hidden rounded-full bg-black/40"
        >
          <div className="h-full rounded-full bg-[#ffb84d]" style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}
