/**
 * A title that doesn't fit its vampire's sect (p. 39, docs/anarchs-design.md
 * §7 defect 1 and §8.2).
 *
 * "If a vampire with a title changes clans or sects to a clan or sect
 * inappropriate for their title, they lose the benefit of the title until
 * their clan or sect changes appropriately. If they receive a new title, or
 * if their title is contested, they immediately yield the old title." The
 * title stays on the vampire, DORMANT, and "counts as untitled if he has a
 * dormant title" [ANK 20190211].
 *
 * In every fixture it is Alice's turn; her prey is Bob and her predator Carol.
 */

import { describe, expect, it } from "vitest";
import type { GameState, MinionState, PermanentInPlay, Sect, VampireTitle } from "../../src/engine/index.ts";
import {
  VtesEngine,
  capacityOf,
  effectiveTitle,
  findMinion,
  redactFor,
  titleContestKey,
  titleFitsSect,
} from "../../src/engine/index.ts";
import { makeMinion, testRegistry, threeSeatGame } from "./fixtures.ts";

function must(state: GameState, id: string): MinionState {
  const m = findMinion(state, id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

function entry(id: string, name: string, over: Partial<PermanentInPlay> = {}): PermanentInPlay {
  return { card: { id, name }, locked: false, usedThisPhase: false, statics: {}, tags: [name], ...over };
}

const ids = (engine: VtesEngine): string[] => engine.decision()!.options.map((o) => o.id);
const offers = (engine: VtesEngine, prefix: string): boolean => ids(engine).some((id) => id.startsWith(prefix));

/** Trophy: Chosen on V1, accepted: "that vampire becomes Sabbat". */
function chosen(state: GameState, engine: VtesEngine): void {
  must(state, "V1").attached.push(entry("k1", "Trophy: Chosen"));
  const trophy = must(state, "V1").attached.at(-1)!;
  testRegistry["Trophy: Chosen"]!.onTrophyAwarded!(trophy, "V1", engine as never);
  engine.choose("choice:Trophy: Chosen:k1:chosen:accept");
}

/** Alice calls Anarchist Uprising with V2, and Alice's options in the
 *  polling step. */
function polling(edit: (s: GameState) => void): string[] {
  const state = threeSeatGame();
  state.seats[0]!.minions.push(makeMinion("V2", "Alice", { sect: "anarch" }));
  state.seats[0]!.hand = [{ id: "au", name: "Anarchist Uprising" }];
  edit(state);
  const engine = new VtesEngine(state, testRegistry);
  engine.choose(ids(engine).find((id) => id.startsWith("play:Anarchist Uprising") && id.includes("V2"))!);
  for (let i = 0; i < 60; i++) {
    const dp = engine.decision()!;
    if (dp.window === "referendum.polling" && dp.seat === "Alice") return dp.options.map((o) => o.id);
    engine.choose("pass");
  }
  throw new Error("never reached Alice's vote");
}

describe("which sect a title fits (pp. 39–40)", () => {
  it.each<[VampireTitle, Sect | null]>([
    ["primogen", "camarilla"],
    ["prince", "camarilla"],
    ["justicar", "camarilla"],
    ["innerCircle", "camarilla"],
    ["bishop", "sabbat"],
    ["archbishop", "sabbat"],
    ["priscus", "sabbat"],
    ["cardinal", "sabbat"],
    ["regent", "sabbat"],
    ["baron", "anarch"],
    ["magaji", "laibon"],
    ["kholo", "laibon"],
    ["votes1", null],
    ["votes2", null],
  ])("%s: %s", (title, sect) => {
    for (const s of ["camarilla", "sabbat", "anarch", "independent", "laibon"] as const) {
      const fits = sect === null || s === sect;
      expect(titleFitsSect(s, title), s).toBe(fits);
      expect(effectiveTitle(makeMinion("X", "Alice", { title, sect: s })), s).toBe(fits ? title : null);
    }
  });
});

describe("a prince made Sabbat by Trophy: Chosen", () => {
  function made(): { state: GameState; engine: VtesEngine } {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { sect: "camarilla", title: "prince", titleCity: "Paris", capacity: 8, blood: 4 });
    const engine = new VtesEngine(state, testRegistry);
    expect(effectiveTitle(must(state, "V1"))).toBe("prince");
    expect(titleContestKey(must(state, "V1"))).toBe("city:paris");
    chosen(state, engine);
    return { state, engine };
  }

  it("keeps the title on the card, and gets nothing from it: no title, no city", () => {
    const { state } = made();
    const v1 = must(state, "V1");
    expect(v1).toMatchObject({ sect: "sabbat", title: "prince", titleCity: "Paris" });
    expect(effectiveTitle(v1)).toBeNull();
    expect(titleContestKey(v1)).toBeNull();
  });

  it("gets the title back when the sect fits again", () => {
    const { state, engine } = made();
    engine.changeSect("V1", "camarilla");
    expect(effectiveTitle(must(state, "V1"))).toBe("prince");
    expect(titleContestKey(must(state, "V1"))).toBe("city:paris");
  });

  it("casts no vote in a referendum; the same prince, still Camarilla, does", () => {
    const prince = (sect: Sect) => (s: GameState) => Object.assign(must(s, "V1"), { sect, title: "prince" });
    expect(polling(prince("camarilla")).some((id) => id.startsWith("vote:V1:"))).toBe(true);
    expect(polling(prince("sabbat")).some((id) => id.startsWith("vote:V1:"))).toBe(false);
  });

  it("can't play a card that requires a prince", () => {
    const play = (sect: Sect): boolean => {
      const state = threeSeatGame();
      Object.assign(must(state, "V1"), { sect, title: "prince", blood: 4, clan: "Ventrue" });
      state.seats[0]!.hand = [{ id: "br", name: "Beyond Reproach" }];
      return offers(new VtesEngine(state, testRegistry), "play:Beyond Reproach");
    };
    expect(play("camarilla")).toBe(true);
    expect(play("sabbat")).toBe(false);
  });
});

describe("ballots, and a card's own ruling", () => {
  const ballots = (sect: Sect, gratiano: boolean): string[] =>
    polling((s) => {
      const v1 = must(s, "V1");
      Object.assign(v1, { title: "priscus", sect });
      if (!gratiano) return;
      const e = testRegistry["Gratiano (G2)"]!.cryptEntry!();
      v1.attached.push({ ...entry("V1", "Gratiano (G2)"), statics: e.statics, tags: e.tags });
    }).filter((id) => id.startsWith("vote:ballot:V1:for"));

  it("a priscus who leaves the Sabbat has no ballot", () => {
    expect(ballots("sabbat", false)).toHaveLength(1);
    expect(ballots("anarch", false)).toHaveLength(0);
  });

  it("Gratiano keeps his own 1 ballot [LSJ 20040519]", () => {
    expect(ballots("anarch", true)).toHaveLength(1);
  });
});

describe("contests (p. 39)", () => {
  /** V1's title is dormant; Bob's W claims the same city. */
  function rivals(city: string): GameState {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { sect: "anarch", title: "prince", titleCity: "Paris" });
    Object.assign(must(state, "W"), { sect: "camarilla", title: "prince", titleCity: city });
    new VtesEngine(state, testRegistry).decision();
    return state;
  }

  it("a dormant title that somebody else claims is yielded for good, with no contest", () => {
    const state = rivals("Paris");
    expect(state.eventLog).toContainEqual({ type: "TitleYielded", minion: "V1", title: "prince" });
    expect(must(state, "V1").title).toBeNull();
    // Bob's prince isn't contested: he goes on being Prince of Paris.
    expect(effectiveTitle(must(state, "W"))).toBe("prince");
    expect(must(state, "W").titleContest).toBeUndefined();
  });

  it("NEGATIVE: a claim to another city leaves it dormant", () => {
    const state = rivals("London");
    expect(must(state, "V1").title).toBe("prince");
    expect(state.eventLog.some((e) => e.type === "TitleYielded")).toBe(false);
  });

  it("two dormant titles claim nothing, so neither is yielded", () => {
    const state = threeSeatGame();
    for (const id of ["V1", "W"]) Object.assign(must(state, id), { sect: "anarch", title: "prince", titleCity: "Paris" });
    new VtesEngine(state, testRegistry).decision();
    expect(must(state, "V1").title).toBe("prince");
    expect(must(state, "W").title).toBe("prince");
  });

  it("a claim in a contest is yielded when its vampire's sect stops fitting", () => {
    const state = threeSeatGame();
    for (const id of ["V1", "W"]) Object.assign(must(state, id), { sect: "camarilla", title: "prince", titleCity: "Paris" });
    const engine = new VtesEngine(state, testRegistry);
    engine.decision();
    expect(must(state, "V1").titleContest).toBeDefined();
    engine.changeSect("V1", "anarch");
    engine.decision();
    expect(must(state, "V1").titleContest).toBeUndefined();
    expect(state.eventLog).toContainEqual({ type: "TitleYielded", minion: "V1", title: "prince" });
    expect(must(state, "W").titleContest).toBeDefined();
  });

  it("a new title replaces the dormant one", () => {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { sect: "anarch", title: "prince", titleCity: "Paris" });
    new VtesEngine(state, testRegistry).emit({ type: "TitleGranted", minion: "V1", title: "baron", city: "Boston" });
    expect(must(state, "V1")).toMatchObject({ title: "baron", titleCity: "Boston" });
  });
});

