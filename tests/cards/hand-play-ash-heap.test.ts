/**
 * Any card tables, §12.10.4 build 1 (question 13): equipment moved from an
 * ash heap, through the built `playFromHand` with `ashHeap`.
 *
 * Kiss of Lachesis [TEM]: "Move a non-unique equipment card from an ash
 * heap to this vampire. If the equipment card is moved from your ash heap,
 * pay half the cost rounded down; otherwise, pay no cost."
 *
 * Grasp the Ghostly [nec]: "Move a non-unique non-location equipment card
 * from another Methuselah's ash heap to this minion and put 3 pathos
 * counters on that equipment. During your unlock phase, burn 1 pathos
 * counter from that equipment. Remove the equipment from the game if it has
 * no pathos counters." [NEC]: "As above, but the equipment can be unique."
 *
 * The card is moved, not played: it keeps its owner (p. 16), so burned it
 * goes back to that owner's ash heap [LSJ 20060209]. Requirements don't
 * apply to it [LSJ 20100204].
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { GameState, HandCardDef, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine, actionCardTypes, currentStealth } from "../../src/engine/index.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const def = (name: string): HandCardDef => {
  const v = handCardDef(catalog.cards.find((x) => x.name === name)!);
  if (!("def" in v)) throw new Error(`${name} refused: ${v.refused}`);
  return v.def;
};

/** Alice's V1 holds `discipline`; `card` is in her hand as h1. The ash
 *  heaps: Alice's .44 Magnum (a1) and Ivory Bow (a2, unique); Bob's .44
 *  Magnum (b1), Living Manse (b2, a location) and Heart of Nizchetus (b3,
 *  unique); Carol's Laptop Computer (c1). */
function game(card: string, discipline: Record<string, "basic" | "superior">): { engine: VtesEngine; state: GameState } {
  const state = threeSeatGame();
  state.handPlay = { cards: { [card]: def(card) } };
  const [alice, bob, carol] = state.seats as [GameState["seats"][number], GameState["seats"][number], GameState["seats"][number]];
  alice.minions[0]!.disciplines = discipline;
  alice.hand = [{ id: "h1", name: card }];
  alice.ashHeap = [
    { id: "a1", name: ".44 Magnum" },
    { id: "a2", name: "Ivory Bow" },
  ];
  bob.ashHeap = [
    { id: "b1", name: ".44 Magnum" },
    { id: "b2", name: "Living Manse" },
    { id: "b3", name: "Heart of Nizchetus" },
  ];
  carol.ashHeap = [{ id: "c1", name: "Laptop Computer" }];
  return { engine: new VtesEngine(state, registryFor(state, testRegistry)), state };
}

const ids = (engine: VtesEngine): string[] => engine.decision()?.options.map((o) => o.id) ?? [];

/** The ash-heap cards a mode offers: `<card>@<heap seat>`. */
function offered(engine: VtesEngine, card: string, level: "basic" | "superior"): string[] {
  const prefix = `play:${card}:${level}:V1:`;
  return ids(engine)
    .filter((o) => o.startsWith(prefix))
    .map((o) => {
      // The tail is `<from>:<fmode>:<heap seat>:<card>`; a variant may come first.
      const [from, , heap] = o.split(":").slice(-4);
      return `${from}@${heap}`;
    })
    .sort();
}

/** Play the option for `from` and let the action resolve unblocked. */
function move(engine: VtesEngine, state: GameState, card: string, level: string, from: string): void {
  const id = ids(engine).find((o) => o.startsWith(`play:${card}:${level}:V1:`) && o.split(":").slice(-4)[0] === from);
  if (!id) throw new Error(`no ${card} ${level} for ${from}: ${ids(engine).join(", ")}`);
  engine.choose(id);
  for (let i = 0; i < 60; i++) {
    const dp = engine.decision()!;
    if (dp.window.startsWith("turn.") && dp.seat === "Alice") return;
    const o = dp.options.map((x) => x.id);
    engine.choose(o.includes("pass") ? "pass" : o.find((x) => x.endsWith(":hand:done")) ?? o[0]!);
  }
  throw new Error(`the action never ended: ${state.frames.map((f) => f.kind).join(",")}`);
}

