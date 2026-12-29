/**
 * What the table says about a weapon that is out of play for the action
 * (Kerrie), and about a vampire who doesn't unlock while in torpor (Rowan
 * Ring). Neither is on a card's scan. docs/laibon-design.md §4
 */

import { describe, expect, it } from "vitest";
import { redactFor } from "../../src/engine/agent.ts";
import type { GameState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { askFor, playedFor } from "../../src/ui/bars.ts";
import { narrate } from "../../src/ui/narrate.ts";
import type { RenderInput } from "../../src/ui/render.ts";
import { render } from "../../src/ui/render.ts";
import { attach, can, drive, give, intoCombat, must, pick } from "../cards/block-combat.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

function screen(state: GameState): string {
  const input: RenderInput = {
    state: state as RenderInput["state"],
    dp: null,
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

describe("Kerrie, out of play", () => {
  const BADGE = "Out of play until the end of the action";

  it("stays drawn on its bearer with a badge, only while it's out of play", () => {
    const state = threeSeatGame();
    attach(state, "V1", "K", "Kerrie");
    const engine = new VtesEngine(state, testRegistry);
    expect(screen(state)).not.toContain(BADGE);
    engine.emit({ type: "CardTurnedDown", cardId: "K", name: "Kerrie", minion: "V1" });
    expect(must(state, "V1").attached.some((p) => p.card.id === "K")).toBe(false);
    expect(screen(state)).toContain(BADGE);
    expect(screen(state)).toContain('data-tcard="K"');
    engine.emit({ type: "CardTurnedUp", cardId: "K", name: "Kerrie", minion: "V1" });
    expect(screen(state)).not.toContain(BADGE);
  });

  it("the log says both", () => {
    const state = threeSeatGame();
    const says = (e: Parameters<typeof narrate>[0]): string => narrate(e, state)?.text ?? "";
    expect(says({ type: "CardTurnedDown", cardId: "K", name: "Kerrie", minion: "V1" })).toMatch(
      /^Kerrie on .+ is turned face down: it's out of play until the end of the action\.$/,
    );
    expect(says({ type: "CardTurnedUp", cardId: "K", name: "Kerrie", minion: "V1" })).toMatch(/^Kerrie on .+ back in play\.$/);
  });
});

describe("a weapon named as its card is played", () => {
  it.each(["Disguised Weapon", "Concealed Weapon"])("%s: in the log, and in the question to whoever may answer", (card) => {
    const { state, engine } = intoCombat((s) => {
      must(s, "V1").disciplines = { obf: "basic" };
      give(s, "Alice", card, ".44 Magnum", "Leather Jacket");
      give(s, "Bob", "Direct Intervention");
    });
    drive(engine, can(engine, `play:${card}`));
    pick(engine, `play:${card}`);
    expect(narrate(state.eventLog.at(-1)!, state)?.text).toMatch(new RegExp(`plays ${card}, naming \\.44 Magnum\\.$`));
    // On the card in **Cards played**, for everybody.
    expect(playedFor(redactFor(state, "Carol"))[0]).toMatchObject({ name: card, chose: [".44 Magnum"] });
    drive(engine, can(engine, "play:Direct Intervention"));
    const dp = engine.decision()!;
    expect([dp.seat, dp.window]).toEqual(["Bob", "card.asPlayed"]);
    expect(askFor(redactFor(state, "Bob"), dp).why).toContain("It names .44 Magnum.");
  });
});

describe("Rowan Ring's victim", () => {
  const BADGE = "Doesn't unlock in torpor";

  it("carries a badge while in torpor", () => {
    const state = threeSeatGame();
    const m = must(state, "V1");
    m.noUnlockWhileInTorpor = true;
    expect(screen(state)).not.toContain(BADGE);
    m.inTorpor = true;
    expect(screen(state)).toContain(BADGE);
  });
});
