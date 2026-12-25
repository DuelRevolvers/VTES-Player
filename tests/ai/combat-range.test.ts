/**
 * The AI reads the RANGE (docs/ai-combat-range-design.md).
 *
 * Found by a grep that returned nothing: neither agent had ever read
 * `view.combat.range`, `.round` or `.step`, though the projection has
 * carried all three since it was added — and the doc comment on it names
 * the range as one of the things a striker was being denied.
 *
 * The cost was that a hand strike at long range, which resolves to
 * NOTHING (p. 29 — the engine returns before any damage when
 * `range === "long" && !ranged`), scored `strikeDamage` plus the whole
 * `strikeLethal` bonus: the best option on the list, precisely when it
 * was the emptiest.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import type { DecisionPoint, LegalOption } from "../../src/engine/options.ts";
import type { CombatFrame, GameState } from "../../src/engine/state.ts";
import { threeSeatGame } from "../engine/fixtures.ts";

/** Alice's V1 against Bob's W, at the range given. */
function inCombat(range: "close" | "long", foeBlood = 0): GameState {
  const state = threeSeatGame();
  const foe = state.seats[1]!.minions.find((m) => m.id === "W")!;
  foe.blood = foeBlood;
  state.frames.push({
    kind: "combat",
    round: 1,
    step: "chooseStrike",
    range,
    acting: "V1",
    actingSeat: "Alice",
    opposing: "W",
    opposingSeat: "Bob",
    fromBlock: false,
  } as unknown as CombatFrame);
  return state;
}

const HAND: LegalOption = {
  id: "strike:hand",
  kind: "chooseStrike",
  label: "Hand strike",
  strike: "hand",
};
const DODGE: LegalOption = {
  id: "strike:dodge",
  kind: "chooseStrike",
  label: "Dodge",
  strike: "dodge",
};
/** A gun's strike, which arrives as an ABILITY rather than a strike. */
const GUN: LegalOption = {
  id: "ability:.44 Magnum:c1:strike",
  kind: "useAbility",
  label: ".44 Magnum: strike (2R damage)",
  source: "c1",
  params: { action: "strike" },
};

function decide(state: GameState, options: LegalOption[]): string {
  const dp: DecisionPoint = { seq: 1, seat: "Alice", window: "combat.chooseStrike", options };
  return new HeuristicAgent({ seed: 11 }).decide(dp, options, viewFor(state, "Alice"));
}

describe("a hand strike at long range", () => {
  it("loses to a RANGED weapon that can actually reach", () => {
    // The headline. At long range the hand strike does nothing and the
    // gun does 2R — and before this the hand strike won, because the two
    // were priced at 2 apiece and the hand strike also collected the
    // lethal bonus.
    expect(decide(inCombat("long"), [HAND, GUN])).toBe(GUN.id);
  });

  it("does NOT collect the lethal bonus it cannot deliver", () => {
    // The foe is on 0 blood, so a landed hand strike would end it (p. 31).
    // At long range it lands on nothing, and a dodge is worth more.
    expect(decide(inCombat("long", 0), [HAND, DODGE])).toBe(DODGE.id);
  });

  it("is still the right answer at CLOSE range", () => {
    // The negative control. Same fixture, same options, one fact
    // different — without this the test would pass on a policy that
    // simply hated hand strikes.
    expect(decide(inCombat("close", 0), [HAND, GUN])).toBe(HAND.id);
    expect(decide(inCombat("close", 0), [HAND, DODGE])).toBe(HAND.id);
  });

  it("is taken when it is the ONLY option, unreachable or not", () => {
    // A strike must be chosen. The penalty has to lose to the other
    // strikes without making the option unpickable.
    expect(decide(inCombat("long"), [HAND])).toBe(HAND.id);
  });
});

describe("what one strike does to a minion (p. 31)", () => {
  // A vampire mends with its last blood and stays up, so it falls only to
  // MORE damage than its blood. An ally is burned at its last life. The bots
  // used the ally's rule for both. docs/ai-action-prices-design.md §10
  const versus = (who: "V1" | "W", blood: number, kind: "vampire" | "ally"): string => {
    const state = inCombat("close", 9);
    for (const m of state.seats.flatMap((s) => s.minions)) {
      if (m.id === "V1" || m.id === "W") Object.assign(m, { strength: 3, blood: 9 });
      if (m.id === who) Object.assign(m, { blood, kind });
    }
    return decide(state, [HAND, DODGE]);
  };

  it("dodges when their strike is more than a vampire can mend", () => {
    expect(versus("V1", 2, "vampire")).toBe(DODGE.id);
    expect(versus("V1", 3, "vampire")).toBe(HAND.id);
  });

  it("dodges when their strike takes an ally's last life", () => {
    expect(versus("V1", 3, "ally")).toBe(DODGE.id);
    expect(versus("V1", 4, "ally")).toBe(HAND.id);
  });

  it("gives the finishing bonus only to a strike that finishes", () => {
    const bonus = (blood: number, kind: "vampire" | "ally"): boolean => {
      const state = inCombat("close", blood);
      Object.assign(state.seats[1]!.minions.find((m) => m.id === "W")!, { kind });
      state.seats[0]!.minions.find((m) => m.id === "V1")!.strength = 3;
      const dp: DecisionPoint = { seq: 1, seat: "Alice", window: "combat.chooseStrike", options: [HAND] };
      return new HeuristicAgent({ seed: 11 }).score(HAND, dp, viewFor(state, "Alice")) > 10;
    };
    expect([bonus(2, "vampire"), bonus(3, "vampire")]).toEqual([true, false]);
    expect([bonus(3, "ally"), bonus(4, "ally")]).toEqual([true, false]);
  });
});

