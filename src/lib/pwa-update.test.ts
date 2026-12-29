import { describe, expect, it } from "vitest";
import { shouldCheckForUpdate, UPDATE_CHECK_INTERVAL_MS } from "./pwa-update";

describe("shouldCheckForUpdate", () => {
  it("nie sprawdza przed uplywem interwalu", () => {
    expect(shouldCheckForUpdate(1_000, 0)).toBe(false);
    expect(shouldCheckForUpdate(UPDATE_CHECK_INTERVAL_MS - 1, 0)).toBe(false);
  });

  it("sprawdza po uplywie interwalu", () => {
    expect(shouldCheckForUpdate(UPDATE_CHECK_INTERVAL_MS, 0)).toBe(true);
    expect(shouldCheckForUpdate(UPDATE_CHECK_INTERVAL_MS * 3, UPDATE_CHECK_INTERVAL_MS)).toBe(true);
  });

  it("respektuje wlasny interwal", () => {
    expect(shouldCheckForUpdate(5_000, 0, 5_000)).toBe(true);
    expect(shouldCheckForUpdate(4_999, 0, 5_000)).toBe(false);
  });
});
