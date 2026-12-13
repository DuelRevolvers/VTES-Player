/**
 * Any card tables, §12.10.4 build 2: a minion card moved from an ash heap
 * into play, and the records a burnt minion's card keeps (question 19).
 *
 * Possession [nec]: "Move a vampire from your ash heap to your uncontrolled
 * region." [NEC]: "Move a vampire from your ash heap to your ready region
 * with 1 blood."
 *
 * Daemonic Possession [nec]: "Choose a minion that was controlled by
 * another Methuselah who has been burned since your last turn. Move the
 * chosen minion from their owner's ash heap to your ready region with 1
 * blood or life, and lock them." [NEC]: "As above, but do not lock the
 * chosen minion."
 *
 * Blessed Resilience: "Move a vampire in your ash heap with superior
 * Fortitude and superior Necromancy who was burned from play to your ready
 * region (with no blood)."
 *
 * It comes in fresh: no counters, cards or effects [LSJ 20040726]; moved
 * into the ready region it can act this turn [LSJ 20100204]. "Since your
 * last turn" includes this one [LSJ 20020429]. Only a controlled minion is
 * burned from play [ANK 20210813].
 */
import { describe, expect, it } from "vitest";
import catalogFile from "../../src/cards/catalog.json";
import type { CatalogFile } from "../../src/cards/catalog.ts";
import { registryFor } from "../../src/cards/effects/handplay.ts";
import type { GameState, HandCardDef, MinionState, PermanentInPlay } from "../../src/engine/index.ts";
import { VtesEngine } from "../../src/engine/index.ts";
import { handCardDef } from "../../src/ui/handcards.ts";
import { makeAlly, makeMinion, testRegistry, threeSeatGame } from "../engine/fixtures.ts";

const catalog = catalogFile as unknown as CatalogFile;
const def = (name: string): HandCardDef => {
  const v = handCardDef(catalog.cards.find((x) => x.name === name)!);
  if (!("def" in v)) throw new Error(`${name} refused: ${v.refused}`);
  return v.def;
};

const selfEntry = (id: string, name: string, seat: string): PermanentInPlay => ({
  card: { id, name },
  controller: seat,
  owner: seat,
  locked: false,
  usedThisPhase: false,
  statics: {},
  tags: [],
});

/** Alice holds `card` as h1 and V1 holds `nec` at `level` with 4 blood. */
function game(card: string, level: "basic" | "superior" = "superior"): { engine: VtesEngine; state: GameState } {
  const state = threeSeatGame();
  state.handPlay = { cards: { [card]: def(card) } };
  const alice = state.seats[0]!;
  alice.minions[0]!.disciplines = { nec: level };
  alice.minions[0]!.blood = 4;
  alice.hand = [{ id: "h1", name: card }];
  return { engine: new VtesEngine(state, registryFor(state, testRegistry)), state };
}

const ids = (engine: VtesEngine): string[] => engine.decision()?.options.map((o) => o.id) ?? [];
const plays = (engine: VtesEngine, card: string, level: string): string[] =>
  ids(engine).filter((o) => o.startsWith(`play:${card}:${level}:`));
/** The `<heap seat>/<card>` each play offers. */
const picks = (engine: VtesEngine, card: string, level: string): string[] =>
  plays(engine, card, level)
    .map((o) => {
      const [heap, acard] = o.split(":").slice(-3, -1);
      return `${heap}/${acard}`;
    })
    .sort();

function play(engine: VtesEngine, state: GameState, card: string, level: string, acard: string): void {
  const id = plays(engine, card, level).find((o) => o.split(":").at(-2) === acard);
  if (!id) throw new Error(`no ${card} ${level} for ${acard}: ${ids(engine).join(", ")}`);
  engine.choose(id);
  for (let i = 0; i < 60; i++) {
    const dp = engine.decision()!;
    if (dp.window.startsWith("turn.") && dp.seat === "Alice") return;
    const o = dp.options.map((x) => x.id);
    engine.choose(o.includes("pass") ? "pass" : o[0]!);
  }
  throw new Error(`never ended: ${state.frames.map((f) => f.kind).join(",")}`);
}

