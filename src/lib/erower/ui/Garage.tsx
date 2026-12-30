// Garaz na dzialce: skladanie roweru z czesci, targ, magazyn, statystyki i wyzwania.
// Cala logika siedzi w sim/ (czyste funkcje na SaveState); tu tylko widok i handlery.
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertTriangle, Bike, CheckCircle2, Circle, Coins, Trophy, Wrench } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { computeStats, previewMount } from "../sim/bike";
import { tierOf } from "../sim/catalog";
import { CHALLENGES, isGameWon, sellBikeAndCheck } from "../sim/challenges";
import {
  bikeSellPrice, buyPart, mountPart, needsSideGig, offerPrice, partSellPrice, SIDE_GIG_PAY, SLOTS, sellPart,
  sideGig, unmountPart,
} from "../sim/economy";
import type { Part, PartSlot, SaveState } from "../types";

export interface GarageProps {
  save: SaveState;
  onChange: (save: SaveState) => void;
  onStartRide: () => void;
}

type TFn = (key: string, opts?: Record<string, unknown>) => string;

function specLine(p: Part, t: TFn): string {
  switch (p.slot) {
    case "frame":
      return t("erower.garage.specFrame", { mass: p.mass, cda: p.cda, bat: p.maxBatteryMass });
    case "motor":
      return t("erower.garage.specMotor", { power: p.ratedPower, volt: p.nominalVoltage, eff: Math.round(p.efficiency * 100) });
    case "battery":
      return t("erower.garage.specBattery", {
        volt: Math.round(p.series * p.cellVoltage * 10) / 10, ah: p.parallel * p.cellAh, mass: p.mass,
      });
    case "controller":
      return t("erower.garage.specController", { amps: p.maxCurrent, limit: p.speedLimitKmh });
    case "tires":
      return t("erower.garage.specTires", { rf: p.rollingFactor, grip: Math.round(p.offroadGrip * 100) });
  }
}

/** Linijka "zasieg po montazu" przy ofercie lub czesci z magazynu. */
function RangePreview({ save, part, t }: { save: SaveState; part: Part; t: TFn }) {
  const pv = previewMount(save.build, part);
  if (!pv) return null;
  const d = Math.round(pv.delta * 10) / 10;
  const tone = d > 0.05 ? "text-emerald-600 dark:text-emerald-400" : d < -0.05 ? "text-destructive" : "text-muted-foreground";
  return (
    <p className="text-xs">
      {t("erower.garage.rangeAfter", { km: pv.rangeKm.toFixed(1) })}{" "}
      <span className={`font-semibold tabular-nums ${tone}`}>({d > 0 ? "+" : ""}{d.toFixed(1)} km)</span>
      {pv.warnings.map((w) => (
        <span key={w} className="mt-0.5 flex items-start gap-1 text-amber-600 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />{t(w)}
        </span>
      ))}
    </p>
  );
}

