/**
 * Any card tables, the §9.4 gap fixes, part 1 (docs/hand-play-design.md
 * §9.4, built 0.12.35; the owner's answers of December 6, 2026 are §9.5).
 *
 * A hand card's OUTSIDE is read into its def and enforced through the
 * rules the engine already has for built cards: its printed timing (gap 1),
 * "other than the acting minion" (gap 2), "Bleed any Methuselah" (gap 3),
 * its printed starting stealth (p. 24), and a restriction on an opponent
 * that a block bar enforces (owner answer 5). The window's stealth,
 * intercept and bleed tools follow p. 26 and p. 20, and an action whose
 * actor has left play by resolution fails (owner answer 1).
 *
 * The defs are made up, so no test changes the day a real card of the same
 * shape is built. The refusals read real cards from the catalogue.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { cardSpecs, cryptSpecs } from "../../src/cards/effects/cards.ts";
import { HAND_TIMING_RULES, registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandCardDef, LegalOption, SeatState } from "../../src/engine/index.ts";
import { VtesEngine, currentStealth } from "../../src/engine/index.ts";
import { indexCatalog } from "../../src/ui/deckbuild.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { makeAlly, makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

type HandMode = HandCardDef["modes"][number];
type ActionFrame = Extract<GameState["frames"][number], { kind: "action" }>;

function def(
  name: string,
  types: string[],
  modes: Array<Partial<HandMode>>,
  extra: Partial<HandCardDef> = {},
): HandCardDef {
  return {
    name,
    types,
    poolCost: 0,
    bloodCost: 0,
    modes: modes.map((m) => ({ level: "basic", disciplines: [], directed: false, bleed: false, ...m })),
    requiresClans: [],
    requiresSects: [],
    requiresTitles: [],
    requiresTitled: false,
    text: "",
    ...extra,
  };
}

function handGame(...defs: HandCardDef[]): GameState {
  const state = threeSeatGame();
  state.handPlay = { cards: Object.fromEntries(defs.map((d) => [d.name, d])) };
  return state;
}

/** A fourth seat, Dave, after Carol: Alice's predator becomes Dave. */
function addDave(state: GameState): GameState {
  const carol = state.seats[2]!;
  const dave: SeatState = {
    ...carol,
    id: "Dave",
    minions: [makeMinion("D", "Dave")],
    hand: [],
    library: [],
    permanents: [],
  };
  state.seats.push(dave);
  return state;
}

const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, testRegistry));

const ids = (dp: DecisionPoint | null): string[] => (dp ? dp.options.map((o) => o.id) : []);

const plays = (dp: DecisionPoint | null, card: string): Extract<LegalOption, { kind: "playCard" }>[] =>
  (dp?.options ?? []).flatMap((o) => (o.kind === "playCard" && o.name === card ? [o] : []));

/** Who is offered `card`, as "minion/level", sorted. */
const offeredTo = (dp: DecisionPoint | null, card: string): string[] =>
  plays(dp, card)
    .map((o) => `${o.minion}/${o.mode}`)
    .sort();

const handDone = (dp: DecisionPoint): string | undefined =>
  dp.options.find((o) => o.id.startsWith("choice:") && o.id.endsWith(":hand:done"))?.id;

/**
 * Answer every decision the plain way until `until` holds: Pass where it is
 * offered, Done in a hand window, a hand strike and ending the press in
 * combat. Any other decision fails the test rather than being answered by
 * whatever comes first.
 */
