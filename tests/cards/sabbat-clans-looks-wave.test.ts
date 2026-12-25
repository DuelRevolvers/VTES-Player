/**
 * Bundle I, wave I7 (docs/sabbat-clans-design.md §8): hidden cards and
 * Marijava. Kendrick (200771), Courier (100434), Steam Tunnels (101868), and
 * Marijava Thuggee (101165).
 *
 * It starts in Alice's turn. Her prey is Bob (W and M), and Carol (N) is her
 * predator. Each look is checked for what it tells the seat that looked, and
 * for telling nobody else: the views, the frames, both logs, the options'
 * IDs, and what multiplayer sends. `tests/ai/information-boundary.test.ts`
 * checks the bots' view again.
 */

import { describe, expect, it } from "vitest";
import { HeuristicAgent } from "../../src/ai/heuristic.ts";
import { redactFor, viewFor } from "../../src/engine/agent.ts";
import { currentIntercept } from "../../src/engine/derived.ts";
import type { ActionFrame, GameState, LegalOption, VtesEngine } from "../../src/engine/index.ts";
import { AliasBook } from "../../src/net/aliases.ts";
import { narrate } from "../../src/ui/narrate.ts";
import { makeAlly, makeMinion, testRegistry } from "../engine/fixtures.ts";
import { asVampire, at, attach, blood, board, can, drive, events, give, ids, must, offered, pick, seat } from "./block-combat.ts";

const KENDRICK = "Kendrick (G2)";
const COURIER = "Courier";
const TUNNELS = "Steam Tunnels";
const THUGGEE = "Marijava Thuggee";

type Tweak = (s: GameState) => void;
const all = (...tweaks: Tweak[]): Tweak => (s) => tweaks.forEach((t) => t(s));
/** Alice's master phase. */
const master: Tweak = (s) => {
  const tf = s.frames[0]!;
  if (tf.kind !== "turn") throw new Error("no turn frame");
  Object.assign(tf, { phase: "master", masterActionsLeft: 1 });
};
const minionPhase = (engine: VtesEngine, who = "Alice") => at(engine, who, "turn.minion");
const option = (engine: VtesEngine, prefix: string): LegalOption => {
  const o = engine.decision()?.options.find((x) => x.id.startsWith(prefix));
  if (!o) throw new Error(`no ${prefix} in ${ids(engine).join(", ")}`);
  return o;
};
const bot = (state: GameState, engine: VtesEngine): string => {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 4 }).decide(dp, dp.options, viewFor(state, dp.seat));
};
const score = (engine: VtesEngine, prefix: string): number => {
  const dp = engine.decision()!;
  return new HeuristicAgent({ seed: 4 }).score(option(engine, prefix), dp, viewFor(engine.state, dp.seat));
};
/** Bob's library, top first, with ids that no other card has. */
const library = (...names: string[]): Tweak => (s) => {
  seat(s, "Bob").library = names.map((name, i) => ({ id: `lib${i}`, name }));
};
/** An ally in play as its own card, which is how one is recruited. */
const ally = (id: string, name: string, over: Partial<ReturnType<typeof makeAlly>> = {}): Tweak => (s) => {
  const entry = testRegistry[name]!.allyEntry!("basic");
  seat(s, "Alice").minions.push(
    makeAlly(id, "Alice", entry.life, {
      name,
      strength: entry.strength,
      bleedAmount: entry.bleed,
      ...(entry.disciplines ? { playsAsVampire: entry.disciplines } : {}),
      ...over,
    }),
  );
  attach(s, id, id, name, { statics: entry.statics, tags: entry.tags });
};

/** Nothing that is kept or sent says `names`: both logs, the frames, the
 *  narration, the views of `viewers`, and what multiplayer sends them. */
function tellsNobody(state: GameState, names: RegExp, viewers: string[]): void {
  expect(JSON.stringify([state.eventLog, state.commandLog, state.frames])).not.toMatch(names);
  expect(state.eventLog.map((e) => narrate(e, state)?.text ?? "").join("\n")).not.toMatch(names);
  const book = new AliasBook();
  // `ownPiles` is a seat's own library, sorted: a player knows what they
  // built, and it says nothing of the order.
  const said = (view: unknown): string => JSON.stringify(view, (key, v: unknown) => (key === "ownPiles" ? undefined : v));
  for (const v of viewers) {
    expect(said(viewFor(state, v)), `view of ${v}`).not.toMatch(names);
    expect(said(redactFor(state, v)), `state for ${v}`).not.toMatch(names);
    expect(said(book.state(redactFor(state, v), v === "" ? null : v)), `sent to ${v}`).not.toMatch(names);
  }
}
/** What multiplayer tells `viewer` about the looks: how many cards, and no
 *  card's identity. */
