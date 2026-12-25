/**
 * Bundle I, wave I4 (docs/sabbat-clans-design.md §8): Donatien (200367),
 * Greta Kircher (200540), Matteus, Flesh Sculptor (200960), Teresita, The
 * Godmother (201354), and Yong-Sun, Harmonist ADV (201489), with the defect
 * that the wave fixes: a granted bleed ignored a bar on repeating a bleed.
 *
 * In every fixture it is Alice's turn; her prey is Bob (W and M), and Carol
 * (N) is Bob's prey.
 */

import { describe, expect, it } from "vitest";
import type { ActionFrame, GameState, TurnFrame, VtesEngine } from "../../src/engine/index.ts";
import {
  bledUnsuccessfullySinceLastTurn, currentBleed, currentIntercept, playCostFor, vampiresInAshHeap,
} from "../../src/engine/index.ts";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { viewFor } from "../../src/engine/agent.ts";
import { pricedCardOf } from "../../src/engine/handlers.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import { asVampire, attach, blood, board, combat, drive, events, give, ids, must, offered, pick, seat } from "./block-combat.ts";

const DONATIEN = "Donatien (G2)";
const GRETA = "Greta Kircher (G2)";
const MATTEUS = "Matteus, Flesh Sculptor (G2)";
const TERESITA = "Teresita, The Godmother (G3)";
const YONG = "Yong-Sun, Harmonist (G2 ADV)";
const CODEX = "Codex of the Edenic Groundskeepers";

type Tweak = (s: GameState) => void;
const turnOf = (s: GameState): TurnFrame => {
  const tf = s.frames[0];
  if (tf?.kind !== "turn") throw new Error("no turn frame");
  return tf;
};
const actionOf = (s: GameState): ActionFrame | undefined =>
  [...s.frames].reverse().find((f): f is ActionFrame => f.kind === "action");
/** A minion with these statics from some card in play. */
const lend = (s: GameState, minion: string, statics: object): void =>
  void attach(s, minion, `lent-${minion}`, "Double Deuce", { statics });
/** The bot's answer to the decision that's open. */
const bot = (state: GameState, engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 5 }).decide(dp, dp.options, viewFor(state, dp.seat));
};
/** To the end of the action, recording whether `prefix` was ever offered. */
const everOffered = (state: GameState, engine: VtesEngine, prefix: string): boolean => {
  let seen = false;
  drive(engine, () => {
    seen ||= offered(engine, prefix);
    return actionOf(state) === undefined;
  });
  return seen;
};

// ---------------------------------------------------------------------------
// Donatien
// ---------------------------------------------------------------------------

