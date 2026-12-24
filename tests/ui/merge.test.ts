/**
 * The merge on the table (docs/anarchs-design.md §8.8): where a player finds
 * it, what it says before they choose it, and how a merged vampire looks
 * afterward. The rule itself is in `tests/engine/merge.test.ts`.
 *
 * The half that matters most is the negative one: a card that can't merge
 * mustn't say that it can, and an uncontrolled region that this player can't
 * see mustn't say who is in it.
 */
import { describe, expect, it } from "vitest";
import { redactFor, VtesEngine } from "../../src/engine/index.ts";
import type { GameEvent, GameState, HandVampireDef, LegalOption, MinionState } from "../../src/engine/index.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import { askFor } from "../../src/ui/bars.ts";
import { groupChoices } from "../../src/ui/choices.ts";
import { narrate } from "../../src/ui/narrate.ts";
import type { RenderInput } from "../../src/ui/render.ts";
import { actionsByTableCard, render } from "../../src/ui/render.ts";
import { RULE_SECTIONS } from "../../src/ui/rules.ts";
import { makeMinion, runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const BASE = "Jeremy MacNeil (G3)";
const ADV = "Jeremy MacNeil (G3 ADV)";

function jeremy(id: string, name: string, over: Partial<MinionState> = {}): MinionState {
  const text = testRegistry[name]?.cryptEntry?.();
  return makeMinion(id, "Alice", {
    name,
    clan: "Brujah",
    sect: name === ADV ? "independent" : "camarilla",
    capacity: name === ADV ? 8 : 7,
    blood: 0,
    owner: "Alice",
    attached: text
      ? [{ card: { id, name }, controller: "Alice", owner: "Alice", locked: false, usedThisPhase: false, statics: text.statics, tags: text.tags }]
      : [],
    ...over,
  });
}

/** Alice's influence phase: the base card is in play as "a", and the
 *  advanced card is uncontrolled as "b". */
function table(tweak: (s: GameState) => void = () => {}): { state: GameState; engine: VtesEngine } {
  const state = threeSeatGame();
  const tf = state.frames[0]!;
  if (tf.kind !== "turn") throw new Error("fixture");
  Object.assign(tf, { phase: "influence", transfersLeft: 4, turnNumber: 5 });
  const alice = state.seats[0]!;
  alice.minions.push(jeremy("a", BASE, { blood: 5 }));
  alice.uncontrolled.push({ card: jeremy("b", ADV), counters: 0 });
  tweak(state);
  return { state, engine: new VtesEngine(state, testRegistry) };
}

function screen(state: GameState, engine: VtesEngine | null, over: Partial<RenderInput> = {}): string {
  return render({
    state,
    dp: engine?.decision() ?? null,
    eventFilter: "",
    canUndo: false,
    canRewind: true,
    omniscient: false,
    selectedCard: null,
    handOrder: [],
    settingsOpen: false,
    helpOpen: false,
    helpOpenSections: [],
    helpQuery: "",
    autoPass: {},
    aiSeats: {},
    thinking: false,
    waitingFor: null,
    notices: [],
    finished: null,
    aiDelayMs: 0,
    cardTextPx: 15,
    seatFaces: {},
    localSeat: null,
    ashOpen: null,
    canLeave: false,
    canChat: false,
    canModerate: false,
    moderation: null,
    chatColor: "#c9a227",
    chatSettingsOpen: false,
    emojiOpen: false,
    emojiCategory: "vtes",
    ...over,
  });
}

const optionsOn = (state: GameState, engine: VtesEngine, card: string): string[] =>
  (actionsByTableCard(engine.decision()!, state).get(card) ?? []).map((o: LegalOption) => o.id);

describe("before the merge", () => {
  it("the option is on both cards, and the uncontrolled card says that it merges", () => {
    const { state, engine } = table();
    expect(optionsOn(state, engine, "a")).toContain("inf:merge:b");
    expect(optionsOn(state, engine, "b")).toContain("inf:merge:b");
    const html = screen(state, engine);
    expect(html).toContain("merges: 4 transfers + 1 pool");
    expect(html).toContain("You control the base version of this vampire");
    expect(html).not.toContain(">already in play<");
  });

  it("says that a second copy of the same card is already in play, not that it merges", () => {
    const { state, engine } = table((s) => {
      s.seats[0]!.uncontrolled[0]!.card = jeremy("b", BASE);
    });
    expect(optionsOn(state, engine, "a")).toEqual([]);
    const html = screen(state, engine);
    expect(html).toContain(">already in play<");
    expect(html).not.toContain("merges: 4 transfers");
  });

  it("says neither about an unrelated vampire, or on a rival's screen", () => {
    const other = table((s) => {
      s.seats[0]!.uncontrolled[0]!.card = makeMinion("b", "Alice", { name: "Pug Jackson (G3)", blood: 0 });
    });
    const plain = screen(other.state, other.engine);
    expect(plain).not.toContain("merges: 4 transfers");
    expect(plain).not.toContain(">already in play<");

    const { state } = table();
    const bobs = screen(redactFor(state, "Bob"), null, { localSeat: "Bob" });
    expect(bobs).not.toContain("merges: 4 transfers");
    expect(bobs).not.toContain(">already in play<");
    expect(bobs).not.toContain("ADV)");
  });

  it("the choice names the price and what they become", () => {
    const { state, engine } = table();
    const dp = engine.decision()!;
    const group = groupChoices(state, dp, dp.options, "Alice").find((g) =>
      g.tiles.some((t) => t.option.id === "inf:merge:b"),
    )!;
    expect(group.label).toBe("Merge two versions of a vampire");
    const tile = group.tiles[0]!;
    expect(tile.title).toMatch(/^Merge Jeremy MacNeil/);
    expect(tile.detail).toBe("4 transfers and 1 pool · capacity 8 · Anarch · Baron of Los Angeles");
  });

  it("the bar still has a question when the merge is the only thing to do", () => {
    // King's Rising stops the counter transfers, and the crypt is empty.
    const { state, engine } = table((s) => {
      s.seats[0]!.permanents.push({
        card: { id: "kr", name: "King's Rising" },
        locked: false,
        usedThisPhase: false,
        statics: { barsUncontrolledTransfers: true },
        tags: [],
      });
    });
    const dp = engine.decision()!;
    expect(dp.options.map((o) => o.id)).toEqual(["pass", "inf:merge:b"]);
    expect(askFor(state, dp).q).not.toBe("Finish your influence phase?");
  });

  it("a transfer plan warns that its counters burn in the merge, for that card only", () => {
    const { state, engine } = table((s) => {
      s.seats[0]!.uncontrolled.push({ card: makeMinion("c", "Alice", { name: "Pug Jackson (G3)", blood: 0 }), counters: 0 });
    });
    const dp = engine.decision()!;
    const plan = (step: string): string =>
      screen(state, engine, { transferPlan: { seq: dp.seq, seat: "Alice", steps: [step] } });
    expect(plan("inf:add:b")).toContain("are burned when it merges");
    const other = plan("inf:add:c");
    expect(other).toContain("Transfer plan");
    expect(other).not.toContain("are burned when it merges");
  });
});

describe("after the merge", () => {
  const merged = (): { state: GameState; engine: VtesEngine } => {
    const t = table();
    runTrace(t.engine, [["Alice", "inf:merge:b"]]);
    return t;
  };

  it("the vampire has a badge, and both cards are there to read, for every seat", () => {
    const { state } = merged();
    for (const seat of ["Alice", "Bob"]) {
      const html = screen(redactFor(state, seat), null, { localSeat: seat });
      expect(html).toContain('class="badge merged"');
      expect(html).toContain(`Merged: ${ADV} on ${BASE}`);
      for (const name of [BASE, ADV]) expect(html, `${name} zooms for ${seat}`).toContain(`data-name="${name}"`);
    }
    expect(screen(table().state, null)).not.toContain("Merged: ");
  });

  it("an action of the card that joined is on the one minion, whose ID it isn't", () => {
    const { state } = merged();
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("fixture");
    tf.phase = "minion";
    const engine = new VtesEngine(state, testRegistry);
    expect(engine.decision()!.options.map((o) => o.id)).toContain(`act:${ADV}:b:W`);
    expect(optionsOn(state, engine, "a")).toContain(`act:${ADV}:b:W`);
    expect(optionsOn(state, engine, "b")).toEqual([]);
  });

  it("the log says what happened, with both names", () => {
    const { state } = merged();
    const ev = state.eventLog.find((e: GameEvent) => e.type === "VampireMerged")!;
    expect(narrate(ev, state)?.text).toBe(`Alice merges ${BASE} and ${ADV} into one vampire.`);
  });
});

// docs/hand-play-merge-design.md §5
describe("a pair played by hand", () => {
  const HAND_BASE = "Ui Elder (G2)";
  const HAND_ADV = "Ui Elder (G2 ADV)";
  const hand = (name: string, extra: Partial<HandVampireDef> = {}): HandVampireDef => ({
    id: name === HAND_ADV ? 999012 : 999011,
    name,
    clan: "Brujah",
    capacity: 5,
    group: 2,
    disciplines: {},
    sect: "camarilla",
    title: null,
    text: "Camarilla.",
    ...extra,
  });
  const vampire = (id: string, name: string, over: Partial<MinionState> = {}): MinionState =>
    makeMinion(id, "Alice", {
      name,
      owner: "Alice",
      attached: [
        { card: { id, name }, controller: "Alice", owner: "Alice", locked: false, usedThisPhase: false, statics: {}, tags: [] },
      ],
      ...over,
    });
  function handTable(first: string, second: string, adv: Partial<HandVampireDef>): { state: GameState; engine: VtesEngine } {
    const { state } = table((s) => {
      const alice = s.seats[0]!;
      alice.minions[1] = vampire("a", first, { blood: 5 });
      alice.uncontrolled[0]!.card = vampire("b", second, { blood: 0 });
    });
    const defs = [hand(HAND_BASE), hand(HAND_ADV, adv)];
    state.handPlay = { cards: {}, vampires: Object.fromEntries(defs.map((d) => [String(d.id), d])) };
    return { state, engine: new VtesEngine(state, registryFor(state, testRegistry)) };
  }

  it("has the badge and the option on both cards, in both directions", () => {
    for (const [first, second, has] of [[HAND_BASE, HAND_ADV, "base"], [HAND_ADV, HAND_BASE, "advanced"]] as const) {
      const { state, engine } = handTable(first, second, { merged: { ability: "+1 bleed." } });
      for (const id of ["a", "b"]) expect(optionsOn(state, engine, id)).toContain("inf:merge:b");
      const html = screen(state, engine);
      expect(html).toContain("merges: 4 transfers + 1 pool");
      expect(html).toContain(`You control the ${has} version of this vampire`);
      expect(html).not.toContain(">already in play<");
    }
  });

  it("a refused merge has no option and no promise, and its tooltip says why", () => {
    for (const [first, second] of [[HAND_BASE, HAND_ADV], [HAND_ADV, HAND_BASE]] as const) {
      const { state, engine } = handTable(first, second, { mergeRefused: 'it has no "tool" yet' });
      expect(engine.decision()!.options.map((o) => o.id)).not.toContain("inf:merge:b");
      const html = screen(state, engine);
      expect(html).toContain(">already in play<");
      expect(html).toContain("These two can't merge here, because it has no &quot;tool&quot; yet");
      expect(html).not.toContain("merges: 4 transfers");
    }
  });

  it("an old game, whose def says nothing about a merge, gets neither the badge nor a reason, even after a new one", () => {
    const now = handTable(HAND_BASE, HAND_ADV, { merged: {} });
    expect(screen(now.state, now.engine)).toContain("merges: 4 transfers");
    const { state, engine } = handTable(HAND_BASE, HAND_ADV, {});
    const html = screen(state, engine);
    expect(html).toContain(">already in play<");
    expect(html).not.toMatch(/merges: 4 transfers|can't merge here/);
  });

  it("a rival's screen shows no badge and no reason", () => {
    for (const extra of [{ merged: {} }, { mergeRefused: "a secret reason" }]) {
      const { state } = handTable(HAND_BASE, HAND_ADV, extra);
      const sent = new AliasBook().state(redactFor(state, "Bob"), "Bob");
      const bobs = screen(sent, null, { localSeat: "Bob" });
      expect(bobs).not.toMatch(/merges: 4 transfers|>already in play<|secret reason|ADV\)/);
    }
  });
});

it("the rules page explains the merge where the influence phase is", () => {
  const turn = RULE_SECTIONS.find((s) => s.body.includes("Influence phase."))!;
  const text = turn.body.replace(/\s+/g, " ");
  expect(text).toContain("4 transfers and 1 pool: merge the base and the advanced version of one vampire");
  expect(text).toContain("works only on a merged vampire");
  expect(text).toContain("You can't bring out a second copy of a vampire you control.");
});
