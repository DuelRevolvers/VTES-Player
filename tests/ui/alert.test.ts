/**
 * §5.1's alerts: which ones a new decision earns
 * (docs/meialua-ideas-design.md §5.1).
 */
import { describe, expect, it } from "vitest";
import type { DecisionPoint, LegalOption } from "../../src/engine/index.ts";
import { alertFor, alertMessage } from "../../src/ui/alert.ts";

const pass = { id: "pass", kind: "pass", label: "Pass" } as LegalOption;
const block = {
  id: "block:m1",
  kind: "declareBlock",
  label: "Block with m1",
  minion: "m1",
  wouldSucceed: true,
} as unknown as LegalOption;

function dp(seq: number, window: string, options: LegalOption[] = [pass], seat = "Bob"): DecisionPoint {
  return { seq, seat, window, options } as DecisionPoint;
}

/** Sound on: the tone needs it since §11 folded it in (sound.test.ts
 *  pins the default). */
const opts = { turnSeat: "Alice", sound: true };

describe("alertFor", () => {
  it("is silent before the first paint and on the same decision again", () => {
    expect(alertFor(null, dp(5, "combat.range"), false, opts)).toEqual([]);
    expect(alertFor(5, dp(5, "combat.range"), false, opts)).toEqual([]);
    expect(alertFor(5, dp(5, "turn.minion"), true, opts)).toEqual([]);
  });

  it("is silent when the client has nothing to answer", () => {
    expect(alertFor(4, null, true, opts)).toEqual([]);
  });

  it("gives a notice and a tone for a block, a vote and a combat choice in view", () => {
    for (const d of [
      dp(6, "action.announce", [block, pass]),
      dp(6, "referendum.polling"),
      dp(6, "combat.chooseStrike"),
    ]) {
      expect(alertFor(5, d, false, opts)).toEqual(["notice", "tone"]);
    }
  });

  it("stays quiet in view for anything else, and for a decision on your own turn", () => {
    expect(alertFor(5, dp(6, "action.afterResolution"), false, opts)).toEqual([]);
    expect(alertFor(5, dp(6, "combat.chooseStrike", [pass], "Alice"), false, opts)).toEqual([]);
  });

  it("blinks the title and sounds for every decision while the page is hidden", () => {
    expect(alertFor(5, dp(6, "turn.minion", [pass], "Alice"), true, opts)).toEqual(["title", "tone"]);
    expect(alertFor(5, dp(6, "action.afterResolution"), true, opts)).toEqual(["title", "tone"]);
  });

  it("obeys the two switches", () => {
    expect(alertFor(5, dp(6, "combat.range"), true, { ...opts, alerts: false })).toEqual([]);
    expect(alertFor(5, dp(6, "combat.range"), true, { ...opts, sound: false })).toEqual(["title"]);
    expect(alertFor(5, dp(6, "combat.range"), false, { ...opts, sound: false })).toEqual(["notice"]);
  });
});

describe("alertMessage", () => {
  it("names the kind of question", () => {
    expect(alertMessage(dp(1, "action.announce", [block, pass]))).toBe("You can block this action.");
    expect(alertMessage(dp(1, "referendum.polling"))).toBe("Cast your vote.");
    expect(alertMessage(dp(1, "combat.press"))).toBe("Your move in combat.");
  });
});