describe("Donatien (200367)", () => {
  const ACT = `act:${DONATIEN}:V1:bleed:V1:`;
  const targets = (engine: VtesEngine): string[] =>
    ids(engine).filter((o) => o.startsWith(ACT)).map((o) => o.slice(ACT.length));
  /** V1 is Donatien, on turn 5; Alice's last turn was turn 2. */
  const later = (tweak: Tweak = () => {}): ReturnType<typeof board> =>
    board((s) => {
      asVampire(s, "V1", DONATIEN);
      turnOf(s).turnNumber = 5;
      seat(s, "Alice").lastTurnEnded = 2;
      tweak(s);
    });

  it("bleeds any Methuselah who failed a bleed since your last turn, for 2, as his one bleed of the turn", () => {
    const { state, engine } = later((s) => {
      seat(s, "Carol").lastUnsuccessfulBleedTurn = 4;
    });
    expect(targets(engine)).toEqual(["Carol"]);
    expect(ids(engine)).toContain("bleed:V1");
    pick(engine, `${ACT}Carol`);
    expect(actionOf(state)).toMatchObject({ actionKind: "bleed", target: "Carol", acting: "V1" });
    drive(engine, () => actionOf(state) === undefined);
    expect(seat(state, "Carol").pool).toBe(8);
    expect(seat(state, "Bob").pool).toBe(10);
    must(state, "V1").locked = false;
    expect(targets(engine)).toEqual([]);
    expect(ids(engine)).not.toContain("bleed:V1");
  });

  it("can be blocked by the target's minions", () => {
    const { state, engine } = later((s) => {
      seat(s, "Carol").lastUnsuccessfulBleedTurn = 4;
    });
    pick(engine, `${ACT}Carol`);
    drive(engine, () => combat(state) !== undefined, ["block:N"]);
    expect(combat(state)).toMatchObject({ acting: "V1", opposing: "N" });
  });

  it("NEGATIVE SPACE: nobody who hasn't, not one from before your last turn, and never yourself", () => {
    expect(targets(later().engine)).toEqual([]);
    const { engine } = later((s) => {
      seat(s, "Bob").lastUnsuccessfulBleedTurn = 1;
      seat(s, "Alice").lastUnsuccessfulBleedTurn = 5;
    });
    expect(targets(engine)).toEqual([]);
  });

  it("NEGATIVE SPACE: nobody without his text, and not in torpor", () => {
    const failed: Tweak = (s) => { seat(s, "Carol").lastUnsuccessfulBleedTurn = 4; };
    const torpid = later((s) => { failed(s); must(s, "V1").inTorpor = true; });
    expect(targets(torpid.engine)).toEqual([]);
    const { engine } = board(failed);
    expect(ids(engine).filter((o) => o.startsWith("act:"))).toEqual([]);
  });

  /** Was Alice's action an unsuccessful bleeding action? */
  const failed = (state: GameState): boolean => bledUnsuccessfullySinceLastTurn(state, "Alice", "Bob");

  it("a blocked bleed counts, and an unblocked one doesn't", () => {
    const blocked = board();
    pick(blocked.engine, "bleed:V1");
    drive(blocked.engine, () => actionOf(blocked.state) === undefined, ["block:M"]);
    expect(failed(blocked.state)).toBe(true);
    const worked = board();
    pick(worked.engine, "bleed:V1");
    drive(worked.engine, () => actionOf(worked.state) === undefined);
    expect(seat(worked.state, "Bob").pool).toBe(9);
    expect(failed(worked.state)).toBe(false);
  });

  it("an unblocked bleed for 0 counts (p. 20, p. 46)", () => {
    const { state, engine } = board((s) => lend(s, "V1", { bleed: -1 }));
    pick(engine, "bleed:V1");
    drive(engine, () => actionOf(state) === undefined);
    expect(seat(state, "Bob").pool).toBe(10);
    expect(failed(state)).toBe(true);
  });

  it("a blocked hunt doesn't", () => {
    const { state, engine } = board((s) => lend(s, "M", { intercept: 3 }));
    pick(engine, "hunt:V1");
    drive(engine, () => actionOf(state) === undefined, ["block:M"]);
    expect(events(state, "BlockSucceeded")).toHaveLength(1);
    expect(failed(state)).toBe(false);
  });

  it("a canceled action card never was an action (p. 16)", () => {
    const { state, engine } = board((s) => {
      must(s, "V1").disciplines = { dom: "basic" };
      give(s, "Alice", "Govern the Unaligned");
      give(s, "Bob", "Direct Intervention");
    });
    pick(engine, "play:Govern the Unaligned:basic");
    drive(engine, () => events(state, "CardCanceled").length > 0, ["play:Direct Intervention"]);
    drive(engine, () => actionOf(state) === undefined && engine.decision()?.seat === "Alice");
    expect(failed(state)).toBe(false);
  });

  it("the bot bleeds its prey with it, and not somebody else", () => {
    const prey = later((s) => { seat(s, "Bob").lastUnsuccessfulBleedTurn = 4; });
    expect(bot(prey.state, prey.engine)).toMatch(/bleed/);
    // Only the cross-table bleed is left: the bot would sooner do nothing.
    const cross = later((s) => {
      seat(s, "Carol").lastUnsuccessfulBleedTurn = 4;
      must(s, "V1").blood = 8;
    });
    expect(bot(cross.state, cross.engine)).not.toContain(ACT);
  });
});

describe("a bar on repeating a bleed reaches granted bleeds", () => {
  /** V1 has both a Codex and Donatien's text, and Carol failed a bleed. */
  const both = (barred: string[]): ReturnType<typeof board> =>
    board((s) => {
      asVampire(s, "V1", DONATIEN);
      attach(s, "V1", "cx", CODEX);
      turnOf(s).turnNumber = 5;
      seat(s, "Carol").lastUnsuccessfulBleedTurn = 4;
      must(s, "V1").cannotRepeat = barred;
    });
  const granted = (engine: VtesEngine): string[] => ids(engine).filter((o) => o.startsWith("act:") && o.includes(":bleed:"));

  it("CONTROL: both are offered, and still with another action barred", () => {
    expect(granted(both([]).engine)).toHaveLength(2);
    expect(granted(both(["hunt"]).engine)).toHaveLength(2);
  });

  it("neither is offered to a vampire that can't repeat a bleed", () => {
    const { engine } = both(["bleed"]);
    expect(granted(engine)).toEqual([]);
    expect(ids(engine)).not.toContain("bleed:V1");
  });
});

