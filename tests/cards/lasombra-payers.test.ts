/**
 * Bundle G, wave G2: vampires who pay, and the Pander opening
 * (docs/lasombra-design.md §1, §8.2).
 *
 * Mitchell, The Headhunter (201000), Isanwayen (200644), Pherydima
 * (201120), Francisco Domingo de Polonia (200476), Virginie, Prodigy
 * (201452), and Angelica, The Canonicus (200092).
 *
 * It's Alice's turn; V1 and Bob's M have 7 blood of 8 each.
 */

import { describe, expect, it } from "vitest";
import type { GameState, LegalOption, VtesEngine } from "../../src/engine/index.ts";
import { CLANS, currentBleed, currentIntercept, currentStealth, rescuePrice } from "../../src/engine/index.ts";
import { importCryptCard } from "../../src/ui/cardinfo.ts";
import { makeAlly, makeMinion } from "../engine/fixtures.ts";
import {
  asVampire, at, attach, blood, board, can, combat, drive, events, give, ids, must, offered, pick, seat, stock,
} from "./block-combat.ts";
import registry from "../../src/cards/registry.json";
import cryptGroups from "../../config/crypt-groups.json";
import type { CardRegistry } from "../../src/cards/types.ts";

const MITCHELL = "Mitchell, The Headhunter (G2)";
const ISANWAYEN = "Isanwayen (G4)";
const PHERYDIMA = "Pherydima (G4)";
const FRANCISCO = "Francisco Domingo de Polonia (G2)";
const VIRGINIE = "Virginie, Prodigy (G4)";
const ANGELICA = "Angelica, The Canonicus (G2)";
type Tweak = (s: GameState) => void;

const action = (state: GameState) => {
  const f = [...state.frames].reverse().find((x) => x.kind === "action");
  if (f?.kind !== "action") throw new Error("no action");
  return f;
};
const over = (state: GameState) => (): boolean =>
  !state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay" || f.kind === "combat");
const having = (engine: VtesEngine, part: string): string[] => ids(engine).filter((i) => i.includes(part));
const turnOf = (state: GameState) => {
  const tf = state.frames[0];
  if (tf?.kind !== "turn") throw new Error("no turn");
  return tf;
};
/** Every option `who` was offered from here to the end of the action. */
function offeredUntilOver(state: GameState, engine: VtesEngine, prefer: string[] = []): string[] {
  const seen = new Set<string>();
  drive(engine, () => {
    for (const i of ids(engine)) seen.add(i);
    return over(state)();
  }, prefer);
  return [...seen];
}

// ---------------------------------------------------------------------------
// The opening
// ---------------------------------------------------------------------------

describe("the Pander opening (§0.2)", () => {
  const reg = registry as unknown as CardRegistry;

  // March Halcyon was built in Bundle I's wave I8.
  it("opens Pander group 2, which admits Mitchell and March Halcyon, and nobody else", () => {
    expect((cryptGroups as { open: unknown[] }).open).toContainEqual({ clan: "Pander", groups: [2] });
    const pander = Object.values(reg.entries).filter((e) => e.card.kind === "crypt" && e.card.clan === "Pander");
    expect(pander.map((e) => e.card.name).sort()).toEqual(["March Halcyon (G2)", MITCHELL].sort());
    expect(CLANS).toContain("Pander");
  });

  it.each([
    [201000, null, "Pander", 2],
    [200644, null, "Kiasyd", 6],
    [201120, "bishop", "Kiasyd", 8],
    [200476, "archbishop", "Lasombra", 9],
    [201452, "bishop", "Lasombra", 6],
    [200092, "cardinal", "Lasombra", 10],
  ])("%i is supported, Sabbat, title %s, %s, capacity %i", (id, title, clan, capacity) => {
    expect(reg.entries[id]?.supported).toBe(true);
    const c = importCryptCard(id);
    expect([c.sect, c.title, c.clan, c.capacity]).toEqual(["sabbat", title, clan, capacity]);
  });
});

// ---------------------------------------------------------------------------
// The rescue price
// ---------------------------------------------------------------------------