const minion = (state: GameState, id: string): MinionState | undefined =>
  state.seats.flatMap((s) => s.minions).find((m) => m.id === id);
const heap = (state: GameState, seat: number): string[] => (state.seats[seat]!.ashHeap ?? []).map((c) => c.id);

describe("the records a burnt minion's card keeps (question 19)", () => {
  it("a controlled vampire: burned from play, the turn, its controller, its Disciplines, and a fresh copy", () => {
    const { engine, state } = game("Possession");
    const bob = state.seats[1]!;
    const w = bob.minions.find((m) => m.id === "W")!;
    w.blood = 3;
    w.locked = true;
    w.attached.push({ card: { id: "eq", name: ".44 Magnum" }, owner: "Bob", locked: false, usedThisPhase: false, statics: {}, tags: [] });
    engine.burnMinion("W");
    const card = bob.ashHeap!.find((c) => c.id === "W")!;
    expect(card).toMatchObject({ crypt: true, burnedFromPlay: true, burnedTurn: 1, burnedController: "Bob", disciplines: { dom: "superior" } });
    expect(card.printed).toMatchObject({ id: "W", blood: 0, locked: false, attached: [], title: null });
    // The equipment went to the ash heap on its own, not with the copy.
    expect(heap(state, 1)).toEqual(["eq", "W"]);
  });

  it("a vampire whose text rides on it as a self entry is filed ONCE, with its entry reset on the copy", () => {
    const { engine, state } = game("Possession");
    const w = state.seats[1]!.minions.find((m) => m.id === "W")!;
    w.attached.push({ ...selfEntry("W", "W", "Bob"), usedThisPhase: true, counters: 2 });
    engine.burnMinion("W");
    expect(heap(state, 1)).toEqual(["W"]);
    const copy = state.seats[1]!.ashHeap![0]!.printed!;
    expect(copy.attached).toHaveLength(1);
    expect(copy.attached[0]).toMatchObject({ usedThisPhase: false });
    expect(copy.attached[0]!.counters).toBeUndefined();
  });

  it("a title gained in play is not kept: the copy has the printed one", () => {
    const { engine, state } = game("Possession");
    engine.emit({ type: "TitleGranted", minion: "W", title: "prince" } as never);
    expect(minion(state, "W")?.title).toBe("prince");
    engine.burnMinion("W");
    expect(state.seats[1]!.ashHeap!.find((c) => c.id === "W")!.printed!.title).toBeNull();
  });

  it("a TOKEN vampire (no printed card) keeps the records too", () => {
    const { engine, state } = game("Possession");
    state.seats[1]!.minions.push(makeMinion("T", "Bob", { name: "Wraith of Nobody", disciplines: { for: "superior" } }));
    engine.burnMinion("T");
    const card = state.seats[1]!.ashHeap!.find((c) => c.id === "T")!;
    expect(card).toMatchObject({ burnedFromPlay: true, burnedController: "Bob", disciplines: { for: "superior" } });
    expect(card.printed?.name).toBe("Wraith of Nobody");
  });

  it("an ally: its card, filed by its own entry, gets the burn records", () => {
    const { engine, state } = game("Possession");
    state.seats[1]!.minions.push(makeAlly("AL", "Bob", 3, { name: "Underbridge Stray", owner: "Bob", attached: [selfEntry("AL", "Underbridge Stray", "Bob")] }));
    engine.burnMinion("AL");
    expect(state.seats[1]!.ashHeap!.find((c) => c.id === "AL")).toMatchObject({ burnedFromPlay: true, burnedTurn: 1, burnedController: "Bob" });
  });
});

