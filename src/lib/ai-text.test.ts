import { describe, expect, it } from "vitest";
import { splitSections } from "./ai-text";

describe("splitSections", () => {
  it("dzieli tekst na sekcje po naglowkach ###", () => {
    const out = splitSections("### TYTUL\nPierogi\n### SKLADNIKI\n- maka");
    expect(Object.keys(out).length).toBeGreaterThanOrEqual(2);
  });
});