describe("Rescuing Mitchell or Isanwayen costs 1 more blood", () => {
  /** Alice's T is in torpor with `victimBlood`, and V1 has `actorBlood`. */
  const torpid = (crypt: string | null, victimBlood: number, actorBlood = 7, tweak: Tweak = () => {}) =>
    board((s) => {
      must(s, "V1").blood = actorBlood;
      seat(s, "Alice").minions.push(
        makeMinion("T", "Alice", { inTorpor: true, locked: true, blood: victimBlood, capacity: 6 }),
      );
      if (crypt) asVampire(s, "T", crypt);
      tweak(s);
    });
  const rescues = (engine: VtesEngine): Extract<LegalOption, { kind: "takeAction" }>[] =>
    (engine.decision()?.options ?? []).filter(
      (o): o is Extract<LegalOption, { kind: "takeAction" }> => o.id.startsWith("rescue:V1:T:"),
    );

  it.each([MITCHELL, ISANWAYEN])("%s: every split of 3, and each pays 3 in total", (crypt) => {
    const offeredSplits = rescues(torpid(crypt, 5).engine);
    expect(offeredSplits.map((o) => o.id)).toEqual([0, 1, 2, 3].map((n) => `rescue:V1:T:${n}`));
    expect(offeredSplits.map((o) => o.label.replace(/^.*\(/, "("))).toEqual(["(pay 0/3)", "(pay 1/2)", "(pay 2/1)", "(pay 3/0)"]);
    for (const n of [0, 1, 2, 3]) {
      const { state, engine } = torpid(crypt, 5);
      pick(engine, `rescue:V1:T:${n}`);
      expect([blood(state, "V1"), blood(state, "T")]).toEqual([7, 5]); // due on success
      drive(engine, over(state));
      expect(must(state, "T").inTorpor).toBe(false);
      expect([blood(state, "V1"), blood(state, "T")]).toEqual([7 - n, 5 - (3 - n)]);
    }
  });

  it("CONTROL: another vampire keeps the ids and the price of 2", () => {
    const { state, engine } = torpid(null, 5);
    expect(rescues(engine).map((o) => o.id)).toEqual([0, 1, 2].map((n) => `rescue:V1:T:${n}`));
    pick(engine, "rescue:V1:T:1");
    drive(engine, over(state));
    expect([blood(state, "V1"), blood(state, "T")]).toEqual([6, 4]);
  });

  it("with no blood on him, the actor pays all 3, and can't with 2", () => {
    expect(rescues(torpid(MITCHELL, 0).engine).map((o) => o.id)).toEqual(["rescue:V1:T:3"]);
    expect(rescues(torpid(MITCHELL, 0, 3).engine).map((o) => o.id)).toEqual(["rescue:V1:T:3"]);
    expect(rescues(torpid(MITCHELL, 0, 2).engine)).toEqual([]);
    // CONTROL: 2 is enough for anyone else.
    expect(rescues(torpid(null, 0, 2).engine).map((o) => o.id)).toEqual(["rescue:V1:T:2"]);
  });

  it("each vampire pays only what it has: 2 and 1", () => {
    expect(rescues(torpid(MITCHELL, 1, 2).engine).map((o) => o.id)).toEqual(["rescue:V1:T:2"]);
  });

  it("another Methuselah's rescuer pays it too", () => {
    const { state, engine } = torpid(null, 0, 7, (s) => {
      Object.assign(must(s, "W"), { inTorpor: true, blood: 0 });
      asVampire(s, "W", MITCHELL);
    });
    expect(having(engine, "rescue:V1:W")).toEqual(["rescue:V1:W:3"]);
    pick(engine, "rescue:V1:W:3");
    expect(action(state).directed).toBe(true);
    drive(engine, over(state));
    expect(blood(state, "V1")).toBe(4);
  });

  it("a discount comes off the total, whoever pays [PIB 20110918]", () => {
    const { state, engine } = torpid(MITCHELL, 5, 7, (s) => asVampire(s, "V1", "Frondator (G4)"));
    expect(rescues(engine).map((o) => o.id)).toEqual([1, 2, 3].map((n) => `rescue:V1:T:${n}`));
    pick(engine, "rescue:V1:T:1");
    drive(engine, over(state));
    expect([blood(state, "V1"), blood(state, "T")]).toEqual([7, 3]);
  });

  it("the action toll's gate counts the 3 too", () => {
    // Enrage's superior: 2 blood to act, except to hunt or fight.
    const taxed = (n: number) =>
      torpid(MITCHELL, 0, n, (s) => attach(s, "V1", "en", "Enrage", {
        statics: { actionToll: { blood: 2, exempt: ["hunt", "enterCombat"] } },
      }));
    expect(rescues(taxed(4).engine)).toEqual([]);
    expect(rescues(taxed(5).engine).map((o) => o.id)).toEqual(["rescue:V1:T:3"]);
  });

  it("a blocked rescue costs nothing", () => {
    const { state, engine } = torpid(MITCHELL, 0, 7, (s) => attach(s, "M", "sb", "Sport Bike"));
    pick(engine, "rescue:V1:T:3");
    drive(engine, () => events(state, "BlockSucceeded").length > 0, ["block:M"]);
    expect(blood(state, "V1")).toBe(7);
    drive(engine, over(state));
    expect(must(state, "T").inTorpor).toBe(true);
  });

  it("he still leaves torpor by himself for 2", () => {
    for (const [n, may] of [[2, true], [1, false]] as const) {
      const { state, engine } = torpid(MITCHELL, n, 7, (s) => void (must(s, "T").locked = false));
      expect(offered(engine, "leave:T")).toBe(may);
      if (!may) continue;
      pick(engine, "leave:T");
      drive(engine, over(state));
      expect([must(state, "T").inTorpor, blood(state, "T")]).toEqual([false, 0]);
    }
  });

  it("Root of Vitality has no default cost, so only his +1 is paid, by the acting vampire", () => {
    // The card pays nothing for the default action [ANK 20181017], and
    // "Rescuing Mitchell from torpor costs +1 blood" isn't that action's,
    // as Torpid Blood's isn't (docs/tzimisce-design.md §8.7).
    const root = (crypt: string | null) =>
      torpid(crypt, 5, 7, (s) => {
        must(s, "V1").disciplines = { vic: "basic" };
        give(s, "Alice", "Root of Vitality");
      });
    for (const [crypt, cost] of [[MITCHELL, 1], [null, 0]] as const) {
      const { state, engine } = root(crypt);
      expect(rescuePrice(must(state, "T"), "card")).toBe(cost);
      pick(engine, "play:Root of Vitality:basic:V1:T");
      drive(engine, over(state));
      expect(must(state, "T").inTorpor).toBe(false);
      expect([blood(state, "V1"), blood(state, "T")]).toEqual([7 - cost, 5]);
    }
  });
});

// ---------------------------------------------------------------------------
// Isanwayen
// ---------------------------------------------------------------------------

describe("Isanwayen (200644): lock him for +1 master phase action", () => {
  const LOCK = `ability:${ISANWAYEN}:V1:lockForMasterAction`;
  const masterPhase = (tweak: Tweak = () => {}) =>
    board((s) => {
      asVampire(s, "V1", ISANWAYEN);
      Object.assign(turnOf(s), { phase: "master", masterActionsLeft: 1 });
      // Not Vessel: a trifle gives its own action back.
      give(s, "Alice", "Blood Doll", "Blood Doll");
      stock(s, "Alice", 4);
      tweak(s);
    });

  it("gives a second master card, and he's locked", () => {
    const { state, engine } = masterPhase();
    pick(engine, "play:Blood Doll");
    drive(engine, at(engine, "Alice", "turn.master"));
    // The one action is spent, and the ability is still there.
    expect(offered(engine, "play:Blood Doll")).toBe(false);
    pick(engine, LOCK);
    expect(must(state, "V1").locked).toBe(true);
    expect(turnOf(state).masterActionsLeft).toBe(1);
    expect(offered(engine, "play:Blood Doll")).toBe(true);
    // Once: he's locked now.
    expect(offered(engine, LOCK)).toBe(false);
  });

  it("adds to an action that isn't spent yet", () => {
    const { state, engine } = masterPhase();
    pick(engine, LOCK);
    expect(turnOf(state).masterActionsLeft).toBe(2);
  });

  it.each<[string, Tweak]>([
    ["locked", (s) => void (must(s, "V1").locked = true)],
    ["in torpor", (s) => void (must(s, "V1").inTorpor = true)],
  ])("NEGATIVE: not while he's %s", (_what, tweak) => {
    expect(having(masterPhase(tweak).engine, "lockForMasterAction")).toEqual([]);
  });

  it("NEGATIVE: not in another Methuselah's master phase, or in your minion phase", () => {
    // He's Bob's, and it's Alice's master phase, to its end.
    const bobs = board((s) => {
      asVampire(s, "M", ISANWAYEN);
      Object.assign(turnOf(s), { phase: "master", masterActionsLeft: 1 });
    });
    const seen: string[] = [];
    drive(bobs.engine, () => {
      seen.push(...ids(bobs.engine));
      return bobs.engine.decision()?.window === "turn.minion";
    });
    expect(seen.filter((i) => i.includes("lockForMasterAction"))).toEqual([]);
    expect(having(board((s) => asVampire(s, "V1", ISANWAYEN)).engine, "lockForMasterAction")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Pherydima
// ---------------------------------------------------------------------------

describe("Pherydima (201120): burn 1 pool to unlock her in your discard phase", () => {
  const UNLOCK = `ability:${PHERYDIMA}:V1:poolUnlock`;
  const locked = (tweak: Tweak = () => {}) =>
    board((s) => {
      asVampire(s, "V1", PHERYDIMA);
      must(s, "V1").locked = true;
      tweak(s);
    });

  it("is offered in the discard phase only, and not again once she's unlocked", () => {
    const { state, engine } = locked();
    const windows = new Set<string>();
    drive(engine, () => {
      if (offered(engine, UNLOCK)) windows.add(engine.decision()!.window);
      return offered(engine, UNLOCK);
    }, ["end"]);
    expect([...windows]).toEqual(["turn.discard"]);
    expect(engine.decision()!.seat).toBe("Alice");
    pick(engine, UNLOCK);
    expect(must(state, "V1").locked).toBe(false);
    expect(seat(state, "Alice").pool).toBe(9);
    expect(offered(engine, UNLOCK)).toBe(false);
  });

  it("works in torpor: she prints no \"ready\"", () => {
    const { state, engine } = locked((s) => void (must(s, "V1").inTorpor = true));
    drive(engine, can(engine, UNLOCK), ["end"]);
    pick(engine, UNLOCK);
    expect([must(state, "V1").locked, must(state, "V1").inTorpor]).toEqual([false, true]);
  });

  it("NEGATIVE: not when she's unlocked, and not in Bob's discard phase", () => {
    const unlocked = board((s) => asVampire(s, "V1", PHERYDIMA));
    drive(unlocked.engine, at(unlocked.engine, "Alice", "turn.discard"), ["end"]);
    expect(offered(unlocked.engine, UNLOCK)).toBe(false);

    const { state, engine } = locked();
    const seen: string[] = [];
    drive(engine, at(engine, "Alice", "turn.discard"), ["end"]);
    pick(engine, "pass");
    drive(engine, () => {
      seen.push(...ids(engine));
      return turnOf(state).seat === "Bob" && turnOf(state).phase === "discard";
    }, ["end"]);
    seen.push(...ids(engine));
    expect(must(state, "V1").locked).toBe(true);
    expect(seen.filter((i) => i.includes("poolUnlock"))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Francisco and Virginie
// ---------------------------------------------------------------------------

describe("Francisco (200476) and Virginie (201452): 1 blood for +1 bleed", () => {
  const use = (name: string): string => `ability:${name}:V1:bleedForBlood`;
  const bleeding = (name: string, tweak: Tweak = () => {}, act = "bleed:V1") => {
    const r = board((s) => {
      asVampire(s, "V1", name);
      tweak(s);
    });
    pick(r.engine, act);
    return r;
  };

  it("Francisco: once, and the bleed is 2", () => {
    const { state, engine } = bleeding(FRANCISCO);
    drive(engine, can(engine, use(FRANCISCO)));
    pick(engine, use(FRANCISCO));
    expect(blood(state, "V1")).toBe(6);
    expect(currentBleed(state, action(state))).toBe(2);
    expect(offeredUntilOver(state, engine)).not.toContain(use(FRANCISCO));
    expect(seat(state, "Bob").pool).toBe(8);
  });

  it("Francisco: not on a second bleed in the same turn, and again next turn", () => {
    const { state, engine } = bleeding(FRANCISCO);
    drive(engine, can(engine, use(FRANCISCO)));
    pick(engine, use(FRANCISCO));
    drive(engine, over(state));
    // As if a card had let him bleed again (one bleed each turn, p. 20).
    Object.assign(must(state, "V1"), { locked: false, bledThisTurn: false });
    pick(engine, "bleed:V1");
    expect(offeredUntilOver(state, engine)).not.toContain(use(FRANCISCO));
    drive(engine, () => turnOf(state).seat === "Bob", ["end"]);
    drive(engine, () => turnOf(state).seat === "Alice" && offered(engine, "bleed:V1"), ["end"]);
    pick(engine, "bleed:V1");
    drive(engine, can(engine, use(FRANCISCO)));
  });

  it("Virginie: again after each use, until she has no blood", () => {
    const { state, engine } = bleeding(VIRGINIE, (s) => void (must(s, "V1").blood = 3));
    for (const left of [2, 1, 0]) {
      drive(engine, can(engine, use(VIRGINIE)));
      pick(engine, use(VIRGINIE));
      expect(blood(state, "V1")).toBe(left);
    }
    expect(currentBleed(state, action(state))).toBe(4);
    expect(offeredUntilOver(state, engine)).not.toContain(use(VIRGINIE));
    expect(seat(state, "Bob").pool).toBe(6);
  });

  it.each([FRANCISCO, VIRGINIE])("%s: stacks with a limited modifier (Conditioning)", (name) => {
    const { state, engine } = bleeding(name, (s) => {
      must(s, "V1").disciplines = { dom: "superior" };
      give(s, "Alice", "Conditioning");
      stock(s, "Alice", 2, "Vessel");
    });
    drive(engine, can(engine, "play:Conditioning:superior"));
    pick(engine, "play:Conditioning:superior");
    drive(engine, can(engine, use(name)));
    const before = currentBleed(state, action(state));
    expect(before).toBeGreaterThan(1);
    pick(engine, use(name));
    expect(currentBleed(state, action(state))).toBe(before + 1);
  });

  it.each([FRANCISCO, VIRGINIE])("NEGATIVE, %s: not on a hunt, on another minion's bleed, or at 0 blood", (name) => {
    const hunt = bleeding(name, () => {}, "hunt:V1");
    expect(offeredUntilOver(hunt.state, hunt.engine)).not.toContain(use(name));
    const other = bleeding(name, (s) => void seat(s, "Alice").minions.push(makeMinion("V2", "Alice")), "bleed:V2");
    expect(offeredUntilOver(other.state, other.engine)).not.toContain(use(name));
    const empty = bleeding(name);
    must(empty.state, "V1").blood = 0;
    expect(offeredUntilOver(empty.state, empty.engine)).not.toContain(use(name));
  });

  it.each([FRANCISCO, VIRGINIE])("NEGATIVE, %s: not once the bleed is blocked, in the combat or after [ANK 20231124]", (name) => {
    const { state, engine } = bleeding(name);
    drive(engine, () => combat(state) !== undefined, ["block:M"]);
    expect(offeredUntilOver(state, engine)).not.toContain(use(name));
  });

  it("NEGATIVE: Bob isn't offered Alice's ability", () => {
    const { state, engine } = bleeding(VIRGINIE);
    const seats = new Set<string>();
    drive(engine, () => {
      if (offered(engine, use(VIRGINIE))) seats.add(engine.decision()!.seat);
      return over(state)();
    });
    expect([...seats]).toEqual(["Alice"]);
  });
});

// ---------------------------------------------------------------------------
// Angelica
// ---------------------------------------------------------------------------

describe("Angelica (200092): discard X master cards for +X intercept", () => {
  const USE = `ability:${ANGELICA}:M:discardForIntercept`;
  const PICK = `choice:${ANGELICA}:M:discardForIntercept`;
  /** V1 hunts at +2 stealth (with Unlicensed Taxicab), and Bob's Angelica
   *  attempts to block. Bob holds `hand`. */
  const blocking = (hand: string[], tweak: Tweak = () => {}, act = "hunt:V1") => {
    const r = board((s) => {
      asVampire(s, "M", ANGELICA);
      attach(s, "V1", "cab", "Unlicensed Taxicab");
      give(s, "Bob", ...hand);
      stock(s, "Bob", 5, "Vessel");
      tweak(s);
    });
    pick(r.engine, act);
    return r;
  };
  const attempt = (r: { state: GameState; engine: VtesEngine }, blocker = "M"): void =>
    drive(r.engine, () => r.state.frames.at(-1)?.kind === "blockAttempt" && r.engine.decision()?.seat === "Bob", [
      `block:${blocker}`,
    ]);
  const intercept = (state: GameState): number => currentIntercept(state, action(state).actionId, "M");

  it("picks the cards one at a time, then discards and replaces them together", () => {
    const { state, engine } = blocking(["Vessel", "Conditioning", "Villein", "Vessel"]);
    attempt({ state, engine });
    expect(currentStealth(state, action(state).actionId)).toBe(2);
    expect(having(engine, "discardForIntercept")).toEqual([USE]); // one option, not one for each subset
    pick(engine, USE);
    // At least one card, masters only, and "done" once there's one.
    expect(ids(engine)).toEqual([`${PICK}:Bob-h0`, `${PICK}:Bob-h2`, `${PICK}:Bob-h3`]);
    pick(engine, `${PICK}:Bob-h0`);
    expect(ids(engine)).toEqual([`${PICK}:Bob-h2`, `${PICK}:Bob-h3`, `${PICK}:done`]);
    // Nothing has left the hand yet, so nothing has been replaced.
    expect(seat(state, "Bob").hand.map((c) => c.id)).toEqual(["Bob-h0", "Bob-h1", "Bob-h2", "Bob-h3"]);
    expect(intercept(state)).toBe(0);
    pick(engine, `${PICK}:Bob-h2`);
    pick(engine, `${PICK}:done`);
    expect(intercept(state)).toBe(2);
    expect(seat(state, "Bob").hand.map((c) => c.id)).toEqual(["Bob-h1", "Bob-h3", "Bob-l0", "Bob-l1"]);
    expect((seat(state, "Bob").ashHeap ?? []).map((c) => c.id)).toEqual(["Bob-h0", "Bob-h2"]);
    drive(engine, () => events(state, "BlockSucceeded").length > 0);
    expect(events(state, "BlockSucceeded")[0]!.blocker).toBe("M");
  });

  it("can get more than she needs [LSJ 20010111]", () => {
    const { state, engine } = blocking(["Vessel", "Vessel", "Vessel"]);
    attempt({ state, engine });
    pick(engine, USE);
    pick(engine, `${PICK}:Bob-h0`);
    pick(engine, `${PICK}:Bob-h1`);
    pick(engine, `${PICK}:Bob-h2`); // the last master, so there's no more to ask
    expect(intercept(state)).toBe(3);
  });

  it("NEGATIVE: once each action, even if she still needs intercept", () => {
    const { state, engine } = blocking(["Vessel", "Vessel"]);
    attempt({ state, engine });
    pick(engine, USE);
    pick(engine, `${PICK}:Bob-h0`);
    pick(engine, `${PICK}:done`);
    expect(intercept(state)).toBe(1);
    expect(seat(state, "Bob").hand.some((c) => c.name === "Vessel")).toBe(true);
    expect(offeredUntilOver(state, engine).filter((i) => i.includes("discardForIntercept"))).toEqual([]);
  });

  it("NEGATIVE: not with no master card, or when her intercept is enough", () => {
    const none = blocking(["Conditioning"]);
    expect(offeredUntilOver(none.state, none.engine, ["block:M"]).filter((i) => i.includes("discardForIntercept"))).toEqual([]);
    const enough = blocking(["Vessel"], () => {}, "bleed:V1");
    expect(offeredUntilOver(enough.state, enough.engine, ["block:M"]).filter((i) => i.includes("discardForIntercept"))).toEqual([]);
    expect(events(enough.state, "BlockSucceeded")).toHaveLength(1);
  });

  it("NEGATIVE: not when she isn't the one blocking, and not as the acting minion", () => {
    const other = blocking(["Vessel"]);
    expect(offeredUntilOver(other.state, other.engine, ["block:W"]).filter((i) => i.includes("discardForIntercept"))).toEqual([]);
    const acting = board((s) => {
      asVampire(s, "V1", ANGELICA);
      give(s, "Alice", "Vessel");
      seat(s, "Bob").minions.push(makeAlly("AL", "Bob", 2));
    });
    pick(acting.engine, "bleed:V1");
    expect(offeredUntilOver(acting.state, acting.engine, ["block:M"]).filter((i) => i.includes("discardForIntercept"))).toEqual([]);
  });

  it("Port Authority holds back only discard phase actions, so these are replaced", () => {
    const { state, engine } = blocking(["Vessel", "Vessel"], (s) => attachEvent(s, "Port Authority", { barsDiscardReplacement: true }));
    attempt({ state, engine });
    pick(engine, USE);
    pick(engine, `${PICK}:Bob-h0`);
    pick(engine, `${PICK}:Bob-h1`);
    expect(seat(state, "Bob").hand.map((c) => c.id)).toEqual(["Bob-l0", "Bob-l1"]);
  });
});

/** An event in Carol's play area. */
function attachEvent(s: GameState, name: string, statics: GameState["seats"][number]["permanents"][number]["statics"]): void {
  seat(s, "Carol").permanents.push({
    card: { id: "ev", name }, controller: "Carol", locked: false, usedThisPhase: false, statics, tags: ["event"],
  });
}
