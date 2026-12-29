/**
 * The words for why a hand card can't be played (docs/meialua-ideas-design.md
 * §4.6, built 0.12.30). The note on the card is tested in render.test.ts.
 */
import { describe, expect, it } from "vitest";
import type { RefusalCode } from "../../src/engine/refusals.ts";
import { REFUSAL_RANK } from "../../src/engine/refusals.ts";
import { REFUSAL_TEXT, refusalText, versionRefusalText } from "../../src/ui/refusal.ts";

describe("refusalText", () => {
  it("has a sentence for every code, with and without a detail", () => {
    const codes = Object.keys(REFUSAL_RANK) as RefusalCode[];
    expect(Object.keys(REFUSAL_TEXT).sort()).toEqual([...codes].sort());
    for (const code of codes) {
      expect(refusalText({ code })).toMatch(/^[A-Z].*\.$/);
      expect(refusalText({ code, detail: "x" })).toMatch(/^[A-Z].*\.$/);
    }
  });

  it("names a Discipline and its level", () => {
    expect(refusalText({ code: "discipline", detail: "basic dom" })).toBe("Needs Dominate.");
    expect(refusalText({ code: "discipline", detail: "superior pre" })).toBe("Needs superior Presence.");
    expect(refusalText({ code: "discipline", detail: "basic obf or pre or pro" })).toBe(
      "Needs Obfuscate, Presence or Protean.",
    );
    expect(refusalText({ code: "discipline", detail: "superior ani and for" })).toBe(
      "Needs superior Animalism and Fortitude.",
    );
  });

  it("names a clan, sect, title or capacity", () => {
    expect(refusalText({ code: "clan", detail: "Ventrue" })).toBe("Needs clan Ventrue.");
    expect(refusalText({ code: "sect", detail: "camarilla or anarch" })).toBe("Needs sect Camarilla or Anarch.");
    expect(refusalText({ code: "title", detail: "prince or innerCircle" })).toBe(
      "Needs the title Prince or Inner Circle.",
    );
    expect(refusalText({ code: "title", detail: "any title" })).toBe("Needs a titled vampire.");
    expect(refusalText({ code: "capacity", detail: "5 or more" })).toBe("Needs capacity 5 or more.");
  });
});

describe("versionRefusalText (§4.6.2)", () => {
  it("says what stealth, intercept and a limited increase need", () => {
    const say = (code: RefusalCode, detail: string) => versionRefusalText({ code, detail });
    expect(say("window", "stealth not needed: no block attempt")).toMatch(/^Needs stealth to matter: nobody/);
    expect(say("window", "stealth not needed")).toMatch(/^Needs stealth to matter: .*enough intercept\.$/);
    expect(say("window", "intercept not needed")).toMatch(/^Needs intercept to matter: /);
    expect(say("limit", "one limited bleed increase per action")).toMatch(/^Only one limited bleed increase/);
    expect(say("discipline", "superior dom")).toBe(
      "Needs superior Dominate on a minion that can play it now.",
    );
  });

  it("says nothing when the reason says too little", () => {
    for (const code of ["window", "actor", "other"] as const) {
      expect(versionRefusalText({ code })).toBeNull();
      expect(versionRefusalText({ code, detail: "x" })).toBeNull();
    }
    expect(versionRefusalText({ code: "cost", detail: "2 blood" })).toBe("You can't pay its cost.");
  });
});
