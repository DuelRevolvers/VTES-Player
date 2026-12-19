/**
 * Any card tables, step 6: masters that stay in play, by hand
 * (docs/hand-play-design.md §9.8, built 0.12.56).
 *
 * The engine plays a master's OUTSIDE through the built master path: the
 * master phase action and its pool cost (p. 17), "unique", where it goes
 * (its controller's region, or a vampire chosen as it is played), its
 * kind's tags, and "only one archetype". Its text is used by hand from
 * play (`hand:use`) by its controller. The engine defs are made up, so no
 * test changes the day a real card of the same shape is built; the reader
 * cases use the catalogue.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { botOptions, registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandCardDef } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { handCardDef, handVampireDef } from "../../src/ui/handcards.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};

function def(name: string, types: string[], extra: Partial<HandCardDef> = {}): HandCardDef {
  return {
    name,
    types,
    poolCost: 0,
    bloodCost: 0,
    modes: [{ level: "basic", disciplines: [], directed: false, bleed: false }],
    requiresClans: [],
    requiresSects: [],
    requiresTitles: [],
    requiresTitled: false,
    text: "",
    ...extra,
  };
}

const HAUNT = "Hand Haunt";
const ARCH = "Hand Archetype";
const ARCH2 = "Hand Archetype Two";
const VAN = "Hand Van";
const OMEN = "Hand Omen";
const DEFS: HandCardDef[] = [
  def(HAUNT, ["Master"], {
    poolCost: 1,
    unique: true,
    ability: "Lock to add 1 blood from the blood bank to a vampire in your uncontrolled region.",
    staysInPlay: { tags: ["location"] },
  }),
  def(ARCH, ["Master"], {
    ability: "During your influence phase, this vampire gains 1 blood.",
    exclusive: "archetype",
    staysInPlay: { tags: ["archetype"], attach: { scope: "own", kind: "vampire" } },
  }),
  def(ARCH2, ["Master"], {
    ability: "This vampire gets +1 bleed.",
    exclusive: "archetype",
    staysInPlay: { tags: ["archetype"], attach: { scope: "own", kind: "vampire" } },
  }),
  def(VAN, ["Equipment"], { exclusive: "vehicle", ability: "This minion gets +1 stealth." }),
  def(OMEN, ["Event"], {
    ability: "During your next discard phase, you must burn this card.",
    staysInPlay: { tags: ["event", "transient"] },
  }),
];

function game(hand: string[]): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: Object.fromEntries(DEFS.map((d) => [d.name, d])) };
  state.seats[0]!.hand = hand.map((n, i) => ({ id: `h${i}`, name: n }));
  return state;
}
function masterPhase(state: GameState): GameState {
  const tf = state.frames[0];
  if (tf?.kind !== "turn") throw new Error("no turn frame");
  tf.phase = "master";
  tf.masterActionsLeft = 1;
  return state;
}

const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, testRegistry));
const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);

/** Pass or Done until `until` holds. */
function walk(engine: VtesEngine, until: (dp: DecisionPoint) => boolean): DecisionPoint {
  for (let i = 0; i < 200; i++) {
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    if (until(dp)) return dp;
    const answer = dp.options.find((o) => o.id === "pass")?.id ?? dp.options.find((o) => o.id.endsWith(":hand:done"))?.id;
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("never reached");
}

const plays = (dp: DecisionPoint | null, name: string): string[] => ids(dp).filter((id) => id.startsWith(`play:${name}:`));

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("the reader deals a master that stays in play by its outside", () => {
  it("a location: its tags, unique, and its text used by hand", () => {
    const v = handCardDef(card("Mbare Market, Harare"));
    expect("def" in v && v.def.staysInPlay).toEqual({ tags: ["location"] });
    expect("def" in v && v.def.unique).toBe(true);
    expect("def" in v && v.def.ability).toBe("Lock to add 1 blood from the blood bank to a Laibon in your uncontrolled region.");
  });

  it("a hunting ground is a location too", () => {
    const v = handCardDef(card("Jungle Hunting Ground"));
    expect("def" in v && v.def.staysInPlay).toEqual({ tags: ["location", "huntingGround"] });
  });

  it("an archetype goes on a vampire you control, and a vampire may have only one", () => {
    const v = handCardDef(card("Loner"));
    expect("def" in v && v.def.staysInPlay).toEqual({ tags: ["archetype"], attach: { scope: "own", kind: "vampire" } });
    expect("def" in v && v.def.exclusive).toBe("archetype");
    // The placement and the limit are the engine's, so not in the text used.
    expect("def" in v && v.def.ability).not.toMatch(/Put this card|only one archetype/);
  });

  it("'only one <its own name>' and 'only one vehicle' are the built exclusive key", () => {
    const sp = handCardDef(card("Secret Passage"));
    expect("def" in sp && sp.def.staysInPlay).toEqual({ tags: [], attach: { scope: "own", readyOnly: true } });
    expect("def" in sp && sp.def.exclusive).toBe("Secret Passage");
    // Found by 0.12.56: a hand vehicle didn't carry it in 0.12.55.
    const amb = handCardDef(card("Ambulance"));
    expect("def" in amb && amb.def.exclusive).toBe("vehicle");
  });

  it.each([
    ["City Gangrel Connections", /votes from a card in its controller's region/],
    ["Police Department", /combat tools need a combatant/],
    ["Society of Leopold", /another Methuselah's minion/],
    ["Conniver", /asked nothing at that moment/],
    ["Seattle Committee", /sect changes/],
    ["Carthage Remembered", /minions its player doesn't control/],
    ["Guinea-Bissau Carnival", /limit no built rule enforces/],
    ["Command Performance", /printed action of a kind/],
    ["Failsafe", /master phase action/],
    ["Communal Haven: Temple", /limit no built rule enforces/],
    ["Last Stand", /leaving play/],
    ["Abombwe", /discipline masters have rules of their own/],
    ["Information Network", null],
  ])("%s: refused for its clause (NEGATIVE), or dealt", (name, why) => {
    const v = handCardDef(card(name));
    if (why === null) expect("def" in v).toBe(true);
    else expect("refused" in v ? v.refused : "dealt").toMatch(why);
  });

  it("NEGATIVE: the defects 0.12.56 found are refused in every reader", () => {
    const refused = (c: CatalogCard): string => {
      const v = c.kind === "library" ? handCardDef(c) : handVampireDef(c);
      return "refused" in v ? v.refused : "dealt";
    };
    // A printed political action was never offered at all.
    expect(refused(card("Theo Bell (G2 ADV)"))).toMatch(/printed action of a kind/);
    // "Does not unlock as normal" in its other spellings: the one-shot form
    // is dealt since 0.12.94 (§12.6); a clan's stays refused.
    expect(refused(card("Eddie Gaines (G3)"))).toBe("dealt");
    expect(refused(card("Faerie Wards"))).toBe("dealt");
    expect(refused(card("Fida'i (G2)"))).toMatch(/unlocks a minion by itself/);
    // Another Methuselah's phase, where its player is asked nothing.
    expect(refused(card("Arika (G2)"))).toMatch(/another Methuselah's unlock/);
    // "Inflict 1 environmental damage" is dealt since 0.12.93 (§12.2).
    expect(refused(card("The Crocodile Temple"))).not.toMatch(/damage/);
  });
});

describe("the reader defects §12.7 found (0.12.92)", () => {
  const reason = (c: CatalogCard): string => {
    const v = handCardDef(c);
    return "refused" in v ? v.refused : "dealt";
  };

  it("NEGATIVE: another Methuselah's phase spelt 'his or her' is refused for that, with its damage refusal lifted", () => {
    // §12.8 step 2 lifts the damage refusal; simulate it, so the clause
    // that remains is the one pinned.
    // §13.2 (0.13.44) reads the unlock phase; the master phase, which no
    // window reaches, is the clause still pinned here.
    const deploy = card("Deploy the Hand");
    const lifted = {
      ...deploy,
      text: deploy.text
        .replace(/, who takes 2 unpreventable damage/, "")
        .replace("During his or her unlock phase", "During his or her master phase"),
    };
    expect(lifted.text).not.toMatch(/damage/);
    expect(reason(lifted)).toMatch(/another Methuselah's unlock/);
    expect(reason(lifted)).toMatch(/During his or her master phase, a Methuselah/);
    // Sabbat Threat was dealt before 0.12.92, refused until 0.13.44, and is
    // now read by `readSeatPhase`: its clause has a window in each holder's
    // own unlock phase.
    expect(reason(card("Sabbat Threat"))).toBe("dealt");
    const masterThreat = card("Sabbat Threat");
    expect(
      reason({ ...masterThreat, text: masterThreat.text.replace("his or her unlock phase", "his or her master phase") }),
    ).toMatch(/another Methuselah's unlock/);
  });

  it("a minion's or controller's 'his or her' phase is not that clause", () => {
    // Corporal Reservoir: "This vampire may burn a blood to unlock this card
    // during his or her unlock phase." Its own refusal, if any, is not this.
    expect(reason(card("Corporal Reservoir"))).not.toMatch(/another Methuselah's unlock/);
    // §14.14 (0.13.50): its placement, "Put this card on any Black Hand
    // vampire", is read now; it names any Methuselah's vampire, and the
    // card leaves text to the hand, so that is its refusal.
    expect(reason(card("Corporal Reservoir"))).toMatch(/^a master put on another Methuselah's minion/);
  });

  it("Heidelberg Castle's 'Cannot be used during an action' is a timing on hand:use, not a restriction", () => {
    const v = handCardDef(card("Heidelberg Castle, Germany"));
    expect("refused" in v ? v.refused : "dealt").toBe("dealt");
    expect("def" in v && v.def.useNotDuringAction).toBe(true);
    expect("def" in v && v.def.ability).toBe(
      "Lock to move blood, equipment and/or retainers between any two ready vampires you control.",
    );
    // NEGATIVE: a master without the sentence carries no such limit.
    const m = handCardDef(card("Mbare Market, Harare"));
    expect("def" in m && m.def.useNotDuringAction).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

describe("a master in its controller's region (p. 17)", () => {
  it("is played as a master phase action, paid, and goes into the region with its tags", () => {
    const engine = engineFor(masterPhase(game([HAUNT])));
    const dp = walk(engine, (d) => d.seat === "Alice" && plays(d, HAUNT).length > 0);
    engine.choose(plays(dp, HAUNT)[0]!);
    walk(engine, () => engine.state.seats[0]!.permanents.some((p) => p.card.name === HAUNT));
    const alice = engine.state.seats[0]!;
    const p = alice.permanents.find((x) => x.card.name === HAUNT)!;
    expect(p.tags).toContain("location");
    expect(alice.pool).toBe(9);
    const tf = engine.state.frames[0];
    expect(tf?.kind === "turn" && tf.masterActionsLeft).toBe(0);
  });

  it("NEGATIVE: not outside the master phase", () => {
    const engine = engineFor(game([HAUNT]));
    expect(plays(engine.decision(), HAUNT)).toEqual([]);
  });

  it("hand:use is its controller's, once per window, and its window has no votes or combat tools", () => {
    const state = game([]);
    state.seats[0]!.permanents.push({
      card: { id: "m1", name: HAUNT },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: ["location"],
    });
    const engine = engineFor(state);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    expect(ids(dp)).toContain(`ability:${HAUNT}:m1:hand`);
    engine.choose(`ability:${HAUNT}:m1:hand`);
    const win = engine.decision()!;
    expect(win.seat).toBe("Alice");
    expect(ids(win).some((id) => id.endsWith(":hand:done"))).toBe(true);
    // The tools reach the card itself: lock it, as it prints.
    expect(ids(win).some((id) => id.endsWith(":hand:lock:m1"))).toBe(true);
    expect(ids(win).some((id) => /:hand:(?:votes|strike)/.test(id))).toBe(false);
    engine.choose(ids(win).find((id) => id.endsWith(":hand:done"))!);
    // Latched for the rest of this window (the Shilmulo Tarot bug).
    expect(ids(engine.decision())).not.toContain(`ability:${HAUNT}:m1:hand`);
  });

  it("'Cannot be used during an action': hand:use is offered outside an action and NEVER during one", () => {
    const CASTLE = "Hand Castle";
    const state = game([]);
    state.handPlay!.cards[CASTLE] = def(CASTLE, ["Master"], {
      unique: true,
      ability: "Lock to move blood between any two ready vampires you control.",
      useNotDuringAction: true,
      staysInPlay: { tags: ["location"] },
    });
    for (const [id, name] of [["m1", HAUNT], ["m2", CASTLE]] as const) {
      state.seats[0]!.permanents.push({
        card: { id, name },
        locked: false,
        usedThisPhase: false,
        statics: {},
        tags: ["location"],
      });
    }
    const engine = engineFor(state);
    // Outside an action, both are offered.
    const first = engine.decision()!;
    expect(ids(first)).toContain(`ability:${HAUNT}:m1:hand`);
    expect(ids(first)).toContain(`ability:${CASTLE}:m2:hand`);
    // Bleed, then reach a decision of Alice's inside the action where the
    // control master (no limit) is offered.
    const bleedDp = walk(engine, (d) => d.seat === "Alice" && ids(d).some((id) => id.startsWith("bleed:")));
    engine.choose(ids(bleedDp).find((id) => id.startsWith("bleed:"))!);
    const inAction = walk(
      engine,
      (d) =>
        d.seat === "Alice" &&
        engine.state.frames.some((f) => f.kind === "action") &&
        ids(d).includes(`ability:${HAUNT}:m1:hand`),
    );
    expect(ids(inAction)).not.toContain(`ability:${CASTLE}:m2:hand`);
  });

  it("NEGATIVE: a bot is never offered it", () => {
    const state = game([]);
    state.seats[0]!.permanents.push({
      card: { id: "m1", name: HAUNT },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: ["location"],
    });
    const engine = engineFor(state);
    const kept = botOptions(engine.state, registryFor(engine.state, testRegistry), engine.decision()!.options);
    expect(kept.map((o) => o.id)).not.toContain(`ability:${HAUNT}:m1:hand`);
  });
});

describe("a master on a vampire you control", () => {
  it("goes on the vampire chosen, as its player's card, and is used from there", () => {
    const engine = engineFor(masterPhase(game([ARCH])));
    const dp = walk(engine, (d) => d.seat === "Alice" && plays(d, ARCH).length > 0);
    // Only Alice's own vampire is a target (scope own).
    const offered = plays(dp, ARCH);
    expect(offered.length).toBeGreaterThan(0);
    expect(offered.every((id) => id.includes("V1"))).toBe(true);
    engine.choose(offered[0]!);
    walk(engine, () => findMinion(engine.state, "V1")!.attached.some((p) => p.card.name === ARCH));
    const p = findMinion(engine.state, "V1")!.attached.find((x) => x.card.name === ARCH)!;
    expect(p.tags).toContain("archetype");
    const use = walk(engine, (d) => ids(d).some((id) => id.startsWith(`ability:${ARCH}:`)));
    expect(use.seat).toBe("Alice");
  });

  it("NEGATIVE: a vampire may have only one archetype, built or by hand", () => {
    const state = masterPhase(game([ARCH2]));
    findMinion(state, "V1")!.attached.push({
      card: { id: "a1", name: ARCH },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: ["archetype"],
      controller: "Alice",
    });
    const engine = engineFor(state);
    const dp = walk(engine, (d) => d.seat === "Alice" && d.window === "turn.master");
    expect(plays(dp, ARCH2).filter((id) => id.includes("V1"))).toEqual([]);
  });
});

describe("'A minion can have only one vehicle' on a hand vehicle (0.12.56)", () => {
  it("NEGATIVE: not equipped by a minion that already has a vehicle", () => {
    const state = game([VAN]);
    findMinion(state, "V1")!.attached.push({
      card: { id: "w1", name: "Built Bike" },
      locked: false,
      usedThisPhase: false,
      statics: {},
      tags: ["vehicle"],
    });
    expect(plays(engineFor(state).decision(), VAN)).toEqual([]);
  });

  it("and is equipped by one that has none", () => {
    expect(plays(engineFor(game([VAN])).decision(), VAN).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Events (0.12.57)
// ---------------------------------------------------------------------------

describe("the reader deals an event by its outside", () => {
  it("White Nights Massacre: into the region with its subtype, its text used by hand", () => {
    const v = handCardDef(card("White Nights Massacre"));
    expect("def" in v && v.def.staysInPlay).toEqual({ tags: ["event", "transient"] });
    expect("def" in v && v.def.ability).toMatch(/^During your next discard phase, you must burn this card/);
  });

  it.each([
    ["Wormwood", /event's requirement/],
    ["Veil of Darkness", /"do not replace"/],
    ["Waiting Game", /placed with counters/],
    ["NSA Trio", /another Methuselah uses/],
    ["Break the Code", /combat tools need a combatant/],
    ["Scourge of the Enochians", /taking control/],
  ])("NEGATIVE: %s is refused for its clause", (name, why) => {
    const v = handCardDef(card(name));
    expect("refused" in v ? v.refused : "dealt").toMatch(why);
  });
});

describe("an event by hand is a discard phase action, once a game", () => {
  function discardPhase(state: GameState): GameState {
    const tf = state.frames[0];
    if (tf?.kind !== "turn") throw new Error("no turn frame");
    tf.phase = "discard";
    return state;
  }

  it("goes into its player's region with its tags, and is used from there by hand", () => {
    const engine = engineFor(discardPhase(game([OMEN])));
    const dp = walk(engine, (d) => d.seat === "Alice" && plays(d, OMEN).length > 0);
    engine.choose(plays(dp, OMEN)[0]!);
    walk(engine, () => engine.state.seats[0]!.permanents.some((p) => p.card.name === OMEN));
    const p = engine.state.seats[0]!.permanents.find((x) => x.card.name === OMEN)!;
    expect(p.tags).toEqual(expect.arrayContaining(["event", "transient"]));
    expect(engine.state.eventsPlayed).toContain(OMEN);
    const use = walk(engine, (d) => ids(d).includes(`ability:${OMEN}:${p.card.id}:hand`));
    expect(use.seat).toBe("Alice");
  });

  it("NEGATIVE: not outside the discard phase", () => {
    expect(plays(engineFor(game([OMEN])).decision(), OMEN)).toEqual([]);
  });

  it("NEGATIVE: not a second time in a game, by name", () => {
    const state = discardPhase(game([OMEN]));
    state.eventsPlayed = [OMEN];
    const engine = engineFor(state);
    expect(plays(engine.decision(), OMEN)).toEqual([]);
  });
});