describe("Possession", () => {
  /** Alice's ash heap: her burnt vampire VA (with an equipment when it
   *  burned), a library card, and a burnt ally; Bob's: his burnt W. */
  function possession(level: "basic" | "superior") {
    const g = game("Possession", level);
    const alice = g.state.seats[0]!;
    alice.minions.push(
      makeMinion("VA", "Alice", { owner: "Alice", blood: 3, disciplines: { aus: "basic" } }),
      makeAlly("AL", "Alice", 2, { name: "Underbridge Stray", owner: "Alice", attached: [selfEntry("AL", "Underbridge Stray", "Alice")] }),
    );
    g.engine.burnMinion("VA");
    g.engine.burnMinion("AL");
    g.engine.burnMinion("W");
    alice.ashHeap!.push({ id: "lib", name: "Conditioning" });
    return g;
  }

  it("[nec]: a vampire in your own ash heap only, to your uncontrolled region with no blood", () => {
    const { engine, state } = possession("basic");
    expect(picks(engine, "Possession", "basic")).toEqual(["Alice/VA"]);
    play(engine, state, "Possession", "basic", "VA");
    const u = state.seats[0]!.uncontrolled.find((e) => e.card.id === "VA");
    expect(u?.counters).toBe(0);
    expect(u?.card).toMatchObject({ owner: "Alice", controller: "Alice", disciplines: { aus: "basic" } });
    expect(heap(state, 0)).not.toContain("VA");
    expect(minion(state, "VA")).toBeUndefined();
  });

  it("NEGATIVE SPACE: never an ally, a library card, or another Methuselah's vampire", () => {
    const { engine } = possession("superior");
    const p = picks(engine, "Possession", "superior");
    expect(p).toEqual(["Alice/VA"]);
    expect(p.some((x) => x.endsWith("/AL") || x.endsWith("/lib") || x.startsWith("Bob/"))).toBe(false);
  });

  it("[NEC]: to your ready region with 1 blood, unlocked, able to act this turn, fresh", () => {
    const { engine, state } = possession("superior");
    play(engine, state, "Possession", "superior", "VA");
    const va = minion(state, "VA")!;
    expect(va).toMatchObject({ controller: "Alice", owner: "Alice", blood: 1, locked: false, cannotActThisTurn: false, attached: [] });
    expect(engine.decision()?.options.some((o) => o.id === "hunt:VA" || o.id === "bleed:VA")).toBe(true);
  });

  it("NEGATIVE CONTROL: an empty ash heap offers no Possession", () => {
    const { engine } = game("Possession");
    expect(plays(engine, "Possession", "superior")).toEqual([]);
  });
});

