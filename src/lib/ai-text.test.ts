import { describe, expect, it } from "vitest";
import * as front from "./ai-text";
import * as shared from "../../supabase/functions/_shared/ai-text";

// Wspolne funkcje musza zachowywac sie identycznie w obu kopiach (frontend i Deno).
const impls = [
  ["frontend", front],
  ["_shared", shared],
] as const;

describe.each(impls)("ai-text (%s)", (_name, m) => {
  describe("splitSections", () => {
    it("dzieli tekst po naglowkach ### i **", () => {
      const out = m.splitSections("### OPIS\nPierogi\n**SKLADNIKI**\n- maka\n- woda");
      expect(out).toEqual({ OPIS: "Pierogi", SKLADNIKI: "- maka\n- woda" });
    });

    it("obsluguje CRLF", () => {
      const out = m.splitSections("### OPIS\r\nPierogi\r\n### KROKI\r\nUgotuj\r\n");
      expect(Object.keys(out)).toEqual(["OPIS", "KROKI"]);
      expect(out.OPIS).toBe("Pierogi");
      expect(out.KROKI).toBe("Ugotuj");
    });

    it("zwraca pusty obiekt dla pustego tekstu i tekstu bez sekcji", () => {
      expect(m.splitSections("")).toEqual({});
      expect(m.splitSections("zwykly tekst bez naglowkow")).toEqual({});
    });

    it("wariacje naglowka: dwukropek, spacje, brak spacji po #", () => {
      const out = m.splitSections("##OPIS:\nA\n   ### KROKI  \nB\n**TYTUL**\nC");
      expect(out.OPIS).toBe("A");
      expect(out.KROKI).toBe("B");
      expect(out.TYTUL).toBe("C");
    });

    it("dwukropek wewnatrz pogrubienia: **TYTUL:**", () => {
      expect(m.splitSections("**TYTUL:**\nC\n**OPIS** :\nD")).toEqual({ TYTUL: "C", OPIS: "D" });
    });

    it("nazwy sekcji sa zamieniane na wielkie litery, polskie znaki dozwolone", () => {
      expect(m.splitSections("### ŻÓŁĆ\nx")).toEqual({ ŻÓŁĆ: "x" });
    });

    it("nie traktuje malych liter jako naglowka", () => {
      expect(m.splitSections("### Opis\nx")).toEqual({});
    });

    it("pierwsza sekcja o danej nazwie wygrywa, puste sekcje sa pomijane", () => {
      const out = m.splitSections("### OPIS\nA\n### PUSTA\n### OPIS\nB");
      expect(out).toEqual({ OPIS: "A" });
    });

    it("tekst przed pierwszym naglowkiem jest ignorowany", () => {
      expect(m.splitSections("wstep\n### OPIS\nA")).toEqual({ OPIS: "A" });
    });
  });

  describe("extractCodeFence", () => {
    it("wyciaga blok z jezykiem i zwraca reszte", () => {
      const r = m.extractCodeFence("Przed\n```powershell\nGet-Date\n```\nPo");
      expect(r.code).toBe("Get-Date");
      expect(r.rest).toBe("Przed\n\nPo");
    });

    it("blok bez jezyka", () => {
      expect(m.extractCodeFence("```\nls -la\n```").code).toBe("ls -la");
    });

    it("blok z CRLF", () => {
      expect(m.extractCodeFence("```ps1\r\nGet-Date\r\n```").code).toBe("Get-Date");
    });

    it("niedomkniety blok nie jest rozpoznawany", () => {
      const r = m.extractCodeFence("```js\nconsole.log(1)");
      expect(r.code).toBe("");
      expect(r.rest).toBe("```js\nconsole.log(1)");
    });

    it("pusty tekst", () => {
      expect(m.extractCodeFence("")).toEqual({ code: "", rest: "" });
    });

    it("bierze tylko pierwszy blok", () => {
      const r = m.extractCodeFence("```\na\n```\n```\nb\n```");
      expect(r.code).toBe("a");
      expect(r.rest).toContain("b");
    });
  });

  describe("toList", () => {
    it("zdejmuje punktory i numeracje", () => {
      expect(m.toList("- a\n* b\n• c\n+ d\n1. e\n2) f")).toEqual(["a", "b", "c", "d", "e", "f"]);
    });

    it("pomija puste linie, obsluguje CRLF i wciecia", () => {
      expect(m.toList("  - a\r\n\r\n\t- b\r\n")).toEqual(["a", "b"]);
    });

    it("pusty tekst daje pusta liste", () => {
      expect(m.toList("")).toEqual([]);
    });

    it("zwykla linia bez punktora zostaje", () => {
      expect(m.toList("bez punktora")).toEqual(["bez punktora"]);
    });
  });
});

