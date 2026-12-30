// Klocki wspolnej oprawy "aplikacji mobilnej": ekran, paski, kafelki, odznaki.
// Jedna mocna paleta (glebokie zielenie dzialki + ciepla bursztynowa poswiata zachodu),
// bez zaleznosci od motywu strony, zeby gra wygladala tak samo wszedzie.
import type { ReactNode } from "react";
import { Battery, Bike, CircleDot, Cpu, Zap } from "lucide-react";
import type { PartSlot } from "../types";

/** Stale klasy: tlo, powierzchnie, akcenty. Zebrane w jednym miejscu, zeby latwo stroic. */
/** Naglowki w grze: zwykly krój bez kapitalikow i ozdobnych pseudo-elementow motywu strony. */
export const HEADING = "font-sans normal-case tracking-normal before:hidden after:hidden";

export const UI = {
  screen: "bg-[#0f2218] text-[#fff3dc]",
  panel: "bg-[#173626]",
  card: "bg-[#21452f] border border-white/[0.07] shadow-[0_2px_0_rgba(0,0,0,0.25)]",
  cardSoft: "bg-[#1b3d2a] border border-white/[0.06]",
  muted: "text-[#fff3dc]/60",
  amber: "text-[#ffb84d]",
  // chunky przycisk: dolna "krawedz" daje wrazenie wypuklosci, a przy nacisnieciu znika
  press:
    "select-none transition-transform duration-100 active:translate-y-[2px] active:shadow-none motion-reduce:transition-none motion-reduce:active:translate-y-0",
  btnPrimary:
    "rounded-2xl bg-gradient-to-b from-[#ffb84d] to-[#f08a1d] text-[#2b1700] font-extrabold shadow-[0_4px_0_#a95a08] disabled:opacity-45 disabled:shadow-none",
  btnSecondary: "rounded-2xl bg-[#2c5a40] text-[#fff3dc] font-bold shadow-[0_3px_0_#143222] disabled:opacity-45 disabled:shadow-none",
  btnDanger: "rounded-2xl bg-[#7a2a22] text-[#fff3dc] font-bold shadow-[0_3px_0_#431610]",
} as const;

export const SLOT_ICON: Record<PartSlot, typeof Bike> = {
  frame: Bike,
  motor: Zap,
  battery: Battery,
  controller: Cpu,
  tires: CircleDot,
};

/** Pasek stanu czesci: zielony -> bursztyn -> czerwony, z pelnym opisem dla czytnikow. */
export function ConditionBar({ pct, label, className = "" }: { pct: number; label: string; className?: string }) {
  const color = pct >= 60 ? "bg-[#6fdc8c]" : pct >= 30 ? "bg-[#ffb84d]" : "bg-[#ff6b5a]";
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label={label}
      className={`h-2 overflow-hidden rounded-full bg-black/35 ${className}`}
    >
      <div className={`h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Chip({ children, tone = "neutral", icon, wrap = false }: { children: ReactNode; tone?: "neutral" | "good" | "warn" | "bad"; icon?: ReactNode; wrap?: boolean }) {
  const tones = {
    neutral: "bg-white/10 text-[#fff3dc]/85",
    good: "bg-[#2f8f4e] text-white",
    warn: "bg-[#ffb84d]/20 text-[#ffcf85]",
    bad: "bg-[#ff6b5a]/20 text-[#ff9b8f]",
  };
  return (
    <span className={`inline-flex items-center gap-1 ${wrap ? "" : "whitespace-nowrap"} rounded-full px-2 py-0.5 text-[11px] font-bold leading-4 ${tones[tone]}`}>
      {icon}
      {children}
    </span>
  );
}
