/**
 * What the table says about Bundle K's wave K7, which no card's scan does: why
 * a kholo moved, whom it can move to, and that a contested one is out of play.
 * docs/laibon-design.md §4
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { preconStyle } from "../../src/ui/deckimport.ts";
import { narrate } from "../../src/ui/narrate.ts";
import type { RenderInput } from "../../src/ui/render.ts";
import { render } from "../../src/ui/render.ts";
import { attach, board, must, seat } from "../cards/block-combat.ts";
import { makeMinion } from "../engine/fixtures.ts";

const KHOLO = "Guruhi Kholo";

function screen(state: GameState, engine?: VtesEngine): string {
  const input: RenderInput = {
    state: state as RenderInput["state"],
    dp: engine?.decision() ?? null,
    eventFilter: "",
    canUndo: false,
    canRewind: false,
    omniscient: true,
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
  };
  return render(input);
}

const guruhi = (capacity: number): Partial<MinionState> => ({ clan: "Guruhi", sect: "laibon", capacity, blood: 2 });
const joins = (s: GameState, id: string, who: string, capacity: number): void =>
  void seat(s, who).minions.push(makeMinion(id, who, guruhi(capacity)));
function kholo(s: GameState, id: string, who: string, card: string): void {
  attach(s, id, card, KHOLO, { owner: who, tags: ["title"] });
  must(s, id).title = "kholo";
}
/** V1 is the kholo, by Alice's card. */
const table = (tweak: (s: GameState) => void) =>
  board((s) => {
    Object.assign(must(s, "V1"), guruhi(5));
    kholo(s, "V1", "Alice", "K");
    tweak(s);
  });
const log = (s: GameState): string[] => s.eventLog.flatMap((e) => narrate(e, s)?.text ?? []);

describe("a kholo that moves", () => {
  it("the log says from whom, to whom, and why", () => {
    const older = table((s) => joins(s, "O", "Bob", 7));
    older.engine.decision();
    expect(log(older.state)).toContain("Guruhi Kholo moves from Alice's V1 to Bob's O, who is older and has no title.");

    const unfit = table((s) => joins(s, "Y", "Bob", 3));
    unfit.engine.sendToTorpor("V1");
    unfit.engine.decision();
    expect(log(unfit.state)).toContain("Guruhi Kholo moves from Alice's V1 to Bob's Y, because its bearer can't have it now.");
  });

  it("NEGATIVE: a card that a player moves has no reason in its line", () => {
    const { state } = table(() => {});
    expect(narrate({ type: "PermanentMoved", cardId: "K", to: "M", controller: "Alice" }, state)?.text).toBe(
      "Guruhi Kholo moves to Bob's M.",
    );
  });

  it("on a tie, the table asks whom, and names each vampire with their Methuselah", () => {
    const { state, engine } = table((s) => {
      joins(s, "a", "Bob", 3);
      joins(s, "b", "Carol", 3);
    });
    engine.sendToTorpor("V1");
    const html = screen(state, engine);
    expect(html).toContain("Guruhi Kholo: move it to whom?");
    expect(html).toContain("A (Bob)");
    expect(html).toContain("B (Carol)");
  });
});

describe("a contested kholo", () => {
  it("is out of play on the table, and the log says until when", () => {
    const { state, engine } = table((s) => {
      Object.assign(must(s, "W"), guruhi(5));
      kholo(s, "W", "Bob", "K2");
    });
    expect(screen(state)).not.toContain("Out of play");
    engine.decision();
    expect(screen(state).match(/>Out of play while its title is contested<\/span>/g)).toHaveLength(2);
    expect(log(state).filter((x) => x.includes("until its title is no longer contested"))).toHaveLength(2);
  });
});

describe("the decks' lines", () => {
  it.each(["Akunanse", "Ishtarri", "Osebo"])("%s has one", (name) => {
    expect(preconStyle(name, "Legacies of Blood")).toMatch(/^[A-Z].*\.$/);
  });
});