describe("rozbieznosci frontend vs _shared", () => {
  it("_shared ma tryJson, frontend nie", () => {
    expect(typeof shared.tryJson).toBe("function");
    expect("tryJson" in front).toBe(false);
  });

  it("frontend ma cleanNotes/previewScript/parseScriptResponse/DISCLAIMERS, _shared nie", () => {
    for (const k of ["cleanNotes", "previewScript", "parseScriptResponse", "DISCLAIMERS"]) {
      expect(k in front).toBe(true);
      expect(k in shared).toBe(false);
    }
  });
});

describe("tryJson (_shared)", () => {
  const identity = (s: string) => s;

  it("parsuje zwykly JSON z wymaganym polem tekstowym", () => {
    expect(shared.tryJson('{"script":"x"}', identity, "script")).toEqual({ script: "x" });
  });

  it("wyciaga JSON z bloku ```json", () => {
    expect(shared.tryJson('```json\n{"script":"x"}\n```', identity, "script")).toEqual({ script: "x" });
  });

  it("zwraca null dla tekstu, ktory nie jest JSON-em", () => {
    expect(shared.tryJson("zwykly tekst", identity, "script")).toBeNull();
  });

  it("zwraca null gdy pole jest puste lub brakuje", () => {
    expect(shared.tryJson('{"script":"  "}', identity, "script")).toBeNull();
    expect(shared.tryJson('{"inne":"x"}', identity, "script")).toBeNull();
  });

  it("akceptuje tablice jako wymagane pole", () => {
    expect(shared.tryJson('{"items":[]}', identity, "items")).toEqual({ items: [] });
  });

  it("uzywa naprawy, gdy oryginal sie nie parsuje", () => {
    const out = shared.tryJson("{'script': 'x'}", (s) => s.replace(/'/g, '"'), "script");
    expect(out).toEqual({ script: "x" });
  });

  it("wyjatek z naprawy nie przerywa - proba oryginalu", () => {
    const boom = () => {
      throw new Error("x");
    };
    expect(shared.tryJson('{"script":"ok"}', boom, "script")).toEqual({ script: "ok" });
    expect(shared.tryJson("{zepsute", boom, "script")).toBeNull();
  });
});

describe("cleanNotes (frontend)", () => {
  it("usuwa znacznik ---UWAGI--- i zwija wiele pustych linii", () => {
    expect(front.cleanNotes("---UWAGI---\nA\n\n\n\nB\n")).toBe("A\n\nB");
  });
});

describe("previewScript (frontend)", () => {
  it("zamkniety blok - zwraca sam kod", () => {
    expect(front.previewScript("```ps1\nGet-Date\n```\n---UWAGI---\nx")).toBe("Get-Date");
  });

  it("niedomkniety blok - pokazuje to, co przyszlo", () => {
    expect(front.previewScript("```ps1\nGet-Da")).toBe("Get-Da");
  });

  it("niedomkniety blok z CRLF", () => {
    expect(front.previewScript("```ps1\r\nGet-Da")).toBe("Get-Da");
  });

  it("bez bloku - tekst do ---UWAGI---", () => {
    expect(front.previewScript("Get-Date\n---UWAGI---\nopis")).toBe("Get-Date");
  });

  it("pusty tekst", () => {
    expect(front.previewScript("")).toBe("");
  });
});

describe("parseScriptResponse (frontend)", () => {
  it("blok kodu + uwagi poza blokiem", () => {
    const r = front.parseScriptResponse("```powershell\nGet-Date\n```\n---UWAGI---\nPokazuje date");
    expect(r).toEqual({ script: "Get-Date", explanation: "Pokazuje date" });
  });

  it("bez bloku - dzieli po ---UWAGI---", () => {
    const r = front.parseScriptResponse("Get-Date\n---UWAGI---\nOpis");
    expect(r).toEqual({ script: "Get-Date", explanation: "Opis" });
  });

  it("CRLF wokol znacznika UWAGI", () => {
    const r = front.parseScriptResponse("Get-Date\r\n---UWAGI---\r\nOpis");
    // znacznik z \r nie pasuje do /^---UWAGI---$/m - dokumentujemy obecne zachowanie
    expect(r.script.startsWith("Get-Date")).toBe(true);
  });

  it("pusty tekst", () => {
    expect(front.parseScriptResponse("")).toEqual({ script: "", explanation: "" });
  });

  it("niedomkniety blok trafia calosciowo do skryptu", () => {
    expect(front.parseScriptResponse("```ps1\nGet-Da").script).toBe("```ps1\nGet-Da");
  });
});
