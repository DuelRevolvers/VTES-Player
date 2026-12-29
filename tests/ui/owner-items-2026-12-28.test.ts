/**
 * Owner requests of 2026-12-28: Discipline choices named and symboled, real
 * card backs, the discard prompt as cards, the hand hint on its own line,
 * and another player's known hand.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { DecisionPoint, GameState, LegalOption } from "../../src/engine/index.ts";
import { ALL_DISCIPLINES, redactFor } from "../../src/engine/index.ts";
import { disciplineName } from "../../src/cards/catalog.ts";
import { answerWording } from "../../src/ui/choices.ts";
import { disciplineMarkup } from "../../src/ui/disciplinechoice.ts";
import { dropChoice } from "../../src/ui/dropchoice.ts";
import { render, type RenderInput } from "../../src/ui/render.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function screen(state: GameState, dp: DecisionPoint | null, over: Partial<RenderInput> = {}): string {
  return render({
    state,
    dp,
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
    localSeat: "Alice",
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

const pass = { id: "pass", kind: "pass", label: "pass" } as LegalOption;
const decision = (options: LegalOption[], seat = "Alice"): DecisionPoint => ({
  seq: 1,
  seat,
  window: "choice",
  options,
});
const count = (html: string, part: string): number => html.split(part).length - 1;

describe("a choice of Discipline", () => {
  const frame = { seat: "Alice", cardId: "c1", key: "discipline" } as never;

  it.each(["Infernal Pact", "Trophy: Discipline", "Agent of Power"])("%s names every Discipline", (name) => {
    const options = testRegistry[name]!.choiceOptions!(frame, threeSeatGame(), testRegistry);
    for (const o of options) expect(o.label).toContain(disciplineName(o.id.split(":").pop()!));
    // Saved games replay by id, which keeps the code.
    expect(options.map((o) => o.id.split(":").pop())).toEqual(ALL_DISCIPLINES);
  });

  it("draws the superior symbol where the card grants superior", () => {
    const options = testRegistry["Infernal Pact"]!.choiceOptions!(frame, threeSeatGame(), testRegistry);
    const html = screen(threeSeatGame(), decision(options), { listOpen: true });
    expect(html).toContain("disc/sup/dom.svg");
    // The bottom bar cuts a long button off, so the button is the name alone.
    expect(html).toContain("</span>Dominate</");
  });

  it.each([
    ["Infernal Pact", "Infernal Pact: which Discipline?"],
    ["Trophy: Discipline", "Trophy: Discipline: which Discipline?"],
    ["Agent of Power", "Agent of Power: which Discipline?"],
  ])("%s asks once, and each button is the Discipline alone", (name, question) => {
    const options = testRegistry[name]!.choiceOptions!(frame, threeSeatGame(), testRegistry);
    const wording = answerWording(options)!;
    expect(wording.q).toBe(question);
    expect(options.map((o) => wording.title(o))).toEqual(ALL_DISCIPLINES.map(disciplineName));
  });

  it("draws the level that one added level gives", () => {
    const state = threeSeatGame();
    const option = (d: string): LegalOption => ({
      id: `choice:Cloak of Blood:x:victimDiscipline:${d}`,
      kind: "answerChoice",
      label: `Gain a level of ${d}`,
      params: { discipline: d, minion: "V1" },
    });
    // V1 has basic Dominate, so a level makes it superior; Auspex is new.
    expect(disciplineMarkup(option("dom"), state, "Dominate")).toContain("sup/dom.svg");
    expect(disciplineMarkup(option("aus"), state, "Auspex")).toContain("inf/aus.svg");
    expect(disciplineMarkup(pass, state, "<b>")).toBe("&lt;b&gt;");
  });
});

describe("card backs", () => {
  it("uses the crypt back for uncontrolled and the library back for a hidden hand", () => {
    const state = threeSeatGame();
    state.seats[0]!.hand = [{ id: "h1", name: "" }];
    state.seats[1]!.uncontrolled = [
      { card: { ...state.seats[1]!.minions[0]!, id: "U9", name: "Secret Vampire" }, counters: 0 },
    ];
    const html = screen(withHiddenHand(state), null);
    expect(count(html, "card/cardbackcrypt.jpg")).toBe(1);
    expect(count(html, "card/cardbacklibrary.jpg")).toBe(1);
    expect(html).not.toContain("Secret Vampire");
    expect(html).toContain(`<span class="scanfallback">?</span>`);
  });

  /** The redacted view, with one of the viewer's own cards face down too. */
  function withHiddenHand(state: GameState): GameState {
    const view = redactFor(state, "Alice");
    view.seats[0]!.hand = [{ id: "h1", name: "" }];
    return view;
  }
});