function sentLooks(state: GameState, viewer: string): unknown[] {
  const real = new Set(state.eventLog.flatMap((e) => (e.type === "CardsRevealed" ? e.cards : [])));
  const sent = new AliasBook().state(redactFor(state, viewer), viewer === "" ? null : viewer);
  const looks = sent.eventLog.filter((e) => e.type === "CardsRevealed");
  for (const id of real) expect(JSON.stringify(looks), viewer).not.toContain(id);
  return looks;
}

// ---------------------------------------------------------------------------

describe("Kendrick (200771): a random card in your prey's hand, in your master phase", () => {
  const PEEK = `ability:${KENDRICK}:V1:peekhand`;
  const HAND = ["Majesty", "Blur", "Deflection"];
  const kendrick = (hand: string[], ...tweaks: Tweak[]) =>
    board(all(master, (s) => { asVampire(s, "V1", KENDRICK); give(s, "Bob", ...hand); }, ...tweaks));

  it("looks at one card, once, and leaves it there", () => {
    const { state, engine } = kendrick(HAND);
    expect(ids(engine).filter((o) => o.startsWith("ability:"))).toEqual([PEEK]);
    pick(engine, PEEK);
    const [look, ...more] = events(state, "CardsRevealed");
    expect(more).toEqual([]);
    expect(look).toMatchObject({ to: "Alice" });
    expect(look!.cards).toHaveLength(1);
    expect(seat(state, "Bob").hand.map((c) => c.name)).toEqual(HAND);
    expect(events(state, "CardDiscarded")).toEqual([]);
    expect(offered(engine, PEEK)).toBe(false);
    // The master phase action is still there to spend.
    const tf = state.frames[0]!;
    expect(tf.kind === "turn" && tf.masterActionsLeft).toBe(1);
  });

  it("shows it to his controller alone", () => {
    const { state, engine } = kendrick(HAND);
    const seen = (v: string): string[] =>
      redactFor(state, v).seats.find((s) => s.id === "Bob")!.hand.map((c) => c.name).filter((n) => HAND.includes(n));
    expect(seen("Alice")).toEqual([]);
    pick(engine, PEEK);
    expect(seen("Alice")).toHaveLength(1);
    tellsNobody(state, /Majesty|Blur|Deflection/, ["Carol", ""]);
    // Bob knows his own hand, and isn't told which card it was.
    for (const v of ["Bob", "Carol", ""]) expect(sentLooks(state, v), v).toHaveLength(1);
  });

  it("the option says nothing about the hand", () => {
    const said = (hand: string[]) => JSON.stringify(option(kendrick(hand).engine, PEEK));
    expect(said(["Conservative Agitation"])).toBe(said(["Majesty"]));
  });

  it("a political action card is discarded, face up, and the prey draws", () => {
    const { state, engine } = kendrick(["Conservative Agitation"], library("Majesty"));
    pick(engine, PEEK);
    expect(events(state, "CardDiscarded").map((e) => [e.seat, e.cardId])).toEqual([["Bob", "Bob-h0"]]);
    expect(seat(state, "Bob").ashHeap!.map((c) => c.name)).toEqual(["Conservative Agitation"]);
    expect(seat(state, "Bob").hand.map((c) => c.name)).toEqual(["Majesty"]);
    // Alice saw the card that left, not the one that replaced it.
    expect(JSON.stringify(redactFor(state, "Alice").seats)).not.toContain("Majesty");
  });

  it.each<[string, string[], Tweak]>([
    ["in torpor: he must be ready", HAND, (s) => { must(s, "V1").inTorpor = true; }],
    ["against an empty hand", [], () => {}],
    ["at another seat's hand", [], (s) => give(s, "Carol", ...HAND)],
  ])("NEGATIVE SPACE: not %s", (_what, hand, tweak) => {
    expect(offered(kendrick(hand, tweak).engine, PEEK)).toBe(false);
  });

  it("NEGATIVE SPACE: not in the minion phase, or in anybody else's turn", () => {
    const { engine } = board((s) => { asVampire(s, "V1", KENDRICK); give(s, "Bob", ...HAND); give(s, "Alice", ...HAND); });
    const seen: string[] = [];
    drive(engine, () => {
      if (offered(engine, PEEK)) seen.push(`${engine.decision()!.seat} ${engine.decision()!.window}`);
      return minionPhase(engine, "Carol")();
    }, ["end"]);
    expect(seen).toEqual([]);
  });

  it("the bot looks", () => {
    const { state, engine } = kendrick(HAND);
    expect(bot(state, engine)).toBe(PEEK);
  });
});