describe("what goes with the title", () => {
  it("a Praxis Seizure's extra capacity goes with the prince's title [TOM 19960210]", () => {
    const state = threeSeatGame();
    const v1 = must(state, "V1");
    Object.assign(v1, { sect: "camarilla", clan: "Tremere", title: "prince", capacity: 6 });
    v1.attached.push(entry("ps", "Praxis Seizure: Athens", { statics: { capacityBonusIfClan: { clan: "Tremere", amount: 1, whileTitle: "prince" } } }));
    expect(capacityOf(v1)).toBe(7);
    v1.sect = "sabbat";
    expect(capacityOf(v1)).toBe(6);
  });

  it("the built Praxis Seizures say so themselves", () => {
    const riders = Object.entries(testRegistry)
      .filter(([name]) => name.startsWith("Praxis Seizure"))
      .map(([, h]) => JSON.stringify(h.permanentStatics ?? {}))
      .filter((s) => s.includes("capacityBonusIfClan"));
    for (const s of riders) expect(s).toContain(`"whileTitle":"prince"`);
  });

  it("a burned vampire's next life has its printed sect and title", () => {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { sect: "camarilla", title: "prince" });
    const engine = new VtesEngine(state, testRegistry);
    engine.changeSect("V1", "anarch");
    engine.burnMinion("V1");
    const heap = state.seats[0]!.ashHeap ?? [];
    expect(JSON.stringify(heap)).toContain(`"sect":"camarilla"`);
    expect(JSON.stringify(heap)).not.toContain(`"sect":"anarch"`);
  });
});

describe("what the table sees", () => {
  it("another seat's view of a face-up vampire has the sect, the printed sect, and the title", () => {
    const state = threeSeatGame();
    Object.assign(must(state, "V1"), { sect: "camarilla", title: "prince" });
    new VtesEngine(state, testRegistry).changeSect("V1", "anarch");
    expect(findMinion(redactFor(state, "Bob"), "V1")).toMatchObject({
      sect: "anarch",
      printedSect: "camarilla",
      title: "prince",
    });
  });

  it("a card that asks for a non-titled vampire takes one whose title is dormant (Go Anarch)", () => {
    for (const sect of ["camarilla", "sabbat"] as const) {
      const state = threeSeatGame();
      Object.assign(must(state, "V1"), { sect, title: "prince" });
      state.seats[0]!.hand = [{ id: "ga", name: "Go Anarch" }];
      expect(offers(new VtesEngine(state, testRegistry), "play:Go Anarch"), sect).toBe(sect === "sabbat");
    }
  });
});
