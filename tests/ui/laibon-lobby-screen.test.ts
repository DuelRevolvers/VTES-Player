/**
 * What the table says about Bundle K's wave K8 (docs/laibon-design.md §4):
 * which referendum Charming Lobby calls, the card that's set aside, which only
 * its own player sees, and the note that the next referendum passes.
 */

import { describe, expect, it } from "vitest";
import type { GameState, LegalOption } from "../../src/engine/index.ts";
import { redactFor } from "../../src/engine/index.ts";
import { groupCardMenu, groupChoices } from "../../src/ui/choices.ts";
import { narrate } from "../../src/ui/narrate.ts";
import type { RenderInput } from "../../src/ui/render.ts";
import { describePlay, render } from "../../src/ui/render.ts";
import { board, drive, give, must, pick, seat, stock } from "../cards/block-combat.ts";
import { testRegistry } from "../engine/fixtures.ts";

const LOBBY = "Charming Lobby";
const KRC = "Kine Resources Contested";
type Play = Extract<LegalOption, { kind: "playCard" }>;

function screen(state: GameState, localSeat: string, over: Partial<RenderInput> = {}): string {
  const input: RenderInput = {
    state: redactFor(state, localSeat) as RenderInput["state"],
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
    localSeat,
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
  };
  return render(input);
}

function table(tweak: (s: GameState) => void = () => {}) {
  const g = board((s) => {
    Object.assign(must(s, "V1"), { disciplines: { pre: "superior" } });
    give(s, "Alice", LOBBY, KRC);
    stock(s, "Alice", 5);
    tweak(s);
  });
  const plays = (): Play[] =>
    g.engine.decision()!.options.filter((o): o is Play => o.kind === "playCard" && o.name === LOBBY);
  return { ...g, plays };
}
const acting = (s: GameState) => (): boolean => s.frames.some((f) => f.kind === "action");
/** The log's lines, as this seat reads them. */
const lines = (s: GameState, who: string): string[] =>
  s.eventLog.flatMap((e) => narrate(e, redactFor(s, who))?.text ?? []);

describe("choosing the referendum", () => {
  it("each choice says which referendum, whose card it's on, and who calls it", () => {
    const { state, plays } = table((s) => {
      seat(s, "Bob").permanents.push({
        card: { id: "RG", name: "Rumors of Gehenna" },
        controller: "Bob",
        owner: "Bob",
        locked: false,
        usedThisPhase: false,
        statics: {},
        tags: [],
      });
    });
    const said = plays().map((o) => describePlay(o, state));
    expect(said.map((x) => x.main)).toEqual([
      `Basic: call the referendum of ${KRC}`,
      "Basic: call the referendum of Rumors of Gehenna, Bob's card in play",
      `Superior: call the referendum of ${KRC}`,
      "Superior: call the referendum of Rumors of Gehenna, Bob's card in play",
    ]);
    expect(said[0]!.detail).toContain("V1");
    // Nothing shows the ID of a card or a param's name.
    expect(JSON.stringify(said)).not.toMatch(/aside=|inplay=|Alice-h1|calls/);
  });

  it("the tiles say it too", () => {
    const { state, engine, plays } = table();
    const texts = [
      ...groupCardMenu(state, plays(), "Alice"),
      ...groupChoices(state, engine.decision()!, plays(), "Alice"),
    ].flatMap((g) => g.tiles.map((t) => `${t.title} ${t.detail}`));
    expect(texts).toHaveLength(4);
    for (const t of texts) expect(t).toContain(`call the referendum of ${KRC}`);
  });

  it("too many choices to list become a question", () => {
    const { state, engine, plays } = table((s) => {
      Object.assign(must(s, "V1"), { disciplines: { pre: "basic" } });
      const more = Object.values(testRegistry).filter((h) => h.isPoliticalAction && !h.requiresTitles?.().length && h.name !== KRC);
      give(s, "Alice", ...more.slice(0, 30).map((h) => h.name));
    });
    expect(plays().length).toBeGreaterThan(8);
    const menu = (playNarrow: Record<string, string>): string =>
      screen(state, "Alice", { dp: engine.decision(), selectedCard: "Alice-h0", playNarrow });
    const step = menu({});
    expect(step).toContain("Call which referendum?");
    expect(step).toContain(`<span class="pmain">${KRC}</span>`);
    // Answered, it says which.
    expect(menu({ calls: "aside=Alice-h1" })).toContain(`<span class="pcrumb">${KRC}</span>`);
  });
});

describe("the card that's set aside", () => {
  it("its player sees it in the hand, and nobody else learns which it is", () => {
    const { state, engine, plays } = table();
    pick(engine, plays()[0]!.id);
    drive(engine, acting(state));
    const mine = screen(state, "Alice");
    expect(mine).toContain("handslot unplayable setaside");
    expect(mine).toContain("Set aside");
    expect(mine).toContain(KRC);
    for (const who of ["Bob", "Carol"]) {
      const theirs = screen(state, who);
      expect(theirs).not.toContain("setaside");
      expect(theirs).not.toContain(KRC);
      expect(lines(state, who).join("\n")).not.toContain(KRC);
      // The hand still has as many cards: what was drawn for Lobby, and it.
      expect(theirs).toContain(`title="cards in hand">Hand <b>${seat(state, "Alice").hand.length + 1}</b>`);
    }
    expect(lines(state, "Bob")).toContain("Alice sets a political action card aside, face down.");
    // …until it's played.
    drive(engine, () => state.frames.some((f) => f.kind === "referendum"));
    expect(lines(state, "Bob").some((t) => t.includes(`plays ${KRC} with ${LOBBY}`))).toBe(true);
    expect(screen(state, "Alice")).not.toContain("setaside");
  });

  it("the log says when it comes back, and when no referendum is called", () => {
    const { state, engine, plays } = table();
    pick(engine, plays()[0]!.id);
    drive(engine, acting(state));
    engine.emit({ type: "SetAsideReturned", seat: "Alice" });
    engine.emit({ type: "ReferendumNotCalled", actionId: "x", seat: "Alice" });
    expect(lines(state, "Carol").slice(-2)).toEqual([
      "Alice takes the card set aside back into their hand.",
      "No referendum is called: the one chosen can't be paid for, or isn't allowed any more.",
    ]);
  });
});

describe("the next referendum passes automatically", () => {
  it("every seat sees the note until it's used up", () => {
    const { state, engine } = table();
    const note = ">The next referendum passes automatically</span>";
    for (const who of ["Alice", "Bob", "Carol"]) expect(screen(state, who)).not.toContain(note);
    engine.emit({ type: "NextReferendumAutoPassSet", on: true });
    for (const who of ["Alice", "Bob", "Carol"]) expect(screen(state, who)).toContain(note);
    expect(lines(state, "Bob").at(-1)).toBe("The next referendum that any vampire calls passes automatically.");
    engine.emit({ type: "NextReferendumAutoPassSet", on: false });
    for (const who of ["Alice", "Bob", "Carol"]) expect(screen(state, who)).not.toContain(note);
  });
});
