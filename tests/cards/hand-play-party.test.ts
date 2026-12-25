/**
 * The timing reader, widened: §9.6 pattern A (docs/hand-play-design.md,
 * built 0.12.39). "Only usable if a younger vampire is acting", "…if an
 * ally or younger vampire attempts to block": a condition on the acting
 * minion or the blocker, carried by `CardMode.actingIf` / `blockerIf` and
 * asked once per candidate in the modifier and reaction compiler, so a
 * built card can use it too. "Younger" compares with the minion playing
 * the card (p. 5).
 *
 * Each case has its negative: the same card, the same window, a party that
 * fails the condition, and the card is not offered.
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogFile } from "../../src/cards/catalog.ts";
import { handSpecFor, registryFor } from "../../src/cards/effects/handplay.ts";
import type { DecisionPoint, GameState, HandCardDef, MinionState } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { indexCatalog } from "../../src/ui/deckbuild.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { runTrace, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

type HandMode = HandCardDef["modes"][number];

function def(name: string, types: string[], modes: Array<Partial<HandMode>>, extra: Partial<HandCardDef> = {}): HandCardDef {
  return {
    name,
    types,
    poolCost: 0,
    bloodCost: 0,
    modes: modes.map((m) => ({ level: "basic", disciplines: [], directed: false, bleed: false, ...m })),
    requiresClans: [],
    requiresSects: [],
    requiresTitles: [],
    requiresTitled: false,
    text: "",
    ...extra,
  };
}

function find(state: GameState, id: string): MinionState {
  const m = state.seats.flatMap((s) => s.minions).find((x) => x.id === id);
  if (!m) throw new Error(`no minion ${id}`);
  return m;
}

const engineFor = (state: GameState): VtesEngine => new VtesEngine(state, registryFor(state, testRegistry));
const ids = (dp: DecisionPoint): string[] => dp.options.map((o) => o.id);
const offered = (dp: DecisionPoint, card: string): boolean =>
  dp.options.some((o) => o.kind === "playCard" && o.name === card);
const busy = (state: GameState): boolean => state.frames.some((f) => f.kind === "action" || f.kind === "cardPlay");

/** Pass, Done, a hand strike or end the press until the action is over,
 *  returning every decision seen; `pick` may answer one first. */
function walk(engine: VtesEngine, state: GameState, pick?: (dp: DecisionPoint) => string | undefined): DecisionPoint[] {
  const seen: DecisionPoint[] = [];
  for (let i = 0; i < 400 && busy(state); i++) {
    const dp = engine.decision()!;
    seen.push(dp);
    const answer =
      pick?.(dp) ??
      ["pass", "strike:hand", "press:end"].find((id) => ids(dp).includes(id)) ??
      dp.options.find((o) => o.id.endsWith(":hand:done"))?.id;
    if (!answer) throw new Error(`${dp.seat} in ${dp.window}: ${ids(dp).join(", ")}`);
    engine.choose(answer);
  }
  return seen;
}

describe("actingIf: who is acting", () => {
  const card = "Hand Younger Acting";
  function bleedAtBob(actorCapacity: number): DecisionPoint[] {
    const state = threeSeatGame();
    state.handPlay = { cards: { [card]: def(card, ["Reaction"], [{}], { timing: ["actingYounger"] }) } };
    state.seats[1]!.hand = [{ id: "h1", name: card }];
    Object.assign(find(state, "V1"), { capacity: actorCapacity });
    Object.assign(find(state, "W"), { capacity: 6 });
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    return walk(engine, state);
  }

  it("offers the reaction against a younger actor, and not against an older one", () => {
    expect(bleedAtBob(3).some((dp) => dp.seat === "Bob" && offered(dp, card))).toBe(true);
    const older = bleedAtBob(9);
    // Bob was asked, so "not offered" is about the condition, not the window.
    expect(older.some((dp) => dp.seat === "Bob")).toBe(true);
    expect(older.some((dp) => offered(dp, card))).toBe(false);
  });
});