function PartCard({ part, t, children, showTier = true, extra }: { part: Part; t: TFn; children: React.ReactNode; showTier?: boolean; extra?: React.ReactNode }) {
  const pct = Math.round(part.condition * 100);
  return (
    <li className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-card-foreground">
      <div className="flex items-start justify-between gap-2">
        <h4 className="text-sm font-semibold leading-tight">{t(part.nameKey)}</h4>
        {showTier && <Badge variant="secondary">{t("erower.garage.tier", { tier: tierOf(part) })}</Badge>}
      </div>
      <p className="text-xs text-muted-foreground">{t(`erower.partDesc.${part.catalogId}`)}</p>
      <p className="text-xs">{specLine(part, t)}</p>
      <div className="flex items-center gap-2">
        <Progress
          value={pct}
          className="h-2 flex-1"
          aria-label={t("erower.garage.condition", { pct })}
        />
        <span className="text-xs tabular-nums text-muted-foreground">{t("erower.garage.condition", { pct })}</span>
      </div>
      {extra}
      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">{children}</div>
    </li>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 border-b border-border/50 py-1.5 last:border-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

export const Garage = ({ save, onChange, onStartRide }: GarageProps) => {
  const { t } = useTranslation();
  const tt = t as unknown as TFn;
  const stats = useMemo(() => computeStats(save.build), [save.build]);
  const [confirmSell, setConfirmSell] = useState(false);
  const [notice, setNotice] = useState("");

  const sellPrice = bikeSellPrice(save);
  const hasBike = SLOTS.some((s) => save.build[s]);
  const stuck = needsSideGig(save);
  const slotName = (s: PartSlot) => t(`erower.slots.${s}`);

  const doSellBike = () => {
    const r = sellBikeAndCheck(save);
    setConfirmSell(false);
    setNotice(t("erower.garage.sold", { price: r.price }));
    onChange(r.save);
  };

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-bold">
            <Wrench className="h-6 w-6" aria-hidden="true" />
            {t("erower.garage.title")}
          </h2>
          <p className="max-w-prose text-sm text-muted-foreground">{t("erower.garage.subtitle")}</p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border bg-card px-3 py-2" role="status" aria-label={t("erower.garage.money")}>
          <Coins className="h-5 w-5 text-primary" aria-hidden="true" />
          <span className="text-sm text-muted-foreground">{t("erower.garage.money")}</span>
          <strong className="text-lg tabular-nums">{t("erower.garage.price", { price: save.money })}</strong>
        </div>
      </header>

      <p role="status" aria-live="polite" className="min-h-5 text-sm text-primary">{notice}</p>
      {isGameWon(save) && <p className="rounded-lg border border-primary/40 bg-primary/10 p-3 text-sm">{t("erower.garage.gameWon")}</p>}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        {/* Prawa kolumna na telefonie idzie na gore: przycisk jazdy ma byc pod kciukiem. */}
        <div className="flex flex-col gap-6 lg:order-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Bike className="h-5 w-5" aria-hidden="true" />
                {t("erower.garage.stats")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <dl>
                <Stat label={t("erower.garage.statMass")} value={`${stats.mass.toFixed(1)} kg`} />
                <Stat label={t("erower.garage.statVoltage")} value={`${Math.round(stats.packVoltage * 10) / 10} V`} />
                <Stat label={t("erower.garage.statEnergy")} value={`${Math.round(stats.energyWh)} Wh`} />
                <Stat label={t("erower.garage.statPower")} value={`${Math.round(stats.maxWheelPower)} W`} />
                <Stat label={t("erower.garage.statLimit")} value={`${stats.speedLimitKmh} km/h`} />
                <Stat label={t("erower.garage.statRange")} value={stats.complete ? `${stats.estimatedRangeKm.toFixed(1)} km` : "-"} />
              </dl>
              <p className="mt-1 text-xs text-muted-foreground">{t("erower.garage.rangeHint")}</p>
              <h3 className="mt-3 text-sm font-semibold">{t("erower.garage.warnings")}</h3>
              {stats.warnings.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("erower.garage.noWarnings")}</p>
              ) : (
                <ul className="mt-1 flex flex-col gap-1.5">
                  {stats.warnings.map((w) => (
                    <li key={w} className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-300">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{t(w)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex flex-col gap-3 pt-6">
              <Button size="lg" onClick={onStartRide} disabled={!stats.complete} aria-describedby={stats.complete ? undefined : "erower-ride-hint"}>
                {t("erower.garage.startRide")}
              </Button>
              {!stats.complete && (
                <p id="erower-ride-hint" className="text-xs text-muted-foreground">{t("erower.garage.startRideDisabled")}</p>
              )}
              {stuck && (
                <div className="flex flex-col gap-1">
                  <Button variant="secondary" onClick={() => onChange(sideGig(save))}>
                    {t("erower.garage.sideGig", { pay: SIDE_GIG_PAY })}
                  </Button>
                  <p className="text-xs text-muted-foreground">{t("erower.garage.sideGigHint")}</p>
                </div>
              )}
              {hasBike &&
                (confirmSell ? (
                  <div className="flex flex-col gap-2 rounded-md border border-destructive/40 p-2">
                    <p className="text-sm">{t("erower.garage.sellBikeConfirm", { price: sellPrice })}</p>
                    <div className="flex gap-2">
                      <Button variant="destructive" size="sm" onClick={doSellBike}>{t("erower.garage.sellBikeYes")}</Button>
                      <Button variant="outline" size="sm" onClick={() => setConfirmSell(false)}>{t("erower.garage.cancel")}</Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    <Button variant="outline" onClick={() => setConfirmSell(true)}>
                      {t("erower.garage.sellBike", { price: sellPrice })}
                    </Button>
                    <p className="text-xs text-muted-foreground">{t("erower.garage.sellBikeHint")}</p>
                  </div>
                ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg">
                <Trophy className="h-5 w-5" aria-hidden="true" />
                {t("erower.garage.challenges")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col gap-2">
                {CHALLENGES.map((c) => {
                  const done = save.completedChallenges.includes(c.id);
                  return (
                    <li key={c.id} className="flex items-start gap-2">
                      {done ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                      ) : (
                        <Circle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      )}
                      <div className="min-w-0 text-sm">
                        <p className={done ? "font-medium line-through decoration-muted-foreground/60" : "font-medium"}>
                          {t(`erower.challenges.${c.id}.name`)}
                          <span className="sr-only">{`: ${done ? t("erower.garage.challengeDone") : t("erower.garage.challengeTodo")}`}</span>
                        </p>
                        <p className="text-xs text-muted-foreground">{t(`erower.challenges.${c.id}.desc`)}</p>
                        <p className="text-xs">
                          {c.ending ? t("erower.garage.rewardEnding") : t("erower.garage.reward", { amount: c.reward })}
                          {c.unlocksTier > 0 && `, ${t("erower.garage.rewardUnlock", { tier: c.unlocksTier })}`}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>
        </div>

        <div className="flex flex-col gap-6 lg:order-1">
          <section aria-labelledby="erower-bike-h">
            <h3 id="erower-bike-h" className="mb-2 text-lg font-semibold">{t("erower.garage.bike")}</h3>
            <ul className="grid gap-3 sm:grid-cols-2">
              {SLOTS.map((slot) => {
                const part = save.build[slot];
                if (!part) {
                  return (
                    <li key={slot} className="flex min-h-32 flex-col items-center justify-center gap-1 rounded-lg border border-dashed p-3 text-center text-muted-foreground">
                      <span className="text-sm font-semibold">{slotName(slot)}</span>
                      <span className="text-xs">{t("erower.garage.empty")}</span>
                    </li>
                  );
                }
                return (
                  <PartCard key={slot} part={part} t={tt}>
                    <span className="text-xs font-medium text-muted-foreground">{slotName(slot)}</span>
                    <Button
                      size="sm" variant="outline" className="ml-auto"
                      aria-label={`${t("erower.garage.unmount")}: ${t(part.nameKey)}`}
                      onClick={() => onChange(unmountPart(save, slot))}
                    >
                      {t("erower.garage.unmount")}
                    </Button>
                  </PartCard>
                );
              })}
            </ul>
          </section>

          <section aria-labelledby="erower-inv-h">
            <h3 id="erower-inv-h" className="mb-2 text-lg font-semibold">{t("erower.garage.inventory")}</h3>
            {save.inventory.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("erower.garage.inventoryEmpty")}</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {save.inventory.map((p) => (
                  <PartCard key={p.id} part={p} t={tt} extra={<RangePreview save={save} part={p} t={tt} />}>
                    <Button size="sm" aria-label={`${t("erower.garage.mount")}: ${t(p.nameKey)}`} onClick={() => onChange(mountPart(save, p.id))}>
                      {t("erower.garage.mount")}
                    </Button>
                    <Button
                      size="sm" variant="outline" className="ml-auto"
                      aria-label={`${t("erower.garage.sell")}: ${t(p.nameKey)}`}
                      onClick={() => onChange(sellPart(save, p.id))}
                    >
                      {t("erower.garage.sell")} {t("erower.garage.price", { price: partSellPrice(p) })}
                    </Button>
                  </PartCard>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="erower-market-h">
            <h3 id="erower-market-h" className="text-lg font-semibold">{t("erower.garage.market")}</h3>
            <p className="mb-2 text-xs text-muted-foreground">{t("erower.garage.marketHint")}</p>
            {save.market.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("erower.garage.marketEmpty")}</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {save.market.map((p) => {
                  const price = offerPrice(p);
                  const afford = save.money >= price;
                  return (
                    <PartCard key={p.id} part={p} t={tt} extra={<RangePreview save={save} part={p} t={tt} />}>
                      <span className="text-sm font-semibold tabular-nums">
                        {price === 0 ? t("erower.garage.free") : t("erower.garage.price", { price })}
                      </span>
                      <Button
                        size="sm" className="ml-auto" disabled={!afford}
                        aria-label={`${t("erower.garage.buy")}: ${t(p.nameKey)}, ${price === 0 ? t("erower.garage.free") : t("erower.garage.price", { price })}`}
                        onClick={() => onChange(buyPart(save, p.id))}
                      >
                        {t("erower.garage.buy")}
                      </Button>
                    </PartCard>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