// ---------------------------------------------------------------------------
// Greta Kircher
// ---------------------------------------------------------------------------

describe("Greta Kircher (200540)", () => {
  const CUT = `ability:${GRETA}:M:reduceBleed`;
  /** M is Greta, capacity 8; V1 is a capacity 7 vampire that bleeds. */
  const bled = (tweak: Tweak = () => {}, by = "V1"): ReturnType<typeof board> => {
    const t = board((s) => {
      asVampire(s, "M", GRETA);
      must(s, "V1").capacity = 7;
      tweak(s);
    });
    pick(t.engine, `bleed:${by}`);
    return t;
  };

  it("burns 1 blood to cut a younger vampire's bleed by 1, once each action", () => {
    const { state, engine } = bled((s) => lend(s, "V1", { bleed: 2 }));
    drive(engine, () => offered(engine, CUT));
    expect(engine.decision()!.seat).toBe("Bob");
    pick(engine, CUT);
    expect(blood(state, "M")).toBe(6);
    expect(everOffered(state, engine, CUT)).toBe(false);
    expect(seat(state, "Bob").pool).toBe(8);
  });

  it("works against an ally, and while Greta is locked", () => {
    const { state, engine } = bled((s) => {
      seat(s, "Alice").minions.push(makeAlly("AL", "Alice", 3));
      must(s, "M").locked = true;
    }, "AL");
    drive(engine, () => offered(engine, CUT));
    pick(engine, CUT);
    drive(engine, () => actionOf(state) === undefined);
    expect(seat(state, "Bob").pool).toBe(10);
  });

  it.each<[string, Tweak]>([
    ["a vampire of the same capacity", (s) => { must(s, "V1").capacity = 8; }],
    ["an older vampire", (s) => { must(s, "V1").capacity = 9; }],
    ["while she is in torpor", (s) => { must(s, "M").inTorpor = true; }],
    ["with no blood", (s) => { must(s, "M").blood = 0; }],
    ["when her controller isn't the one bled", (s) => {
      const m = must(s, "M");
      seat(s, "Bob").minions = seat(s, "Bob").minions.filter((x) => x !== m);
      m.controller = "Carol";
      m.attached[0]!.controller = "Carol";
      seat(s, "Carol").minions.push(m);
    }],
  ])("NEGATIVE SPACE: not against, or not, %s", (_what, tweak) => {
    const { state, engine } = bled(tweak);
    expect(everOffered(state, engine, CUT)).toBe(false);
    expect(seat(state, "Bob").pool).toBe(9);
  });

  it("the bot uses it, but not her last blood, or for a bleed worth nothing", () => {
    const ask = (tweak: Tweak): string => {
      // Nobody can block, which it would like better.
      const { state, engine } = bled((s) => {
        for (const m of seat(s, "Bob").minions) m.locked = true;
        tweak(s);
      });
      drive(engine, () => offered(engine, CUT));
      return bot(state, engine);
    };
    expect(ask(() => {})).toBe(CUT);
    expect(ask((s) => { must(s, "M").blood = 1; })).not.toBe(CUT);
    expect(ask((s) => lend(s, "V1", { bleed: -1 }))).not.toBe(CUT);
  });
});

// ---------------------------------------------------------------------------
// Matteus
// ---------------------------------------------------------------------------

