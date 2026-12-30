// Garaz na dzialce jako ekran aplikacji mobilnej: u gory kasa i zasieg, na srodku rower 3D,
// na dole zakladki Rower / Targ / Magazyn / Wyzwania. Cala logika siedzi w sim/ (czyste
// funkcje na SaveState); tu tylko widok i handlery.
import { Suspense, lazy, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  AlertTriangle, Bike, CheckCircle2, ChevronRight, Coins, Home, Languages, Package, Play, Store, Trophy, Wrench,
} from "lucide-react";
import i18n from "@/i18n";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { computeStats, previewMount } from "../sim/bike";
import { tierOf } from "../sim/catalog";
import { CHALLENGES, isGameWon, sellBikeAndCheck } from "../sim/challenges";
import {
  bikeSellPrice, buyPart, mountPart, needsSideGig, offerPrice, partSellPrice, SIDE_GIG_PAY, SLOTS, sellPart,
  sideGig, unmountPart,
} from "../sim/economy";
import type { Part, PartSlot, SaveState } from "../types";
import { Chip, ConditionBar, HEADING, SLOT_ICON, UI } from "./app-kit";

// Podglad 3D ladujemy leniwie: three.js nie jest potrzebny, dopoki garaz sie nie narysuje.
const BikePreview = lazy(() => import("./BikePreview"));

export interface GarageProps {
  save: SaveState;
  onChange: (save: SaveState) => void;
  onStartRide: () => void;
}

type TFn = (key: string, opts?: Record<string, unknown>) => string;
type Tab = "bike" | "market" | "storage" | "challenges";
type Where = "mounted" | "inventory" | "market";
interface Detail { part: Part; where: Where }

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

/** Zielona plakietka "+18.4 km" (zasieg po zamontowaniu) i ostrzezenia jako male chipy. */
function RangeBadge({ save, part, t, full = false }: { save: SaveState; part: Part; t: TFn; full?: boolean }) {
  const pv = previewMount(save.build, part);
  if (!pv) return null;
  const d = Math.round(pv.delta * 10) / 10;
  const tone = d > 0.05 ? "good" : d < -0.05 ? "bad" : "neutral";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Chip tone={tone} icon={<span aria-hidden="true">⚡</span>}>
        <span className="text-xs tabular-nums">{d > 0 ? "+" : ""}{d.toFixed(1)} km</span>
      </Chip>
      <span className="text-[11px] font-semibold tabular-nums text-[#fff3dc]/70">{t("erower.garage.rangeAfter", { km: pv.rangeKm.toFixed(1) })}</span>
      {pv.warnings.length > 0 &&
        (full ? (
          pv.warnings.map((w) => (
            <Chip key={w} wrap tone="warn" icon={<AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />}>{t(w)}</Chip>
          ))
        ) : (
          <Chip tone="warn" icon={<AlertTriangle className="h-3 w-3" aria-hidden="true" />}>
            <span className="sr-only">{pv.warnings.map((w) => t(w)).join(" ")}</span>
            <span aria-hidden="true">{pv.warnings.length}</span>
          </Chip>
        ))}
    </div>
  );
}