describe("Daemonic Possession", () => {
  /** Bob's W (his own) and Bob's ally AL burn this turn; Alice's VA burns
   *  this turn too; Carol's vampire CC, controlled by Bob, burns this turn
   *  and goes to Carol's heap; Bob's OLD burned before Alice's last turn. */
  function daemonic(level: "basic" | "superior") {
    const g = game("Daemonic Possession", level);
    const [alice, bob] = g.state.seats as [GameState["seats"][number], GameState["seats"][number]];
    alice.minions.push(makeMinion("VA", "Alice", { owner: "Alice" }));
    bob.minions.push(
      makeAlly("AL", "Bob", 3, { name: "Underbridge Stray", owner: "Bob", attached: [selfEntry("AL", "Underbridge Stray", "Bob")] }),
      makeMinion("CC", "Bob", { owner: "Carol" }),
    );
    for (const id of ["W", "AL", "VA", "CC"]) g.engine.burnMinion(id);
    bob.ashHeap!.push({ id: "OLD", name: "OLD", crypt: true, burnedFromPlay: true, burnedTurn: 0, burnedController: "Bob", printed: makeMinion("OLD", "Bob") });
    alice.lastTurnEnded = 0;
    return g;
  }

  it("offers minions another Methuselah controlled, burned since your last turn, from their owners' heaps", () => {
    const { engine } = daemonic("basic");
    expect(picks(engine, "Daemonic Possession", "basic")).toEqual(["Bob/AL", "Bob/W", "Carol/CC"]);
  });

  it("NEGATIVE SPACE: never your own burnt minion (VA), nor one burned before your last turn ended (OLD)", () => {
    const { engine } = daemonic("superior");
    const p = picks(engine, "Daemonic Possession", "superior");
    expect(p.some((x) => x.endsWith("/VA") || x.endsWith("/OLD"))).toBe(false);
  });

  it("[nec]: to Alice's ready region with 1 blood, LOCKED; the owner stays Carol", () => {
    const { engine, state } = daemonic("basic");
    play(engine, state, "Daemonic Possession", "basic", "CC");
    expect(minion(state, "CC")).toMatchObject({ controller: "Alice", owner: "Carol", blood: 1, locked: true });
    expect(state.seats[0]!.minions.some((m) => m.id === "CC")).toBe(true);
    // Burned again, it goes back to its owner's ash heap (p. 16).
    engine.burnMinion("CC");
    expect(heap(state, 2)).toContain("CC");
  });

  it("[NEC]: an ally with 1 life, unlocked, still Bob's", () => {
    const { engine, state } = daemonic("superior");
    play(engine, state, "Daemonic Possession", "superior", "AL");
    expect(minion(state, "AL")).toMatchObject({ kind: "ally", controller: "Alice", owner: "Bob", blood: 1, locked: false });
    expect(heap(state, 1)).not.toContain("AL");
  });
});

describe("Blessed Resilience", () => {
  /** Alice's heap: FN (superior for and nec, burned from play), BN (basic
   *  nec), and UC (superior both, but never burned from play: an
   *  uncontrolled card burned there). */
  function blessed() {
    const g = game("Blessed Resilience");
    const alice = g.state.seats[0]!;
    alice.minions.push(
      makeMinion("FN", "Alice", { owner: "Alice", disciplines: { for: "superior", nec: "superior" } }),
      makeMinion("BN", "Alice", { owner: "Alice", disciplines: { for: "superior", nec: "basic" } }),
    );
    g.engine.burnMinion("FN");
    g.engine.burnMinion("BN");
    alice.ashHeap!.push({ id: "UC", name: "UC", crypt: true, disciplines: { for: "superior", nec: "superior" }, printed: makeMinion("UC", "Alice") });
    const tf = g.state.frames[0]!;
    if (tf.kind === "turn") {
      tf.phase = "master";
      tf.masterActionsLeft = 1;
    }
    return g;
  }

  it("the reader: a one-shot master whose effect is the move", () => {
    expect(def("Blessed Resilience").modes[0]!.revive).toEqual({ from: "ownBurnedFromPlay", region: "ready", blood: 0, superior: ["for", "nec"] });
  });

  it("offers only FN; NEGATIVE SPACE: not basic Necromancy (BN), not one never burned from play (UC)", () => {
    const { engine } = blessed();
    const offered = ids(engine).filter((o) => o.startsWith("play:Blessed Resilience:"));
    expect(offered.map((o) => o.split(":").at(-2))).toEqual(["FN"]);
  });

  it("moves FN to the ready region with no blood, so it must hunt", () => {
    const { engine, state } = blessed();
    engine.choose(ids(engine).find((o) => o.startsWith("play:Blessed Resilience:"))!);
    for (let i = 0; i < 30 && !(engine.decision()!.window.startsWith("turn.") && engine.decision()!.seat === "Alice"); i++) {
      const o = engine.decision()!.options.map((x) => x.id);
      engine.choose(o.includes("pass") ? "pass" : o[0]!);
    }
    expect(minion(state, "FN")).toMatchObject({ controller: "Alice", blood: 0, locked: false });
    expect(heap(state, 0)).not.toContain("FN");
  });
});
