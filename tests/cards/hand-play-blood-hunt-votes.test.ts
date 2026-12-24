/**
 * Any card tables, §14.17.20 (docs/hand-play-design.md, built 0.13.77): the
 * votes three dealt vampires print for blood hunt referendums.
 *
 * - Styles Margs (G5): "Blood hunt referendums called on Styles get +2 votes
 *   in favor of the referendum." Nobody casts them (`unownedVotesIn`).
 * - Ilyana Ravidovich (G3): "You get 2 additional votes in any referendum to
 *   call a blood hunt on Ilyana." Her CONTROLLER's votes (owner, 2026-12-22),
 *   so she may be in torpor or barred from voting.
 * - Karsh (G3 ADV): "He gets +3 votes in blood hunt referendums." His own
 *   votes, so he must be ready (Jason Newberry's `voteBonus`).
 *
 * The results come from a REAL diablerie (p. 34–35): Alice's V1 diablerizes
 * Bob's torpid W. The rest reads the engine's own polling options.
 */
import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogCard, CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { GameState, HandVampireDef, LegalOption, MinionState, ReferendumFrame } from "../../src/engine/index.ts";
import { VtesEngine, findMinion, pollingOptionsFor, unownedVotesIn, viewFor, votesNotCast } from "../../src/engine/index.ts";
import { handVampireDef } from "../../src/ui/handcards.ts";
import { phaseTipFor } from "../../src/ui/phasetips.ts";
import { stageWindowFor } from "../../src/ui/stagewindow.ts";
import { makeMinion, registryWithout, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const card = (name: string): CatalogCard => {
  const c = catalog.cards.find((x) => x.name === name);
  if (!c) throw new Error(`no ${name} in the catalogue`);
  return c;
};
const dealt = (c: CatalogCard): HandVampireDef => {
  const v = handVampireDef(c);
  if (!("def" in v)) throw new Error(`${c.name} refused: ${v.refused}`);
  return v.def;
};
/** `name` with its ability replaced, its sect clause kept. */
const withAbility = (name: string, ability: string): CatalogCard => {
  const c = card(name);
  return { ...c, text: `${c.text.slice(0, c.text.indexOf(":") + 1)} ${ability}`.trim() };
};

const STYLES = "Styles Margs (G5)";
const ILYANA = "Ilyana Ravidovich (G3)";
const KARSH = "Karsh (G3 ADV)";
// Ilyana is built since Bundle H's wave H5, and is still dealt by hand here.
const BASE = registryWithout(ILYANA);
const STYLES_TEXT = "Blood hunt referendums called on Styles get +2 votes in favor of the referendum.";
const ILYANA_TEXT = "You get 2 additional votes in any referendum to call a blood hunt on Ilyana.";
const KARSH_TEXT = "He gets +3 votes in blood hunt referendums.";

/** `name` dealt as `seatId`'s minion `id`, with the crypt entry its handler
 *  puts on it. `bare`: the control, the same vampire without its votes. */
function dealAs(state: GameState, name: string, seatId: string, id: string, over: Partial<MinionState> = {}, bare = false): void {
  const def = dealt(card(name));
  if (bare) delete def.bloodHuntVotes;
  state.handPlay = { cards: {}, vampires: { ...(state.handPlay?.vampires ?? {}), [String(def.id)]: def } };
  const entry = registryFor(state, BASE)[def.name]!.cryptEntry!();
  const s = state.seats.find((x) => x.id === seatId)!;
  const i = s.minions.findIndex((m) => m.id === id);
  if (i < 0) throw new Error(`no ${id} at ${seatId}`);
  s.minions[i] = makeMinion(id, seatId, {
    name: def.name,
    clan: def.clan,
    capacity: def.capacity,
    blood: 4,
    ...over,
    attached: [
      { card: { id, name: def.name }, controller: seatId, owner: seatId, locked: false, usedThisPhase: false, statics: entry.statics, tags: entry.tags },
    ],
  });
}

/** A referendum in its polling step, pushed on the stack. */
function poll(state: GameState, target: string | null, variant: "bloodHunt" | "political" = "bloodHunt"): ReferendumFrame {
  const rf = {
    kind: "referendum",
    actionId: "r1",
    variant,
    caller: "Alice",
    callingMinion: null,
    cardName: variant === "bloodHunt" ? "" : "Anarchist Uprising",
    bloodHuntTarget: target,
    step: "polling",
    terms: {},
    votes: [],
    usedSources: [],
    voteGrants: {},
    cycle: { order: ["Alice", "Bob", "Carol"], cursor: 0, passes: 0 },
  } as unknown as ReferendumFrame;
  state.frames.push(rf);
  return rf;
}
type Vote = Extract<LegalOption, { kind: "castVote" }>;
const votes = (state: GameState, rf: ReferendumFrame, seat: string): Vote[] =>
  pollingOptionsFor(state, rf, seat, () => false).filter((o): o is Vote => o.kind === "castVote");
const voteIds = (state: GameState, rf: ReferendumFrame, seat: string): string[] => votes(state, rf, seat).map((o) => `${o.id}=${o.count}`);

/** Alice's V1, dealt as `name`, diablerizes W; each seat casts the votes
 *  named in `cast` when it's offered them, and passes everything else. */
function hunt(name: string, cast: string[] = [], opts: { bare?: boolean; setUp?: (s: GameState) => void } = {}) {
  const state = threeSeatGame();
  dealAs(state, name, "Alice", "V1", {}, opts.bare);
  Object.assign(findMinion(state, "W")!, { inTorpor: true, blood: 1, capacity: 3 });
  opts.setUp?.(state);
  const engine = new VtesEngine(state, registryFor(state, BASE));
  const offered: string[] = [];
  const decided: unknown[] = [];
  engine.choose("diablerize:V1:W");
  for (let i = 0; i < 80 && !state.frames.every((f) => f.kind === "turn"); i++) {
    const dp = engine.decision();
    if (!dp) break;
    for (const o of dp.options) if (o.kind === "castVote") offered.push(`${dp.seat} ${o.id}`);
    const rf = state.frames.find((f): f is ReferendumFrame => f.kind === "referendum");
    if (rf && rf.step === "polling") decided.push(engine.referendumDecided(rf));
    const pick =
      dp.options.find((o) => cast.includes(o.id)) ??
      dp.options.find((o) => o.id === "pass") ??
      dp.options.find((o) => o.id === "end") ??
      dp.options.find((o) => o.id.startsWith("choice:"));
    if (!pick) throw new Error(`stuck at ${dp.window}: ${dp.options.map((o) => o.id).join(", ")}`);
    engine.choose(pick.id);
  }
  const result = state.eventLog.find((e) => e.type === "ReferendumResolved");
  if (result?.type !== "ReferendumResolved") throw new Error("no blood hunt was resolved");
  return {
    result: { passed: result.passed, for: result.votesFor, against: result.votesAgainst },
    burned: findMinion(state, "V1") === null || findMinion(state, "V1") === undefined,
    offered,
    decided,
  };
}
/** Give Bob's M a title, so he has votes. */
const prince = (state: GameState): void => void Object.assign(findMinion(state, "M")!, { title: "prince" });

// ---------------------------------------------------------------------------
// The reader
// ---------------------------------------------------------------------------

describe("each sentence is read into its static (§14.17.20)", () => {
  it.each([
    [STYLES, STYLES_TEXT, { inFavor: 2 }, { ownBloodHuntVotesFor: 2 }],
    [ILYANA, ILYANA_TEXT, { controller: 2 }, { ownBloodHuntControllerVotes: 2 }],
    [KARSH, KARSH_TEXT, { own: 3 }, { voteBonus: { amount: 3, variant: "bloodHunt" } }],
  ])("%s", (name, sentence, onDef, onEntry) => {
    expect(card(name).text).toContain(sentence);
    const def = dealt(card(name));
    expect(def.bloodHuntVotes).toEqual(onDef);
    expect(def.ability ?? "").not.toContain("blood hunt referendum");
    expect(def.ability ?? "").not.toContain(sentence);
    const state = threeSeatGame();
    state.handPlay = { cards: {}, vampires: { [String(def.id)]: def } };
    expect(registryFor(state, BASE)[def.name]!.cryptEntry!().statics).toMatchObject(onEntry);
  });

  it("only that sentence leaves the ability: Styles has none, Ilyana and Karsh keep the rest", () => {
    expect(dealt(card(STYLES)).ability).toBeUndefined();
    expect(dealt(card(ILYANA)).ability).toBe("Once each action, Ilyana may burn 1 blood to get +1 intercept.");
    expect(dealt(card(KARSH)).ability).toBe(
      "Karsh can play cards named /Blood Hunt/ from your hand or ash heap as a prince. He cannot block infernal vampires.",
    );
  });

  it.each([
    [STYLES, "Blood hunt referendums called on Styles get +2 votes against the referendum."],
    [STYLES, "Blood hunt referendums get +2 votes in favor of the referendum."],
    [STYLES, "Blood hunt referendums called on Ilyana get +2 votes in favor of the referendum."],
    [ILYANA, "You get 2 additional votes in any referendum."],
    [ILYANA, "You get 2 additional votes in any referendum to call a blood hunt on Styles."],
    [ILYANA, "Ilyana gets 2 additional votes in any referendum to call a blood hunt on Ilyana."],
    [KARSH, "He gets +3 votes in referendums."],
    [KARSH, "He gets +3 votes against blood hunt referendums."],
  ])("NEGATIVE: %s with \"%s\" gets no static", (name, ability) => {
    const v = handVampireDef(withAbility(name, ability));
    if ("def" in v) expect(v.def.bloodHuntVotes).toBeUndefined();
  });

  it("Lithrac stays refused, for his other sentence", () => {
    const v = handVampireDef(card("Lithrac (G2)"));
    expect("refused" in v).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Styles: votes nobody casts
// ---------------------------------------------------------------------------

describe("Styles Margs: the referendum on him starts at 2 for", () => {
  it("passes when nobody votes, and burns him", () => {
    const r = hunt(STYLES);
    expect(r.result).toEqual({ passed: true, for: 2, against: 0 });
    expect(r.burned).toBe(true);
  });

  it("CONTROL: without the static it ties at 0 and fails", () => {
    const r = hunt(STYLES, [], { bare: true });
    expect(r.result).toEqual({ passed: false, for: 0, against: 0 });
    expect(r.burned).toBe(false);
  });

  it("2 votes against tie, and a tie fails (p. 28)", () => {
    const r = hunt(STYLES, ["vote:M:against"], { setUp: prince });
    expect(r.result).toEqual({ passed: false, for: 2, against: 2 });
    expect(r.burned).toBe(false);
  });

  it("the settled test counts them: with no votes left at the table it's a pass from the start", () => {
    const empty = (s: GameState): void => s.seats.forEach((x) => (x.hand = []));
    expect(hunt(STYLES, [], { setUp: empty }).decided[0]).toBe("pass");
    // CONTROL: 0 to 0 with nothing left is a fail.
    expect(hunt(STYLES, [], { setUp: empty, bare: true }).decided[0]).toBe("fail");
  });

  it("NEGATIVE: nothing in a blood hunt on another vampire, or a political action's referendum", () => {
    const state = threeSeatGame();
    dealAs(state, STYLES, "Alice", "V1");
    expect(unownedVotesIn(state, poll(state, "V1"))).toEqual({ for: 2, against: 0 });
    expect(unownedVotesIn(state, poll(state, "M"))).toEqual({ for: 0, against: 0 });
    expect(unownedVotesIn(state, poll(state, null, "political"))).toEqual({ for: 0, against: 0 });
  });

  it("no seat is offered them to cast", () => {
    const state = threeSeatGame();
    dealAs(state, STYLES, "Alice", "V1");
    const rf = poll(state, "V1");
    for (const s of ["Alice", "Bob", "Carol"]) expect(votes(state, rf, s)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Ilyana: her controller's votes
// ---------------------------------------------------------------------------

const BOTH_WAYS = ["vote:hunted:V1:for=2", "vote:hunted:V1:against=2"];

describe("Ilyana Ravidovich: 2 votes for her controller", () => {
  it("offers Alice 2 for or 2 against, and no other seat anything", () => {
    const state = threeSeatGame();
    dealAs(state, ILYANA, "Alice", "V1");
    const rf = poll(state, "V1");
    expect(voteIds(state, rf, "Alice")).toEqual(BOTH_WAYS);
    expect(voteIds(state, rf, "Bob")).toEqual([]);
    expect(voteIds(state, rf, "Carol")).toEqual([]);
    // They're Alice's votes, not Ilyana's.
    for (const o of votes(state, rf, "Alice")) expect(o.minion).toBeUndefined();
  });

  it("casts them once, in a real blood hunt", () => {
    const against = hunt(ILYANA, ["vote:hunted:V1:against"]);
    expect(against.result).toEqual({ passed: false, for: 0, against: 2 });
    const inFavor = hunt(ILYANA, ["vote:hunted:V1:for"]);
    expect(inFavor.result).toEqual({ passed: true, for: 2, against: 0 });
    expect(inFavor.burned).toBe(true);
    // Not cast, they count for nobody; and only Alice is ever offered them.
    const none = hunt(ILYANA);
    expect(none.result).toEqual({ passed: false, for: 0, against: 0 });
    expect(none.offered).toContain("Alice vote:hunted:V1:for");
    expect(none.offered.filter((o) => !o.startsWith("Alice "))).toEqual([]);
  });

  it("CONTROL: without the static nobody is offered a vote", () => {
    expect(hunt(ILYANA, [], { bare: true }).offered).toEqual([]);
  });

  it("offers them in torpor, and while she's barred from voting", () => {
    const state = threeSeatGame();
    dealAs(state, ILYANA, "Alice", "V1", { inTorpor: true, title: "prince" });
    const rf = poll(state, "V1");
    expect(voteIds(state, rf, "Alice")).toEqual(BOTH_WAYS);
    Object.assign(findMinion(state, "V1")!, { inTorpor: false });
    rf.abstaining = ["V1"];
    expect(voteIds(state, rf, "Alice")).toEqual(BOTH_WAYS);
  });

  it("aren't part of her own group: her title votes may go the other way", () => {
    const state = threeSeatGame();
    dealAs(state, ILYANA, "Alice", "V1", { title: "prince" });
    const rf = poll(state, "V1");
    rf.votes.push({ seat: "Alice", source: "V1", minion: "V1", count: 2, inFavor: true });
    rf.usedSources.push("V1");
    expect(voteIds(state, rf, "Alice")).toEqual(BOTH_WAYS);
  });

  it("follow control of her", () => {
    const state = threeSeatGame();
    dealAs(state, ILYANA, "Bob", "M");
    const rf = poll(state, "M");
    expect(voteIds(state, rf, "Bob")).toEqual(["vote:hunted:M:for=2", "vote:hunted:M:against=2"]);
    expect(voteIds(state, rf, "Alice")).toEqual([]);
  });

  it("NEGATIVE: none in a blood hunt on another vampire, or a political action's referendum", () => {
    const state = threeSeatGame();
    dealAs(state, ILYANA, "Alice", "V1");
    expect(voteIds(state, poll(state, "M"), "Alice")).toEqual([]);
    expect(voteIds(state, poll(state, null, "political"), "Alice")).not.toContain("vote:hunted:V1:for=2");
  });

  it("count as votes still to come until they're cast", () => {
    const state = threeSeatGame();
    dealAs(state, ILYANA, "Alice", "V1");
    const rf = poll(state, "V1");
    expect(votesNotCast(state, rf, () => false)).toMatchObject({ for: 2, against: 2 });
    rf.usedSources.push("hunted:V1");
    expect(votesNotCast(state, rf, () => false)).toMatchObject({ for: 0, against: 0 });
  });

  it("a bot that controls her casts them against the blood hunt; the same bot votes for one on a rival's", () => {
    const pick = (seatId: string, id: string): string => {
      const state = threeSeatGame();
      dealAs(state, ILYANA, seatId, id);
      state.seats.forEach((s) => (s.hand = []));
      if (seatId === "Bob") Object.assign(findMinion(state, "V1")!, { title: "prince" });
      poll(state, id);
      const engine = new VtesEngine(state, registryFor(state, BASE));
      const dp = engine.decision()!;
      expect(dp.seat).toBe("Alice");
      return new HeuristicAgent({ seed: 4 }).decide(dp, dp.options, viewFor(state, "Alice"));
    };
    expect(pick("Alice", "V1")).toBe("vote:hunted:V1:against");
    expect(pick("Bob", "M")).toBe("vote:V1:for");
  });
});

// ---------------------------------------------------------------------------
// Karsh: his own votes
// ---------------------------------------------------------------------------

describe("Karsh (G3 ADV): +3 votes of his own in any blood hunt", () => {
  it("has 3 either way in a blood hunt on any vampire, himself included", () => {
    const state = threeSeatGame();
    dealAs(state, KARSH, "Alice", "V1");
    for (const target of ["V1", "M"]) {
      const rf = poll(state, target);
      expect(voteIds(state, rf, "Alice")).toEqual(["vote:V1:for=3", "vote:V1:against=3"]);
      for (const o of votes(state, rf, "Alice")) expect(o.minion).toBe("V1");
    }
  });

  it("casts them in a real blood hunt", () => {
    expect(hunt(KARSH, ["vote:V1:against"]).result).toEqual({ passed: false, for: 0, against: 3 });
  });

  it("adds them to a title's votes", () => {
    const state = threeSeatGame();
    dealAs(state, KARSH, "Alice", "V1", { title: "prince" });
    expect(voteIds(state, poll(state, "M"), "Alice")).toEqual(["vote:V1:for=5", "vote:V1:against=5"]);
  });

  it("NEGATIVE: none in torpor, in a political action's referendum, or without the static", () => {
    const state = threeSeatGame();
    dealAs(state, KARSH, "Alice", "V1");
    expect(voteIds(state, poll(state, null, "political"), "Alice").some((o) => o.startsWith("vote:V1:"))).toBe(false);
    Object.assign(findMinion(state, "V1")!, { inTorpor: true });
    expect(voteIds(state, poll(state, "M"), "Alice")).toEqual([]);
    const bare = threeSeatGame();
    dealAs(bare, KARSH, "Alice", "V1", {}, true);
    expect(voteIds(bare, poll(bare, "M"), "Alice")).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// What the players see
// ---------------------------------------------------------------------------

describe("the referendum window and the phase tip", () => {
  const seatRow = (state: GameState, seat: string) => {
    const win = stageWindowFor(state, null, "Alice", new Map());
    if (win?.kind !== "referendum") throw new Error("no referendum window");
    return { row: win.seats.find((s) => s.seat === seat)!, tally: win.tally };
  };

  it("names Ilyana on her controller's block, apart from her own votes", () => {
    const state = threeSeatGame();
    dealAs(state, ILYANA, "Alice", "V1", { title: "prince" });
    const rf = poll(state, "V1");
    expect(seatRow(state, "Alice").row.notCast).toEqual([
      { label: ILYANA, count: 2 },
      { label: `${ILYANA}'s ability`, count: 2 },
    ]);
    rf.votes.push({ seat: "Alice", source: "hunted:V1", count: 2, inFavor: false });
    rf.usedSources.push("hunted:V1");
    expect(seatRow(state, "Alice").row.against).toEqual([{ label: `${ILYANA}'s ability`, count: 2 }]);
  });

  it("shows Styles's 2 as votes nobody casts", () => {
    const state = threeSeatGame();
    dealAs(state, STYLES, "Alice", "V1");
    poll(state, "V1");
    expect(seatRow(state, "Alice").tally).toMatchObject({ for: 2, against: 0, unowned: { for: 2, against: 0 }, wouldPass: true });
  });

  it("names Vox Senis on its votes, not the engine's key", () => {
    const state = threeSeatGame();
    state.seats[2]!.permanents.push({
      card: { id: "vs", name: "Vox Senis" }, locked: false, usedThisPhase: false, statics: { votePerSeat: 1 }, tags: [],
    });
    poll(state, "V1");
    expect(seatRow(state, "Bob").row.notCast).toEqual([{ label: "Vox Senis", count: 1 }]);
  });

  it("the tip tells Ilyana's and Karsh's controllers that they have votes", () => {
    const tip = (name: string): string | undefined => {
      const state = threeSeatGame();
      dealAs(state, name, "Alice", "V1");
      poll(state, "V1");
      return phaseTipFor(state, null, "Alice", false)?.text;
    };
    expect(tip(ILYANA)).toContain(`You can vote with ${ILYANA}'s ability`);
    expect(tip(KARSH)).toContain("You can vote with your titled vampires");
    expect(tip(STYLES)).toContain("You have no votes on the table");
  });
});