/** Wiersz oferty / magazynu: lewa czesc otwiera szczegoly, prawa to glowna akcja. */
function PartRow({
  part, t, onOpen, preview, action,
}: { part: Part; t: TFn; onOpen: () => void; preview?: React.ReactNode; action: React.ReactNode }) {
  const Icon = SLOT_ICON[part.slot];
  const pct = Math.round(part.condition * 100);
  return (
    <li className={`flex items-stretch gap-2 rounded-2xl p-2 ${UI.card}`}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${t("erower.garage.details")}: ${t(part.nameKey)}`}
        className={`flex min-h-[64px] min-w-0 flex-1 items-center gap-3 rounded-xl p-1 text-left ${UI.press}`}
      >
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-black/25 text-[#ffb84d]">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="line-clamp-2 text-sm font-bold leading-tight">{t(part.nameKey)}</span>
          <span className="flex items-center gap-2">
            <ConditionBar pct={pct} label={t("erower.garage.condition", { pct })} className="flex-1" />
            <Chip>{t("erower.garage.tierBadge", { tier: tierOf(part) })}</Chip>
          </span>
          {preview}
        </span>
      </button>
      <div className="flex shrink-0 items-center">{action}</div>
    </li>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={`flex flex-col items-center justify-center rounded-2xl px-1 py-2.5 text-center ${UI.cardSoft}`}>
      <dd className="text-lg font-extrabold leading-none tabular-nums">{value}</dd>
      <dt className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-[#fff3dc]/55">{label}</dt>
    </div>
  );
}

export const Garage = ({ save, onChange, onStartRide }: GarageProps) => {
  const { t } = useTranslation();
  const tt = t as unknown as TFn;
  const stats = useMemo(() => computeStats(save.build), [save.build]);
  const [tab, setTab] = useState<Tab>("bike");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [confirmSell, setConfirmSell] = useState(false);
  const [notice, setNotice] = useState("");

  const sellPrice = bikeSellPrice(save);
  const hasBike = SLOTS.some((s) => save.build[s]);
  const stuck = needsSideGig(save);
  const slotName = (s: PartSlot) => t(`erower.slots.${s}`);
  const money = (n: number) => t("erower.garage.price", { price: n });
  const doneCount = CHALLENGES.filter((c) => save.completedChallenges.includes(c.id)).length;
  // najwyzszy poziom zamontowanych czesci: maly podpis pod paskiem kasy
  const bikeTier = Math.max(0, ...SLOTS.map((s) => { const p = save.build[s]; return p ? tierOf(p) : 0; }));

  const doSellBike = () => {
    const r = sellBikeAndCheck(save);
    setConfirmSell(false);
    setNotice(t("erower.garage.sold", { price: r.price }));
    onChange(r.save);
  };

  // Akcje na czesciach: po kazdej zamykamy szczegoly, bo czesc zmienila miejsce.
  const act = (next: SaveState) => {
    setDetail(null);
    onChange(next);
  };

  const tabs: { id: Tab; label: string; icon: typeof Bike; badge?: number }[] = [
    { id: "bike", label: t("erower.garage.tabBike"), icon: Bike },
    { id: "market", label: t("erower.garage.tabMarket"), icon: Store },
    { id: "storage", label: t("erower.garage.tabStorage"), icon: Package, badge: save.inventory.length },
    { id: "challenges", label: t("erower.garage.tabChallenges"), icon: Trophy },
  ];

  const sideGigButton = stuck ? (
    <div className="flex flex-col gap-1.5">
      <button type="button" onClick={() => onChange(sideGig(save))} className={`flex min-h-[52px] items-center justify-center gap-2 px-4 text-sm ${UI.btnSecondary} ${UI.press}`}>
        <Wrench className="h-4 w-4" aria-hidden="true" />
        {t("erower.garage.sideGig", { pay: SIDE_GIG_PAY })}
      </button>
      <p className={`px-1 text-xs ${UI.muted}`}>{t("erower.garage.sideGigHint")}</p>
    </div>
  ) : null;

  return (
    <div className={`flex h-full w-full flex-col landscape:flex-row ${UI.screen}`}>
      {/* ---------- scena: rower 3D w garazu o zachodzie ---------- */}
      <section
        className="relative min-h-0 shrink-0 basis-[44%] overflow-hidden landscape:h-full landscape:basis-[46%]"
        style={{ paddingLeft: "env(safe-area-inset-left)" }}
      >
        {/* sciana z deskami, podloga i duza poswiata zachodzacego slonca: czysty CSS, zero tekstur */}
        <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(180deg,#1f3b2c_0%,#34553b_60%,#7a5330_60.2%,#4a3220_100%)]" />
        <div aria-hidden="true" className="absolute inset-x-0 top-0 h-[60%] opacity-25 [background:repeating-linear-gradient(90deg,transparent_0,transparent_46px,rgba(0,0,0,0.5)_46px,rgba(0,0,0,0.5)_48px)]" />
        <div aria-hidden="true" className="absolute inset-0 bg-[radial-gradient(ellipse_70%_55%_at_50%_52%,rgba(255,196,110,0.75),rgba(255,140,60,0.25)_55%,transparent_75%)]" />
        <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/45 to-transparent" />

        <Suspense
          fallback={
            <div className="absolute inset-0 grid place-items-center">
              <Bike className="h-16 w-16 animate-pulse text-[#ffb84d]/60 motion-reduce:animate-none" aria-hidden="true" />
            </div>
          }
        >
          <BikePreview build={save.build} className="absolute inset-0 pb-16 pt-16" />
        </Suspense>

        {/* gorny pasek: powrot do strony, kasa, zasieg, jezyk */}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-2 px-3 pt-[calc(env(safe-area-inset-top)+0.5rem)]">
          <Link
            to="/"
            aria-label={t("index.allProjects")}
            title={t("index.allProjects")}
            className={`pointer-events-auto grid h-11 w-11 shrink-0 place-items-center rounded-full bg-black/35 text-[#fff3dc] backdrop-blur ${UI.press}`}
          >
            <Home className="h-5 w-5" aria-hidden="true" />
          </Link>
          <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
            <div role="status" aria-label={t("erower.garage.money")} className="flex h-11 items-center gap-1.5 rounded-full bg-black/40 px-3 backdrop-blur">
              <Coins className="h-5 w-5 text-[#ffb84d]" aria-hidden="true" />
              <strong className="text-base font-extrabold tabular-nums">{money(save.money)}</strong>
            </div>
            <div className="flex h-11 items-center gap-1.5 rounded-full bg-black/40 px-3 backdrop-blur" aria-label={t("erower.garage.statRange")}>
              <span aria-hidden="true" className="text-base">⚡</span>
              <strong className="text-base font-extrabold tabular-nums">{stats.complete ? `${stats.estimatedRangeKm.toFixed(1)} km` : "- km"}</strong>
            </div>
          </div>
          <button
            type="button"
            onClick={() => i18n.changeLanguage(i18n.language === "pl" ? "en" : "pl")}
            aria-label={`${i18n.language === "pl" ? "PL" : "EN"}: ${t("index.langToggle")}`}
            title={t("index.langToggle")}
            className={`pointer-events-auto grid h-11 w-11 shrink-0 place-items-center rounded-full bg-black/35 text-[#fff3dc] backdrop-blur ${UI.press}`}
          >
            <Languages className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <p className="pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top)+3.7rem)] text-center text-[11px] font-bold uppercase tracking-wider text-[#fff3dc]/70">
          {t("erower.garage.tierBadge", { tier: bikeTier })} · {t("erower.garage.rides", { n: save.ridesCount })}
        </p>

        {/* przycisk jazdy pod kciukiem */}
        <div className="absolute inset-x-0 bottom-8 flex flex-col items-center gap-1.5 px-6">
          {notice && (
            <p role="status" aria-live="polite" className="rounded-full bg-black/55 px-3 py-1 text-xs font-bold text-[#ffcf85] backdrop-blur">{notice}</p>
          )}
          <button
            type="button"
            onClick={onStartRide}
            disabled={!stats.complete}
            aria-label={t("erower.garage.startRide")}
            aria-describedby={stats.complete ? undefined : "erower-ride-hint"}
            className={`flex h-14 w-full max-w-[320px] items-center justify-center gap-2 text-xl tracking-[0.35em] ${UI.btnPrimary} ${UI.press}`}
          >
            <Play className="h-6 w-6 fill-current" aria-hidden="true" />
            {t("erower.garage.rideGo").toUpperCase()}
          </button>
          {!stats.complete && (
            <p id="erower-ride-hint" className="text-center text-xs font-semibold text-[#fff3dc]/80">{t("erower.garage.startRideDisabled")}</p>
          )}
        </div>
      </section>

      {/* ---------- panel z zakladkami ---------- */}
      <section
        className={`relative z-10 -mt-5 flex min-h-0 flex-1 flex-col rounded-t-[28px] shadow-[0_-8px_24px_rgba(0,0,0,0.35)] landscape:mt-0 landscape:rounded-none landscape:shadow-none ${UI.panel}`}
        style={{ paddingRight: "env(safe-area-inset-right)" }}
      >
        <div
          role="tabpanel"
          id={`erower-panel-${tab}`}
          aria-labelledby={`erower-tab-${tab}`}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4 pt-4"
        >
          {isGameWon(save) && (
            <p className="mb-3 rounded-2xl border border-[#ffb84d]/40 bg-[#ffb84d]/15 p-3 text-sm font-semibold">{t("erower.garage.gameWon")}</p>
          )}

          {tab === "bike" && (
            <div className="flex flex-col gap-3">
              <ul className="grid grid-cols-2 gap-2" aria-label={t("erower.garage.bike")}>
                {SLOTS.map((slot, i) => {
                  const part = save.build[slot];
                  const Icon = SLOT_ICON[slot];
                  const span = i === SLOTS.length - 1 ? "col-span-2" : "";
                  if (!part) {
                    return (
                      <li key={slot} className={span}>
                        <button
                          type="button"
                          onClick={() => setTab("storage")}
                          aria-label={`${slotName(slot)}: ${t("erower.garage.empty")}. ${t("erower.garage.fillSlot")}`}
                          className={`flex min-h-[64px] w-full items-center gap-2 rounded-2xl border-2 border-dashed border-[#ffb84d]/40 p-2 text-left ${UI.press}`}
                        >
                          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-black/20 text-[#ffb84d]/70"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                          <span className="min-w-0">
                            <span className="block text-sm font-bold">{slotName(slot)}</span>
                            <span className="block text-xs text-[#ffb84d]">{t("erower.garage.empty")}</span>
                          </span>
                        </button>
                      </li>
                    );
                  }
                  const pct = Math.round(part.condition * 100);
                  return (
                    <li key={slot} className={span}>
                      <button
                        type="button"
                        onClick={() => setDetail({ part, where: "mounted" })}
                        aria-label={`${slotName(slot)}: ${t(part.nameKey)}. ${t("erower.garage.condition", { pct })}`}
                        className={`flex min-h-[64px] w-full items-center gap-2 rounded-2xl p-2 text-left ${UI.card} ${UI.press}`}
                      >
                        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-black/25 text-[#ffb84d]"><Icon className="h-5 w-5" aria-hidden="true" /></span>
                        <span className="flex min-w-0 flex-1 flex-col gap-1">
                          <span className="text-[10px] font-bold uppercase tracking-wide text-[#fff3dc]/55">{slotName(slot)}</span>
                          <span className="line-clamp-2 text-[13px] font-bold leading-tight">{t(part.nameKey)}</span>
                          <ConditionBar pct={pct} label={t("erower.garage.condition", { pct })} />
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <dl className="grid grid-cols-3 gap-2">
                <Stat label={t("erower.garage.statMass")} value={`${stats.mass.toFixed(1)} kg`} />
                <Stat label={t("erower.garage.statVoltage")} value={`${Math.round(stats.packVoltage * 10) / 10} V`} />
                <Stat label={t("erower.garage.statEnergy")} value={`${Math.round(stats.energyWh)} Wh`} />
                <Stat label={t("erower.garage.statPower")} value={`${Math.round(stats.maxWheelPower)} W`} />
                <Stat label={t("erower.garage.statLimit")} value={`${stats.speedLimitKmh} km/h`} />
                <Stat label={t("erower.garage.statRange")} value={stats.complete ? `${stats.estimatedRangeKm.toFixed(1)} km` : "-"} />
              </dl>
              <p className={`px-1 text-[11px] ${UI.muted}`}>{t("erower.garage.rangeHint")}</p>

              <div className="flex flex-wrap gap-1.5" aria-label={t("erower.garage.warnings")}>
                {stats.warnings.length === 0 ? (
                  <Chip tone="good" icon={<CheckCircle2 className="h-3 w-3" aria-hidden="true" />}>{t("erower.garage.noWarnings")}</Chip>
                ) : (
                  stats.warnings.map((w) => (
                    <Chip key={w} wrap tone="warn" icon={<AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />}>{t(w)}</Chip>
                  ))
                )}
              </div>

              {sideGigButton}

              {hasBike &&
                (confirmSell ? (
                  <div className="flex flex-col gap-2 rounded-2xl border border-[#ff6b5a]/50 bg-[#ff6b5a]/10 p-3">
                    <p className="text-sm font-semibold">{t("erower.garage.sellBikeConfirm", { price: sellPrice })}</p>
                    <div className="flex gap-2">
                      <button type="button" onClick={doSellBike} className={`min-h-[48px] flex-1 px-3 text-sm ${UI.btnDanger} ${UI.press}`}>{t("erower.garage.sellBikeYes")}</button>
                      <button type="button" onClick={() => setConfirmSell(false)} className={`min-h-[48px] flex-1 px-3 text-sm ${UI.btnSecondary} ${UI.press}`}>{t("erower.garage.cancel")}</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => setConfirmSell(true)}
                      className={`flex min-h-[52px] items-center justify-between gap-2 px-4 text-sm ${UI.btnSecondary} ${UI.press}`}
                    >
                      <span>{t("erower.garage.sellBike", { price: sellPrice })}</span>
                      <ChevronRight className="h-4 w-4 opacity-60" aria-hidden="true" />
                    </button>
                    <p className={`px-1 text-[11px] ${UI.muted}`}>{t("erower.garage.sellBikeHint")}</p>
                  </div>
                ))}
            </div>
          )}

          {tab === "market" && (
            <div className="flex flex-col gap-2">
              <p className={`px-1 text-xs ${UI.muted}`}>{t("erower.garage.marketHint")}</p>
              {save.market.length === 0 ? (
                <p className="rounded-2xl bg-black/20 p-4 text-center text-sm">{t("erower.garage.marketEmpty")}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {save.market.map((p) => {
                    const price = offerPrice(p);
                    const afford = save.money >= price;
                    const priceText = price === 0 ? t("erower.garage.free") : money(price);
                    return (
                      <PartRow
                        key={p.id} part={p} t={tt}
                        onOpen={() => setDetail({ part: p, where: "market" })}
                        preview={<RangeBadge save={save} part={p} t={tt} />}
                        action={
                          <button
                            type="button" disabled={!afford}
                            aria-label={`${t("erower.garage.buy")}: ${t(p.nameKey)}, ${priceText}`}
                            onClick={() => onChange(buyPart(save, p.id))}
                            className={`flex min-h-[56px] min-w-[76px] flex-col items-center justify-center px-2 ${UI.btnPrimary} ${UI.press}`}
                          >
                            <span className="text-[11px] font-bold uppercase leading-none">{t("erower.garage.buy")}</span>
                            <span className="mt-1 text-sm font-extrabold tabular-nums leading-none">{priceText}</span>
                          </button>
                        }
                      />
                    );
                  })}
                </ul>
              )}
            </div>
          )}

          {tab === "storage" && (
            <div className="flex flex-col gap-2">
              {save.inventory.length === 0 ? (
                <p className="rounded-2xl bg-black/20 p-4 text-center text-sm">{t("erower.garage.inventoryEmpty")}</p>
              ) : (
                <ul className="flex flex-col gap-2">
                  {save.inventory.map((p) => (
                    <PartRow
                      key={p.id} part={p} t={tt}
                      onOpen={() => setDetail({ part: p, where: "inventory" })}
                      preview={<RangeBadge save={save} part={p} t={tt} />}
                      action={
                        <div className="flex flex-col gap-1.5">
                          <button
                            type="button" aria-label={`${t("erower.garage.mount")}: ${t(p.nameKey)}`}
                            onClick={() => onChange(mountPart(save, p.id))}
                            className={`min-h-[44px] min-w-[84px] px-3 text-sm ${UI.btnPrimary} ${UI.press}`}
                          >
                            {t("erower.garage.mount")}
                          </button>
                          <button
                            type="button" aria-label={`${t("erower.garage.sell")}: ${t(p.nameKey)}`}
                            onClick={() => onChange(sellPart(save, p.id))}
                            className={`min-h-[44px] min-w-[84px] px-2 text-xs ${UI.btnSecondary} ${UI.press}`}
                          >
                            {t("erower.garage.sell")} {money(partSellPrice(p))}
                          </button>
                        </div>
                      }
                    />
                  ))}
                </ul>
              )}
            </div>
          )}

          {tab === "challenges" && (
            <div className="flex flex-col gap-2">
              <p className="px-1 text-sm font-bold text-[#ffb84d]">{t("erower.garage.challengesProgress", { done: doneCount, total: CHALLENGES.length })}</p>
              {sideGigButton}
              <ul className="flex flex-col gap-2">
                {CHALLENGES.map((c) => {
                  const done = save.completedChallenges.includes(c.id);
                  return (
                    <li key={c.id} className={`flex items-start gap-3 rounded-2xl p-3 ${done ? "border border-[#6fdc8c]/30 bg-[#2f8f4e]/25" : UI.card}`}>
                      <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full ${done ? "bg-[#2f8f4e] text-white" : "bg-black/25 text-[#ffb84d]"}`}>
                        {done ? <CheckCircle2 className="h-5 w-5" aria-hidden="true" /> : <Trophy className="h-4 w-4" aria-hidden="true" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold">
                          {t(`erower.challenges.${c.id}.name`)}
                          <span className="sr-only">{`: ${done ? t("erower.garage.challengeDone") : t("erower.garage.challengeTodo")}`}</span>
                        </p>
                        <p className={`text-xs ${UI.muted}`}>{t(`erower.challenges.${c.id}.desc`)}</p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          <Chip tone={done ? "good" : "warn"}>
                            {c.ending ? t("erower.garage.rewardEnding") : t("erower.garage.reward", { amount: c.reward })}
                          </Chip>
                          {c.unlocksTier > 0 && <Chip>{t("erower.garage.rewardUnlock", { tier: c.unlocksTier })}</Chip>}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        {/* dolny pasek zakladek */}
        <nav
          role="tablist"
          aria-label={t("erower.garage.title")}
          className="grid shrink-0 grid-cols-4 gap-1 border-t border-white/10 bg-[#102a1c] px-2 pt-1.5"
          style={{ paddingBottom: "max(env(safe-area-inset-bottom), 0.4rem)" }}
        >
          {tabs.map(({ id, label, icon: Icon, badge }) => {
            const on = tab === id;
            return (
              <button
                key={id} type="button" role="tab" id={`erower-tab-${id}`}
                aria-selected={on} aria-controls={`erower-panel-${id}`}
                onClick={() => setTab(id)}
                className={`relative flex min-h-[52px] flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] font-bold ${UI.press} ${on ? "bg-[#ffb84d]/15 text-[#ffb84d]" : "text-[#fff3dc]/60"}`}
              >
                <Icon className={`h-6 w-6 transition-transform motion-reduce:transition-none ${on ? "scale-110" : ""}`} aria-hidden="true" />
                {label}
                {!!badge && (
                  <span className="absolute right-[22%] top-1 grid h-4 min-w-4 place-items-center rounded-full bg-[#ff6b5a] px-1 text-[10px] font-extrabold text-white">{badge}</span>
                )}
              </button>
            );
          })}
        </nav>
      </section>

      {/* ---------- szczegoly czesci (bottom sheet) ---------- */}
      <Sheet open={detail !== null} onOpenChange={(o) => !o && setDetail(null)}>
        <SheetContent
          side="bottom"
          className="mx-auto max-w-[480px] rounded-t-[28px] border-0 bg-[#173626] p-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] text-[#fff3dc]"
        >
          {detail && (
            <DetailBody
              detail={detail} save={save} t={tt}
              slotName={slotName(detail.part.slot)}
              money={money}
              onUnmount={() => act(unmountPart(save, detail.part.slot))}
              onMount={() => act(mountPart(save, detail.part.id))}
              onSell={() => act(sellPart(save, detail.part.id))}
              onBuy={() => act(buyPart(save, detail.part.id))}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
};

function DetailBody({
  detail, save, t, slotName, money, onUnmount, onMount, onSell, onBuy,
}: {
  detail: Detail; save: SaveState; t: TFn; slotName: string; money: (n: number) => string;
  onUnmount: () => void; onMount: () => void; onSell: () => void; onBuy: () => void;
}) {
  const { part, where } = detail;
  const Icon = SLOT_ICON[part.slot];
  const pct = Math.round(part.condition * 100);
  const price = offerPrice(part);
  const afford = save.money >= price;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 pr-8">
        <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-black/25 text-[#ffb84d]"><Icon className="h-7 w-7" aria-hidden="true" /></span>
        <div className="min-w-0">
          <SheetTitle className={`text-lg font-extrabold leading-tight text-[#fff3dc] ${HEADING}`}>{t(part.nameKey)}</SheetTitle>
          <div className="mt-1 flex gap-1.5"><Chip>{slotName}</Chip><Chip>{t("erower.garage.tierBadge", { tier: tierOf(part) })}</Chip></div>
        </div>
      </div>
      <SheetDescription className="text-sm text-[#fff3dc]/80">{t(`erower.partDesc.${part.catalogId}`)}</SheetDescription>
      <p className="rounded-xl bg-black/20 px-3 py-2 text-sm font-semibold">{specLine(part, t)}</p>
      <div className="flex items-center gap-3">
        <ConditionBar pct={pct} label={t("erower.garage.condition", { pct })} className="flex-1" />
        <span className="text-xs font-bold tabular-nums">{t("erower.garage.condition", { pct })}</span>
      </div>
      {where !== "mounted" && <RangeBadge save={save} part={part} t={t} full />}
      <div className="mt-1 flex gap-2">
        {where === "mounted" && (
          <button
            type="button" onClick={onUnmount}
            aria-label={`${t("erower.garage.unmount")}: ${t(part.nameKey)}`}
            className={`min-h-[52px] flex-1 px-4 text-base ${UI.btnSecondary} ${UI.press}`}
          >
            {t("erower.garage.unmount")}
          </button>
        )}
        {where === "inventory" && (
          <>
            <button type="button" onClick={onMount} className={`min-h-[52px] flex-1 px-4 text-base ${UI.btnPrimary} ${UI.press}`}>{t("erower.garage.mount")}</button>
            <button type="button" onClick={onSell} className={`min-h-[52px] flex-1 px-4 text-sm ${UI.btnSecondary} ${UI.press}`}>
              {t("erower.garage.sell")} {money(partSellPrice(part))}
            </button>
          </>
        )}
        {where === "market" && (
          <button type="button" disabled={!afford} onClick={onBuy} className={`min-h-[52px] flex-1 px-4 text-base ${UI.btnPrimary} ${UI.press}`}>
            {t("erower.garage.buy")} {price === 0 ? t("erower.garage.free") : money(price)}
          </button>
        )}
      </div>
    </div>
  );
}
