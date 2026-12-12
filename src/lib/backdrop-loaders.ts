import { lazy, type ComponentType, type LazyExoticComponent } from "react";
import type { BackdropKind } from "@/lib/themes";

// Warstwy "pod spodem" (canvas Synthwave, bokeh Aero, siatka Blueprint, mesh
// Aurory) to osobne chunki - pobiera sie tylko ta dla aktywnego motywu.
// Nakladki (scanline, CRT, papier) to kilka divow, wiec zostaja tutaj.
export type UnderlayKind = "aero" | "aurora" | "blueprint" | "synthwave";
type LayerModule = { default: ComponentType<{ paused: boolean }> };

const LOADERS: Record<UnderlayKind, () => Promise<LayerModule>> = {
  aero: () => import("@/components/backdrops/AeroLayer"),
  aurora: () => import("@/components/backdrops/AuroraLayer"),
  blueprint: () => import("@/components/backdrops/BlueprintLayer"),
  synthwave: () => import("@/components/backdrops/SynthwaveLayer"),
};

// Juz pobrane warstwy renderujemy wprost, bez React.lazy: zmiana motywu idzie
// przez View Transition z flushSync, a lazy zawiesilby sie na jeden tik nawet
// dla gotowego modulu i zrzut "po" zlapalby puste tlo. Picker przy otwarciu
// wola preloadAllBackdrops(), wiec przy kliknieciu modul zwykle juz jest.
const ready = new Map<UnderlayKind, ComponentType<{ paused: boolean }>>();

function loadUnderlay(kind: UnderlayKind): Promise<LayerModule> {
  return LOADERS[kind]().then((m) => {
    ready.set(kind, m.default);
    return m;
  });
}

const LAZY = Object.fromEntries(
  (Object.keys(LOADERS) as UnderlayKind[]).map((kind) => [kind, lazy(() => loadUnderlay(kind))]),
) as Record<UnderlayKind, LazyExoticComponent<ComponentType<{ paused: boolean }>>>;

export function preloadAllBackdrops() {
  for (const kind of Object.keys(LOADERS) as UnderlayKind[]) {
    if (!ready.has(kind)) void loadUnderlay(kind).catch(() => undefined);
  }
}

export const isUnderlay = (kind: BackdropKind): kind is UnderlayKind => kind in LOADERS;

export function getUnderlay(kind: UnderlayKind): ComponentType<{ paused: boolean }> {
  return ready.get(kind) ?? LAZY[kind];
}