describe("discarding to hand size", () => {
  it("shows the cards, and two copies are two buttons", () => {
    const options = ["a", "b"].map(
      (id): LegalOption => ({
        id: `choice:x:y:handSizeDown:${id}`,
        kind: "answerChoice",
        label: "Discard down to hand size: Conditioning",
        card: "Conditioning",
        params: { card: id },
      }),
    );
    const html = screen(threeSeatGame(), decision(options));
    const grid = html.slice(html.indexOf(`id="picker-grid"`));
    expect(count(grid, `data-opt="choice:x:y:handSizeDown:`)).toBe(2);
    expect(count(grid, `alt="Conditioning"`)).toBeGreaterThanOrEqual(2);
  });
});

describe("the hand hint", () => {
  it("keeps the same two lines whether or not it is your decision", () => {
    const state = threeSeatGame();
    for (const html of [screen(state, decision([pass])), screen(state, decision([pass], "Bob"))]) {
      expect(html).toContain(`<span class="dim hhint">drag to sort</span>`);
      expect(html).toContain("(not your decision)</span>");
    }
    const css = readFileSync("src/ui/style.css", "utf8");
    expect(css).toContain(".hlabel .hnote { visibility: hidden; }");
    expect(css).toContain(".hand.watching .hnote { visibility: visible; }");
  });
});

describe("another player's hand", () => {
  const game = (): GameState => {
    const state = threeSeatGame();
    state.seats[1]!.hand = [
      { id: "b1", name: "Majesty" },
      { id: "b2", name: "Conditioning" },
      { id: "b3", name: "Deflection" },
    ];
    return state;
  };
  const view = (state: GameState): GameState => redactFor(state, "Alice");

  it("is a plain label when nothing is known", () => {
    const html = screen(view(game()), null, { handViewOpen: "Bob" });
    expect(html).not.toContain("data-handview");
    expect(html).not.toContain(`id="handview"`);
  });

  it("is a button that shows the known cards, and backs for the rest", () => {
    const state = game();
    state.knowledge = { Alice: ["b2"] };
    const html = screen(view(state), null, { handViewOpen: "Bob" });
    expect(html).toContain(`<button class="pile inhand opens" data-handview="Bob"`);
    const panel = html.slice(html.indexOf(`id="handview"`), html.indexOf(`<div id="zoom"`));
    expect(panel).toContain("1 of 3 cards known");
    expect(panel).toContain(`alt="Conditioning"`);
    expect(count(panel, "cardbacklibrary.jpg")).toBe(2);
    expect(panel).not.toContain("Majesty");
    expect(panel).not.toContain("Deflection");
  });

  it("stops counting a card that has left the hand", () => {
    const state = game();
    state.knowledge = { Alice: ["b2"] };
    state.seats[1]!.hand.splice(1, 1);
    expect(screen(view(state), null)).not.toContain("data-handview");
  });

  it("never offers your own hand", () => {
    expect(screen(view(game()), null)).not.toContain(`data-handview="Alice"`);
  });
});

describe("dropping a card on a target", () => {
  const bonding = (mode: "basic" | "superior", minion = "V1"): LegalOption =>
    ({
      id: `play:Bonding:${mode}:${minion}:a0`,
      kind: "playCard",
      name: "Bonding",
      card: "a0",
      mode,
      minion,
      label: `Bonding (${mode})`,
      params: {},
    }) as LegalOption;
  const both = [bonding("basic"), bonding("superior")];

  it("opens the menu when Basic and Superior both fit, on the matching plays", () => {
    expect(dropChoice(both, "V1", true)).toEqual({ menu: {} });
    expect(dropChoice([...both, bonding("basic", "V2")], "V1", true)).toEqual({ menu: { minion: "V1" } });
  });

  it("plays the one play that fits, or a lone play dropped elsewhere", () => {
    expect(dropChoice([bonding("superior"), bonding("basic", "V2")], "V1", true)).toEqual({
      submit: "play:Bonding:superior:V1:a0",
    });
    expect(dropChoice([bonding("basic")], "Bob", false)).toEqual({ submit: "play:Bonding:basic:V1:a0" });
  });

  it("does nothing with several plays and none aimed there, unless the target was lit", () => {
    expect(dropChoice(both, "Bob", false)).toBeNull();
    expect(dropChoice(both, "Bob", true)).toEqual({ menu: {} });
  });
});
