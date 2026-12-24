/**
 * The grouped choice grid (docs/table-bars-design.md §2a). What matters most:
 * every option is in exactly one tile, and no hidden card is named.
 */

import { describe, expect, it } from "vitest";
import playtestDecks from "../../config/playtest-decks.json";
import type { DecisionPoint, GameState, LegalOption } from "../../src/engine/index.ts";
import { VtesEngine, redactFor, rngInt } from "../../src/engine/index.ts";
import { askFor } from "../../src/ui/bars.ts";
import { answerWording, groupCardMenu, groupChoices, type ChoiceGroup } from "../../src/ui/choices.ts";
import type { DeckDef } from "../../src/ui/decks.ts";
import { LocalTransport } from "../../src/ui/transport.ts";
import { makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const config = playtestDecks as unknown as { decks: DeckDef[] };

function table(): GameState {
  const state = threeSeatGame();
  const [alice, bob] = state.seats;
  alice!.uncontrolled.push(
    { card: makeMinion("U1", "Alice", { name: "Mora", capacity: 7 }), counters: 1 },
    { card: makeMinion("U2", "Alice", { name: "Lenelle", capacity: 6 }), counters: 0 },
  );
  bob!.uncontrolled.push({ card: makeMinion("U3", "Bob", { name: "Secret Sire" }), counters: 2 });
  bob!.minions[0]!.locked = true;
  bob!.minions[1]!.title = "prince";
  return state;
}

const dpOf = (options: LegalOption[], seat = "Alice"): DecisionPoint => ({
  seq: 1,
  seat,
  window: "choice",
  options,
});

const groupsFor = (options: LegalOption[], state = table()): ChoiceGroup[] =>
  groupChoices(state, dpOf(options), options, "Alice");

const answer = (target: string): LegalOption => ({
  id: `choice:X:${target}`,
  kind: "answerChoice",
  label: `X: lock ${target}`,
  params: { minion: target },
});

function expectAllOnce(groups: ChoiceGroup[], options: LegalOption[]): void {
  const ids = groups.flatMap((g) => g.tiles.map((t) => t.option.id));
  expect([...ids].sort()).toEqual(options.map((o) => o.id).sort());
  for (const g of groups) {
    expect(g.tiles.length).toBeGreaterThan(0);
    expect(g.label).not.toBe("");
    for (const t of g.tiles) {
      expect(t.title, t.option.id).not.toBe("");
      expect(`${t.title} ${t.detail ?? ""}`, t.option.id).not.toMatch(/undefined|\[object|\b\w+:\w+:/);
    }
  }
}

const read = (groups: ChoiceGroup[]): string =>
  JSON.stringify(groups.map((g) => [g.label, g.note, g.tiles.map((t) => [t.title, t.detail, t.card])]));

describe("groupChoices", () => {
  it("groups the influence phase by what each choice does", () => {
    const options: LegalOption[] = [
      { id: "pass", kind: "pass", label: "End influence phase" },
      { id: "inf:add:U1", kind: "transferToVampire", label: "a", minion: "U1", transfers: 1 },
      { id: "inf:take:U1", kind: "transferToPool", label: "b", minion: "U1", transfers: 2 },
      { id: "inf:add:U2", kind: "transferToVampire", label: "c", minion: "U2", transfers: 1 },
      { id: "inf:draw", kind: "cryptDraw", label: "d" },
    ];
    const groups = groupsFor(options);
    expectAllOnce(groups, options);
    expect(groups.map((g) => g.label)).toEqual([
      "Move pool to a vampire",
      "Take pool back",
      "Draw",
      "Move on",
    ]);
    expect(groups[0]!.tiles[0]).toMatchObject({ title: "Mora", detail: "1 of 7 blood", card: "Mora" });
    expect(groups[1]!.tiles[0]).toMatchObject({ title: "Take back from Mora", detail: "1 blood there" });
  });

  it("groups a choice among cards by player, you first", () => {
    const options = [answer("W"), answer("V1"), answer("M")];
    const groups = groupsFor(options);
    expectAllOnce(groups, options);
    expect(groups.map((g) => [g.label, g.note])).toEqual([
      ["You", null],
      ["Bob", "your prey"],
    ]);
    // No shared wording is known for "lock", so the engine's label stays.
    expect(groups[1]!.tiles.map((t) => t.title)).toEqual(["X: lock W", "X: lock M"]);
    expect(groups[1]!.tiles[0]!.detail).toContain("Locked");
    expect(groups[1]!.tiles[1]!.detail).toContain("Prince");
  });

  it("trims only the wording that the question takes over", () => {
    const burn = (who: string): LegalOption =>
      ({ ...answer(who), label: `Smiling Jack: Burn 1 blood from ${who} (1 left)` }) as LegalOption;
    const options = [burn("W"), burn("M")];
    expect(answerWording(options)!.q).toBe("Smiling Jack: burn 1 blood from whom?");
    expect(groupsFor(options)[0]!.tiles.map((t) => t.title)).toEqual(["W (1 left)", "M (1 left)"]);
    const discard = { ...answer("c1"), label: "Discard down to hand size: Majesty" } as LegalOption;
    expect(answerWording([discard])!.q).toBe("Discard which card to reach hand size?");
    expect(answerWording([...options, discard])).toBeNull();
  });

  it("titles a directed hunt as a theft", () => {
    const options: LegalOption[] = [
      { id: "h", kind: "takeAction", label: "V1: hunt", minion: "V1", action: "hunt", targetMinion: "W" },
    ];
    expect(groupsFor(options)[0]!.tiles[0]!.title).toBe("Hunt: steal blood from W");
  });

  it("leaves off a vampire's group unless two cards would read the same", () => {
    const state = table();
    state.seats[1]!.minions[0]!.name = "Ryan (G6)";
    const [w, m] = state.seats[1]!.minions;
    m!.name = "Tom (G2)";
    const block = (minion: string): LegalOption =>
      ({ id: minion, kind: "declareBlock", label: "b", minion, intercept: 0, stealth: 0, wouldSucceed: true, toll: 0 });
    const tiles = () => groupsFor([block(w!.id), block(m!.id)], state)[0]!.tiles;
    expect(tiles().map((t) => [t.title, t.card])).toEqual([
      ["Ryan", "Ryan (G6)"],
      ["Tom", "Tom (G2)"],
    ]);
    m!.name = "Ryan (G2)";
    expect(tiles().map((t) => t.title)).toEqual(["Ryan (G6)", "Ryan (G2)"]);
  });

  it("splits votes into for and against", () => {
    const vote = (source: string, inFavor: boolean): LegalOption => ({
      id: `vote:${source}:${inFavor}`,
      kind: "castVote",
      label: `${source === "edge" ? "The Edge" : source}: 1 vote ${inFavor ? "for" : "against"}`,
      source,
      count: 1,
      inFavor,
    });
    const options = [vote("edge", true), vote("edge", false), vote("V1", true), vote("V1", false)];
    const groups = groupsFor(options);
    expectAllOnce(groups, options);
    expect(groups.map((g) => g.label)).toEqual(["Vote for", "Vote against"]);
    expect(groups[0]!.tiles[0]).toMatchObject({ title: "The Edge", detail: "1 vote for" });
  });

  it("says why a block would fail", () => {
    const options: LegalOption[] = ["W", "M"].map((minion) => ({
      id: `block:${minion}`,
      kind: "declareBlock",
      label: "b",
      minion,
      intercept: 0,
      stealth: 1,
      wouldSucceed: minion === "M",
      toll: 0,
    }));
    const [block] = groupsFor(options);
    expect(block!.label).toBe("Block with");
    expect(block!.tiles[0]!.detail).toBe("Fails now: intercept 0, stealth 1");
    expect(block!.tiles[1]!.detail).toBe("Would succeed now");
  });

  it("drops the group's word from a strike", () => {
    const options: LegalOption[] = [
      { id: "strike:hand", kind: "chooseStrike", label: "Hand strike", strike: "hand" },
      { id: "strike:dodge", kind: "chooseStrike", label: "Strike: dodge", strike: "dodge" },
    ];
    const [strikes] = groupsFor(options);
    expect(strikes!.label).toBe("Choose your strike");
    expect(strikes!.tiles.map((t) => t.title)).toEqual(["Hand strike", "Dodge"]);
  });

  it("merges headings that would each hold one tile", () => {
    const options: LegalOption[] = [
      { id: "edge", kind: "gainEdgePool", label: "Gain 1 pool from the Edge" },
      { id: "withdraw", kind: "announceWithdrawal", label: "Announce withdrawal" },
      { id: "press", kind: "usePress", label: "Press to continue", toContinue: true },
    ];
    const groups = groupsFor(options);
    expectAllOnce(groups, options);
    expect(groups.map((g) => g.label)).toEqual(["Your choices"]);
  });

  it("tells identical tiles apart", () => {
    const options: LegalOption[] = ["a", "b"].map((id) => ({
      id,
      kind: "usePress",
      label: "Press",
      toContinue: true,
    }));
    const tiles = groupsFor(options)[0]!.tiles;
    expect(tiles[0]!.detail).not.toBe(tiles[1]!.detail);
  });

  it("never names a face-down card", () => {
    const options: LegalOption[] = [
      { ...answer("U3"), label: "X: burn Secret Sire" } as LegalOption,
      answer("V1"),
      { id: "add", kind: "transferToVampire", label: "Move 1 pool onto Secret Sire", minion: "U3", transfers: 1 },
    ];
    for (const state of [table(), redactFor(table(), "Alice")]) {
      for (const groups of [groupsFor(options, state), groupCardMenu(state, options, "Alice")]) {
        expectAllOnce(groups, options);
        expect(read(groups)).not.toContain("Secret Sire");
      }
    }
  });
});

describe("groupCardMenu", () => {
  it("leaves the card's name to the header", () => {
    const options: LegalOption[] = [
      { id: "bleed:V1", kind: "takeAction", label: "V1: bleed Bob for 1", minion: "V1", action: "bleed", bleed: 1 },
      { id: "hunt:V1", kind: "takeAction", label: "V1: hunt", minion: "V1", action: "hunt", gain: 1 },
      { id: "ab", kind: "useAbility", label: "V1: unlock", source: "V1", params: {} },
    ];
    const groups = groupCardMenu(table(), options, "Alice");
    expectAllOnce(groups, options);
    expect(groups.map((g) => g.label)).toEqual(["Actions", "Card text"]);
    expect(groups[0]!.tiles.map((t) => t.title)).toEqual(["Bleed Bob", "Hunt"]);
    expect(groups[1]!.tiles[0]!.title).toBe("Unlock");
  });

  it("lists Become Anarch with the vampire's other basic actions, with its cost", () => {
    const state = table();
    const engine = new VtesEngine(state, testRegistry);
    const all = engine.decision()!.options;
    const options = all.filter((o) => "minion" in o && o.minion === "V1");
    const groups = groupCardMenu(state, options, "Alice");
    expectAllOnce(groups, options);
    const actions = groups.find((g) => g.label === "Actions")!;
    expect(actions.tiles.map((t) => [t.title, t.detail])).toContainEqual(["Become Anarch", "Costs 2 blood"]);
    expect(actions.tiles.map((t) => t.title)).toContain("Hunt");
    // The list of every choice names who it is for, in the same group.
    const list = groupsFor(all, state).find((g) => g.label === "Actions")!;
    expect(list.tiles.map((t) => t.title)).toContain("V1: become Anarch");
  });

  it("says when a target's title is dormant (p. 39)", () => {
    const state = table();
    state.seats[1]!.minions[1]!.sect = "sabbat";
    const tiles = groupsFor([answer("W"), answer("V1"), answer("M")], state).flatMap((g) => g.tiles);
    expect(tiles.find((t) => t.option.id === "choice:X:M")!.detail).toContain("Prince (dormant)");
  });
});

describe("over played games", () => {
  it("uses every option once, as each seat sees it", () => {
    let answered = 0;
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const t = new LocalTransport({ setup: { decks: config.decks, seed, maxTurns: 12 } });
      const rng = { rngState: seed };
      for (let i = 0; i < 500; i++) {
        const dp = t.decision();
        if (!dp) break;
        const state = redactFor(t.view(), dp.seat);
        const groups = groupChoices(state, dp, dp.options, dp.seat);
        expectAllOnce(groups, dp.options);
        // Each answer's verb is on its tile or in the question.
        for (const tile of groups.flatMap((g) => g.tiles)) {
          if (tile.option.kind !== "answerChoice") continue;
          const body = tile.option.label.startsWith("Discard down")
            ? tile.option.label
            : tile.option.label.replace(/^[^:]+: /, "");
          const said = `${askFor(state, dp).q} ${tile.title} ${tile.detail ?? ""}`.toLowerCase();
          expect(said, tile.option.label).toContain(body.split(" ")[0]!.toLowerCase());
          answered++;
        }
        expectAllOnce(groupCardMenu(state, dp.options, dp.seat), dp.options);
        // Passing less often than chance reaches more of the game.
        const moves = dp.options.filter((o) => o.kind !== "pass");
        const pool = moves.length > 0 && rngInt(rng, 3) > 0 ? moves : dp.options;
        void t.choose(pool[rngInt(rng, pool.length)]!.id);
      }
    }
    expect(answered).toBeGreaterThan(0);
  }, 20_000);
});
