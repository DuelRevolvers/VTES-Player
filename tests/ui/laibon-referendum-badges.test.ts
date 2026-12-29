/**
 * What the table says about Bundle K's wave K6, which no card's scan does: the
 * Methuselahs whom Rumors of Gehenna names, the two vampires of a King's Favor,
 * and Political Flux's number. docs/laibon-design.md §4
 */

import { describe, expect, it } from "vitest";
import type { GameState, LegalOption } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { nowFor } from "../../src/ui/bars.ts";
import { narrate } from "../../src/ui/narrate.ts";
import type { RenderInput } from "../../src/ui/render.ts";
import { describePlay, render } from "../../src/ui/render.ts";
import { stageWindowFor } from "../../src/ui/stagewindow.ts";
import { attach, board, can, drive, give, must, pick, seat } from "../cards/block-combat.ts";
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

/** A card in Bob's play, with fields of its own. */
function inPlay(state: GameState, name: string, over: object): void {
  seat(state, "Bob").permanents.push({
    card: { id: "X", name },
    controller: "Bob",
    owner: "Bob",
    locked: false,
    usedThisPhase: false,
    statics: { ...testRegistry[name]!.permanentStatics },
    tags: [...(testRegistry[name]!.permanentTags ?? [])],
    ...over,
  });
}

describe("Rumors of Gehenna", () => {
  it("shows whom it names, on the card and on each of their mats", () => {
    const state = threeSeatGame();
    expect(screen(state)).not.toContain("2 master actions");
    inPlay(state, "Rumors of Gehenna", { chosenSeats: ["Alice", "Carol"] });
    const html = screen(state);
    expect(html).toContain("2 master actions: Alice, Carol");
    expect(html.match(/>2 master actions<\/span>/g)).toHaveLength(2);
  });
});

describe("King's Favor", () => {
  it("names both vampires, on the card and on each vampire", () => {
    const state = threeSeatGame();
    inPlay(state, "King's Favor", { favor: { to: "W", by: "V1" } });
    const html = screen(state);
    expect(html).toContain(">V1 owes W</span>");
    expect(html).toContain(">Owes W a favor</span>");
    expect(html).toContain(">Owed a favor by V1</span>");
  });

  it("says so once it does nothing", () => {
    const state = threeSeatGame();
    inPlay(state, "King's Favor", { favor: { to: "W", by: "V1" } });
    seat(state, "Alice").minions = [];
    const html = screen(state);
    expect(html).toContain(">Does nothing</span>");
    expect(html).not.toContain("a favor");
  });
});

describe("Political Flux", () => {
  it("the table notes the number until it's used", () => {
    const state = threeSeatGame();
    const engine = new VtesEngine(state, testRegistry);
    expect(screen(state)).not.toContain("The next oust pays");
    engine.emit({ type: "NextOustPoolSet", amount: 9 });
    expect(screen(state)).toContain(">The next oust pays 9 pool</span>");
    engine.emit({ type: "NextOustPoolSet", amount: null });
    expect(screen(state)).not.toContain("The next oust pays");
  });

  it("the log says the number, and nothing when it's used up", () => {
    const state = threeSeatGame();
    expect(narrate({ type: "NextOustPoolSet", amount: 9 }, state)?.text).toBe(
      "The next predator paid for an oust gains 9 pool, instead of 6.",
    );
    expect(narrate({ type: "NextOustPoolSet", amount: null }, state)).toBeNull();
  });
});

describe("Awe and Overseer", () => {
  it("Awe's plays say the votes and the X", () => {
    const { state, engine } = board((s) => {
      give(s, "Alice", "Political Flux", "Awe");
      Object.assign(must(s, "V1"), { disciplines: { pre: "basic" }, blood: 3 });
    });
    pick(engine, "play:Political Flux");
    drive(engine, can(engine, "terms:"));
    pick(engine, "terms:9");
    drive(engine, can(engine, "play:Awe"));
    const plays = engine.decision()!.options.filter((o: LegalOption) => o.id.startsWith("play:Awe"));
    expect(plays.map((o) => describePlay(o, state).main)).toEqual([
      "V1 gets +1 vote, X is 0", "V1 gets +2 votes, X is 1", "V1 gets +3 votes, X is 2", "V1 gets +4 votes, X is 3",
    ]);
  });

  /** Overseer, with Bob's W, a magaji, casting 2 votes and a ballot for it. */
  const ignored = (): GameState => {
    const { state, engine } = board((s) => {
      give(s, "Alice", "Overseer");
      Object.assign(must(s, "V1"), { sect: "laibon", clan: "Osebo", capacity: 5, blood: 5 });
      Object.assign(must(s, "W"), { sect: "laibon", title: "magaji" });
      attach(s, "W", "GR", "Gratiano (G2)");
    });
    pick(engine, "play:Overseer");
    const bobs = (): boolean => engine.decision()?.window === "referendum.polling" && engine.decision()?.seat === "Bob";
    for (const vote of ["vote:W:for", "vote:ballot:W:for"]) {
      drive(engine, () => bobs() && can(engine, vote)());
      pick(engine, vote);
    }
    return state;
  };

  it("the bar leaves an ignored vote out of the tally, and out of its seat's votes", () => {
    const state = ignored();
    const { facts, detail } = nowFor(state, null, "Alice", false);
    expect(facts).toContain("0 for, 0 against");
    expect(facts).toContain("Would fail");
    expect(detail).toContain("Bob: 0 for, 0 against");
    expect(detail).toContain("Prisci block: 0 ballots for, 0 against");
  });

  it("the vote window shows an ignored vote as cast and ignored, and counts it as none", () => {
    const w = stageWindowFor(ignored(), new Map());
    if (w?.kind !== "referendum") throw new Error("no referendum window");
    expect(w.tally).toMatchObject({ for: 0, against: 0, wouldPass: false });
    const bob = w.seats.find((s) => s.seat === "Bob")!;
    expect(bob.for).toEqual([{ label: "W, 2 cast and ignored", count: 0 }]);
    expect(bob.totals).toMatchObject({ for: 0, against: 0 });
    // The ballot moves nothing, so the prisci block has no row to draw.
    expect(w.tally.block).toBeNull();
  });

  it("the log says that the tally ignores a vote", () => {
    const state = threeSeatGame();
    const says = (ignored: boolean): string =>
      narrate({ type: "VoteCast", seat: "Bob", source: "W", count: 2, inFavor: true, minion: "W", ...(ignored ? { ignored: true } : {}) } as Parameters<typeof narrate>[0], state)?.text ?? "";
    expect(says(true)).toContain("the tally ignores");
    expect(says(false)).not.toContain("the tally ignores");
  });
});