// ---------------------------------------------------------------------------

describe("Steam Tunnels (101868): the top 3 cards of your prey's library", () => {
  const USE = `ability:${TUNNELS}:st:lookpile`;
  const ASK = `choice:${TUNNELS}:st:libraryLook:`;
  const PILE = ["Majesty", "Blur", "Deflection", "Dodge"];
  const tunnels = (...tweaks: Tweak[]) =>
    board(all(
      master,
      (s) => {
        seat(s, "Alice").permanents.push({
          card: { id: "st", name: TUNNELS }, locked: false, usedThisPhase: false, statics: {}, tags: ["location"],
        });
      },
      library(...PILE),
      ...tweaks,
    ));

  it("is a free master, and works the turn it's played", () => {
    const { state, engine } = board(all(master, (s) => give(s, "Alice", TUNNELS), library(...PILE)));
    pick(engine, `play:${TUNNELS}`);
    drive(engine, at(engine, "Alice", "turn.master"));
    expect(seat(state, "Alice").pool).toBe(10);
    expect(offered(engine, `ability:${TUNNELS}:Alice-h0:lookpile`)).toBe(true);
  });

  it("locks, and names the 3 cards in its controller's question", () => {
    const { state, engine } = tunnels();
    pick(engine, USE);
    expect(seat(state, "Alice").permanents[0]!.locked).toBe(true);
    expect(events(state, "CardsRevealed")).toMatchObject([{ to: "Alice", cards: ["lib0", "lib1", "lib2"] }]);
    const dp = engine.decision()!;
    expect(dp.seat).toBe("Alice");
    expect(dp.options.map((o) => o.id)).toEqual([`${ASK}done`]);
    expect(dp.options[0]!.label).toContain("Majesty, Blur, Deflection");
    expect(dp.options[0]!.label).not.toContain("Dodge");
    pick(engine, ASK);
    // Nothing moved, and it's locked, so that's all.
    expect(seat(state, "Bob").library.map((c) => c.id)).toEqual(["lib0", "lib1", "lib2", "lib3"]);
    expect(offered(engine, USE)).toBe(false);
  });

  it("tells nobody else, while the question is open or after it", () => {
    const { state, engine } = tunnels();
    pick(engine, USE);
    // Not even Alice's own view: only her question names them.
    tellsNobody(state, /Majesty|Blur|Deflection/, ["Alice", "Bob", "Carol", ""]);
    pick(engine, ASK);
    tellsNobody(state, /Majesty|Blur|Deflection/, ["Alice", "Bob", "Carol", ""]);
    for (const v of ["Bob", "Carol", ""]) expect(sentLooks(state, v), v).toHaveLength(1);
  });

  it("looks at what is left of a short library", () => {
    const { engine } = tunnels(library("Dodge"));
    pick(engine, USE);
    expect(engine.decision()!.options[0]!.label).toMatch(/: Dodge\)$/);
  });

  it("NEGATIVE SPACE: not while it's locked, with an empty library, or in the minion phase", () => {
    expect(offered(tunnels((s) => { seat(s, "Alice").permanents[0]!.locked = true; }).engine, USE)).toBe(false);
    expect(offered(tunnels(library()).engine, USE)).toBe(false);
    const { engine } = tunnels();
    drive(engine, minionPhase(engine));
    expect(offered(engine, USE)).toBe(false);
  });

  it("the bot plays it, and looks", () => {
    const held = board(all(master, (s) => give(s, "Alice", TUNNELS), library(...PILE)));
    expect(bot(held.state, held.engine)).toContain(`play:${TUNNELS}`);
    const { state, engine } = tunnels();
    expect(bot(state, engine)).toBe(USE);
  });
});