describe("Matteus buys intercept (200960)", () => {
  const BUY = `ability:${MATTEUS}:M:interceptForBlood`;
  /** V1 calls a political action with `extra` stealth past the printed 1. */
  const call = (title: string | null, extra: number, tweak: Tweak = () => {}): ReturnType<typeof board> => {
    const t = board((s) => {
      asVampire(s, "M", MATTEUS);
      Object.assign(must(s, "V1"), { sect: "sabbat", title });
      if (extra > 0) lend(s, "V1", { stealth: extra });
      give(s, "Alice", "Kine Resources Contested");
      tweak(s);
    });
    pick(t.engine, "play:Kine Resources Contested");
    drive(t.engine, () => actionOf(t.state) !== undefined);
    return t;
  };

  it("twice in one action, and the block succeeds [ANK 20180307-2]", () => {
    const { state, engine } = call("archbishop", 1);
    drive(engine, () => offered(engine, BUY), ["block:M"]);
    pick(engine, BUY);
    drive(engine, () => offered(engine, BUY));
    pick(engine, BUY);
    expect(blood(state, "M")).toBe(5);
    expect(currentIntercept(state, actionOf(state)!.actionId, "M")).toBe(2);
    // No more than he needs (p. 26).
    expect(offered(engine, BUY)).toBe(false);
    drive(engine, () => combat(state) !== undefined);
    expect(events(state, "BlockSucceeded")).toHaveLength(1);
  });

  it.each(["archbishop", "cardinal", "regent"])("against a %s", (title) => {
    const { state, engine } = call(title, 0);
    let seen = false;
    drive(engine, () => { seen ||= offered(engine, BUY); return seen || actionOf(state) === undefined; }, ["block:M"]);
    expect(seen).toBe(true);
  });

  it.each(["bishop", "priscus", null])("NEGATIVE SPACE: not against a political action by a %s", (title) => {
    const { state, engine } = call(title, 0);
    let seen = false;
    let tried = false;
    for (let i = 0; i < 40 && actionOf(state) !== undefined; i++) {
      seen ||= offered(engine, BUY);
      if (!tried && offered(engine, "block:M")) { tried = true; pick(engine, "block:M"); }
      else pick(engine, "pass");
      if (state.frames.some((f) => f.kind === "referendum")) break;
    }
    expect(tried).toBe(true);
    expect(seen).toBe(false);
  });

  it("NEGATIVE SPACE: not against a cardinal's bleed", () => {
    const { state, engine } = board((s) => {
      asVampire(s, "M", MATTEUS);
      Object.assign(must(s, "V1"), { sect: "sabbat", title: "cardinal" });
      lend(s, "V1", { stealth: 1 });
    });
    pick(engine, "bleed:V1");
    drive(engine, () => offered(engine, "block:M"));
    pick(engine, "block:M");
    expect(everOffered(state, engine, BUY)).toBe(false);
  });

  it("the bot attempts a block that he can pay to win, and pays, but not with his last blood", () => {
    const { state, engine } = call("cardinal", 1);
    drive(engine, () => offered(engine, "block:M"));
    expect(bot(state, engine)).toBe("block:M");
    pick(engine, "block:M");
    drive(engine, () => offered(engine, BUY));
    expect(bot(state, engine)).toBe(BUY);
    const poor = call("cardinal", 1, (s) => { must(s, "M").blood = 2; });
    drive(poor.engine, () => offered(poor.engine, "block:M"));
    expect(bot(poor.state, poor.engine)).not.toBe("block:M");
  });
});