describe("maneuvering", () => {
  const MANEUVER: LegalOption = {
    id: "maneuver:credit",
    kind: "useManeuver",
    label: "Maneuver",
  };
  const PASS: LegalOption = { id: "pass", kind: "pass", label: "pass" };

  it("closes the range when the striker cannot reach", () => {
    expect(decide(inCombat("long"), [PASS, MANEUVER])).toBe(MANEUVER.id);
  });

  it("does NOT open the range when it is already close", () => {
    // Maneuvering at close range moves to long, which is against the
    // interest of a minion whose strike is its hands. The policy cannot
    // see whether a gun is in hand, so it declines rather than guesses.
    expect(decide(inCombat("close"), [PASS, MANEUVER])).toBe(PASS.id);
  });
});

describe("a weapon that REACHES is chosen for a positive reason", () => {
  // Before, the bot preferred a gun at long range only because the hand
  // strike had been penalised — by elimination, not because the gun
  // works. The engine now says which strike abilities reach.
  const REACHING: LegalOption = { ...GUN, strikeReaches: true };

  it("outscores a generic ability at long range", () => {
    const agent = new HeuristicAgent({ seed: 11 });
    const dp: DecisionPoint = {
      seq: 1,
      seat: "Alice",
      window: "combat.chooseStrike",
      options: [HAND, REACHING, GUN],
    };
    const view = viewFor(inCombat("long"), "Alice");
    expect(agent.score(REACHING, dp, view)).toBeGreaterThan(agent.score(GUN, dp, view));
  });

  it("is picked over a hand strike and over an unmarked ability", () => {
    expect(decide(inCombat("long"), [HAND, GUN, REACHING])).toBe(REACHING.id);
  });

  it("claims no bonus at CLOSE range, where hands work too", () => {
    // The negative control: reaching is only worth paying for where the
    // alternative does not reach.
    const agent = new HeuristicAgent({ seed: 11 });
    const dp: DecisionPoint = {
      seq: 1,
      seat: "Alice",
      window: "combat.chooseStrike",
      options: [HAND, REACHING],
    };
    const view = viewFor(inCombat("close"), "Alice");
    expect(agent.score(REACHING, dp, view)).toBe(agent.score(GUN, dp, view));
  });
});

describe("maneuvering toward the range that suits you", () => {
  const PASS: LegalOption = { id: "pass", kind: "pass", label: "pass" };
  const maneuver = (armed: boolean): LegalOption => ({
    id: "maneuver:credit",
    kind: "useManeuver",
    label: "Maneuver",
    rangedStrikeAvailable: armed,
  });

  it("CLOSES when it is unarmed and stranded at long range", () => {
    expect(decide(inCombat("long"), [PASS, maneuver(false)])).toBe("maneuver:credit");
  });

  it("OPENS when it is holding a gun and standing at close range", () => {
    // The play this could not previously make: a ranged strike works at
    // any range and a hand strike does not, so a gun wants the distance.
    expect(decide(inCombat("close"), [PASS, maneuver(true)])).toBe("maneuver:credit");
  });

  it("stays put when the range already suits it", () => {
    // Armed at long, and unarmed at close: both already fine, and moving
    // is a cost rather than a free credit to burn.
    expect(decide(inCombat("long"), [PASS, maneuver(true)])).toBe("pass");
    expect(decide(inCombat("close"), [PASS, maneuver(false)])).toBe("pass");
  });
});

describe("negative space", () => {
  it("does not throw when there is no combat frame at all", () => {
    const state = threeSeatGame();
    expect(decide(state, [HAND, DODGE])).toBe(HAND.id);
  });
});

describe("setting the range (Cailean, Michael diCarlo, Omael Kuman)", () => {
  const PASS: LegalOption = { id: "pass", kind: "pass", label: "pass" };
  const set = (to: "close" | "long", armed: boolean, cost = 0): LegalOption => ({
    id: `set:${to}`,
    kind: "useAbility",
    label: `Set the range to ${to}`,
    source: "c1",
    params: {},
    setsRange: { to, blood: cost, rangedStrikeAvailable: armed },
  });
  /** V1's blood and strength against W's, and a gun on W. */
  const facing = (mine: number, foeStrength: number, gun = false): GameState => {
    const state = inCombat("close", 9);
    for (const m of state.seats.flatMap((s) => s.minions)) {
      if (m.id === "V1") m.blood = mine;
      if (m.id !== "W") continue;
      m.strength = foeStrength;
      if (gun) m.attached.push({ card: { id: "g", name: ".44 Magnum" }, locked: false, usedThisPhase: false, statics: {}, tags: ["weapon", "gun"] });
    }
    return state;
  };
  const both = (armed: boolean, cost = 0): LegalOption[] => [PASS, set("close", armed, cost), set("long", armed, cost)];

  it("long with a strike that reaches, close without one", () => {
    expect(decide(facing(5, 1), both(true))).toBe("set:long");
    expect(decide(facing(5, 1), both(false))).toBe("set:close");
  });

  it("long, out of reach, when its hands would lose the fight; but not from a gun", () => {
    expect(decide(facing(2, 5), both(false))).toBe("set:long");
    expect(decide(facing(2, 5, true), both(false))).toBe("set:close");
  });

  it("offered only long (Michael), a healthy unarmed vampire leaves it", () => {
    expect(decide(facing(5, 1), [PASS, set("long", false)])).toBe("pass");
  });

  it("never pays its last blood, and pays for close only against a gun", () => {
    expect(decide(facing(1, 1), both(true, 1))).toBe("pass");
    expect(decide(facing(5, 1), both(false, 1))).toBe("pass");
    expect(decide(facing(5, 1, true), both(false, 1))).toBe("set:close");
  });
});
