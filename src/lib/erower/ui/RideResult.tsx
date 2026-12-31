// Ekran wyniku jazdy. Rozliczenie (rekord, wyzwania, zuzycie, nowy targ) liczymy RAZ:
// processRide w lazy-initializerze useState (czysta funkcja, StrictMode moze ja
// wywolac dwa razy, ale zachowany zostanie jeden wynik), a zapis idzie jednym efektem
// z guardem w ref (StrictMode odpala efekty podwojnie, ref przezywa ten zabieg).
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Coins, Flag, Package, Trophy, Wrench } from "lucide-react";
import { Chip, HEADING, UI } from "./app-kit";
import { placeKeyOf, sellBikeAndCheck } from "../sim/challenges";
import { bikeSellPrice, RIDE_PAY_PER_KM } from "../sim/economy";
import { COIN_VALUE, DELIVERY_VALUE } from "../track-pickups";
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

function Metric({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className={`flex flex-col items-center rounded-2xl px-1 py-2.5 ${UI.cardSoft}`}>
      <dd className="text-base font-extrabold leading-none tabular-nums">{value}{unit && <small className="ml-0.5 text-[10px] font-bold text-[#fff3dc]/60">{unit}</small>}</dd>
      <dt className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-[#fff3dc]/55">{label}</dt>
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

  const earnedTotal = outcome.reward + outcome.pay + outcome.bonus;
  const coinCount = summary.coins ?? 0;
  const deliveredCount = summary.parcelsDelivered ?? 0;

  return (
    <div
      className={`flex h-full w-full flex-col landscape:flex-row ${UI.screen}`}
      style={{ paddingTop: "env(safe-area-inset-top)", paddingLeft: "env(safe-area-inset-left)", paddingRight: "env(safe-area-inset-right)" }}
    >
      {/* gorna / lewa czesc: wielki dystans i przyciski */}
      <section className="flex shrink-0 flex-col items-center justify-center gap-3 bg-[radial-gradient(ellipse_at_50%_30%,#a85c2a_0%,#3b3a2b_55%,#173626_100%)] px-5 pb-5 pt-6 landscape:w-[44%] landscape:pb-6">
        <h2 className={`text-sm font-bold uppercase tracking-[0.25em] text-[#fff3dc]/75 ${HEADING}`}>{t("erower.result.title")}</h2>
        <p className="flex items-baseline gap-2" aria-label={t("erower.result.distance")}>
          <span className="text-7xl font-black leading-none tabular-nums text-[#ffcf85] drop-shadow-[0_3px_0_rgba(0,0,0,0.35)] landscape:text-6xl">{km.toFixed(2)}</span>
          <span className="text-2xl font-extrabold text-[#fff3dc]/80">{t("erower.result.unitKm")}</span>
        </p>
        {outcome.record && (
          <Chip tone="good" icon={<Trophy className="h-3.5 w-3.5" aria-hidden="true" />}>{t("erower.result.record")}</Chip>
        )}
        {earnedTotal > 0 && (
          <p className="flex items-center gap-1.5 rounded-full bg-black/35 px-3 py-1 text-sm font-extrabold text-[#ffcf85]">
            <Coins className="h-4 w-4" aria-hidden="true" />+{t("erower.garage.price", { price: earnedTotal })}
          </p>
        )}
        {soldFor !== null && <p role="status" className="text-sm font-bold text-[#6fdc8c]">{t("erower.result.sold", { price: soldFor })}</p>}
        <div className="mt-1 flex w-full max-w-[340px] flex-col gap-2">
          <button type="button" onClick={onContinue} className={`flex h-14 items-center justify-center gap-2 text-lg ${UI.btnPrimary} ${UI.press}`}>
            <Wrench className="h-5 w-5" aria-hidden="true" />{t("erower.result.toGarage")}
          </button>
          {soldFor === null && price > 0 && (
            <button type="button" onClick={sell} className={`h-12 px-3 text-sm ${UI.btnSecondary} ${UI.press}`}>
              {t("erower.result.sellBike", { price })}
            </button>
          )}
        </div>
      </section>

      {/* dolna / prawa czesc: szczegoly w przewijanym panelu */}
      <section
        className={`flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain rounded-t-[28px] px-3 pb-[max(env(safe-area-inset-bottom),1rem)] pt-4 landscape:rounded-none ${UI.panel}`}
      >
        <dl className="grid grid-cols-2 gap-2">
          <Metric label={t("erower.result.time")} value={fmtTime(summary.time)} />
          <Metric label={t("erower.result.avg")} value={avg.toFixed(1)} unit={t("erower.result.unitKmh")} />
          <Metric label={t("erower.result.max")} value={(summary.maxSpeed * 3.6).toFixed(0)} unit={t("erower.result.unitKmh")} />
          <Metric label={t("erower.result.whPerKm")} value={whKm.toFixed(1)} unit={t("erower.result.unitWhKm")} />
        </dl>
        <div className={`rounded-2xl p-3 ${UI.card}`}>
          <h3 className={`mb-2 flex items-center gap-2 text-sm font-extrabold ${HEADING}`}><Flag className="h-4 w-4 text-[#ffb84d]" aria-hidden="true" />{t("erower.result.checkpoints")}</h3>
          {summary.checkpoints.length === 0 ? (
            <p className={`text-sm ${UI.muted}`}>{t("erower.result.noCheckpoints")}</p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {summary.checkpoints.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 rounded-xl bg-black/20 px-3 py-2 text-sm">
                  <span className="flex items-center gap-2 font-bold"><CheckCircle2 className="h-4 w-4 text-[#6fdc8c]" aria-hidden="true" />{t(placeKeyOf(c.id))}</span>
                  <span className="tabular-nums text-[#fff3dc]/70">{fmtTime(c.time)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className={`rounded-2xl p-3 ${UI.card}`}>
          <h3 className={`mb-2 flex items-center gap-2 text-sm font-extrabold ${HEADING}`}><Trophy className="h-4 w-4 text-[#ffb84d]" aria-hidden="true" />{t("erower.result.newChallenges")}</h3>
          {outcome.completed.length === 0 ? (
            <p className={`text-sm ${UI.muted}`}>{t("erower.result.noNewChallenges")}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {outcome.completed.map((c) => (
                <li key={c.id} className="flex items-start gap-2 rounded-xl border border-[#6fdc8c]/30 bg-[#2f8f4e]/25 p-2.5 text-sm">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#6fdc8c]" aria-hidden="true" />
                  <div>
                    <p className="font-bold">{t(`erower.challenges.${c.id}.name`)}</p>
                    <p className="text-xs text-[#fff3dc]/70">
                      {c.ending ? t("erower.garage.rewardEnding") : t("erower.garage.reward", { amount: c.reward })}
                      {c.unlocksTier > 0 && `, ${t("erower.garage.rewardUnlock", { tier: c.unlocksTier })}`}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {outcome.reward > 0 && <p className="mt-2 text-sm font-extrabold text-[#ffcf85]">{t("erower.result.earned", { amount: outcome.reward })}</p>}
        </div>

        {outcome.bonus > 0 && (
          <div className={`rounded-2xl p-3 ${UI.card}`}>
            <h3 className={`mb-2 flex items-center gap-2 text-sm font-extrabold ${HEADING}`}><Package className="h-4 w-4 text-[#ffb84d]" aria-hidden="true" />{t("erower.result.pickupsTitle")}</h3>
            <ul className="flex flex-col gap-1.5 text-sm font-bold text-[#ffcf85]">
              {coinCount > 0 && <li className="rounded-xl bg-black/20 px-3 py-2">{t("erower.result.coins", { count: coinCount, amount: coinCount * COIN_VALUE })}</li>}
              {deliveredCount > 0 && <li className="rounded-xl bg-black/20 px-3 py-2">{t("erower.result.deliveries", { count: deliveredCount, amount: deliveredCount * DELIVERY_VALUE })}</li>}
            </ul>
          </div>
        )}

        {outcome.pay > 0 && (
          <p className={`rounded-2xl px-3 py-2.5 text-sm font-bold text-[#ffcf85] ${UI.cardSoft}`}>{t("erower.result.pay", { amount: outcome.pay, rate: RIDE_PAY_PER_KM })}</p>
        )}
        <p className={`px-1 text-xs ${UI.muted}`}>{t("erower.result.wear")}</p>
      </section>
    </div>
  );
};