const onV1 = (state: GameState, id: string): PermanentInPlay | undefined =>
  state.seats[0]!.minions[0]!.attached.find((p) => p.card.id === id);
const heapIds = (state: GameState, seat: number): string[] => (state.seats[seat]!.ashHeap ?? []).map((c) => c.id);

describe("the reader", () => {
  it("Kiss of Lachesis: [TEM] is an undirected move from any ash heap; [ser] and [tem] keep their burn", () => {
    const modes = def("Kiss of Lachesis").modes;
    expect(modes.map((m) => [m.level, m.directed, m.fetch?.ashHeap?.seats ?? null])).toEqual([
      ["basic", true, null],
      ["basic", true, null],
      ["superior", false, "any"],
    ]);
    expect(modes[2]!.fetch).toEqual({
      types: ["equipment"],
      nonUniqueOnly: true,
      ashHeap: { seats: "any", cost: "halfOwnFreeOthers" },
    });
  });

  it("Grasp the Ghostly: [nec] non-unique, [NEC] any, both non-location and from another's heap, with pathos", () => {
    const [nec, NEC] = def("Grasp the Ghostly").modes;
    expect(nec!.fetch).toEqual({
      types: ["equipment"],
      nonUniqueOnly: true,
      nonLocationOnly: true,
      ashHeap: { seats: "others", cost: "free", counters: 3, upkeep: true },
    });
    expect(NEC!.fetch?.nonUniqueOnly).toBeUndefined();
    expect(NEC!.fetch?.nonLocationOnly).toBe(true);
    // "As above" keeps the line before it's stealth.
    expect(NEC!.stealth).toBe(1);
  });
});

describe("Kiss of Lachesis [TEM]", () => {
  it("offers every non-unique equipment in every ash heap, its own included", () => {
    const { engine } = game("Kiss of Lachesis", { tem: "superior" });
    expect(offered(engine, "Kiss of Lachesis", "superior")).toEqual(["a1@Alice", "b1@Bob", "b2@Bob", "c1@Carol"]);
  });

  it("NEGATIVE SPACE: no unique equipment (a2, b3), and no move with basic Temporis", () => {
    const { engine } = game("Kiss of Lachesis", { tem: "superior" });
    const o = offered(engine, "Kiss of Lachesis", "superior");
    expect(o.some((x) => x.startsWith("a2") || x.startsWith("b3"))).toBe(false);
    const basic = game("Kiss of Lachesis", { tem: "basic" });
    expect(offered(basic.engine, "Kiss of Lachesis", "superior")).toEqual([]);
  });

  it("from another's ash heap: no cost, on V1, and Bob still owns it", () => {
    const { engine, state } = game("Kiss of Lachesis", { tem: "superior" });
    const pool = state.seats[0]!.pool;
    move(engine, state, "Kiss of Lachesis", "superior", "b1");
    const magnum = onV1(state, "b1");
    expect(magnum?.card.name).toBe(".44 Magnum");
    expect(magnum?.owner).toBe("Bob");
    expect(heapIds(state, 1)).not.toContain("b1");
    expect(state.seats[0]!.pool).toBe(pool);
  });

  it("from your own ash heap: half the cost rounded down (2 pool → 1)", () => {
    const { engine, state } = game("Kiss of Lachesis", { tem: "superior" });
    const pool = state.seats[0]!.pool;
    move(engine, state, "Kiss of Lachesis", "superior", "a1");
    expect(onV1(state, "a1")?.owner).toBe("Alice");
    expect(state.seats[0]!.pool).toBe(pool - 1);
  });
});

