// ZASLEPKA (worker "sim" podmienia): wynik jazdy, zarobek, wyzwania, sprzedaz.
import type { RideSummary, SaveState } from "../types";

export interface RideResultProps {
  save: SaveState;
  summary: RideSummary;
  onChange: (save: SaveState) => void;
  onContinue: () => void;
}

export const RideResult = ({ summary, onContinue }: RideResultProps) => (
  <div className="p-6">
    <p>{(summary.distance / 1000).toFixed(2)} km</p>
    <button type="button" onClick={onContinue}>OK</button>
  </div>
);