describe("blockerIf: who attempts the block", () => {
  const card = "Hand Ally Or Younger Blocks";
  function blockedBleed(blockerCapacity: number): DecisionPoint[] {
    const state = threeSeatGame();
    state.handPlay = { cards: { [card]: def(card, ["Action Modifier"], [{}], { timing: ["blockerAllyOrYounger"] }) } };
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    Object.assign(find(state, "V1"), { capacity: 6 });
    Object.assign(find(state, "W"), { capacity: blockerCapacity, blood: blockerCapacity });
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    let blocked = false;
    const seen = walk(engine, state, (dp) => {
      if (!blocked && ids(dp).includes("block:W")) {
        blocked = true;
        return "block:W";
      }
      return undefined;
    });
    expect(blocked, "W was offered the block").toBe(true);
    return seen;
  }

  it("offers the modifier when a younger vampire blocks, and not when an older one does", () => {
    expect(blockedBleed(3).some((dp) => dp.seat === "Alice" && offered(dp, card))).toBe(true);
    const older = blockedBleed(9);
    expect(older.some((dp) => dp.seat === "Alice")).toBe(true);
    expect(older.some((dp) => offered(dp, card))).toBe(false);
  });

  it("is not offered with no block attempt at all", () => {
    const state = threeSeatGame();
    state.handPlay = { cards: { [card]: def(card, ["Action Modifier"], [{}], { timing: ["blockerAllyOrYounger"] }) } };
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    const seen = walk(engine, state);
    expect(seen.some((dp) => dp.seat === "Alice")).toBe(true);
    expect(seen.some((dp) => offered(dp, card))).toBe(false);
  });
});