describe("Grasp the Ghostly", () => {
  it("[nec]: another Methuselah's non-unique, non-location equipment only", () => {
    const { engine } = game("Grasp the Ghostly", { nec: "basic" });
    expect(offered(engine, "Grasp the Ghostly", "basic")).toEqual(["b1@Bob", "c1@Carol"]);
  });

  it("[NEC]: a unique one too, still never a location or one from Alice's own heap", () => {
    const { engine } = game("Grasp the Ghostly", { nec: "superior" });
    const o = offered(engine, "Grasp the Ghostly", "superior");
    expect(o).toEqual(["b1@Bob", "b3@Bob", "c1@Carol"]);
    expect(o.some((x) => x.startsWith("b2") || x.endsWith("@Alice"))).toBe(false);
  });

  it("moves it with 3 pathos counters and the upkeep, at no cost, and Bob still owns it", () => {
    const { engine, state } = game("Grasp the Ghostly", { nec: "basic" });
    const pool = state.seats[0]!.pool;
    move(engine, state, "Grasp the Ghostly", "basic", "b1");
    const magnum = onV1(state, "b1")!;
    expect(magnum.counters).toBe(3);
    expect(magnum.statics.counterUpkeep).toBe(true);
    expect(magnum.owner).toBe("Bob");
    expect(state.seats[0]!.pool).toBe(pool);
  });

  /** Back to the top of Alice's unlock phase, and through it. */
  function alicesUnlock(engine: VtesEngine, state: GameState): void {
    const tf = state.frames[0]!;
    if (tf.kind !== "turn") throw new Error("no turn");
    state.frames = [{ ...tf, phase: "unlock", unlockDone: false, edgeDone: false, unlockAbilitiesDone: false }];
    for (let i = 0; i < 10; i++) {
      const t = state.frames[0]!;
      if (t.kind === "turn" && t.unlockDone) return;
      const o = ids(engine);
      engine.choose(o.includes("pass") ? "pass" : o[0]!);
    }
  }

  it("burns 1 pathos counter in Alice's unlock phase, and at none removes it from the game", () => {
    const { engine, state } = game("Grasp the Ghostly", { nec: "basic" });
    move(engine, state, "Grasp the Ghostly", "basic", "b1");
    alicesUnlock(engine, state);
    expect(onV1(state, "b1")?.counters).toBe(2);
    onV1(state, "b1")!.counters = 1;
    alicesUnlock(engine, state);
    // Out of the game: not on V1, and in nobody's ash heap.
    expect(onV1(state, "b1")).toBeUndefined();
    expect(state.seats.flatMap((s) => (s.ashHeap ?? []).map((c) => c.id))).not.toContain("b1");
  });

  it("NEGATIVE SPACE: Kiss's move carries no upkeep", () => {
    const { engine, state } = game("Kiss of Lachesis", { tem: "superior" });
    move(engine, state, "Kiss of Lachesis", "superior", "b1");
    expect(onV1(state, "b1")?.statics.counterUpkeep).toBeUndefined();
    expect(onV1(state, "b1")?.counters ?? 0).toBe(0);
  });
});

/**
 * Filchware's Pawn Shop (question 18): "Any minion may equip with any
 * non-location equipment card in any Methuselah's ash heap as an undirected
 * +1 stealth equip action (he or she must meet the requirements of the
 * card, if any). That action costs 1 additional pool if the minion chooses
 * a card from his or her controller's ash heap. Otherwise, the action costs
 * 1 less pool or blood (but never less than zero)."
 *
 * The shop is BOB's; Alice's minions take its action, because the engine
 * asks every seat's permanents for actions. Carol's heap also holds Kali's
 * Fang (c2, Banu Haqim) for the requirement.
 */