// ---------------------------------------------------------------------------

describe("Courier (100434)", () => {
  const LOOK = (id: string): string => `choice:${COURIER}:${id}:bledLook:look`;
  const CARD = (id: string): string => `choice:${COURIER}:${id}:bledCard:`;
  const PILE = library("Deflection", "Blur", "Majesty");
  /** Alice's V1 has bled Bob, and somebody is asked about the first look. */
  function bled(...tweaks: Tweak[]) {
    const { state, engine } = board(all(PILE, ...tweaks));
    pick(engine, "bleed:V1");
    drive(engine, () => can(engine, `choice:${COURIER}:`)() || minionPhase(engine)());
    return { state, engine };
  }
  const pile = (s: GameState): string[] => seat(s, "Bob").library.map((c) => c.id);

  it("is recruited by a Nosferatu antitribu for 2 blood, a mortal with 1 life, 0 strength, and 1 bleed", () => {
    const { state, engine } = board((s) => { must(s, "V1").clan = "Nosferatu antitribu"; give(s, "Alice", COURIER); });
    pick(engine, `play:${COURIER}`);
    drive(engine, minionPhase(engine));
    expect(blood(state, "V1")).toBe(5);
    const him = seat(state, "Alice").minions.find((m) => m.name === COURIER)!;
    expect(him).toMatchObject({ kind: "ally", blood: 1, strength: 0, bleedAmount: 1 });
    expect(him.attached[0]!.tags).toContain("mortal");
    const other = board((s) => { must(s, "V1").clan = "Nosferatu"; give(s, "Alice", COURIER); });
    expect(offered(other.engine, `play:${COURIER}`)).toBe(false);
  });

  it("gets -1 intercept against a vampire, and none against an ally", () => {
    const against = (tweak: Tweak): number => {
      const { state, engine } = board(all(ally("co", COURIER), tweak));
      drive(engine, minionPhase(engine, "Carol"), ["end"]);
      pick(engine, "bleed:N");
      drive(engine, () => state.frames.some((f) => f.kind === "action"));
      const af = state.frames.find((f): f is ActionFrame => f.kind === "action")!;
      return currentIntercept(state, af.actionId, "co");
    };
    expect(against(() => {})).toBe(-1);
    expect(against((s) => { must(s, "N").kind = "ally"; })).toBe(0);
  });

  it("looks at the top card, then locks to discard it", () => {
    const { state, engine } = bled(ally("co", COURIER));
    expect(engine.decision()!.seat).toBe("Alice");
    // The first question says nothing, and can be declined.
    expect(ids(engine)).toEqual([LOOK("co"), "pass"]);
    expect(JSON.stringify(engine.decision()!.options)).not.toMatch(/Deflection|lib0/);
    pick(engine, LOOK("co"));
    expect(events(state, "CardsRevealed")).toMatchObject([{ to: "Alice", cards: ["lib0"] }]);
    const { options } = engine.decision()!;
    expect(options.map((o) => o.id)).toEqual([`${CARD("co")}discard`, `${CARD("co")}keep`]);
    expect(options.map((o) => (o.kind === "answerChoice" ? o.card : null))).toEqual(["Deflection", "Deflection"]);
    pick(engine, `${CARD("co")}discard`);
    expect(must(state, "co").locked).toBe(true);
    expect(pile(state)).toEqual(["lib1", "lib2"]);
    expect(seat(state, "Bob").ashHeap!.map((c) => c.name)).toEqual(["Deflection"]);
    // It left the library, not the hand, so Bob draws nothing for it.
    expect(seat(state, "Bob").hand).toEqual([]);
    drive(engine, minionPhase(engine));
    expect(events(state, "CardsRevealed")).toHaveLength(1);
  });

  it("tells nobody else what it was, when he leaves it there", () => {
    const { state, engine } = bled(ally("co", COURIER));
    pick(engine, LOOK("co"));
    for (const o of engine.decision()!.options) {
      const params = o.kind === "answerChoice" ? o.params : {};
      expect(`${o.id} ${o.label} ${JSON.stringify(params)}`).not.toMatch(/Deflection|lib0/);
    }
    tellsNobody(state, /Deflection/, ["Alice", "Bob", "Carol", ""]);
    pick(engine, `${CARD("co")}keep`);
    expect(must(state, "co").locked).toBe(false);
    expect(pile(state)).toEqual(["lib0", "lib1", "lib2"]);
    tellsNobody(state, /Deflection/, ["Alice", "Bob", "Carol", ""]);
    for (const v of ["Bob", "Carol", ""]) expect(sentLooks(state, v), v).toHaveLength(1);
  });

  it("looks while locked, and can't discard then [LSJ 20001102]", () => {
    const { state, engine } = bled(ally("co", COURIER, { locked: true }));
    pick(engine, LOOK("co"));
    expect(ids(engine)).toEqual([`${CARD("co")}keep`]);
    pick(engine, CARD("co"));
    expect(pile(state)).toHaveLength(3);
  });

  it("his own bleed counts, and so does the turn he arrives [ANK 20180517]", () => {
    const { state, engine } = board(all(PILE, ally("co", COURIER)));
    pick(engine, "bleed:co");
    drive(engine, can(engine, LOOK("co")));
    pick(engine, LOOK("co"));
    expect(ids(engine)).toEqual([`${CARD("co")}keep`]);
    const fresh = bled(ally("co", COURIER, { cannotActThisTurn: true }));
    expect(offered(fresh.engine, "bleed:co")).toBe(false);
    pick(fresh.engine, LOOK("co"));
    pick(fresh.engine, `${CARD("co")}discard`);
    expect(pile(fresh.state)).toEqual(["lib1", "lib2"]);
    expect(state.seats[1]!.library).toHaveLength(3);
  });

  it("with two, the second sees the next card after the first one's discard [LSJ 20001102]", () => {
    const { state, engine } = bled(ally("co", COURIER), ally("cp", COURIER));
    const first = ids(engine)[0]!.split(":")[2]!;
    const second = first === "co" ? "cp" : "co";
    pick(engine, LOOK(first));
    pick(engine, `${CARD(first)}discard`);
    expect(ids(engine)).toEqual([LOOK(second), "pass"]);
    pick(engine, LOOK(second));
    const o = option(engine, `${CARD(second)}discard`);
    expect(o.kind === "answerChoice" && o.card).toBe("Blur");
    pick(engine, `${CARD(second)}discard`);
    expect(pile(state)).toEqual(["lib2"]);
    expect(events(state, "CardsRevealed").map((e) => e.cards)).toEqual([["lib0"], ["lib1"]]);
    drive(engine, minionPhase(engine));
    expect(offered(engine, `choice:${COURIER}`)).toBe(false);
  });

  it("NEGATIVE SPACE: not for a blocked bleed, a bleed for 0, a rival's bleed, or an empty library", () => {
    const asked = (...tweaks: Tweak[]): boolean => offered(bled(ally("co", COURIER), ...tweaks).engine, `choice:${COURIER}`);
    expect(asked()).toBe(true);
    expect(asked((s) => { must(s, "V1").bleedAmount = 0; })).toBe(false);
    expect(asked(library())).toBe(false);
    const blocked = board(all(PILE, ally("co", COURIER)));
    pick(blocked.engine, "bleed:V1");
    drive(blocked.engine, () => {
      expect(offered(blocked.engine, `choice:${COURIER}`)).toBe(false);
      return minionPhase(blocked.engine)();
    }, ["block:M"]);
    expect(events(blocked.state, "BlockSucceeded")).toHaveLength(1);
    // Carol bleeds Alice.
    const rival = board(all(PILE, ally("co", COURIER), (s) => { seat(s, "Alice").library = [{ id: "a0", name: "Dodge" }]; }));
    drive(rival.engine, minionPhase(rival.engine, "Carol"), ["end"]);
    pick(rival.engine, "bleed:N");
    drive(rival.engine, () => {
      expect(offered(rival.engine, `choice:${COURIER}`)).toBe(false);
      return minionPhase(rival.engine, "Carol")();
    });
    expect(seat(rival.state, "Alice").pool).toBe(9);
  });

  it("the bot looks, and locks him only for a reaction that its prey could play", () => {
    const seen = (card: string, ...tweaks: Tweak[]): string => {
      const { state, engine } = bled(ally("co", COURIER), library(card), ...tweaks);
      expect(bot(state, engine)).toBe(LOOK("co"));
      pick(engine, LOOK("co"));
      return bot(state, engine).slice(CARD("co").length);
    };
    const dominates: Tweak = (s) => { must(s, "M").disciplines = { dom: "superior" }; };
    const none: Tweak = (s) => { for (const m of seat(s, "Bob").minions) m.disciplines = {}; };
    expect(seen("Deflection", dominates)).toBe("discard");
    expect(seen("Deflection", none)).toBe("keep");
    expect(seen("Blur", dominates)).toBe("keep");
  });
});

