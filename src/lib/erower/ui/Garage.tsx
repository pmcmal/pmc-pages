// ZASLEPKA (worker "sim" podmienia): garaz, targ, czesci, wyzwania.
import type { SaveState } from "../types";

export interface GarageProps {
  save: SaveState;
  onChange: (save: SaveState) => void;
  onStartRide: () => void;
}

export const Garage = ({ onStartRide }: GarageProps) => (
  <div className="p-6">
    <button type="button" onClick={onStartRide}>Jazda testowa</button>
  </div>
);