describe("actionIf: what kind of action (§9.6 pattern B, 0.12.40)", () => {
  function offeredOn(action: "bleed:V1" | "hunt:V1", timing: NonNullable<HandCardDef["timing"]>): boolean {
    const card = "Hand Action Kind";
    const state = threeSeatGame();
    state.handPlay = { cards: { [card]: def(card, ["Action Modifier"], [{}], { timing }) } };
    state.seats[0]!.hand = [{ id: "h1", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", action]]);
    const seen = walk(engine, state);
    // Alice was asked during her action either way.
    expect(seen.some((dp) => dp.seat === "Alice"), action).toBe(true);
    return seen.some((dp) => offered(dp, card));
  }

  it("an undirected-only modifier: on a hunt, never on a bleed", () => {
    expect(offeredOn("hunt:V1", ["actionUndirected"])).toBe(true);
    expect(offeredOn("bleed:V1", ["actionUndirected"])).toBe(false);
  });

  it("not during a bleed or political action: on a hunt, never on a bleed", () => {
    expect(offeredOn("hunt:V1", ["actionNotBleedOrPolitical"])).toBe(true);
    expect(offeredOn("bleed:V1", ["actionNotBleedOrPolitical"])).toBe(false);
  });

  it("an equip-only modifier is offered on neither", () => {
    expect(offeredOn("hunt:V1", ["actionEquip"])).toBe(false);
    expect(offeredOn("bleed:V1", ["actionEquip"])).toBe(false);
  });
});

describe("your minion's block (§9.6 pattern C, 0.12.41)", () => {
  /** Alice bleeds Bob; Bob's W attempts the block. Every decision seen. */
  function blockGame(defs: HandCardDef[], holder: 0 | 1, setup?: (s: GameState) => void): { seen: DecisionPoint[]; state: GameState } {
    const state = threeSeatGame();
    state.handPlay = { cards: Object.fromEntries(defs.map((d) => [d.name, d])) };
    state.seats[holder]!.hand = defs.map((d, i) => ({ id: `h${i}`, name: d.name }));
    setup?.(state);
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    let blocked = false;
    const seen = walk(engine, state, (dp) => {
      if (!blocked && ids(dp).includes("block:W")) {
        blocked = true;
        return "block:W";
      }
      return undefined;
    });
    expect(blocked, "W was offered the block").toBe(true);
    return { seen, state };
  }
  const offeredTo = (seen: DecisionPoint[], card: string): string[] => [
    ...new Set(seen.flatMap((dp) => dp.options.flatMap((o) => (o.kind === "playCard" && o.name === card && o.minion ? [o.minion] : [])))),
  ];

  it("not by a blocking minion: once W attempts the block, Bob's other vampire is offered it and W is not", () => {
    const card = "Hand Not By Blocker";
    const { seen } = blockGame([def(card, ["Reaction"], [{}], { timing: ["notByBlocker"] })], 1, (s) => {
      s.seats[1]!.minions.push({ ...find(s, "W"), id: "W2", name: "W2" });
    });
    // Before the attempt W is not a blocking minion, so it may be offered there.
    const blockIdx = seen.findIndex((dp) => ids(dp).includes("block:W"));
    const who = offeredTo(seen.slice(blockIdx + 1), card);
    expect(who).toContain("W2");
    expect(who).not.toContain("W");
  });

  it("a successful block: offered to the blocking vampire in the combat's first window, never in the action's windows", () => {
    const card = "Hand Successful Block";
    const { seen } = blockGame([def(card, ["Reaction"], [{}], { timing: ["successfulBlockByVampire"] })], 1);
    const where = [...new Set(seen.filter((dp) => offered(dp, card)).map((dp) => dp.window))];
    expect(where).toEqual(["combat.beforeRange"]);
    expect(offeredTo(seen, card)).toEqual(["W"]);
  });

  it("…and with 'blocks an ally or younger vampire', not when the actor is older", () => {
    const card = "Hand Blocks Younger";
    const mk = (actorCap: number): string[] =>
      offeredTo(
        blockGame([def(card, ["Reaction"], [{}], { timing: ["successfulBlockByVampire", "actingAllyOrYounger"] })], 1, (s) => {
          Object.assign(find(s, "W"), { capacity: 6, blood: 6 });
          Object.assign(find(s, "V1"), { capacity: actorCap });
        }).seen,
        card,
      );
    expect(mk(3)).toEqual(["W"]);
    expect(mk(9)).toEqual([]);
  });

  it("as announced OR during a block attempt; the plain as-announced card is not offered during the attempt", () => {
    const wide = "Hand Or Block";
    const plain = "Hand As Announced Only";
    const { seen, state } = blockGame(
      [
        def(wide, ["Action Modifier"], [{}], { timing: ["asAnnouncedOrBlockAttempt"] }),
        def(plain, ["Action Modifier"], [{}], { timing: ["asAnnounced"] }),
      ],
      0,
    );
    void state;
    const blockIdx = seen.findIndex((dp) => ids(dp).includes("block:W"));
    const after = seen.slice(blockIdx + 1).filter((dp) => dp.seat === "Alice");
    expect(after.length).toBeGreaterThan(0);
    expect(after.some((dp) => offered(dp, wide))).toBe(true);
    expect(after.some((dp) => offered(dp, plain))).toBe(false);
  });
});

describe("entering combat (§9.6 pattern D, 0.12.42)", () => {
  /** Alice's V1 (made an ally when `allyActor`) bleeds; Bob's W attempts
   *  the block. Every decision seen, and the index of the block. */
  function enterGame(def0: HandCardDef, holder: 0 | 1, allyActor: boolean, allyBlocker = false): { seen: DecisionPoint[]; blockIdx: number } {
    const state = threeSeatGame();
    state.handPlay = { cards: { [def0.name]: def0 } };
    state.seats[holder]!.hand = [{ id: "h0", name: def0.name }];
    if (allyActor) Object.assign(find(state, "V1"), { kind: "ally", capacity: 0, clan: null, sect: null, blood: 3 });
    if (allyBlocker) Object.assign(find(state, "W"), { kind: "ally", capacity: 0, clan: null, sect: null, blood: 3 });
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    let blocked = false;
    const seen = walk(engine, state, (dp) => {
      if (!blocked && ids(dp).includes("block:W")) {
        blocked = true;
        return "block:W";
      }
      return undefined;
    });
    expect(blocked, "W was offered the block").toBe(true);
    return { seen, blockIdx: seen.findIndex((dp) => ids(dp).includes("block:W")) };
  }
  const who = (seen: DecisionPoint[], card: string): string[] => [
    ...new Set(seen.flatMap((dp) => dp.options.flatMap((o) => (o.kind === "playCard" && o.name === card && o.minion ? [o.minion] : [])))),
  ];
  const gift = (n: string): HandCardDef =>
    def(n, ["Action Modifier", "Reaction"], [{}], { timing: ["aboutToEnterCombatWithAlly"] });

  it("about to enter combat with an ally: the blocker, as a reaction, when the actor is an ally", () => {
    const card = "Hand Gift Reaction";
    const r = enterGame(gift(card), 1, true);
    expect(who(r.seen.slice(r.blockIdx + 1), card)).toEqual(["W"]);
    expect(who(r.seen.slice(0, r.blockIdx + 1), card), "not before the attempt").toEqual([]);
  });

  it("NEGATIVE: not when the actor is a vampire", () => {
    const card = "Hand Gift Vampire";
    expect(who(enterGame(gift(card), 1, false).seen, card)).toEqual([]);
  });

  it("…and the actor, as a modifier, when the blocker is an ally; not when it is a vampire", () => {
    const card = "Hand Gift Modifier";
    const r = enterGame(gift(card), 0, false, true);
    expect(who(r.seen.slice(r.blockIdx + 1), card)).toEqual(["V1"]);
    expect(who(enterGame(gift(`${card} 2`), 0, false, false).seen, `${card} 2`)).toEqual([]);
  });

  it("another vampire you control enters combat: offered in round 1's first window to Bob's other minion, with combat ends", () => {
    const card = "Hand Legacy";
    const d = def(card, ["Reaction"], [{}], { timing: ["whenYourVampireEntersCombat"] });
    const r = enterGame(d, 1, false);
    const at = r.seen.filter((dp) => offered(dp, card));
    expect(at.length).toBeGreaterThan(0);
    expect([...new Set(at.map((dp) => dp.window))]).toEqual(["combat.beforeRange"]);
    expect(who(r.seen, card)).toEqual(["M"]);
    // The acting Methuselah's minions never react to it.
    const alice = enterGame(def(`${card} A`, ["Reaction"], [{}], { timing: ["whenYourVampireEntersCombat"] }), 0, false);
    expect(who(alice.seen, `${card} A`)).toEqual([]);
  });

  it("played, its window offers 'combat ends' and torpor for both combatants", () => {
    const card = "Hand Legacy Played";
    const state = threeSeatGame();
    state.handPlay = { cards: { [card]: def(card, ["Reaction"], [{}], { timing: ["whenYourVampireEntersCombat"] }) } };
    state.seats[1]!.hand = [{ id: "h0", name: card }];
    const engine = engineFor(state);
    runTrace(engine, [["Alice", "bleed:V1"]]);
    let blocked = false;
    let played = false;
    const seen = walk(engine, state, (dp) => {
      if (!blocked && ids(dp).includes("block:W")) {
        blocked = true;
        return "block:W";
      }
      const play = dp.options.find((o) => o.kind === "playCard" && o.name === card);
      if (!played && play) {
        played = true;
        return play.id;
      }
      return undefined;
    });
    expect(played).toBe(true);
    const tools = seen.find((dp) => ids(dp).some((id) => id.endsWith(":endcombat")));
    expect(tools, "a window with combat ends").toBeDefined();
    expect(ids(tools!).some((id) => id.endsWith(":torpor:V1"))).toBe(true);
    expect(ids(tools!).some((id) => id.endsWith(":torpor:W"))).toBe(true);
  });

  it("NEGATIVE: not when the minion of yours in the combat is an ally", () => {
    const card = "Hand Legacy Ally";
    const d = def(card, ["Reaction"], [{}], { timing: ["whenYourVampireEntersCombat"] });
    expect(who(enterGame(d, 1, false, true).seen, card)).toEqual([]);
  });
});

describe("a success payoff (§9.6 pattern E, 0.12.43)", () => {
  function afterGame(action: "hunt" | "bleed"): DecisionPoint[] {
    const card = "Hand Hunt Payoff";
    const state = threeSeatGame();
    state.handPlay = { cards: { [card]: def(card, ["Action Modifier"], [{}], { timing: ["afterSuccessfulHunt"] }) } };
    state.seats[0]!.hand = [{ id: "h0", name: card }];
    Object.assign(find(state, "V1"), { blood: 1 });
    const engine = engineFor(state);
    runTrace(engine, [["Alice", `${action}:V1`]]);
    return walk(engine, state);
  }

  it("after a successful hunt: offered to the actor after resolution", () => {
    const at = afterGame("hunt").filter((dp) => offered(dp, "Hand Hunt Payoff"));
    expect(at.length).toBeGreaterThan(0);
    expect([...new Set(at.map((dp) => dp.window))]).toEqual(["action.afterResolution"]);
  });

  it("NEGATIVE: not after a successful bleed", () => {
    expect(afterGame("bleed").some((dp) => offered(dp, "Hand Hunt Payoff"))).toBe(false);
  });
});

describe("who may play it (§9.6 pattern G, 0.12.45)", () => {
  const index6 = indexCatalog(catalogFile as unknown as CatalogFile);
  const real = (n: string): HandCardDef => {
    const c = index6.byName.get(n.toLowerCase())!;
    expect(c.status, n).not.toBe("playable");
    const v = handCardDef(c);
    if (!("def" in v)) throw new Error(`${n}: ${v.refused}`);
    return v.def;
  };

  it("Empowering the Puppet King: the superior line drops 'unlocked', the basic line keeps it", () => {
    const d = real("Empowering the Puppet King");
    const basic = d.modes.find((m) => m.level === "basic")!;
    const sup = d.modes.find((m) => m.level === "superior")!;
    expect(basic.timing).toEqual(expect.arrayContaining(["duringBleed", "byOtherUnlocked"]));
    expect(sup.timing).toEqual(expect.arrayContaining(["duringBleed", "byOther"]));
    expect(sup.timing).not.toContain("byOtherUnlocked");
    expect(d.timing ?? []).toEqual([]);
  });

  it("…played: a LOCKED other vampire of Alice's is offered the superior line only, on a bleed", () => {
    const d = real("Empowering the Puppet King");
    const run = (action: "bleed" | "hunt"): string[] => {
      const state = threeSeatGame();
      state.handPlay = { cards: { [d.name]: d } };
      state.seats[0]!.hand = [{ id: "h0", name: d.name }];
      state.seats[0]!.minions.push({ ...find(state, "V1"), id: "V2", name: "V2", locked: true, disciplines: { dom: "superior" } });
      const engine = engineFor(state);
      runTrace(engine, [["Alice", `${action}:V1`]]);
      return [...new Set(walk(engine, state).flatMap((dp) => dp.options.flatMap((o) => (o.kind === "playCard" && o.name === d.name ? [`${o.minion}:${o.mode}`] : []))))];
    };
    expect(run("bleed")).toEqual(["V2:superior"]);
    expect(run("hunt")).toEqual([]);
  });

  it("Shroud of Night: ', not usable during a bleed action' is the basic line's, and only its", () => {
    // Bundle G's wave G3 built it, and no unbuilt card prints this clause, so
    // its own text is read as an unbuilt card.
    const c = index6.byName.get("shroud of night")!;
    expect(c.status).toBe("playable");
    const v = handCardDef({ ...c, status: "absent" });
    if (!("def" in v)) throw new Error(`Shroud of Night: ${v.refused}`);
    const d = v.def;
    expect(d.modes.find((m) => m.level === "basic")!.timing).toEqual(["notDuringBleed"]);
    expect(d.modes.find((m) => m.level === "superior")!.timing ?? []).toEqual([]);
  });
});

describe("the reader, on the real cards", () => {
  it("admits the pattern E card, and Scrying of Secrets with its look at a library", () => {
    const index5 = indexCatalog(catalogFile as unknown as CatalogFile);
    const verdict = (n: string): string => {
      const c = index5.byName.get(n.toLowerCase())!;
      expect(c.status, n).not.toBe("playable");
      const v = handCardDef(c);
      return "def" in v ? "admitted" : v.refused;
    };
    expect(verdict("Dirty Little Secrets")).toBe("admitted");
    // §13.3 (0.13.43): the `lookLibrary` tool carries its look. Bundle E's
    // wave E8 built the card, so its own text is read as an unbuilt card.
    const scrying = index5.byName.get("scrying of secrets")!;
    expect(scrying.status).toBe("playable");
    expect("def" in handCardDef({ ...scrying, status: "absent" })).toBe(true);
    // §9.6 pattern F (0.12.44): its automatic-pass sentence now reads, and
    // the vote bar it places on the actor, which nothing enforces by hand,
    // refuses it instead. Bundle I built the card, so it is read as unbuilt.
    const confusion = index5.byName.get("confusion of the eye")!;
    expect(confusion.status).toBe("playable");
    const read = handCardDef({ ...confusion, status: "absent" });
    expect("refused" in read && read.refused).toMatch(
      /restricts an opponent[^"]*"The acting vampire cannot cast any votes/,
    );
  });

  it("admits the pattern D cards", () => {
    const index4 = indexCatalog(catalogFile as unknown as CatalogFile);
    for (const n of ["Gift of Sleep", "Legacy of Power"]) {
      const c = index4.byName.get(n.toLowerCase())!;
      expect(c.status, n).not.toBe("playable");
      const v = handCardDef(c);
      expect("def" in v ? "admitted" : v.refused, n).toBe("admitted");
    }
  });

  it("admits the pattern C cards, and reads Nightshades' superior line as announced or during a block attempt", () => {
    const index3 = indexCatalog(catalogFile as unknown as CatalogFile);
    const defOf = (n: string): HandCardDef => {
      const c = index3.byName.get(n.toLowerCase())!;
      expect(c.status, n).not.toBe("playable");
      const v = handCardDef(c);
      if (!("def" in v)) throw new Error(`${n}: ${v.refused}`);
      return v.def;
    };
    // Babble left this list when wave F4 built it (malkavian-design §9).
    for (const n of ["Peacemaker", "Watch Commander", "Veil of Silence", "Hard Case"]) defOf(n);
    const night = defOf("Nightshades");
    const sup = night.modes.find((m) => m.level === "superior")!;
    const basic = night.modes.find((m) => m.level === "basic")!;
    expect(sup.timing).toContain("asAnnouncedOrBlockAttempt");
    expect(sup.timing).not.toContain("asAnnounced");
    expect(basic.timing).toContain("asAnnounced");
  });

  it("admits the pattern B cards", () => {
    const index2 = indexCatalog(catalogFile as unknown as CatalogFile);
    for (const n of ["Din of the Damned", "Smoke and Mirrors", "The Guruhi Are the Land", "Hag's Wrinkles", "Ophidian Gaze", "Detect Authority", "Shroud Mastery", "Tainted Spring", "Shroudsight"]) {
      const c = index2.byName.get(n.toLowerCase())!;
      expect(c.status, n).not.toBe("playable");
      expect("def" in handCardDef(c), n).toBe(true);
    }
  });
  const index = indexCatalog(catalogFile as unknown as CatalogFile);
  const read = (name: string): HandCardDef => {
    const c = index.byName.get(name.toLowerCase())!;
    expect(c.status, `${name} must be unbuilt`).not.toBe("playable");
    const v = handCardDef(c);
    if (!("def" in v)) throw new Error(`${name}: ${v.refused}`);
    return v.def;
  };

  it("admits the pattern A cards", () => {
    for (const n of ["Truth in Ink", "Mole's Tunneling", "Mental Maze", "Phantom Speaker"]) {
      expect(read(n).name).toBe(n);
    }
    // The Kiss of Ra is built since Bundle H's wave H7. Its line is still
    // read, and no unbuilt card prints it.
    const kiss = handCardDef(index.byName.get("the kiss of ra")!);
    if (!("def" in kiss)) throw new Error(kiss.refused);
    expect(kiss.def.timing).toEqual(["blockerNoFortitude"]);
  });

  it("Faerie Wards, refused 0.12.56 to 0.12.93, is dealt: its superior line's 'does not unlock as normal' is the skipUnlock tool (§12.6)", () => {
    const v = handCardDef(index.byName.get("faerie wards")!);
    if ("refused" in v) throw new Error(`Faerie Wards refused: ${v.refused}`);
    expect(v.def.modes.map((m) => m.skipUnlock)).toEqual([undefined, undefined, true]);
    // Psychomachia's "takes 1 unpreventable environmental damage" is dealt
    // since 0.12.93 (§12.2): on its superior line only.
    const p = handCardDef(index.byName.get("psychomachia")!);
    expect("refused" in p ? p.refused : "dealt").toBe("dealt");
    if ("refused" in p) throw new Error("Psychomachia should be dealt");
    expect(p.def.modes.map((m) => m.damage)).toEqual([undefined, undefined, { amount: 1 }]);
  });

  it("puts a line's condition on that line only (Phantom Speaker's [mel] bar)", () => {
    const spec = handSpecFor(read("Phantom Speaker"));
    const withBar = spec.modes.filter((m) => m.blockerIf !== undefined);
    expect(withBar.length).toBeGreaterThan(0);
    expect(withBar.every((m) => m.blockerIf?.notOlder === true && m.blockerIf?.ifAny === true)).toBe(true);
    // The [chi] line prints no bar.
    expect(spec.modes.some((m) => m.blockerIf === undefined)).toBe(true);
  });
});