// ---------------------------------------------------------------------------

describe("Marijava Thuggee (101165)", () => {
  const hand: Tweak = (s) => { attach(s, "V1", "bh", "Blooding", { tags: ["blackHand"] }); };
  const HIT = `act:${THUGGEE}:t1:granted:t1:damage:`;

  it("is recruited by a Black Hand vampire for 2 pool, a ghoul with 3 life, 1 strength, and 1 bleed", () => {
    const { state, engine } = board(all(hand, (s) => give(s, "Alice", THUGGEE)));
    pick(engine, `play:${THUGGEE}`);
    drive(engine, minionPhase(engine));
    expect(seat(state, "Alice").pool).toBe(8);
    const him = seat(state, "Alice").minions.find((m) => m.name === THUGGEE)!;
    expect(him).toMatchObject({ kind: "ally", blood: 3, strength: 1, bleedAmount: 1 });
    // "Ghouls are monsters, not mortal" [ANK 20200203-2].
    expect(him.attached[0]!.tags).toContain("ghoul");
    expect(him.attached[0]!.tags).not.toContain("mortal");
  });

  it("NEGATIVE SPACE: a vampire that isn't Black Hand can't recruit one, though another is", () => {
    const { engine } = board(all(
      (s) => { attach(s, "W", "bh", "Blooding", { tags: ["blackHand"] }); give(s, "Alice", THUGGEE); },
    ));
    expect(offered(engine, "bleed:V1")).toBe(true);
    expect(offered(engine, `play:${THUGGEE}`)).toBe(false);
    const two = board(all(hand, (s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice"));
      give(s, "Alice", THUGGEE);
    }));
    expect(ids(two.engine).filter((o) => o.startsWith(`play:${THUGGEE}`)).every((o) => o.includes(":V1:"))).toBe(true);
    expect(offered(two.engine, `play:${THUGGEE}`)).toBe(true);
  });

  it("plays basic Obfuscate as a vampire, and nothing superior or of another Discipline", () => {
    const { engine } = board(all(ally("t1", THUGGEE), (s) => {
      give(s, "Alice", "Lost in Crowds", "Conditioning");
      attach(s, "M", "eyes", "Double Deuce", { statics: { intercept: 1 } });
    }));
    pick(engine, "bleed:t1");
    const seen = new Set<string>();
    drive(engine, () => {
      if (engine.decision()!.seat === "Alice") for (const o of ids(engine)) if (o.startsWith("play:")) seen.add(o.split(":").slice(1, 4).join(":"));
      return minionPhase(engine)();
    }, ["block:M"]);
    expect([...seen]).toEqual(["Lost in Crowds:basic:t1"]);
  });

  it("inflicts 1 damage on another Methuselah's ready vampire as a Ⓓ action", () => {
    const { state, engine } = board(all(ally("t1", THUGGEE), (s) => {
      must(s, "W").inTorpor = true;
      seat(s, "Bob").minions.push(makeAlly("A", "Bob", 2));
    }));
    // Not V1, not W in torpor, and not an ally.
    expect(ids(engine).filter((o) => o.startsWith(HIT)).map((o) => o.slice(HIT.length))).toEqual(["M", "N"]);
    pick(engine, `${HIT}N`);
    drive(engine, () => state.frames.some((f) => f.kind === "action"));
    const af = state.frames.find((f): f is ActionFrame => f.kind === "action")!;
    expect(af).toMatchObject({ directed: true, target: "Carol" });
    drive(engine, minionPhase(engine));
    expect(events(state, "DamageInflicted")).toMatchObject([{ minion: "N", amount: 1, source: "t1", aggravated: false }]);
    expect(events(state, "CombatBegan")).toEqual([]);
    // Once a turn, even if he unlocks (p. 20).
    engine.emit({ type: "MinionUnlocked", minion: "t1" });
    expect(offered(engine, "bleed:t1")).toBe(true);
    expect(offered(engine, HIT)).toBe(false);
  });

  it("sends an empty vampire to torpor, and does nothing to one that is there already", () => {
    const { state, engine } = board(all(ally("t1", THUGGEE), (s) => { must(s, "M").blood = 0; }));
    pick(engine, `${HIT}M`);
    drive(engine, minionPhase(engine));
    expect(must(state, "M").inTorpor).toBe(true);
    const late = board(ally("t1", THUGGEE));
    pick(late.engine, `${HIT}M`);
    late.engine.emit({ type: "WentToTorpor", minion: "M" });
    drive(late.engine, minionPhase(late.engine));
    expect(events(late.state, "DamageInflicted")).toEqual([]);
  });

  it("NEGATIVE SPACE: a blocked one inflicts nothing on its target", () => {
    const { state, engine } = board(ally("t1", THUGGEE));
    pick(engine, `${HIT}W`);
    drive(engine, minionPhase(engine), ["block:M"]);
    expect(events(state, "BlockSucceeded")).toHaveLength(1);
    expect(events(state, "DamageInflicted").filter((e) => e.minion === "W")).toEqual([]);
  });

  describe("the count in your unlock phase", () => {
    /** Thuggees t1… in Alice's next unlock phase: which are locked after it. */
    function counted(thuggees: number, ...tweaks: Tweak[]): string[] {
      const { state, engine } = board(all(
        ...Array.from({ length: thuggees }, (_, i) => ally(`t${i + 1}`, THUGGEE, { locked: true })),
        ...tweaks,
      ));
      drive(engine, minionPhase(engine, "Bob"), ["end"]);
      drive(engine, minionPhase(engine, "Alice"), ["end"]);
      expect(must(state, "V1").locked).toBe(false);
      return seat(state, "Alice").minions.filter((m) => m.locked).map((m) => m.id);
    }
    const second = (over: Partial<ReturnType<typeof makeMinion>> = {}): Tweak => (s) => {
      seat(s, "Alice").minions.push(makeMinion("V2", "Alice", over));
      attach(s, "V2", "bh2", "Blooding", { tags: ["blackHand"] });
    };

    it("two thuggees and one Black Hand vampire: both lock", () => {
      expect(counted(2, hand)).toEqual(["t1", "t2"]);
    });
    it("two and two: neither does", () => {
      expect(counted(2, hand, second())).toEqual([]);
    });
    it("one, and none: he does", () => {
      expect(counted(1)).toEqual(["t1"]);
    });
    it("a Black Hand vampire in torpor is still one you control", () => {
      expect(counted(2, hand, second({ inTorpor: true }))).toEqual([]);
    });
    it("NEGATIVE SPACE: a rival's Black Hand vampire, and another ally, don't count", () => {
      expect(counted(1, (s) => { attach(s, "M", "bh3", "Blooding", { tags: ["blackHand"] }); })).toEqual(["t1"]);
      expect(counted(1, hand, ally("co", COURIER))).toEqual([]);
    });
    it("NEGATIVE SPACE: only in your own unlock phase", () => {
      const { state, engine } = board(all(ally("t1", THUGGEE), ally("t2", THUGGEE)));
      drive(engine, minionPhase(engine, "Carol"), ["end"]);
      expect([must(state, "t1").locked, must(state, "t2").locked]).toEqual([false, false]);
    });
  });

  it("the bot hits its prey's empty vampire before it bleeds, and otherwise bleeds first", () => {
    const { engine } = board(all(ally("t1", THUGGEE), (s) => { must(s, "M").blood = 0; must(s, "N").blood = 0; }));
    expect(score(engine, `${HIT}M`)).toBeGreaterThan(score(engine, "bleed:t1"));
    expect(score(engine, `${HIT}M`)).toBeGreaterThan(score(engine, `${HIT}N`));
    expect(score(engine, `${HIT}W`)).toBeLessThan(score(engine, "bleed:t1"));
    expect(score(engine, `${HIT}W`)).toBeGreaterThan(score(engine, "end"));
  });
});