describe("Filchware's Pawn Shop", () => {
  function shop(): { engine: VtesEngine; state: GameState } {
    const state = threeSeatGame();
    const name = "Filchware's Pawn Shop";
    state.handPlay = { cards: { [name]: def(name) } };
    const [alice, bob, carol] = state.seats as [GameState["seats"][number], GameState["seats"][number], GameState["seats"][number]];
    bob.permanents.push({ card: { id: "fps", name }, locked: false, usedThisPhase: false, statics: {}, tags: ["location"] });
    alice.ashHeap = [{ id: "a1", name: ".44 Magnum" }];
    bob.ashHeap = [
      { id: "b1", name: ".44 Magnum" },
      { id: "b2", name: "Living Manse" },
    ];
    carol.ashHeap = [
      { id: "c1", name: "Laptop Computer" },
      { id: "c2", name: "Kali's Fang" },
    ];
    return { engine: new VtesEngine(state, registryFor(state, testRegistry)), state };
  }
  const shopIds = (engine: VtesEngine): string[] =>
    ids(engine).filter((o) => o.startsWith("act:Filchware's Pawn Shop:fps:ashEquip:"));
  /** `<minion>:<card>@<heap>[:cut]` per offered option. */
  const tails = (engine: VtesEngine): string[] =>
    shopIds(engine)
      .map((o) => {
        const [minion, from, , heap, cut] = o.split(":").slice(4);
        return `${minion}:${from}@${heap}${cut ? `:${cut}` : ""}`;
      })
      .sort();

  it("the reader: the three sentences become the shop's action, and it stays in play as a location", () => {
    const d = def("Filchware's Pawn Shop");
    expect(d.ashHeapEquipAction).toEqual({ stealth: 1 });
    expect(d.staysInPlay?.tags).toEqual(["location"]);
  });

  it("offers Alice's minions every non-location equipment in every heap, from Bob's shop", () => {
    const { engine, state } = shop();
    const v1 = state.seats[0]!.minions[0]!.id;
    const mine = tails(engine).filter((t) => t.startsWith(`${v1}:`));
    // Bob's and Carol's cards cost 1 pool less; Alice's own costs 1 more.
    expect(mine).toEqual([`${v1}:a1@Alice`, `${v1}:b1@Bob:pool1`, `${v1}:c1@Carol:pool1`].sort());
  });

  it("NEGATIVE SPACE: never a location (b2), never a card whose requirement V1 lacks (c2), never 1 blood less on a pool-only card", () => {
    const { engine } = shop();
    const t = tails(engine);
    expect(t.some((x) => x.includes(":b2@"))).toBe(false);
    expect(t.some((x) => x.includes(":c2@"))).toBe(false);
    expect(t.some((x) => x.endsWith(":blood1"))).toBe(false);
  });

  it("requirements apply: a Banu Haqim may take Kali's Fang", () => {
    const { engine, state } = shop();
    const v1 = state.seats[0]!.minions[0]!;
    v1.clan = "Banu Haqim";
    expect(tails(engine)).toContain(`${v1.id}:c2@Carol:pool1`);
  });

  it("is an undirected +1 stealth EQUIP action, and on success moves Bob's Magnum to V1 for 1 pool", () => {
    const { engine, state } = shop();
    const v1 = state.seats[0]!.minions[0]!.id;
    const pool = state.seats[0]!.pool;
    const id = shopIds(engine).find((o) => o.includes(`:${v1}:b1:`))!;
    engine.choose(id);
    const af = state.frames.find((f) => f.kind === "action");
    expect(af?.kind === "action" && af.directed).toBe(false);
    expect(af?.kind === "action" && af.target).toBeNull();
    expect(af?.kind === "action" && currentStealth(state, af.actionId)).toBe(1);
    expect(af?.kind === "action" && actionCardTypes(af, registryFor(state, testRegistry))).toContain("equipment");
    for (let i = 0; i < 60 && !(engine.decision()!.window.startsWith("turn.") && engine.decision()!.seat === "Alice"); i++) {
      const o = engine.decision()!.options.map((x) => x.id);
      engine.choose(o.includes("pass") ? "pass" : o[0]!);
    }
    expect(onV1(state, "b1")?.owner).toBe("Bob");
    expect(heapIds(state, 1)).not.toContain("b1");
    expect(state.seats[0]!.pool).toBe(pool - 1);
    // Once per minion per copy per turn (p. 20).
    expect(tails(engine).some((t) => t.startsWith(`${v1}:`))).toBe(false);
  });

  it("from Alice's own heap it costs 1 more (2 pool → 3)", () => {
    const { engine, state } = shop();
    const v1 = state.seats[0]!.minions[0]!.id;
    const pool = state.seats[0]!.pool;
    engine.choose(shopIds(engine).find((o) => o.includes(`:${v1}:a1:`))!);
    for (let i = 0; i < 60 && !(engine.decision()!.window.startsWith("turn.") && engine.decision()!.seat === "Alice"); i++) {
      const o = engine.decision()!.options.map((x) => x.id);
      engine.choose(o.includes("pass") ? "pass" : o[0]!);
    }
    expect(onV1(state, "a1")).toBeDefined();
    expect(state.seats[0]!.pool).toBe(pool - 3);
  });

  it("NEGATIVE CONTROL: no shop in play, no action", () => {
    const { engine, state } = shop();
    state.seats[1]!.permanents = [];
    expect(shopIds(engine)).toEqual([]);
  });
});
