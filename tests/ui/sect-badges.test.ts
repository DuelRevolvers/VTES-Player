/**
 * What the table says about a changed sect, a dormant title, and an action
 * directed at several Methuselahs (docs/anarchs-design.md §8.2). The card's
 * scan shows only the printed sect and title, so the badges say the rest.
 */

import { describe, expect, it } from "vitest";
import type { ActionFrame, GameState, MinionState } from "../../src/engine/index.ts";
import { VtesEngine, findMinion } from "../../src/engine/index.ts";
import { nowFor } from "../../src/ui/bars.ts";
import type { RenderInput } from "../../src/ui/render.ts";
import { render } from "../../src/ui/render.ts";
import { RULE_SECTIONS, ruleText } from "../../src/ui/rules.ts";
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

/** Alice's V1, a Camarilla prince, after `edit`. */
function prince(edit: (engine: VtesEngine) => void = () => {}): string {
  const state = threeSeatGame();
  Object.assign(findMinion(state, "V1") as MinionState, { sect: "camarilla", title: "prince" });
  edit(new VtesEngine(state, testRegistry));
  return screen(state);
}

describe("the title and sect badges", () => {
  it("a prince who becomes Anarch has a dormant title badge and a sect badge", () => {
    const html = prince((e) => e.changeSect("V1", "anarch"));
    expect(html).toContain(`class="badge title dormant"`);
    expect(html).toMatch(/Prince \(dormant\)/i);
    expect(html).toContain(`<span class="badge sect" title="V1's sect is now anarch">anarch</span>`);
  });

  it("NEGATIVE: neither for a prince in their printed sect, or one that came back to it", () => {
    const back = prince((e) => {
      e.changeSect("V1", "anarch");
      e.changeSect("V1", "camarilla");
    });
    for (const html of [prince(), back]) {
      expect(html).toContain(`class="badge title"`);
      expect(html).not.toContain("dormant");
      expect(html).not.toContain("badge sect");
    }
  });
});

describe("the bars and the rules page", () => {
  it("names every Methuselah that Border Skirmish is directed at", () => {
    const state = threeSeatGame();
    findMinion(state, "V1")!.sect = "anarch";
    state.seats[0]!.hand = [{ id: "bs", name: "Border Skirmish" }];
    const engine = new VtesEngine(state, testRegistry);
    engine.choose(engine.decision()!.options.find((o) => o.id.startsWith("play:Border Skirmish"))!.id);
    const af = (): ActionFrame | undefined => state.frames.find((f): f is ActionFrame => f.kind === "action");
    for (let i = 0; i < 20 && !af(); i++) engine.choose("pass");
    expect(af()).toBeDefined();
    const now = JSON.stringify(nowFor(state, engine.decision(), "Alice", false));
    expect(now).toContain("Bob");
    expect(now).toContain("Carol");
  });

  it("the rules page has the Become Anarch action", () => {
    expect(RULE_SECTIONS.map(ruleText).join(" ")).toMatch(/become anarch/i);
  });
});