describe("Matteus burns 1 more blood for an archbishop's or cardinal's action card (200960)", () => {
  /** V1 holds `cards`: Matteus, or a priscus without his text. */
  const holding = (cards: string[], matteus = true, tweak: Tweak = () => {}): ReturnType<typeof board> =>
    board((s) => {
      Object.assign(must(s, "V1"), { sect: "sabbat", title: "priscus", clan: "Toreador antitribu", blood: 5 });
      if (matteus) asVampire(s, "V1", MATTEUS);
      give(s, "Alice", ...cards);
      tweak(s);
    });

  it("Investiture is offered to him and not to another priscus, and costs the 1 blood", () => {
    expect(offered(holding(["Investiture"], false).engine, "play:Investiture")).toBe(false);
    const { state, engine } = holding(["Investiture"]);
    pick(engine, "play:Investiture");
    drive(engine, () => actionOf(state) !== undefined);
    drive(engine, () => state.frames.some((f) => f.kind === "referendum") || actionOf(state) === undefined);
    expect(blood(state, "V1")).toBe(4);
    expect(events(state, "BloodBurned").filter((e) => e.minion === "V1")).toHaveLength(1);
  });

  it("isn't offered when he can't pay it", () => {
    const { engine } = holding(["Investiture"], true, (s) => { must(s, "V1").blood = 0; });
    expect(offered(engine, "play:Investiture")).toBe(false);
  });

  it("a card that lists priscus costs him only its own price", () => {
    const { state, engine } = holding(["War Party", "Blood Feast", "Creation Rites"]);
    const price = (name: string): number =>
      playCostFor(state, pricedCardOf(testRegistry[name]!, "basic", undefined), must(state, "V1"), null, null).blood;
    expect(["War Party", "Blood Feast", "Creation Rites", "Investiture"].map(price)).toEqual([0, 1, 1, 1]);
    pick(engine, "play:Blood Feast");
    drive(engine, () => actionOf(state) !== undefined);
    drive(engine, () => actionOf(state) === undefined);
    // 1 for the card, and 1 back from it.
    expect(blood(state, "V1")).toBe(5);
  });

  it("NEGATIVE SPACE: a reaction that requires them isn't an action card", () => {
    const reaction = (matteus: boolean): boolean => {
      const { state, engine } = board((s) => {
        Object.assign(must(s, "V1"), { sect: "sabbat", title: null });
        Object.assign(must(s, "M"), { sect: "sabbat", title: matteus ? "priscus" : "cardinal" });
        if (matteus) asVampire(s, "M", MATTEUS);
        give(s, "Bob", "Cardinal Sin: Failure of Mission");
      });
      pick(engine, "bleed:V1");
      let seen = false;
      drive(engine, () => {
        seen ||= offered(engine, "play:Cardinal Sin: Failure of Mission");
        return actionOf(state) === undefined;
      }, ["block:M"]);
      return seen;
    };
    expect(reaction(false)).toBe(true);
    expect(reaction(true)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Teresita
// ---------------------------------------------------------------------------

describe("Teresita, The Godmother (201354)", () => {
  const against = (over: object, by = "V1"): { state: GameState; engine: VtesEngine; intercept: () => number } => {
    const { state, engine } = board((s) => {
      asVampire(s, "M", TERESITA);
      seat(s, "Alice").minions.push(makeAlly("AL", "Alice", 3));
      Object.assign(must(s, by), over);
    });
    pick(engine, `bleed:${by}`);
    return { state, engine, intercept: () => currentIntercept(state, actionOf(state)!.actionId, "M") };
  };

  it("+1 intercept against a Camarilla vampire, and nobody else", () => {
    expect(against({ sect: "camarilla" }).intercept()).toBe(1);
    expect(against({ sect: "sabbat" }).intercept()).toBe(0);
    expect(against({ sect: null }).intercept()).toBe(0);
    expect(against({ sect: "camarilla" }, "AL").intercept()).toBe(0);
  });

  it("changes with the acting vampire's sect during the action [ANK 20190416]", () => {
    const t = against({ sect: "sabbat" });
    must(t.state, "V1").sect = "camarilla";
    expect(t.intercept()).toBe(1);
    must(t.state, "V1").sect = "independent";
    expect(t.intercept()).toBe(0);
  });

  it("is a Black Hand Seraph", () => {
    const { state } = board((s) => asVampire(s, "M", TERESITA));
    expect(must(state, "M").attached[0]!.tags).toEqual(expect.arrayContaining(["blackHand", "seraph"]));
  });
});

// ---------------------------------------------------------------------------
// Yong-Sun, Harmonist (ADV)
// ---------------------------------------------------------------------------

describe("Yong-Sun, Harmonist ADV (201489)", () => {
  const heap: Tweak = (s) => {
    asVampire(s, "V1", YONG);
    const [me] = must(s, "V1").attached;
    seat(s, "Bob").ashHeap = [
      { id: "x1", name: "Dylan (G2)", crypt: true },
      { id: "x2", name: "Jost Werner (G2)", crypt: true },
      { id: "x3", name: "Conditioning" },
      // The Embrace, which was a vampire in play [LSJ 20020115].
      {
        id: "x4",
        name: "The Embrace",
        crypt: true,
        printed: { ...makeMinion("x4", "Bob"), attached: [{ ...me!, card: { id: "x4", name: "The Embrace" }, tags: ["vampire"] }] },
      } as never,
    ];
    seat(s, "Carol").ashHeap = [{ id: "y1", name: "Calebos (G2)", crypt: true }];
    seat(s, "Alice").ashHeap = [{ id: "z1", name: "Calebos (G2)", crypt: true }];
  };

  it("+1 bleed for each vampire in the target's ash heap: not library cards, or a card that became a vampire", () => {
    const { state, engine } = board(heap);
    expect(vampiresInAshHeap(seat(state, "Bob")).map((c) => c.id)).toEqual(["x1", "x2"]);
    pick(engine, "bleed:V1");
    drive(engine, () => actionOf(state) === undefined);
    expect(seat(state, "Bob").pool).toBe(7);
  });

  it("counts the new target's ash heap after a redirection", () => {
    const { state, engine } = board(heap);
    pick(engine, "bleed:V1");
    const af = actionOf(state)!;
    expect(currentBleed(state, af)).toBe(3);
    af.target = "Carol";
    expect(currentBleed(state, af)).toBe(2);
  });

  it("CONTROL: nothing without his text, or with an empty ash heap", () => {
    const { state, engine } = board((s) => { heap(s); must(s, "V1").attached = []; });
    pick(engine, "bleed:V1");
    expect(currentBleed(state, actionOf(state)!)).toBe(1);
    const empty = board((s) => asVampire(s, "V1", YONG));
    pick(empty.engine, "bleed:V1");
    expect(currentBleed(empty.state, actionOf(empty.state)!)).toBe(1);
  });
});
