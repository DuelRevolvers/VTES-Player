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

describe("a card that works only for a bearer of its sect or clan (docs/red-list-design.md §8)", () => {
  /** V1, of `sect`, with a card that works only for the vampires in `only`. */
  function bearing(only: { sect?: "sabbat" | "anarch"; clan?: string }, sect: MinionState["sect"]): string {
    const state = threeSeatGame();
    const m = findMinion(state, "V1") as MinionState;
    m.sect = "camarilla";
    m.attached.push({
      card: { id: "x", name: "Abbot" }, controller: "Alice", locked: false, usedThisPhase: false,
      statics: { onlyForBearer: only }, tags: [],
    });
    new VtesEngine(state, testRegistry).changeSect("V1", sect!);
    return screen(state);
  }

  it("says whom it works for on anybody else, and nothing on them", () => {
    const badge = (who: string): string => `<span class="badge silenced" title="Abbot works only for ${who}">no abilities</span>`;
    expect(bearing({ sect: "sabbat" }, "independent")).toContain(badge("a Sabbat vampire"));
    expect(bearing({ sect: "anarch" }, "independent")).toContain(badge("an Anarch"));
    expect(bearing({ clan: "Salubri" }, "independent")).toContain(badge("Salubri"));
    expect(bearing({ sect: "sabbat" }, "sabbat")).not.toContain("badge silenced");
  });
});

describe("a retainer that has lost its abilities (docs/anarchs-design.md §8.3)", () => {
  /** V1 employs Murder of Crows, and W, who may be Stanislava, blocks. */
  function fight(stanislava: boolean): { during: string; after: string } {
    const state = threeSeatGame();
    for (const id of ["V1", "W"]) findMinion(state, id)!.blood = 5;
    const on = (id: string, card: { id: string; name: string }, statics: object, tags: string[]): void => {
      const m = findMinion(state, id)!;
      m.attached.push({ card, controller: m.controller, locked: false, usedThisPhase: false, statics, tags });
    };
    on("V1", { id: "crow", name: "Murder of Crows" }, { combatRoundDamage: { amount: 1, ranged: true } }, ["retainer"]);
    findMinion(state, "V1")!.attached[0]!.life = 1;
    if (stanislava) {
      on("W", { id: "W", name: "Stanislava (G2)" }, testRegistry["Stanislava (G2)"]!.cryptEntry!().statics, []);
    }
    const engine = new VtesEngine(state, testRegistry);
    const inCombat = (): boolean => state.frames.some((f) => f.kind === "combat");
    const step = (until: () => boolean): void => {
      for (let i = 0; i < 100 && !until(); i++) {
        const o = engine.decision()!.options.map((x) => x.id);
        engine.choose(["block:W", "strike:hand", "pass"].find((x) => o.includes(x)) ?? o[0]!);
      }
      expect(until()).toBe(true);
    };
    engine.choose("bleed:V1");
    step(inCombat);
    const during = screen(state);
    step(() => !inCombat());
    return { during, after: screen(state) };
  }

  it("says so on the card during that combat, and not after it", () => {
    const { during, after } = fight(true);
    expect(during).toContain(
      `<span class="badge silenced" title="Murder of Crows has lost its abilities until this combat ends">no abilities</span>`,
    );
    expect(after).not.toContain("badge silenced");
  });

  it("NEGATIVE: says nothing in a combat without Stanislava", () => {
    expect(fight(false).during).not.toContain("badge silenced");
  });
});

describe("the Red List badge", () => {
  // The Red List card leaves nothing on the minion that it chose.
  it("shows on a minion that became Red List, and on no other", () => {
    const badge = (on: boolean): number => {
      const state = threeSeatGame();
      if (on) findMinion(state, "V1")!.redList = true;
      return screen(state).split(`title="V1 became Red List`).length - 1;
    };
    expect(badge(true)).toBe(1);
    expect(badge(false)).toBe(0);
  });
});

describe("the chosen Discipline badge", () => {
  // Reliquary: Akunanse Remains (docs/laibon-design.md §4).
  const NAME = "Reliquary: Akunanse Remains";
  const shown = (name: string, chosenDiscipline?: string): string => {
    const state = threeSeatGame();
    findMinion(state, "V1")!.attached.push({
      card: { id: "re", name },
      locked: false,
      usedThisPhase: false,
      statics: { ...testRegistry[name]!.permanentStatics },
      tags: [],
      ...(chosenDiscipline ? { chosenDiscipline } : {}),
    });
    return screen(state);
  };

  it("names it on the card, once it's chosen, and on no card that uses the choice otherwise", () => {
    expect(shown(NAME, "abo")).toContain(">+1 Abombwe</span>");
    expect(shown(NAME)).not.toContain(`with ${NAME} has an additional level`);
    expect(shown("Infernal Pact", "abo")).not.toContain("+1 Abombwe");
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
