import { describe, expect, it } from "vitest";
import { TIMES_OF_DAY, TOD, pickTimeOfDay } from "./tod";

describe("pickTimeOfDay", () => {
  it("zawsze zwraca istniejaca pore dnia (takze dla seedow dajacych ujemny hash)", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 5000; i++) {
      const t = pickTimeOfDay(1_767_000_000 + i * 7.3);
      expect(TIMES_OF_DAY).toContain(t);
      expect(TOD[t]).toBeDefined();
      seen.add(t);
    }
    expect(seen.size).toBe(TIMES_OF_DAY.length);
  });
});