function walkUntil(engine: VtesEngine, until: (dp: DecisionPoint) => boolean): DecisionPoint {
  for (let i = 0; i < 400; i++) {
    const dp = engine.decision();
    if (!dp) throw new Error("no decision pending");
    if (until(dp)) return dp;
    const answer =
      ["pass", "strike:hand", "press:end"].find((id) => dp.options.some((o) => o.id === id)) ?? handDone(dp);
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  throw new Error("never reached");
}

const actionFrame = (state: GameState): ActionFrame | undefined =>
  state.frames.find((f): f is ActionFrame => f.kind === "action");

/** An action, or the action card being played that will announce one. */
const busy = (state: GameState): boolean => state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay");

/** Walk the current action to its end, collecting every decision seen. */
function walkAction(engine: VtesEngine, state: GameState): DecisionPoint[] {
  const seen: DecisionPoint[] = [];
  walkUntil(engine, (dp) => {
    if (!busy(state)) return true;
    seen.push(dp);
    return false;
  });
  return seen;
}

const toolsIn = (dp: DecisionPoint | null, card: string, id: string): string[] =>
  ids(dp)
    .filter((o) => o.startsWith(`choice:${card}:${id}:hand:`))
    .map((o) => o.slice(`choice:${card}:${id}:hand:`.length));

const resolvedAs = (state: GameState): boolean[] =>
  state.eventLog.flatMap((e) => (e.type === "ActionResolved" ? [e.success] : []));

const index = indexCatalog(catalogFile as unknown as CatalogFile);
const catalogCard = (name: string): CatalogCard => {
  const c = index.byName.get(name.toLowerCase());
  expect(c, name).toBeDefined();
  expect(c!.status, `${name} must be unbuilt for this test`).not.toBe("playable");
  return c!;
};
const why = (name: string): string => {
  const v = handCardDef(catalogCard(name));
  return "refused" in v ? v.refused : "ADMITTED";
};

// ---------------------------------------------------------------------------
// Gap 1: printed timing
// ---------------------------------------------------------------------------

describe("gap 1: a hand card's printed timing, enforced through the built rules", () => {
  it("every timing tag maps to a built rule, the polling branch, the as-played window or a party condition", () => {
    for (const [tag, entry] of Object.entries(HAND_TIMING_RULES)) {
      expect(
        entry.rules.length > 0 ||
          entry.polling === true ||
          entry.asPlayed === true ||
          entry.acting !== undefined ||
          entry.blocker !== undefined ||
          entry.action !== undefined ||
          entry.notByBlocker === true,
        tag,
      ).toBe(true);
    }
  });

  it("NEGATIVE: a during-bleed hand modifier is offered on a bleed, never on a hunt", () => {
    const card = "Hand During Bleed";
    const mk = (): GameState => {
      const s = handGame(def(card, ["Action Modifier"], [{}], { timing: ["duringBleed"] }));
      s.seats[0]!.hand = [{ id: "h1", name: card }];
      return s;
    };
    // The hunt: walked to its end, never offered.
    const hunt = mk();
    const e1 = engineFor(hunt);
    runTrace(e1, [["Alice", "hunt:V1"]]);
    const seen = walkAction(e1, hunt);
    expect(seen.some((dp) => dp.seat === "Alice")).toBe(true);
    expect(seen.flatMap((dp) => plays(dp, card))).toEqual([]);
    // The bleed: offered to the actor.
    const bleed = mk();
    const e2 = engineFor(bleed);
    runTrace(e2, [["Alice", "bleed:V1"]]);
    const dp = walkUntil(e2, (d) => plays(d, card).length > 0);
    expect(offeredTo(dp, card)).toEqual(["V1/basic"]);
  });

  it("NEGATIVE: an as-announced hand card is not offered once a regular modifier has been played [ANK 20190425]", () => {
    const early = "Hand As Announced";
    const regular = "Hand Regular";
    const state = handGame(
      def(early, ["Action Modifier"], [{}], { timing: ["asAnnounced"] }),
      def(regular, ["Action Modifier"], [{}]),
    );
    state.seats[0]!.hand = [
      { id: "h1", name: early },
      { id: "h2", name: regular },
    ];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const first = walkUntil(engine, (d) => plays(d, regular).length > 0);
    // Both are offered as the action is announced.
    expect(offeredTo(first, early)).toEqual(["V1/basic"]);
    runTrace(engine, [["Alice", `play:${regular}:basic:V1:h2`]]);
    // Its as-played window, then its hand window (Done), then the action.
    const later = walkUntil(engine, (d) => d.seat === "Alice" && d.window === "action.effects");
    expect(resolvedAs(state)).toEqual([]);
    expect(plays(later, early)).toEqual([]);
  });

  it("an after-successful-action hand modifier is offered only after the action resolves successfully", () => {
    const card = "Hand After Success";
    // "Only usable after resolution of a successful action."
    const state = handGame(def(card, ["Action Modifier"], [{ timing: ["afterSuccessfulAction"] }]));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    let before = 0;
    const dp = walkUntil(engine, (d) => {
      if (d.window === "action.afterResolution") return true;
      before += plays(d, card).length;
      return false;
    });
    expect(before).toBe(0);
    expect(resolvedAs(state)).toEqual([true]);
    expect(dp.seat).toBe("Alice");
    expect(offeredTo(dp, card)).toEqual(["V1/basic"]);
  });

  it("duringBlockAttempt: an actor's modifier only while a block attempt is open", () => {
    const card = "Hand Block Modifier";
    // "Only usable if this vampire is blocked, before block resolution."
    const state = handGame(def(card, ["Action Modifier"], [{ timing: ["duringBlockAttempt"] }]));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    let early = 0;
    walkUntil(engine, (d) => {
      early += plays(d, card).length;
      return d.options.some((o) => o.id === "block:W");
    });
    expect(early).toBe(0);
    engine.choose("block:W");
    const dp = walkUntil(engine, (d) => d.seat === "Alice");
    expect(offeredTo(dp, card)).toEqual(["V1/basic"]);
  });

  it("byBlockingMinion: a reaction only for the minion attempting the block", () => {
    const card = "Hand Blocker Reaction";
    // "Only usable by a blocking vampire."
    const state = handGame(def(card, ["Reaction"], [{ timing: ["byBlockingMinion"] }]));
    state.seats[1]!.hand = [{ id: "b1", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    let early = 0;
    walkUntil(engine, (d) => {
      early += plays(d, card).length;
      return d.options.some((o) => o.id === "block:W");
    });
    expect(early).toBe(0);
    engine.choose("block:W");
    const dp = walkUntil(engine, (d) => plays(d, card).length > 0);
    expect(dp.seat).toBe("Bob");
    // W blocks; M, unlocked and able to react, is not offered it.
    expect(offeredTo(dp, card)).toEqual(["W/basic"]);
  });

  it("an unmatched timing sentence is refused with that sentence, and so are the ante and torpor cards", () => {
    // Phantom Speaker's bar was the example until §9.6 pattern A read it
    // (0.12.39); Power of All's sentence is pattern H, which stays refused.
    expect(why("Power of All")).toBe(`its timing can't be read yet: "Usable even if there is no action."`);
    expect(why("Cunctator Motion")).toBe(`its timing can't be read yet: "Only usable if playing for ante."`);
    expect(why("High Stakes")).toBe(`its timing can't be read yet: "Only usable if playing for ante."`);
    expect(why("Movement of the Slow Body")).toBe(
      `its timing can't be read yet: "Only usable by a locked vampire in torpor."`,
    );
    expect(why("Resume the Coil")).toBe(`its timing can't be read yet: "Only usable by a vampire in torpor."`);
    // A timing on a type the rules don't read it on. Force of Will is built
    // since Bundle H's wave H7, and no unbuilt card has such a line, so this
    // reads its printed text all the same.
    const force = handCardDef(index.byName.get("force of will")!);
    expect("refused" in force ? force.refused : "ADMITTED").toBe(
      `its timing can't be read on Action cards yet: "Only usable by a locked vampire."`,
    );
  });

  it("reads the timing a real card prints into its def", () => {
    const def = (name: string): HandCardDef => {
      const v = handCardDef(catalogCard(name));
      if (!("def" in v)) throw new Error(`${name} refused: ${v.refused}`);
      return v.def;
    };
    // "Only usable during the polling step … before votes and ballots are
    // cast." [pre] is played as a reaction only.
    const madrigal = def("Madrigal");
    expect(madrigal.timing).toEqual(["polling", "beforeVotesCast"]);
    expect(madrigal.modes[0]!.role).toBe("reaction");
    expect(madrigal.modes[1]!.role).toBeUndefined();
    // "Only usable as the action is announced." for the whole card.
    expect(def("Deed the Heart's Desire").timing).toEqual(["asAnnounced"]);
    // A timing on one line only: Blanket of Night's superior line. Bundle
    // G's wave G3 built it, and no unbuilt card prints both conditions on one
    // line, so its own text is read as an unbuilt card.
    const real = index.byName.get("blanket of night");
    expect(real?.status).toBe("playable");
    const read = handCardDef({ ...real!, status: "absent" });
    if (!("def" in read)) throw new Error(`Blanket of Night refused: ${read.refused}`);
    expect(read.def.timing).toBeUndefined();
    expect(read.def.modes.map((m) => m.timing)).toEqual([undefined, ["byOther", "duringBlockAttempt"]]);
  });
});

// ---------------------------------------------------------------------------
// The tools: p. 26 and p. 20
// ---------------------------------------------------------------------------

describe("the stealth tool follows p. 26 (only when needed)", () => {
  it("none in state A; offered once a blocker's intercept reaches the stealth; none once the stealth beats it", () => {
    const card = "Hand Stealth Modifier";
    const state = handGame(def(card, ["Action Modifier"], [{}]));
    state.seats[0]!.hand = [
      { id: "h1", name: card },
      { id: "h2", name: "Hand Other" },
    ];
    state.handPlay!.cards["Hand Other"] = def("Hand Other", ["Action Modifier"], [{}]);
    const engine = new VtesEngine(state, registryFor(state, testRegistry));
    runTrace(engine, [["Alice", "bleed:V1"]]);
    // State A: no block attempt, so stealth is not needed.
    walkUntil(engine, (d) => plays(d, "Hand Other").length > 0);
    runTrace(engine, [["Alice", "play:Hand Other:basic:V1:h2"]]);
    const a = walkUntil(engine, (d) => !!handDone(d));
    expect(toolsIn(a, "Hand Other", "h2")).not.toContain("stealth:+1");
    // A -1 is never gated: p. 26 restricts only adding.
    expect(toolsIn(a, "Hand Other", "h2")).toContain("stealth:-1");
    runTrace(engine, [["Alice", "choice:Hand Other:h2:hand:done"]]);
    // W blocks: intercept 0 against stealth 0, so stealth is needed.
    walkUntil(engine, (d) => d.options.some((o) => o.id === "block:W"));
    engine.choose("block:W");
    walkUntil(engine, (d) => plays(d, card).length > 0);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:h1`]]);
    const w = walkUntil(engine, (d) => !!handDone(d));
    expect(toolsIn(w, card, "h1")).toContain("stealth:+1");
    runTrace(engine, [["Alice", `choice:${card}:h1:hand:stealth:+1`]]);
    const af = actionFrame(state)!;
    expect(currentStealth(state, af.actionId)).toBe(1);
    // 1 against 0: no longer needed, so no longer offered.
    expect(toolsIn(engine.decision(), card, "h1")).not.toContain("stealth:+1");
  });
});

describe("the bleed tool can say (limited) (p. 20)", () => {
  const card = "Hand Bleed Modifier";
  const setup = (): GameState => {
    const state = handGame(def(card, ["Action Modifier"], [{}]));
    // Alice holds Conditioning (c1), a built "+2 bleed (limited)".
    state.seats[0]!.hand.push({ id: "h1", name: card });
    return state;
  };

  it("NEGATIVE: no limited bleed tool after a built limited modifier; the plain one stays", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const dp = walkUntil(engine, (d) => d.options.some((o) => o.id.startsWith("play:Conditioning:")));
    const cond = dp.options.find((o) => o.id.startsWith("play:Conditioning:"))!.id;
    runTrace(engine, [["Alice", cond]]);
    walkUntil(engine, (d) => plays(d, card).length > 0);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:h1`]]);
    const w = walkUntil(engine, (d) => !!handDone(d));
    expect(toolsIn(w, card, "h1")).toContain("bleed:+1");
    expect(toolsIn(w, card, "h1")).not.toContain("bleed:+1:limited");
  });

  it("NEGATIVE, the reverse: a built limited modifier is not offered after the limited tool", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const dp = walkUntil(engine, (d) => plays(d, card).length > 0);
    // Conditioning is offered before.
    expect(dp.options.some((o) => o.id.startsWith("play:Conditioning:"))).toBe(true);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:h1`]]);
    walkUntil(engine, (d) => !!handDone(d));
    runTrace(engine, [
      ["Alice", `choice:${card}:h1:hand:bleed:+1:limited`],
      ["Alice", `choice:${card}:h1:hand:done`],
    ]);
    let offered = 0;
    walkAction(engine, state).forEach((d) => {
      offered += d.options.filter((o) => o.id.startsWith("play:Conditioning:")).length;
    });
    expect(offered).toBe(0);
    // 1 + 1 bled.
    expect(state.seats[1]!.pool).toBe(8);
  });
});

describe("the votes tool, in the polling step only", () => {
  const politics = "Hand Politics";
  const mod = "Hand Poll Modifier";
  const react = "Hand Poll Reaction";
  const setup = (): GameState => {
    const state = handGame(
      def(politics, ["Political Action"], [{}]),
      // "Only usable during the polling step of a political action."
      def(mod, ["Action Modifier"], [{}], { timing: ["polling"] }),
      def(react, ["Reaction"], [{}], { timing: ["polling", "beforeVotesCast"] }),
    );
    state.seats[0]!.hand = [
      { id: "p1", name: politics },
      { id: "h1", name: mod },
    ];
    state.seats[1]!.hand = [{ id: "b1", name: react }];
    return state;
  };

  it("adds a vote to the card's own vampire, through the referendum", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${politics}:basic:V1:p1`]]);
    const dp = walkUntil(engine, (d) => plays(d, mod).length > 0);
    expect(offeredTo(dp, mod)).toEqual(["V1/basic"]);
    runTrace(engine, [["Alice", `play:${mod}:basic:V1:h1`]]);
    const w = walkUntil(engine, (d) => !!handDone(d));
    const tools = toolsIn(w, mod, "h1");
    expect(tools).toContain("votes:V1:+1");
    // NEGATIVE: never another vampire's.
    expect(tools.filter((t) => t.startsWith("votes:"))).toEqual(["votes:V1:+1"]);
    runTrace(engine, [
      ["Alice", `choice:${mod}:h1:hand:votes:V1:+1`],
      ["Alice", `choice:${mod}:h1:hand:done`],
    ]);
    expect(
      state.eventLog.some((e) => e.type === "HandToolUsed" && e.tool === "votes" && e.target === "V1" && e.delta === 1),
    ).toBe(true);
    // Bob's polling reaction gets a vote for W, his own.
    const b = walkUntil(engine, (d) => plays(d, react).length > 0);
    expect(b.seat).toBe("Bob");
    runTrace(engine, [["Bob", plays(b, react).find((o) => o.minion === "W")!.id]]);
    const bw = walkUntil(engine, (d) => !!handDone(d));
    expect(toolsIn(bw, react, "b1").filter((t) => t.startsWith("votes:"))).toEqual(["votes:W:+1"]);
  });

  it("NEGATIVE: a polling card is never offered outside a referendum, and a plain window has no votes tool", () => {
    const state = setup();
    state.handPlay!.cards["Hand Plain"] = def("Hand Plain", ["Action Modifier"], [{}]);
    state.seats[0]!.hand.push({ id: "h2", name: "Hand Plain" });
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const dp = walkUntil(engine, (d) => plays(d, "Hand Plain").length > 0);
    expect(plays(dp, mod)).toEqual([]);
    runTrace(engine, [["Alice", "play:Hand Plain:basic:V1:h2"]]);
    const w = walkUntil(engine, (d) => !!handDone(d));
    expect(toolsIn(w, "Hand Plain", "h2").some((t) => t.startsWith("votes:"))).toBe(false);
    const seen = walkAction(engine, state);
    expect(seen.flatMap((d) => [...plays(d, mod), ...plays(d, react)])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Gap 2: other than the acting minion
// ---------------------------------------------------------------------------

describe("gap 2: a modifier played by a vampire other than the acting minion", () => {
  const card = "Hand Other Vampire";
  const setup = (timing: "byOther" | "byOtherUnlocked", v2Locked: boolean): GameState => {
    const state = handGame(def(card, ["Action Modifier"], [{}], { timing: [timing] }));
    state.seats[0]!.minions.push(makeMinion("V2", "Alice", { locked: v2Locked }));
    state.seats[0]!.minions.push(makeAlly("A1", "Alice", 2));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    return state;
  };
  const offerFor = (state: GameState): string[] => {
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const seen = walkAction(engine, state);
    return [...new Set(seen.flatMap((d) => offeredTo(d, card)))].sort();
  };

  it("byOther: a second ready vampire of the acting seat is offered it, the actor and an ally are not", () => {
    expect(offerFor(setup("byOther", false))).toEqual(["V2/basic"]);
    // "Ready" is out of torpor, so a locked one qualifies.
    expect(offerFor(setup("byOther", true))).toEqual(["V2/basic"]);
  });

  it("byOtherUnlocked: NEGATIVE, never to a locked vampire", () => {
    expect(offerFor(setup("byOtherUnlocked", false))).toEqual(["V2/basic"]);
    expect(offerFor(setup("byOtherUnlocked", true))).toEqual([]);
  });

  it("per mode, as Mouthpiece prints it: the basic mode to the actor, the superior mode only to the others", () => {
    const shaped = "Hand Mouthpiece Shape";
    const state = handGame(
      def(shaped, ["Action Modifier"], [
        { disciplines: ["dom"] },
        { level: "superior", disciplines: ["dom"], timing: ["byOther"] },
      ]),
    );
    state.seats[0]!.minions[0]!.disciplines = { dom: "superior" };
    state.seats[0]!.minions.push(makeMinion("V2", "Alice", { disciplines: { dom: "superior" } }));
    state.seats[0]!.hand = [{ id: "h1", name: shaped }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const dp = walkUntil(engine, (d) => plays(d, shaped).length > 0);
    expect(offeredTo(dp, shaped)).toEqual(["V1/basic", "V2/superior"]);
  });

  it("an Action Modifier/Reaction's modifier half obeys it too (Touch of Clarity's shape)", () => {
    const mor = "Hand Other MoR";
    // "Usable by a ready unlocked vampire other than the acting minion."
    const state = handGame(def(mor, ["Action Modifier", "Reaction"], [{}], { timing: ["byOtherUnlocked"] }));
    state.seats[0]!.minions.push(makeMinion("V2", "Alice"));
    state.seats[0]!.hand = [{ id: "h1", name: mor }];
    state.seats[1]!.hand = [{ id: "b1", name: mor }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const seen = walkAction(engine, state);
    const alice = [...new Set(seen.filter((d) => d.seat === "Alice").flatMap((d) => offeredTo(d, mor)))];
    const bob = [...new Set(seen.filter((d) => d.seat === "Bob").flatMap((d) => offeredTo(d, mor)))].sort();
    // As a modifier: V2, never the acting V1.
    expect(alice).toEqual(["V2/basic"]);
    // As a reaction: Bob's unlocked minions, as before.
    expect(bob).toEqual(["M/basic", "W/basic"]);
  });

  it("no built Action Modifier/Reaction carries either rule, so widening the gate changed no built card", () => {
    const rules = ["byOtherVampire", "byOtherUnlockedVampire"] as const;
    const carriers = [...cardSpecs, ...cryptSpecs].filter(
      (s) =>
        s.cardType === "modifierOrReaction" &&
        (rules.some((r) => s.usable.includes(r)) || s.modes.some((m) => rules.some((r) => m.usable?.includes(r)))),
    );
    expect(carriers.map((s) => s.name)).toEqual([]);
    // The count means something: built Action Modifiers do carry them.
    const modifiers = cardSpecs.filter(
      (s) =>
        s.cardType === "actionModifier" &&
        (rules.some((r) => s.usable.includes(r)) || s.modes.some((m) => rules.some((r) => m.usable?.includes(r)))),
    );
    expect(modifiers.length).toBeGreaterThan(0);
  });

  it("refuses the ones the rules here can't check", () => {
    expect(why("Mask of a Thousand Faces")).toMatch(/^its timing can't be read yet: "Only usable by a ready, unlocked vampire other than the acting minion who is capable/);
    expect(why("Make an Example")).toMatch(/^its timing can't be read yet: "Only usable by a non-acting Guruhi/);
    // Shroud Mastery was the third until §9.6 read both its lines: "other
    // than the acting wraith" (pattern A) and the recruit-or-employ timing
    // (pattern B, 0.12.40).
    expect(why("Shroud Mastery")).toBe("ADMITTED");
  });
});

// ---------------------------------------------------------------------------
// Gap 3: Bleed any Methuselah
// ---------------------------------------------------------------------------

describe("gap 3: a bleed aimed at someone other than the prey", () => {
  const anyBleed = "Hand Any Bleed";
  const nearBleed = "Hand Near Bleed";
  const preyBleed = "Hand Prey Bleed";
  const setup = (...extra: Array<(s: GameState) => void>): GameState => {
    const state = handGame(
      def(anyBleed, ["Action"], [{ directed: true, bleed: true, bleedAt: "any" }]),
      def(nearBleed, ["Action"], [{ directed: true, bleed: true, bleedAt: "predatorOrPrey" }]),
      def(preyBleed, ["Action"], [{ directed: true, bleed: true }]),
    );
    state.seats[0]!.hand = [
      { id: "h1", name: anyBleed },
      { id: "h2", name: nearBleed },
      { id: "h3", name: preyBleed },
    ];
    for (const f of extra) f(state);
    return state;
  };
  const targets = (dp: DecisionPoint | null, card: string): string[] =>
    plays(dp, card)
      .map((o) => o.params.seat ?? "(prey)")
      .sort();

  it("any Methuselah: one bleed per other standing seat; the basic bleed only the prey", () => {
    const engine = engineFor(setup(addDave));
    const dp = engine.decision();
    expect(targets(dp, anyBleed)).toEqual(["Bob", "Carol", "Dave"]);
    expect(targets(dp, preyBleed)).toEqual(["(prey)"]);
  });

  it("predator or prey: exactly those two, and nobody else", () => {
    // Alice → Bob → Carol → Dave: Bob is her prey, Dave her predator.
    const engine = engineFor(setup(addDave));
    expect(targets(engine.decision(), nearBleed)).toEqual(["Bob", "Dave"]);
  });

  it("predator or prey at a two-seat table, where they are the same seat: one option", () => {
    const engine = engineFor(
      setup((s) => {
        s.seats[2]!.ousted = true;
        s.seats[2]!.minions = [];
      }),
    );
    expect(targets(engine.decision(), nearBleed)).toEqual(["Bob"]);
    expect(targets(engine.decision(), anyBleed)).toEqual(["Bob"]);
  });

  it("the chosen seat is the only one offered a block, and the one whose pool burns", () => {
    const state = setup(addDave);
    const engine = engineFor(state);
    const dp = engine.decision()!;
    const carol = plays(dp, anyBleed).find((o) => o.params.seat === "Carol")!;
    runTrace(engine, [["Alice", carol.id]]);
    const seen = walkAction(engine, state);
    const blockers = new Set(seen.filter((d) => d.options.some((o) => o.id.startsWith("block:"))).map((d) => d.seat));
    expect([...blockers]).toEqual(["Carol"]);
    expect(state.seats.map((s) => s.pool)).toEqual([10, 10, 9, 10]);
    expect(resolvedAs(state)).toEqual([true]);
  });

  it("reads the phrasings from real cards", () => {
    const modes = (name: string): HandMode[] => {
      const v = handCardDef(catalogCard(name));
      if (!("def" in v)) throw new Error(`${name} refused: ${v.refused}`);
      return v.def.modes;
    };
    // Kindred Spirits ("any", both modes) was read here until Bundle F
    // wave F2a built it as a real card; Cat Burglary's superior below is
    // now the last unbuilt "Bleed any Methuselah".
    expect(modes("Night Moves").map((m) => m.bleedAt)).toEqual(["predatorOrPrey", "predatorOrPrey"]);
    // Cat Burglary: the basic line bleeds the prey, the superior any seat.
    expect(modes("Cat Burglary").map((m) => m.bleedAt)).toEqual([undefined, "any"]);
  });
});

// ---------------------------------------------------------------------------
// Starting stealth (p. 24)
// ---------------------------------------------------------------------------

describe("starting stealth comes from the printed line (p. 24, owner answer 2)", () => {
  const stealthOf = (mode: Partial<HandMode>, play: string): number => {
    const card = "Hand Stealth Action";
    const state = handGame(def(card, ["Action"], [mode]));
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `play:${card}:basic:V1:${play}h1`]]);
    walkUntil(engine, () => !!actionFrame(state));
    return currentStealth(state, actionFrame(state)!.actionId);
  };

  it("an undirected action: 0 unless printed, else what it prints", () => {
    expect(stealthOf({}, "")).toBe(0);
    expect(stealthOf({ stealth: 2 }, "")).toBe(2);
  });

  it("a directed action: 0 unless printed, else what it prints", () => {
    expect(stealthOf({ directed: true }, "Bob:")).toBe(0);
    expect(stealthOf({ directed: true, stealth: 1 }, "Bob:")).toBe(1);
  });

  it("reads '+N stealth action', 'at +N stealth' and 'As above, but … +N stealth' from real cards", () => {
    const stealth = (name: string): Array<number | undefined> => {
      const v = handCardDef(catalogCard(name));
      if (!("def" in v)) throw new Error(`${name} refused: ${v.refused}`);
      return v.def.modes.map((m) => m.stealth);
    };
    // "+1 stealth action." for the whole card.
    expect(stealth("Black Hand Ritual")).toEqual([1]);
    // "Ⓓ Bleed your predator or prey at +3 stealth." / "…at +6 stealth."
    expect(stealth("Night Moves")).toEqual([3, 6]);
    // "[DEM] As above, with +1 stealth."
    expect(stealth("Passion")).toEqual([undefined, 1]);
    // "[VAL] As [val] above, and this action is at +1 stealth." Shadow of
    // Taint printed the only admitted copy of this shape until 0.12.36
    // refused it for its effect (moving a card between minions), so its
    // lines are read here with that effect swapped for one a tool applies.
    const taint = catalogCard("Shadow of Taint");
    const v = handCardDef({
      ...taint,
      text: taint.text.replace(/Move a card played by[^.]*\./, "Gain 1 pool.").replace(/, or move[^.]*\.[^.]*\./, "."),
    });
    if (!("def" in v)) throw new Error(`doctored Shadow of Taint refused: ${v.refused}`);
    expect(v.def.modes.map((m) => m.stealth)).toEqual([undefined, undefined, 1]);
    // NEGATIVE: the printed card itself is refused, for its effect.
    expect(handCardDef(taint)).toHaveProperty("refused");
  });

  it("NEGATIVE: a stealth that depends on the board is refused, with the sentence", () => {
    expect(why("Bloodwork")).toBe(
      `its starting stealth depends on the board: "If the Methuselah you are bleeding controls a ready Sabbat vampire, this action is at +1 stealth"`,
    );
  });
});

// ---------------------------------------------------------------------------
// Owner answer 5: a restriction on an opponent a block bar enforces
// ---------------------------------------------------------------------------

describe("Deed the Heart's Desire's restrictions, enforced through the block bars", () => {
  const card = "Hand Deed";
  const react = "Hand Bob Reaction";
  const setup = (): GameState => {
    const state = handGame(
      // "Only usable as the action is announced. [qui] Choose a younger
      // vampire. The chosen vampire cannot block this action. [QUI] As
      // above, and the chosen vampire cannot play reaction cards during
      // this action."
      def(card, ["Action Modifier"], [
        { restrictions: ["chosenYoungerCannotBlock"] },
        { level: "superior", disciplines: [], restrictions: ["chosenYoungerCannotBlock", "chosenNoReactions"] },
      ], { timing: ["asAnnounced"] }),
      def(react, ["Reaction"], [{}]),
    );
    state.seats[0]!.minions[0]!.capacity = 8;
    state.seats[1]!.minions[0]!.capacity = 4; // W, younger than V1
    state.seats[1]!.minions[1]!.capacity = 9; // M, older
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    state.seats[1]!.hand = [{ id: "b1", name: react }];
    return state;
  };

  it("offers only younger vampires to choose", () => {
    const engine = engineFor(setup());
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const dp = walkUntil(engine, (d) => plays(d, card).length > 0);
    const chosen = [...new Set(plays(dp, card).map((o) => o.params.target))].sort();
    // W (4) and N (5) are younger than V1 (8); M (9) is not, nor is V1.
    expect(chosen).toEqual(["N", "W"]);
  });

  it("the chosen vampire is never offered a block; the other is", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const dp = walkUntil(engine, (d) => plays(d, card).length > 0);
    const basicOnW = plays(dp, card).find((o) => o.params.target === "W" && !o.id.includes(":superior:"))!;
    runTrace(engine, [["Alice", basicOnW.id]]);
    const seen = walkAction(engine, state);
    const blocks = new Set(seen.flatMap((d) => d.options.filter((o) => o.id.startsWith("block:")).map((o) => o.id)));
    expect(blocks.has("block:W")).toBe(false);
    expect(blocks.has("block:M")).toBe(true);
    // The basic mode leaves W's reactions alone.
    const reactors = new Set(seen.flatMap((d) => offeredTo(d, react)));
    expect(reactors.has("W/basic")).toBe(true);
  });

  it("superior: the chosen vampire can't play reaction cards either", () => {
    const state = setup();
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const dp = walkUntil(engine, (d) => plays(d, card).length > 0);
    const supOnW = plays(dp, card).find((o) => o.params.target === "W" && o.mode === "superior")!;
    runTrace(engine, [["Alice", supOnW.id]]);
    const seen = walkAction(engine, state);
    const reactors = new Set(seen.flatMap((d) => offeredTo(d, react)));
    expect(reactors.has("W/basic")).toBe(false);
    expect(reactors.has("M/basic")).toBe(true);
  });

  it("reads both restrictions from the real card", () => {
    const v = handCardDef(catalogCard("Deed the Heart's Desire"));
    if (!("def" in v)) throw new Error(`refused: ${v.refused}`);
    expect(v.def.modes.map((m) => m.restrictions)).toEqual([
      ["chosenYoungerCannotBlock"],
      ["chosenYoungerCannotBlock", "chosenNoReactions"],
    ]);
  });

  it("NEGATIVE: a restriction no bar enforces, or a loosening, is refused with the sentence", () => {
    // Blind Spot was dealt from 0.13.10 (hand-play-blind-spot.test.ts), and
    // has been built since. Confusion of the Eye was the example until Bundle
    // I built it.
    expect(why("Warding the Beast")).toBe(
      `it restricts an opponent in a way no block bar enforces yet: "Vampires cannot cast votes or ballots in favor of the blood hunt unless they are Baali, Tremere or Tremere antitribu."`,
    );
    expect(why("Mouthpiece")).toBe(
      `it loosens a rule in a way the engine can't apply to a hand card yet: "The acting minion can play cards requiring basic Dominate [dom] as a vampire until the end of this action."`,
    );
    expect(why("Shell Game")).toMatch(/^it loosens a rule .*even if stealth is not yet needed/);
  });
});

// ---------------------------------------------------------------------------
// The text shapes the survey found wrong
// ---------------------------------------------------------------------------

describe("the §9.4 text shapes, refused or split with a reason", () => {
  it("refuses each new category, naming why", () => {
    expect(why("Guardian Vigil")).toBe("a card played with more than one Discipline at once can't be read yet");
    expect(why("Predator's Communion")).toBe("reflex cards can't be played by hand yet");
    expect(why("Masca")).toBe("a card whose icon isn't a Discipline can't be read yet");
    expect(why("Into the Fire")).toBe("sect changes are out of scope");
    expect(why("Out of the Frying Pan")).toBe("sect changes are out of scope");
    expect(why("Bujo")).toBe("a political action is played as a plain action by hand, so its kind can't be kept yet");
    expect(why("Anonymous Freight")).toBe("an equip action is played as a plain action by hand, so its kind can't be kept yet");
    expect(why("Ghost-Eater")).toBe("a hunt action is played as a plain action by hand, so its kind can't be kept yet");
    expect(why("Abactor")).toBe("a hunt action is played as a plain action by hand, so its kind can't be kept yet");
    expect(why("Muricia's Call")).toBe(
      "an employ retainer action is played as a plain action by hand, so its kind can't be kept yet",
    );
    expect(why("The Eldest Are Kholo")).toBe("a line played one way only can't be read without its Disciplines");
    // The mid-line Ⓓ inside an action a master grants: it stays in play.
    expect(why("Nosferatu Hosting")).toBe("cards that stay in play can't be played by hand yet");
  });

  // The target decides, not the Ⓓ, for both halves (§9.9), so what differs is
  // only whom it's aimed at.
  it("reads Black Hand Ritual's 'or Ⓓ' as one way to play, aimed either way", () => {
    const v = handCardDef(catalogCard("Black Hand Ritual"));
    if (!("def" in v)) throw new Error(`refused: ${v.refused}`);
    expect(v.def.modes.map((m) => [m.directed, m.aim])).toEqual([[false, "either"]]);
  });
});

// ---------------------------------------------------------------------------
// Owner answer 1: the actor leaves play before its action resolves
// ---------------------------------------------------------------------------

describe("an action whose actor has left play by resolution FAILS (owner ruling, December 6, 2026)", () => {
  const burner = "Hand Burner";
  /** Alice's ally A1 bleeds Bob; Bob's hand reaction can take A1's life. */
  const setup = (life: number, action: "built" | "hand"): { state: GameState; engine: VtesEngine } => {
    const handBleed = "Hand Ally Bleed";
    const state = handGame(
      def(burner, ["Reaction"], [{}]),
      def(handBleed, ["Action"], [{ directed: true, bleed: true }], { poolCost: 1 }),
    );
    state.seats[0]!.minions = [makeAlly("A1", "Alice", life)];
    state.seats[0]!.hand = [{ id: "h1", name: handBleed }];
    state.seats[1]!.hand = [{ id: "b1", name: burner }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", action === "built" ? "bleed:A1" : `play:${handBleed}:basic:A1:h1`]]);
    const dp = walkUntil(engine, (d) => plays(d, burner).length > 0);
    runTrace(engine, [["Bob", plays(dp, burner).find((o) => o.minion === "W")!.id]]);
    walkUntil(engine, (d) => !!handDone(d));
    return { state, engine };
  };

  for (const action of ["built", "hand"] as const) {
    it(`a ${action} bleed whose ally is burned before resolution: no pool bled, no Edge, recorded unsuccessful`, () => {
      const { state, engine } = setup(1, action);
      runTrace(engine, [["Bob", `choice:${burner}:b1:hand:blood:A1:-1`]]);
      expect(state.seats[0]!.minions.some((m) => m.id === "A1")).toBe(false);
      runTrace(engine, [["Bob", `choice:${burner}:b1:hand:done`]]);
      let aliceWindow = false;
      walkUntil(engine, (d) => {
        if (d.options.some((o) => o.id.startsWith("choice:Hand Ally Bleed:"))) aliceWindow = true;
        return !actionFrame(state);
      });
      expect(resolvedAs(state)).toEqual([false]);
      expect(state.seats[1]!.pool).toBe(10);
      expect(state.eventLog.some((e) => e.type === "EdgeTaken")).toBe(false);
      // p. 27: the cost is paid only on success, so the hand bleed's pool
      // cost was never paid, and nothing is taken now.
      expect(state.seats[0]!.pool).toBe(10);
      // No hand window opens for the failed hand action: it has no effect.
      expect(aliceWindow).toBe(false);
    });
  }

  for (const action of ["built", "hand"] as const) {
    it(`NEGATIVE: a ${action} bleed whose ally loses life but stays in play still bleeds`, () => {
      const { state, engine } = setup(2, action);
      runTrace(engine, [
        ["Bob", `choice:${burner}:b1:hand:blood:A1:-1`],
        ["Bob", `choice:${burner}:b1:hand:done`],
      ]);
      let aliceWindow = false;
      walkUntil(engine, (d) => {
        if (d.options.some((o) => o.id.startsWith("choice:Hand Ally Bleed:"))) aliceWindow = true;
        return !actionFrame(state);
      });
      expect(resolvedAs(state)).toEqual([true]);
      expect(state.seats[1]!.pool).toBe(9);
      // The hand bleed's own window opened (before the burn), and its pool
      // cost was paid on success.
      expect(aliceWindow).toBe(action === "hand");
      expect(state.seats[0]!.pool).toBe(action === "hand" ? 9 : 10);
    });
  }

  it("NEGATIVE: the torpor fizzle [ANK 20220218] is unchanged: its actor is still in play, and it succeeds", () => {
    const state = threeSeatGame();
    const v1 = state.seats[0]!.minions[0]!;
    Object.assign(v1, { clan: "Tremere antitribu", inTorpor: true, blood: 1 });
    state.seats[0]!.hand = [{ id: "r1", name: "Recure of the Homeland" }];
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [["Alice", "play:Recure of the Homeland:"]]);
    walkUntil(engine, () => !!actionFrame(state));
    v1.inTorpor = false;
    walkUntil(engine, () => !actionFrame(state));
    expect(state.eventLog.some((e) => e.type === "LeftTorpor")).toBe(false);
    expect(resolvedAs(state)).toEqual([true]);
  });
});
