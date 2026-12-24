/**
 * THE TERMS ON THE VOTE BAR (owner request, 2026-09-20).
 *
 * "If someone plays Kine Resources Contested, then it should show how the
 * player allocated the points." The bar named the card and the running
 * tally and nothing about what was being voted ON, so a player deciding
 * how to vote had to scroll the log back to the announcement.
 *
 * Two readings, and the split between them is the point: a card whose
 * terms name Methuselahs is summarised as SIGNED POOL by seat, through
 * `resolvePerSeat` — the engine's own answer, because the same terms key
 * names the seats that LOSE on Kine Resources Contested and the ones that
 * GAIN on Parity Shift, and a parse written here would get one of them
 * backwards (docs/ai-referendum-view-design.md §5.1). Everything else
 * falls back to the caller's own chosen sentence.
 */

import { describe, expect, it } from "vitest";
import type { GameState, ReferendumFrame } from "../../src/engine/index.ts";
import { VtesEngine, newCycle } from "../../src/engine/index.ts";
import type { RenderInput } from "../../src/ui/render.ts";
import { render } from "../../src/ui/render.ts";
import { stageWindowKey } from "../../src/ui/stagewindow.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

/** With the vote window minimized: the top bar says the terms and totals
 *  only then. */
function screen(state: GameState, over: Partial<RenderInput> = {}): string {
  return render({
    stageWindowMin: stageWindowKey(state),
    state,
    dp: null,
    eventFilter: "",
    canUndo: false,
    canRewind: false,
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

/** A referendum already at the polling step, terms answered. */
function polling(over: Partial<ReferendumFrame>): GameState {
  const state = threeSeatGame();
  state.frames.push({
    kind: "referendum",
    actionId: "a1",
    caller: "Alice",
    cardName: "Kine Resources Contested",
    variant: "political",
    bloodHuntTarget: null,
    callingMinion: null,
    voteGrants: {},
    step: "polling",
    terms: {},
    votes: [],
    usedSources: [],
    cycle: newCycle(["Alice", "Bob", "Carol"]),
    ...over,
  } as ReferendumFrame);
  return state;
}

/** The top bar's visible facts. */
const facts = (html: string): string => /<span class="facts">([^<]*)<\/span>/.exec(html)?.[1] ?? "";

describe("the vote bar says what is being voted on", () => {
  it("shows an allocation as signed pool, by seat", () => {
    const html = screen(
      polling({
        terms: { alloc: "Bob=3,Carol=1" },
        termsLabel: "Allocate: Bob=3,Carol=1",
        seatMap: { losers: { key: "alloc" } },
        effectKind: "burn",
      }),
    );
    expect(html).toContain("Kine Resources Contested");
    // Burning pool off a seat reads as a MINUS, whatever the raw key says.
    // Alice was allocated nothing, so she is not listed at all — a zero
    // beside two real numbers reads as a third term.
    expect(facts(html)).toContain("Bob −3, Carol −1 ·");
    expect(facts(html)).not.toMatch(/(Alice|You) [+−]/);
  });

  it("signs a GAIN the other way, on the same terms key", () => {
    // Camarilla's Iron Fist: the chosen seat gains 1 while the allocated
    // seats burn. One frame, both directions — which is exactly the case
    // a home-grown parse of `terms` gets wrong.
    const html = screen(
      polling({
        cardName: "Camarilla's Iron Fist",
        terms: { chosen: "Carol", alloc: "Alice=2,Bob=3" },
        termsLabel: "Carol gains; allocate Alice=2,Bob=3",
        seatMap: { losers: { key: "alloc" }, gainers: { key: "chosen", each: 1 } },
        effectKind: "burn",
      }),
    );
    expect(facts(html)).toMatch(/(Alice|You) −2/);
    expect(facts(html)).toContain("Bob −3");
    expect(facts(html)).toContain("Carol +1");
  });

  it("falls back to the caller's own sentence when the terms name no seat", () => {
    const html = screen(
      polling({
        cardName: "Anarchist Uprising",
        terms: { clan: "Brujah" },
        termsLabel: "Choose Brujah",
        // No seatMap: a clan is not a Methuselah.
      }),
    );
    expect(html).toContain("Choose Brujah");
  });

  it("says nothing at all before the terms are chosen, or for a blood hunt", () => {
    // THE NEGATIVE. Both of these have an empty `terms`, and an empty
    // summary must read as "nothing to say" rather than as an empty box.
    const beforeTerms = screen(polling({ step: "terms", seatMap: { losers: { key: "alloc" } } }));
    // The tally itself is there, led by the words that stand in for terms.
    expect(facts(beforeTerms)).toMatch(/^Terms not chosen yet · 0 for/);

    const hunt = screen(
      polling({ variant: "bloodHunt", cardName: "", bloodHuntTarget: "V1", terms: {} }),
    );
    expect(hunt).toContain("Blood hunt");
    expect(facts(hunt)).toMatch(/^0 for/);
  });
});

describe("the engine records the terms it offered", () => {
  it("keeps the chosen option's own sentence on the frame", () => {
    const state = threeSeatGame();
    Object.assign(state.seats[0]!.minions[0]!, { title: "innerCircle", sect: "camarilla" });
    state.seats[0]!.hand.push({ id: "pa", name: "Kine Resources Contested" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "play:Kine Resources Contested"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
    ]);

    // The label comes from the option the engine itself built — asserted
    // against the option list rather than against a string written here,
    // so a reworded label does not become a test failure.
    const offered = engine.decision()!.options.find((o) => o.id === "terms:Bob=3,Carol=1");
    expect(offered).toBeDefined();
    runTrace(engine, [["Alice", "terms:Bob=3,Carol=1"]]);

    const rf = state.frames.find((f) => f.kind === "referendum");
    expect(rf?.kind === "referendum" && rf.termsLabel).toBe(offered!.label);
    expect(facts(screen(state))).toMatch(/Bob −3/);
  });

  // Played for real: a hand-written `terms` can agree with a seat map that
  // the card's own terms don't, which hid the loser here.
  it("says who loses pool to Parity Shift as well as who gains it", () => {
    const state = threeSeatGame();
    state.seats[0]!.minions[0]!.title = "prince";
    state.seats[1]!.pool = 14;
    state.seats[0]!.hand.push({ id: "ps1", name: "Parity Shift" });
    const engine = new VtesEngine(state, testRegistry);
    runTrace(engine, [
      ["Alice", "play:Parity Shift"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "pass"], ["Bob", "pass"], ["Carol", "pass"],
      ["Alice", "terms:Bob:Alice=1,Carol=2"],
    ]);
    expect(facts(screen(state))).toContain("Bob −3, Alice +1, Carol +2");
    const open = screen(state, { stageWindowMin: null });
    const terms = open.split(`<div class="swterms">`)[1]?.split("</div>")[0] ?? "";
    expect(terms).toContain(`<span class="vterm loses">Bob −3</span>`);
    expect(terms).toContain(`<span class="vterm gains">Alice +1</span>`);
    expect(terms).toContain(`<span class="vterm gains">Carol +2</span>`);
  });
});
