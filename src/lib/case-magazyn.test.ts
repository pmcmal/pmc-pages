import { describe, expect, it } from "vitest";
import {
  CULPRIT,
  EVIDENCE,
  EvidenceId,
  INITIAL_EVIDENCE,
  Investigation,
  PRESS,
  QUESTIONS,
  SUSPECTS,
  SuspectId,
  accuse,
  ask,
  assign,
  availableQuestions,
  boardScore,
  canPress,
  createInvestigation,
  press,
} from "./case-magazyn";

const suspectIds = SUSPECTS.map((s) => s.id);

/** Przesluchuje wszystkich do skutku i przypisuje kazda poszlake poprawnie. */
function solve(inv: Investigation) {
  let progress = true;
  while (progress) {
    progress = false;
    for (const s of suspectIds) {
      for (const q of availableQuestions(inv, s)) {
        if (ask(inv, s, q.id)) progress = true;
      }
      if (canPress(inv, s) && press(inv, s)) progress = true;
    }
  }
  for (const id of inv.evidence) assign(inv, id, EVIDENCE[id].pointsTo ?? "none");
}

describe("sprawa magazynu: spojnosc danych", () => {
  it("kazdy podejrzany ma pytania, a sprawca jest na liscie", () => {
    for (const s of suspectIds) expect(QUESTIONS[s].length, s).toBeGreaterThan(0);
    expect(suspectIds).toContain(CULPRIT);
  });

  it("id pytan sa unikalne", () => {
    const ids = suspectIds.flatMap((s) => QUESTIONS[s].map((q) => q.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("odwolania needs/gives wskazuja istniejace poszlaki", () => {
    for (const s of suspectIds) {
      for (const q of QUESTIONS[s]) {
        if (q.needs) expect(EVIDENCE[q.needs], q.id).toBeDefined();
        if (q.gives) expect(EVIDENCE[q.gives], q.id).toBeDefined();
      }
    }
    for (const [s, p] of Object.entries(PRESS)) {
      expect(suspectIds).toContain(s);
      expect(EVIDENCE[p!.needs]).toBeDefined();
      expect(EVIDENCE[p!.gives]).toBeDefined();
    }
  });

  it("poszlaki wskazuja na sprawce albo na nikogo; sa dokladnie 4 obciazajace", () => {
    const pointing = Object.values(EVIDENCE).filter((e) => e.pointsTo !== null);
    expect(pointing.every((e) => e.pointsTo === CULPRIT)).toBe(true);
    expect(pointing).toHaveLength(4);
  });
});

describe("sprawa magazynu: rozgrywka", () => {
  it("start: tylko poszlaki z ogledzin", () => {
    const inv = createInvestigation();
    expect([...inv.evidence].sort()).toEqual([...INITIAL_EVIDENCE].sort());
  });

  it("sprawa jest rozwiazywalna: wszystkie poszlaki do zdobycia i werdykt perfect", () => {
    const inv = createInvestigation();
    solve(inv);
    expect(inv.evidence.size).toBe(Object.keys(EVIDENCE).length);
    const { correct, total } = boardScore(inv);
    expect(correct).toBe(total);
    expect(accuse(inv, CULPRIT)).toBe("perfect");
  });

  it("zle oskarzenie to wrong - nawet przy kompletnym notesie", () => {
    const inv = createInvestigation();
    solve(inv);
    for (const s of suspectIds.filter((x) => x !== CULPRIT)) expect(accuse(inv, s)).toBe("wrong");
  });

  it("oskarzenie bez przesluchan: weak", () => {
    expect(accuse(createInvestigation(), CULPRIT)).toBe("weak");
  });

  it("poszlaki zdobyte, ale nieprzypisane: weak", () => {
    const inv = createInvestigation();
    solve(inv);
    inv.board = {};
    expect(accuse(inv, CULPRIT)).toBe("weak");
  });

  it("trzy poprawnie przypisane poszlaki = convicted", () => {
    const inv = createInvestigation();
    solve(inv);
    const pointing = (Object.keys(EVIDENCE) as EvidenceId[]).filter((id) => EVIDENCE[id].pointsTo === CULPRIT);
    assign(inv, pointing[0], "none");
    expect(accuse(inv, CULPRIT)).toBe("convicted");
    assign(inv, pointing[1], "wojcik");
    expect(accuse(inv, CULPRIT)).toBe("weak");
  });

  it("ask: pytanie wymagajace poszlaki jest zablokowane, dopoki jej nie ma", () => {
    const inv = createInvestigation();
    const gated = suspectIds.flatMap((s) => QUESTIONS[s].map((q) => ({ s, q }))).find(({ q }) => q.needs && !inv.evidence.has(q.needs));
    expect(gated).toBeDefined();
    expect(ask(inv, gated!.s, gated!.q.id)).toBeNull();
    expect(availableQuestions(inv, gated!.s)).not.toContain(gated!.q);
  });

  it("ask: to samo pytanie nie przejdzie dwa razy, nieznane id daje null", () => {
    const inv = createInvestigation();
    const q = availableQuestions(inv, "wojcik")[0];
    expect(ask(inv, "wojcik", q.id)).toBe(q);
    expect(ask(inv, "wojcik", q.id)).toBeNull();
    expect(ask(inv, "wojcik", "nie-ma")).toBeNull();
    expect(ask(inv, "baran", q.id)).toBeNull();
  });

  it("press: bez poszlaki nie, z poszlaka raz, a podejrzany bez opcji nigdy", () => {
    const inv = createInvestigation();
    expect(canPress(inv, "dudek")).toBe(false);
    expect(press(inv, "dudek")).toBeNull();
    inv.evidence.add(PRESS.dudek!.needs);
    expect(press(inv, "dudek")).toBe(PRESS.dudek);
    expect(inv.evidence.has(PRESS.dudek!.gives)).toBe(true);
    expect(press(inv, "dudek")).toBeNull();
    expect(canPress(inv, "wojcik" as SuspectId)).toBe(false);
  });

  it("boardScore liczy tylko poszlaki z notesu", () => {
    const inv = createInvestigation();
    assign(inv, "klodka", "none");
    assign(inv, "ksiega", "wojcik");
    expect(boardScore(inv)).toEqual({ correct: 1, total: INITIAL_EVIDENCE.length });
    assign(inv, "dlug", "dudek"); // poszlaki nie ma w notesie
    expect(boardScore(inv).correct).toBe(1);
  });
});
