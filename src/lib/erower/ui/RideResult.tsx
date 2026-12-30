// Ekran wyniku jazdy. Rozliczenie (rekord, wyzwania, zuzycie, nowy targ) liczymy RAZ:
// processRide w lazy-initializerze useState (czysta funkcja, StrictMode moze ja
// wywolac dwa razy, ale zachowany zostanie jeden wynik), a zapis idzie jednym efektem
// z guardem w ref (StrictMode odpala efekty podwojnie, ref przezywa ten zabieg).
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Flag, Trophy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { placeKeyOf, sellBikeAndCheck } from "../sim/challenges";
import { bikeSellPrice, RIDE_PAY_PER_KM } from "../sim/economy";
import { processRide } from "../sim/progress";
import type { RideSummary, SaveState } from "../types";

export interface RideResultProps {
  save: SaveState;
  summary: RideSummary;
  onChange: (save: SaveState) => void;
  onContinue: () => void;
}

const fmtTime = (s: number) => {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

export const RideResult = ({ save, summary, onChange, onContinue }: RideResultProps) => {
  const { t } = useTranslation();
  const [outcome] = useState(() => processRide(save, summary));
  const [soldFor, setSoldFor] = useState<number | null>(null);
  const applied = useRef(false);

  useEffect(() => {
    if (applied.current) return;
    applied.current = true;
    onChange(outcome.save);
    // onChange celowo poza zaleznosciami: rozliczenie ma sie wykonac dokladnie raz
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const km = summary.distance / 1000;
  const avg = summary.time > 0 ? (summary.distance / summary.time) * 3.6 : 0;
  const whKm = km > 0.05 ? summary.energyUsedWh / km : 0;
  const price = bikeSellPrice(outcome.save);

  const sell = () => {
    const r = sellBikeAndCheck(outcome.save);
    setSoldFor(r.price);
    onChange(r.save);
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-5 p-4 md:p-6">
      <header className="flex flex-wrap items-center gap-3">
        <h2 className="text-2xl font-bold">{t("erower.result.title")}</h2>
        {outcome.record && (
          <Badge className="gap-1"><Trophy className="h-3.5 w-3.5" aria-hidden="true" />{t("erower.result.record")}</Badge>
        )}
      </header>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Metric label={t("erower.result.distance")} value={`${km.toFixed(2)} ${t("erower.result.unitKm")}`} />
        <Metric label={t("erower.result.time")} value={fmtTime(summary.time)} />
        <Metric label={t("erower.result.avg")} value={`${avg.toFixed(1)} ${t("erower.result.unitKmh")}`} />
        <Metric label={t("erower.result.max")} value={`${(summary.maxSpeed * 3.6).toFixed(1)} ${t("erower.result.unitKmh")}`} />
        <Metric label={t("erower.result.whPerKm")} value={`${whKm.toFixed(1)} ${t("erower.result.unitWhKm")}`} />
      </dl>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-lg"><Flag className="h-5 w-5" aria-hidden="true" />{t("erower.result.checkpoints")}</CardTitle>
        </CardHeader>
        <CardContent>
          {summary.checkpoints.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("erower.result.noCheckpoints")}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {summary.checkpoints.map((c) => (
                <li key={c.id} className="flex justify-between gap-2 text-sm">
                  <span>{t(placeKeyOf(c.id))}</span>
                  <span className="tabular-nums text-muted-foreground">{fmtTime(c.time)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-lg"><Trophy className="h-5 w-5" aria-hidden="true" />{t("erower.result.newChallenges")}</CardTitle>
        </CardHeader>
        <CardContent>
          {outcome.completed.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("erower.result.noNewChallenges")}</p>
          ) : (
            <>
              <ul className="flex flex-col gap-2">
                {outcome.completed.map((c) => (
                  <li key={c.id} className="flex items-start gap-2 text-sm">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    <div>
                      <p className="font-medium">{t(`erower.challenges.${c.id}.name`)}</p>
                      <p className="text-xs text-muted-foreground">
                        {c.ending ? t("erower.garage.rewardEnding") : t("erower.garage.reward", { amount: c.reward })}
                        {c.unlocksTier > 0 && `, ${t("erower.garage.rewardUnlock", { tier: c.unlocksTier })}`}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
              {outcome.reward > 0 && <p className="mt-3 text-sm font-semibold">{t("erower.result.earned", { amount: outcome.reward })}</p>}
            </>
          )}
        </CardContent>
      </Card>

      {outcome.pay > 0 && (
        <p className="text-sm font-semibold">{t("erower.result.pay", { amount: outcome.pay, rate: RIDE_PAY_PER_KM })}</p>
      )}
      <p className="text-xs text-muted-foreground">{t("erower.result.wear")}</p>
      {soldFor !== null && <p role="status" className="text-sm font-medium text-primary">{t("erower.result.sold", { price: soldFor })}</p>}

      <div className="flex flex-wrap gap-3">
        <Button size="lg" onClick={onContinue}>{t("erower.result.toGarage")}</Button>
        {soldFor === null && price > 0 && (
          <Button size="lg" variant="outline" onClick={sell}>{t("erower.result.sellBike", { price })}</Button>
        )}
      </div>
    </div>
  );
};
